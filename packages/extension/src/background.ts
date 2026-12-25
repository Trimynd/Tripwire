import {
  findMatchingRule,
  type CapturedRequest,
  type ChaosRule,
  type ReplayResult,
  type ServerToExtensionMessage,
} from "@chaosbridge/shared";
import { createConnection } from "./connection";
import {
  STORAGE_KEYS,
  type BackgroundToContentMessage,
  type FeedEntry,
  type PageRpcCall,
  type PageRpcResult,
  type RuntimeMessage,
} from "./messages";
import { redactConsoleErrors, redactNullableText, redactRequest, redactText } from "./redactor";
import { removeRules, upsertRule } from "./rules";

// The extension's background service worker: the source of truth for rules, the live feed and pins.
// It is the ONLY part that sends data to the MCP server, and it always redacts first.
// State lives in chrome.storage.session because Chrome may stop this worker at any time and forget variables.

const MAX_FEED_ENTRIES = 100;
const KEEPALIVE_ALARM_NAME = "chaosbridge-keepalive";
/** The pages the extension works on (same as host_permissions in manifest.json). */
const LOCALHOST_URL_PATTERNS = ["http://localhost/*", "http://127.0.0.1/*"];

// ---------- storage ----------

/** Reads the active rules. In: nothing. Out: the rules (empty list if none). */
async function readRules(): Promise<ChaosRule[]> {
  const stored = await chrome.storage.session.get(STORAGE_KEYS.rules);
  return (stored[STORAGE_KEYS.rules] as ChaosRule[] | undefined) ?? [];
}

/** Reads the live feed. In: nothing. Out: the feed entries, newest first. */
async function readFeed(): Promise<FeedEntry[]> {
  const stored = await chrome.storage.session.get(STORAGE_KEYS.feed);
  return (stored[STORAGE_KEYS.feed] as FeedEntry[] | undefined) ?? [];
}

/** Reads the ids of pinned requests. In: nothing. Out: the ids. */
async function readPinnedIds(): Promise<string[]> {
  const stored = await chrome.storage.session.get(STORAGE_KEYS.pinnedIds);
  return (stored[STORAGE_KEYS.pinnedIds] as string[] | undefined) ?? [];
}

let storageQueue: Promise<void> = Promise.resolve();

/**
 * Runs read-change-write storage updates one after another. Without this, two events arriving
 * together could both read the old list and one change would be lost.
 * In: the update task. Out: a Promise that resolves when this task is done.
 */
function runInOrder(task: () => Promise<void>): Promise<void> {
  const result = storageQueue.then(task);
  // A failed task must not block the ones after it.
  storageQueue = result.catch(() => undefined);
  return result;
}

// ---------- rules ----------

/** Sends the rules to every open localhost tab. In: the rules. Out: a Promise that resolves when sent. */
async function sendRulesToTabs(rules: ChaosRule[]): Promise<void> {
  const tabs = await chrome.tabs.query({ url: LOCALHOST_URL_PATTERNS });
  const message: BackgroundToContentMessage = { type: "SYNC_RULES", rules };
  for (const tab of tabs) {
    if (tab.id === undefined) {
      continue;
    }
    // A tab without our content script (opened before the extension loaded) just fails; that is fine.
    chrome.tabs.sendMessage(tab.id, message).catch(() => undefined);
  }
}

/** Saves the rules and pushes them to the tabs and to the MCP server. In: the new rules. Out: a Promise. */
async function saveRules(rules: ChaosRule[]): Promise<void> {
  await chrome.storage.session.set({ [STORAGE_KEYS.rules]: rules });
  await sendRulesToTabs(rules);
  connection.send({ type: "SYNC_STATE", payload: { rules } });
}

/** Adds a rule (replacing one with the same pattern). In: the rule. Out: a Promise. */
function setRule(rule: ChaosRule): Promise<void> {
  return runInOrder(async () => {
    const rules = await readRules();
    await saveRules(upsertRule(rules, rule));
  });
}

/** Removes the rules for a pattern, or all rules. In: an optional pattern. Out: a Promise. */
function clearRules(urlPattern?: string): Promise<void> {
  return runInOrder(async () => {
    const rules = await readRules();
    await saveRules(removeRules(rules, urlPattern));
  });
}

// ---------- feed ----------

/**
 * Adds a request summary to the top of the live feed (keeps the newest 100).
 * In: the captured request summary and the tab it came from. Out: a Promise.
 */
function addFeedEntry(request: CapturedRequest, tabId: number): Promise<void> {
  const entry: FeedEntry = {
    id: request.id,
    tabId,
    method: request.method,
    url: redactText(request.url),
    status: request.status,
    chaosProfile: request.chaosProfile,
    startedAt: request.startedAt,
  };
  return runInOrder(async () => {
    const feed = await readFeed();
    const newFeed = [entry, ...feed].slice(0, MAX_FEED_ENTRIES);
    await chrome.storage.session.set({ [STORAGE_KEYS.feed]: newFeed });
  });
}

// ---------- talking to a page ----------

/**
 * Asks the page in a tab to do something (through its content script).
 * In: the tab id and the call. Out: the page's answer, or null if the tab is gone or did not answer.
 */
