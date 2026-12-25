import type { ChaosRule } from "@tripwire/shared";

// Pure helpers for the list of active rules, so they can be unit tested.

/** Adds a rule. If a rule for the same urlPattern and HTTP method exists, it is replaced. */
export function upsertRule(rules: ChaosRule[], newRule: ChaosRule): ChaosRule[] {
  const otherRules = rules.filter((rule) => rule.urlPattern !== newRule.urlPattern || rule.method !== newRule.method);
  return [...otherRules, newRule];
}

/** Removes exactly one rule, found by its id. */
export function removeRuleById(rules: ChaosRule[], ruleId: string): ChaosRule[] {
  return rules.filter((rule) => rule.id !== ruleId);
}

/** Removes the rule for `urlPattern`, or every rule when `urlPattern` is not given. */
export function removeRules(rules: ChaosRule[], urlPattern?: string): ChaosRule[] {
  if (urlPattern === undefined) return [];
  return rules.filter((rule) => rule.urlPattern !== urlPattern);
}
