import { CONSOLE_ERROR_WINDOW_MS, endpointPath, isFailedStatus, type ChaosRule } from "@tripwire/shared";
import type { FeedEntry, PageErrorEntry } from "./messages";

// Pure helpers for the request feed, so they can be unit tested.

/** Returns the feed without the rows that belong to `tabId`. */
export function withoutTab(feed: FeedEntry[], tabId: number): FeedEntry[] {
  return feed.filter((entry) => entry.tabId !== tabId);
}

/**
 * Shortens the feed to `limit` rows. In: rows, newest first. Out: at most `limit` rows, same order.
 * The oldest successful calls go first, so a rare failure is not lost among thousands of good calls.
 */
export function trimFeed(feed: FeedEntry[], limit: number): FeedEntry[] {
  let rowsToDrop = feed.length - limit;
  if (rowsToDrop <= 0) return feed;

  const kept: FeedEntry[] = [];
  for (let index = feed.length - 1; index >= 0; index--) {
    const entry = feed[index]!;
    if (rowsToDrop > 0 && !isFailedStatus(entry.status)) {
      rowsToDrop -= 1;
    } else {
      kept.push(entry);
    }
  }
  kept.reverse();
  return kept.slice(0, limit); // only cuts more when nearly every call failed
}

/** One API endpoint (method + path) and everything the feed knows about it. */
export interface EndpointGroup {
  key: string;
  method: string;
  /** The path with ids replaced, for example "/api/users/:id". */
  path: string;
  /** How many calls of this endpoint are in the feed. */
  count: number;
  failedCount: number;
  latest: FeedEntry;
  /** The newest call that failed, or null when all of them worked. */
  latestFailure: FeedEntry | null;
}

/**
 * Groups the feed (newest first) by method + endpoint path. The groups keep the order in which
 * each endpoint was last used, newest first.
 */
export function groupByEndpoint(feed: FeedEntry[]): EndpointGroup[] {
  const groups = new Map<string, EndpointGroup>();
  for (const entry of feed) {
    const path = endpointPath(entry.url);
    const key = `${entry.method} ${path}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, method: entry.method, path, count: 0, failedCount: 0, latest: entry, latestFailure: null };
      groups.set(key, group);
    }
    group.count += 1;
    if (isFailedStatus(entry.status)) {
      group.failedCount += 1;
      if (group.latestFailure === null) group.latestFailure = entry;
    }
  }
  return [...groups.values()];
}

/** Which endpoints the panel shows. */
export type PanelView = "all" | "failed" | "faults";

/** An endpoint together with the fault that is active on it (or null). */
export interface PanelRow {
  group: EndpointGroup;
  rule: ChaosRule | null;
}

/** Keeps the rows that fit the chosen view and contain the search text (method or path). */
export function filterRows(rows: PanelRow[], view: PanelView, searchText: string): PanelRow[] {
  const search = searchText.trim().toLowerCase();
  return rows.filter((row) => {
    if (view === "failed" && row.group.failedCount === 0) return false;
    if (view === "faults" && row.rule === null) return false;
    return row.group.key.toLowerCase().includes(search);
  });
}

/** Puts the interesting rows on top: active faults, then failures, then the rest. */
export function sortRows(rows: PanelRow[]): PanelRow[] {
  const withFault = rows.filter((row) => row.rule !== null);
  const failed = rows.filter((row) => row.rule === null && row.group.failedCount > 0);
  const healthy = rows.filter((row) => row.rule === null && row.group.failedCount === 0);
  return [...withFault, ...failed, ...healthy];
}

/**
 * Did the page throw an error right after this call (same tab, within a couple of seconds)?
 * Returns the newest such error, or null. This is how the panel can say "your app broke".
 */
export function findErrorAfterCall(errors: PageErrorEntry[], call: FeedEntry): PageErrorEntry | null {
  const windowStart = call.startedAt - 500;
  const windowEnd = call.startedAt + CONSOLE_ERROR_WINDOW_MS;
  const match = errors.find((error) => error.tabId === call.tabId && error.timestamp >= windowStart && error.timestamp <= windowEnd);
  return match ?? null;
}
