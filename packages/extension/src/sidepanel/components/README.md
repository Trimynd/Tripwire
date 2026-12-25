# extension/src/sidepanel/components
Modular React components for the redesigned Tripwire side panel.

## ActiveFaultsTab.tsx
Lists every active `ChaosRule` (including wildcard rules set by Antigravity or Claude Code) and provides a form to add custom rules with overrides.
Functions: 3
- `parseOptionalNumber(raw, min, max)` → number or undefined. Parses an optional whole number within bounds.
- `ActiveFaultsTab({ rules, sendCommand })` → JSX. Renders the Active Faults view, rule cards, and Add Fault form.
- `ActiveFaultsTab.handleAddRule(event)` → Promise<void>. Validates and submits a custom fault rule.

## AgentsBar.tsx
Always-visible live strip under the top bar showing connected AI client pills, the active Pin target selector (`All agents` or a specific agent), and the latest agent activity pulse.
Functions: 2
- `uniqueAgentNames(bridgeStatus)` → string[]. Extracts unique connected agent names in connection order.
- `AgentsBar(props)` → JSX or null. Renders the connected agents bar when connected.

## AgentsTab.tsx
Multi-agent hub tab showing connected AI clients (with quick pin-target assignment), shared memory notes (agent-to-agent and developer composer), and the live AI activity log.
Functions: 4
- `formatTime(timestamp)` → string. Formats a timestamp into a short local time string.
- `activityStatusClasses(status)` → string. Returns badge color classes for `"working"`, `"done"`, or `"failed"`.
- `AgentsTab(props)` → JSX. Renders the Connected Clients, Shared Memory, and Live AI Activity sections.
- `AgentsTab.handlePostNote(event)` → Promise<void>. Submits a developer note to shared memory via the background worker.

## AiActivityTab.tsx
The "AI Activity" tab: a newest-first log of what the AI did, with a Clear button. Each line shows the step, its status (working, done, failed), the reason, which AI client it came from, and whether Tripwire saw it or it is the AI's own note.
Functions: 2
- `ActivityRow({ activity })` → JSX. Renders one log line: title, status pill, reason, time, AI name and source.
- `AiActivityTab({ activities, sendCommand })` → JSX. Renders the whole tab, or a hint when nothing has happened yet.

## EmptyState.tsx
Shown when the Endpoints list is empty (3-step visual walkthrough) or when filters hide all rows.
Functions: 1
- `EmptyState({ hasFilters, onResetFilters })` → JSX. Renders either a filter-reset prompt or the 3-step onboarding card.

## EndpointCard.tsx
One captured API endpoint card: method/path/status row, friendly fault picker, `times` selector, Pin + Copy Prompt buttons, app-error callout, and collapsible custom overrides drawer.
Functions: 9
- `methodBadgeClasses(method)` → string. Returns color classes for an HTTP method pill.
- `StatusBadge({ status })` → JSX. Colored HTTP status pill (`ERR` on network failure).
- `parseOptionalInt(raw, min, max)` → number or undefined. Parses an optional integer input within bounds.
- `EndpointCard({ group, rule, pinned, appError, sendCommand })` → JSX. Renders one endpoint card.
- `EndpointCard.chooseFault(value, times)` → Promise<void>. Applies or clears a fault rule for this endpoint.
- `EndpointCard.saveOverrides()` → Promise<void>. Saves custom status, delayMs, and body overrides on the active rule.
- `EndpointCard.resetOverrides()` → Promise<void>. Resets overrides back to the profile defaults.
- `EndpointCard.pin()` → Promise<void>. Sends the latest call of this endpoint to the MCP server.
- `EndpointCard.copyPrompt()` → Promise<void>. Copies a ready-to-paste AI prompt to the clipboard.

## FilterBar.tsx
Search bar, status filter chips (`All`, `Faulted`, `Errors`), `This tab` / `All tabs` toggle, and Clear action.
Functions: 1
- `FilterBar(props)` → JSX. Renders the filter strip above the endpoint list.

## Icons.tsx
Small crisp inline SVG icon components (`BoltIcon`, `ShieldIcon`, `SettingsIcon`, `HelpIcon`, `SearchIcon`, `ChevronIcon`, `CheckIcon`, `CopyIcon`, `AlertIcon`, `PlusIcon`, `TrashIcon`, `RefreshIcon`, `SlidersIcon`).
Functions: 13
Each exported component takes `{ className? }` and returns an inline `<svg>`.

## SettingsPopover.tsx
Collapsible settings drawer for changing `TRIPWIRE_PORT` at runtime, triggering manual reconnect, and selecting appearance (`System` / `Dark` / `Light`).
Functions: 3
- `SettingsPopover({ port, theme, sendCommand, onClose })` → JSX. Renders port and theme controls.
- `SettingsPopover.handleSavePort(event)` → Promise<void>. Validates and saves the new port to the background worker.
- `SettingsPopover.chooseTheme(nextTheme)` → Promise<void>. Saves the color theme in `chrome.storage.local`.

## StatusBanners.tsx
Contextual alert strip for offline MCP bridge (with Retry and Port actions), non-localhost active tab notice, and latest page error summary.
Functions: 1
- `StatusBanners(props)` → JSX or null. Renders active alerts, or null when everything is healthy.

## TopBar.tsx
Compact sticky header with Tripwire logo, live connection status pill, local redaction shield, and Help / Settings icon buttons.
Functions: 1
- `TopBar(props)` → JSX. Renders the top bar.
