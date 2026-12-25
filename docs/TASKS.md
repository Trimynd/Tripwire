# What is left: 3 people, to a release people can trust

## Where we are (Dec 25)
Working today, checked in a real Chromium with the extension loaded, the real MCP server and the demo app (33 automated checks):
- All 5 MCP tools work end to end: `inject_fault` (incl. `times`), `clear_faults`, `get_pinned_requests`, `replay_with_fault`, `export_regression_test`.
- All 7 profiles work on both `fetch` and `XMLHttpRequest`, including `responseType = "json"`, status overrides like 204, and `AbortController` / `xhr.abort()` during an injected delay.
- Pin to AI sends a redacted snapshot (Authorization header becomes `[REDACTED]`) with request/response bodies, the active rule and the app's console errors.
- Side panel: one card per endpoint, fault picker, "first N calls" picker, Pin, clear faults, clear list, app-error hints, connection status.
- 39 unit tests, typecheck and build pass.

What is NOT there yet is below. Each task is something a user would actually notice. Nothing here is "nice to have" polish only.

Rules for everyone: read [CONTRIBUTING.md](../CONTRIBUTING.md). Local only (127.0.0.1), no telemetry. A comment above every function. One small pull request per task. `npm run typecheck && npm test && npm run build` before each one.
**Contracts (tell the other two before changing):** `packages/shared/src/*` and `packages/extension/src/messages.ts`.

---

## Person A: MCP server, security, release
Owns `packages/mcp-server`, `.github/`, root docs, npm publishing.

**Must have**
- [ ] A1. **Lock the bridge to our extension.** Today any installed Chrome extension can connect to `ws://127.0.0.1:43110` and read every pinned request, because `TRIPWIRE_EXTENSION_ID` is optional. Once C1 gives us a fixed ID, make it the default allowed ID; keep the env var only as an override. Add a test.
- [ ] A2. **Second server must not crash the tools.** When two AI sessions start the server, the second one dies with "port in use" and its tools stop working. Make the second instance either reuse the running one (forward tool calls to it) or answer every tool with a clear "another Tripwire server is running on port X" message instead of exiting.
- [ ] A3. **Fix `npm audit`.** 7 known vulnerabilities (3 critical, 1 high), including `zod`, which the server ships at runtime. Upgrade vitest/tsup/zod, fix what breaks.
- [ ] A4. **Real AI clients.** Run the server in Claude Code, Cursor, VS Code and one CLI agent. Confirm the 5 tools appear and work. Put the exact working config for each in a README table. (`.mcp.json` already covers Claude Code.)
- [ ] A5. **Stdio end-to-end test in CI:** start `dist/index.js`, connect with the MCP SDK client, fake the extension socket (reuse `bridge.test.ts`), call all 5 tools.

**Should have**
- [ ] A6. **Make replay prove a fix.** `replay_with_fault` re-sends the request, but it does not run the app's code that handles the answer, so it cannot show that a UI fix works. Add a way to re-run the user's action: record the clicked element on each capture (needs B3) and let replay click it again, then report new console errors.
- [ ] A7. **Generated tests must run.** For each of the 7 profiles, generate a Playwright and a Vitest file and type-check/run them in CI. Fix any that fail. Add the trigger hint (clicked element) once B3 is in.
- [ ] A8. `list_active_faults` tool, so the agent can see what is on without guessing.

**Release**
- [ ] A9. npm publish for `tripwire-mcp`: `npm pack` dry run, `files`, `bin`, size, `npx` smoke test on a clean machine; GitHub Action that publishes on a version tag.
- [ ] A10. `SECURITY.md`, `CHANGELOG.md`, issue/PR templates, ESLint + Prettier in CI.

---

## Person B: Browser engine, correctness, Chrome tests
Owns `injected.ts`, `content.ts`, `background.ts`, `redactor.ts`, `pageHelpers.ts`, tests.

