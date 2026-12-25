import { findMatchingRule } from "@tripwire/shared";
import { useEffect, useState } from "react";
import { findErrorAfterCall, groupByEndpoint } from "../feedList";
import type { RuntimeMessage, ThemePreference } from "../messages";
import { ActiveFaultsTab } from "./components/ActiveFaultsTab";
import { AgentsBar } from "./components/AgentsBar";
import { AgentsTab } from "./components/AgentsTab";
import { EmptyState } from "./components/EmptyState";
import { EndpointCard } from "./components/EndpointCard";
import { FilterBar } from "./components/FilterBar";
import { SettingsPopover } from "./components/SettingsPopover";
import { StatusBanners } from "./components/StatusBanners";
import { TopBar } from "./components/TopBar";
import { filterEndpointGroups, type FeedFilterMode } from "./filterHelpers";
import { useExtensionState } from "./useExtensionState";

// The side panel shell: header, live connected agents bar, banners, Endpoints / Faults / Agents tabs, and settings.

type ActiveTab = "endpoints" | "faults" | "agents";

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
        <li>Pick a fault (or add a wildcard rule under <strong>Faults</strong>), then repeat the action in your app.</li>
        <li>Choose <strong>All agents</strong> or a specific agent, click <strong>Pin to AI</strong>, and run <code className="font-mono">/tripwire</code> in Antigravity or Claude Code.</li>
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
    pinAcks,
    port,
    theme,
    activeTabId,
    isActiveTabLocalhost,
  } = useExtensionState();

  useThemeClass(theme);

  const [activeTab, setActiveTab] = useState<ActiveTab>("endpoints");
  const [helpOpen, setHelpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<FeedFilterMode>("all");
  const [onlyActiveTab, setOnlyActiveTab] = useState(true);
  const [targetAgent, setTargetAgent] = useState<string | null>(null);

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

      <AgentsBar
        connected={connected}
        bridgeStatus={bridgeStatus}
        targetAgent={targetAgent}
        onSelectTarget={setTargetAgent}
        onOpenAgentsTab={() => setActiveTab("agents")}
      />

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
        className="grid grid-cols-3 gap-1 border-b border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-[#0B0F19]"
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
          onClick={() => setActiveTab("faults")}
          aria-pressed={activeTab === "faults"}
          className={`flex cursor-pointer items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-semibold transition-colors ${
            activeTab === "faults"
              ? "bg-violet-600 text-white shadow-xs"
              : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/80"
          }`}
        >
          <span>Faults</span>
          <span
            className={`tabular-nums rounded-full px-1.5 text-[10px] ${
              rules.length > 0 && activeTab !== "faults"
                ? "bg-violet-500/20 text-violet-700 dark:text-violet-300"
                : "bg-black/10 dark:bg-white/15"
            }`}
          >
            {rules.length}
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
            <ul>
              {visibleGroups.map((group) => (
                <EndpointCard
                  key={group.key}
                  group={group}
                  rule={findMatchingRule(rules, group.latest.url)}
                  pinned={pinnedIds.includes(group.latest.id)}
                  pinAck={pinAcks[group.latest.id] ?? null}
                  targetAgent={targetAgent}
                  appError={findErrorAfterCall(pageErrors, group.latest)}
                  sendCommand={sendCommand}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {activeTab === "faults" && <ActiveFaultsTab rules={rules} sendCommand={sendCommand} />}

      {activeTab === "agents" && (
        <AgentsTab
          connected={connected}
          bridgeStatus={bridgeStatus}
          sharedNotes={sharedNotes}
          aiActivity={aiActivity}
          targetAgent={targetAgent}
          onSelectTarget={setTargetAgent}
          sendCommand={sendCommand}
        />
      )}
    </div>
  );
}
