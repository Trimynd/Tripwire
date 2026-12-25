# mcp-server/src
The MCP server: a local WebSocket bridge to the Chrome extension, multi-agent leader/peer coordination with shared memory, in-memory stores, the nine AI-facing tools, the regression-test generator, and the entry point.

## bridge.ts
WebSocket server that talks to the Chrome extension and local peer MCP servers: checks origins, tracks connected AI agents, stores pinned requests and shared notes, sends `BRIDGE_STATUS`/`PIN_ACK`/`SYNC_NOTES`, mirrors state to peers, and serves peer RPC calls. Also defines `PortInUseError` and `NotConnectedError` (constructors are not counted).
Functions: 21
- `isOriginAllowed(origin, allowedExtensionId)` → boolean. Accepts only connections from a Chrome extension (and only the given extension ID, if one is set).
- `ExtensionBridge.start()` → Promise (nothing on success). Starts listening on 127.0.0.1 and throws `PortInUseError` if the port is already taken.
- `ExtensionBridge.stop()` → Promise. Fails pending replays, closes peer and extension connections, and closes the server.
- `ExtensionBridge.isConnected()` → boolean. True while the extension's socket is open.
- `ExtensionBridge.setLeaderAgent(agent)` → nothing. Updates the leader AI client's identity and broadcasts status to Chrome.
- `ExtensionBridge.listAgents()` → ConnectedAgent[]. Returns the leader and every connected peer agent.
- `ExtensionBridge.getHealth()` → BridgeHealthSnapshot. Returns extension connection state, connected agents, counts, activity, and active rules.
- `ExtensionBridge.recordActivity(agentName, action)` → nothing. Records the latest agent action and pushes status to Chrome.
- `ExtensionBridge.postSharedNote(input)` → SharedNote. Saves a note in shared memory, mirrors to peers, and pushes to Chrome.
- `ExtensionBridge.listSharedNotes(options)` → SharedNote[]. Lists shared notes with optional topic/recipient filtering.
- `ExtensionBridge.clearSharedNotes()` → nothing. Empties shared notes, mirrors to peers, and updates Chrome.
- `ExtensionBridge.send(message)` → nothing. Sends a command to the extension; throws `NotConnectedError` if none is connected.
- `ExtensionBridge.replay(requestId)` → Promise<ReplayResult>. Asks the extension to re-run a pinned request and waits up to 10 seconds for the answer.
- `ExtensionBridge.sendIfConnected(message)` → nothing. Sends a message to Chrome when connected; skips when offline.
- `ExtensionBridge.pushStatusToExtension()` → nothing. Pushes `BRIDGE_STATUS` to Chrome.
- `ExtensionBridge.pushNotesToExtension()` → nothing. Pushes `SYNC_NOTES` to Chrome.
- `ExtensionBridge.mirrorStateToPeers(target)` → nothing. Mirrors snapshots and shared notes to peers for lossless failover.
- `ExtensionBridge.failedReplay(correlationId, requestId, error)` → ReplayResult. Builds a failed replay result.
- `ExtensionBridge.handleConnection(socket, origin)` → nothing. Verifies a Chrome extension connection, sends initial status/notes, and listens for messages.
- `ExtensionBridge.handlePeerConnection(socket)` → nothing. Registers a secondary `tripwire-mcp` peer socket, mirrors state, and listens for RPC calls.
- `ExtensionBridge.handlePeerMessage(socket, raw)` → Promise<void>. Executes one forwarded RPC call from a peer MCP server and sends back the JSON reply.
- `ExtensionBridge.handleMessage(raw)` → nothing. Handles one message from Chrome (ping/pong, pin + ACK, rule sync, shared note, or replay result).

