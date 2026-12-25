import { describe, expect, it } from "vitest";
import {
  createCallCounter,
  decideFault,
  findMatchingRule,
  urlMatchesPattern,
  type ChaosRule,
} from "@tripwire/shared";

const rule = (overrides: Partial<ChaosRule> = {}): ChaosRule => ({
  id: "r1",
  urlPattern: "/api/checkout",
  profile: "402_PAYMENT_REQUIRED",
  ...overrides,
});

describe("urlMatchesPattern", () => {
  it("plain text matches when the URL contains it", () => {
    expect(urlMatchesPattern("http://localhost:5173/api/checkout?x=1", "/api/checkout")).toBe(true);
    expect(urlMatchesPattern("http://localhost:5173/api/profile", "/api/checkout")).toBe(false);
  });
  it("supports * wildcards on the full URL and on the path", () => {
    expect(urlMatchesPattern("http://localhost:5173/api/users/7", "/api/users/*")).toBe(true);
    expect(urlMatchesPattern("http://localhost:5173/api/users/7", "http://localhost:*/api/*")).toBe(true);
    expect(urlMatchesPattern("http://localhost:5173/other", "/api/*")).toBe(false);
  });
  it("never matches an empty pattern", () => {
    expect(urlMatchesPattern("http://localhost/anything", "")).toBe(false);
  });
  it("treats regex characters literally", () => {
    expect(urlMatchesPattern("http://x/a.b", "/a.b")).toBe(true);
    expect(urlMatchesPattern("http://x/aXb/*", "/a.b/*")).toBe(false);
  });
});

describe("findMatchingRule", () => {
  it("returns the most recently added matching rule", () => {
    const first = rule({ id: "a", urlPattern: "/api" });
    const second = rule({ id: "b", urlPattern: "/api/checkout", profile: "500_SERVER_ERROR" });
    expect(findMatchingRule([first, second], "http://h/api/checkout", "GET")?.id).toBe("b");
  });
  it("returns null when nothing matches", () => {
    expect(findMatchingRule([rule()], "http://h/api/profile", "GET")).toBeNull();
  });
});

describe("decideFault", () => {
  it("402 responds with the built-in JSON body", () => {
    const decision = decideFault(rule(), 1);
    expect(decision).toMatchObject({ action: "respond", status: 402 });
    if (decision.action === "respond") {
      expect(JSON.parse(decision.body)).toEqual({ error: "payment_required", message: "Upgrade required to continue" });
    }
  });
  it("429 includes Retry-After: 30", () => {
    const decision = decideFault(rule({ profile: "429_RATE_LIMITED" }), 1);
    expect(decision).toMatchObject({ action: "respond", status: 429 });
    if (decision.action === "respond") expect(decision.headers["Retry-After"]).toBe("30");
  });
  it("MALFORMED_JSON is HTTP 200 with a body that cannot be parsed", () => {
    const decision = decideFault(rule({ profile: "MALFORMED_JSON" }), 1);
    expect(decision).toMatchObject({ action: "respond", status: 200 });
    if (decision.action === "respond") expect(() => JSON.parse(decision.body)).toThrow();
  });
  it("SLOW_TIMEOUT aborts after 5000 ms, or after the override", () => {
    expect(decideFault(rule({ profile: "SLOW_TIMEOUT" }), 1)).toEqual({ action: "abort", delayMs: 5000 });
    expect(decideFault(rule({ profile: "SLOW_TIMEOUT", delayMs: 100 }), 1)).toEqual({ action: "abort", delayMs: 100 });
  });
  it("overrides replace the profile defaults", () => {
    const decision = decideFault(rule({ status: 418, body: "teapot", delayMs: 20 }), 1);
    expect(decision).toMatchObject({ action: "respond", status: 418, body: "teapot", delayMs: 20 });
  });
  it("FLAKY_NETWORK fails with 503 twice, then passes through", () => {
    const flaky = rule({ profile: "FLAKY_NETWORK" });
    expect(decideFault(flaky, 1)).toMatchObject({ action: "respond", status: 503 });
    expect(decideFault(flaky, 2)).toMatchObject({ action: "respond", status: 503 });
    expect(decideFault(flaky, 3)).toEqual({ action: "passthrough" });
    expect(decideFault(flaky, 4)).toEqual({ action: "passthrough" });
  });
});

describe("decideFault with times", () => {
  it("faults only the first N calls, then passes through", () => {
    const once = rule({ profile: "401_UNAUTHORIZED", times: 1 });
    expect(decideFault(once, 1)).toMatchObject({ action: "respond", status: 401 });
    expect(decideFault(once, 2)).toEqual({ action: "passthrough" });
  });
  it("faults every call when times is not set", () => {
    expect(decideFault(rule({ profile: "401_UNAUTHORIZED" }), 50)).toMatchObject({ action: "respond", status: 401 });
  });
});

describe("createCallCounter", () => {
  it("counts per rule and can be reset", () => {
    const counter = createCallCounter();
    expect(counter.next("a")).toBe(1);
    expect(counter.next("a")).toBe(2);
    expect(counter.next("b")).toBe(1);
    counter.reset();
    expect(counter.next("a")).toBe(1);
  });
});

describe("endpoint rules (made by the side panel)", () => {
  const listFault = rule({ urlPattern: "/api/users", match: "endpoint", method: "GET" });
  it("faults only its own endpoint, not longer paths or other methods", () => {
    expect(findMatchingRule([listFault], "http://h/api/users?page=2", "GET")).not.toBeNull();
    expect(findMatchingRule([listFault], "http://h/api/users/42", "GET")).toBeNull();
    expect(findMatchingRule([listFault], "http://h/api/users", "POST")).toBeNull();
  });
  it("matches every id with :id", () => {
    const detailFault = rule({ urlPattern: "/api/users/:id", match: "endpoint" });
    expect(findMatchingRule([detailFault], "http://h/api/users/42", "GET")).not.toBeNull();
    expect(findMatchingRule([detailFault], "http://h/api/users/42/orders", "GET")).toBeNull();
  });
});
