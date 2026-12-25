# shared/src
Shared building blocks used by both the MCP server and the Chrome extension: constants, data types, fault profiles, fault matching, and message parsing.

## constants.ts
Holds the shared numbers and text (port, size limits, timeouts, redaction marker) so both packages use the same values.
Functions: 0

## index.ts
Re-exports everything from the other shared files so other packages can import from one place.
Functions: 0

## matching.ts
Decides which fault rule applies to a URL and what that fault does for a given call. Named inner helpers and returned object methods are counted too.
Functions: 8
- `wildcardToRegExp(pattern)` → RegExp. Turns a pattern with `*` wildcards into a regular expression.
- `pathAndQuery(url)` → string. Returns the path and query part of a URL, or the raw text if it is not a valid URL.
- `urlMatchesPattern(url, pattern)` → boolean. Checks whether a URL matches a plain-text or wildcard pattern.
- `findMatchingRule(rules, url)` → ChaosRule or null. Returns the most recently added rule that matches the URL.
- `createCallCounter()` → CallCounter. Builds a small counter that tracks how many times each rule has matched.
- `CallCounter.next(ruleId)` → number. Adds one to the rule's count and returns the new count (1 for the first call).
- `CallCounter.reset()` → nothing. Clears all counts.
- `decideFault(rule, callNumber)` → FaultDecision. Works out whether to let the request pass, fake a response, or abort it.

## messages.ts
The WebSocket message formats between the Chrome extension and the MCP server (including `AI_ACTIVITY`, `BRIDGE_STATUS`, `PIN_ACK`, `SYNC_NOTES`, `POST_SHARED_NOTE`, and `CLEAR_SHARED_NOTES`), plus parsers that check incoming text before anything uses it. Named inner helpers are counted too.
Functions: 6
- `isChaosProfile(value)` → boolean. Checks whether a value is one of the built-in profile names.
- `parseEnvelope(raw)` → object or null. Reads raw text into an object with a string `type` and an object `payload`; null if it is not.
- `payloadLooksValid(type, payload)` → boolean. Checks the fields the server relies on in extension messages (pinned request, replay result, sync state).
- `activityLooksValid(payload)` → boolean. Checks the fields of an `AI_ACTIVITY` payload that the side panel shows: text fields, kind, time and status.
- `parseExtensionMessage(raw)` → ExtensionToServerMessage or null. Server side: turns raw text from the extension into a message, or null if it is malformed or unknown.
- `parseServerMessage(raw)` → ServerToExtensionMessage or null. Extension side: turns raw text from the server into a message (including `AI_ACTIVITY`), or null if it is malformed or unknown.

## profiles.ts
Table that describes exactly what each built-in fault does (status, body, delay).
Functions: 0

## types.ts
Data shapes shared by both sides: the list of fault profiles, ChaosRule, captured request, console error, pinned snapshot (with optional `targetAgent`), connected agents (`ConnectedAgent`, `BridgeStatus`, `BridgeActivity`), shared memory notes (`SharedNote`), the AI activity line (`AiActivity`), and replay result.
Functions: 0
