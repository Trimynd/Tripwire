import { describe, expect, it } from "vitest";
import type { CapturedRequest } from "@chaosbridge/shared";
import { redactHeaders, redactRequest, redactText } from "../src/redactor";

const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl";

describe("redactHeaders", () => {
  it("hides secret headers regardless of letter case", () => {
    const result = redactHeaders({
      Authorization: "Bearer abc",
      cookie: "sid=1",
      "Set-Cookie": "sid=1",
      "X-API-Key": "k",
      Accept: "application/json",
    });
    expect(result).toEqual({
      Authorization: "[REDACTED]",
      cookie: "[REDACTED]",
      "Set-Cookie": "[REDACTED]",
      "X-API-Key": "[REDACTED]",
      Accept: "application/json",
    });
  });
  it("scrubs secrets hidden in other headers", () => {
    expect(redactHeaders({ "X-Debug": `token ${JWT}` })["X-Debug"]).toBe("token [REDACTED]");
  });
});

describe("redactText", () => {
  it("removes JWTs", () => {
    expect(redactText(`{"t":"${JWT}"}`)).toBe('{"t":"[REDACTED]"}');
  });
  it("keeps the word Bearer but hides the token", () => {
    expect(redactText("Authorization: Bearer abc.def-123")).toBe("Authorization: Bearer [REDACTED]");
  });
  it("removes sk_, ghp_ and AIza keys", () => {
    expect(redactText("sk_live_abcdef123456")).toBe("[REDACTED]");
    expect(redactText("key=ghp_abcdefghij1234567890")).toBe("key=[REDACTED]");
    expect(redactText("AIzaSyA1234567890abcdefghijk")).toBe("[REDACTED]");
  });
  it("leaves harmless text alone", () => {
    expect(redactText("hello skipper, task_list")).toBe("hello skipper, task_list");
  });
});

describe("redactRequest", () => {
  it("cleans every field and does not modify the original", () => {
    const original: CapturedRequest = {
      id: "1",
      pageUrl: "http://localhost:5173/",
      method: "POST",
      url: "http://localhost:5173/api?key=sk_live_abcdef123456",
      requestHeaders: { Authorization: "Bearer abc" },
      requestBody: `{"jwt":"${JWT}"}`,
      status: 402,
      responseHeaders: { "set-cookie": "a=b" },
      responseBody: "ghp_abcdefghij1234567890",
      networkError: null,
      startedAt: 0,
      durationMs: 5,
      chaosProfile: null,
      consoleErrors: [{ kind: "error", message: "bad sk_live_abcdef123456", stack: null, timestamp: 1 }],
    };
    const cleaned = redactRequest(original);
    expect(JSON.stringify(cleaned)).not.toMatch(/sk_live|eyJ|ghp_|Bearer abc/);
    expect(original.url).toContain("sk_live_abcdef123456");
  });
});
