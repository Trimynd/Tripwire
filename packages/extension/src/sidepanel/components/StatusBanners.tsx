import type { PageErrorEntry } from "../../messages";
import { AlertIcon, RefreshIcon } from "./Icons";

interface StatusBannersProps {
  connected: boolean;
  port: number;
  isActiveTabLocalhost: boolean;
  pageErrors: PageErrorEntry[];
  onReconnect: () => void;
  onOpenSettings: () => void;
}

/** Contextual alert banners: offline bridge notice with Retry, non-localhost warning, and latest app error summary. */
export function StatusBanners({
  connected,
  port,
  isActiveTabLocalhost,
  pageErrors,
  onReconnect,
  onOpenSettings,
}: StatusBannersProps) {
  const latestError = pageErrors[0];

  if (connected && isActiveTabLocalhost && !latestError) {
    return null;
  }

  return (
    <div className="space-y-1.5 border-b border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/50">
      {!connected && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] text-rose-800 dark:text-rose-200">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">MCP bridge offline (port {port})</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenSettings}
                className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium underline hover:no-underline"
              >
                Port
              </button>
              <button
                type="button"
                onClick={onReconnect}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white transition-colors hover:bg-rose-500"
              >
                <RefreshIcon className="h-3 w-3" />
                <span>Retry</span>
              </button>
            </div>
          </div>
          <p className="mt-1 text-rose-700/90 dark:text-rose-200/80">
            Start Antigravity or Claude Code in your workspace so <code className="font-mono">tripwire-mcp</code> listens on{" "}
            <code className="font-mono">127.0.0.1:{port}</code>.
          </p>
        </div>
      )}

      {!isActiveTabLocalhost && (
        <div className="flex items-start gap-2 rounded-lg border border-slate-300 bg-white p-2 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <p>
            Active tab is not <code className="font-mono">localhost</code> or <code className="font-mono">127.0.0.1</code>. Tripwire only runs on local dev pages.
          </p>
        </div>
      )}

      {latestError && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-900 dark:text-amber-200">
          <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="min-w-0 flex-1">
            <span className="font-semibold">
              {pageErrors.length} app error{pageErrors.length === 1 ? "" : "s"}
            </span>
            <span className="mx-1 opacity-60">·</span>
            <span className="break-words font-mono text-[11px]">{latestError.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
