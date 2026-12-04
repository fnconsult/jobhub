import type { ActionOutcome } from "../ndjson";
import type { AddTargetCompanyResult } from "./index";
import type { StartTargetCompanySearchInput, StartTargetCompanySearchResult } from "./search";

/**
 * How adding a Target Company by name ended, as its route answers:
 * 201 { company } · 400 { errors: [{ field: "name", code: "invalid" | "exists" | "not_a_company" }] }
 * (`invalid`: an empty name, or a Profile that is not the Candidate's).
 */
export function addedTargetCompanyOutcome(result: AddTargetCompanyResult): ActionOutcome {
  if (result.ok) return { status: 201, body: { company: result.company } };
  return { status: 400, body: { errors: [{ field: "name", code: result.error }] } };
}

/**
 * How starting the Candidate's search for Target Companies ended (#1214), as its route answers:
 * 202 { search } · 400 { errors } · 404 · 409 { error: "criteria_required" | "running" | "conflict" | "archived" } ·
 * 429 { error: "too_soon", retryAt } · 503 { error: "queue_unavailable" }
 */
export function startedSearchOutcome(result: StartTargetCompanySearchResult): ActionOutcome {
  if (result.ok) return { status: 202, body: { search: result.search } };
  if ("errors" in result) return { status: 400, body: { errors: result.errors } };
  if (result.error === "too_soon") return { status: 429, body: { error: result.error, retryAt: result.retryAt } };
  const status = { not_found: 404, queue_unavailable: 503, criteria_required: 409, running: 409, conflict: 409, archived: 409 }[result.error];
  return { status, body: { error: result.error } };
}

/** What the search's route reads of its body: the Sectors, Subsectors and Domains to save first (lists of codes), and the version seen. */
export function searchInputOf(body: unknown): StartTargetCompanySearchInput {
  if (typeof body !== "object" || body === null) return {};
  const { industries, basedOn } = body as Record<string, unknown>;
  const codes = (value: unknown) => (Array.isArray(value) ? value.filter((code): code is string => typeof code === "string") : []);
  const input: StartTargetCompanySearchInput = {};
  if (typeof industries === "object" && industries !== null) {
    const given = industries as Record<string, unknown>;
    input.industries = { sectors: codes(given.sectors), subsectors: codes(given.subsectors), domains: codes(given.domains) };
  }
  if (typeof basedOn === "string") input.basedOn = basedOn;
  return input;
}
