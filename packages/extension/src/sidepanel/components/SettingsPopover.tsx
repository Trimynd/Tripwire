import { DEFAULT_BRIDGE_PORT } from "@tripwire/shared";
import { useEffect, useState, type FormEvent } from "react";
import { LOCAL_STORAGE_KEYS, type RuntimeMessage, type ThemePreference } from "../../messages";
import { RefreshIcon } from "./Icons";

interface SettingsPopoverProps {
  port: number;
  theme: ThemePreference;
  sendCommand: (message: RuntimeMessage) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

/** Settings panel for changing the local MCP bridge port at runtime and selecting the UI theme. */
export function SettingsPopover({ port, theme, sendCommand, onClose }: SettingsPopoverProps) {
  const [portInput, setPortInput] = useState(String(port));
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPortInput(String(port));
  }, [port]);

  /** Saves the new port in the background worker and reconnects the WebSocket bridge. */
  async function handleSavePort(event: FormEvent): Promise<void> {
    event.preventDefault();
    const parsed = Number(portInput.trim());
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
      setError("Enter a port number between 1 and 65535.");
      setStatusMessage(null);
      return;
    }
    setError(null);
    const result = await sendCommand({ type: "PANEL_SET_PORT", port: parsed });
    if (!result.ok) {
      setError(result.error ?? "Could not save port.");
      return;
    }
    setStatusMessage(`Switched bridge to 127.0.0.1:${parsed}.`);
  }

  /** Saves the chosen theme preference in local storage. */
  async function chooseTheme(nextTheme: ThemePreference): Promise<void> {
    await chrome.storage.local.set({ [LOCAL_STORAGE_KEYS.theme]: nextTheme });
  }

  const portChanged = portInput.trim() !== String(port);
  const cardClasses = "rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#111827]";
  const quietButtonClasses =
    "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <section
      aria-label="Tripwire settings"
      className="space-y-2.5 border-b border-slate-200 bg-slate-100 p-3 dark:border-slate-800 dark:bg-[#0B0F19]"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Settings</h2>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-500/10 dark:text-indigo-300"
        >
          Close
        </button>
      </div>

      <div className={`${cardClasses} flex flex-wrap items-center justify-between gap-2`}>
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">Theme</span>
        <div className="inline-flex rounded-md bg-slate-100 p-0.5 dark:bg-slate-900">
          {THEME_OPTIONS.map((option) => {
            const active = theme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => void chooseTheme(option.value)}
                aria-pressed={active}
                className={`cursor-pointer rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <form onSubmit={(event) => void handleSavePort(event)} className={cardClasses}>
        <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100" htmlFor="tripwire-port-input">
          Connection port
        </label>
        <p id="tripwire-port-help" className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          Leave this at {DEFAULT_BRIDGE_PORT} unless you changed <code className="font-mono">TRIPWIRE_PORT</code>.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            id="tripwire-port-input"
            type="number"
            min={1}
            max={65535}
            value={portInput}
            aria-describedby="tripwire-port-help"
            onChange={(event) => setPortInput(event.target.value)}
            className="h-8 w-24 rounded-md border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          {portChanged && (
            <button
              type="submit"
              className="h-8 cursor-pointer rounded-md bg-indigo-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-indigo-500"
            >
              Save
            </button>
          )}
          {port !== DEFAULT_BRIDGE_PORT && (
            <button
              type="button"
              onClick={() => {
                setPortInput(String(DEFAULT_BRIDGE_PORT));
                void sendCommand({ type: "PANEL_SET_PORT", port: DEFAULT_BRIDGE_PORT });
                setStatusMessage(`Reset to default port ${DEFAULT_BRIDGE_PORT}.`);
                setError(null);
              }}
              className={quietButtonClasses}
            >
              Use default
            </button>
          )}
          <button
            type="button"
            onClick={() => void sendCommand({ type: "PANEL_RECONNECT" })}
            className={`ml-auto ${quietButtonClasses}`}
          >
            <RefreshIcon className="h-3.5 w-3.5" />
            <span>Reconnect</span>
          </button>
        </div>
        {error && <p className="mt-2 text-[11px] text-rose-600 dark:text-rose-400">{error}</p>}
        {statusMessage && <p className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-400">{statusMessage}</p>}
      </form>
    </section>
  );
}
