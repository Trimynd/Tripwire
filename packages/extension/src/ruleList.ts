import type { ChaosRule } from "@chaosbridge/shared";

// Pure helpers for the list of active rules, so they can be unit tested.

/** Adds a rule. If a rule for the same urlPattern exists, it is replaced. */
export function upsertRule(rules: ChaosRule[], newRule: ChaosRule): ChaosRule[] {
  return [...rules.filter((rule) => rule.urlPattern !== newRule.urlPattern), newRule];
}

/** Removes the rule for `urlPattern`, or every rule when `urlPattern` is not given. */
export function removeRules(rules: ChaosRule[], urlPattern?: string): ChaosRule[] {
  if (urlPattern === undefined) return [];
  return rules.filter((rule) => rule.urlPattern !== urlPattern);
}