async function callPage(tabId: number, call: PageRpcCall): Promise<PageRpcResult | null> {
  const message: BackgroundToContentMessage = { type: "PAGE_RPC", call };
  try {
    const answer = (await chrome.tabs.sendMessage(tabId, message)) as PageRpcResult | null | undefined;
    return answer ?? null;
  } catch {
    return null;
  }
}

/**
 * The side panel clicked "Pin to AI": get the full request from the page, redact it, send it to the MCP server.
 * In: the request id and its tab. Out: an error text for the panel, or null on success.
 */
async function pinRequest(requestId: string, tabId: number): Promise<string | null> {
  const answer = await callPage(tabId, { method: "GET_REQUEST", requestId });
  if (!answer || answer.method !== "GET_REQUEST" || !answer.request) {
    return "The page no longer has this request. Trigger it again, then pin the new row.";
  }

  const rules = await readRules();
  const activeRule = findMatchingRule(rules, answer.request.url);
  const sent = connection.send({
    type: "PIN_REQUEST",
    payload: { request: redactRequest(answer.request), activeRule, pinnedAt: Date.now() },
  });
  if (!sent) {
    return "Not connected to the MCP server. Start it (your AI client starts it for you), then try again.";
  }

  await runInOrder(async () => {
    const pinnedIds = await readPinnedIds();
    if (!pinnedIds.includes(requestId)) {
      await chrome.storage.session.set({ [STORAGE_KEYS.pinnedIds]: [...pinnedIds, requestId] });
    }
  });
  return null;
}

/**
 * Builds a replay result that says the replay could not run.
 * In: ids and the reason. Out: the ReplayResult.
 */
function failedReplay(correlationId: string, requestId: string, error: string): ReplayResult {
  return { correlationId, requestId, ok: false, status: null, responseBody: null, newConsoleErrors: [], error };
}

/**
 * The AI agent called replay_with_fault: re-run the request in its tab and send the redacted result back.
 * In: the request id and the server's correlation id. Out: a Promise that resolves when the answer was sent.
 */
async function handleReplayRequest(requestId: string, correlationId: string): Promise<void> {
  const feed = await readFeed();
  const entry = feed.find((candidate) => candidate.id === requestId);
  let result: ReplayResult;

  if (!entry) {
    result = failedReplay(correlationId, requestId, "The browser no longer knows this request. Trigger it again and re-pin it.");
  } else {
    const answer = await callPage(entry.tabId, { method: "REPLAY", requestId });
    if (!answer || answer.method !== "REPLAY") {
      result = failedReplay(correlationId, requestId, "The tab did not answer. Is it still open on the same page?");
    } else {
      const pageResult = answer.result;
      result = {
        ...pageResult,
        correlationId,
        responseBody: redactNullableText(pageResult.responseBody),
        newConsoleErrors: redactConsoleErrors(pageResult.newConsoleErrors),
        error: pageResult.error === undefined ? undefined : redactText(pageResult.error),
      };
    }
  }
  connection.send({ type: "REPLAY_RESULT", payload: result });
}

// ---------- incoming messages ----------

/** Handles a command from the MCP server. In: the message. Out: nothing. */
function handleServerMessage(message: ServerToExtensionMessage): void {
  if (message.type === "SET_CHAOS_RULE") {
    void setRule(message.payload);
  } else if (message.type === "CLEAR_CHAOS_RULES") {
    void clearRules(message.payload.urlPattern);
  } else if (message.type === "REPLAY_REQUEST") {
    void handleReplayRequest(message.payload.requestId, message.payload.correlationId);
  }
}

/**
 * Handles messages from content scripts and the side panel.
 * Returning true tells Chrome we will answer later (asynchronously).
 */
function handleRuntimeMessage(
  message: RuntimeMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response: unknown) => void
): boolean {
  if (message.type === "CONTENT_REQUEST_CAPTURED") {
    if (sender.tab?.id !== undefined) {
      void addFeedEntry(message.payload, sender.tab.id);
    }
    return false;
  }
  if (message.type === "GET_RULES") {
    void readRules().then(sendResponse);
    return true;
  }
  if (message.type === "PANEL_SET_RULE") {
    void setRule(message.rule).then(() => sendResponse(null));
    return true;
  }
  if (message.type === "PANEL_CLEAR_RULES") {
    void clearRules(message.urlPattern).then(() => sendResponse(null));
    return true;
  }
  if (message.type === "PANEL_PIN_REQUEST") {
    void pinRequest(message.requestId, message.tabId).then(sendResponse);
    return true;
  }
  return false;
}

// ---------- start ----------

const connection = createConnection({
  onOpen: () => {
    // Tell the server which faults are active, so its view matches ours after every (re)connect.
    void readRules().then((rules) => connection.send({ type: "SYNC_STATE", payload: { rules } }));
  },
  onMessage: handleServerMessage,
  onStatusChange: (connected) => {
    void chrome.storage.session.set({ [STORAGE_KEYS.connected]: connected });
  },
});

chrome.runtime.onMessage.addListener(handleRuntimeMessage);
// Clicking the toolbar icon opens the side panel.
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
// Chrome stops idle workers. The alarm wakes this worker every 30 s so it can reconnect if needed.
void chrome.alarms.create(KEEPALIVE_ALARM_NAME, { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM_NAME) {
    connection.connect();
  }
});
void chrome.storage.session.set({ [STORAGE_KEYS.connected]: false });
connection.connect();
