# extension/src
The extension's core code: the service worker, the page-side script, the message contract, storage, and the redaction and rule helpers. The side panel UI lives in the `sidepanel/` subfolder.

## background.ts
The service worker, the extension's coordinator: it keeps the rules, talks to the MCP server (using the saved or default port), updates the toolbar badge, redacts data before it leaves the browser, and keeps the AI activity log that the side panel shows.
Functions: 15
- `bridgeUrlForPort(port)` → string. Builds the loopback WebSocket URL for a given port.
- `isValidPort(port)` → boolean. Checks whether a value is an integer TCP port (1 to 65535).
- `readConfiguredPort()` → Promise<number>. Reads the saved custom port from local storage, or returns the build default.
- `updateActionBadge(connected, ruleCount)` → Promise<void>. Updates the toolbar badge with the active fault count or offline `!`.
- `sendRulesToServer()` → Promise<void>. Sends the current rule list to the MCP server.
- `sendRulesToTabs(rules)` → Promise<void>. Sends the rules to every open localhost tab.
- `changeRules(update)` → Promise<void>. Applies an update function to the rules, saves them, updates the badge, and tells tabs and server.
- `askPage(tabId, call)` → Promise<PageRpcResult or null>. Asks the page in one tab to do something; returns null if it cannot answer.
- `pinRequest(requestId, tabId)` → Promise<CommandResult>. Fetches a raw request from the page, redacts it, and sends it to the MCP server.
- `handleReplay(requestId, correlationId)` → Promise<void>. Runs a pinned request again in the page and sends the result back to the server.
- `failed(error)` → ReplayResult. Nested helper inside `handleReplay`; builds a failed replay result with the given error text.
- `handleServerMessage(message)` → Promise<void>. Handles a command from the MCP server (set rule, clear rules, replay, or save an AI activity line).
- `handleRuntimeMessage(message, sender)` → Promise<unknown>. Handles a message from a content script or the side panel (including port change, reconnect, and clearing the AI activity log).
- `forgetTab(tabId)` → Promise<void>. Drops stored feed entries and page errors for a reloaded or closed tab.
- `startBridge()` → Promise<void>. Loads the configured port, syncs the badge, and connects to the MCP bridge.

## connection.ts
A WebSocket client that connects to the MCP server, supports runtime port/URL changes and manual reconnects, and reconnects by itself if the server restarts.
Functions: 9
- `BridgeConnection.constructor(handlers)` → BridgeConnection. Stores the initial URL and callbacks (open, message, status change).
- `BridgeConnection.start()` → void. Starts the first connection attempt.
- `BridgeConnection.setUrl(nextUrl)` → void. Changes the WebSocket URL (for a new port) and reconnects immediately.
- `BridgeConnection.reconnectNow()` → void. Drops any active socket or retry delay and connects immediately.
- `BridgeConnection.ensureConnected()` → void. Reconnects now if the socket is down; called by a periodic alarm.
- `BridgeConnection.isOpen()` → boolean. Returns true while the socket is open.
- `BridgeConnection.send(message)` → boolean. Sends a message to the server; returns false if not connected.
- `BridgeConnection.connect()` → void. Opens the socket and wires up its open, message and close events.
- `BridgeConnection.scheduleReconnect()` → void. Tries again later, waiting a little longer each time (up to 15 seconds).

## content.ts
The content script that runs on localhost pages; it is the bridge between the page script (`injected.ts`) and the background worker.
Functions: 5
- `postToPage(body)` → void. Sends a message to `injected.ts` through `window.postMessage`.
- `pushRulesToPage()` → Promise<void>. Asks the background for the current rules and passes them to the page.
- `callPage(call)` → Promise<PageRpcResult or null>. Asks the page to do something and waits for its answer, or null after 8 seconds.
- `handleWindowMessage(event)` → void. Handles messages from the page; ignores anything without our marker.
- `handleRuntimeMessage(message, _sender, sendResponse)` → boolean. Handles messages from the background worker (rule sync, page calls).

