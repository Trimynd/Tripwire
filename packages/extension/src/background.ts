import {
  BRIDGE_HOST,
  findMatchingRule,
  type ChaosRule,
  type ReplayResult,
  type ServerToExtensionMessage,
} from "@tripwire/shared";
import { BridgeConnection } from "./connection";
import type { BackgroundToContentMessage, PageRpcCall, PageRpcResult, RuntimeMessage } from "./messages";
import { redactConsoleErrors, redactNullableText, redactRequest, redactText } from "./redactor";
import { removeRules, upsertRule } from "./ruleList";
import {
  addFeedEntry,
  addPageError,
  addPinnedId,
  clearFeed,
  readFeed,
  readRules,
  removeTabFromFeed,
  removeTabPageErrors,
  runExclusive,
  setConnected,
  writeRules,
} from "./state";

// The service worker: the extension's coordinator.
// It owns the rules, keeps the WebSocket to the MCP server, and redacts data before it leaves the browser.

// Must match "matches" in manifest.json.
const LOCAL_URL_PATTERNS = ["http://localhost/*", "http://127.0.0.1/*", "https://localhost/*", "https://127.0.0.1/*"];
const KEEPALIVE_ALARM = "tripwire-keepalive";

// Filled in by build.mjs (default 43110). Lets the automated test use its own port.
declare const __TRIPWIRE_PORT__: string;

interface CommandResult {
  ok: boolean;
  error?: string;
}

const connection = new BridgeConnection({
  url: `ws://${BRIDGE_HOST}:${__TRIPWIRE_PORT__}`,
  onOpen: () => void sendRulesToServer(),
  onMessage: (message) => void handleServerMessage(message),
  onStatusChange: (connected) => void runExclusive(() => setConnected(connected)),
});

/** Tells the MCP server which rules are active. */
async function sendRulesToServer(): Promise<void> {
  const rules = await readRules();
  connection.send({ type: "SYNC_STATE", payload: { rules } });
}

/** Sends the rules to every open localhost tab so the page patches use them. */
async function sendRulesToTabs(rules: ChaosRule[]): Promise<void> {
  const tabs = await chrome.tabs.query({ url: LOCAL_URL_PATTERNS });
  const message: BackgroundToContentMessage = { type: "SYNC_RULES", rules };
  for (const tab of tabs) {
    if (tab.id !== undefined) chrome.tabs.sendMessage(tab.id, message).catch(() => undefined);
  }
}

/** Changes the rule list, saves it, and tells the tabs and the server. */
function changeRules(update: (rules: ChaosRule[]) => ChaosRule[]): Promise<void> {
  return runExclusive(async () => {
    const updated = update(await readRules());
    await writeRules(updated);
    await sendRulesToTabs(updated);
    connection.send({ type: "SYNC_STATE", payload: { rules: updated } });
  });
}

/** Asks the page in one tab to do something. Returns null if it cannot answer. */
async function askPage(tabId: number, call: PageRpcCall): Promise<PageRpcResult | null> {
  const message: BackgroundToContentMessage = { type: "PAGE_RPC", call };
  try {
    return ((await chrome.tabs.sendMessage(tabId, message)) as PageRpcResult | null) ?? null;
  } catch {
    return null;
  }
}

/** Pin to AI: fetch the raw request from the page, redact it, send it to the MCP server. */
async function pinRequest(requestId: string, tabId: number): Promise<CommandResult> {
  if (!connection.isOpen()) {
    return { ok: false, error: "Not connected to the MCP server. Start your AI client with tripwire-mcp." };
  }
  const answer = await askPage(tabId, { method: "GET_REQUEST", requestId });
  if (!answer || answer.method !== "GET_REQUEST" || !answer.request) {
    return { ok: false, error: "The page no longer has this request. Reload the page and trigger it again." };
  }
  const rawRequest = answer.request;
  const rules = await readRules();
  const activeRule = rawRequest.chaosProfile ? findMatchingRule(rules, rawRequest.url) : null;

  connection.send({
    type: "PIN_REQUEST",
    payload: { request: redactRequest(rawRequest), activeRule, pinnedAt: Date.now() },
  });
  await runExclusive(() => addPinnedId(requestId));
  return { ok: true };
}

