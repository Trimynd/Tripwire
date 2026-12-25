# extension/src
The extension's core code: the service worker, the page-side script, the message contract, storage, and the redaction and rule helpers. The side panel UI lives in the `sidepanel/` subfolder.

## background.ts
The service worker, the extension's coordinator: it keeps the rules, talks to the MCP server (using the saved or default port), updates the toolbar badge, redacts data before it leaves the browser, handles the side panel's requests (flag, shared notes, port, and the "Accepts tasks" switch), and keeps the AI activity log and flag log that the side panel shows.
Functions: 15
- `bridgeUrlForPort(port)` → string. Builds the loopback WebSocket URL for a given port.
- `isValidPort(port)` → boolean. Checks whether a value is an integer TCP port (1 to 65535).
- `readConfiguredPort()` → Promise<number>. Reads the saved custom port from local storage, or returns the build default.
- `updateActionBadge(connected, ruleCount)` → Promise<void>. Updates the toolbar badge with the active fault count or offline `!`.
- `sendStateToServer()` → Promise<void>. Sends the active rules and the names of AIs switched off to the MCP server.
- `sendRulesToTabs(rules)` → Promise<void>. Sends the rules to every open localhost tab.
- `changeRules(update)` → Promise<void>. Applies an update function to the rules, saves them, updates the badge, and tells tabs and server.
- `askPage(tabId, call)` → Promise<PageRpcResult or null>. Asks the page in one tab to do something; returns null if it cannot answer.
- `pinRequest(requestId, tabId)` → Promise<CommandResult>. Flag: fetches the raw request from the page, redacts it, sends it to the MCP server, and saves a summary for the side panel's flag log.
- `handleReplay(requestId, correlationId)` → Promise<void>. Runs a flagged request again in the page and sends the result back to the server.
- `failed(error)` → ReplayResult. Nested helper inside `handleReplay`; builds a failed replay result with the given error text.
- `handleServerMessage(message)` → Promise<void>. Handles a command from the MCP server (set or clear a rule, replay, AI activity line, bridge status, or shared notes).
- `handleRuntimeMessage(message, sender)` → Promise<unknown>. Handles a message from a content script or the side panel (new page started in a tab, port change, reconnect, clearing logs, flag, shared note post or clear, and the "Accepts tasks" switch).
- `forgetTab(tabId)` → Promise<void>. Drops stored feed entries and page errors for a tab whose page was closed, replaced by a new page, or moved to a non-localhost page.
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
The content script that runs on localhost pages; it is the bridge between the page script (`injected.ts`) and the background worker. On each page load it tells the background that a new page started, so the tab's old calls are cleared.
Functions: 6
- `postToPage(body)` → void. Sends a message to `injected.ts` through `window.postMessage`.
- `pushRulesToPage()` → Promise<void>. Asks the background for the current rules and passes them to the page.
- `reportToBackground(message)` → void. Sends a message to the background worker; if the extension was reloaded and this tab is cut off, it stops faking errors in the tab and logs a "refresh this page" warning.
- `callPage(call)` → Promise<PageRpcResult or null>. Asks the page to do something and waits for its answer, or null after 8 seconds.
- `handleWindowMessage(event)` → void. Handles messages from the page; ignores anything without our marker.
- `handleRuntimeMessage(message, _sender, sendResponse)` → boolean. Handles messages from the background worker (rule sync, page calls).

