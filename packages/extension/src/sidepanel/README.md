# extension/src/sidepanel
The side panel UI: a small React app that lists each API endpoint with its fault picker, a "Pin to AI" button, the connection status, and a "Test this page" sweep box. It also has `index.html` and `styles.css`, which are not listed below because they are not code files.

## App.tsx
The side panel screen: a header with the connection status, the sweep box, the search and filter bar, and one card per API endpoint.
Functions: 3
- `HowToUse({ startOpen })` → JSX. The three-step explanation box; it starts open while the list is empty.
- `FeedToolbar({ view, onViewChange, searchText, onSearchChange, counts })` → JSX. The search box and the All / Failed / Faults buttons, each with its count.
- `App()` → JSX. The whole side panel: reads the state, groups the feed by endpoint, and draws the header, the notices, the sweep box and the cards.

## EndpointCard.tsx
One card for one API endpoint: a one-line summary that opens to show the fault picker, the Pin button and hints.
Functions: 4
- `StatusBadge({ status })` → JSX. A coloured badge with the HTTP status; shows "ERR" when there was no response.
- `EndpointCard({ group, rule, pinned, appError })` → JSX. Draws one endpoint: summary line, fault picker, Pin button and hints.
- `chooseFault(value, times)` → Promise<void>. Nested helper: turns a fault on for this endpoint, or turns it off when "No fault" is picked.
- `pin()` → Promise<void>. Nested helper: sends the newest failed call (or the newest call) to the AI agent and shows any error.

## main.tsx
Starts the React app and puts it into the page's `root` element.
Functions: 0
Only calls `createRoot` and `render`; no functions are defined in this file.

## sendCommand.ts
A tiny wrapper that sends one command to the background worker and returns its answer.
Functions: 1
- `sendCommand(message)` → Promise<{ ok, error? }>. Sends a runtime message to the background worker and returns its answer.

## SweepBox.tsx
The "Test this page" button and the report it produces: it shows the progress while a sweep runs, then the results, worst first.
Functions: 3
- `ResultLine({ result })` → JSX. One line of the report: the API, the fault, a coloured verdict label and the evidence.
- `Report({ report })` → JSX. The finished report: how many tests need a look, a warning if the page did not recover, every result sorted worst first, and the lists of APIs that were already failing or not tested.
- `SweepBox({ tabId, sweep })` → JSX. The "Test this page" button for one tab, the progress text while it runs, and the report or error when it is done.

## useExtensionState.ts
A React hook that gives the side panel live access to the state the background worker keeps in session storage.
Functions: 4
- `toState(values)` → ExtensionState. Turns raw storage values into a state object, using empty defaults for missing keys.
- `useExtensionState()` → ExtensionState. React hook: returns the current state (rules, feed, connection, pinned ids, page errors and sweep progress) and re-renders when session storage changes.
- `refresh()` → void. Nested helper inside the hook: reads the state from session storage and updates it.
- `onChanged(changes, areaName)` → void. Nested helper inside the hook: calls `refresh` when session storage changes.
