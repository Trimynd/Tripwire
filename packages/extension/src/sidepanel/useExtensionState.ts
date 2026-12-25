import { useEffect, useState } from "react";
import type { ChaosRule } from "@tripwire/shared";
import { STORAGE_KEYS, type FeedEntry, type PageErrorEntry, type SweepProgress } from "../messages";

// Gives the side panel live access to what the background worker keeps in chrome.storage.session.

export interface ExtensionState {
  rules: ChaosRule[];
  feed: FeedEntry[];
  connected: boolean;
  pinnedIds: string[];
  pageErrors: PageErrorEntry[];
  sweep: SweepProgress | null;
}

const EMPTY_STATE: ExtensionState = { rules: [], feed: [], connected: false, pinnedIds: [], pageErrors: [], sweep: null };

/** Turns raw storage values into an ExtensionState, using defaults for missing keys. */
function toState(values: Record<string, unknown>): ExtensionState {
  return {
    rules: (values[STORAGE_KEYS.rules] as ChaosRule[] | undefined) ?? [],
    feed: (values[STORAGE_KEYS.feed] as FeedEntry[] | undefined) ?? [],
    connected: (values[STORAGE_KEYS.connected] as boolean | undefined) ?? false,
    pinnedIds: (values[STORAGE_KEYS.pinnedIds] as string[] | undefined) ?? [],
    pageErrors: (values[STORAGE_KEYS.pageErrors] as PageErrorEntry[] | undefined) ?? [],
    sweep: (values[STORAGE_KEYS.sweep] as SweepProgress | null | undefined) ?? null,
  };
}

/** React hook: returns the current state and re-renders when storage changes. */
export function useExtensionState(): ExtensionState {
  const [state, setState] = useState<ExtensionState>(EMPTY_STATE);

  useEffect(() => {
    const refresh = (): void => {
      chrome.storage.session.get(Object.values(STORAGE_KEYS)).then((values) => setState(toState(values)));
    };
    refresh();
    const onChanged = (_changes: unknown, areaName: string): void => {
      if (areaName === "session") refresh();
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  return state;
}
