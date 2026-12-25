// The data shapes shared by the MCP server and the Chrome extension.

/** Every built-in way we can make an API misbehave. */
export const CHAOS_PROFILES = [
  "402_PAYMENT_REQUIRED",
  "401_UNAUTHORIZED",
  "429_RATE_LIMITED",
  "500_SERVER_ERROR",
  "SLOW_TIMEOUT",
  "MALFORMED_JSON",
  "FLAKY_NETWORK",
] as const;

export type ChaosProfile = (typeof CHAOS_PROFILES)[number];

/**
 * One active fault. Any request whose URL matches `urlPattern` gets the behaviour of `profile`.
 * `status`, `delayMs` and `body` are optional overrides of the profile's defaults.
 */
export interface ChaosRule {
  id: string;
  urlPattern: string;
  profile: ChaosProfile;
  status?: number;
  delayMs?: number;
  body?: string;
  /**
   * Only the first `times` matching calls get the fault; later calls go through to the real server.
   * Leave empty to fault every call. Example: times 1 on a 401 lets an app refresh its token and retry.
   */
  times?: number;
  /**
   * How `urlPattern` is compared with a URL.
   * - empty: "the URL contains this text" or a "*" wildcard (what the AI agent uses).
   * - "endpoint": exactly one endpoint, for example "/api/users/:id" (what the side panel uses).
   *   This way a fault on "/api/users" does not also break "/api/users/42".
   */
  match?: "endpoint";
  /** Only fault calls with this HTTP method. Leave empty for every method. */
  method?: string;
}

/** An error that happened on the page (window.onerror or an unhandled promise rejection). */
export interface ConsoleErrorEntry {
  kind: "error" | "unhandledrejection";
  message: string;
  stack: string | null;
  timestamp: number;
}

/** One API call the page made (fetch or XMLHttpRequest), with its response and timing. */
export interface CapturedRequest {
  id: string;
  pageUrl: string;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  /** null when the request never got a response (network error, abort). */
  status: number | null;
  responseHeaders: Record<string, string>;
  responseBody: string | null;
  /** Set when the request failed at network level, e.g. "Failed to fetch". */
  networkError: string | null;
  startedAt: number;
  durationMs: number;
  /** Which chaos profile faked this response; null when the real backend answered. */
  chaosProfile: ChaosProfile | null;
  consoleErrors: ConsoleErrorEntry[];
}

/** A request the developer pinned for the AI agent, already redacted. */
export interface PinnedSnapshot {
  request: CapturedRequest;
  activeRule: ChaosRule | null;
  pinnedAt: number;
}

/** What the browser reports back after re-running a pinned request. */
export interface ReplayResult {
  correlationId: string;
  requestId: string;
  ok: boolean;
  status: number | null;
  responseBody: string | null;
  newConsoleErrors: ConsoleErrorEntry[];
  /** Human-readable reason when ok is false. */
  error?: string;
}
