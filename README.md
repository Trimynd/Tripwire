# Tripwire MCP

**Interactive API chaos and replay bridge for AI coding agents.** Break your own localhost API on purpose (402, 401, 429, 500, timeouts, malformed JSON, flaky network), pin the failure, and let your AI agent read it, fix the code, and replay the request to prove the fix. Local-first, no telemetry, MIT.

> **Status: working prototype.** The MCP server, Chrome extension and demo app work end to end, checked in a real Chromium (all 5 tools, all 7 profiles on fetch and XHR, redacted pins, replay). Not released yet: see [docs/TASKS.md](docs/TASKS.md) for the work left before 0.1.0.

## How it works
```
AI agent <--stdio MCP--> tripwire-mcp <--ws://127.0.0.1:43110--> Chrome extension <--> your localhost page
```
1. In the extension's side panel, pick a fault for an endpoint. The page's `fetch`/XHR now gets the fake failure, with no backend changes.
2. Click **Pin to AI**. A snapshot (request, response, console errors) is redacted in the browser and sent to the server.
3. The agent calls `get_pinned_requests`, fixes your code, then `replay_with_fault` to check it, and `export_regression_test` to keep it fixed.

## MCP tools
| Tool | Purpose |
|---|---|
| `get_tripwire_status()` | Live bridge health, Chrome connection status, all connected AI clients, active faults, pin/note counts |
| `get_pinned_requests({ limit?, includeOtherAgents? })` | Latest redacted failures pinned for all agents or this agent |
| `inject_fault({ urlPattern, profile, status?, delayMs?, body?, times? })` | Start a fault in the browser (`times`: only the first N calls) |
| `clear_faults({ urlPattern? })` | Remove one fault or all |
| `replay_with_fault({ requestId })` | Re-run a pinned request now (10 s timeout) |
| `export_regression_test({ requestId, framework })` | Playwright or Vitest test file |
| `post_shared_note({ message, topic?, to?, requestId? })` | Write a handoff or finding into shared memory for other connected agents |
| `get_shared_notes({ limit?, topic?, onlyForMe? })` | Read notes left by other connected agents or the developer |
| `report_progress({ message, reason, status })` | Stream live progress updates into the Chrome side panel |
| `report_progress({ message, reason, status })` | Post what the AI is doing and why (`working`, `done` or `failed`) |

The side panel's **AI Activity** tab shows what the AI did, as it happens.

Profiles: `402_PAYMENT_REQUIRED`, `401_UNAUTHORIZED`, `429_RATE_LIMITED`, `500_SERVER_ERROR`, `SLOW_TIMEOUT`, `MALFORMED_JSON`, `FLAKY_NETWORK`.

## Use it (Claude Code & Antigravity)
Both **Claude Code** and **Antigravity** are supported out of the box—and you can even run **both at the same time** (the second MCP server automatically shares the first server's WebSocket bridge on `127.0.0.1:43110` and takes over if the first exits).

- **Claude Code** (automatic in this repo via [`.mcp.json`](.mcp.json)):
  ```json
  { "mcpServers": { "tripwire": { "command": "node", "args": ["packages/mcp-server/dist/index.js"] } } }
  ```
- **Antigravity** (automatic in this repo via [`.agents/plugins/tripwire/`](.agents/plugins/tripwire/mcp_config.json), or add globally to `~/.gemini/config/mcp_config.json`):
  ```json
  { "mcpServers": { "tripwire": { "command": "node", "args": ["/absolute/path/to/wires/packages/mcp-server/dist/index.js"] } } }
  ```
- **Once published to npm:**
  ```json
  { "mcpServers": { "tripwire": { "command": "npx", "args": ["-y", "tripwire-mcp"] } } }
  ```

Env: `TRIPWIRE_PORT` (default 43110), `TRIPWIRE_EXTENSION_ID` (accept only this extension).
From a clone: `npm install && npm run build`.
Extension: `npm run build`, then `chrome://extensions` -> Developer mode -> **Load unpacked** -> `packages/extension/dist`. Click the toolbar icon to open the side panel.

### Try it in 2 minutes
1. `npm run build`, load the extension as above.
2. Add the MCP server to your AI client (config above, or `node packages/mcp-server/dist/index.js`).
3. `npm run demo`, open http://127.0.0.1:5173 (use `127.0.0.1` or `localhost`).
4. In the side panel, set `/api/checkout` to `402_PAYMENT_REQUIRED`, click **Pay $49**: the demo crashes. Click **Pin to AI**.
5. Ask your agent: "Read the pinned request and fix the checkout page, then replay it."

## Privacy and security
- Only `127.0.0.1`. No cloud, no telemetry.
- The server accepts WebSocket connections only from a `chrome-extension://` origin, so web pages cannot talk to it.
- Authorization, Cookie, Set-Cookie and X-API-Key headers, JWTs, Bearer tokens and `sk_`/`ghp_`/`AIza` keys are replaced with `[REDACTED]` in the browser before anything is sent.
- `inject_fault` lets an agent change what your page sees. Use it on development pages only; the extension runs only on `localhost`/`127.0.0.1`.

## Develop
`npm install` · `npm run typecheck` · `npm test` · `npm run build`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License
MIT
