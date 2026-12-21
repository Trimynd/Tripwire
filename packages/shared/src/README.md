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

## profiles.ts
Table that describes exactly what each built-in fault does (status, body, delay).
Functions: 0

## types.ts
Data shapes shared by both sides: the list of fault profiles, ChaosRule, captured request, console error, pinned snapshot and replay result.
Functions: 0
