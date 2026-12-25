import type { BridgeStatus } from "@tripwire/shared";

interface AgentsBarProps {
  connected: boolean;
  bridgeStatus: BridgeStatus | null;
  targetAgent: string | null;
  onSelectTarget: (agentName: string | null) => void;
  onOpenAgentsTab: () => void;
}

/** Returns unique agent display names in connection order for the Pin target picker. */
function uniqueAgentNames(bridgeStatus: BridgeStatus | null): string[] {
  if (!bridgeStatus) return [];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const agent of bridgeStatus.agents) {
    if (!seen.has(agent.name)) {
      seen.add(agent.name);
      names.push(agent.name);
    }
  }
  return names;
}

/** Always-visible live strip showing every connected AI client, the active Pin target, and latest agent activity. */
export function AgentsBar({
  connected,
  bridgeStatus,
  targetAgent,
  onSelectTarget,
  onOpenAgentsTab,
}: AgentsBarProps) {
  if (!connected || !bridgeStatus) {
    return null;
  }

  const agentNames = uniqueAgentNames(bridgeStatus);
  const lastActivity = bridgeStatus.lastActivity;

  return (
    <div className="space-y-1.5 border-b border-slate-200 bg-slate-50/90 px-3 py-2 dark:border-slate-800 dark:bg-[#0F1524]">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {bridgeStatus.agents.length === 0 ? (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Bridge ready (waiting for AI client)</span>
          ) : (
            bridgeStatus.agents.map((agent) => {
              const isTargeted = targetAgent === agent.name;
              const pillClasses = isTargeted
                ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300";
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => onSelectTarget(isTargeted ? null : agent.name)}
                  title={`${agent.name} (${agent.role}) — click to target pins here, click again for All`}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${pillClasses}`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <span className="max-w-[110px] truncate">{agent.name}</span>
                  {agent.role === "leader" && (
                    <span className="opacity-65">· lead</span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <label className="flex shrink-0 items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
          <span>Pin to:</span>
          <select
            value={targetAgent ?? ""}
            onChange={(event) => onSelectTarget(event.target.value === "" ? null : event.target.value)}
            aria-label="Target AI agent for pinned requests"
            className="h-6 cursor-pointer rounded border border-slate-300 bg-white px-1.5 text-[10px] font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">All agents ({agentNames.length})</option>
            {agentNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {lastActivity && (
        <button
          type="button"
          onClick={onOpenAgentsTab}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md bg-white/80 px-2 py-1 text-left text-[10px] text-slate-600 transition-colors hover:bg-white dark:bg-slate-900/70 dark:text-slate-300 dark:hover:bg-slate-900"
        >
          <span className="min-w-0 flex-1 truncate">
            <strong className="font-semibold text-indigo-600 dark:text-indigo-400">{lastActivity.agentName}</strong>{" "}
            {lastActivity.action}
          </span>
          <span className="shrink-0 text-slate-400">View log →</span>
        </button>
      )}
    </div>
  );
}
