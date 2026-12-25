import { findMatchingRule } from "@tripwire/shared";
import { useEffect, useState } from "react";
import { buildEndpointTree, findErrorAfterCall, groupByEndpoint } from "../feedList";
import type { RuntimeMessage, ThemePreference } from "../messages";
import { AgentsBar } from "./components/AgentsBar";
import { AgentsTab } from "./components/AgentsTab";
import { EmptyState } from "./components/EmptyState";
import { EndpointCard } from "./components/EndpointCard";
import { EndpointResultRow } from "./components/EndpointResult";
import { EndpointTree } from "./components/EndpointTree";
import { FilterBar } from "./components/FilterBar";
import { SettingsPopover } from "./components/SettingsPopover";
import { SimulationsBar } from "./components/SimulationsBar";
import { StatusBanners } from "./components/StatusBanners";
import { TopBar } from "./components/TopBar";
import { filterEndpointGroups, type FeedFilterMode } from "./filterHelpers";
import { useExtensionState } from "./useExtensionState";

// The side panel shell: header, latest AI activity, banners, Endpoints / Agents tabs, and settings.

type ActiveTab = "endpoints" | "agents";

/** Sends a command to the background worker and returns its answer. */
function sendCommand(message: RuntimeMessage): Promise<{ ok: boolean; error?: string }> {
  return chrome.runtime.sendMessage(message);
}

/** Syncs the document root's `.dark` class with the saved theme preference ("system", "dark", or "light"). */
function useThemeClass(theme: ThemePreference): void {
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const apply = (): void => {
      const useDark = theme === "dark" || (theme === "system" && media.matches);
      root.classList.toggle("dark", useDark);
    };

    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
}

/** Collapsible 3-step quick help card toggled from the `?` button in the top bar. */
function QuickHelpPanel({ onClose }: { onClose: () => void }) {
  return (
    <section
      aria-label="How to use Tripwire"
      className="border-b border-indigo-500/25 bg-indigo-500/[0.07] px-3 py-2.5 text-[11px] text-slate-700 dark:text-slate-200"
    >
      <div className="flex items-center justify-between">
        <span className="font-semibold text-indigo-700 dark:text-indigo-300">Quick Guide (3 steps)</span>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
        >
          Close
        </button>
      </div>
      <ol className="mt-1.5 list-decimal space-y-1 pl-4">
        <li>Use your localhost app — every API endpoint appears under <strong>Endpoints</strong>.</li>
        <li>To test a bad response, click <strong>Configure</strong>, pick one, then repeat the action in your app. Every result is listed under its endpoint.</li>
        <li>Click <strong>Flag</strong> on the result that went wrong to send it to an AI, and follow the work under <strong>Agents</strong>.</li>
      </ol>
    </section>
  );
}

