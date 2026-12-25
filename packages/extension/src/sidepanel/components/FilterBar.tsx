import type { FeedFilterMode } from "../filterHelpers";
import { SearchIcon } from "./Icons";

interface FilterBarProps {
  query: string;
  mode: FeedFilterMode;
  onlyActiveTab: boolean;
  hasFeed: boolean;
  onQueryChange: (nextQuery: string) => void;
  onModeChange: (nextMode: FeedFilterMode) => void;
  onToggleTabScope: () => void;
  onClearFeed: () => void;
}

const FILTER_OPTIONS: { value: FeedFilterMode; label: string }[] = [
  { value: "all", label: "All" },
  { value: "faulted", label: "Simulated" },
  { value: "errors", label: "Errors" },
];

/** Search input, status filter chips (All / Simulated / Errors), and tab scope toggle for the Endpoints view. */
export function FilterBar({
  query,
  mode,
  onlyActiveTab,
  hasFeed,
  onQueryChange,
  onModeChange,
  onToggleTabScope,
  onClearFeed,
}: FilterBarProps) {
  return (
    <div className="space-y-2 border-b border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-[#0F1524]">
      <div className="relative flex items-center">
        <SearchIcon className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Filter by method or path..."
          aria-label="Filter endpoints by method or path"
          className="h-7 w-full rounded-md border border-slate-300 bg-white pr-2 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1" role="group" aria-label="Filter endpoints">
          {FILTER_OPTIONS.map((option) => {
            const active = mode === option.value;
            const classes = active
              ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
              : "bg-white text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700";
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => onModeChange(option.value)}
                aria-pressed={active}
                className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${classes}`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <button
            type="button"
            onClick={onToggleTabScope}
            aria-pressed={onlyActiveTab}
            title={onlyActiveTab ? "Showing calls from this tab only — click to show all localhost tabs" : "Showing calls from all localhost tabs"}
            className={`cursor-pointer rounded-md border px-2 py-0.5 font-medium transition-colors ${
              onlyActiveTab
                ? "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                : "border-slate-300 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {onlyActiveTab ? "This tab" : "All tabs"}
          </button>

          {hasFeed && (
            <button
              type="button"
              onClick={onClearFeed}
              className="cursor-pointer text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
