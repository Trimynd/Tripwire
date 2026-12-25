import { findMatchingRule, type AiActivity, type ChaosRule, type TaskSummary } from "@tripwire/shared";
import { findErrorAfterCall, pathOfUrl, type EndpointGroup, type EndpointResult } from "../feedList";
import type { PageErrorEntry } from "../messages";

// Pure filtering and prompt helpers for the side panel, kept separate so they can be unit tested.

export type FeedFilterMode = "all" | "faulted" | "errors";

export interface FilterCriteria {
  query: string;
  mode: FeedFilterMode;
  onlyActiveTab: boolean;
  activeTabId: number | null;
}

/** Returns true when a URL belongs to localhost or 127.0.0.1 over http or https. */
export function isLocalhostUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const isHttp = parsed.protocol === "http:" || parsed.protocol === "https:";
    const isLocalHost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    return isHttp && isLocalHost;
  } catch {
    return false;
  }
}

/**
 * True when a result is a problem. A simulated 500 is a test, not a failure:
 * it only counts when the app itself broke on it.
 */
function isErrorResult(result: EndpointResult, pageErrors: PageErrorEntry[]): boolean {
  if (findErrorAfterCall(pageErrors, result.latest) !== null) return true;
  if (result.latest.chaosProfile !== null) return false;
  return result.latest.status === null || result.latest.status >= 400;
}

/** Filters grouped endpoints, and the results inside them, by active tab, search query, and status mode ("all", "faulted", or "errors"). */
export function filterEndpointGroups(
  groups: EndpointGroup[],
  rules: ChaosRule[],
  pageErrors: PageErrorEntry[],
  criteria: FilterCriteria
): EndpointGroup[] {
  const normalizedQuery = criteria.query.trim().toLowerCase();
  const filtered: EndpointGroup[] = [];

  for (const group of groups) {
    if (criteria.onlyActiveTab && criteria.activeTabId !== null && group.latest.tabId !== criteria.activeTabId) {
      continue;
    }

    if (normalizedQuery.length > 0) {
      const haystack = `${group.method} ${group.path} ${group.latest.url}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) continue;
    }

    let results = group.results;
    if (criteria.mode === "faulted") {
      results = results.filter((result) => result.latest.chaosProfile !== null);
    }
    if (criteria.mode === "errors") {
      results = results.filter((result) => isErrorResult(result, pageErrors));
    }
    // An endpoint with a simulation switched on stays visible before its first simulated call.
    const simulationIsOn = findMatchingRule(rules, group.latest.url) !== null;
    const keepWithoutResults = criteria.mode === "faulted" && simulationIsOn;
    if (results.length === 0 && !keepWithoutResults) continue;

    filtered.push({ ...group, results });
  }

  return filtered;
}

/** Says in a few words how far the AI is with a flag. Takes the server's task for it; returns text. */
export function describeTask(task: TaskSummary): string {
  const agentName = task.agentName ?? "An AI";
  if (task.status === "queued") return "Queued until an AI is free";
  if (task.status === "assigned") return `Assigned to ${agentName}, not started`;
  if (task.status === "working") return `${agentName} is working on it`;
  if (task.status === "done") return `Done by ${agentName}`;
  return `${agentName} did not finish it`;
}

/** Same, but from the flag's log (newest step first). Used when the server restarted and forgot the task. */
export function describeSteps(steps: AiActivity[]): string {
  const latestNote = steps.find((step) => step.kind === "note");
  if (!latestNote) return "Sent earlier. Flag it again to restart it";
  if (latestNote.status === "done") return `Done by ${latestNote.client}`;
  return `${latestNote.client} did not finish it`;
}

/** Builds a ready-to-paste prompt for an AI. Takes the method and URL (or path) of a flagged request. */
export function buildAiPrompt(method: string, url: string): string {
  const path = pathOfUrl(url);
  return `Read my flagged Tripwire request for ${method} ${path}, fix the bug in the app, and replay it to verify the fix.`;
}
