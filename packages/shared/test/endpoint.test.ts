import { describe, expect, it } from "vitest";
import { endpointPath, isFailedStatus } from "../src/endpoint";

describe("endpointPath", () => {
  it("replaces ids and drops the query string", () => {
    expect(endpointPath("http://h/api/users/42?tab=1")).toBe("/api/users/:id");
    expect(endpointPath("http://h/api/users/42/orders/7")).toBe("/api/users/:id/orders/:id");
    expect(endpointPath("http://h/a/3f2504e0-4f89-41d3-9a0c-0305e82c3301")).toBe("/a/:id");
    expect(endpointPath("http://h/a/507f1f77bcf86cd799439011")).toBe("/a/:id");
    expect(endpointPath("http://h/transactions/Ec6hHyL6SC2F")).toBe("/transactions/:id");
  });
  it("keeps normal words and version numbers", () => {
    expect(endpointPath("http://h/api/v2/bank-accounts")).toBe("/api/v2/bank-accounts");
    expect(endpointPath("http://h/checkAuth/notifications")).toBe("/checkAuth/notifications");
  });
});

describe("isFailedStatus", () => {
  it("treats no response and 4xx/5xx as failed", () => {
    expect([null, 200, 304, 404, 500].map(isFailedStatus)).toEqual([true, false, false, true, true]);
  });
});
