import type { AiActivity, BridgeStatus, ChaosRule, SharedNote } from "@tripwire/shared";
import { withoutTab } from "./feedList";
import { LOCAL_STORAGE_KEYS, STORAGE_KEYS, type FeedEntry, type PageErrorEntry, type PinSummary } from "./messages";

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

/** Forgets the rows of one tab. Called when the tab reloads or closes: the page that made them is gone. */
export async function removeTabFromFeed(tabId: number): Promise<void> {
  const feed = await readFeed();
  const remaining = withoutTab(feed, tabId);
  if (remaining.length !== feed.length) await chrome.storage.session.set({ [STORAGE_KEYS.feed]: remaining });
}

/** Empties the whole feed and the list of page errors. */
export async function clearFeed(): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.feed]: [], [STORAGE_KEYS.pageErrors]: [] });
}

const MAX_PAGE_ERRORS = 30;

/** Remembers an error the page threw (newest first). */
export async function addPageError(entry: PageErrorEntry): Promise<void> {
  const errors = await readKey<PageErrorEntry[]>(STORAGE_KEYS.pageErrors, []);
  await chrome.storage.session.set({ [STORAGE_KEYS.pageErrors]: [entry, ...errors].slice(0, MAX_PAGE_ERRORS) });
}

/** Forgets the page errors of one tab (it reloaded or closed). */
export async function removeTabPageErrors(tabId: number): Promise<void> {
  const errors = await readKey<PageErrorEntry[]>(STORAGE_KEYS.pageErrors, []);
  const remaining = errors.filter((error) => error.tabId !== tabId);
  if (remaining.length !== errors.length) await chrome.storage.session.set({ [STORAGE_KEYS.pageErrors]: remaining });
}

const MAX_AI_ACTIVITIES = 100;

/** Remembers something the AI did (newest first). Takes one activity; returns nothing. */
export async function addAiActivity(activity: AiActivity): Promise<void> {
  const activities = await readKey<AiActivity[]>(STORAGE_KEYS.aiActivity, []);
  await chrome.storage.session.set({ [STORAGE_KEYS.aiActivity]: [activity, ...activities].slice(0, MAX_AI_ACTIVITIES) });
}

/** Empties the AI activity log. */
export async function clearAiActivity(): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.aiActivity]: [] });
}

export async function setConnected(connected: boolean): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.connected]: connected });
}

export async function addPinnedId(requestId: string): Promise<void> {
  const pinnedIds = await readKey<string[]>(STORAGE_KEYS.pinnedIds, []);
  if (pinnedIds.includes(requestId)) return;
  await chrome.storage.session.set({ [STORAGE_KEYS.pinnedIds]: [...pinnedIds, requestId] });
}

const MAX_PIN_SUMMARIES = 20;

/** Remembers a pin for the pin log (newest first). Pinning the same request again replaces the old entry. */
export async function addPinSummary(pin: PinSummary): Promise<void> {
  const pins = await readKey<PinSummary[]>(STORAGE_KEYS.pins, []);
  const otherPins = pins.filter((existing) => existing.requestId !== pin.requestId);
  await chrome.storage.session.set({ [STORAGE_KEYS.pins]: [pin, ...otherPins].slice(0, MAX_PIN_SUMMARIES) });
}

/** Saves the latest connected-agents and bridge health snapshot from the MCP server. */
export async function setBridgeStatus(status: BridgeStatus | null): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.bridgeStatus]: status });
}

/** Replaces the side panel's copy of the shared memory notes from the bridge. */
export async function writeSharedNotes(notes: SharedNote[]): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.sharedNotes]: notes });
}

/** Returns the names of the AIs that the developer switched off for tasks. */
export async function readPausedAgents(): Promise<string[]> {
  const stored = await chrome.storage.local.get(LOCAL_STORAGE_KEYS.pausedAgents);
  return (stored[LOCAL_STORAGE_KEYS.pausedAgents] as string[] | undefined) ?? [];
}

/** Switches tasks on or off for one AI. Every AI is on until it is switched off. */
export async function setAcceptsTasks(agentName: string, acceptsTasks: boolean): Promise<void> {
  const pausedAgents = await readPausedAgents();
  const updated = pausedAgents.filter((name) => name !== agentName);
  if (!acceptsTasks) updated.push(agentName);
  await chrome.storage.local.set({ [LOCAL_STORAGE_KEYS.pausedAgents]: updated });
}
