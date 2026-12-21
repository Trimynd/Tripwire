Build **ChaosBridge MCP**, an open-source, local-first **Interactive API Chaos & Replay Bridge for AI Coding Agents**.

### Core Concept
ChaosBridge MCP connects a Chrome Extension (Manifest V3) to a local Node.js MCP Server over WebSocket (`ws://127.0.0.1:43110`). Developers use the extension on `localhost` to inject real-world API faults (`402`, `401`, `429`, `500`, timeouts, malformed JSON, flaky networks) without touching backend code, click **Pin to AI** to capture a clean, secret-redacted failure snapshot (request + response + console errors), and let their MCP-connected AI coding agent read the snapshot, fix the code, and replay the request to verify the fix automatically.

All traffic must stay strictly on `127.0.0.1` with zero cloud dependencies, zero telemetry, and an MIT license.

---

### Monorepo Structure (TypeScript + pnpm/npm workspaces)
Create the following complete repository:

1. **`packages/shared`**:
   - Shared TypeScript types for `ChaosProfile`, `ChaosRule`, `CapturedRequest`, `PinnedSnapshot`, and all WebSocket message envelopes (`PIN_REQUEST`, `SET_CHAOS_RULE`, `CLEAR_CHAOS_RULES`, `REPLAY_REQUEST`, `REPLAY_RESULT`, `SYNC_STATE`).
   - Built-in Chaos Profiles:
     - `402_PAYMENT_REQUIRED`: HTTP 402 with JSON `{ "error": "payment_required", "message": "Upgrade required to continue" }`
     - `401_UNAUTHORIZED`: HTTP 401 with JSON `{ "error": "unauthorized", "message": "Session expired" }`
     - `429_RATE_LIMITED`: HTTP 429 with `Retry-After: 30` and JSON `{ "error": "rate_limited", "message": "Too many requests" }`
     - `500_SERVER_ERROR`: HTTP 500 with JSON `{ "error": "internal_server_error", "message": "Unexpected server failure" }`
     - `SLOW_TIMEOUT`: 5000ms delay followed by network abort/timeout error
     - `MALFORMED_JSON`: HTTP 200 with truncated/invalid JSON (`{"data": [1, 2,`)
     - `FLAKY_NETWORK`: Fails with HTTP 503 on the first 2 matching calls, then passes through on the 3rd call

2. **`packages/mcp-server`** (publishable CLI package runnable via `npx chaosbridge-mcp`):
   - Uses `@modelcontextprotocol/sdk` (stdio transport) and `ws` (WebSocket server on `127.0.0.1:43110`, configurable via `CHAOSBRIDGE_PORT`).
   - Maintains an in-memory store of pinned request snapshots (cap at 50, newest first) and active Chaos Rules.
   - Exposes 5 MCP tools:
     - `get_pinned_requests({ limit?: number })`: Returns the latest redacted pinned snapshots including request/response details, active chaos rule, and correlated console stack traces.
     - `inject_fault({ urlPattern: string, profile: ChaosProfile, status?: number, delayMs?: number, body?: string })`: Sends a live `SET_CHAOS_RULE` to the connected Chrome extension.
     - `clear_faults({ urlPattern?: string })`: Clears a matching rule or all active rules in the extension.
     - `replay_with_fault({ requestId: string })`: Tells the extension to re-execute the pinned request under current fault rules and awaits `REPLAY_RESULT` (returning new status, response body, and any new console errors, with a 10s timeout).
     - `export_regression_test({ requestId: string, framework: "playwright" | "vitest" })`: Returns a complete, ready-to-paste regression test file mocking the exact endpoint/fault and asserting graceful handling.
   - Handles graceful shutdown and clear error messages if the Chrome extension is not currently connected.

3. **`packages/extension`** (Chrome Extension Manifest V3, built with Vite + React + TailwindCSS):
   - **`injected.ts` (MAIN world at `document_start`)**:
     - Monkey-patches `window.fetch` and `XMLHttpRequest.prototype.open`/`send`.
     - Matches outgoing URLs against active Chaos Rules. If matched, returns the synthetic/faulted response (or delay/abort/flaky behavior) directly without hitting the backend.
     - Captures request method, URL, headers, body, response status, response headers, response body (truncated at 50KB), and timing.
     - Listens to `window.onerror` and `unhandledrejection` to attach console errors occurring within ±2 seconds of a request.
     - Supports replaying a captured request on demand when triggered by `REPLAY_REQUEST`.
   - **`content.ts`**: Relays messages cleanly between the `MAIN` world (`window.postMessage`) and `background.ts`.
   - **`redactor.ts`**: Runs before any data leaves the browser. Masks `Authorization`, `Cookie`, `Set-Cookie`, `X-API-Key`, and scrubs JWTs (`eyJ...`), `Bearer` tokens, and common API key prefixes (`sk_`, `ghp_`, `AIza`) inside headers and bodies with `"[REDACTED]"`.
   - **`background.ts`**: Maintains a resilient auto-reconnecting WebSocket client to `ws://127.0.0.1:43110`, syncs active Chaos Rules to open tabs, runs redaction on pinned requests, and routes `REPLAY_REQUEST` / `REPLAY_RESULT`.
   - **Extension Side Panel / Popup UI**:
     - Top bar with live connection indicator (`Connected to MCP` / `Disconnected`) and a green `Secrets Redacted` trust badge.
     - Live feed of recent `localhost` API requests showing method, path, status badge, and active chaos indicator.
     - Per-endpoint one-click Chaos dropdown to apply any Chaos Profile or clear it.
     - One-click **Pin to AI** button on every request with visual confirmation when pinned.

4. **`demo-app`** (minimal local web app for instant testing):
   - A clean, self-contained local Vite + React + Express (or Vite middleware) mock SaaS checkout page with a `/api/checkout` endpoint and `/api/profile` endpoint so I can immediately test injecting a `402`, pinning it, and having an AI agent fix and verify the UI.

5. **Root Files**:
   - `README.md` with clear architecture diagram, 1-command `npx` MCP config snippet for Claude Code / Cursor / VS Code, extension load instructions (`chrome://extensions` → Load Unpacked), and usage example.
   - `LICENSE` (MIT).

### Quality & Engineering Requirements
- Strict TypeScript across all packages with clean build scripts (`pnpm build` / `npm run build`) at the root.
- Ensure the MCP server writes all logs to `stderr` (never `stdout`, which breaks MCP stdio transport).
- Include unit tests for `redactor.ts` and the Chaos Rule matching/flaky-network logic.
- Verify everything compiles cleanly with zero TypeScript errors.