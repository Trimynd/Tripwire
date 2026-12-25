# extension/src
The extension's core code: the service worker, the page-side script, the content bridge, the message contract, storage, the feed and rule helpers, the WebSocket client, redaction, and the chaos sweep with its page judge. The side panel UI lives in the `sidepanel/` subfolder.

## background.ts
The service worker, the extension's coordinator: it keeps the rules, talks to the MCP server, runs pins, replays and chaos sweeps, and redacts data before it leaves the browser.
Functions: 12
- `sendRulesToServer()` → Promise<void>. Sends the current rule list to the MCP server.
- `sendRulesToTabs(rules)` → Promise<void>. Sends the rules to every open localhost tab.
- `changeRules(update)` → Promise<void>. Applies an update function to the rules (one at a time), saves them, then tells the tabs and the server.
- `askPage(tabId, call)` → Promise<PageRpcResult or null>. Asks the page in one tab for a request or a replay; returns null if it cannot answer.
- `pinRequest(requestId, tabId)` → Promise<CommandResult>. Gets the raw request from the page, redacts it, and sends it to the MCP server as a pin.
- `handleReplay(requestId, correlationId)` → Promise<void>. Runs a remembered request again in the page and sends the result back to the server.
- `failed(error)` → ReplayResult. Nested helper inside `handleReplay`; builds a failed replay result with the error text.
- `startSweep(tabId, options)` → Promise<SweepReport>. Runs a chaos sweep on one tab and keeps the side panel informed; only one sweep may run at a time.
- `handleSweepRequest(options, correlationId)` → Promise<void>. Handles the server's request for a sweep: tests the tab with the newest API call and sends back the report, or the reason it failed.
- `handleServerMessage(message)` → Promise<void>. Handles a command from the MCP server: set a rule, clear rules, replay a request, or start a sweep.
- `handleRuntimeMessage(message, sender)` → Promise<unknown>. Handles messages from content scripts and the side panel, and returns the answer.
- `forgetTab(tabId)` → Promise<void>. Removes the requests and page errors remembered for one tab (used when it reloads or closes).

## connection.ts
A WebSocket client that connects to the MCP server and reconnects by itself if the server is not running yet or restarts. The class constructor is counted as a function.
Functions: 7
- `BridgeConnection.constructor(handlers)` → BridgeConnection. Stores the server URL and the callbacks (open, message, status change).
- `BridgeConnection.start()` → void. Starts the first connection attempt.
- `BridgeConnection.ensureConnected()` → void. Reconnects now if the socket is down; called by a periodic alarm.
- `BridgeConnection.isOpen()` → boolean. Returns true while the socket is open.
- `BridgeConnection.send(message)` → boolean. Sends a message to the server; returns false if not connected.
- `BridgeConnection.connect()` → void. Opens the socket and wires up its open, message and close events.
- `BridgeConnection.scheduleReconnect()` → void. Tries again later, waiting a little longer each time (up to 15 seconds).

## content.ts
The content script that runs on localhost pages; it is the bridge between the page script (`injected.ts`) and the background worker.
Functions: 7
- `postToPage(body)` → void. Sends a message to `injected.ts` through `window.postMessage`.
- `announcePageLoad()` → void. Tells the background that a new page loaded, so it forgets the old page's calls.
- `pushRulesToPage()` → Promise<void>. Asks the background for the current rules and hands them to the page.
- `callPage(call)` → Promise<PageRpcResult or null>. Asks the page to do something and waits for the answer; gives up with null after 8 seconds.
- `handleWindowMessage(event)` → void. Handles messages from the page; ignores anything without our marker.
- `readPageState()` → PageState. Describes the page as the user sees it now: when it was loaded, whether it has fully loaded, and all its visible text. The chaos sweep compares these.
- `handleRuntimeMessage(message, _sender, sendResponse)` → boolean. Handles messages from the background: rule sync, page calls, and page state requests.

