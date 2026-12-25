# mcp-server/test
Tests for the WebSocket bridge, origin and peer checks, multi-agent leader/peer coordination with shared memory, stores, the regression-test generator, and all nine MCP tools with the AI activity log.

## bridge.test.ts
Uses fake extension sockets and `BridgeCoordinator` instances to test origin rules, `/peer` security, pinned requests, rule sync, replay round trips, shared dual-client forwarding, automatic leader failover, and regression-test output (test blocks themselves are not counted as functions).
Functions: 3
- `snapshot(id)` → PinnedSnapshot. Builds a sample pinned 402 checkout request with the given id.
- `connectAs(origin)` → Promise<WebSocket>. Opens a fake extension connection with the given origin and waits until it is open.
- `wait(ms)` → Promise. Waits for the given number of milliseconds.

## tools.test.ts
Connects a real MCP client to the tools through an in-memory link, with a fake browser backend, to check the AI activity log, live bridge status (`get_tripwire_status`), and shared memory notes (`post_shared_note` / `get_shared_notes`) (test blocks themselves are not counted as functions).
Functions: 1
- `connectAi(browserIsOpen, initialSnapshots)` → Promise<{ client, activities, notes }>. Starts all nine tools with a fake browser backend and returns a connected MCP client plus captured activities and shared notes.