/** The MCP server asked us to run a pinned request again. */
async function handleReplay(requestId: string, correlationId: string): Promise<void> {
  const failed = (error: string): ReplayResult => ({
    correlationId,
    requestId,
    ok: false,
    status: null,
    responseBody: null,
    newConsoleErrors: [],
    error,
  });

  const feed = await readFeed();
  const entry = feed.find((candidate) => candidate.id === requestId);
  if (!entry) {
    connection.send({ type: "REPLAY_RESULT", payload: failed("Unknown request id. Pin it again from the side panel.") });
    return;
  }
  const answer = await askPage(entry.tabId, { method: "REPLAY", requestId });
  if (!answer || answer.method !== "REPLAY") {
    connection.send({ type: "REPLAY_RESULT", payload: failed("The page did not answer. Is the tab still open?") });
    return;
  }
  const result = answer.result;
  connection.send({
    type: "REPLAY_RESULT",
    payload: {
      ...result,
      correlationId,
      responseBody: redactNullableText(result.responseBody),
      newConsoleErrors: redactConsoleErrors(result.newConsoleErrors),
      error: result.error === undefined ? undefined : redactNullableText(result.error) ?? undefined,
    },
  });
}

/** Handles a command from the MCP server. */
async function handleServerMessage(message: ServerToExtensionMessage): Promise<void> {
  if (message.type === "SET_CHAOS_RULE") {
    await changeRules((rules) => upsertRule(rules, message.payload));
  } else if (message.type === "CLEAR_CHAOS_RULES") {
    await changeRules((rules) => removeRules(rules, message.payload.urlPattern));
  } else if (message.type === "REPLAY_REQUEST") {
    await handleReplay(message.payload.requestId, message.payload.correlationId);
  }
}

/** Handles a message from a content script or the side panel. */
async function handleRuntimeMessage(message: RuntimeMessage, sender: chrome.runtime.MessageSender): Promise<unknown> {
  if (message.type === "GET_RULES") return readRules();

  if (message.type === "CONTENT_REQUEST_CAPTURED") {
    const tabId = sender.tab?.id;
    if (tabId === undefined) return { ok: false };
    const safe = redactRequest(message.payload); // redact BEFORE it is stored anywhere
    await runExclusive(() =>
      addFeedEntry({
        id: safe.id,
        tabId,
        method: safe.method,
        url: safe.url,
        status: safe.status,
        chaosProfile: safe.chaosProfile,
        startedAt: safe.startedAt,
      })
    );
    return { ok: true };
  }
  if (message.type === "PANEL_SET_RULE") {
    await changeRules((rules) => upsertRule(rules, message.rule));
    return { ok: true };
  }
  if (message.type === "PANEL_CLEAR_RULES") {
    await changeRules((rules) => removeRules(rules, message.urlPattern));
    return { ok: true };
  }
  if (message.type === "CONTENT_PAGE_ERROR") {
    const tabId = sender.tab?.id;
    if (tabId === undefined) return { ok: false };
    const entry = { tabId, message: redactText(message.payload.message), timestamp: message.payload.timestamp };
    await runExclusive(() => addPageError(entry));
    return { ok: true };
  }
  if (message.type === "PANEL_CLEAR_FEED") {
    await runExclusive(() => clearFeed());
    return { ok: true };
  }
  if (message.type === "PANEL_PIN_REQUEST") return pinRequest(message.requestId, message.tabId);
  return { ok: false };
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  handleRuntimeMessage(message, sender)
    .then(sendResponse)
    .catch((error: unknown) => sendResponse({ ok: false, error: String(error) }));
  return true; // we answer asynchronously
});

/** Drops everything we remember about a tab's page (its requests and its errors). */
function forgetTab(tabId: number): Promise<void> {
  return runExclusive(async () => {
    await removeTabFromFeed(tabId);
    await removeTabPageErrors(tabId);
  });
}

// A reloaded or closed tab forgets its requests, so its feed rows would be dead links. Remove them.
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") void forgetTab(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => void forgetTab(tabId));

// Workers sleep. This alarm wakes us up and reconnects if needed.
chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => connection.ensureConnected());
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);

void runExclusive(() => setConnected(false)); // a fresh worker starts as "disconnected" until the socket opens
connection.start();
