import { useEffect, useState } from "react";
import {
  DEFAULT_BRIDGE_PORT,
  type AiActivity,
  type BridgeStatus,
  type ChaosRule,
  type SharedNote,
} from "@tripwire/shared";
import {
  LOCAL_STORAGE_KEYS,
  STORAGE_KEYS,
  type FeedEntry,
  type PageErrorEntry,
  type PinSummary,
  type ThemePreference,
} from "../messages";
import { isLocalhostUrl } from "./filterHelpers";

// Gives the side panel live access to session state, connected agents, shared notes, preferences, and active tab.

export interface ExtensionState {
  rules: ChaosRule[];
  feed: FeedEntry[];
  connected: boolean;
  pinnedIds: string[];
  pageErrors: PageErrorEntry[];
  aiActivity: AiActivity[];
  bridgeStatus: BridgeStatus | null;
  sharedNotes: SharedNote[];
  pins: PinSummary[];
  pausedAgents: string[];
  port: number;
  theme: ThemePreference;
  activeTabId: number | null;
  isActiveTabLocalhost: boolean;
}

const EMPTY_STATE: ExtensionState = {
  rules: [],
  feed: [],
  connected: false,
  pinnedIds: [],
  pageErrors: [],
  aiActivity: [],
  bridgeStatus: null,
  sharedNotes: [],
  pins: [],
  pausedAgents: [],
  port: DEFAULT_BRIDGE_PORT,
  theme: "system",
  activeTabId: null,
  isActiveTabLocalhost: true,
};

/** Turns raw session storage values into the session subset of ExtensionState. */
function toSessionState(
  values: Record<string, unknown>
): Pick<
  ExtensionState,
  "rules" | "feed" | "connected" | "pinnedIds" | "pageErrors" | "aiActivity" | "bridgeStatus" | "sharedNotes" | "pins"
> {
  return {
    rules: (values[STORAGE_KEYS.rules] as ChaosRule[] | undefined) ?? [],
    feed: (values[STORAGE_KEYS.feed] as FeedEntry[] | undefined) ?? [],
    connected: (values[STORAGE_KEYS.connected] as boolean | undefined) ?? false,
    pinnedIds: (values[STORAGE_KEYS.pinnedIds] as string[] | undefined) ?? [],
    pageErrors: (values[STORAGE_KEYS.pageErrors] as PageErrorEntry[] | undefined) ?? [],
    aiActivity: (values[STORAGE_KEYS.aiActivity] as AiActivity[] | undefined) ?? [],
    bridgeStatus: (values[STORAGE_KEYS.bridgeStatus] as BridgeStatus | null | undefined) ?? null,
    sharedNotes: (values[STORAGE_KEYS.sharedNotes] as SharedNote[] | undefined) ?? [],
    pins: (values[STORAGE_KEYS.pins] as PinSummary[] | undefined) ?? [],
  };
}

/** Turns raw local storage values into user preferences (bridge port, color theme, and AIs switched off for tasks). */
function toLocalPrefs(values: Record<string, unknown>): Pick<ExtensionState, "port" | "theme" | "pausedAgents"> {
  const rawPort = values[LOCAL_STORAGE_KEYS.port];
  const port = typeof rawPort === "number" && Number.isInteger(rawPort) ? rawPort : DEFAULT_BRIDGE_PORT;
  const rawTheme = values[LOCAL_STORAGE_KEYS.theme];
  const theme: ThemePreference = rawTheme === "dark" || rawTheme === "light" ? rawTheme : "system";
  const pausedAgents = (values[LOCAL_STORAGE_KEYS.pausedAgents] as string[] | undefined) ?? [];
  return { port, theme, pausedAgents };
}

/** React hook: returns live extension state, connected agents, shared notes, preferences, and active tab details. */
export function useExtensionState(): ExtensionState {
  const [state, setState] = useState<ExtensionState>(EMPTY_STATE);

  useEffect(() => {
    /** Reads live session state from chrome.storage.session. */
    const refreshSession = (): void => {
      chrome.storage.session
        .get(Object.values(STORAGE_KEYS))
        .then((values) => setState((prev) => ({ ...prev, ...toSessionState(values) })));
    };

    /** Reads saved preferences (port, theme) from chrome.storage.local. */
    const refreshLocal = (): void => {
      chrome.storage.local
        .get(Object.values(LOCAL_STORAGE_KEYS))
        .then((values) => setState((prev) => ({ ...prev, ...toLocalPrefs(values) })));
    };

    /** Checks which tab is currently focused and whether it is a localhost page. */
    const refreshActiveTab = (): void => {
      chrome.tabs
        .query({ active: true, currentWindow: true })
        .then((tabs) => {
          const active = tabs[0];
          const activeTabId = active?.id ?? null;
          // Chrome only exposes tab.url when it matches our localhost host_permissions.
          const isActiveTabLocalhost = active === undefined ? true : isLocalhostUrl(active.url);
          setState((prev) => ({ ...prev, activeTabId, isActiveTabLocalhost }));
        })
        .catch(() => undefined);
    };

    refreshSession();
    refreshLocal();
    refreshActiveTab();

    const onStorageChanged = (_changes: unknown, areaName: string): void => {
      if (areaName === "session") refreshSession();
      if (areaName === "local") refreshLocal();
    };
    const onTabActivated = (): void => refreshActiveTab();
    const onTabUpdated = (_tabId: number, changeInfo: chrome.tabs.TabChangeInfo): void => {
      if (changeInfo.url !== undefined || changeInfo.status === "complete") refreshActiveTab();
    };

    chrome.storage.onChanged.addListener(onStorageChanged);
    chrome.tabs.onActivated.addListener(onTabActivated);
    chrome.tabs.onUpdated.addListener(onTabUpdated);

    return () => {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      chrome.tabs.onActivated.removeListener(onTabActivated);
      chrome.tabs.onUpdated.removeListener(onTabUpdated);
    };
  }, []);

  return state;
}
