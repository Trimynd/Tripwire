# mcp-server/src
The MCP server: a local WebSocket bridge to the Chrome extension, in-memory stores, the six AI-facing tools, the regression-test generator, and the entry point.

## bridge.ts
The WebSocket server the Chrome extension connects to: it checks the connection's origin, receives pinned requests, rules and sweep reports, and sends commands, replay requests and sweep requests. Class constructors are counted as functions.
Functions: 13
- `isOriginAllowed(origin, allowedExtensionId)` → boolean. Accepts only connections from a Chrome extension (and only the given extension ID, if one is set).
- `NotConnectedError.constructor()` → NotConnectedError. Creates the error that says the extension is not connected, with setup steps.
- `ExtensionBridge.constructor(options)` → ExtensionBridge. Stores the port, the stores and the optional extension ID.
- `ExtensionBridge.start()` → Promise<void>. Starts listening on 127.0.0.1; rejects with a clear message if the port is taken.
- `ExtensionBridge.stop()` → Promise<void>. Fails pending replays and sweeps, closes the connection and closes the server.
- `ExtensionBridge.isConnected()` → boolean. Returns true while the extension's socket is open.
- `ExtensionBridge.send(message)` → nothing. Sends a command to the extension; throws `NotConnectedError` if none is connected.
- `ExtensionBridge.replay(requestId)` → Promise<ReplayResult>. Asks the extension to re-run a pinned request and waits up to 10 seconds for the answer.
- `ExtensionBridge.sweep(options)` → Promise<SweepAnswer>. Asks the extension to test the open page with many faults and waits up to 55 seconds for its report.
- `ExtensionBridge.finishSweep(answer)` → nothing. Hands a sweep answer, with its report or its error, to the tool that is waiting for it.
- `ExtensionBridge.failedReplay(correlationId, requestId, error)` → ReplayResult. Builds a result that says the replay did not work.
- `ExtensionBridge.handleConnection(socket, origin)` → nothing. Checks a new connection's origin, then starts listening to its messages.
- `ExtensionBridge.handleMessage(raw)` → nothing. Handles one message: ping/pong, a pinned request, a rule sync, a replay result, or a sweep result.

## exportTest.ts
Turns a pinned failure into a ready-to-paste Playwright or Vitest regression test.
Functions: 6
- `pathOf(url)` → string. Returns only the path part of a URL.
- `planMock(snapshot)` → MockPlan. Decides what the test should fake: the active rule, or the failure that was actually seen.
- `describeScenario(snapshot)` → string. Builds a short test name such as "POST /api/checkout under 402_PAYMENT_REQUIRED".
- `buildPlaywrightTest(snapshot, plan)` → string. Writes the text of a Playwright test file.
- `buildVitestTest(snapshot, plan)` → string. Writes the text of a Vitest test file.
- `buildRegressionTest(snapshot, framework)` → string. Picks Playwright or Vitest and returns the full test file text.

## index.ts
The program entry point: reads the port, starts the WebSocket bridge and the MCP stdio server, and shuts both down cleanly.
Functions: 2
- `main()` → Promise<void>. Starts the bridge, registers the tools, connects the stdio transport and sets up the shutdown handlers.
- `shutdown()` → Promise<void>. Stops the bridge and exits the program; it does its work only once.

## log.ts
One helper that writes log lines to stderr, because stdout belongs to the MCP protocol.
Functions: 1
- `log(...parts)` → nothing. Writes a log line to stderr with a `[tripwire]` prefix.

## store.ts
In-memory storage (nothing is saved to disk) for pinned requests and for the extension's active rules.
Functions: 5
- `SnapshotStore.add(snapshot)` → nothing. Adds a pinned request at the front, replacing any copy of the same request, and keeps at most 50.
- `SnapshotStore.list(limit)` → PinnedSnapshot[]. Returns up to `limit` pinned requests, newest first.
- `SnapshotStore.findByRequestId(requestId)` → PinnedSnapshot or undefined. Finds one pinned request by the id of its request.
- `RuleStore.replaceAll(rules)` → nothing. Replaces the stored rules with the list the extension just reported.
- `RuleStore.list()` → ChaosRule[]. Returns a copy of the stored rules.

## tools.ts
Registers the six MCP tools the AI agent can call: `get_pinned_requests`, `inject_fault`, `clear_faults`, `replay_with_fault`, `run_chaos_sweep` and `export_regression_test`. The tool handlers are inline anonymous functions and are not counted.
Functions: 3
- `textResult(text)` → object. Wraps text as a normal tool answer.
- `errorResult(error)` → object. Wraps an error as a failed tool answer, with its message.
- `registerTools(server, context)` → nothing. Adds the six tools to the MCP server.
