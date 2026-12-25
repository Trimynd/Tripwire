import { BUILT_IN_PROFILES, type ChaosProfile, type ChaosRule } from "@tripwire/shared";

// Human-readable metadata for every built-in chaos profile, used by pickers and rule badges.

export interface ProfileMeta {
  profile: ChaosProfile;
  shortLabel: string;
  optionLabel: string;
  hint: string;
  defaultStatus: number | null;
  defaultDelayMs: number;
}

export const PROFILE_META: Record<ChaosProfile, ProfileMeta> = {
  "402_PAYMENT_REQUIRED": {
    profile: "402_PAYMENT_REQUIRED",
    shortLabel: "402 Payment",
    optionLabel: "402 · Payment Required",
    hint: "Fails with HTTP 402 JSON error",
    defaultStatus: 402,
    defaultDelayMs: 0,
  },
  "401_UNAUTHORIZED": {
    profile: "401_UNAUTHORIZED",
    shortLabel: "401 Unauth",
    optionLabel: "401 · Unauthorized",
    hint: "Fails with HTTP 401 session expired",
    defaultStatus: 401,
    defaultDelayMs: 0,
  },
  "429_RATE_LIMITED": {
    profile: "429_RATE_LIMITED",
    shortLabel: "429 Rate Limit",
    optionLabel: "429 · Rate Limited",
    hint: "Fails with HTTP 429 and Retry-After: 30",
    defaultStatus: 429,
    defaultDelayMs: 0,
  },
  "500_SERVER_ERROR": {
    profile: "500_SERVER_ERROR",
    shortLabel: "500 Server Err",
    optionLabel: "500 · Server Error",
    hint: "Fails with HTTP 500 internal error",
    defaultStatus: 500,
    defaultDelayMs: 0,
  },
  SLOW_TIMEOUT: {
    profile: "SLOW_TIMEOUT",
    shortLabel: "Slow Timeout",
    optionLabel: "Timeout · Slow (5s hang)",
    hint: "Waits 5s then fails like a dropped network",
    defaultStatus: null,
    defaultDelayMs: 5000,
  },
  MALFORMED_JSON: {
    profile: "MALFORMED_JSON",
    shortLabel: "Bad JSON",
    optionLabel: "200 · Malformed JSON",
    hint: "Returns HTTP 200 with truncated JSON",
    defaultStatus: 200,
    defaultDelayMs: 0,
  },
  FLAKY_NETWORK: {
    profile: "FLAKY_NETWORK",
    shortLabel: "Flaky (2× 503)",
    optionLabel: "503 · Flaky (2× fail, then pass)",
    hint: "Returns 503 twice, then passes through",
    defaultStatus: 503,
    defaultDelayMs: 0,
  },
};

/** Returns a short human-readable label for a chaos profile (for example "402 Payment"). */
export function formatProfileLabel(profile: ChaosProfile): string {
  return PROFILE_META[profile].shortLabel;
}

/** Returns a concise text summary of how many calls a rule targets (e.g. "Every call" or "First 2 calls"). */
export function formatRuleTimes(times: number | undefined): string {
  if (times === undefined) return "Every call";
  if (times === 1) return "First call only";
  return `First ${times} calls`;
}

/** Returns true when a rule has any custom status, delayMs, or response body override set. */
export function hasRuleOverrides(rule: ChaosRule): boolean {
  return rule.status !== undefined || rule.delayMs !== undefined || rule.body !== undefined;
}

/** Returns the default response body text for a chaos profile (empty string for network timeouts). */
export function defaultBodyForProfile(profile: ChaosProfile): string {
  const behavior = BUILT_IN_PROFILES[profile];
  if (behavior.kind === "timeout") return "";
  return behavior.body;
}
