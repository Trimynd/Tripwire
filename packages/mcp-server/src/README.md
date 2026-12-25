# mcp-server/src
The MCP server: a local WebSocket bridge to the Chrome extension, multi-agent leader/peer coordination with shared memory, a task board that hands flagged requests to AIs (including waking sleeping AIs), a wake-up script for AI apps, in-memory stores, the ten AI-facing tools, the regression-test generator, and the entry point.

## bridge.ts
WebSocket server that talks to the Chrome extension and local peer MCP servers: checks origins, tracks connected AI agents, stores pinned requests and shared notes, runs the task board (who is listening, who gets each flag), sends `BRIDGE_STATUS` and `SYNC_NOTES` to Chrome, mirrors state to peers, and serves peer RPC calls, including the `watch` action from the wake-up script. Also defines `PortInUseError` and `NotConnectedError` (constructors are not counted).
Functions: 27
- `isOriginAllowed(origin, allowedExtensionId)` → boolean. Accepts only connections from a Chrome extension (and only the given extension ID, if one is set).
- `ExtensionBridge.start()` → Promise (nothing on success). Starts listening on 127.0.0.1 and throws `PortInUseError` if the port is already taken.
- `ExtensionBridge.stop()` → Promise. Fails pending replays, stops listening AIs, closes peer and extension connections, and closes the server.
- `ExtensionBridge.isConnected()` → boolean. True while the extension's socket is open.
- `ExtensionBridge.setLeaderAgent(agent)` → nothing. Updates the leader AI client's identity, then refreshes tasks and status.
- `ExtensionBridge.listAgents()` → ConnectedAgent[]. Returns the leader and every connected peer agent, each with its availability (busy, listening, or idle).
- `ExtensionBridge.waitForTask(agent, waitMs)` → Promise<PinnedSnapshot or null>. Waits until this AI gets a flagged request, or returns null after `waitMs`.
- `ExtensionBridge.cancelWait(agentId)` → nothing. Stops an AI from waiting for a task, then hands out tasks again.
- `ExtensionBridge.updateTask(requestId, status, agent)` → nothing. Records that an AI started, finished, or failed a flagged request, then hands out the next one.
- `ExtensionBridge.refreshTasks()` → nothing. Hands out waiting tasks, then mirrors state to peers and pushes status to Chrome. Call it after anything about tasks changes.
- `ExtensionBridge.getHealth()` → BridgeHealthSnapshot. Returns extension connection state, connected agents, tasks, counts, last activity, and active rules.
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
- `ExtensionBridge.handleConnection(socket, origin)` → nothing. Verifies a Chrome extension connection, sends initial status and notes, and listens for messages.
- `ExtensionBridge.handlePeerConnection(socket)` → nothing. Registers a secondary `tripwire-mcp` peer socket, mirrors state, and listens for RPC calls.
- `ExtensionBridge.handlePeerMessage(socket, raw)` → Promise<void>. Runs one forwarded RPC call from a peer MCP server (hello, register, watch, wait or cancel for a task, update a task, and the rest) and sends back the JSON reply.
- `ExtensionBridge.handleMessage(raw)` → nothing. Handles one message from Chrome: ping/pong, a flag (`PIN_REQUEST`, which joins the task board), rule and paused-AI sync (`SYNC_STATE`), a shared note, clear notes, or a replay result.
- `sendReply(reply)` → nothing. Nested helper inside `handlePeerMessage`: sends one JSON reply if the socket is still open.
- `onAnswer(result)` → nothing. Nested helper inside `handlePeerMessage`: sends the watch answer ("flag", "replaced", or "not-connected") back to the wake-up script.

