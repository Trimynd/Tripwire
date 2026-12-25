# extension/test
Automated tests for the extension's pure helper code (no browser needed).

## helpers.test.ts
Checks page helpers (truncating, header parsing, body text), rule list helpers, feed grouping (including each endpoint's different results), endpoint tree building, error matching, and sidepanel filter (including which results count as errors), profile-label, and AI-prompt helpers. Tests are run with Vitest.
Functions: 4
- `rule(id, urlPattern)` → ChaosRule. Builds a sample rule with a 500 error profile for the tests.
- `row(id, tabId)` → feed row. Test helper inside the feed removal test: builds a sample feed row for one tab.
- `row(id, method, url, status)` → feed row. Test helper inside the grouping tests: builds a sample feed row.
- `row(id, tabId, method, url, status, chaosProfile)` → feed row. Test helper inside the sidepanel filter tests: builds a sample feed row with an optional fault profile.

## redactor.test.ts
Checks that secrets are removed from headers, from plain text and from a whole captured request, and that the original request is not changed. Tests are run with Vitest.
Functions: 0
No functions are defined in this file; the `describe` and `it` blocks are test blocks, not functions.