## peer.ts
Leader/peer coordinator so multiple AI clients (Claude Code, Antigravity, Cursor, etc.) can run `tripwire-mcp` simultaneously, register their identity, share one Chrome extension and shared memory, and fail over without losing state.
Functions: 24
- `isPeerConnection(url, origin, peerHeader)` → boolean. Accepts only local `/peer` connections with no `Origin` header and `x-tripwire-peer: 1`.
- `parsePeerRequest(raw)` → PeerRequest or null. Parses raw WebSocket text into a peer RPC request.
- `parseLeaderFrame(raw)` → PeerResponse or PeerMirrorEvent or null. Parses a reply or state mirror frame from the leader.
- `BridgeCoordinator.port()` → number. Returns the configured TCP port.
- `BridgeCoordinator.mode()` → CoordinatorMode. Returns `"leader"`, `"peer"`, `"port-conflict"`, or `"stopped"`.
- `BridgeCoordinator.getClientName()` → string. Returns the connected AI client's name.
- `BridgeCoordinator.ownAgentRecord()` → ConnectedAgent. Builds this process's agent record.
- `BridgeCoordinator.setClientIdentity(name, version)` → nothing. Stores client info from MCP initialize and notifies the leader/extension.
- `BridgeCoordinator.start()` → Promise<void>. Starts as leader when the port is free, or joins the running leader as a peer.
- `BridgeCoordinator.stop()` → Promise<void>. Stops the leader server or peer socket and fails pending forwarded calls.
- `BridgeCoordinator.getHealth()` → Promise<BridgeHealthSnapshot>. Returns bridge health locally or via the leader.
- `BridgeCoordinator.listSnapshots(limit, options)` → Promise<PinnedSnapshot[]>. Lists pinned snapshots (filtered by target agent) locally or via the leader.
- `BridgeCoordinator.findSnapshot(requestId)` → Promise<PinnedSnapshot | undefined>. Finds one snapshot locally or via the leader.
- `BridgeCoordinator.sendToExtension(message)` → Promise<void>. Sends a command to the extension locally or via the leader.
- `BridgeCoordinator.replay(requestId)` → Promise<ReplayResult>. Replays a pinned request locally or via the leader.
- `BridgeCoordinator.postSharedNote(input)` → Promise<SharedNote>. Posts a note to shared memory locally or via the leader.
- `BridgeCoordinator.listSharedNotes(options)` → Promise<SharedNote[]>. Lists shared memory notes locally or via the leader.
- `BridgeCoordinator.recoverIfNeeded()` → Promise<void>. Re-tries leader/peer startup if a previous port conflict cleared up.
- `BridgeCoordinator.becomeLeaderOrPeer()` → Promise<void>. Tries to bind the port as leader, falling back to peer or port-conflict mode.
- `BridgeCoordinator.connectToLeader()` → Promise<boolean>. Connects to an existing Tripwire leader and registers this agent.
- `BridgeCoordinator.waitForOpen(socket, timeoutMs)` → Promise<boolean>. Waits for a WebSocket to open within a timeout.
- `BridgeCoordinator.callLeader(payload)` → Promise<unknown>. Sends one RPC command to the leader or rejects with a clear error.
- `BridgeCoordinator.sendRpcOnSocket(socket, payload, timeoutMs)` → Promise<unknown>. Sends a JSON RPC message and awaits the reply.
- `BridgeCoordinator.handleLeaderMessage(raw)` → nothing. Applies leader state mirrors or resolves pending peer RPC promises.
- `BridgeCoordinator.handlePeerDisconnect(closedSocket)` → nothing. Cleans up a dropped peer socket and schedules automatic leader takeover.
- `BridgeCoordinator.rejectAllPending(reason)` → nothing. Rejects every in-flight peer RPC call.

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
Program entry point: reads the port, starts the bridge coordinator, connects the MCP stdio server, wires `oninitialized` client identity reporting, and shuts down cleanly.
Functions: 2
- `main()` → Promise<void>. Starts the coordinator and MCP server, registers the tools, and wires shutdown handlers.
- `shutdown()` → Promise<void>. Stops the coordinator and exits the program; it runs only once.

## log.ts
One helper that writes log lines to stderr, because stdout belongs to the MCP protocol.
Functions: 1
- `log(...parts)` → nothing. Writes a log line to stderr.

## store.ts
In-memory storage for pinned requests, active rules, and shared agent notes, plus target-agent matching helpers.
Functions: 14
- `normalizeAgentName(name)` → string. Normalizes an agent name for case/punctuation-insensitive matching.
- `matchesTargetAgent(targetAgent, callerName)` → boolean. True when a pin or note targets all agents or matches `callerName`.
- `SnapshotStore.add(snapshot)` → nothing. Adds a pinned request at the front, replacing duplicates, capped at 50.
- `SnapshotStore.replaceAll(snapshots)` → nothing. Replaces stored snapshots (for peer mirroring).
- `SnapshotStore.list(limit)` → PinnedSnapshot[]. Returns up to `limit` snapshots, newest first.
- `SnapshotStore.listForAgent(limit, agentName, includeOtherAgents)` → PinnedSnapshot[]. Returns snapshots assigned to all agents or `agentName`.
- `SnapshotStore.count()` → number. Returns total stored snapshots.
- `SnapshotStore.findByRequestId(requestId)` → PinnedSnapshot or undefined. Finds one snapshot by request id.
- `RuleStore.replaceAll(rules)` → nothing. Replaces stored rules with the extension's list.
- `RuleStore.list()` → ChaosRule[]. Returns a copy of stored rules.
- `SharedNoteStore.add(note)` → nothing. Adds a shared note at the front, capped at 50.
- `SharedNoteStore.replaceAll(notes)` → nothing. Replaces stored notes (for peer mirroring).
- `SharedNoteStore.clear()` → nothing. Clears all shared notes.
- `SharedNoteStore.count()` → number. Returns total stored notes.
- `SharedNoteStore.list(options)` → SharedNote[]. Lists notes filtered by topic, recipient, and limit.

## tools.ts
Registers all nine MCP tools (`get_tripwire_status`, `get_pinned_requests`, `inject_fault`, `clear_faults`, `replay_with_fault`, `export_regression_test`, `post_shared_note`, `get_shared_notes`, `report_progress`) backed by a `TripwireBackend`, logging activity to the side panel.
Functions: 6
- `textResult(text)` → ToolResult. Wraps text as a normal tool answer.
- `errorResult(message)` → ToolResult. Wraps an error as a failed tool answer.
- `registerTools(server, context)` → nothing. Adds all nine tools to the MCP server.
- `registerTools.callerName()` → string. Returns the calling MCP client's name.
- `registerTools.showActivity(activity)` → Promise<void>. Sends an `AI_ACTIVITY` entry to the extension.
- `registerTools.runTool(title, action)` → Promise<ToolResult>. Runs a tool handler, catches errors, and logs outcome to the side panel.
