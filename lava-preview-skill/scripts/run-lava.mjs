#!/usr/bin/env node
// run-lava.mjs — guardrail-scan a Lava file, POST it to Rock's RenderTemplate
// API, and wrap the response in Rock's real CSS/JS for an accurate preview.
//
// Usage:
//   node scripts/run-lava.mjs <file.lava> [options]
//
// Options:
//   --instance <name>     Named instance from config (default: config.defaultInstance)
//   --confirm             Allow NEEDS_CONFIRMATION commands to run (after the user approves)
//   --allow-production    Permit targeting a production instance (forces read-only guardrails)
//   --shot                Also capture a screenshot via screenshot.mjs
//
// The Lava POST + HTML wrapper mirror the Lava Runner VS Code extension
// (src/extension.ts) so previews match the real site.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { scan, formatReport } from "./guardrails.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(__dirname, "..");
const OUTPUT_DIR = path.join(SKILL_DIR, "output");

function parseArgs(argv) {
  const args = { _: [], confirm: false, allowProduction: false, shot: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--confirm") args.confirm = true;
    else if (a === "--allow-production") args.allowProduction = true;
    else if (a === "--shot") args.shot = true;
    else if (a === "--instance") args.instance = argv[++i];
    else args._.push(a);
  }
  return args;
}

function loadConfig() {
  const cfgPath = path.join(SKILL_DIR, "config", "lava-runner.config.json");
  let cfg = {};
  if (fs.existsSync(cfgPath)) {
    cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  }
  return cfg;
}

// Resolve the effective connection settings from env vars + config file.
function resolveInstance(cfg, args) {
  // Env vars take precedence and define an ad-hoc instance.
  if (process.env.LAVA_ROCK_URL || process.env.LAVA_API_KEY) {
    return {
      name: process.env.LAVA_INSTANCE || "env",
      rootUrl: process.env.LAVA_ROCK_URL,
      apiKey: process.env.LAVA_API_KEY,
      isProduction: /^true$/i.test(process.env.LAVA_IS_PRODUCTION || ""),
    };
  }
  const name = args.instance || cfg.defaultInstance;
  const inst = cfg.instances?.[name];
  if (!inst) {
    fail(
      `No instance "${name}" found. Set LAVA_ROCK_URL/LAVA_API_KEY env vars, ` +
        `or copy config/lava-runner.config.example.json to config/lava-runner.config.json and edit it.`
    );
  }
  return { name, ...inst };
}

function fail(msg, code = 1) {
  console.error(`\n[lava-runner] ${msg}\n`);
  process.exit(code);
}

// Port of the HTML wrapper from the Lava Runner extension (src/extension.ts).
function wrapHtml(responseHtml, rootUrl, preview) {
  const p = preview || {};
  return `<!DOCTYPE html>
<html>
<head>
    <base href="${rootUrl}/">

    <link rel="stylesheet" href="${rootUrl}/Themes/Rock/Styles/bootstrap.css" type="text/css" />

    <link rel="stylesheet" href="${rootUrl}${p.themeCss || "/Themes/Rock/Styles/theme.css"}" type="text/css">
    <script src="${rootUrl}/Scripts/Bundles/RockJQueryLatest"></script>
    <script src="${rootUrl}/Scripts/Bundles/RockUI"></script>
    <script src="${rootUrl}/Scripts/Bundles/RockLibs"></script>
    ${p.fontAwesomeCdnUrl ? `<link rel="stylesheet" href="${p.fontAwesomeCdnUrl}" crossorigin="anonymous" referrerpolicy="no-referrer" />` : ""}

    ${p.chartjsScriptUrl ? `<script src="${p.chartjsScriptUrl}"></script>` : ""}

    ${p.headContent || ""}
</head>
<body>
    ${p.startBody || ""}
    ${responseHtml}
    ${p.endBody || ""}
</body>
</html>`;
}

