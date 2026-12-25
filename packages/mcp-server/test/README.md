# mcp-server/test
Tests for the WebSocket bridge, origin and peer checks, the task board, waking a sleeping AI, multi-agent leader/peer coordination with shared memory, stores, the regression-test generator, and all ten MCP tools with the AI activity log.

## bridge.test.ts
Uses fake extension sockets, `TaskBoard`, and `BridgeCoordinator` instances to test origin rules, `/peer` security, pinned requests, rule and paused-AI sync, task hand-out, replay round trips, shared dual-client forwarding (including `wait_for_task`), automatic leader failover, regression-test output (test blocks themselves are not counted as functions), and the "waking a sleeping AI" tests. Those check that a sleeping AI with a ready wake-up script is woken once per flag, keeps that flag, is not woken again when it ignores the flag, and is told when its app closes.
Functions: 5
- `snapshot(id)` → PinnedSnapshot. Builds a sample pinned 402 checkout request with the given id.
- `connectAs(origin)` → Promise<WebSocket>. Opens a fake extension connection with the given origin and waits until it is open.
- `wait(ms)` → Promise. Waits for the given number of milliseconds.
- `taskOf(id)` → string. Used by the TaskBoard tests: returns "status agentName" of one flagged request.
- `flag(id)` → nothing. Used by the TaskBoard tests: flags a request and hands out tasks to the test AIs.

## tools.test.ts
Connects a real MCP client to the tools through an in-memory link, with a fake browser backend, to check the AI activity log (including each step's link to its flag and any code changes), live bridge status (`get_tripwire_status`), shared memory notes (`post_shared_note` / `get_shared_notes`), and malformed activity checks (test blocks themselves are not counted as functions).
Functions: 1
- `connectAi(browserIsOpen, initialSnapshots)` → Promise<{ client, activities, notes }>. Starts all ten tools with a fake browser backend and returns a connected MCP client plus captured activities and shared notes.
