import { CHAOS_PROFILES, findMatchingRule, type ChaosProfile, type ChaosRule } from "@tripwire/shared";
import { useState } from "react";
import { findErrorAfterCall, groupByEndpoint, type EndpointGroup } from "../feedList";
import type { PageErrorEntry, RuntimeMessage } from "../messages";
import { useExtensionState } from "./useExtensionState";

// The side panel. One card per API endpoint (not one row per call), a short how-to, and clear hints.

/** Sends a command to the background worker and returns its answer. */
function sendCommand(message: RuntimeMessage): Promise<{ ok: boolean; error?: string }> {
  return chrome.runtime.sendMessage(message);
}

/** Colored badge with the HTTP status of the latest call. "ERR" means the call failed with no response. */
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

/** The three-step explanation at the top. */
function HowToUse() {
  return (
    <details open className="mx-3 mb-2 rounded border border-indigo-200 bg-indigo-50 p-2 text-xs text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-100">
      <summary className="cursor-pointer font-semibold">How to use (3 steps)</summary>
      <ol className="mt-1 list-decimal space-y-1 pl-4">
        <li>Use your app. Each API it calls shows up below as one card.</li>
        <li>
          Pick a <b>fault</b> on a card (for example <i>500_SERVER_ERROR</i>), then <b>do the same action in your app again</b>. The fault only
          affects the next calls.
        </li>
        <li>
          If the app breaks, click <b>Pin to AI</b> on that card, then tell your AI agent: "I pinned it, read it and fix the bug."
        </li>
      </ol>
    </details>
  );
}

interface EndpointCardProps {
  group: EndpointGroup;
  rule: ChaosRule | null;
  pinned: boolean;
  appError: PageErrorEntry | null;
}

/** One API endpoint: its latest status, the fault picker, and the Pin button. */
function EndpointCard({ group, rule, pinned, appError }: EndpointCardProps) {
  const [pinning, setPinning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { latest } = group;
  const faultOn = rule !== null;

  /** Turns a fault on for this endpoint, or off when "No fault" is chosen. */
  async function chooseFault(value: string, times: number | undefined): Promise<void> {
    if (value === "") {
      if (rule) await sendCommand({ type: "PANEL_CLEAR_RULES", urlPattern: rule.urlPattern });
      return;
    }
    await sendCommand({
      type: "PANEL_SET_RULE",
      rule: { id: crypto.randomUUID(), urlPattern: group.path, profile: value as ChaosProfile, times },
    });
  }

  /** Sends the latest call of this endpoint to the AI agent. */
  async function pin(): Promise<void> {
    setPinning(true);
    setError(null);
    const result = await sendCommand({ type: "PANEL_PIN_REQUEST", requestId: latest.id, tabId: latest.tabId });
    if (!result.ok) setError(result.error ?? "Could not pin.");
    setPinning(false);
  }

  const borderColor = faultOn ? "border-l-purple-500" : "border-l-transparent";
  return (
    <li className={`border-b border-l-4 border-gray-200 px-3 py-2 dark:border-gray-700 ${borderColor}`}>
      <div className="flex items-center gap-2">
        <span className="w-12 text-xs font-bold text-gray-500 dark:text-gray-400">{group.method}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-sm" title={latest.url}>
          {group.path}
        </span>
        {group.count > 1 && <span className="text-xs text-gray-500 dark:text-gray-400">×{group.count}</span>}
        {latest.chaosProfile && (
          <span className="rounded bg-purple-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">faked</span>
        )}
        <StatusBadge status={latest.status} />
      </div>

      <div className="mt-1.5 flex items-center gap-2">
        <select
          value={rule?.profile ?? ""}
          onChange={(event) => void chooseFault(event.target.value, rule?.times)}
          className="min-w-0 flex-1 rounded border border-gray-300 bg-white px-1 py-1 text-xs dark:border-gray-600 dark:bg-gray-800"
          aria-label={`Fault for ${group.path}`}
        >
          <option value="">No fault</option>
          {CHAOS_PROFILES.map((profile) => (
            <option key={profile} value={profile}>
              {profile}
            </option>
          ))}
        </select>
        {faultOn && (
          <select
            value={rule?.times ?? ""}
            onChange={(event) => void chooseFault(rule!.profile, event.target.value === "" ? undefined : Number(event.target.value))}
            className="rounded border border-gray-300 bg-white px-1 py-1 text-xs dark:border-gray-600 dark:bg-gray-800"
            aria-label={`How often to fail ${group.path}`}
            title="How many calls should fail before the real server answers again"
          >
            <option value="">Every call</option>
            <option value="1">First call only</option>
            <option value="2">First 2 calls</option>
            <option value="3">First 3 calls</option>
          </select>
        )}
        <button
          onClick={() => void pin()}
          disabled={pinning}
          title="Sends the latest call of this endpoint to your AI agent"
          className="rounded bg-indigo-600 px-2 py-1 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {pinned ? "Pinned ✓" : pinning ? "Pinning..." : "Pin to AI"}
        </button>
      </div>

      {faultOn && !latest.chaosProfile && (
        <p className="mt-1 text-xs text-purple-700 dark:text-purple-300">
          Fault is ON. Now do this action in your app again to see it fail.
        </p>
      )}
      {latest.chaosProfile && (
        <p className="mt-1 text-xs text-purple-700 dark:text-purple-300">
          This call got a fake {latest.chaosProfile} answer, so the real server was not asked.
        </p>
      )}
      {latest.chaosProfile && appError && (
        <p className="mt-1 rounded bg-amber-100 p-1.5 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          After this fake failure your app logged an error: <b>{appError.message}</b>
        </p>
      )}
      {latest.chaosProfile && !appError && (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">No app error was logged after this call.</p>
      )}
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </li>
  );
}

export function App() {
  const { rules, feed, connected, pinnedIds, pageErrors } = useExtensionState();
  const groups = groupByEndpoint(feed);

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

      {!connected && (
        <p className="mx-3 mt-2 rounded bg-red-50 p-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-200">
          The MCP server is not running, so Pin to AI will not work. Start your AI client in the project folder (it starts the server).
        </p>
      )}

      <div className="flex items-center justify-between px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
        <span>
          {rules.length} fault{rules.length === 1 ? "" : "s"} on
        </span>
        <span className="flex gap-3">
          {rules.length > 0 && (
            <button onClick={() => void sendCommand({ type: "PANEL_CLEAR_RULES" })} className="underline">
              Clear faults
            </button>
          )}
          {feed.length > 0 && (
            <button onClick={() => void sendCommand({ type: "PANEL_CLEAR_FEED" })} className="underline">
              Clear list
            </button>
          )}
        </span>
      </div>

      {pageErrors.length > 0 && (
        <p className="mx-3 mb-2 rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {pageErrors.length} error{pageErrors.length === 1 ? "" : "s"} logged by your app. Latest: {pageErrors[0]?.message}
        </p>
      )}

      <HowToUse />

      {groups.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
          Nothing yet. Open your localhost app and use it. Its API calls appear here.
        </p>
      ) : (
        <ul>
          {groups.map((group) => (
            <EndpointCard
              key={group.key}
              group={group}
              rule={findMatchingRule(rules, group.latest.url)}
              pinned={pinnedIds.includes(group.latest.id)}
              appError={findErrorAfterCall(pageErrors, group.latest)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