## injected.ts
Runs inside the web page itself. It replaces `fetch` and `XMLHttpRequest` so it can fake failures and record every call. Raw data stays in this file until the background worker sends a redacted copy.
Functions: 23
- `postToContent(body)` → void. Sends a message to `content.ts`.
- `sleep(milliseconds)` → Promise<void>. Waits for the given time; used to fake slow responses.
- `createRecord(details, startedAt, chaosProfile)` → CapturedRequest. Creates an empty record for a call that is about to start.
- `isNearRequest(record, timestamp)` → boolean. Checks if a timestamp is close enough to the request's start to count as related.
- `finishRecord(record, replayInit)` → void. Links nearby console errors, stores the record, and sends it to `content.ts`.
- `recordConsoleError(entry)` → void. Stores a page error and links it to nearby requests.
- `chooseFault(url)` → object with `rule` and `decision`. Finds the rule for a URL and decides what to do with this call.
- `profileFor(rule, decision)` → profile name or null. Returns the profile name only when a fault was really applied.
- `describeFetchCall(input, init)` → Promise<CallDetails>. Works out the URL, method, headers and body of a `fetch` call.
- `fillFromResponse(record, response)` → void. Copies the status and headers of a real response into the record.
- `captureBodyThenFinish(record, replayInit, responseCopy)` → Promise<void>. Reads a copy of the response body, then saves the record.
- `chaosFetch(input, init)` → Promise<Response>. The replacement for `window.fetch`; applies faults or passes the call through.
- `defineXhrValue(xhr, name, value)` → void. Overrides one read-only field on an XHR instance.
- `fireXhrEvents(xhr, eventNames)` → void. Fires the events a real XHR would fire when it finishes.
- `simulateXhrResponse(xhr, status, headers, body)` → void. Makes an XHR look like it received a real response.
- `simulateXhrNetworkError(xhr)` → void. Makes an XHR look like the network failed.
- `patchedOpen(...args)` → void. Replacement for `XMLHttpRequest.open`; remembers the method and URL.
- `patchedSetRequestHeader(name, value)` → void. Replacement for `setRequestHeader`; remembers each header.
- `patchedSend(body)` → void. Replacement for `XMLHttpRequest.send`; fakes the response or records the real one.
- `replayRequest(requestId)` → Promise<replay result>. Runs a remembered request again through the patched `fetch`, so current faults apply.
- `handleRpc(callId, call)` → Promise<void>. Answers one call from the background worker (get a request, or replay it).
- `handleWindowMessage(event)` → void. Listens for messages from `content.ts` and ignores anything that is not ours.
- `install()` → void. Installs all the patches once per page and starts listening for errors.

## messages.ts
Defines the message formats passed between the page script, the content script, the background worker and the side panel (including the `PANEL_CLEAR_ACTIVITY` message), plus the names of the storage keys (including `aiActivity`, the AI activity log).
Functions: 0
Only types and constants; no functions.

## pageHelpers.ts
Small pure helpers used by `injected.ts`. They need no browser, so they can be unit tested.
Functions: 3
- `truncateBody(text)` → string. Cuts text longer than the maximum size and marks the cut with `...[truncated]`.
- `parseHeaderText(headerText)` → object. Turns the raw header text from XHR into an object with lower-case names.
- `bodyToText(body)` → string or null. Turns a request body into text; things that are not text become a short placeholder.

## redactor.ts
Removes secrets (Bearer tokens, JWTs, API keys, cookies and auth headers) from captured data before it leaves the browser.
Functions: 6
- `redactText(text)` → string. Replaces Bearer tokens, JWTs and API keys with `[REDACTED]`.
- `redactNullableText(text)` → string or null. Does the same as `redactText`, but keeps null as null.
- `redactHeaders(headers)` → object. Hides the values of secret headers completely and cleans the other header values.
- `redactConsoleError(entry)` → ConsoleErrorEntry. Cleans the message and stack of one console error.
- `redactRequest(request)` → CapturedRequest. Returns a cleaned copy of a captured request; the original is not changed.
- `redactConsoleErrors(entries)` → ConsoleErrorEntry[]. Cleans a list of console errors, used for replay results.

## ruleList.ts
Pure helpers for the list of active fault rules, so they can be unit tested.
Functions: 2
- `upsertRule(rules, newRule)` → ChaosRule[]. Adds a rule; replaces any existing rule with the same URL pattern.
- `removeRules(rules, urlPattern)` → ChaosRule[]. Removes the rule for one URL pattern, or every rule when no pattern is given.

## state.ts
Reads and writes what the background worker remembers in `chrome.storage.session`, including the AI activity log, connected agents status, shared notes, and pin ACKs, and makes sure changes run one at a time.
Functions: 17
- `runExclusive(task)` → Promise<T>. Runs a task only after every earlier task has finished, so storage updates do not overwrite each other.
- `readKey(key, fallback)` → Promise<T>. Reads one key from session storage, or returns the fallback when it is empty.
- `readRules()` → Promise<ChaosRule[]>. Reads the saved rule list.
- `writeRules(rules)` → Promise<void>. Saves the rule list.
- `readFeed()` → Promise<FeedEntry[]>. Reads the live request feed.
- `addFeedEntry(entry)` → Promise<void>. Adds an entry to the front of the feed; the same id replaces the old entry; keeps at most 100.
- `removeTabFromFeed(tabId)` → Promise<void>. Forgets the feed rows of one tab when it reloads or closes.
- `clearFeed()` → Promise<void>. Empties the feed and the list of page errors.
- `addPageError(entry)` → Promise<void>. Remembers an error the page threw, newest first; keeps at most 30.
- `removeTabPageErrors(tabId)` → Promise<void>. Forgets the page errors of one tab.
- `addAiActivity(activity)` → Promise<void>. Remembers one AI activity line at the front of the log; keeps at most 100.
- `clearAiActivity()` → Promise<void>. Empties the AI activity log.
- `setConnected(connected)` → Promise<void>. Saves whether the MCP server connection is open.
- `addPinnedId(requestId)` → Promise<void>. Remembers that a request was pinned to the AI agent.
- `setBridgeStatus(status)` → Promise<void>. Saves the live connected-agents and bridge status snapshot.
- `writeSharedNotes(notes)` → Promise<void>. Saves the mirrored shared memory notes for the side panel.
- `recordPinAck(requestId, targetAgent, deliveredTo)` → Promise<void>. Records server delivery confirmation for a pinned request.