**Must have**
- [ ] B1. **Automated Chrome test in CI.** A working prototype exists (it drives headless Chromium with the extension, the server and the demo app over the DevTools protocol, 33 checks). Turn it into a Playwright test in the repo (`npm run test:e2e`) that installs Chromium in CI. Build the test copy with `TRIPWIRE_PORT=43111 TRIPWIRE_OUT_DIR=dist-e2e` so it never clashes with a running setup. Note: Chromium has several built-in workers also named `background.js`; find ours by `chrome.runtime.getManifest().name`.
- [ ] B2. **Redactor hardening.** Today only headers, Bearer/JWT and a few key prefixes are hidden. A password in a JSON body (`{"password": "..."}`) or a token in a query string (`?token=...`) reaches the AI unredacted. Redact JSON keys (`password`, `token`, `secret`, `api_key`, `authorization`, `cookie`), query params with those names, and more key formats (`rk_`, `xox`, AWS `AKIA`). Tests for each, plus false-positive checks.
- [ ] B3. **Record the clicked element** (tag, text, a CSS selector) on each capture. Needed by A6 and A7.
- [ ] B4. **Flaky / `times` counters reset too often.** Every rule change (even on another endpoint) resets all call counters (`callCounter.reset()` in `injected.ts`), so "fail twice then pass" starts over. Reset only the counter of the rule that changed. Test it.
- [ ] B5. **Service worker restarts.** Check that rules, feed and the connection survive Chrome stopping the worker (`chrome://serviceworker-internals` → Stop). Fix anything lost.

**Should have**
- [ ] B6. fetch/XHR edge cases, each with a test or a documented "unsupported": `FormData` and binary bodies, `blob`/`arraybuffer`/`document` XHR responses, `xhr.timeout`, requests from iframes and web workers, redirects.
- [ ] B7. Console errors: today an error up to 2 s *before* a request is also linked to it. Link only errors during or after the call.
- [ ] B8. Replay: clear messages for replay after a page reload, under flaky rules, and with bodies that were cut at 50 KB.

---

## Person C: Extension product, UI, distribution
Owns `src/sidepanel/`, `public/manifest.json`, `build.mjs`, `demo-app/`, store listing.

**Must have**
- [ ] C1. **Fixed extension ID:** add a `key` to the manifest so the ID is the same on every machine. Needed by A1.
- [ ] C2. **Port setting at runtime.** The port is baked in at build time (`__TRIPWIRE_PORT__`). Add a setting in the side panel (stored in `chrome.storage.local`) that `connection.ts` reads and reconnects on change, so `TRIPWIRE_PORT` users do not have to rebuild.
- [ ] C3. **Show every active fault.** A fault the agent sets for a URL the app has not called yet, or with a wildcard like `*/api/*`, appears only as "2 faults on". List all rules with their pattern, profile, `times` and a delete button.
- [ ] C4. **Overrides in the UI:** let the user set `status`, `delayMs` and `body` on a fault (the server already supports them).
- [ ] C5. **Icons** (16/32/48/128) and a toolbar badge: connected/disconnected and number of active faults.

**Should have**
- [ ] C6. Per-tab view: show the current tab's calls by default, toggle for all tabs; say so when the current page is not localhost.
- [ ] C7. Feed filter (method, status) and search.
- [ ] C8. **Demo app:** add flows so every profile breaks something visible: a page that hangs on SLOW_TIMEOUT, a list that crashes on MALFORMED_JSON, a login that loops on 401, a request made with XMLHttpRequest. Add `demo-app/README.md` with the walkthrough.
- [ ] C9. UI tests with a mocked `chrome` API.

**Release**
- [ ] C10. README screenshots and a short GIF of the full loop (break → pin → agent fixes → replay).
- [ ] C11. Chrome Web Store: zip build script, listing text, privacy policy ("no data leaves your computer"), permission justifications, release workflow that attaches the zip.

---

## Order of work
1. **First:** B1 (Chrome test in CI), A1 + C1 (lock the bridge), B2 (redaction), A3 (audit). These are safety and correctness; do them before features.
2. **Then:** A2, B3–B5, C2–C5, A4–A6.
3. **Then:** the "should have" items, then release tasks (A9, A10, C10, C11), then a 0.1.0 tested on a clean machine by someone who did not write the code.

| Needs | From | For |
|---|---|---|
| Fixed extension ID (C1) | C | A1 |
| Clicked element on captures (B3) | B | A6, A7 |
| Chrome test harness (B1) | B | A5 and C9 can reuse it |
| Port setting (C2) | C | README / A4 configs |

## Definition of done (every task)
- `npm run typecheck`, `npm test` and `npm run build` pass (and `npm run test:e2e` once B1 is in).
- New logic has a test. Bug fixes have a regression test.
- The folder README is updated (file purpose, function count, inputs and outputs).
- No secret in code, logs or tests. No network call except to `127.0.0.1`.
