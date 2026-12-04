import { describe, expect, it } from "vitest";
import { addedTargetCompanyOutcome, searchInputOf, startedSearchOutcome } from "./http";

describe("adding a Target Company by name, as its route answers (#409)", () => {
  it("answers the company added, else why the name is refused", () => {
    const company = { id: "t-1", name: "ACME INDUSTRIE" };
    expect(addedTargetCompanyOutcome({ ok: true, company } as never)).toEqual({ status: 201, body: { company } });
    expect(addedTargetCompanyOutcome({ ok: false, error: "exists" })).toEqual({ status: 400, body: { errors: [{ field: "name", code: "exists" }] } });
    expect(addedTargetCompanyOutcome({ ok: false, error: "not_a_company" })).toEqual({ status: 400, body: { errors: [{ field: "name", code: "not_a_company" }] } });
    expect(addedTargetCompanyOutcome({ ok: false, error: "invalid" })).toEqual({ status: 400, body: { errors: [{ field: "name", code: "invalid" }] } });
  });
});

describe("the Candidate's search for Target Companies, as its route answers (#1214)", () => {
  const search = { status: "running" as const, added: null, requestedAt: new Date("2026-12-02T09:00:00Z"), finishedAt: null };

  it("answers the search started, else why not", () => {
    expect(startedSearchOutcome({ ok: true, search })).toEqual({ status: 202, body: { search } });
    expect(startedSearchOutcome({ ok: false, error: "criteria_required" })).toEqual({ status: 409, body: { error: "criteria_required" } });
    expect(startedSearchOutcome({ ok: false, error: "running" })).toEqual({ status: 409, body: { error: "running" } });
    expect(startedSearchOutcome({ ok: false, error: "conflict" })).toEqual({ status: 409, body: { error: "conflict" } });
    expect(startedSearchOutcome({ ok: false, error: "archived" })).toEqual({ status: 409, body: { error: "archived" } });
    expect(startedSearchOutcome({ ok: false, error: "too_soon", retryAt: new Date("2026-12-02T10:00:00Z") })).toEqual({
      status: 429,
      body: { error: "too_soon", retryAt: new Date("2026-12-02T10:00:00Z") },
    });
    expect(startedSearchOutcome({ ok: false, error: "not_found" })).toEqual({ status: 404, body: { error: "not_found" } });
    expect(startedSearchOutcome({ ok: false, error: "queue_unavailable" })).toEqual({ status: 503, body: { error: "queue_unavailable" } });
    expect(startedSearchOutcome({ ok: false, errors: [{ field: "searchCriteria.sectors", code: "invalid" }] })).toEqual({
      status: 400,
      body: { errors: [{ field: "searchCriteria.sectors", code: "invalid" }] },
    });
  });

  it("reads the Sectors, Subsectors and Domains and the version seen from the body, nothing else", () => {
    expect(searchInputOf(undefined)).toEqual({});
    expect(searchInputOf({ industries: { sectors: ["C"], subsectors: ["29"], domains: ["M13"] }, basedOn: "abc", targetRole: "x" })).toEqual({
      industries: { sectors: ["C"], subsectors: ["29"], domains: ["M13"] },
      basedOn: "abc",
    });
    expect(searchInputOf({ industries: { sectors: "C" } })).toEqual({ industries: { sectors: [], subsectors: [], domains: [] } });
  });
});
