import {
  BRIDGE_HOST,
  findMatchingRule,
  type ChaosRule,
  type ReplayResult,
  type ServerToExtensionMessage,
} from "@tripwire/shared";
import { BridgeConnection } from "./connection";
import { LOCAL_STORAGE_KEYS, type BackgroundToContentMessage, type PageRpcCall, type PageRpcResult, type RuntimeMessage } from "./messages";
import { redactConsoleErrors, redactNullableText, redactRequest, redactText } from "./redactor";
import { removeRules, upsertRule } from "./ruleList";
import { isLocalhostUrl } from "./sidepanel/filterHelpers";
import {
  addAiActivity,
  addFeedEntry,
  addPageError,
  addPinnedId,
  addPinSummary,
  clearAiActivity,
  clearFeed,
  readFeed,
  readPausedAgents,
  readRules,
  removeTabFromFeed,
  removeTabPageErrors,
  runExclusive,
  setAcceptsTasks,
  setBridgeStatus,
  setConnected,
  writeRules,
  writeSharedNotes,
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

/** Builds the local loopback WebSocket URL for a given port number. */
function bridgeUrlForPort(port: number): string {
  return `ws://${BRIDGE_HOST}:${port}`;
}

/** Checks that a value is a valid TCP port number (1 to 65535). */
function isValidPort(port: unknown): port is number {
  return typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535;
}

/** Reads the saved custom bridge port from local storage, or returns the build default. */
async function readConfiguredPort(): Promise<number> {
  const fallback = Number(__TRIPWIRE_PORT__);
  const stored = await chrome.storage.local.get(LOCAL_STORAGE_KEYS.port);
  const candidate = stored[LOCAL_STORAGE_KEYS.port];
  if (isValidPort(candidate)) return candidate;
  return fallback;
}

/** Updates the extension toolbar badge with the active fault count and connection state. */
async function updateActionBadge(connected: boolean, ruleCount: number): Promise<void> {
  if (!connected && ruleCount > 0) {
    await chrome.action.setBadgeText({ text: "!" }).catch(() => undefined);
    await chrome.action.setBadgeBackgroundColor({ color: "#DC2626" }).catch(() => undefined);
    return;
  }
  if (ruleCount > 0) {
    await chrome.action.setBadgeText({ text: String(ruleCount) }).catch(() => undefined);
    await chrome.action.setBadgeBackgroundColor({ color: "#7C3AED" }).catch(() => undefined);
    return;
  }
  await chrome.action.setBadgeText({ text: "" }).catch(() => undefined);
}

const connection = new BridgeConnection({
  url: bridgeUrlForPort(Number(__TRIPWIRE_PORT__)),
  onOpen: () => void sendStateToServer(),
  onMessage: (message) => void handleServerMessage(message),
  onStatusChange: (connected) =>
    void runExclusive(async () => {
      await setConnected(connected);
      if (!connected) {
        await setBridgeStatus(null);
      }
      const rules = await readRules();
      await updateActionBadge(connected, rules.length);
    }),
});

/** Tells the MCP server which rules are active and which AIs must not get tasks. */
async function sendStateToServer(): Promise<void> {
  const rules = await readRules();
  const pausedAgents = await readPausedAgents();
  connection.send({ type: "SYNC_STATE", payload: { rules, pausedAgents } });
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
    await updateActionBadge(connection.isOpen(), updated.length);
    await sendStateToServer();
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

/** Flag: fetch the raw request from the page, redact it, send it to the MCP server, which gives it to an AI. */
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
  const safeRequest = redactRequest(rawRequest);
  const pinnedAt = Date.now();
  const activeRule = rawRequest.chaosProfile ? findMatchingRule(rules, rawRequest.url) : null;

  connection.send({
    type: "PIN_REQUEST",
    payload: { request: safeRequest, activeRule, pinnedAt },
  });
  await runExclusive(async () => {
    await addPinnedId(requestId);
    const { method, url, status } = safeRequest;
    const simulated = rawRequest.chaosProfile !== null;
    await addPinSummary({ requestId, method, url, status, simulated, pinnedAt });
  });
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
    connection.send({ type: "REPLAY_RESULT", payload: failed("Unknown request id. Flag it again from the side panel.") });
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
  } else if (message.type === "AI_ACTIVITY") {
    await runExclusive(() => addAiActivity(message.payload));
  } else if (message.type === "BRIDGE_STATUS") {
    await runExclusive(() => setBridgeStatus(message.payload));
  } else if (message.type === "SYNC_NOTES") {
    await runExclusive(() => writeSharedNotes(message.payload.notes));
  }
}

/** Handles a message from a content script or the side panel. */
async function handleRuntimeMessage(message: RuntimeMessage, sender: chrome.runtime.MessageSender): Promise<unknown> {
  if (message.type === "GET_RULES") return readRules();

  if (message.type === "CONTENT_PAGE_STARTED") {
    if (sender.tab?.id !== undefined) await forgetTab(sender.tab.id);
    return { ok: true };
  }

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
  if (message.type === "PANEL_CLEAR_ACTIVITY") {
    await runExclusive(() => clearAiActivity());
    return { ok: true };
  }
  if (message.type === "PANEL_SET_PORT") {
    if (!isValidPort(message.port)) {
      return { ok: false, error: "Port must be a whole number between 1 and 65535." };
    }
    await chrome.storage.local.set({ [LOCAL_STORAGE_KEYS.port]: message.port });
    connection.setUrl(bridgeUrlForPort(message.port));
    return { ok: true };
  }
  if (message.type === "PANEL_RECONNECT") {
    connection.reconnectNow();
    return { ok: true };
  }
  if (message.type === "PANEL_POST_NOTE") {
    if (!connection.isOpen()) {
      return { ok: false, error: "Not connected to the MCP bridge." };
    }
    connection.send({
      type: "POST_SHARED_NOTE",
      payload: {
        to: message.to,
        topic: redactText(message.topic),
        message: redactText(message.message),
      },
    });
    return { ok: true };
  }
  if (message.type === "PANEL_CLEAR_NOTES") {
    if (!connection.isOpen()) {
      return { ok: false, error: "Not connected to the MCP bridge." };
    }
    connection.send({ type: "CLEAR_SHARED_NOTES", payload: {} });
    return { ok: true };
  }
  if (message.type === "PANEL_SET_ACCEPTS_TASKS") {
    await runExclusive(async () => {
      await setAcceptsTasks(message.agentName, message.acceptsTasks);
      await sendStateToServer();
    });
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

// A page that is gone forgets its requests, so its feed rows would be dead links. Remove them.
// A new localhost page says so itself (CONTENT_PAGE_STARTED). We cannot use "loading" for that:
// Chrome also sends it when an app changes its URL without loading a new page, for example after a login.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "loading" && !isLocalhostUrl(tab.url)) void forgetTab(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => void forgetTab(tabId));

// Workers sleep. This alarm wakes us up and reconnects if needed.
chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => connection.ensureConnected());
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);

/** Starts the WebSocket connection using the saved port (or default port) and syncs the toolbar badge. */
async function startBridge(): Promise<void> {
  const port = await readConfiguredPort();
  await runExclusive(async () => {
    await setConnected(false);
    const rules = await readRules();
    await updateActionBadge(false, rules.length);
  });
  connection.setUrl(bridgeUrlForPort(port));
}

void startBridge();
