# ChaosBridge MCP

**Interactive API chaos and replay bridge for AI coding agents.** Break your own localhost API on purpose (402, 401, 429, 500, timeouts, malformed JSON, flaky network), pin the failure, and let your AI agent read it, fix the code, and replay the request to prove the fix. Local-first, no telemetry, MIT.

> **Status: working prototype.** The MCP server, the Chrome extension (plain TypeScript side panel) and a demo app are built and tested. See [docs/TASKS.md](docs/TASKS.md) for what is left.

## How it works
```
AI agent <--stdio MCP--> chaosbridge-mcp <--ws://127.0.0.1:43110--> Chrome extension <--> your localhost page
```
1. In the extension's side panel, pick a fault for an endpoint. The page's `fetch`/XHR now gets the fake failure, with no backend changes.
2. Click **Pin to AI**. A snapshot (request, response, console errors) is redacted in the browser and sent to the server.
3. The agent calls `get_pinned_requests`, fixes your code, then `replay_with_fault` to check it, and `export_regression_test` to keep it fixed.

## MCP tools
| Tool | Purpose |
|---|---|
| `get_pinned_requests({ limit? })` | Latest redacted failures the developer pinned |
| `inject_fault({ urlPattern, profile, status?, delayMs?, body? })` | Start a fault in the browser |
| `clear_faults({ urlPattern? })` | Remove one fault or all |
| `replay_with_fault({ requestId })` | Re-run a pinned request now (10 s timeout) |
| `export_regression_test({ requestId, framework })` | Playwright or Vitest test file |

Profiles: `402_PAYMENT_REQUIRED`, `401_UNAUTHORIZED`, `429_RATE_LIMITED`, `500_SERVER_ERROR`, `SLOW_TIMEOUT`, `MALFORMED_JSON`, `FLAKY_NETWORK`.

## Use it (once published)
```json
{ "mcpServers": { "chaosbridge": { "command": "npx", "args": ["-y", "chaosbridge-mcp"] } } }
```
Env: `CHAOSBRIDGE_PORT` (default 43110), `CHAOSBRIDGE_EXTENSION_ID` (accept only this extension).
Today, from a clone: `npm install && npm run build`, then point the client at `node packages/mcp-server/dist/index.js`.
Extension: after `npm run build`, open `chrome://extensions` -> Developer mode -> **Load unpacked** -> `packages/extension/dist`. Click the toolbar icon to open the side panel.

## Try it in 2 minutes
1. `npm run demo`, then open http://127.0.0.1:5173 (a shop page with deliberately naive error handling).
2. In the side panel, set `/api/checkout` to `402_PAYMENT_REQUIRED`, click **Buy now**: the page gets stuck on "Processing...".
3. Click **Pin to AI** on that row and ask your agent: "call get_pinned_requests and fix the checkout error handling".

## Privacy and security
- Only `127.0.0.1`. No cloud, no telemetry.
- The server accepts WebSocket connections only from a `chrome-extension://` origin, so web pages cannot talk to it.
- Authorization, Cookie, Set-Cookie and X-API-Key headers, JWTs, Bearer tokens and `sk_`/`ghp_`/`AIza` keys are replaced with `[REDACTED]` in the browser before anything is sent.
- `inject_fault` lets an agent change what your page sees. Use it on development pages only; the extension runs only on `localhost`/`127.0.0.1`.

## Develop
`npm install` · `npm run typecheck` · `npm test` · `npm run build`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License
MIT
