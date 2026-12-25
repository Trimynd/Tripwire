# extension/src/sidepanel
The side panel UI: a small React app that shows connection status, the live request feed, and the chaos dropdown and "Pin to AI" buttons. It also has `index.html` and `styles.css`, which are not listed below because they are not code files.

## App.tsx
The side panel screen: header with connection status, the fault list, and the request feed.
Functions: 7
- `sendCommand(message)` → Promise<{ ok, error }>. Sends a command to the background worker and returns its answer.
- `pathOf(url)` → string. Returns only the path of a URL (for example `/api/checkout`); falls back to the raw text.
- `StatusBadge({ status })` → JSX. React component: a coloured badge with the HTTP status (green, amber or red).
- `RequestRow({ entry, activeProfile, activePattern, pinned })` → JSX. React component: one request in the feed with its chaos dropdown and Pin button.
- `RequestRow.chooseProfile(value)` → Promise<void>. Nested helper: applies the chosen profile to this endpoint, or clears it when "No chaos" is picked.
- `RequestRow.pin()` → Promise<void>. Nested helper: sends this request to the AI agent through the MCP server and shows any error.
- `App()` → JSX. React component: the whole side panel; reads the state and draws the header, the fault count and the feed.

## main.tsx
Starts the React app and puts it into the page's `root` element.
Functions: 0
Only calls `createRoot` and `render`; no functions are defined in this file.

## useExtensionState.ts
A React hook that gives the side panel live access to the state the background worker keeps in session storage.
Functions: 4
- `toState(values)` → ExtensionState. Turns raw storage values into a state object, using empty defaults for missing keys.
- `useExtensionState()` → ExtensionState. React hook: returns the current state and re-renders when storage changes.
- `useExtensionState.refresh()` → void. Nested helper: reads the state from session storage and updates it.
- `useExtensionState.onChanged(changes, areaName)` → void. Nested helper: calls `refresh` when session storage changes.
