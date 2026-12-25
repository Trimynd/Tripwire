---
name: tripwire
description: >-
  Run the Tripwire multi-agent API chaos & replay workflow: display live bridge
  status and connected AI clients, read pinned browser failures and shared
  agent notes, fix bugs, replay requests, and export regression tests.
---

# Tripwire Multi-Agent Workflow (`/tripwire`)

Use the `tripwire_tripwire` MCP tools to inspect live status, coordinate across connected AI agents (Antigravity, Claude Code, Cursor, etc.), and debug pinned localhost API failures.

## Step 1: Always start with a live status summary
Call these tools first:
1. `get_tripwire_status` — bridge port, role (`leader` / `peer`), Chrome extension connected status, **every connected AI client**, active faults, pin count, and shared note count.
2. `get_pinned_requests` — pinned failures assigned to all agents or specifically to this agent.
3. `get_shared_notes` — any handoff notes or findings left by other connected agents or the developer.

Render a concise status table right at the top of your reply so the developer can immediately see whether Chrome is connected, which AI clients are attached, what faults are active, and what is pinned.

## Step 2: Fix, coordinate, and verify
- **If a flagged request is assigned to you** (its `task`): diagnose and fix the app code, calling `report_progress` as you work (always with its `requestId`, and with `changes` when you edited code), then call `replay_with_fault` on the `requestId` to verify no new console errors occur.
- **If collaborating with another agent** (e.g. Claude Code + Antigravity): use `post_shared_note` (`to: "<agent>"` or omit `to` for all agents) to share findings, file ownership, or handoffs in Tripwire's local shared memory.
- **If nothing is pinned yet**: tell the developer the bridge is ready and offer to inject a fault (`inject_fault`) or wait for them to click **Flag** in Chrome.
- **If Tripwire woke you for a flag**: call `wait_for_task` once, do that task, and end your turn. A hook listens for the next flag.
- **If the developer asks you to listen for tasks**: call `wait_for_task`, fix what it returns, verify it, report `done` or `failed` with its `requestId`, and call `wait_for_task` again. Also call it again when it says "no task yet". Stop when the developer says so.
- **When finished**: offer `export_regression_test` (`playwright` or `vitest`) and `clear_faults`.

## Available Profiles for `inject_fault`
- `402_PAYMENT_REQUIRED`, `401_UNAUTHORIZED`, `429_RATE_LIMITED`, `500_SERVER_ERROR`, `SLOW_TIMEOUT`, `MALFORMED_JSON`, `FLAKY_NETWORK`
