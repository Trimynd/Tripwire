import type { CapturedRequest, ChaosRule, ConsoleErrorEntry, ReplayResult, SweepReport } from "@tripwire/shared";

// The CONTRACT between the three parts of the extension. Person B (page side) and
// Person C (background + UI) both code against these types, so agree before changing them.
//
//   injected.ts  --window.postMessage-->  content.ts  --chrome.runtime-->  background.ts  <--storage/messages-->  side panel

/** Marker on every window.postMessage so we can ignore the page's own messages. */
export const PAGE_MESSAGE_SOURCE = "tripwire";

// injected.ts (MAIN world) -> content.ts
export type PageToContentMessage =
  | { source: typeof PAGE_MESSAGE_SOURCE; direction: "from-page"; type: "READY" }
  | { source: typeof PAGE_MESSAGE_SOURCE; direction: "from-page"; type: "REQUEST_CAPTURED"; payload: CapturedRequest }
  | { source: typeof PAGE_MESSAGE_SOURCE; direction: "from-page"; type: "PAGE_ERROR"; payload: ConsoleErrorEntry }
  | { source: typeof PAGE_MESSAGE_SOURCE; direction: "from-page"; type: "RPC_RESULT"; callId: string; result: PageRpcResult };

// content.ts -> injected.ts
export type ContentToPageMessage =
  | { source: typeof PAGE_MESSAGE_SOURCE; direction: "to-page"; type: "SYNC_RULES"; payload: ChaosRule[] }
  | { source: typeof PAGE_MESSAGE_SOURCE; direction: "to-page"; type: "RPC"; callId: string; call: PageRpcCall };

/** Things background can ask the page to do. */
export type PageRpcCall =
  | { method: "GET_REQUEST"; requestId: string } // return the raw captured request, incl. console errors
  | { method: "REPLAY"; requestId: string }; // re-run it through the patched fetch

export type PageRpcResult =
  | { method: "GET_REQUEST"; request: CapturedRequest | null }
  | { method: "REPLAY"; result: Omit<ReplayResult, "correlationId"> };

// content.ts / side panel -> background.ts (chrome.runtime.sendMessage)
export type RuntimeMessage =
  | { type: "CONTENT_REQUEST_CAPTURED"; payload: CapturedRequest }
  | { type: "CONTENT_PAGE_ERROR"; payload: ConsoleErrorEntry }
  | { type: "CONTENT_PAGE_LOADED" } // a new page really loaded (not an in-app page change)
  | { type: "GET_RULES" }
  | { type: "PANEL_SET_RULE"; rule: ChaosRule }
  | { type: "PANEL_CLEAR_RULES"; ruleId?: string } // no ruleId = clear every rule
  | { type: "PANEL_CLEAR_FEED" }
  | { type: "PANEL_RUN_SWEEP"; tabId: number }
  | { type: "PANEL_PIN_REQUEST"; requestId: string; tabId: number };

// background.ts -> content.ts (chrome.tabs.sendMessage)
export type BackgroundToContentMessage =
  | { type: "SYNC_RULES"; rules: ChaosRule[] }
  | { type: "GET_PAGE_STATE" }
  | { type: "PAGE_RPC"; call: PageRpcCall };

/** What content.ts answers to GET_PAGE_STATE. */
export interface PageState {
  /** When this page was loaded. A different number means it is a newly loaded page. */
  loadedAt: number;
  ready: boolean;
  /** All visible text. */
  text: string;
}

/** The state of the chaos sweep, shown in the side panel. */
export interface SweepProgress {
  running: boolean;
  done: number;
  total: number;
  report: SweepReport | null;
  error: string | null;
}

/** One row in the side panel's live feed. Already redacted, no bodies. */
export interface FeedEntry {
  id: string;
  tabId: number;
  method: string;
  url: string;
  status: number | null;
  chaosProfile: ChaosRule["profile"] | null;
  startedAt: number;
}

/** An error the web page itself threw (for example an unhandled promise rejection). Already redacted. */
export interface PageErrorEntry {
  tabId: number;
  message: string;
  timestamp: number;
}

/** Keys the background keeps in chrome.storage.session; the side panel reads them and listens for changes. */
export const STORAGE_KEYS = {
  rules: "rules", // ChaosRule[]
  feed: "feed", // FeedEntry[] (newest first, max 2000)
  connected: "connected", // boolean: WebSocket to the MCP server is open
  pinnedIds: "pinnedIds", // string[]
  sweep: "sweep", // SweepProgress, or missing when no sweep ran yet
  pageErrors: "pageErrors", // PageErrorEntry[] (newest first, max 30)
} as const;
