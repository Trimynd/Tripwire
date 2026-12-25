import type { SweepReport, SweepResult, SweepVerdict } from "@tripwire/shared";
import type { SweepProgress } from "../messages";
import { sendCommand } from "./sendCommand";

// The "Test this page" button and the report it produces.

const BAD = "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200";
const WARNING = "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200";
const GOOD = "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200";
const NEUTRAL = "bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200";

/** The words and color for every verdict, worst first. The report is sorted in this order. */
const VERDICTS: { id: SweepVerdict; label: string; colors: string }[] = [
  { id: "blank_page", label: "Page went blank", colors: BAD },
  { id: "stuck_loading", label: "Stuck on loading", colors: BAD },
  { id: "app_error", label: "App error", colors: BAD },
  { id: "hides_failure", label: "Hides the failure", colors: WARNING },
  { id: "no_change", label: "Nothing changed", colors: NEUTRAL },
  { id: "not_triggered", label: "Not called", colors: NEUTRAL },
  { id: "tells_user", label: "Tells the user", colors: GOOD },
];

/** One line of the report: API, fault, verdict and evidence. */
function ResultLine({ result }: { result: SweepResult }) {
  const verdict = VERDICTS.find((candidate) => candidate.id === result.verdict)!;
  return (
    <li className="border-t border-gray-200 py-1.5 dark:border-gray-700">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 break-all font-mono text-xs">
          {result.method} {result.path}
        </span>
        <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold ${verdict.colors}`}>{verdict.label}</span>
      </div>
      <p className="break-words text-xs text-gray-500 dark:text-gray-400">
        {result.profile}: {result.evidence}
      </p>
    </li>
  );
}

/** The finished report. */
function Report({ report }: { report: SweepReport }) {
  const order = VERDICTS.map((verdict) => verdict.id);
  const sorted = [...report.results].sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict));
  const badVerdicts: SweepVerdict[] = ["blank_page", "stuck_loading", "app_error", "hides_failure"];
  const problems = report.results.filter((result) => badVerdicts.includes(result.verdict)).length;
  return (
    <details open className="mt-2">
      <summary className="cursor-pointer text-xs font-semibold">
        {problems} of {report.results.length} tests need a look
      </summary>
      {!report.pageRecovered && (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">
          The page did not come back to normal after the test (maybe you were logged out). Some results may be wrong.
        </p>
      )}
      {report.results.length === 0 && <p className="mt-1 text-xs">This page calls no working API while it loads.</p>}
      <ul className="mt-1">
        {sorted.map((result) => (
          <ResultLine key={`${result.method} ${result.path} ${result.profile}`} result={result} />
        ))}
      </ul>
      {report.alreadyFailing.length > 0 && (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Already failing without a fault: {report.alreadyFailing.join(", ")}</p>
      )}
      {report.notTested.length > 0 && (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Out of time, not tested: {report.notTested.join(", ")}</p>
      )}
    </details>
  );
}

/** In: the tab to test and the state of the sweep. Shows the button, the progress, or the report. */
export function SweepBox({ tabId, sweep }: { tabId: number; sweep: SweepProgress | null }) {
  const running = sweep?.running ?? false;
  return (
    <section className="mx-3 mb-2 rounded border border-gray-200 p-2 dark:border-gray-700">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-gray-600 dark:text-gray-300">
          {running && sweep
            ? `Testing ${sweep.done + 1} of ${sweep.total || "?"}. Leave the page alone.`
            : "Breaks each API of this page, one by one. Reloads the page many times."}
        </p>
        <button
          onClick={() => void sendCommand({ type: "PANEL_RUN_SWEEP", tabId })}
          disabled={running}
          className="cursor-pointer whitespace-nowrap rounded bg-indigo-600 px-2 py-1 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {running ? "Testing..." : "Test this page"}
        </button>
      </div>
      {sweep?.error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{sweep.error}</p>}
      {!running && sweep?.report && <Report report={sweep.report} />}
    </section>
  );
}
