import { findMatchingRule } from "@tripwire/shared";
import { useState } from "react";
import { filterRows, findErrorAfterCall, groupByEndpoint, sortRows, type PanelRow, type PanelView } from "../feedList";
import { EndpointCard } from "./EndpointCard";
import { SweepBox } from "./SweepBox";
import { sendCommand } from "./sendCommand";
import { useExtensionState } from "./useExtensionState";

// The side panel. A summary on top, then search and filters, then one line per API endpoint.

/** The three-step explanation. Open while the list is empty, closed once there are calls to look at. */
function HowToUse({ startOpen }: { startOpen: boolean }) {
  return (
    <details open={startOpen} className="mx-3 mb-2 rounded border border-indigo-200 bg-indigo-50 p-2 text-xs text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-100">
      <summary className="cursor-pointer font-semibold">How to use (3 steps)</summary>
      <ol className="mt-1 list-decimal space-y-1 pl-4">
        <li>Use your app. Each API it calls shows up below. Click one to open it.</li>
        <li>
          Pick a <b>fault</b> (for example <i>500_SERVER_ERROR</i>), then <b>do the same action in your app again</b>. The fault only
          affects the next calls.
        </li>
        <li>
          If the app breaks, click <b>Pin to AI</b>, then tell your AI agent: "I pinned it, read it and fix the bug."
        </li>
      </ol>
    </details>
  );
}

interface FeedToolbarProps {
  view: PanelView;
  onViewChange: (view: PanelView) => void;
  searchText: string;
  onSearchChange: (text: string) => void;
  counts: Record<PanelView, number>;
}

/** The search box and the All / Failed / Faults buttons. Each button shows how many endpoints it has. */
function FeedToolbar({ view, onViewChange, searchText, onSearchChange, counts }: FeedToolbarProps) {
  const views: { id: PanelView; label: string }[] = [
    { id: "all", label: "All" },
    { id: "failed", label: "Failed" },
    { id: "faults", label: "Faults on" },
  ];
  return (
    <div className="flex items-center gap-2 border-b border-gray-200 px-3 pb-2 dark:border-gray-700">
      <input
        type="search"
        value={searchText}
        onChange={(event) => onSearchChange(event.target.value)}
        placeholder="Search APIs"
        aria-label="Search APIs"
        className="min-w-0 flex-1 rounded border border-gray-300 bg-white px-2 py-1 text-xs dark:border-gray-600 dark:bg-gray-800"
      />
      {views.map(({ id, label }) => {
        const selected = view === id;
        const colors = selected ? "bg-indigo-600 text-white" : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200";
        return (
          <button
            key={id}
            onClick={() => onViewChange(id)}
            aria-pressed={selected}
            className={`cursor-pointer whitespace-nowrap rounded px-2 py-1 text-xs ${colors}`}
          >
            {label} {counts[id]}
          </button>
        );
      })}
    </div>
  );
}

export function App() {
  const { rules, feed, connected, pinnedIds, pageErrors, sweep } = useExtensionState();
  const [view, setView] = useState<PanelView>("all");
  const [searchText, setSearchText] = useState("");

  const rows: PanelRow[] = groupByEndpoint(feed).map((group) => ({
    group,
    rule: findMatchingRule(rules, group.latest.url, group.method),
  }));
  const [sweepTabId, setSweepTabId] = useState<number | null>(null);
  const newestTabId = feed[0]?.tabId ?? null;
  // Remember the tab: during a sweep the list is empty for a moment after every reload.
  if (newestTabId !== null && newestTabId !== sweepTabId) setSweepTabId(newestTabId);
  const visibleRows = sortRows(filterRows(rows, view, searchText));
  const counts: Record<PanelView, number> = {
    all: rows.length,
    failed: filterRows(rows, "failed", "").length,
    faults: filterRows(rows, "faults", "").length,
  };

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

      {rules.length > 0 && (
        <div className="mx-3 mt-2 flex items-center justify-between gap-2 rounded bg-purple-600 px-2 py-1.5 text-xs font-semibold text-white">
          <span>
            {rules.length} fault{rules.length === 1 ? "" : "s"} on. Your app is getting fake answers.
          </span>
          <button onClick={() => void sendCommand({ type: "PANEL_CLEAR_RULES" })} className="cursor-pointer whitespace-nowrap underline">
            Clear faults
          </button>
        </div>
      )}

      <div className="flex items-center justify-between px-3 py-2 text-xs text-gray-500 dark:text-gray-400">
        <span>
          {feed.length} call{feed.length === 1 ? "" : "s"} to {rows.length} API{rows.length === 1 ? "" : "s"}
        </span>
        {feed.length > 0 && (
          <button onClick={() => void sendCommand({ type: "PANEL_CLEAR_FEED" })} className="cursor-pointer underline">
            Clear list
          </button>
        )}
      </div>

      {pageErrors.length > 0 && (
        <p className="mx-3 mb-2 rounded bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {pageErrors.length} error{pageErrors.length === 1 ? "" : "s"} logged by your app. Latest: {pageErrors[0]?.message}
        </p>
      )}

      <HowToUse startOpen={rows.length === 0} />

      {sweepTabId !== null && <SweepBox tabId={sweepTabId} sweep={sweep} />}

      {rows.length > 0 && (
        <FeedToolbar view={view} onViewChange={setView} searchText={searchText} onSearchChange={setSearchText} counts={counts} />
      )}

      {rows.length === 0 && (
        <p className="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
          Nothing yet. Open your localhost app and use it. Its API calls appear here.
        </p>
      )}
      {rows.length > 0 && visibleRows.length === 0 && (
        <p className="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-400">No API matches this filter.</p>
      )}
      <ul>
        {visibleRows.map(({ group, rule }) => (
          <EndpointCard
            key={group.key}
            group={group}
            rule={rule}
            pinned={pinnedIds.includes((group.latestFailure ?? group.latest).id)}
            appError={findErrorAfterCall(pageErrors, group.latest)}
          />
        ))}
      </ul>
    </div>
  );
}
