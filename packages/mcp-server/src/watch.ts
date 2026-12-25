import WebSocket from "ws";
import { BRIDGE_HOST, DEFAULT_BRIDGE_PORT } from "@tripwire/shared";
import { PEER_HEADER_NAME, PEER_HEADER_VALUE, PEER_PATH } from "./peer.js";
import type { WatchAnswer } from "./tasks.js";

// Wakes an AI when the developer flags a request. The AI app starts this script as a "hook":
//   node watch.js <agent name> [--turn-ended] [--json]
// It waits without using any AI tokens. When a flag arrives it prints a message for the AI and exits.
//   Claude Code: exit code 2 plus text on stderr wakes the chat ("asyncRewake").
//   Antigravity (--json): {"decision":"continue"} on stdout makes the agent go on instead of stopping.

const RETRY_DELAY_MS = 1_000;
/** Stop when the AI is not connected for this long: its app was closed. */
const GIVE_UP_AFTER_MS = 60_000;

const WAKE_MESSAGE =
  "Tripwire: the developer flagged a request for you. " +
  "Call the tripwire tool wait_for_task with waitSeconds 10 to get it. Fix the app, check it with replay_with_fault, " +
  "and call report_progress with its requestId and status done or failed. Then end your turn. " +
  "Do not call wait_for_task again: Tripwire wakes you for the next flag. If there is no task, just end your turn.";

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks the Tripwire server to answer when there is a flag. Returns its answer, or "not-connected" when the connection fails. */
function waitForAnswer(port: number, agentName: string, turnEnded: boolean): Promise<WatchAnswer> {
  return new Promise((resolve) => {
    const socket = new WebSocket(`ws://${BRIDGE_HOST}:${port}${PEER_PATH}`, {
      headers: { [PEER_HEADER_NAME]: PEER_HEADER_VALUE },
    });
    socket.on("open", () => socket.send(JSON.stringify({ id: "watch", action: "watch", agentName, turnEnded })));
    socket.on("message", (data) => {
      const reply = JSON.parse(data.toString()) as { id?: string; result?: WatchAnswer };
      if (reply.id !== "watch") return; // the server also sends its state to everyone
      resolve(reply.result ?? "replaced"); // no result: an older server that does not know "watch"
      socket.close();
    });
    socket.on("error", () => undefined); // "close" follows
    socket.on("close", () => resolve("not-connected"));
  });
}

/** Reads the event that the AI app sends on stdin. Returns an empty object when there is none. */
async function readHookEvent(): Promise<{ terminationReason?: string }> {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  try {
    return JSON.parse(text) as { terminationReason?: string };
  } catch {
    return {};
  }
}

/** Waits for a flag, wakes the AI, and exits. */
async function main(): Promise<void> {
  const [agentName = "", ...flags] = process.argv.slice(2);
  const port = Number(process.env.TRIPWIRE_PORT ?? DEFAULT_BRIDGE_PORT);
  const useJson = flags.includes("--json");
  let turnEnded = flags.includes("--turn-ended");

  // The developer pressed Stop, so let the agent really stop.
  if (useJson && (await readHookEvent()).terminationReason === "USER_CANCELED") return;

  let lastSeenAt = Date.now();
  while (Date.now() - lastSeenAt < GIVE_UP_AFTER_MS) {
    const askedAt = Date.now();
    const answer = await waitForAnswer(port, agentName, turnEnded);
    if (answer === "replaced") return;
    if (answer === "flag") {
      if (useJson) {
        process.stdout.write(JSON.stringify({ decision: "continue", reason: WAKE_MESSAGE }));
        return;
      }
      process.stderr.write(WAKE_MESSAGE);
      process.exitCode = 2;
      return;
    }
    const wasWatching = Date.now() - askedAt > RETRY_DELAY_MS;
    if (wasWatching) {
      lastSeenAt = Date.now();
      turnEnded = false; // already told; a new turn may be running by now
    }
    await wait(RETRY_DELAY_MS);
  }
}

void main();
