import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CHAOS_PROFILES, MAX_PINNED_SNAPSHOTS } from "@tripwire/shared";
import type { ExtensionBridge } from "./bridge.js";
import { buildRegressionTest } from "./exportTest.js";
import type { SnapshotStore } from "./store.js";

// The six tools the AI agent can call.

interface ToolContext {
  bridge: ExtensionBridge;
  snapshots: SnapshotStore;
}

/** A normal text answer. */
function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

/** An answer that tells the agent the call failed, with the reason. */
function errorResult(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

/** Registers all six tools on the MCP server. */
export function registerTools(server: McpServer, context: ToolContext): void {
  const { bridge, snapshots } = context;

  server.registerTool(
    "get_pinned_requests",
    {
      description:
        "Returns the latest failures the developer pinned in the browser (secrets already redacted): request, response, active chaos rule and related console errors. Newest first.",
      inputSchema: { limit: z.number().int().min(1).max(MAX_PINNED_SNAPSHOTS).optional() },
    },
    async ({ limit }) => textResult(JSON.stringify(snapshots.list(limit ?? 10), null, 2))
  );

  server.registerTool(
    "inject_fault",
    {
      description:
        "Makes browser requests whose URL matches urlPattern fail with the chosen profile. Pattern: plain text means 'URL contains it'; '*' is a wildcard. Optional `times` limits the fault to the first N calls (then the real server answers), which is how to test retry logic such as refreshing an expired login.",
      inputSchema: {
        urlPattern: z.string().min(1),
        profile: z.enum(CHAOS_PROFILES),
        status: z.number().int().min(100).max(599).optional(),
        delayMs: z.number().int().min(0).max(60_000).optional(),
        body: z.string().optional(),
        times: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ urlPattern, profile, status, delayMs, body, times }) => {
      try {
        bridge.send({
          type: "SET_CHAOS_RULE",
          payload: { id: randomUUID(), urlPattern, profile, status, delayMs, body, times },
        });
        const howOften = times === undefined ? "on every call" : `on the first ${times} call(s) only`;
        return textResult(`Fault ${profile} is now active ${howOften} for URLs matching "${urlPattern}".`);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "clear_faults",
    {
      description: "Removes the fault for urlPattern, or all faults when urlPattern is omitted.",
      inputSchema: { urlPattern: z.string().optional() },
    },
    async ({ urlPattern }) => {
      try {
        bridge.send({ type: "CLEAR_CHAOS_RULES", payload: { urlPattern } });
        return textResult(urlPattern ? `Cleared the fault for "${urlPattern}".` : "Cleared all faults.");
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "replay_with_fault",
    {
      description:
        "Re-runs a pinned request in the browser under the currently active faults and returns the new status, body and any new console errors. Use it after fixing code to verify the fix.",
      inputSchema: { requestId: z.string().min(1) },
    },
    async ({ requestId }) => {
      try {
        const result = await bridge.replay(requestId);
        const text = JSON.stringify(result, null, 2);
        return result.ok ? textResult(text) : { isError: true, content: [{ type: "text" as const, text }] };
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "run_chaos_sweep",
    {
      description:
        "Tests the localhost page the developer used last. For every API that page calls while loading, it fakes each fault, reloads the page and reports what the page did: blank_page, stuck_loading, app_error, hides_failure (page changed but never says something failed), tells_user (good), no_change, not_triggered. The verdict comes from comparing visible text, so confirm it in the code before fixing. Takes up to 55 seconds and reloads the page many times, so unsaved input on it is lost. APIs that need a click are not covered. If notTested is not empty, call again with pathContains.",
      inputSchema: {
        profiles: z.array(z.enum(CHAOS_PROFILES)).min(1).optional(),
        pathContains: z.string().min(1).optional(),
      },
    },
    async ({ profiles, pathContains }) => {
      try {
        const answer = await bridge.sweep({ profiles, pathContains });
        if (!answer.report) return errorResult(answer.error ?? "The sweep failed.");
        return textResult(JSON.stringify(answer.report, null, 2));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "export_regression_test",
    {
      description: "Generates a ready-to-paste regression test (Playwright or Vitest) for a pinned request.",
      inputSchema: { requestId: z.string().min(1), framework: z.enum(["playwright", "vitest"]) },
    },
    async ({ requestId, framework }) => {
      const snapshot = snapshots.findByRequestId(requestId);
      if (!snapshot) {
        return errorResult(`No pinned request with id "${requestId}". Call get_pinned_requests to see the ids.`);
      }
      return textResult(buildRegressionTest(snapshot, framework));
    }
  );
}
