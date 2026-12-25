Run the Tripwire multi-agent API chaos & replay workflow using the `tripwire` MCP tools:

1. Call `get_tripwire_status`, `get_pinned_requests`, and `get_shared_notes` first, and show a concise live status table (bridge port/role, Chrome extension connected status, all connected AI clients, active faults, pinned requests, and shared notes).
2. If a flagged request is assigned to this agent (its `task`), diagnose and fix the app code while calling `report_progress` (always with its `requestId`, and with `changes` when you edited code), then call `replay_with_fault` on that `requestId` to verify the fix.
3. When collaborating with other connected agents (such as Antigravity), use `post_shared_note` and `get_shared_notes` to share findings and handoffs.
4. If Tripwire woke you for a flag: call `wait_for_task` once, do that task, and end your turn. A hook listens for the next flag. If the developer asks to listen for tasks (for example `/tripwire listen`): call `wait_for_task`, fix what it returns, verify it, report `done` or `failed` with its `requestId`, and call `wait_for_task` again. Also call it again when it says "no task yet". Stop when the developer says so.
5. Offer `export_regression_test` (`playwright` or `vitest`) and `clear_faults` when done.
