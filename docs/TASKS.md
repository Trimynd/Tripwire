# Work split: 3 people, to full completion

**Where we are:** the first draft exists and builds. Shared contract, MCP server, Chrome extension (page layer, background worker, side panel) and the demo app are written. 33 unit tests pass. **Nobody has run the extension in a real Chrome yet.** Everything below is what stands between this draft and a release people can install.

Rules for everyone: read [CONTRIBUTING.md](../CONTRIBUTING.md). Local only (127.0.0.1), no telemetry. Strict TypeScript, readable code, a comment above every function. One small pull request per task. Run `npm run typecheck && npm test && npm run build` before each one.

**Contracts (change only after telling the other two):** `packages/shared/src/*` and `packages/extension/src/messages.ts`.

---

## Person A: MCP server, AI clients, release pipeline
Owns `packages/mcp-server`, `.github/`, root docs, npm publishing.

**Phase 1: prove it works with real AI clients**
- [ ] A1. Run the server in Claude Code, Cursor, VS Code, Gemini CLI and Codex CLI. Confirm all 5 tools appear and work. Write the exact working config for each into the README (a table).
- [ ] A2. End-to-end stdio test: start `dist/index.js`, connect with the MCP SDK client, fake the extension with a WebSocket (reuse `bridge.test.ts` helpers), call all 5 tools. Runs in CI.
- [ ] A3. Make `CHAOSBRIDGE_PORT` work end to end together with Person C's port setting (agree on one source of truth, see C2).

**Phase 2: quality**
- [ ] A4. Check generated tests: write a test that generates a Playwright and a Vitest file for each of the 7 profiles and type-checks / runs them. Fix any that fail.
- [ ] A5. Add a trigger hint to `export_regression_test` output (the button or form that caused the call, if the snapshot has it; needs one extra field from B3).
- [ ] A6. Tool descriptions: test that an agent understands them. Tighten wording so agents pick the right tool and know what `urlPattern` means.
- [ ] A7. Optional: `list_active_faults` tool and a pinned-requests MCP resource.

**Phase 3: release**
- [ ] A8. npm publish pipeline for `chaosbridge-mcp`: `npm pack` dry run, check `files`, `bin`, size, `npx` smoke test on a clean machine. GitHub Action that publishes on a version tag.
- [ ] A9. `SECURITY.md`, issue and PR templates, `CHANGELOG.md`, a version policy, and an architecture diagram for the README.
- [ ] A10. Add lint (ESLint) and formatting (Prettier) to the repo and CI. Fix what they find.

---

## Person B: Browser engine, correctness, automated Chrome tests
Owns `packages/extension/src/injected.ts`, `content.ts`, `background.ts`, `redactor.ts`, `pageHelpers.ts`, tests.

**Phase 1: get it working for real (do this first, everyone else is waiting on it)**
- [ ] B1. Load the extension in Chrome and run the demo walkthrough from the README. Fix every bug found. Write each bug as a test where possible.
- [ ] B2. **Automated Chrome test:** a Playwright test that launches Chromium with the extension loaded, opens the demo, starts the server, injects a 402, clicks Pay, pins, and checks the server received a redacted snapshot; then replays. This replaces manual testing for everybody. Runs in CI.
- [ ] B3. Fix the first-request race: the page may call the API before it has received its rules. Make `injected.ts` wait briefly (for example up to 100 ms) for the first rules sync before sending the first request. Also record the clicked element (tag, text) on each capture, for A5.

**Phase 2: edge cases**
- [ ] B4. fetch/XHR edge cases, each with a test: `Request` objects with bodies, `FormData`, `Blob` and binary responses, `AbortController` cancel during an injected delay, `text/event-stream`, redirects, requests from iframes and web workers (decide: support or document as unsupported).
- [ ] B5. XHR simulation: check `responseType` values (`json`, `arraybuffer`, `blob`, `document`), `onload` vs `addEventListener`, `abort()`, and `timeout`.
- [ ] B6. Redactor hardening: also redact JSON keys such as `password`, `token`, `secret`, `api_key`, query-string params, and more key formats (`rk_`, `xox`, AWS `AKIA`). Add tests including false-positive checks. Add a fuzz-style test that no secret from a fixture list survives `redactRequest`.
- [ ] B7. Replay robustness: replay after page reload (explain clearly), replay under flaky rules (counter behaviour), replay of requests with large bodies.
- [ ] B8. Service worker lifetime: test that rules, feed and connection survive the worker being stopped and restarted (`chrome://serviceworker-internals`). Fix any lost state.

---

## Person C: Extension product, UI and distribution
Owns `packages/extension/src/sidepanel/`, `public/manifest.json`, `build.mjs`, `demo-app/`, screenshots and store listing.

**Phase 1: settings and identity**
- [ ] C1. Fixed extension ID: add a `key` to the manifest so the ID is the same on every machine, then document it for `CHAOSBRIDGE_EXTENSION_ID`.
- [ ] C2. Settings: an options page (or a section in the side panel) to change the server port, stored in `chrome.storage.local`. `connection.ts` reads it and reconnects on change. Agree the rule with A3.
- [ ] C3. Icons (16, 32, 48, 128) and a toolbar badge that shows connected / disconnected / number of active faults.

**Phase 2: UI**
- [ ] C4. Show the list of active faults with delete buttons. Let the user set `status`, `delayMs` and `body` overrides (the server's `inject_fault` already supports them).
- [ ] C5. Feed polish: filter by method or status, search, clear feed, group by endpoint, empty and error states, a clear message when the server is not running (with the command to start it). Keyboard and screen-reader basics. Dark mode check.
- [ ] C6. Per-tab behaviour: show only the current tab's requests by default, with a toggle for all tabs. Tell the user when the current page is not a localhost page.
- [ ] C7. UI tests (component tests with a mocked `chrome` API).

**Phase 3: demo and distribution**
- [ ] C8. Demo app: add 2 or 3 more buggy flows (a slow page that needs a timeout, a list that breaks on malformed JSON, a login that loops on 401) so every profile has something to break. Add `demo-app/README.md` with the walkthrough.
- [ ] C9. README: screenshots and a short screen recording (GIF) of the full loop.
- [ ] C10. Chrome Web Store package: a zip build script, store listing text, a short privacy policy ("no data leaves your computer"), and a permissions justification. Add a release workflow that attaches the zip to a GitHub release.

---

## Order of work and hand-offs
1. **Week 1:** B1, B2, B3 first. Meanwhile A1 to A3 and C1 to C3. Merge B1 before anyone starts large UI or release work, so we stop building on a broken base.
2. **Week 2:** B4 to B8, A4 to A7, C4 to C8.
3. **Week 3:** A8 to A10, C9, C10, then a release candidate (version 0.1.0) tested on a clean machine by someone who did not write the code.

| Needs | From | For |
|---|---|---|
| B2 (Chrome automation) | B | A2 and C7 can use the same harness; everyone stops testing by hand |
| Click info on captures (B3) | B | A5 |
| Port setting (C2) | C | A3 |
| Fixed extension ID (C1) | C | A's docs and the server's `CHAOSBRIDGE_EXTENSION_ID` |

## Definition of done (every task)
- `npm run typecheck`, `npm test` and `npm run build` pass.
- New logic has a test. Bug fixes have a regression test.
- The folder README is updated (file purpose, function count, inputs and outputs).
- No secret in code, logs or tests. No network call except to `127.0.0.1`.
- Release is done when someone who did not write the code can install from the README alone and finish the demo walkthrough with a real AI agent.
