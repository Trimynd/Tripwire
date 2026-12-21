# mcp-server/src
The MCP server: a local WebSocket bridge to the Chrome extension, in-memory stores, the five AI-facing tools, the regression-test generator, and the entry point.

## bridge.ts
WebSocket server that talks to the Chrome extension: checks the connection's origin, receives pinned requests and rules, and sends commands and replay requests. Also defines the `NotConnectedError` class (its constructor is not counted).
Functions: 9
- `isOriginAllowed(origin, allowedExtensionId)` → boolean. Accepts only connections from a Chrome extension (and only the given extension ID, if one is set).
- `ExtensionBridge.start()` → Promise (nothing on success). Starts listening on 127.0.0.1 and fails with a clear message if the port is in use.
- `ExtensionBridge.stop()` → Promise. Fails pending replays, closes the connection and closes the server.
- `ExtensionBridge.isConnected()` → boolean. True while the extension's socket is open.
- `ExtensionBridge.send(message)` → nothing. Sends a command to the extension; throws `NotConnectedError` if none is connected.
- `ExtensionBridge.replay(requestId)` → Promise<ReplayResult>. Asks the extension to re-run a pinned request and waits up to 10 seconds for the answer.
- `ExtensionBridge.failedReplay(correlationId, requestId, error)` → ReplayResult. Builds a result that says the replay did not work.
- `ExtensionBridge.handleConnection(socket, origin)` → nothing. Checks a new connection's origin, then starts listening to its messages.
- `ExtensionBridge.handleMessage(raw)` → nothing. Handles one message: ping/pong, pinned request, rule sync, or replay result.

## exportTest.ts
Turns a pinned failure into a ready-to-paste Playwright or Vitest regression test.
Functions: 6
- `pathOf(url)` → string. Returns only the path part of a URL.
- `planMock(snapshot)` → MockPlan. Decides what the test should fake: the active rule, or the failure that was actually seen.
- `describeScenario(snapshot)` → string. Builds a short test name such as "POST /api/checkout under 402_PAYMENT_REQUIRED".
- `buildPlaywrightTest(snapshot, plan)` → string. Writes the text of a Playwright test.
- `buildVitestTest(snapshot, plan)` → string. Writes the text of a Vitest test.
- `buildRegressionTest(snapshot, framework)` → string. Picks Playwright or Vitest and returns the full test file text.

## index.ts
Program entry point: reads the port, starts the WebSocket bridge and the MCP stdio server, and shuts both down cleanly.
Functions: 2
- `main()` → Promise<void>. Starts everything, registers the tools and sets up the shutdown handlers.
- `shutdown()` → Promise<void>. Stops the bridge and exits the program; it runs only once.

## log.ts
One helper that writes log lines to stderr, because stdout belongs to the MCP protocol.
Functions: 1
- `log(...parts)` → nothing. Writes a log line to stderr.

## store.ts
In-memory storage (nothing saved to disk) for pinned requests and for the extension's active rules.
Functions: 5
- `SnapshotStore.add(snapshot)` → nothing. Adds a pinned request at the front, replacing any duplicate, and keeps at most 50.
- `SnapshotStore.list(limit)` → PinnedSnapshot[]. Returns up to `limit` pinned requests, newest first.
- `SnapshotStore.findByRequestId(requestId)` → PinnedSnapshot or undefined. Finds one pinned request by its request id.
- `RuleStore.replaceAll(rules)` → nothing. Replaces the stored rules with the list the extension just reported.
- `RuleStore.list()` → ChaosRule[]. Returns a copy of the stored rules.

## tools.ts
Registers the five MCP tools the AI agent can call (`get_pinned_requests`, `inject_fault`, `clear_faults`, `replay_with_fault`, `export_regression_test`). The tool handlers are inline anonymous functions and are not counted.
Functions: 3
- `textResult(text)` → object. Wraps text as a normal tool answer.
- `errorResult(error)` → object. Wraps an error as a failed tool answer, with its message.
- `registerTools(server, context)` → nothing. Adds the five tools to the MCP server.
