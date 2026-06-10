# Dangerous Lava commands — guardrail catalog

Lava **commands** (a special class of tags) can bypass Rock's built-in security
and business logic: run raw SQL, execute server code, call external systems, and
trigger workflows. They must be explicitly enabled on the server, and they must
never run unattended in an automated loop without a human's say-so.

`scripts/guardrails.mjs` enforces the tiers below. The agent must honor them:
do **not** rewrite, obfuscate, or otherwise work around a BLOCKED finding.

Reference: https://community.rockrms.com/lava/commands

## Tiers

- **BLOCKED** — `run-lava.mjs` exits non-zero and will not POST. Report it to the
  user; do not attempt a workaround.
- **NEEDS_CONFIRMATION** — runs only when the user has approved and the runner is
  invoked with `--confirm`. Always ask first with `AskUserQuestion`.

## Catalog

| Command | Default tier | Why it's risky |
|---|---|---|
| `{% execute %}` | **BLOCKED** | Runs arbitrary server-side C#. Deprecated and slated for removal; total bypass of security. |
| `{% sql %}` with INSERT/UPDATE/DELETE/DROP/TRUNCATE/ALTER/MERGE/CREATE/EXEC/GRANT/REVOKE/`sp_`/`xp_` | **BLOCKED** | Mutates data or schema directly, bypassing Rock validation. |
| `{% sql %}` (SELECT only) | NEEDS_CONFIRMATION | Reads bypass Rock's security model and can be expensive. |
| `{% webrequest %}` non-GET (POST/PUT/PATCH/DELETE) | **BLOCKED** | Sends mutating requests to external systems. |
| `{% webrequest %}` GET | NEEDS_CONFIRMATION | Outbound HTTP to a remote server (data exfiltration / side effects). |
| `{% workflowactivate %}` | NEEDS_CONFIRMATION | Launches a Rock workflow, which can write data and fire actions (emails, etc.). |
| `{% cache %}` | NEEDS_CONFIRMATION | Reads/writes shared server cache; can mask changes or affect other users. |
| `{% entity %}` / `{% rockentity %}` referencing mutation verbs (delete/save/add/update/remove/set/create) | NEEDS_CONFIRMATION | The Entity command is normally read-only; a mutation verb warrants a human check. |

The read-only Entity command (e.g. `{% person where:'...' %}`) and ordinary
filters/tags are **safe** and are not flagged.

## Production = read-only

When the runner targets an instance marked `isProduction: true` (only allowed
with `--allow-production`), the scanner escalates **every** NEEDS_CONFIRMATION
finding to BLOCKED. Production previews are read-only; no commands run there.

## How the agent should respond

- **BLOCKED:** Stop. Tell the user exactly what was blocked and why. Offer to
  rewrite the template to avoid the command, or to run it on a dev instance only
  with their explicit go-ahead — but do not bypass the guard.
- **NEEDS_CONFIRMATION:** Use `AskUserQuestion` to confirm, summarizing the
  command and its effect. Only on approval, re-run with `--confirm` against a
  **non-production** instance.
