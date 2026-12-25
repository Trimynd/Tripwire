# extension/test
Automated tests (Vitest) for the extension's pure helper code; no browser is needed.

## helpers.test.ts
Checks the page helpers, the feed helpers, endpoint grouping, the choice of which call to forget, and the rule list helpers.
Functions: 4
- `rule(id, urlPattern)` → ChaosRule. Builds a sample rule with the 500 error profile.
- `row(id, tabId)` → feed row. Builds a sample feed row for the `withoutTab` test (defined inside the `feedList` block).
- `row(id, method, url, status)` → feed row. Builds a sample feed row for the `groupByEndpoint` test.
- `row(id, url, status)` → feed row. Builds a sample feed row for the "busy pages" tests.

## redactor.test.ts
Checks that secrets are removed from headers, from plain text and from a whole captured request, and that the original request is not changed.
Functions: 0
No functions are defined in this file; the `describe` and `it` blocks are test blocks, not functions.

## sweepJudge.test.ts
Checks that `judgePage` gives the right verdict for each way a page can react (blank, stuck loading, app error, hides the failure, tells the user, no change, not called), and that text or errors the healthy page also has are ignored.
Functions: 2
- `view(text, errors, sawFault)` → PageView. Builds a sample page view; `errors` defaults to none and `sawFault` defaults to true.
- `verdictOf(faulted)` → verdict name. Runs `judgePage` against the two healthy sample views and returns only the verdict.