## injected.ts
Runs inside the web page itself. It replaces `fetch` and `XMLHttpRequest` so it can fake failures and record every call. Raw data stays in this file until the background worker sends a redacted copy.
Functions: 27
- `postToContent(body)` → void. Sends a message to `content.ts`.
- `markRulesReady()` → void. Marks the rules as known and releases every request that was waiting for them.
- `runWhenRulesReady(task)` → void. Runs a task now if the rules are known, otherwise as soon as they arrive.
- `sleep(milliseconds)` → Promise<void>. Waits for the given time; used to fake slow responses.
- `createRecord(details, startedAt, chaosProfile)` → CapturedRequest. Creates an empty record for a call that is about to start.
- `isNearRequest(record, timestamp)` → boolean. Checks whether a timestamp is close enough to the request's start to count as related.
- `finishRecord(record, replayInit)` → void. Links nearby console errors, remembers the call (forgetting one old call when full), and sends it to `content.ts`.
- `recordConsoleError(entry)` → void. Remembers a page error and links it to nearby requests.
- `chooseFault(url, method)` → object with `rule` and `decision`. Finds the rule for this call and decides what to do with it.
- `profileFor(rule, decision)` → profile name or null. Returns the profile name only when a fault was really applied.
- `describeFetchCall(input, init)` → Promise<CallDetails>. Works out the URL, method, headers and body of a `fetch` call.
- `fillFromResponse(record, response)` → void. Copies the status and headers of a real response into the record.
- `captureBodyThenFinish(record, replayInit, responseCopy)` → Promise<void>. Reads a copy of the response body, then saves the record.
- `chaosFetch(input, init)` → Promise<Response>. The replacement for `window.fetch`; applies a fault or passes the call through.
- `jsonWithVisibleError()` → Promise<unknown>. The replacement for `response.json()`. It returns the same data and fails with the same message, but the error is created by a script, so the page's error listeners can see it.
- `defineXhrValue(xhr, name, value)` → void. Overrides one read-only field on one XHR instance.
- `fireXhrEvents(xhr, eventNames)` → void. Fires the events a real XHR would fire when it finishes.
- `simulateXhrResponse(xhr, status, headers, body)` → void. Makes an XHR look like it received a real response.
- `simulateXhrNetworkError(xhr)` → void. Makes an XHR look like the network failed.
- `patchedOpen(...args)` → void. Replacement for `XMLHttpRequest.open`; remembers the method and URL.
- `patchedSetRequestHeader(name, value)` → void. Replacement for `setRequestHeader`; remembers each header the page sets.
- `patchedSend(body)` → void. Replacement for `XMLHttpRequest.send`; waits for the rules if needed, then fakes or records the call.
- `sendWithFaults(xhr, state, body)` → void. Fakes the XHR response, or records the real one.
- `replayRequest(requestId)` → Promise<replay result>. Runs a remembered request again through the patched `fetch`, so current faults apply.
- `handleRpc(callId, call)` → Promise<void>. Answers one call from the background worker (get a request, or replay it).
- `handleWindowMessage(event)` → void. Listens for messages from `content.ts` and ignores anything that is not ours.
- `install()` → void. Installs all the patches once per page and starts listening for page errors.

## messages.ts
Defines the message formats passed between the page script, the content script, the background worker and the side panel, plus the sweep progress shape and the names of the storage keys.
Functions: 0
Only types and constants; no functions.

## pageHelpers.ts
Small pure helpers used by `injected.ts`. They need no browser, so they can be unit tested.
Functions: 4
- `truncateBody(text)` → string. Cuts text longer than the maximum size and marks the cut with `...[truncated]`.
- `parseHeaderText(headerText)` → object. Turns the raw header text from XHR into an object with lower-case names.
- `bodyToText(body)` → string or null. Turns a request body into text; things that are not text become a short placeholder.
- `chooseCallToForget(calls)` → string or null. Picks the id of the call to forget when the page remembers too many: the oldest successful call whose endpoint repeats, otherwise the oldest call.

## redactor.ts
Removes secrets (Bearer tokens, JWTs, API keys, and auth or cookie headers) from captured data before it leaves the browser.
Functions: 6
- `redactText(text)` → string. Replaces Bearer tokens, JWTs and API keys with `[REDACTED]`.
- `redactNullableText(text)` → string or null. Does the same as `redactText`, but keeps null as null.
- `redactHeaders(headers)` → object. Hides the values of secret headers completely and cleans the other header values.
- `redactConsoleError(entry)` → ConsoleErrorEntry. Cleans the message and stack of one console error.
- `redactRequest(request)` → CapturedRequest. Returns a cleaned copy of a captured request; the original is not changed.
- `redactConsoleErrors(entries)` → ConsoleErrorEntry[]. Cleans a list of console errors, used for replay results.

