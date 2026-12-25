# extension/src
Full source of the Chrome extension: the page script, content relay, background worker, WebSocket connection, side panel and helpers, plus the shared contract and secret-removal code.

## messages.ts
Defines the message formats passed between the page script, the content script, the background worker and the side panel, plus the names of the storage keys. It has no functions, only types and constants.
Functions: 0

## redactor.ts
Removes secrets (Bearer tokens, JWTs, API keys, cookies and auth headers) from captured data before it leaves the browser.
Functions: 6
- `redactText(text)` → string. Replaces Bearer tokens, JWTs and API keys with `[REDACTED]`.
- `redactNullableText(text)` → string or null. Does the same as `redactText`, but keeps null as null.
- `redactHeaders(headers)` → object. Hides the values of secret headers completely and cleans the other header values.
- `redactConsoleError(entry)` → ConsoleErrorEntry. Cleans the message and stack of one console error.
- `redactRequest(request)` → CapturedRequest. Returns a cleaned copy of a captured request; the original is not changed.
- `redactConsoleErrors(entries)` → ConsoleErrorEntry[]. Cleans a list of console errors, used for replay results.

## injected.ts
The page script that runs inside the web page before its own scripts. It wraps fetch and XMLHttpRequest to record calls and fake failures when a rule matches, and it answers replay and pin requests.
Functions: 25
- `postToContent(message)` → nothing. Sends a message to content.ts.
- `sleep(milliseconds)` → Promise. Resolves after the given number of milliseconds.
- `errorMessage(error)` → string. Turns any thrown value into readable text.
- `decideForUrl(url)` → { rule, decision }. Finds the matching rule for a URL and decides whether to pass the call through or fault it.
- `startCapture(method, url, requestHeaders, requestBody)` → CapturedRequest. Makes a new capture record for a request that is just starting.
- `finishCapture(capture)` → nothing. Stores a finished request in memory and sends its summary to content.ts.
- `readRequestBody(request)` → string or null. Reads a fetch request body as text without using it up.
- `readResponseBody(response)` → string or null. Reads a fetch response body as text, skipping event streams.
- `applyFetchFault(decision, capture)` → Promise of Response. Waits, then returns a fake Response or fails like a dead network.
- `patchedFetch(input, init)` → Promise of Response. Replacement for window.fetch that records the call and applies a fault when a rule matches.
- `readXhrBody(xhr)` → string or null. Reads a finished XHR's body as text, or null for binary types.
- `captureRealXhrResult(xhr, capture)` → nothing. Copies the result of a real XHR into its capture record.
- `fakeXhrResponseValue(xhr, body)` → unknown. Gives the value xhr.response should have for a fake body.
- `defineXhrFields(xhr, fields)` → nothing. Overrides read-only XHR fields such as status with faked values.
- `simulateXhr(xhr, decision, capture)` → Promise. Makes a real XHR behave as if it got the faked answer and fires its events.
- `patchedOpen(...args)` → nothing. Replacement for XHR open() that remembers the method and URL.
- `patchedSetRequestHeader(name, value)` → nothing. Replacement for XHR setRequestHeader() that remembers the header.
- `patchedSend(body)` → nothing. Replacement for XHR send() that applies a fault or sends for real and records the result.
- `rememberConsoleError(entry)` → nothing. Keeps one page error, dropping the oldest when the list is full.
- `onPageError(event)` → nothing. Handles uncaught page exceptions.
- `onUnhandledRejection(event)` → nothing. Handles promises that failed without a catch.
- `getRequestWithErrors(requestId)` → CapturedRequest or null. Finds a remembered request and attaches the page errors near it.
- `replayRequest(requestId)` → Promise of replay result. Runs a remembered request again and collects the errors that follow.
- `handleRpc(callId, call)` → Promise. Answers one request from background and posts the answer back.
- `onWindowMessage(event)` → nothing. Handles new rules or background requests arriving from content.ts.

## content.ts
The content script that runs in the tab's isolated world. It only relays messages between the page script (window messages) and background.ts (Chrome runtime messages).
Functions: 6
- `postToPage(message)` → nothing. Sends a message to injected.ts.
- `sendRulesToPage()` → nothing. Sends the latest rules to injected.ts.
- `sendToBackground(message)` → Promise of unknown. Sends a message to background.ts and ignores errors.
- `callPage(call)` → Promise of page result or null. Asks the page for something and waits for its answer, or gives up after a timeout.
- `onWindowMessage(event)` → nothing. Handles messages from injected.ts (ready signal, captured requests, RPC answers).
- `onBackgroundMessage(message, _sender, sendResponse)` → boolean. Handles new rules or page requests from background.ts.

