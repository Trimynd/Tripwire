import { CHAOS_PROFILES, findMatchingRule, type ChaosProfile } from "@chaosbridge/shared";
import type { FeedEntry, RuntimeMessage } from "../messages";
import { useState } from "react";
import { useExtensionState } from "./useExtensionState";

// The side panel: connection status, live request feed, chaos dropdown and Pin to AI.

/** Sends a command to the background worker and returns its answer. */
function sendCommand(message: RuntimeMessage): Promise<{ ok: boolean; error?: string }> {
  return chrome.runtime.sendMessage(message);
}

/** "/api/checkout" from a full URL. Falls back to the raw text. */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/** Colored badge with the HTTP status. */
function StatusBadge({ status }: { status: number | null }) {
  let colors = "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200";
  let label = "ERR";
  if (status !== null) {
    label = String(status);
    if (status < 300) colors = "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200";
    else if (status < 500) colors = "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200";
    else colors = "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200";
  }
  return <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${colors}`}>{label}</span>;
}

interface RequestRowProps {
  entry: FeedEntry;
  activeProfile: ChaosProfile | null;
  activePattern: string | null;
  pinned: boolean;
}

/** One request in the feed with its chaos dropdown and pin button. */
function RequestRow({ entry, activeProfile, activePattern, pinned }: RequestRowProps) {
  const [pinning, setPinning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Applies the chosen profile to this endpoint, or clears the rule when "No chaos" is chosen. */
  async function chooseProfile(value: string): Promise<void> {
    if (value === "") {
      if (activePattern !== null) await sendCommand({ type: "PANEL_CLEAR_RULES", urlPattern: activePattern });
      return;
    }
    await sendCommand({
      type: "PANEL_SET_RULE",
      rule: { id: crypto.randomUUID(), urlPattern: pathOf(entry.url), profile: value as ChaosProfile },
    });
  }

  /** Sends this request to the AI agent through the MCP server. */
  async function pin(): Promise<void> {
    setPinning(true);
    setError(null);
    const result = await sendCommand({ type: "PANEL_PIN_REQUEST", requestId: entry.id, tabId: entry.tabId });
    if (!result.ok) setError(result.error ?? "Could not pin.");
    setPinning(false);
  }

  return (
    <li className="border-b border-gray-200 px-3 py-2 dark:border-gray-700">
      <div className="flex items-center gap-2">
        <span className="w-12 text-xs font-bold text-gray-500 dark:text-gray-400">{entry.method}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-sm" title={entry.url}>
          {pathOf(entry.url)}
        </span>
        <StatusBadge status={entry.status} />
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <select
          value={activeProfile ?? ""}
          onChange={(event) => void chooseProfile(event.target.value)}
          className="min-w-0 flex-1 rounded border border-gray-300 bg-white px-1 py-1 text-xs dark:border-gray-600 dark:bg-gray-800"
        >
          <option value="">No chaos</option>
          {CHAOS_PROFILES.map((profile) => (
            <option key={profile} value={profile}>
              {profile}
            </option>
          ))}
        </select>
        {entry.chaosProfile && <span className="text-xs text-purple-600 dark:text-purple-300">faulted</span>}
        <button
          onClick={() => void pin()}
          disabled={pinning}
          className="rounded bg-indigo-600 px-2 py-1 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {pinned ? "Pinned ✓" : pinning ? "Pinning..." : "Pin to AI"}
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </li>
  );
}

export function App() {
  const { rules, feed, connected, pinnedIds } = useExtensionState();

  return (
    <div className="min-h-screen bg-white text-gray-900 dark:bg-gray-900 dark:text-gray-100">
      <header className="flex items-center justify-between gap-2 border-b border-gray-200 px-3 py-2 dark:border-gray-700">
        <div className="flex items-center gap-1.5 text-sm font-medium">
          <span className={`inline-block h-2.5 w-2.5 rounded-full ${connected ? "bg-green-500" : "bg-red-500"}`} />
          {connected ? "Connected to MCP" : "Disconnected"}
        </div>
        <span className="rounded bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800 dark:bg-green-900 dark:text-green-200">
          Secrets Redacted
        </span>
      </header>

      <div className="flex items-center justify-between px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
        <span>
          {rules.length} active fault{rules.length === 1 ? "" : "s"}
        </span>
        {rules.length > 0 && (
          <button onClick={() => void sendCommand({ type: "PANEL_CLEAR_RULES" })} className="underline">
            Clear all
          </button>
        )}
      </div>

      {feed.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
          No requests yet. Open a localhost page and use it. API calls appear here.
        </p>
      ) : (
        <ul>
          {feed.map((entry) => {
            const rule = findMatchingRule(rules, entry.url);
            return (
              <RequestRow
                key={entry.id}
                entry={entry}
                activeProfile={rule?.profile ?? null}
                activePattern={rule?.urlPattern ?? null}
                pinned={pinnedIds.includes(entry.id)}
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}
