import type { ChaosRule } from "@chaosbridge/shared";

// Pure helpers for changing the list of chaos rules. background.ts and the side panel use them.

/**
 * Adds a rule. If a rule for the same urlPattern already exists, the new one replaces it,
 * so picking a new fault for an endpoint swaps the old one instead of stacking.
 * In: the current rules and the new rule. Out: a new list (the input is not changed).
 */
export function upsertRule(rules: readonly ChaosRule[], newRule: ChaosRule): ChaosRule[] {
  const otherRules = rules.filter((rule) => rule.urlPattern !== newRule.urlPattern);
  return [...otherRules, newRule];
}

/**
 * Removes the rules for one urlPattern, or every rule when urlPattern is not given.
 * In: the current rules and an optional pattern. Out: a new list (the input is not changed).
 */
export function removeRules(rules: readonly ChaosRule[], urlPattern?: string): ChaosRule[] {
  if (urlPattern === undefined) {
    return [];
  }
  return rules.filter((rule) => rule.urlPattern !== urlPattern);
}

/**
 * The pattern the side panel uses for "this endpoint": the URL's path without host or query.
 * In: a full URL. Out: its path, e.g. "/api/checkout" (or the raw text if it is not a valid URL).
 */
export function endpointPattern(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}
