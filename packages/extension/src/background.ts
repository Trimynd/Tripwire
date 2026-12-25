import {
  BRIDGE_HOST,
  findMatchingRule,
  type ChaosRule,
  type ReplayResult,
  type ServerToExtensionMessage,
  type SweepOptions,
  type SweepReport,
} from "@tripwire/shared";
import { BridgeConnection } from "./connection";
import type { BackgroundToContentMessage, PageRpcCall, PageRpcResult, RuntimeMessage } from "./messages";
import { redactConsoleErrors, redactNullableText, redactRequest, redactText } from "./redactor";
import { removeRuleById, removeRules, upsertRule } from "./ruleList";
import { runSweep } from "./sweep";
import {
  addFeedEntry,
  addPageError,
  addPinnedId,
  clearFeed,
  dropWaitingEntries,
  readFeed,
  readPageErrors,
  readRules,
  removeTabFromFeed,
  removeTabPageErrors,
  runExclusive,
  saveWaitingEntries,
  setConnected,
  writeRules,
  writeSweep,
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
  const activeRule = rawRequest.chaosProfile ? findMatchingRule(rules, rawRequest.url, rawRequest.method) : null;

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

  await saveWaitingEntries(); // the call may be so new that it is not stored yet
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

let sweepIsRunning = false;

/** Runs a chaos sweep on one tab and keeps the side panel informed. Only one sweep at a time. */
async function startSweep(tabId: number, options: SweepOptions): Promise<SweepReport> {
  if (sweepIsRunning) throw new Error("A sweep is already running. Wait until it is finished.");
  sweepIsRunning = true;
  const idle = { running: false, done: 0, total: 0, report: null, error: null };
  try {
    await writeSweep({ ...idle, running: true });
    const report = await runSweep(tabId, options, {
      setRules: (rules) => changeRules(() => rules),
      readRules,
      readFeed: async () => {
        await saveWaitingEntries();
        return readFeed();
      },
      readPageErrors,
      onProgress: (done, total) => writeSweep({ ...idle, running: true, done, total }),
    });
    await writeSweep({ ...idle, report });
    return report;
  } catch (error) {
    await writeSweep({ ...idle, error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    sweepIsRunning = false;
  }
}

/** The MCP server asked for a sweep. We test the tab that made the newest API call. */
async function handleSweepRequest(options: SweepOptions, correlationId: string): Promise<void> {
  try {
    await saveWaitingEntries();
    const newestCall = (await readFeed())[0];
    if (!newestCall) throw new Error("No API calls seen yet. Open or refresh your localhost page first.");
    const report = await startSweep(newestCall.tabId, options);
    connection.send({ type: "SWEEP_RESULT", payload: { correlationId, report } });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    connection.send({ type: "SWEEP_RESULT", payload: { correlationId, report: null, error: reason } });
  }
}

/** Handles a command from the MCP server. */
async function handleServerMessage(message: ServerToExtensionMessage): Promise<void> {
  if (message.type === "SET_CHAOS_RULE") {
    await changeRules((rules) => upsertRule(rules, message.payload));
  } else if (message.type === "CLEAR_CHAOS_RULES") {
    await changeRules((rules) => removeRules(rules, message.payload.urlPattern));
  } else if (message.type === "REPLAY_REQUEST") {
    await handleReplay(message.payload.requestId, message.payload.correlationId);
  } else if (message.type === "RUN_SWEEP") {
    const { correlationId, profiles, pathContains } = message.payload;
    await handleSweepRequest({ profiles, pathContains }, correlationId);
  }
}

/** Handles a message from a content script or the side panel. */
async function handleRuntimeMessage(message: RuntimeMessage, sender: chrome.runtime.MessageSender): Promise<unknown> {
  if (message.type === "GET_RULES") return readRules();

  if (message.type === "CONTENT_REQUEST_CAPTURED") {
    const tabId = sender.tab?.id;
    if (tabId === undefined) return { ok: false };
    const safe = redactRequest(message.payload); // redact BEFORE it is stored anywhere
    addFeedEntry({
      id: safe.id,
      tabId,
      method: safe.method,
      url: safe.url,
      status: safe.status,
      chaosProfile: safe.chaosProfile,
      startedAt: safe.startedAt,
    });
    return { ok: true };
  }
  if (message.type === "CONTENT_PAGE_LOADED") {
    if (sender.tab?.id !== undefined) await forgetTab(sender.tab.id);
    return { ok: true };
  }
  if (message.type === "PANEL_SET_RULE") {
    await changeRules((rules) => upsertRule(rules, message.rule));
    return { ok: true };
  }
  if (message.type === "PANEL_CLEAR_RULES") {
    const { ruleId } = message;
    await changeRules((rules) => (ruleId === undefined ? [] : removeRuleById(rules, ruleId)));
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
  if (message.type === "PANEL_RUN_SWEEP") {
    startSweep(message.tabId, {}).catch(() => undefined); // the panel reads the result from storage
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
  dropWaitingEntries(tabId);
  return runExclusive(async () => {
    await removeTabFromFeed(tabId);
    await removeTabPageErrors(tabId);
  });
}

// A closed tab forgets its requests, so its feed rows would be dead links. Remove them.
// Reloads are announced by content.ts (CONTENT_PAGE_LOADED). We do not use tabs.onUpdated for that:
// Chrome also reports "loading" when a React app only changes its URL, and the list would vanish.
chrome.tabs.onRemoved.addListener((tabId) => void forgetTab(tabId));

// Workers sleep. This alarm wakes us up and reconnects if needed.
chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => connection.ensureConnected());
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);

void writeSweep(null); // a sweep cannot survive a worker restart
void runExclusive(() => setConnected(false)); // a fresh worker starts as "disconnected" until the socket opens
connection.start();
