import type { BridgeStatus } from "@tripwire/shared";

interface AgentsBarProps {
  connected: boolean;
  bridgeStatus: BridgeStatus | null;
  onOpenAgentsTab: () => void;
}

/** One line under the header with the newest thing an AI did. Shows nothing when there is no news. */
export function AgentsBar({ connected, bridgeStatus, onOpenAgentsTab }: AgentsBarProps) {
  const lastActivity = bridgeStatus?.lastActivity;
  if (!connected || !lastActivity) return null;

  return (
    <button
      type="button"
      onClick={onOpenAgentsTab}
      className="flex w-full cursor-pointer items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 py-2 text-left text-[11px] text-slate-600 dark:border-slate-800 dark:bg-[#0B0F19] dark:text-slate-300"
    >
      <span className="min-w-0 flex-1 truncate">
        <strong className="font-semibold text-slate-800 dark:text-slate-100">{lastActivity.agentName}</strong>{" "}
        {lastActivity.action}
      </span>
      <span className="shrink-0 font-medium text-indigo-600 hover:underline dark:text-indigo-300">View log →</span>
    </button>
  );
}