/** Root component of the Tripwire Chrome side panel. */
export function App() {
  const {
    rules,
    feed,
    connected,
    pinnedIds,
    pageErrors,
    aiActivity,
    bridgeStatus,
    sharedNotes,
    pins,
    pausedAgents,
    port,
    theme,
    activeTabId,
    isActiveTabLocalhost,
  } = useExtensionState();

  useThemeClass(theme);

  const [activeTab, setActiveTab] = useState<ActiveTab>("endpoints");
  const [openPinId, setOpenPinId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<FeedFilterMode>("all");
  const [onlyActiveTab, setOnlyActiveTab] = useState(true);

  const allGroups = groupByEndpoint(feed);
  const visibleGroups = filterEndpointGroups(allGroups, rules, pageErrors, {
    query,
    mode: filterMode,
    onlyActiveTab,
    activeTabId,
  });

  const connectedAgentsCount = bridgeStatus?.agents.length ?? 0;
  const hasActiveFilters = query.trim().length > 0 || filterMode !== "all" || (onlyActiveTab && allGroups.length > 0);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 dark:bg-[#0B0F19] dark:text-slate-100">
      <TopBar
        connected={connected}
        port={port}
        helpOpen={helpOpen}
        settingsOpen={settingsOpen}
        onToggleHelp={() => {
          setHelpOpen((open) => !open);
          setSettingsOpen(false);
        }}
        onToggleSettings={() => {
          setSettingsOpen((open) => !open);
          setHelpOpen(false);
        }}
      />

      {settingsOpen && (
        <SettingsPopover
          port={port}
          theme={theme}
          sendCommand={sendCommand}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {helpOpen && <QuickHelpPanel onClose={() => setHelpOpen(false)} />}

      {!settingsOpen && (
        <AgentsBar
          connected={connected}
          bridgeStatus={bridgeStatus}
          onOpenAgentsTab={() => {
            setOpenPinId(null);
            setActiveTab("agents");
          }}
        />
      )}

      <StatusBanners
        connected={connected}
        port={port}
        isActiveTabLocalhost={isActiveTabLocalhost}
        pageErrors={pageErrors}
        onReconnect={() => void sendCommand({ type: "PANEL_RECONNECT" })}
        onOpenSettings={() => {
          setSettingsOpen(true);
          setHelpOpen(false);
        }}
      />

      <nav
        aria-label="Tripwire views"
        className="grid grid-cols-2 gap-1 border-b border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-[#0B0F19]"
      >
        <button
          type="button"
          onClick={() => setActiveTab("endpoints")}
          aria-pressed={activeTab === "endpoints"}
          className={`flex cursor-pointer items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold transition-colors ${
            activeTab === "endpoints"
              ? "bg-slate-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-900"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/80"
          }`}
        >
          <span>Endpoints</span>
          <span className="tabular-nums rounded-full bg-black/10 px-1.5 text-[10px] dark:bg-white/15">
            {visibleGroups.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("agents")}
          aria-pressed={activeTab === "agents"}
          className={`flex cursor-pointer items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold transition-colors ${
            activeTab === "agents"
              ? "bg-indigo-600 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/80"
          }`}
        >
          <span>Agents</span>
          <span
            className={`tabular-nums rounded-full px-1.5 text-[10px] ${
              connectedAgentsCount > 0 && activeTab !== "agents"
                ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                : "bg-black/10 dark:bg-white/15"
            }`}
          >
            {connectedAgentsCount}
          </span>
        </button>
      </nav>

      {activeTab === "endpoints" && (
        <>
          <FilterBar
            query={query}
            mode={filterMode}
            onlyActiveTab={onlyActiveTab}
            hasFeed={feed.length > 0}
            onQueryChange={setQuery}
            onModeChange={setFilterMode}
            onToggleTabScope={() => setOnlyActiveTab((current) => !current)}
            onClearFeed={() => void sendCommand({ type: "PANEL_CLEAR_FEED" })}
          />

          <SimulationsBar rules={rules} sendCommand={sendCommand} />

          {visibleGroups.length === 0 ? (
            <EmptyState
              hasFilters={hasActiveFilters}
              onResetFilters={() => {
                setQuery("");
                setFilterMode("all");
                setOnlyActiveTab(false);
              }}
            />
          ) : (
            <div className="px-2 py-2">
              <EndpointTree
                folders={buildEndpointTree(visibleGroups)}
                renderEndpoint={(group) => (
                <EndpointCard
                  key={group.key}
                  group={group}
                  rule={findMatchingRule(rules, group.latest.url)}
                  sendCommand={sendCommand}
                >
                  {group.results.map((result) => (
                    <EndpointResultRow
                      key={result.key}
                      result={result}
                      pinnedIds={pinnedIds}
                      tasks={bridgeStatus?.tasks ?? []}
                      appError={findErrorAfterCall(pageErrors, result.latest)}
                      onOpenLog={(requestId) => {
                        setOpenPinId(requestId);
                        setActiveTab("agents");
                      }}
                      sendCommand={sendCommand}
                    />
                  ))}
                </EndpointCard>
                )}
              />
            </div>
          )}
        </>
      )}

      {activeTab === "agents" && (
        <AgentsTab
          connected={connected}
          bridgeStatus={bridgeStatus}
          sharedNotes={sharedNotes}
          aiActivity={aiActivity}
          pins={pins}
          openPinId={openPinId}
          pausedAgents={pausedAgents}
          sendCommand={sendCommand}
        />
      )}
    </div>
  );
}
