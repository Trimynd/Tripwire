Run the Tripwire multi-agent API chaos & replay workflow using the `tripwire` MCP tools:

1. Call `get_tripwire_status`, `get_pinned_requests`, and `get_shared_notes` first, and show a concise live status table (bridge port/role, Chrome extension connected status, all connected AI clients, active faults, pinned requests, and shared notes).
2. If a failure is pinned for this agent (or for all agents), diagnose and fix the app code while calling `report_progress`, then call `replay_with_fault` on that `requestId` to verify the fix.
3. When collaborating with other connected agents (such as Antigravity), use `post_shared_note` and `get_shared_notes` to share findings and handoffs.
4. Offer `export_regression_test` (`playwright` or `vitest`) and `clear_faults` when done.
