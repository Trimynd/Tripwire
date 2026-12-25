import type { SweepVerdict } from "@tripwire/shared";

// Decides what a page did when an API failed, by comparing it with the healthy page.
// Pure functions only, so they are easy to unit test.

/** What a page looked like after it settled. */
export interface PageView {
  /** All visible text of the page. */
  text: string;
  /** Messages of errors the app did not catch. */
  errors: string[];
  /** True when at least one call got the fake answer. */
  sawFault: boolean;
}

const LOADING_WORDS = /\b(loading|signing in|please wait)\b/i;
const FAILURE_WORDS =
  /\b(errors?|fail(ed|ure)?|wrong|could ?n[o']t|can[' ]?t|cannot|unable|unavailable|try again|retry|problem|sorry|timed out|offline|expired)\b/i;

/** A page keeps less than this share of its text = we call it blank. */
const BLANK_SHARE = 0.1;
const MAX_EVIDENCE_CHARS = 160;

/** Splits page text into trimmed lines without the empty ones. */
export function toLines(text: string): string[] {
  const lines = text.split("\n").map((line) => line.trim());
  return lines.filter((line) => line !== "");
}

/** Cuts long evidence so the report stays short. */
function shorten(text: string): string {
  if (text.length <= MAX_EVIDENCE_CHARS) return text;
  return text.slice(0, MAX_EVIDENCE_CHARS) + "...";
}

/**
 * In: the healthy page (loaded twice, because some text such as a clock differs on every load)
 * and the page while one API was failing. Out: a verdict plus the evidence for it.
 * The order of the checks matters: the worst thing that happened wins.
 */
export function judgePage(healthyViews: PageView[], faultedView: PageView): { verdict: SweepVerdict; evidence: string } {
  if (!faultedView.sawFault) return { verdict: "not_triggered", evidence: "The page did not call this API during the test." };

  const healthyLines = new Set(healthyViews.flatMap((view) => toLines(view.text)));
  const healthyErrors = new Set(healthyViews.flatMap((view) => view.errors));
  const healthyLength = Math.min(...healthyViews.map((view) => view.text.trim().length));
  const faultedLines = toLines(faultedView.text);

  const newLines = faultedLines.filter((line) => !healthyLines.has(line));
  const newError = faultedView.errors.find((message) => !healthyErrors.has(message));

  if (healthyLength > 0 && faultedView.text.trim().length < healthyLength * BLANK_SHARE) {
    return { verdict: "blank_page", evidence: shorten(newError ?? "Almost all text disappeared from the page.") };
  }
  const loadingLine = newLines.find((line) => LOADING_WORDS.test(line) && !FAILURE_WORDS.test(line));
  if (loadingLine) return { verdict: "stuck_loading", evidence: shorten(loadingLine) };

  if (newError) return { verdict: "app_error", evidence: shorten(newError) };

  const failureLine = newLines.find((line) => FAILURE_WORDS.test(line));
  if (failureLine) return { verdict: "tells_user", evidence: shorten(failureLine) };

  if (newLines[0] !== undefined) return { verdict: "hides_failure", evidence: shorten(`Now shows: ${newLines[0]}`) };

  // Only text that was there on EVERY healthy load counts as "disappeared".
  const alwaysThere = healthyViews
    .map((view) => toLines(view.text))
    .reduce((common, lines) => common.filter((line) => lines.includes(line)));
  const missing = alwaysThere.filter((line) => !faultedLines.includes(line));
  if (missing[0] !== undefined) {
    return { verdict: "hides_failure", evidence: shorten(`${missing.length} text(s) disappeared, for example: ${missing[0]}`) };
  }
  return { verdict: "no_change", evidence: "The page looks the same as without the fault." };
}