## background.ts
The background service worker: the source of truth for rules, the live feed and pinned requests. It is the only part that sends data to the MCP server, and it redacts first.
Functions: 15
- `readRules()` → Promise of rules. Reads the active rules from session storage.
- `readFeed()` → Promise of feed entries. Reads the live feed, newest first.
- `readPinnedIds()` → Promise of string array. Reads the ids of pinned requests.
- `runInOrder(task)` → Promise. Runs storage updates one after another so no change is lost.
- `sendRulesToTabs(rules)` → Promise. Sends the rules to every open localhost tab.
- `saveRules(rules)` → Promise. Saves the rules, pushes them to tabs and sends them to the MCP server.
- `setRule(rule)` → Promise. Adds a rule, replacing any rule with the same pattern.
- `clearRules(urlPattern?)` → Promise. Removes the rules for one pattern, or all rules.
- `addFeedEntry(request, tabId)` → Promise. Adds a redacted request summary to the top of the feed (newest 100 kept).
- `callPage(tabId, call)` → Promise of page result or null. Asks the page in a tab to do something through its content script.
- `pinRequest(requestId, tabId)` → Promise of error text or null. Gets a full request from the page, redacts it and sends it to the MCP server.
- `failedReplay(correlationId, requestId, error)` → ReplayResult. Builds a replay result that says the replay could not run.
- `handleReplayRequest(requestId, correlationId)` → Promise. Re-runs a request in its tab and sends the redacted result back to the server.
- `handleServerMessage(message)` → nothing. Handles a command from the MCP server (set rule, clear rules, replay).
- `handleRuntimeMessage(message, sender, sendResponse)` → boolean. Handles messages from content scripts and the side panel.

## connection.ts
The auto-reconnecting WebSocket link from the extension to the local MCP server. It retries with growing delays and pings every 20 seconds to keep the worker awake.
Functions: 4
- `createConnection(handlers)` → Connection. Creates the connection object with connect() and send(); the handlers are called on open, on message and on status change.
- `scheduleRetry()` → nothing. Plans the next connection try, waiting longer after each failure.
- `connect()` → nothing. Opens the socket unless one is already open or opening.
- `send(message)` → boolean. Sends one JSON message; returns false and sends nothing when not connected.

## sidepanel.ts
The side panel UI. It reads state from session storage, redraws when it changes, and sends user actions (add or remove faults, pin requests) to background.ts.
Functions: 16
- `getElement(id)` → HTMLElement. Finds an element by id and throws if the HTML is missing it.
- `sendToBackground(message)` → Promise of unknown. Sends a message to background.ts and returns its answer.
- `createElement(tag, className?, text?)` → element. Creates an element with an optional class and text.
- `showMessage(text, isError)` → nothing. Shows a short status message at the top for a few seconds.
- `displayPath(url)` → string. Shows only the path and query of a URL.
- `buildProfileSelect(selected)` → HTMLSelectElement. Builds a dropdown with "No fault" plus every fault profile.
- `buildStatusBadge(status)` → HTMLSpanElement. Builds a coloured badge for a response status (green, amber or red).
- `makeRule(urlPattern, profile)` → ChaosRule. Makes a new rule with a fresh id.
- `renderStatus(connected)` → nothing. Redraws the connection badge.
- `renderRules()` → nothing. Redraws the list of active faults.
- `pinEntry(entry, button)` → Promise. Pins one request for the AI agent and shows the result.
- `buildFeedRow(entry)` → HTMLDivElement. Builds one row of the live feed with its fault dropdown and Pin button.
- `renderFeed()` → nothing. Redraws the whole live feed.
- `applyStoredValue(key, value)` → nothing. Stores one changed value and redraws whatever depends on it.
- `setUpControls()` → nothing. Fills the fault dropdown and wires the form and the clear button.
- `start()` → Promise. Loads the current state, draws everything and starts listening for changes.

## pageHelpers.ts
Small pure helpers used by injected.ts for cutting long bodies, converting headers and picking the errors that belong to a request. They have no browser side effects, so they are easy to test.
Functions: 5
- `truncateBody(text)` → string or null. Cuts a body longer than the size limit and adds a marker.
- `headersToObject(headers)` → object. Turns a Headers object into a plain object of name to value.
- `parseRawHeaders(rawHeaders)` → object. Turns XHR raw header text into an object with lower-case names.
- `headersToRawText(headers)` → string. Builds "name: value" header lines, the opposite of parseRawHeaders.
- `errorsNearRequest(errors, startedAt, durationMs)` → ConsoleErrorEntry[]. Keeps the errors that happened during a request or shortly after it.

## rules.ts
Pure helpers for changing the list of chaos rules and for turning a URL into an endpoint pattern. background.ts and the side panel both use them.
Functions: 3
- `upsertRule(rules, newRule)` → ChaosRule[]. Adds a rule, replacing any existing rule with the same URL pattern; the input list is not changed.
- `removeRules(rules, urlPattern?)` → ChaosRule[]. Removes the rules for one pattern, or all rules when no pattern is given.
- `endpointPattern(url)` → string. Returns the URL's path without host or query, e.g. "/api/checkout".
