# extension/src
Source of the Chrome extension's shared contract and its secret-removal code.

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
