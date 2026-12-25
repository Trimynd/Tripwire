# extension/src/sidepanel/components
Modular React components for the Tripwire side panel: the endpoint tree, endpoint cards and their result rows, simulations bar, flag logs, the agents bar and tab, filters, settings, and banners.

## AgentsBar.tsx
One line under the header with the newest thing an AI did, with a "View log" link. Shows nothing when there is no news.
Functions: 1
- `AgentsBar({ connected, bridgeStatus, onOpenAgentsTab })` → JSX or null. Renders the latest AI activity line when connected.

## AgentsTab.tsx
The Agents view: connected AI clients with their "Accepts tasks" switch, the flag logs (via PinLogs), shared memory notes (agent-to-agent and developer composer), and the live AI activity list.
Functions: 6
- `formatTime(timestamp)` → string. Formats a timestamp into a short local time string.
- `describeAgent(agent, acceptsTasks)` → string. Says in plain words what an AI is doing: working on a flag, gets no flags, listening, or connected but not listening.
- `AgentRow({ agent, acceptsTasks, onToggle })` → JSX. Renders one connected AI with its "Accepts tasks" switch.
- `AgentsTab({ connected, bridgeStatus, sharedNotes, aiActivity, pins, openPinId, pausedAgents, sendCommand })` → JSX. Renders the Connected AI Clients, Flagged requests, Shared Memory, and Live AI Activity sections.
- `AgentsTab.handlePostNote(event)` → Promise<void>. Submits a developer note to shared memory via the background worker.
- `toggle()` → nothing. Nested helper inside the client list: flips one AI's "Accepts tasks" switch.

## EmptyState.tsx
Shown when the Endpoints list is empty (a 3-step walkthrough) or when filters hide all rows.
Functions: 1
- `EmptyState({ hasFilters, onResetFilters })` → JSX. Renders either a filter-reset prompt or the 3-step onboarding card.

## EndpointCard.tsx
One endpoint in the tree: its method, its name, and a Configure button. Configure opens the simulation picker, a `times` selector, and a collapsible custom overrides drawer. The endpoint's tested results are passed in as child rows (see EndpointResult.tsx).
Functions: 6
- `methodBadgeClasses(method)` → string. Returns color classes for an HTTP method pill.
- `parseOptionalInt(raw, min, max)` → number or undefined. Parses an optional integer input within bounds.
- `EndpointCard({ group, rule, children, sendCommand })` → JSX. Renders one endpoint with its result rows under it.
- `EndpointCard.chooseFault(value, times)` → Promise<void>. Applies or clears a fault rule for this endpoint.
- `EndpointCard.saveOverrides()` → Promise<void>. Saves custom status, delayMs, and body overrides on the active rule.
- `EndpointCard.resetOverrides()` → Promise<void>. Resets overrides back to the profile defaults.

## EndpointResult.tsx
One tested result of an endpoint (for example "402 Simulated" or "401 Real server"), with a status badge, its own Flag button, the AI's progress and "See log" link once flagged, a copy-prompt button, and any app error the page threw right after the call.
Functions: 4
- `StatusBadge({ status, simulated })` → JSX. Colored HTTP status pill (`ERR` on network failure; simulated results get a violet color).
- `EndpointResultRow({ result, pinnedIds, tasks, appError, onOpenLog, sendCommand })` → JSX. Renders one tested result row.
- `EndpointResultRow.flag()` → Promise<void>. Flags the newest call with this result so the MCP server can give it to an AI.
- `EndpointResultRow.copyPrompt()` → Promise<void>. Copies a ready-to-paste AI prompt to the clipboard.

## EndpointTree.tsx
Draws the endpoints as a tree: server, then path folders, then calls. Each folder reuses this same component for the folders inside it.
Functions: 1
- `EndpointTree({ folders, renderEndpoint })` → JSX. Renders the nested collapsible folders, drawing each endpoint with `renderEndpoint`.

## FilterBar.tsx
Search bar, status filter chips (`All`, `Simulated`, `Errors`), `This tab` / `All tabs` toggle, and Clear action.
Functions: 1
- `FilterBar(props)` → JSX. Renders the filter strip above the endpoint list.

## Icons.tsx
Small crisp inline SVG icon components. Each one takes an optional `className` and returns an inline `<svg>`.
Functions: 12
- `BoltIcon({ className })` → JSX. Lightning bolt brand mark.
- `ShieldIcon({ className })` → JSX. Privacy shield for local redaction.
- `SettingsIcon({ className })` → JSX. Gear icon for the settings button.
- `HelpIcon({ className })` → JSX. Question mark for the quick help guide.
- `SearchIcon({ className })` → JSX. Magnifying glass for the search box.
- `ChevronIcon({ className })` → JSX. Small chevron for expandable rows.
- `CheckIcon({ className })` → JSX. Checkmark for flagged and copied states.
- `CopyIcon({ className })` → JSX. Clipboard icon for copying a prompt.
- `AlertIcon({ className })` → JSX. Warning triangle for app errors and alerts.
- `TrashIcon({ className })` → JSX. Trash icon for stopping a simulation.
- `RefreshIcon({ className })` → JSX. Refresh arrows for reconnecting.
- `SlidersIcon({ className })` → JSX. Sliders icon for custom overrides.

## PinLogs.tsx
The story of each flag: a "Flagged requests" list where each flag expands to show the steps the AI took for it (what, why, who, when, and any code changes).
Functions: 3
- `CodeBlock({ label, code, colors })` → JSX or null. Renders one labeled block of code (Before or After); shows nothing when the code is empty.
- `ActivityRow({ activity })` → JSX. Renders one AI step: status, title, reason, a collapsible list of code changes, time, AI name, and whether Tripwire saw it or it is the AI's own note.
- `PinLogs({ pins, activities, tasks, openPinId })` → JSX. Renders the flag list; each flag shows its own steps and a progress line taken from its task.

## SettingsPopover.tsx
Collapsible settings drawer for changing the bridge port at runtime (the Save button shows only after the port changes), a "Use default" button, a manual Reconnect button, and the appearance choice (`System` / `Dark` / `Light`).
Functions: 3
- `SettingsPopover({ port, theme, sendCommand, onClose })` → JSX. Renders port and theme controls.
- `SettingsPopover.handleSavePort(event)` → Promise<void>. Validates and saves the new port to the background worker.
- `SettingsPopover.chooseTheme(nextTheme)` → Promise<void>. Saves the color theme in `chrome.storage.local`.

## SimulationsBar.tsx
A line at the top of the endpoint list that says how many simulated responses are on. Click it to see them, remove one with its trash button, or use "Stop all". Shows nothing when no simulation is on.
Functions: 1
- `SimulationsBar({ rules, sendCommand })` → JSX or null. Lists the active simulations with their stop buttons.

## StatusBanners.tsx
Contextual alert strip for the offline MCP bridge (with Retry and Port actions), a non-localhost active tab notice, and the latest page error summary.
Functions: 1
- `StatusBanners(props)` → JSX or null. Renders active alerts, or null when everything is healthy.

## TopBar.tsx
Compact sticky header with the Tripwire logo, a live connection status pill, the local redaction shield, and Help / Settings icon buttons.
Functions: 1
- `TopBar(props)` → JSX. Renders the top bar.
