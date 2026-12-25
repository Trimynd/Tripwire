import type { RuntimeMessage } from "../messages";

/** Sends a command to the background worker and returns its answer. */
export function sendCommand(message: RuntimeMessage): Promise<{ ok: boolean; error?: string }> {
  return chrome.runtime.sendMessage(message);
}
