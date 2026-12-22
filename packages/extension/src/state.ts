import type { ChaosRule } from "@chaosbridge/shared";
import { STORAGE_KEYS, type FeedEntry } from "./messages";

// Everything the background worker remembers lives in chrome.storage.session.
// Why: an MV3 service worker can be shut down at any time and loses its variables.
// Session storage survives that, and the side panel can read it and listen for changes.

const MAX_FEED_ENTRIES = 100;

// Storage is read-then-write, so two events at once could overwrite each other.
// This queue makes sure only one change runs at a time.
let queueTail: Promise<unknown> = Promise.resolve();

/** Runs `task` after every earlier task has finished. */
export function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const result = queueTail.then(task, task);
  queueTail = result.catch(() => undefined);
  return result;
}

/** Reads one key from session storage, with a fallback when it is empty. */
async function readKey<T>(key: string, fallback: T): Promise<T> {
  const stored = await chrome.storage.session.get(key);
  return (stored[key] as T | undefined) ?? fallback;
}

export function readRules(): Promise<ChaosRule[]> {
  return readKey<ChaosRule[]>(STORAGE_KEYS.rules, []);
}

export async function writeRules(rules: ChaosRule[]): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.rules]: rules });
}

export function readFeed(): Promise<FeedEntry[]> {
  return readKey<FeedEntry[]>(STORAGE_KEYS.feed, []);
}

/** Adds an entry to the front of the feed (newest first). The same id replaces the old entry. */
export async function addFeedEntry(entry: FeedEntry): Promise<void> {
  const feed = await readFeed();
  const updated = [entry, ...feed.filter((existing) => existing.id !== entry.id)].slice(0, MAX_FEED_ENTRIES);
  await chrome.storage.session.set({ [STORAGE_KEYS.feed]: updated });
}

export async function setConnected(connected: boolean): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.connected]: connected });
}

export async function addPinnedId(requestId: string): Promise<void> {
  const pinnedIds = await readKey<string[]>(STORAGE_KEYS.pinnedIds, []);
  if (pinnedIds.includes(requestId)) return;
  await chrome.storage.session.set({ [STORAGE_KEYS.pinnedIds]: [...pinnedIds, requestId] });
}
