import type { ChaosRule } from "@chaosbridge/shared";
import {
  PAGE_MESSAGE_SOURCE,
  type BackgroundToContentMessage,
  type ContentToPageMessage,
  type PageRpcCall,
  type PageRpcResult,
  type PageToContentMessage,
  type RuntimeMessage,
} from "./messages";

// Runs in the page's tab, but in Chrome's "isolated world": it can use chrome.runtime, the page cannot.
// Its only job is relaying messages between injected.ts (window.postMessage) and background.ts (chrome.runtime).

/** How long we wait for the page to answer a request from background. */
const PAGE_RPC_TIMEOUT_MS = 9000;

let latestRules: ChaosRule[] = [];
/** Requests sent to the page that wait for an answer, by call id. */
const pendingPageCalls = new Map<string, (result: PageRpcResult | null) => void>();

/** Sends a message to injected.ts. In: the message. Out: nothing. */
function postToPage(message: ContentToPageMessage): void {
  window.postMessage(message, window.location.origin);
}

/** Sends the latest rules to injected.ts. In: nothing. Out: nothing. */
function sendRulesToPage(): void {
  postToPage({ source: PAGE_MESSAGE_SOURCE, direction: "to-page", type: "SYNC_RULES", payload: latestRules });
}

/**
 * Sends a message to background.ts. Errors (e.g. the extension was just reloaded) are ignored.
 * In: the message. Out: background's answer, or undefined.
 */
async function sendToBackground(message: RuntimeMessage): Promise<unknown> {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch {
    return undefined;
  }
}

/**
 * Asks injected.ts to do something and waits for its answer.
 * In: the call. Out: the page's answer, or null if it did not answer in time.
 */
function callPage(call: PageRpcCall): Promise<PageRpcResult | null> {
  const callId = crypto.randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingPageCalls.delete(callId);
      resolve(null);
    }, PAGE_RPC_TIMEOUT_MS);
    pendingPageCalls.set(callId, (result) => {
      clearTimeout(timer);
      pendingPageCalls.delete(callId);
      resolve(result);
    });
    postToPage({ source: PAGE_MESSAGE_SOURCE, direction: "to-page", type: "RPC", callId, call });
  });
}

/**
 * Handles messages from injected.ts. Only messages from this same window that carry our marker count.
 * In: the event. Out: nothing.
 */
function onWindowMessage(event: MessageEvent): void {
  if (event.source !== window) {
    return;
  }
  const data = event.data as PageToContentMessage | undefined;
  if (!data || data.source !== PAGE_MESSAGE_SOURCE || data.direction !== "from-page") {
    return;
  }
  if (data.type === "READY") {
    sendRulesToPage();
  } else if (data.type === "REQUEST_CAPTURED") {
    void sendToBackground({ type: "CONTENT_REQUEST_CAPTURED", payload: data.payload });
  } else if (data.type === "RPC_RESULT") {
    const resolve = pendingPageCalls.get(data.callId);
    if (resolve) {
      resolve(data.result);
    }
  }
}

/**
 * Handles messages from background.ts: new rules, or a request for the page.
 * Returning true tells Chrome we will answer later (asynchronously).
 */
function onBackgroundMessage(
  message: BackgroundToContentMessage,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response: unknown) => void
): boolean {
  if (message.type === "SYNC_RULES") {
    latestRules = message.rules;
    sendRulesToPage();
    return false;
  }
  if (message.type === "PAGE_RPC") {
    void callPage(message.call).then(sendResponse);
    return true;
  }
  return false;
}

window.addEventListener("message", onWindowMessage);
chrome.runtime.onMessage.addListener(onBackgroundMessage);

// Ask background for the current rules right away. injected.ts may not be listening yet;
// that is fine, because it says READY when it is and we send the rules again then.
void sendToBackground({ type: "GET_RULES" }).then((rules) => {
  if (Array.isArray(rules)) {
    latestRules = rules as ChaosRule[];
    sendRulesToPage();
  }
});