## feedList.ts
Pure helpers for the side panel's request feed: removing one tab's rows, trimming the feed, grouping calls by endpoint, filtering and sorting the rows, and finding page errors after a call.
Functions: 6
- `withoutTab(feed, tabId)` → FeedEntry[]. Returns the feed without the rows of one tab.
- `trimFeed(feed, limit)` → FeedEntry[]. Shortens the feed to the limit, dropping the oldest successful calls first so rare failures survive.
- `groupByEndpoint(feed)` → EndpointGroup[]. Groups calls by method and endpoint path, with counts, the latest call and the latest failure.
- `filterRows(rows, view, searchText)` → PanelRow[]. Keeps the rows that fit the chosen view (all, failed, faults) and contain the search text.
- `sortRows(rows)` → PanelRow[]. Puts rows with an active fault first, then failed rows, then the rest.
- `findErrorAfterCall(errors, call)` → PageErrorEntry or null. Finds a page error on the same tab shortly after the call.

## ruleList.ts
Pure helpers for the list of active fault rules, so they can be unit tested.
Functions: 3
- `upsertRule(rules, newRule)` → ChaosRule[]. Adds a rule; replaces any existing rule with the same URL pattern and method.
- `removeRuleById(rules, ruleId)` → ChaosRule[]. Removes exactly one rule, found by its id.
- `removeRules(rules, urlPattern)` → ChaosRule[]. Removes the rule for one URL pattern, or every rule when no pattern is given.

## sweep.ts
The chaos sweep. For every API the page calls while loading, and for every fault, it turns the fault on, loads the page again, looks at what the page shows, and writes down what happened.
Functions: 6
- `sleep(milliseconds)` → Promise<void>. Waits for the given time.
- `askPageState(tabId)` → PageState or null. Asks `content.ts` what the page shows now; returns null while the page is still loading or when the tab does not answer.
- `loadPage(tabId, url)` → Promise<void>. Reloads the tab, or opens the URL again if the app has moved to another address.
- `loadAndLook(tabId, url, tools)` → Promise<{ view, calls }>. Loads the page, waits until it stops changing, and returns what it shows (with secrets removed) plus the calls it made.
- `ruleForCase(sweepCase)` → ChaosRule. Builds the fault rule for one planned test.
- `runSweep(tabId, options, tools)` → Promise<SweepReport>. Runs the whole sweep on one tab and returns the report; the developer's own faults are switched off during the sweep and put back at the end.

## sweepJudge.ts
Decides what a page did when an API failed, by comparing the failing page with the healthy page. Pure functions only, so it is easy to test.
Functions: 3
- `toLines(text)` → string[]. Splits text into lines, trims each one, and drops the empty ones.
- `shorten(text)` → string. Cuts evidence longer than 160 characters and adds "..." so the report stays short.
- `judgePage(healthyViews, faultedView)` → { verdict, evidence }. Compares the page during a fault with the healthy page and returns a verdict (such as `blank_page`, `stuck_loading`, `app_error`, `hides_failure`, `tells_user`, `no_change` or `not_triggered`) plus the evidence for it.

## state.ts
Reads and writes what the background worker remembers in `chrome.storage.session`, and makes sure changes run one at a time. New feed calls are saved in small batches.
Functions: 16
- `runExclusive(task)` → Promise<T>. Runs a task only after every earlier task has finished, so storage updates do not overwrite each other.
- `readKey(key, fallback)` → Promise<T>. Reads one key from session storage, or returns the fallback when it is empty.
- `readRules()` → Promise<ChaosRule[]>. Reads the saved rule list.
- `writeRules(rules)` → Promise<void>. Saves the rule list.
- `readFeed()` → Promise<FeedEntry[]>. Reads the request feed.
- `addFeedEntry(entry)` → void. Queues one call for the feed; it is saved a moment later together with its neighbours.
- `saveWaitingEntries()` → Promise<void>. Saves the queued calls at the front of the feed, keeping at most 2000 rows.
- `dropWaitingEntries(tabId?)` → void. Forgets queued calls of one tab, or all queued calls when no tab is given.
- `removeTabFromFeed(tabId)` → Promise<void>. Removes one tab's rows from the saved feed.
- `clearFeed()` → Promise<void>. Empties the feed and the list of page errors.
- `readPageErrors()` → Promise<PageErrorEntry[]>. Reads the list of errors the page threw.
- `writeSweep(progress)` → Promise<void>. Saves the chaos sweep's progress so the side panel can show it; passing null forgets it.
- `addPageError(entry)` → Promise<void>. Remembers a page error at the front of the list, keeping at most 30.
- `removeTabPageErrors(tabId)` → Promise<void>. Removes the page errors of one tab.
- `setConnected(connected)` → Promise<void>. Saves whether the connection to the MCP server is open.
- `addPinnedId(requestId)` → Promise<void>. Remembers that a request was pinned; does nothing if it already is.
