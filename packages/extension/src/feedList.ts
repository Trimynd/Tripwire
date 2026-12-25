import { CONSOLE_ERROR_WINDOW_MS } from "@tripwire/shared";
import type { FeedEntry, PageErrorEntry } from "./messages";

// Pure helpers for the request feed, so they can be unit tested.

/** Returns the feed without the rows that belong to `tabId`. */
export function withoutTab(feed: FeedEntry[], tabId: number): FeedEntry[] {
  return feed.filter((entry) => entry.tabId !== tabId);
}

/** One API endpoint (method + path) and everything the feed knows about it. */
export interface EndpointGroup {
  key: string;
  method: string;
  path: string;
  /** How many calls of this endpoint are in the feed. */
  count: number;
  /** The newest call. This is the one that gets pinned. */
  latest: FeedEntry;
}

/** "/api/orders/list" from a full URL. Falls back to the raw text if it is not a URL. */
export function pathOfUrl(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/**
 * Groups the feed (newest first) by method + path. The groups keep the order in which
 * each endpoint was last used, newest first.
 */
export function groupByEndpoint(feed: FeedEntry[]): EndpointGroup[] {
  const groups = new Map<string, EndpointGroup>();
  for (const entry of feed) {
    const path = pathOfUrl(entry.url);
    const key = `${entry.method} ${path}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      groups.set(key, { key, method: entry.method, path, count: 1, latest: entry });
    }
  }
  return [...groups.values()];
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
