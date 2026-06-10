# Rock RMS API — running Lava remotely

How the runner talks to Rock. These mechanics are taken from the Lava Runner
VS Code extension in this same repo (`src/extension.ts`).

References:
- https://community.rockrms.com/lava/remote-lava
- https://community.rockrms.com/lava/lava-api

## Endpoint

```
POST {rootUrl}/api/Lava/RenderTemplate
```

- **Body:** the raw Lava template as `text/plain`.
- **Response:** the rendered output (HTML/text). The REST endpoint typically
  returns it as a JSON-encoded string, so `run-lava.mjs` unwraps a leading/
  trailing quote pair when present.

`rootUrl` should have **no trailing slash** (e.g. `https://rock-dev.example.org`).

## Authentication

Rock REST calls authenticate with a REST key sent in the header:

```
Authorization-Token: <REST key>
```

Create a key in Rock at **Admin Tools → Security → REST Keys**
(`/admin/security/rest-keys`). The key is tied to a REST user whose permissions
bound what the Lava can read — give it the **least privilege** needed, ideally a
read-only user on a dev instance.

> Cookie-based auth (`POST /api/Auth/Login`) also exists, but the REST-key header
> is what this skill uses, matching the extension.

## Enabled Lava commands

Commands (sql, execute, entity, webrequest, workflowactivate, cache, …) are
disabled unless enabled. Depending on Rock version/config, the RenderTemplate
endpoint may render with a limited or empty set of enabled commands. If a
command-using template renders without effect or errors about a disabled
command, the command must be enabled server-side for that context. This skill's
guardrails intentionally keep command usage gated regardless.

## Preview wrapper assets

To make the screenshot look like the real site, the wrapped HTML loads (via a
`<base href="{rootUrl}/">`):

- `{rootUrl}/Themes/Rock/Styles/bootstrap.css`
- `{rootUrl}{preview.themeCss}` (default `/Themes/Rock/Styles/theme.css`)
- `{rootUrl}/Scripts/Bundles/RockJQueryLatest`
- `{rootUrl}/Scripts/Bundles/RockUI`
- `{rootUrl}/Scripts/Bundles/RockLibs`
- Optional Font Awesome and Chart.js CDNs.

These must be reachable over the network from wherever the screenshot runs.
Auth-gated images referenced in output may not load.

## Configuration model (dev vs prod)

`config/lava-runner.config.json` (copied from the `.example.json`):

- `instances` — named connections, each with `rootUrl`, `apiKey`,
  `isProduction`.
- `defaultInstance` — must point at a **dev/staging** instance.
- `allowProduction` — `false` by default; production also requires the
  `--allow-production` CLI flag, and then runs read-only (all commands BLOCKED).
- `request.lavaToPrepend` / `lavaToAppend` — seed variables/markup around every
  template (mirrors the extension's settings).
- `preview.*` — theme CSS path and optional CDN URLs for the wrapper.

Environment variables override the file: `LAVA_ROCK_URL`, `LAVA_API_KEY`,
`LAVA_INSTANCE`, `LAVA_IS_PRODUCTION`.