## peer.ts
Leader/peer coordinator so multiple AI clients (Claude Code, Antigravity, Cursor, etc.) can run `tripwire-mcp` simultaneously, register their identity, share one Chrome extension and shared memory, and fail over without losing state. Also holds the `TripwireBackend` interface that the tools use, and the list of peer request types (including `watch`).
Functions: 31
- `isPeerConnection(url, origin, peerHeader)` → boolean. Accepts only local `/peer` connections with no `Origin` header and `x-tripwire-peer: 1`.
- `parsePeerRequest(raw)` → PeerRequest or null. Parses raw WebSocket text into a peer RPC request (any of the actions, including `watch`).
- `parseLeaderFrame(raw)` → PeerResponse or PeerMirrorEvent or null. Parses a reply or state mirror frame from the leader.
- `BridgeCoordinator.port()` → number. Returns the configured TCP port.
- `BridgeCoordinator.mode()` → CoordinatorMode. Returns `"leader"`, `"peer"`, `"port-conflict"`, or `"stopped"`.
- `BridgeCoordinator.getClientName()` → string. Returns the connected AI client's name.
- `BridgeCoordinator.ownAgentRecord()` → ConnectedAgent. Builds this process's agent record.
- `BridgeCoordinator.setClientIdentity(name, version)` → nothing. Stores client info from MCP initialize and notifies the leader or extension.
- `BridgeCoordinator.start()` → Promise<void>. Starts as leader when the port is free, or joins the running leader as a peer.
- `BridgeCoordinator.stop()` → Promise<void>. Stops the leader server or peer socket and fails pending forwarded calls.
- `BridgeCoordinator.getHealth()` → Promise<BridgeHealthSnapshot>. Returns bridge health locally or via the leader.
- `BridgeCoordinator.listSnapshots(limit, options)` → Promise<PinnedSnapshot[]>. Lists pinned snapshots (filtered by target agent) locally or via the leader.
- `BridgeCoordinator.findSnapshot(requestId)` → Promise<PinnedSnapshot | undefined>. Finds one snapshot locally or via the leader.
- `BridgeCoordinator.sendToExtension(message)` → Promise<void>. Sends a command to the extension locally or via the leader.
- `BridgeCoordinator.replay(requestId)` → Promise<ReplayResult>. Replays a pinned request locally or via the leader.
- `BridgeCoordinator.postSharedNote(input)` → Promise<SharedNote>. Posts a note to shared memory locally or via the leader.
- `BridgeCoordinator.listSharedNotes(options)` → Promise<SharedNote[]>. Lists shared memory notes locally or via the leader.
- `BridgeCoordinator.waitForTask(waitMs, signal)` → Promise<PinnedSnapshot or null>. Waits up to `waitMs` for a flagged request; stops early when `signal` is aborted, and waits again with a new leader if one takes over.
- `BridgeCoordinator.cancelWait()` → nothing. Tells the leader that this AI no longer waits for a task.
- `BridgeCoordinator.updateTask(requestId, status)` → Promise<void>. Records that this AI started, finished, or failed a flagged request.
- `BridgeCoordinator.recoverIfNeeded()` → Promise<void>. Re-tries leader/peer startup if a previous port conflict cleared up.
- `BridgeCoordinator.becomeLeaderOrPeer()` → Promise<void>. Tries to bind the port as leader, falling back to peer or port-conflict mode.
- `BridgeCoordinator.connectToLeader()` → Promise<boolean>. Connects to an existing Tripwire leader and registers this agent.
- `BridgeCoordinator.waitForOpen(socket, timeoutMs)` → Promise<boolean>. Waits for a WebSocket to open within a timeout.
- `BridgeCoordinator.callLeader(payload, timeoutMs)` → Promise<unknown>. Sends one RPC command to the leader or rejects with a clear error.
- `BridgeCoordinator.sendRpcOnSocket(socket, payload, timeoutMs)` → Promise<unknown>. Sends a JSON RPC message and awaits the reply.
- `BridgeCoordinator.handleLeaderMessage(raw)` → nothing. Applies leader state mirrors or resolves pending peer RPC promises.
- `BridgeCoordinator.handlePeerDisconnect(closedSocket)` → nothing. Cleans up a dropped peer socket and schedules automatic leader takeover.
- `BridgeCoordinator.rejectAllPending(reason)` → nothing. Rejects every in-flight peer RPC call.
- `cancel()` → nothing. Nested helper inside `waitForTask`: calls `cancelWait` when the signal is aborted.
- `finish(result)` → nothing. Nested helper inside `waitForOpen`: settles the wait once and clears its timer.

