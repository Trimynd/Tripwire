import { BoltIcon, HelpIcon, SettingsIcon, ShieldIcon } from "./Icons";

interface TopBarProps {
  connected: boolean;
  port: number;
  helpOpen: boolean;
  settingsOpen: boolean;
  onToggleHelp: () => void;
  onToggleSettings: () => void;
}

/** Sticky compact top bar: brand mark, live MCP connection pill, redaction shield, and help/settings buttons. */
export function TopBar({
  connected,
  port,
  helpOpen,
  settingsOpen,
  onToggleHelp,
  onToggleSettings,
}: TopBarProps) {
  const statusClasses = connected
    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    : "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300";

  const dotClasses = connected ? "bg-emerald-500" : "bg-rose-500";

  return (
    <header className="sticky top-0 z-20 flex h-11 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur dark:border-slate-800 dark:bg-[#0B0F19]/95">
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xs">
          <BoltIcon className="h-3.5 w-3.5" />
        </span>
        <span className="text-[13px] font-semibold tracking-tight text-slate-900 dark:text-slate-50">Tripwire</span>
        <button
          type="button"
          onClick={onToggleSettings}
          title={connected ? `Connected to MCP bridge on 127.0.0.1:${port}` : `Disconnected from 127.0.0.1:${port} — click to configure`}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${statusClasses}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${dotClasses}`} />
          <span>{connected ? "Connected" : "Offline"}</span>
        </button>
      </div>

      <div className="flex items-center gap-1">
        <span
          title="Secrets (Authorization, Cookie, API keys, JWTs) are redacted locally before anything leaves Chrome."
          className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
        >
          <ShieldIcon className="h-3 w-3" />
          <span className="hidden min-[360px]:inline">Redacted</span>
        </span>

        <button
          type="button"
          onClick={onToggleHelp}
          aria-label="Quick help guide"
          aria-expanded={helpOpen}
          title="How to use Tripwire"
          className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-md transition-colors ${
            helpOpen
              ? "bg-indigo-600 text-white"
              : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          }`}
        >
          <HelpIcon className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleSettings}
          aria-label="Bridge settings"
          aria-expanded={settingsOpen}
          title="Port & theme settings"
          className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-md transition-colors ${
            settingsOpen
              ? "bg-indigo-600 text-white"
              : "text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          }`}
        >
          <SettingsIcon className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
