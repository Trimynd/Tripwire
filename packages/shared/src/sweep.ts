import type { ChaosProfile } from "./types.js";

// The shapes used by the chaos sweep: "break every API of this page, one by one, and report what the page did".

/** The faults a sweep tries when nobody chooses: server error, unreadable answer, no answer at all. */
export const DEFAULT_SWEEP_PROFILES: ChaosProfile[] = ["500_SERVER_ERROR", "MALFORMED_JSON", "SLOW_TIMEOUT"];

/** A sweep stops starting new tests after this long, because AI clients give up on slow tools (often at 60 s). */
export const SWEEP_TIME_BUDGET_MS = 40_000;

/** How long the MCP server waits for a sweep report. */
export const SWEEP_TIMEOUT_MS = 55_000;

/**
 * What the page did when one API failed.
 * - blank_page:       almost everything on the page disappeared
 * - stuck_loading:    a "Loading..." text never went away
 * - app_error:        the app threw an error it did not catch
 * - hides_failure:    the page changed, but no text says that something failed ("No results")
 * - tells_user:       the page shows a text about the failure (this is the good one)
 * - no_change:        the page looks the same as always
 * - not_triggered:    the page did not call this API during the test
 */
export type SweepVerdict =
  | "blank_page"
  | "stuck_loading"
  | "app_error"
  | "hides_failure"
  | "tells_user"
  | "no_change"
  | "not_triggered";

/** One test: one API with one fault. */
export interface SweepResult {
  method: string;
  path: string;
  profile: ChaosProfile;
  verdict: SweepVerdict;
  /** What we saw, for example the error message or the new text on the page. */
  evidence: string;
}

export interface SweepReport {
  pageUrl: string;
  results: SweepResult[];
  /** APIs that already failed without a fault, so there was nothing healthy to compare with. */
  alreadyFailing: string[];
  /** Tests that did not fit in the time budget, as "GET /api/x 500_SERVER_ERROR". */
  notTested: string[];
  /** False when the page did not look healthy again after the sweep. Then later results are less reliable. */
  pageRecovered: boolean;
}

/** What to sweep. Empty fields mean "the default". */
export interface SweepOptions {
  profiles?: ChaosProfile[];
  /** Only test APIs whose path contains this text. */
  pathContains?: string;
}
