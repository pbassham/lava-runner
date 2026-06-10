#!/usr/bin/env node
// screenshot.mjs — render a wrapped Lava preview HTML file to a PNG with
// Playwright (chromium), so the agent can Read the image and judge the result.
//
// Usage:
//   node scripts/screenshot.mjs <wrapped.html> [--width 1200] [--out path.png]
//
// Notes:
//   - The wrapped HTML uses a <base href> pointing at the Rock instance, so
//     Rock's CSS/JS bundles and theme assets load over the network. They must
//     be reachable for an accurate render; auth-gated images may not appear.
//     This is the same limitation the VS Code extension's webview has.
//   - If Playwright/chromium isn't installed, this prints install instructions
//     and exits non-zero (run-lava.mjs still produced the HTML to inspect).

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const args = { _: [], width: 1200 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--width") args.width = parseInt(argv[++i], 10) || 1200;
    else if (a === "--out") args.out = argv[++i];
    else args._.push(a);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const htmlPath = args._[0];
  if (!htmlPath) {
    console.error("Usage: node scripts/screenshot.mjs <wrapped.html> [--width 1200] [--out path.png]");
    process.exit(1);
  }
  if (!fs.existsSync(htmlPath)) {
    console.error(`File not found: ${htmlPath}`);
    process.exit(1);
  }

  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    console.error(
      "Playwright is not installed. Run:\n  npm install\n  npx playwright install chromium"
    );
    process.exit(1);
  }

  const outPath = args.out || htmlPath.replace(/\.html?$/i, ".png");

  // LAVA_CHROME_PATH lets environments without the Playwright-managed browser
  // point at a system Chrome/Chromium binary instead.
  const launchOpts = process.env.LAVA_CHROME_PATH
    ? { executablePath: process.env.LAVA_CHROME_PATH }
    : {};

  let browser;
  try {
    browser = await chromium.launch(launchOpts);
    const page = await browser.newPage({ viewport: { width: args.width, height: 800 } });
    await page.goto(pathToFileURL(path.resolve(htmlPath)).href, {
      waitUntil: "networkidle",
      timeout: 30000,
    }).catch(() => {
      // networkidle can hang if a Rock asset is slow/unreachable; fall through
      // to capture whatever rendered.
    });
    await page.screenshot({ path: outPath, fullPage: true });
    console.log(JSON.stringify({ ok: true, screenshotPath: outPath }, null, 2));
  } catch (err) {
    console.error(`Screenshot failed: ${err.message}`);
    process.exit(1);
  } finally {
    if (browser) await browser.close();
  }
}

main();
