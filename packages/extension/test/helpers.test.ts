import { describe, expect, it } from "vitest";
import { MAX_BODY_CHARS, type ChaosRule, type ConsoleErrorEntry } from "@chaosbridge/shared";
import {
  TRUNCATED_MARKER,
  errorsNearRequest,
  headersToRawText,
  parseRawHeaders,
  truncateBody,
} from "../src/pageHelpers";
import { endpointPattern, removeRules, upsertRule } from "../src/rules";

const ruleA: ChaosRule = { id: "a", urlPattern: "/api/checkout", profile: "402_PAYMENT_REQUIRED" };
const ruleB: ChaosRule = { id: "b", urlPattern: "/api/profile", profile: "500_SERVER_ERROR" };

describe("truncateBody", () => {
  it("keeps short bodies and null as they are", () => {
    expect(truncateBody("hello")).toBe("hello");
    expect(truncateBody(null)).toBeNull();
  });

  it("cuts long bodies and marks the cut", () => {
    const result = truncateBody("x".repeat(MAX_BODY_CHARS + 10));
    expect(result).toBe("x".repeat(MAX_BODY_CHARS) + TRUNCATED_MARKER);
  });
});

describe("raw XHR headers", () => {
  it("parses getAllResponseHeaders text and builds it back", () => {
    const parsed = parseRawHeaders("Content-Type: application/json\r\nRetry-After: 30\r\n");
    expect(parsed).toEqual({ "content-type": "application/json", "retry-after": "30" });
    expect(parseRawHeaders(headersToRawText(parsed))).toEqual(parsed);
  });
});

describe("errorsNearRequest", () => {
  it("keeps errors during the request and shortly after, drops older and much later ones", () => {
    const makeError = (timestamp: number): ConsoleErrorEntry => ({
      kind: "error",
      message: `at ${timestamp}`,
      stack: null,
      timestamp,
    });
    const errors = [makeError(500), makeError(1100), makeError(2500), makeError(10_000)];
    const picked = errorsNearRequest(errors, 1000, 200);
    expect(picked.map((error) => error.timestamp)).toEqual([1100, 2500]);
  });
});

describe("rules", () => {
  it("replaces a rule with the same urlPattern instead of stacking", () => {
    const replacement: ChaosRule = { id: "c", urlPattern: "/api/checkout", profile: "SLOW_TIMEOUT" };
    expect(upsertRule([ruleA, ruleB], replacement)).toEqual([ruleB, replacement]);
  });

  it("removes one pattern or everything", () => {
    expect(removeRules([ruleA, ruleB], "/api/profile")).toEqual([ruleA]);
    expect(removeRules([ruleA, ruleB])).toEqual([]);
  });

  it("uses the URL path as the endpoint pattern", () => {
    expect(endpointPattern("http://localhost:5173/api/checkout?x=1")).toBe("/api/checkout");
    expect(endpointPattern("not a url")).toBe("not a url");
  });
});
