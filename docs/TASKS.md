# Work split: 3 people

**Done already (the base):** the shared contract, the MCP server, the redactor, and 28 passing tests.
**Left to build:** the browser side. It is split into three workstreams that touch different files, so nobody blocks anybody.

Rules for everyone: read [CONTRIBUTING.md](../CONTRIBUTING.md). Local-only (127.0.0.1), no telemetry. Strict TypeScript, readable code, a comment above every function. Never put secrets in logs.

---

## Person A: MCP server hardening, packaging, docs
Owns `packages/mcp-server`, root files, CI.
The server works and is tested. Remaining:
- [ ] Try it for real with Claude Code, Cursor and VS Code using `npx` config; fix anything that breaks. Write the exact config snippets into README.
- [ ] Publish pipeline: `npm publish` dry-run for `chaosbridge-mcp`, check `files`, `bin`, shebang, size.
- [ ] Add an end-to-end test that starts `dist/index.js` over stdio with the MCP SDK client and calls all 5 tools (use a fake extension socket like `bridge.test.ts`).
- [ ] Improve `export_regression_test` output (real UI assertions are impossible to guess, but add a trigger hint from the snapshot).
- [ ] Add `SECURITY.md`, issue templates, and an architecture diagram image for the README.
- [ ] Decide: how does the extension id get pinned via `CHAOSBRIDGE_EXTENSION_ID`? Document it.

## Person B: Page layer (runs inside the web page)
Owns `packages/extension/src/injected.ts` and `packages/extension/src/content.ts`.
Contract: `src/messages.ts`. Logic to reuse: `decideFault`, `findMatchingRule`, `createCallCounter` from `@chaosbridge/shared`.
- [ ] `injected.ts` (MAIN world, `document_start`): patch `window.fetch`; patch `XMLHttpRequest.prototype.open/send/setRequestHeader`; match the URL against rules; for `respond` return a fake `Response` (or simulate the XHR: readyState, status, responseText, events), for `abort` wait then reject / fire `error`, for flaky count calls per rule id, otherwise pass through.
- [ ] Capture method, URL, headers, body, response status/headers/body (cut at `MAX_BODY_CHARS`), timing, `chaosProfile`. Skip reading `text/event-stream` bodies.
- [ ] Listen to `window.onerror` and `unhandledrejection`; attach errors within `CONSOLE_ERROR_WINDOW_MS` of each request.
- [ ] Keep a ring buffer (about 100) of RAW requests in the page. Raw data (with secrets) must never leave the page. Only background sends data on, after redaction.
- [ ] Handle RPC: `GET_REQUEST` (return the raw record) and `REPLAY` (re-run through the patched fetch, collect new console errors for about 300 ms after).
- [ ] `content.ts`: relay between `window.postMessage` and `chrome.runtime`. Accept only messages where `event.source === window` and `data.source === PAGE_MESSAGE_SOURCE`. Ask background for rules on start (see the race note in `messages.ts`).
- [ ] Unit tests for anything pure (body truncation, XHR simulation helpers).

## Person C: Background worker, side panel UI, demo app
Owns `packages/extension/src/background.ts`, `src/connection.ts`, `src/sidepanel/`, `public/manifest.json`, `vite` build, and a new `demo-app/`.
- [ ] Build setup: Vite + React + Tailwind. One build per entry: side panel (HTML app), plus `background`, `content`, `injected` as IIFE scripts into `dist/`. Add `npm run build` to the extension and then re-add it to the root `build` script.
- [ ] `public/manifest.json` (MV3): `side_panel`, `permissions: ["sidePanel","storage","alarms"]`, `host_permissions` and content scripts only for `http://localhost/*` and `http://127.0.0.1/*`; `injected.js` with `"world": "MAIN"` at `document_start`.
- [ ] `connection.ts`: auto-reconnecting WebSocket client to `ws://127.0.0.1:43110` (backoff 1s to 15s), sends `"ping"` every 20 s while open (the server answers `"pong"`), plus a `chrome.alarms` fallback because MV3 workers sleep. Parse incoming with `parseServerMessage`.
- [ ] `background.ts`: source of truth for rules (in `chrome.storage.session`), sync rules to tabs and to the server (`SYNC_STATE`), keep the redacted feed, handle `PANEL_PIN_REQUEST` (ask the page for the raw request, run `redactRequest`, send `PIN_REQUEST`), handle `REPLAY_REQUEST` (ask the page, redact with `redactConsoleErrors` and `redactText`, send `REPLAY_RESULT`). Serialise storage writes so events do not race.
- [ ] Side panel UI: top bar with `Connected to MCP` / `Disconnected` and a green `Secrets Redacted` badge; live feed (method, path, status badge, chaos indicator); per-endpoint chaos dropdown (all 7 profiles + clear); **Pin to AI** button with visual confirmation; a "clear all" button.
- [ ] `demo-app/` (Vite + React, plugin middleware for `/api/checkout` and `/api/profile`): a checkout page whose error handling is deliberately naive, so injecting a 402 visibly breaks it.
- [ ] Add icons and a `chrome://extensions` load guide with screenshots to the README.

---

## How the pieces talk
```
AI agent <--stdio MCP--> mcp-server <--ws 127.0.0.1:43110--> background.ts <--> side panel
                                                                  ^   |
                                                    chrome.runtime|   |chrome.tabs
                                                                  |   v
                                                              content.ts <--postMessage--> injected.ts (patches fetch/XHR)
```

## Definition of done (every workstream)
`npm run typecheck`, `npm test` and `npm run build` pass; new logic has tests; the folder README is updated; no commit of secrets, no network calls except to `127.0.0.1`.
