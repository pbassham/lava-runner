// Guardrail scanner for Rock RMS Lava.
//
// Classifies Lava commands into two tiers so the runner can refuse to POST
// anything dangerous without explicit human sign-off:
//
//   BLOCKED            - never run unattended. The runner exits non-zero and the
//                        agent must surface this to the user, NOT work around it.
//   NEEDS_CONFIRMATION - run only when the user has explicitly confirmed
//                        (runner invoked with --confirm).
//
// See references/dangerous-commands.md for the rationale behind each rule.

export const TIER = {
  BLOCKED: "BLOCKED",
  NEEDS_CONFIRMATION: "NEEDS_CONFIRMATION",
};

// SQL keywords that mutate data or schema. Their presence inside an {% sql %}
// block makes it BLOCKED rather than merely sensitive.
const SQL_WRITE_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|MERGE|CREATE|EXEC|EXECUTE|GRANT|REVOKE|sp_|xp_)\b/i;

// Pull the body of each {% TAG %}...{% endTAG %} block (and note self-contained
// tags). Returns array of { tag, body, raw }.
function findBlocks(text, tag) {
  const blocks = [];
  const re = new RegExp(
    `\\{%-?\\s*${tag}\\b([^%]*)%\\}([\\s\\S]*?)\\{%-?\\s*end${tag}\\s*-?%\\}`,
    "gi"
  );
  let m;
  while ((m = re.exec(text)) !== null) {
    blocks.push({ tag, attrs: m[1] || "", body: m[2] || "", raw: m[0] });
  }
  return blocks;
}

// Detect a tag's presence at all (open tag), for tags we treat uniformly.
function hasTag(text, tag) {
  const re = new RegExp(`\\{%-?\\s*${tag}\\b`, "i");
  return re.test(text);
}

function snippet(s, len = 160) {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > len ? flat.slice(0, len) + "…" : flat;
}

/**
 * Scan Lava text.
 * @param {string} text
 * @param {{ productionReadOnly?: boolean }} [opts] - when true (production
 *        target), ALL command usage is escalated to BLOCKED.
 * @returns {{ blocked: Array, confirm: Array }}
 */
export function scan(text, opts = {}) {
  const productionReadOnly = !!opts.productionReadOnly;
  const blocked = [];
  const confirm = [];

  const add = (tier, command, reason, match) => {
    const finding = { command, reason, snippet: snippet(match) };
    if (tier === TIER.BLOCKED) blocked.push(finding);
    else confirm.push(finding);
  };

  // --- Execute: runs server-side C#. Deprecated. Always blocked. ---
  if (hasTag(text, "execute")) {
    add(
      TIER.BLOCKED,
      "execute",
      "Runs arbitrary server-side C# code (deprecated, bypasses all security).",
      findBlocks(text, "execute")[0]?.raw || "{% execute %}"
    );
  }

  // --- Sql: write keywords => BLOCKED; otherwise NEEDS_CONFIRMATION. ---
  for (const block of findBlocks(text, "sql")) {
    if (SQL_WRITE_KEYWORDS.test(block.body)) {
      add(
        TIER.BLOCKED,
        "sql (write)",
        "Raw SQL containing a data/schema-mutating keyword (INSERT/UPDATE/DELETE/DROP/etc.).",
        block.raw
      );
    } else {
      add(
        TIER.NEEDS_CONFIRMATION,
        "sql (read)",
        "Raw SQL bypasses Rock's security model even for reads. Confirm before running.",
        block.raw
      );
    }
  }

  // --- WebRequest: non-GET => BLOCKED; GET => NEEDS_CONFIRMATION. ---
  for (const block of findBlocks(text, "webrequest")) {
    const methodMatch = /method\s*[:=]\s*['"]?(\w+)/i.exec(block.attrs + block.body);
    const method = methodMatch ? methodMatch[1].toUpperCase() : "GET";
    if (method !== "GET") {
      add(
        TIER.BLOCKED,
        `webrequest (${method})`,
        "Outbound HTTP request with a mutating method (POST/PUT/PATCH/DELETE) to a remote server.",
        block.raw
      );
    } else {
      add(
        TIER.NEEDS_CONFIRMATION,
        "webrequest (GET)",
        "Makes an outbound HTTP request to a remote server. Confirm before running.",
        block.raw
      );
    }
  }
  if (findBlocks(text, "webrequest").length === 0 && hasTag(text, "webrequest")) {
    add(
      TIER.NEEDS_CONFIRMATION,
      "webrequest",
      "Makes an outbound HTTP request to a remote server. Confirm before running.",
      "{% webrequest %}"
    );
  }

  // --- WorkflowActivate: triggers a workflow (side effects). ---
  if (hasTag(text, "workflowactivate")) {
    add(
      TIER.NEEDS_CONFIRMATION,
      "workflowactivate",
      "Activates/runs a Rock workflow, which can mutate data and fire actions.",
      findBlocks(text, "workflowactivate")[0]?.raw || "{% workflowactivate %}"
    );
  }

  // --- Cache: affects shared server cache. ---
  if (hasTag(text, "cache")) {
    add(
      TIER.NEEDS_CONFIRMATION,
      "cache",
      "Reads/writes the shared server cache; can mask changes or affect other users.",
      findBlocks(text, "cache")[0]?.raw || "{% cache %}"
    );
  }

  // --- Entity / RockEntity command used to call a mutating expression. ---
  // The entity command itself is read-oriented, but flag entity blocks that
  // reference obvious mutation verbs so a human can eyeball them.
  for (const tag of ["entity", "rockentity"]) {
    for (const block of findBlocks(text, tag)) {
      if (/\b(delete|save|add|update|remove|set_|setattribute|create)\b/i.test(block.body + block.attrs)) {
        add(
          TIER.NEEDS_CONFIRMATION,
          `${tag} (possible mutation)`,
          "Entity command references a mutation-like verb; verify it does not write data.",
          block.raw
        );
      }
    }
  }

  if (productionReadOnly) {
    // On a production target, nothing command-driven runs. Escalate every
    // sensitive finding to BLOCKED.
    while (confirm.length) {
      const f = confirm.shift();
      f.reason = `[production target is read-only] ${f.reason}`;
      blocked.push(f);
    }
  }

  return { blocked, confirm };
}

/** Pretty-print a scan result for the console. */
export function formatReport({ blocked, confirm }) {
  const lines = [];
  if (blocked.length) {
    lines.push("BLOCKED (will not run — do not work around this):");
    for (const f of blocked) lines.push(`  ✗ ${f.command}: ${f.reason}\n      ${f.snippet}`);
  }
  if (confirm.length) {
    lines.push("NEEDS CONFIRMATION (re-run with --confirm only after the user approves):");
    for (const f of confirm) lines.push(`  ⚠ ${f.command}: ${f.reason}\n      ${f.snippet}`);
  }
  return lines.join("\n");
}
