# mcp-server/test
Tests for the WebSocket bridge, the origin check, the stores and the regression-test generator.

## bridge.test.ts
Uses a fake extension socket to check origin rules, pinned requests, rule sync, the replay round trip and the regression-test output (test blocks themselves are not counted as functions).
Functions: 3
- `snapshot(id)` → PinnedSnapshot. Builds a sample pinned 402 checkout request with the given id.
- `connectAs(origin)` → Promise<WebSocket>. Opens a fake extension connection with the given origin and waits until it is open.
- `wait(ms)` → Promise. Waits for the given number of milliseconds.
