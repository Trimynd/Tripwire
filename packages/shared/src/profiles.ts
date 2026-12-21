import type { ChaosProfile } from "./types.js";

// What each chaos profile actually does. The browser and the test exporter both read this table.

export type FaultBehavior =
  /** Answer with a fake HTTP response (after an optional delay). */
  | { kind: "respond"; status: number; headers: Record<string, string>; body: string; delayMs: number }
  /** Wait, then fail like a dead network (fetch rejects, XHR fires "error"). */
  | { kind: "timeout"; delayMs: number }
  /** Fail the first few matching calls, then let the real request through. */
  | { kind: "flaky"; failStatus: number; failuresBeforePass: number; body: string };

const JSON_HEADERS = { "Content-Type": "application/json" };

export const BUILT_IN_PROFILES: Record<ChaosProfile, FaultBehavior> = {
  "402_PAYMENT_REQUIRED": {
    kind: "respond",
    status: 402,
    headers: JSON_HEADERS,
    body: JSON.stringify({ error: "payment_required", message: "Upgrade required to continue" }),
    delayMs: 0,
  },
  "401_UNAUTHORIZED": {
    kind: "respond",
    status: 401,
    headers: JSON_HEADERS,
    body: JSON.stringify({ error: "unauthorized", message: "Session expired" }),
    delayMs: 0,
  },
  "429_RATE_LIMITED": {
    kind: "respond",
    status: 429,
    headers: { ...JSON_HEADERS, "Retry-After": "30" },
    body: JSON.stringify({ error: "rate_limited", message: "Too many requests" }),
    delayMs: 0,
  },
  "500_SERVER_ERROR": {
    kind: "respond",
    status: 500,
    headers: JSON_HEADERS,
    body: JSON.stringify({ error: "internal_server_error", message: "Unexpected server failure" }),
    delayMs: 0,
  },
  SLOW_TIMEOUT: { kind: "timeout", delayMs: 5000 },
  MALFORMED_JSON: {
    kind: "respond",
    status: 200,
    headers: JSON_HEADERS,
    // Deliberately cut off in the middle, so JSON.parse throws.
    body: '{"data": [1, 2,',
    delayMs: 0,
  },
  FLAKY_NETWORK: {
    kind: "flaky",
    failStatus: 503,
    failuresBeforePass: 2,
    body: JSON.stringify({ error: "service_unavailable", message: "Temporary network failure" }),
  },
};
