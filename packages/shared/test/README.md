# shared/test
Automated tests (Vitest) for the shared endpoint-naming and fault-matching logic.

## endpoint.test.ts
Checks that ids are replaced with ":id", that normal words and version numbers are kept, and that failed statuses are detected.
Functions: 0
No named functions; the `describe` and `it` blocks are test blocks, not functions.

## matching.test.ts
Checks URL matching, rule choice, fault decisions, the call counter, and endpoint rules made by the side panel.
Functions: 1
- `rule(overrides)` → ChaosRule. Builds a sample rule (id "r1", pattern "/api/checkout", 402 profile), with any fields replaced by `overrides`.
