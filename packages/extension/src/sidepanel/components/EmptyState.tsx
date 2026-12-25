import { BoltIcon } from "./Icons";

interface EmptyStateProps {
  hasFilters: boolean;
  onResetFilters: () => void;
}

/** Shown when no endpoints match the current filter, or a 3-step guide when the feed is empty. */
export function EmptyState({ hasFilters, onResetFilters }: EmptyStateProps) {
  if (hasFilters) {
    return (
      <div className="px-4 py-10 text-center">
        <p className="text-xs font-medium text-slate-600 dark:text-slate-300">No endpoints match your filter.</p>
        <button
          type="button"
          onClick={onResetFilters}
          className="mt-2 cursor-pointer rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          Reset filters
        </button>
      </div>
    );
  }

  return (
    <div className="px-4 py-8">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
            <BoltIcon className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Waiting for localhost traffic</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Break an endpoint in 3 quick steps</p>
          </div>
        </div>

        <ol className="mt-3.5 space-y-2.5 text-[11px] text-slate-600 dark:text-slate-300">
          <li className="flex items-start gap-2.5">
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              1
            </span>
            <span>Use your app on <code className="font-mono">localhost</code> or <code className="font-mono">127.0.0.1</code>. Each API endpoint appears here automatically.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              2
            </span>
            <span>Pick a fault (such as <strong className="font-semibold text-slate-800 dark:text-slate-100">402</strong> or <strong className="font-semibold text-slate-800 dark:text-slate-100">500</strong>), then trigger the same action in your app again.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              3
            </span>
            <span>Click <strong className="font-semibold text-slate-800 dark:text-slate-100">Pin to AI</strong> and tell Antigravity or Claude Code to read, fix, and replay it.</span>
          </li>
        </ol>
      </div>
    </div>
  );
}
