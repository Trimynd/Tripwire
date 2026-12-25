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

  return (
    <section
      aria-label="Tripwire settings"
      className="border-b border-slate-200 bg-slate-50 px-3 py-3 dark:border-slate-800 dark:bg-[#0F1524]"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Settings</h2>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
        >
          Done
        </button>
      </div>

      <form onSubmit={(event) => void handleSavePort(event)} className="mt-2.5 space-y-1.5">
        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300" htmlFor="tripwire-port-input">
          Local MCP bridge port (<code className="font-mono">TRIPWIRE_PORT</code>)
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id="tripwire-port-input"
            type="number"
            min={1}
            max={65535}
            value={portInput}
            onChange={(event) => setPortInput(event.target.value)}
            className="h-7 w-28 rounded-md border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            className="h-7 cursor-pointer rounded-md bg-indigo-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-indigo-500"
          >
            Save
          </button>
          {port !== DEFAULT_BRIDGE_PORT && (
            <button
              type="button"
              onClick={() => {
                setPortInput(String(DEFAULT_BRIDGE_PORT));
                void sendCommand({ type: "PANEL_SET_PORT", port: DEFAULT_BRIDGE_PORT });
                setStatusMessage(`Reset to default port ${DEFAULT_BRIDGE_PORT}.`);
                setError(null);
              }}
              className="h-7 cursor-pointer rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Default
            </button>
          )}
          <button
            type="button"
            onClick={() => void sendCommand({ type: "PANEL_RECONNECT" })}
            title="Reconnect now"
            className="ml-auto inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshIcon className="h-3 w-3" />
            <span>Reconnect</span>
          </button>
        </div>
        {error && <p className="text-[11px] text-rose-600 dark:text-rose-400">{error}</p>}
        {statusMessage && <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{statusMessage}</p>}
      </form>

      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">Appearance</span>
        <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
          {THEME_OPTIONS.map((option) => {
            const active = theme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => void chooseTheme(option.value)}
                aria-pressed={active}
                className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  active
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
