---
name: lava-preview
description: >-
  Write, run, and visually verify Rock RMS Lava templates. Use when authoring
  or debugging Lava (.lava) for Rock RMS, when the user wants to render/preview
  Lava output, capture a screenshot of the result, or iterate on Lava with a
  feedback loop. Posts Lava to a Rock instance's RenderTemplate API, wraps the
  output in Rock's real CSS/JS, and screenshots it so the result can be judged
  visually. Includes strict guardrails that block destructive Lava (raw SQL
  writes, Execute, web requests, workflow triggers) from running unattended.
---

# Lava Preview

Author Rock RMS Lava, run it against a real Rock instance, and use a rendered
screenshot as a feedback signal to iterate until the output is correct — without
ever running destructive Lava without explicit human permission.

## When to use this skill

- Writing or editing a `.lava` file for Rock RMS.
- The user asks to "run", "render", "preview", "test", or "screenshot" Lava.
- Debugging why a Lava template isn't producing the expected output.

For *formatting/linting* Lava, defer to the separate formatting skill — that is
out of scope here.

## The loop

Follow this loop. Do not skip step 1.

1. **Write/Edit** the `.lava` file.
2. **Guardrail check (MANDATORY, before any network call).** The runner scans
   the template automatically and refuses to POST anything dangerous, but you
   must understand the result:
   - If the runner reports **BLOCKED** findings, do **not** try to work around
     them. Stop and tell the user what was blocked and why.
   - If it reports **NEEDS-CONFIRMATION** findings, stop and ask the user with
     `AskUserQuestion` before re-running with `--confirm`. Never auto-confirm.
   - See `references/dangerous-commands.md` for the full catalog.
3. **Run** it:
   ```
   node scripts/run-lava.mjs path/to/file.lava
   ```
   This applies any prepend/append, runs the guardrail scan, POSTs to
   `{rootUrl}/api/Lava/RenderTemplate`, wraps the response in Rock's CSS/JS, and
   writes `output/<name>.html`. It prints JSON with the wrapped-file path, the
   raw rendered HTML, and any detected Lava error markers.
4. **Screenshot** it:
   ```
   node scripts/screenshot.mjs output/<name>.html
   ```
   This produces `output/<name>.png`. **Read the PNG** to judge the result
   visually — does it look like what the user asked for?
   (`run-lava.mjs --shot` chains both steps in one call.)
5. **Inspect & iterate.** Check the rendered HTML for error markers
   (`Lava Error`, `Liquid error`, empty/blank output) and compare the screenshot
   against the intended outcome. Fix the Lava and repeat from step 1.

## Seeding test variables

To test templates that depend on context (a current person, a page parameter,
etc.), set Lava to prepend/append in the config (`request.lavaToPrepend` /
`request.lavaToAppend`), mirroring the Lava Runner VS Code extension. Example:

```liquid
{% assign CurrentPerson = 1234 | PersonById %}
```

## Configuration & safety

- Config comes from env vars (`LAVA_ROCK_URL`, `LAVA_API_KEY`, `LAVA_INSTANCE`)
  or `config/lava-runner.config.json` (copy from the `.example.json`).
- Multiple named instances are supported. The **default instance must be a
  dev/staging Rock**, never production.
- Targeting the `prod` instance requires the explicit `--allow-production` flag,
  and in that mode the guardrails escalate **all** Lava commands to BLOCKED —
  production is for read-only previews only.
- The REST key (`Authorization-Token`) is created at
  `/admin/security/rest-keys` in Rock. Keep it out of git (see `.gitignore`).

## References

- `references/lava-syntax.md` — how to *write* Lava (tags, filters, the Entity
  command, shortcodes, safe read-only patterns).
- `references/dangerous-commands.md` — the guardrail catalog (BLOCKED vs
  NEEDS-CONFIRMATION).
- `references/rock-api.md` — endpoint, auth, enabled-commands, dev/prod config.

## Installing so Claude Code discovers it

This folder is a standalone skill. To make Claude Code load it, symlink (or
copy) it into a skills directory:

```
# project-scoped
ln -s "$PWD/lava-preview-skill" .claude/skills/lava-preview
# or global
ln -s "$PWD/lava-preview-skill" ~/.claude/skills/lava-preview
```

First-time setup:
```
cd lava-preview-skill
npm install
npx playwright install chromium
cp config/lava-runner.config.example.json config/lava-runner.config.json
# then edit config/lava-runner.config.json (or set env vars)
```

If the Playwright browser download is unavailable (locked-down network), point
the screenshot script at any existing Chrome/Chromium binary instead:
```
LAVA_CHROME_PATH=/path/to/chrome node scripts/screenshot.mjs output/<name>.html
```
