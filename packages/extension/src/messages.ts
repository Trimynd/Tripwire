import type { CapturedRequest, ChaosRule, ConsoleErrorEntry, ReplayResult } from "@tripwire/shared";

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
  | { type: "CONTENT_PAGE_STARTED" } // a new page loaded in this tab
  | { type: "GET_RULES" }
  | { type: "PANEL_SET_RULE"; rule: ChaosRule }
  | { type: "PANEL_CLEAR_RULES"; urlPattern?: string }
  | { type: "PANEL_CLEAR_FEED" }
  | { type: "PANEL_CLEAR_ACTIVITY" }
  | { type: "PANEL_PIN_REQUEST"; requestId: string; tabId: number }
  | { type: "PANEL_SET_ACCEPTS_TASKS"; agentName: string; acceptsTasks: boolean }
  | { type: "PANEL_POST_NOTE"; to: string | null; topic: string; message: string }
  | { type: "PANEL_CLEAR_NOTES" }
  | { type: "PANEL_SET_PORT"; port: number }
  | { type: "PANEL_RECONNECT" };

// background.ts -> content.ts (chrome.tabs.sendMessage)
export type BackgroundToContentMessage =
  | { type: "SYNC_RULES"; rules: ChaosRule[] }
  | { type: "PAGE_RPC"; call: PageRpcCall };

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

/** What the side panel remembers about a pin, so its log survives a page refresh (which empties the feed). */
export interface PinSummary {
  requestId: string;
  method: string;
  url: string;
  status: number | null;
  /** True when Tripwire made up the response, so the status is not a real failure. */
  simulated: boolean;
  pinnedAt: number;
}

/** Keys the background keeps in chrome.storage.session; the side panel reads them and listens for changes. */
export const STORAGE_KEYS = {
  rules: "rules", // ChaosRule[]
  feed: "feed", // FeedEntry[] (newest first, max 100)
  connected: "connected", // boolean: WebSocket to the MCP server is open
  pinnedIds: "pinnedIds", // string[]
  pageErrors: "pageErrors", // PageErrorEntry[] (newest first, max 30)
  aiActivity: "aiActivity", // AiActivity[] (newest first, max 100)
  bridgeStatus: "bridgeStatus", // BridgeStatus | null
  sharedNotes: "sharedNotes", // SharedNote[] (newest first, max 50)
  pins: "pins", // PinSummary[] (newest first, max 20)
} as const;

/** Keys stored in chrome.storage.local so user preferences survive browser restarts. */
export const LOCAL_STORAGE_KEYS = {
  port: "tripwirePort", // number: WebSocket port of the local MCP server
  theme: "tripwireTheme", // "system" | "dark" | "light"
  pausedAgents: "tripwirePausedAgents", // string[]: names of AIs that must not get tasks
} as const;

/** Supported color themes in the side panel UI. */
export type ThemePreference = "system" | "dark" | "light";
