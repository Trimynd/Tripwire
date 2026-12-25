# extension/test
Automated tests for the extension's pure helper code (no browser needed).

## helpers.test.ts
Checks the page helpers (truncating, header parsing, body text) and the rule list helpers (replace and remove rules). Tests are run with Vitest.
Functions: 1
- `rule(id, urlPattern)` → ChaosRule. Builds a sample rule with a 500 error profile for the tests. The `describe` and `it` blocks are not counted.

## redactor.test.ts
Checks that secrets are removed from headers, from plain text and from a whole captured request, and that the original request is not changed. Tests are run with Vitest.
Functions: 0
No functions are defined in this file; the `describe` and `it` blocks are test blocks, not functions.
