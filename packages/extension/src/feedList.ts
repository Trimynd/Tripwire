import { CONSOLE_ERROR_WINDOW_MS } from "@tripwire/shared";
import type { FeedEntry, PageErrorEntry } from "./messages";

// Pure helpers for the request feed, so they can be unit tested.

/** Returns the feed without the rows that belong to `tabId`. */
export function withoutTab(feed: FeedEntry[], tabId: number): FeedEntry[] {
  return feed.filter((entry) => entry.tabId !== tabId);
}

/** One kind of answer an endpoint gave, for example "real 401" or "simulated 402". */
export interface EndpointResult {
  key: string;
  /** Every call with this answer, newest first. */
  callIds: string[];
  /** The newest call with this answer. This is the one that gets flagged. */
  latest: FeedEntry;
}

/** One API endpoint (server + method + path) and everything the feed knows about it. */
export interface EndpointGroup {
  key: string;
  /** The server, for example "localhost:3001". */
  host: string;
  method: string;
  path: string;
  /** How many calls of this endpoint are in the feed. */
  count: number;
  /** The newest call. */
  latest: FeedEntry;
  /** Every different answer this endpoint gave, newest first. */
  results: EndpointResult[];
}

/** "/api/orders/list" from a full URL. Falls back to the raw text if it is not a URL. */
export function pathOfUrl(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/** "localhost:3001" from a full URL. Returns "unknown server" if it is not a URL. */
export function hostOfUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "unknown server";
  }
}

/** Adds one call to the list of results: to the result with the same answer, or as a new result. */
function addToResults(results: EndpointResult[], entry: FeedEntry): void {
  const key = `${entry.chaosProfile ?? "real"} ${entry.status}`;
  const existing = results.find((result) => result.key === key);
  if (existing) {
    existing.callIds.push(entry.id);
    return;
  }
  results.push({ key, callIds: [entry.id], latest: entry });
}

/**
 * Groups the feed (newest first) by server + method + path. The groups keep the order in which
 * each endpoint was last used, newest first.
 */
export function groupByEndpoint(feed: FeedEntry[]): EndpointGroup[] {
  const groups = new Map<string, EndpointGroup>();
  for (const entry of feed) {
    const path = pathOfUrl(entry.url);
    const host = hostOfUrl(entry.url);
    const key = `${host} ${entry.method} ${path}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, host, method: entry.method, path, count: 0, latest: entry, results: [] };
      groups.set(key, group);
    }
    group.count += 1;
    addToResults(group.results, entry);
  }
  return [...groups.values()];
}

/** One folder in the endpoint tree: a server, or a part of the path such as "/api". */
export interface EndpointFolder {
  key: string;
  name: string;
  folders: EndpointFolder[];
  endpoints: EndpointGroup[];
}

/** Finds the folder called `name` in `folders`, or adds it. Returns the folder. */
function findOrAddFolder(folders: EndpointFolder[], key: string, name: string): EndpointFolder {
  const existing = folders.find((folder) => folder.key === key);
  if (existing) return existing;
  const folder: EndpointFolder = { key, name, folders: [], endpoints: [] };
  folders.push(folder);
  return folder;
}

/** Joins a folder with its only child ("/api" + "/v1" -> "/api/v1"), so the narrow panel needs fewer steps. */
function joinLonelyFolders(folder: EndpointFolder): EndpointFolder {
  const folders = folder.folders.map(joinLonelyFolders);
  const onlyChild = folders[0];
  if (folder.endpoints.length === 0 && folders.length === 1 && onlyChild) {
    return { ...onlyChild, name: folder.name + onlyChild.name };
  }
  return { ...folder, folders };
}

/**
 * Sorts endpoints into a tree: server -> path folders -> endpoints.
 * "/orders/list" goes into the folder "/orders"; "/login" sits directly under its server.
 * Sorted by name, so rows do not jump around while the app makes calls.
 */
export function buildEndpointTree(groups: EndpointGroup[]): EndpointFolder[] {
  const servers: EndpointFolder[] = [];
  const sortedGroups = [...groups].sort((a, b) => a.path.localeCompare(b.path));
  for (const group of sortedGroups) {
    let folder = findOrAddFolder(servers, group.host, group.host);
    const pathParts = group.path.split("/").filter((part) => part !== "");
    const folderParts = pathParts.slice(0, -1);
    for (const part of folderParts) {
      folder = findOrAddFolder(folder.folders, `${folder.key}/${part}`, `/${part}`);
    }
    folder.endpoints.push(group);
  }
  return servers.map((server) => ({ ...server, folders: server.folders.map(joinLonelyFolders) }));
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
