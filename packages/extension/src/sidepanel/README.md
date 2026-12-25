# extension/src/sidepanel
The Chrome side panel UI: a precision DevTools-style React app with an Endpoints view and an Agents view, filtering, per-tab scope, simulations, custom response overrides, runtime port settings, and theme support. UI components live in `components/`; `index.html` and `styles.css` are not listed below.

## App.tsx
Root side panel shell: header, settings and quick-help drawers, a live agents bar (hidden while settings are open), contextual status banners, the Endpoints / Agents tabs, the endpoint tree with the simulations bar (each endpoint card holds its tested result rows), the `openPinId` state that opens one flag's log, and list wiring.
Functions: 5
- `sendCommand(message)` → Promise<{ ok, error }>. Sends a command to the background worker and returns its answer.
- `useThemeClass(theme)` → void. Syncs the root `.dark` class with the saved theme preference (`system`, `dark`, or `light`).
- `useThemeClass.apply()` → void. Nested helper: adds or removes the `.dark` class based on the current theme and system setting.
- `QuickHelpPanel({ onClose })` → JSX. Collapsible 3-step guide toggled from the top bar `?` button.
- `App()` → JSX. Root React component rendering the entire side panel.

## filterHelpers.ts
Pure filtering, localhost detection, flag-progress wording, and AI prompt helpers for the side panel (unit tested without Chrome).
Functions: 6
- `isLocalhostUrl(url)` → boolean. True when `url` is `http(s)` on `localhost` or `127.0.0.1`.
- `isErrorResult(result, pageErrors)` → boolean. True when a tested result is a problem: the app threw an error right after it, or it is a real (not simulated) failure. A simulated error does not count.
- `filterEndpointGroups(groups, rules, pageErrors, criteria)` → EndpointGroup[]. Filters endpoints by active tab, search text, and status mode (`all`, `faulted`, `errors`), and keeps only the matching results inside each endpoint.
- `describeTask(task)` → string. Says in a few words how far an AI is with a flag (queued, assigned, working, done, or did not finish).
- `describeSteps(steps)` → string. Same kind of wording, worked out from a flag's log; used when the server has forgotten the task.
- `buildAiPrompt(method, url)` → string. Builds a copy-ready prompt that names the method and path of a flagged request. A full URL is cut down to its path.

## main.tsx
Starts the React app and mounts it into the page's `root` element.
Functions: 0
Only calls `createRoot` and `render`; no functions are defined in this file.

## profileLabels.ts
Human-readable labels, descriptions, and default response helpers for the built-in chaos profiles.
Functions: 4
- `formatProfileLabel(profile)` → string. Returns a short label (e.g. `"402 Payment"`).
- `formatRuleTimes(times)` → string. Formats `times` as `"Every call"`, `"First call only"`, or `"First N calls"`.
- `hasRuleOverrides(rule)` → boolean. True when a rule overrides `status`, `delayMs`, or `body`.
- `defaultBodyForProfile(profile)` → string. Returns the profile's built-in response body text (empty string for timeouts).

## useExtensionState.ts
React hook subscribing to `chrome.storage.session` (the AI activity log, flags, bridge status, shared notes, and more), `chrome.storage.local` (port, theme, and AIs switched off), and the active browser tab.
Functions: 9
- `toSessionState(values)` → Partial<ExtensionState>. Turns raw session storage values into rules, feed, connection, flags, page errors, AI activity, bridge status, and shared notes.
- `toLocalPrefs(values)` → { port, theme, pausedAgents }. Reads the saved bridge port, color theme, and switched-off AI names, with safe defaults.
- `useExtensionState()` → ExtensionState. React hook returning live extension state and active tab details.
- `useExtensionState.refreshSession()` → void. Nested helper: reads session storage.
- `useExtensionState.refreshLocal()` → void. Nested helper: reads local preferences.
- `useExtensionState.refreshActiveTab()` → void. Nested helper: reads the active tab id and whether it is localhost.
- `useExtensionState.onStorageChanged(changes, areaName)` → void. Nested listener: re-reads session or local state when storage changes.
- `useExtensionState.onTabActivated()` → void. Nested listener: re-checks the active tab when the user switches tabs.
- `useExtensionState.onTabUpdated(tabId, changeInfo)` → void. Nested listener: re-checks the active tab when its URL changes or it finishes loading.
