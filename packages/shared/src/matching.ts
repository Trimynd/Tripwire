import { endpointPath } from "./endpoint.js";
import { BUILT_IN_PROFILES } from "./profiles.js";
import type { ChaosRule } from "./types.js";

// Decides WHICH rule applies to a URL and WHAT the fault does on this particular call.
// Pure functions only (no browser, no network), so they are easy to unit test.

/** What the browser should do with one request. */
export type FaultDecision =
  | { action: "passthrough" }
  | { action: "respond"; status: number; headers: Record<string, string>; body: string; delayMs: number }
  | { action: "abort"; delayMs: number };

const PASSTHROUGH: FaultDecision = { action: "passthrough" };

/** Turns a pattern containing "*" wildcards into a regular expression. */
function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("^" + escaped.replace(/\*/g, ".*") + "$");
}

/** Splits "http://x.com/api/a?b=1" into "/api/a?b=1". Falls back to the raw text if it is not a URL. */
function pathAndQuery(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname + parsed.search;
  } catch {
    return url;
  }
}

/**
 * Does `url` match `pattern`?
 * - Pattern without "*": matches if the URL contains the pattern ("/api/checkout" matches any host).
 * - Pattern with "*": wildcard match against the full URL or against the path + query.
 */
export function urlMatchesPattern(url: string, pattern: string): boolean {
  if (pattern.length === 0) return false;
  if (!pattern.includes("*")) return url.includes(pattern);
  const regExp = wildcardToRegExp(pattern);
  return regExp.test(url) || regExp.test(pathAndQuery(url));
}

/** Does this rule apply to a call with this URL and HTTP method? */
function ruleMatches(rule: ChaosRule, url: string, method: string): boolean {
  if (rule.method !== undefined && rule.method !== method) return false;
  if (rule.match === "endpoint") return endpointPath(url) === rule.urlPattern;
  return urlMatchesPattern(url, rule.urlPattern);
}

/** Returns the rule that applies to a call. If several match, the most recently added one wins. */
export function findMatchingRule(rules: readonly ChaosRule[], url: string, method: string): ChaosRule | null {
  for (let index = rules.length - 1; index >= 0; index--) {
    const rule = rules[index];
    if (rule && ruleMatches(rule, url, method)) return rule;
  }
  return null;
}

/** Counts how many times each rule has matched. Needed for FLAKY_NETWORK ("fail twice, then pass"). */
export interface CallCounter {
  /** Records one more matching call for the rule and returns its call number (1 for the first call). */
  next(ruleId: string): number;
  reset(): void;
}

export function createCallCounter(): CallCounter {
  const counts = new Map<string, number>();
  return {
    next(ruleId: string): number {
      const callNumber = (counts.get(ruleId) ?? 0) + 1;
      counts.set(ruleId, callNumber);
      return callNumber;
    },
    reset(): void {
      counts.clear();
    },
  };
}

/**
 * Works out what to do for this call.
 * `callNumber` is 1 for the first call that matched the rule, 2 for the second, and so on.
 * The rule's optional status / delayMs / body replace the profile defaults.
 */
export function decideFault(rule: ChaosRule, callNumber: number): FaultDecision {
  // A rule with `times` only affects the first N calls. After that the real server answers.
  if (rule.times !== undefined && callNumber > rule.times) return PASSTHROUGH;

  const behavior = BUILT_IN_PROFILES[rule.profile];

  if (behavior.kind === "respond") {
    return {
      action: "respond",
      status: rule.status ?? behavior.status,
      headers: behavior.headers,
      body: rule.body ?? behavior.body,
      delayMs: rule.delayMs ?? behavior.delayMs,
    };
  }

  if (behavior.kind === "timeout") {
    return { action: "abort", delayMs: rule.delayMs ?? behavior.delayMs };
  }

  // Flaky: the first N calls fail, every call after that goes through to the real backend.
  if (callNumber <= behavior.failuresBeforePass) {
    return {
      action: "respond",
      status: rule.status ?? behavior.failStatus,
      headers: { "Content-Type": "application/json" },
      body: rule.body ?? behavior.body,
      delayMs: rule.delayMs ?? 0,
    };
  }
  return PASSTHROUGH;
}
