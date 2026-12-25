# shared/src
Shared building blocks used by both the MCP server and the Chrome extension: constants, data types, fault profiles, endpoint naming, fault matching, chaos sweep shapes, and message parsing.

## constants.ts
Holds the shared numbers and text (port, size limits, timeouts, redaction marker) so both packages use the same values.
Functions: 0

## endpoint.ts
Turns a full URL into its endpoint path by replacing ids with ":id", and checks whether an HTTP status counts as a failure.
Functions: 3
- `looksLikeId(segment)` → boolean. Checks whether one piece of a path looks like an id (digits, a UUID, a long hex string, or a random mixed-case token).
- `endpointPath(url)` → string. Returns the path without the query string, with every id replaced by ":id" (for example "/api/users/:id").
- `isFailedStatus(status)` → boolean. Returns true for "no response" (null) and for any status 400 or above.

## index.ts
Re-exports everything from the other shared files, including the sweep shapes, so other packages can import from one place.
Functions: 0

## matching.ts
Decides which fault rule applies to a URL and what that fault does on one particular call. Pure logic with no browser or network, so it is easy to test.
Functions: 9
- `wildcardToRegExp(pattern)` → RegExp. Turns a pattern with `*` wildcards into a regular expression, treating every other character as plain text.
- `pathAndQuery(url)` → string. Returns the path and query part of a URL, or the raw text if it is not a full URL.
- `urlMatchesPattern(url, pattern)` → boolean. Plain text matches when the URL contains it; a pattern with `*` is a wildcard match.
- `ruleMatches(rule, url, method)` → boolean. Checks one rule against a call's URL and HTTP method, using endpoint mode when the rule asks for it.
- `findMatchingRule(rules, url, method)` → ChaosRule or null. Returns the most recently added rule that matches the call.
- `createCallCounter()` → CallCounter. Builds a small counter that numbers the matching calls for each rule.
- `CallCounter.next(ruleId)` → number. Adds one to the rule's count and returns it (1 for the first matching call).
- `CallCounter.reset()` → nothing. Clears all counts, so flaky faults start counting again.
- `decideFault(rule, callNumber)` → FaultDecision. Works out whether to let the call pass, fake a response, or abort it, based on the profile and the call number.

## messages.ts
Message formats sent over the WebSocket between the extension and the MCP server, plus checks that incoming text is a well-formed message.
Functions: 5
- `parseEnvelope(raw)` → object or null. Reads raw text into an object with a text `type` and an object `payload`; returns null if it is not one.
- `isChaosProfile(value)` → boolean. Returns true when the value is one of the built-in profile names.
- `payloadLooksValid(type, payload)` → boolean. Checks the fields the server relies on for pin, replay result, sweep result and sync messages.
- `parseExtensionMessage(raw)` → message or null. Server side: turns text from the extension into a message, or null if it is malformed or unknown.
- `parseServerMessage(raw)` → message or null. Extension side: turns text from the server into a message, or null if it is malformed or unknown.

## profiles.ts
Table that describes exactly what each built-in fault does (status, body, delay). Both the browser and the test exporter read it.
Functions: 0

## sweep.ts
Holds the shared shapes and limits of the chaos sweep: the default faults, the time budgets, the verdict names, and the report format.
Functions: 0
Only constants, types and interfaces; no functions are defined in this file.

## types.ts
Data shapes shared by both sides: the list of fault profiles, ChaosRule, captured request, console error, pinned snapshot and replay result.
Functions: 0
