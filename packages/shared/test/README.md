# shared/test
Tests for the shared fault-matching logic.

## matching.test.ts
Checks URL matching, rule choice, fault decisions and the call counter using Vitest test cases (test blocks themselves are not counted as functions).
Functions: 1
- `rule(overrides)` → ChaosRule. Builds a sample rule with an id, a URL pattern and a 402 profile, with any fields replaced by `overrides`.
