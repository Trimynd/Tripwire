import { findMatchingRule, type ChaosRule } from "@tripwire/shared";
import { findErrorAfterCall, type EndpointGroup } from "../feedList";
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

/** Filters grouped endpoints by active tab, search query, and status mode ("all", "faulted", or "errors"). */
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

    const activeRule = findMatchingRule(rules, group.latest.url);
    const hasFault = activeRule !== null || group.latest.chaosProfile !== null;
    const relatedError = findErrorAfterCall(pageErrors, group.latest);
    const statusFailed = group.latest.status === null || group.latest.status >= 400;
    const hasError = relatedError !== null || statusFailed;

    if (criteria.mode === "faulted" && !hasFault) continue;
    if (criteria.mode === "errors" && !hasError) continue;

    filtered.push(group);
  }

  return filtered;
}

/** Builds a ready-to-paste prompt for Antigravity or Claude Code referencing a pinned endpoint. */
export function buildAiPrompt(method: string, path: string): string {
  return `Read my pinned Tripwire request for ${method} ${path}, fix the bug in the app, and replay it to verify the fix.`;
}