// Scan the rendered output for Lava/Liquid error markers.
function detectErrors(html) {
  const markers = [/Lava\s*Error/i, /Liquid error/i, /Liquid syntax error/i, /Error while rendering/i];
  const hits = [];
  for (const re of markers) {
    const m = re.exec(html);
    if (m) hits.push(html.slice(Math.max(0, m.index - 20), m.index + 160).replace(/\s+/g, " ").trim());
  }
  return hits;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const file = args._[0];
  if (!file) fail("Usage: node scripts/run-lava.mjs <file.lava> [--instance dev] [--confirm] [--allow-production] [--shot]");
  if (!fs.existsSync(file)) fail(`File not found: ${file}`);

  const cfg = loadConfig();
  const inst = resolveInstance(cfg, args);
  if (!inst.rootUrl || !inst.apiKey) fail(`Instance "${inst.name}" is missing rootUrl or apiKey.`);

  // Production safety gate.
  const allowProd = args.allowProduction || cfg.allowProduction === true;
  if (inst.isProduction && !allowProd) {
    fail(
      `Refusing to target production instance "${inst.name}" (${inst.rootUrl}).\n` +
        `Re-run with --allow-production to allow READ-ONLY previews against production.`
    );
  }
  const productionReadOnly = !!inst.isProduction;

  // Assemble template body with optional prepend/append (mirrors the extension).
  const raw = fs.readFileSync(file, "utf8");
  const pre = cfg.request?.lavaToPrepend ?? "";
  const post = cfg.request?.lavaToAppend ?? "";
  const body = `${pre}\n${raw}\n${post}`;

  // ---- Guardrail scan (before any network call) ----
  const result = scan(body, { productionReadOnly });
  if (result.blocked.length) {
    console.error(formatReport(result));
    fail(
      `Refusing to run: ${result.blocked.length} BLOCKED finding(s). ` +
        `Do not work around this — report it to the user.`,
      2
    );
  }
  if (result.confirm.length && !args.confirm) {
    console.error(formatReport(result));
    fail(
      `Refusing to run: ${result.confirm.length} finding(s) need confirmation. ` +
        `Ask the user, then re-run with --confirm if approved.`,
      3
    );
  }

  // ---- POST to RenderTemplate ----
  const url = `${inst.rootUrl}${cfg.endpoint || "/api/Lava/RenderTemplate"}`;
  let responseHtml;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Authorization-Token": inst.apiKey, "Content-Type": "text/plain" },
      body,
    });
    if (!res.ok) fail(`Rock API returned HTTP ${res.status} ${res.statusText} for ${url}`);
    responseHtml = await res.text();
    // The RenderTemplate endpoint returns a JSON-encoded string; unwrap if so.
    if (responseHtml.startsWith('"') && responseHtml.endsWith('"')) {
      try {
        responseHtml = JSON.parse(responseHtml);
      } catch {
        /* leave as-is */
      }
    }
  } catch (err) {
    fail(`Network error posting to ${url}: ${err.message}`);
  }

  // ---- Wrap + write ----
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const base = path.basename(file).replace(/\.[^.]+$/, "");
  const htmlPath = path.join(OUTPUT_DIR, `${base}.html`);
  fs.writeFileSync(htmlPath, wrapHtml(responseHtml, inst.rootUrl, cfg.preview));

  const errors = detectErrors(responseHtml);

  const report = {
    ok: errors.length === 0,
    instance: inst.name,
    rootUrl: inst.rootUrl,
    wrappedHtmlPath: htmlPath,
    renderedHtml: responseHtml,
    errors,
    confirmedCommands: result.confirm.map((f) => f.command),
  };

  // ---- Optional screenshot ----
  if (args.shot) {
    const shot = spawnSync("node", [path.join(__dirname, "screenshot.mjs"), htmlPath], {
      stdio: "inherit",
    });
    report.screenshotPath = shot.status === 0 ? path.join(OUTPUT_DIR, `${base}.png`) : null;
  }

  console.log(JSON.stringify(report, null, 2));
}

main();