## tasks.ts
The task board: decides which AI works on which flagged request. The leader gets a flag unless it is busy or switched off, then a free peer gets it. An AI that is listening goes first, because only that AI can start right away. "Listening" means either it is inside `wait_for_task`, or a wake-up script (watch.ts) is ready to wake it. A sleeping AI with a ready script is woken once per flag and then keeps that flag.
Functions: 19
- `TaskBoard.setPausedAgents(names)` → nothing. Replaces the list of AI names the developer switched off.
- `TaskBoard.addTask(snapshot)` → nothing. Stores a newly flagged request as queued (a request an AI is already working on stays with that AI).
- `TaskBoard.startWaiting(agent, onTask)` → nothing. Marks an AI as listening; `onTask` is called once with a task, or with null when the AI should stop. Any task the AI was still on is marked failed.
- `TaskBoard.closeOldTasks(agent)` → nothing. Marks as failed any task this AI was still working on, because asking for new work means the old one is over.
- `TaskBoard.startWatching(agentName, turnEnded, agents, onAnswer)` → nothing. Remembers a wake-up script for an AI name; an older script for the same name is told "replaced". When the AI's turn just ended and only one chat of it is open, its old task is closed.
- `TaskBoard.stopWatching(agentName, onAnswer)` → nothing. Forgets a wake-up script, unless a newer one has taken over.
- `TaskBoard.dismissLostWatchers(agents)` → nothing. Tells the wake-up scripts of AIs that are no longer connected to answer "not-connected", so they exit.
- `TaskBoard.stopWaiting(agentId)` → nothing. Stops an AI from listening and tells its callback null.
- `TaskBoard.stopAllWaiting()` → nothing. Stops every listening AI (the server is closing).
- `TaskBoard.updateTask(requestId, status, agent)` → nothing. Records what an AI said about a flagged request; does nothing if the request is not flagged.
- `TaskBoard.assignTasks(agents, returnLostWork)` → nothing. Hands out every task that has not started: listening AIs first (including AIs that can be woken), then the rest in order (leader first). Skips AIs that are switched off or busy. When `returnLostWork` is true, tasks of AIs that have left go back in the queue.
- `TaskBoard.giveTask(snapshot, agent)` → nothing. Gives one flag to one AI: starts it if it is listening, or wakes it if a wake-up script is ready. Never wakes the same AI twice for the same flag.
- `TaskBoard.canWake(agent)` → boolean. True when a wake-up script is ready for this AI.
- `TaskBoard.wasJustWokenFor(agent, snapshot)` → boolean. True when this AI was woken for this flag within the last 120 seconds, so no other AI may take it yet.
- `TaskBoard.availabilityOf(agentId)` → AgentAvailability. Says whether an AI is `busy`, `listening`, or `idle`.
- `TaskBoard.summaries()` → TaskSummary[]. Returns every task (request id, status, AI name) without the request data, for the side panel.
- `TaskBoard.acceptsTasks(agent)` → boolean. True when the developer left this AI switched on.
- `TaskBoard.isBusy(agentId)` → boolean. True when this AI has started a task and not finished it.
- `TaskBoard.isWorkingOn(agentId, snapshot)` → boolean. True when this AI is working on this flagged request.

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
Functions: 15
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
Registers all ten MCP tools (`get_tripwire_status`, `get_pinned_requests`, `wait_for_task`, `inject_fault`, `clear_faults`, `replay_with_fault`, `export_regression_test`, `post_shared_note`, `get_shared_notes`, `report_progress`) backed by a `TripwireBackend`, logging each call to the side panel's Agents view. It also holds the instructions sent to each AI on connect. `wait_for_task` waits 150 seconds by default (`waitSeconds` changes it), because Antigravity stops a tool call after 180 seconds. `report_progress` accepts an optional `requestId` (ties the step to that flag's own log) and optional `changes` (code before and after). Tools that work on a flag pass its `requestId` to the log too.
Functions: 6
- `textResult(text)` → ToolResult. Wraps text as a normal tool answer.
- `errorResult(message)` → ToolResult. Wraps an error as a failed tool answer.
- `registerTools(server, context)` → nothing. Adds all ten tools to the MCP server.
- `registerTools.callerName()` → string. Returns the calling MCP client's name.
- `registerTools.showActivity(activity)` → Promise<void>. Sends an `AI_ACTIVITY` entry to the extension.
- `registerTools.runTool(title, action, requestId?)` → Promise<ToolResult>. Runs a tool handler, catches errors, and logs the outcome to the side panel, tagged with the flag's `requestId` when one is given.

## watch.ts
The wake-up script. The AI app starts it as a hook (`node watch.js <agent name> [--turn-ended] [--json]`). It waits without using any AI tokens, and when a flag arrives it prints a message that wakes the AI and exits. Claude Code wakes on exit code 2 with the message on stderr; Antigravity (`--json`) gets a `continue` decision on stdout. If the developer pressed Stop, it exits so the AI really stops.
Functions: 4
- `wait(ms)` → Promise<void>. Pauses for the given number of milliseconds.
- `waitForAnswer(port, agentName, turnEnded)` → Promise<WatchAnswer>. Asks the Tripwire server to answer when a flag comes; returns "not-connected" when the connection fails.
- `readHookEvent()` → Promise<{ terminationReason? }>. Reads the event the AI app sends on stdin; returns an empty object when there is none.
- `main()` → Promise<void>. Waits for a flag, wakes the AI, and exits; it gives up after 60 seconds without a connection to Tripwire.
