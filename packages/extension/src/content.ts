import {
  PAGE_MESSAGE_SOURCE,
  type BackgroundToContentMessage,
  type PageRpcCall,
  type PageRpcResult,
  type PageToContentMessage,
  type RuntimeMessage,
} from "./messages";
import type { ChaosRule } from "@tripwire/shared";

// Runs in the extension's isolated world on every localhost page.
// It is the bridge between injected.ts (window.postMessage) and background.ts (chrome.runtime).

const RPC_TIMEOUT_MS = 8000;
const pendingRpcCalls = new Map<string, (result: PageRpcResult | null) => void>();

/** Sends a message to injected.ts. */
function postToPage(body: { type: "SYNC_RULES"; payload: ChaosRule[] } | { type: "RPC"; callId: string; call: PageRpcCall }): void {
  window.postMessage({ source: PAGE_MESSAGE_SOURCE, direction: "to-page", ...body }, window.location.origin);
}

// This script runs once per page load, so this tells the background that the tab's old page is gone.
chrome.runtime.sendMessage({ type: "CONTENT_PAGE_STARTED" }).catch(() => undefined);

/** Asks the background worker for the current rules and hands them to the page. */
async function pushRulesToPage(): Promise<void> {
  try {
    const rules = (await chrome.runtime.sendMessage({ type: "GET_RULES" })) as ChaosRule[] | undefined;
    postToPage({ type: "SYNC_RULES", payload: rules ?? [] });
  } catch {
    // The extension was reloaded or the worker is not ready. Rules arrive with the next SYNC_RULES.
  }
}

/**
 * Reports something to the background worker. Takes the message; returns nothing.
 * When the extension is reloaded, tabs that were already open keep this old script, but Chrome cuts it off:
 * sendMessage then throws. We stop faking errors in that tab, because nothing can record or clear them any more.
 */
function reportToBackground(message: RuntimeMessage): void {
  try {
    chrome.runtime.sendMessage(message).catch(() => undefined);
  } catch {
    window.removeEventListener("message", handleWindowMessage);
    postToPage({ type: "SYNC_RULES", payload: [] });
    console.warn("[Tripwire] The extension was reloaded. Refresh this page to record its API calls again.");
  }
}

/** Asks the page to do something and waits for its answer (null if it does not answer in time). */
function callPage(call: PageRpcCall): Promise<PageRpcResult | null> {
  const callId = crypto.randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingRpcCalls.delete(callId);
      resolve(null);
    }, RPC_TIMEOUT_MS);
    pendingRpcCalls.set(callId, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
    postToPage({ type: "RPC", callId, call });
  });
}

/** Handles messages from the page. Only messages from this window with our marker are trusted. */
function handleWindowMessage(event: MessageEvent): void {
  if (event.source !== window) return;
  const message = event.data as PageToContentMessage | undefined;
  if (!message || message.source !== PAGE_MESSAGE_SOURCE || message.direction !== "from-page") return;

  if (message.type === "READY") {
    void pushRulesToPage();
  } else if (message.type === "REQUEST_CAPTURED") {
    reportToBackground({ type: "CONTENT_REQUEST_CAPTURED", payload: message.payload });
  } else if (message.type === "PAGE_ERROR") {
    reportToBackground({ type: "CONTENT_PAGE_ERROR", payload: message.payload });
  } else if (message.type === "RPC_RESULT") {
    pendingRpcCalls.get(message.callId)?.(message.result);
    pendingRpcCalls.delete(message.callId);
  }
}

/** Handles messages from the background worker. */
function handleRuntimeMessage(
  message: BackgroundToContentMessage,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response: PageRpcResult | null) => void
): boolean {
  if (message.type === "SYNC_RULES") {
    postToPage({ type: "SYNC_RULES", payload: message.rules });
    return false;
  }
  if (message.type === "PAGE_RPC") {
    void callPage(message.call).then(sendResponse);
    return true; // we answer later, so keep the channel open
  }
  return false;
}

window.addEventListener("message", handleWindowMessage);
chrome.runtime.onMessage.addListener(handleRuntimeMessage);
void pushRulesToPage(); // covers the case where the page script started before this one