## feedList.ts
Pure helpers for the request feed: dropping one tab's rows, grouping calls into endpoints and their different results, building the server and folder tree, and matching page errors to calls. Kept separate so they can be unit tested.
Functions: 9
- `withoutTab(feed, tabId)` → FeedEntry[]. Returns the feed without the rows that belong to one tab.
- `pathOfUrl(url)` → string. Returns the path of a URL (for example "/api/orders"), or the raw text if it is not a URL.
- `hostOfUrl(url)` → string. Returns the server part of a URL (for example "localhost:3001"), or "unknown server" if it is not a URL.
- `addToResults(results, entry)` → void. Adds one call to the result with the same answer (for example "real 401"), or starts a new result for it.
- `groupByEndpoint(feed)` → EndpointGroup[]. Groups calls by server, method and path, with a count, the newest call, and each different result of the endpoint.
- `findOrAddFolder(folders, key, name)` → EndpointFolder. Helper: finds the folder with this key in the list, or adds it, and returns it.
- `joinLonelyFolders(folder)` → EndpointFolder. Helper: merges a folder with its only child folder (for example "/api" and "/v1" become "/api/v1") so the narrow panel needs fewer steps.
- `buildEndpointTree(groups)` → EndpointFolder[]. Sorts endpoints into a tree: server, then path folders, then endpoints.
- `findErrorAfterCall(errors, call)` → PageErrorEntry or null. Returns the newest page error on the same tab shortly after the call, or null.

## injected.ts
Runs inside the web page itself. It replaces `fetch` and `XMLHttpRequest` so it can fake failures and record every call. Raw data stays in this file until the background worker sends a redacted copy.
Functions: 30
- `postToContent(body)` → void. Sends a message to `content.ts`.
- `markRulesReady()` → void. Marks the rule list as known and releases every request that was waiting for it.
- `runWhenRulesReady(task)` → void. Runs a task now if the rules are known, otherwise as soon as they arrive.
- `sleep(milliseconds)` → Promise<void>. Waits for the given time; used to fake slow responses.
- `waitUnlessAborted(milliseconds, signal)` → Promise<void>. Like `sleep`, but stops early with an abort error if the page cancels the request.
- `onAbort()` → void. Nested helper inside `waitUnlessAborted`; clears the timer and rejects when the signal is aborted.
- `abortReason(signal)` → unknown. Returns the signal's own reason, or a standard AbortError.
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
- `patchedSend(body)` → void. Replacement for `XMLHttpRequest.send`; waits for the rules, then fakes the response or records the real one.
- `patchedAbort()` → void. Replacement for `XMLHttpRequest.abort`; cancels a delayed fake answer and fires the abort events.
- `sendWithFaults(xhr, state, body)` → void. Applies the chosen fault to one XHR call, or records the real response.
- `replayRequest(requestId)` → Promise<replay result>. Runs a remembered request again through the patched `fetch`, so current faults apply.
- `handleRpc(callId, call)` → Promise<void>. Answers one call from the background worker (get a request, or replay it).
- `handleWindowMessage(event)` → void. Listens for messages from `content.ts` and ignores anything that is not ours.
- `install()` → void. Installs all the patches once per page and starts listening for errors.

## messages.ts
Defines the message formats passed between the page script, the content script, the background worker and the side panel (including the side panel's flag, note, and "Accepts tasks" messages), the `PinSummary` shape that the flag log keeps for each flag, and the storage keys. Session keys (such as `aiActivity` and `pins`) live in `chrome.storage.session`; local keys (port, theme, and the names of AIs switched off) live in `chrome.storage.local`.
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
Reads and writes what the background worker remembers in `chrome.storage.session` (the AI activity log, the flag log, connection state, bridge status, and shared notes), and the list of AIs switched off for tasks in `chrome.storage.local`. Makes sure changes run one at a time.
Functions: 19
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
- `addPinnedId(requestId)` → Promise<void>. Remembers that a request was flagged for an AI.
- `addPinSummary(pin)` → Promise<void>. Remembers a flag's summary (method, URL, status, time) for the flag log, newest first; flagging the same request again replaces the old entry; keeps at most 20.
- `setBridgeStatus(status)` → Promise<void>. Saves the live connected-agents and bridge status snapshot.
- `writeSharedNotes(notes)` → Promise<void>. Saves the mirrored shared memory notes for the side panel.
- `readPausedAgents()` → Promise<string[]>. Returns the names of the AIs the developer switched off for tasks.
- `setAcceptsTasks(agentName, acceptsTasks)` → Promise<void>. Switches tasks on or off for one AI; every AI is on until it is switched off.
