import { CHAOS_PROFILES, type ChaosProfile, type ChaosRule } from "@tripwire/shared";
import { useState } from "react";
import type { EndpointGroup } from "../feedList";
import type { PageErrorEntry } from "../messages";
import { sendCommand } from "./sendCommand";

// One card of the side panel = one API endpoint.

/** Colored badge with the HTTP status of the latest call. "ERR" means the call failed with no response. */
function StatusBadge({ status }: { status: number | null }) {
  let colors = "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200";
  let label = "ERR";
  if (status !== null) {
    label = String(status);
    if (status < 300) colors = "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200";
    else if (status < 500) colors = "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200";
    else colors = "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200";
  }
  return <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${colors}`}>{label}</span>;
}

interface EndpointCardProps {
  group: EndpointGroup;
  rule: ChaosRule | null;
  pinned: boolean;
  appError: PageErrorEntry | null;
}

/**
 * One API endpoint. Closed it is a single line, so a big app still fits on the screen.
 * Open it shows the fault picker and the Pin button. Cards with a fault open by themselves.
 */
export function EndpointCard({ group, rule, pinned, appError }: EndpointCardProps) {
  const [openedByUser, setOpenedByUser] = useState<boolean | null>(null); // null = the user did not choose yet
  const [pinning, setPinning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { latest } = group;
  const faultOn = rule !== null;
  const isOpen = openedByUser ?? (faultOn || latest.chaosProfile !== null);
  const callToPin = group.latestFailure ?? latest; // a failure is more useful to the AI than a good call

  /** Turns a fault on for this endpoint, or off when "No fault" is chosen. */
  async function chooseFault(value: string, times: number | undefined): Promise<void> {
    if (value === "") {
      if (rule) await sendCommand({ type: "PANEL_CLEAR_RULES", ruleId: rule.id });
      return;
    }
    await sendCommand({
      type: "PANEL_SET_RULE",
      rule: {
        id: crypto.randomUUID(),
        urlPattern: group.path,
        match: "endpoint",
        method: group.method,
        profile: value as ChaosProfile,
        times,
      },
    });
  }

  /** Sends the newest failed call (or the newest call when none failed) to the AI agent. */
  async function pin(): Promise<void> {
    setPinning(true);
    setError(null);
    const result = await sendCommand({ type: "PANEL_PIN_REQUEST", requestId: callToPin.id, tabId: callToPin.tabId });
    if (!result.ok) setError(result.error ?? "Could not pin.");
    setPinning(false);
  }

  const borderColor = faultOn ? "border-l-purple-500" : "border-l-transparent";
  return (
    <li className={`border-b border-l-4 border-gray-200 px-3 py-2 dark:border-gray-700 ${borderColor}`}>
      <button
        onClick={() => setOpenedByUser(!isOpen)}
        aria-expanded={isOpen}
        className="flex w-full cursor-pointer items-center gap-2 text-left"
      >
        <span className="w-3 text-xs text-gray-400">{isOpen ? "▾" : "▸"}</span>
        <span className="w-10 text-xs font-bold text-gray-500 dark:text-gray-400">{group.method}</span>
        <span className="min-w-0 flex-1 break-all font-mono text-sm" title={latest.url}>
          {group.path}
        </span>
        {group.count > 1 && <span className="text-xs text-gray-500 dark:text-gray-400">×{group.count}</span>}
        {group.failedCount > 0 && group.count > 1 && (
          <span className="whitespace-nowrap text-xs font-semibold text-red-700 dark:text-red-300">{group.failedCount} failed</span>
        )}
        {latest.chaosProfile && (
          <span className="rounded bg-purple-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">faked</span>
        )}
        <StatusBadge status={latest.status} />
      </button>

      {isOpen && (
        <>
      <div className="mt-1.5 flex items-center gap-2">
        <select
          value={rule?.profile ?? ""}
          onChange={(event) => void chooseFault(event.target.value, rule?.times)}
          className="min-w-0 flex-1 rounded border border-gray-300 bg-white px-1 py-1 text-xs dark:border-gray-600 dark:bg-gray-800"
          aria-label={`Fault for ${group.path}`}
        >
          <option value="">No fault</option>
          {CHAOS_PROFILES.map((profile) => (
            <option key={profile} value={profile}>
              {profile}
            </option>
          ))}
        </select>
        {faultOn && (
          <select
            value={rule?.times ?? ""}
            onChange={(event) => void chooseFault(rule!.profile, event.target.value === "" ? undefined : Number(event.target.value))}
            className="rounded border border-gray-300 bg-white px-1 py-1 text-xs dark:border-gray-600 dark:bg-gray-800"
            aria-label={`How often to fail ${group.path}`}
            title="How many calls should fail before the real server answers again"
          >
            <option value="">Every call</option>
            <option value="1">First call only</option>
            <option value="2">First 2 calls</option>
            <option value="3">First 3 calls</option>
          </select>
        )}
        <button
          onClick={() => void pin()}
          disabled={pinning}
          title="Sends the newest failed call (or the newest call) of this endpoint to your AI agent"
          className="rounded bg-indigo-600 px-2 py-1 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {pinned ? "Pinned ✓" : pinning ? "Pinning..." : "Pin to AI"}
        </button>
      </div>

      {callToPin !== latest && (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Pin to AI sends the last failed call ({callToPin.status ?? "no response"}), not the latest one.
        </p>
      )}
      {faultOn && !latest.chaosProfile && (
        <p className="mt-1 text-xs text-purple-700 dark:text-purple-300">
          Fault is ON. Now do this action in your app again to see it fail.
        </p>
      )}
      {latest.chaosProfile && (
        <p className="mt-1 text-xs text-purple-700 dark:text-purple-300">
          This call got a fake {latest.chaosProfile} answer, so the real server was not asked.
        </p>
      )}
      {latest.chaosProfile && appError && (
        <p className="mt-1 rounded bg-amber-100 p-1.5 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          After this fake failure your app logged an error: <b>{appError.message}</b>
        </p>
      )}
      {latest.chaosProfile && !appError && (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          No error was logged. Now look at your app: does it tell the user that something failed? A page that says "nothing here" instead
          is hiding the failure.
        </p>
      )}
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
        </>
      )}
    </li>
  );
}
