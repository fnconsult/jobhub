import type { Locale } from "@jobhub/shared/i18n";
import type { EnrichedContactsResponse } from "@jobhub/shared/reads";
import { NextResponse } from "next/server";
import { quotaExceededResponse } from "../billing/upgrade-prompt";
import { NOTE_MAX_LENGTH, type EnrichedContactsResult, type EnrichedContactsState } from "./index";

const STATUS = { not_found: 404, disabled: 409, no_dossier: 409, search_unsupported: 409, no_details: 404, unavailable: 503 } as const;

/**
 * The HTTP response for finding, revealing or showing Enriched Contacts, or saving a note, as the read the GET answers:
 * 200 EnrichedContactsResponse · 402 { error: "quota_exceeded", prompt, … } · 404 { error: "not_found" | "no_details" }
 * · 409 { error: "disabled" | "no_dossier" | "search_unsupported" } · 503 { error: "unavailable" }
 */
export function enrichedContactsResponse(result: EnrichedContactsResult, locale: Locale): Response {
  if (result.ok) return NextResponse.json<EnrichedContactsResponse>(enrichedContactsRead(result.state));
  if (result.error === "quota_exceeded") return quotaExceededResponse(result.refusal, locale);
  return NextResponse.json({ error: result.error }, { status: STATUS[result.error] });
}

/**
 * The Enriched Contacts as `GET /api/applications/:id/enriched-contacts` answers them, the Jobbbox app's read
 * (`@jobhub/shared/reads`, ADR-0076), and the web's « Contacts enrichis »: each person's name and position, an Enriched
 * Contact's details with its provider and when they were obtained, when the Candidate reached it and their own note;
 * never the provider's own id of the person.
 */
export function enrichedContactsRead(state: EnrichedContactsState): EnrichedContactsResponse {
  return {
    enabled: state.enabled,
    searchable: state.searchable,
    shared: state.shared,
    searching: state.searching,
    found: state.found.map(({ id, name, jobTitle, showable }) => ({ id, name, jobTitle: jobTitle ?? null, showable })),
    contacts: state.contacts.map(({ id, name, jobTitle, emails, phones, reachedAt, outdated, note, source }) => ({
      id,
      name,
      jobTitle: jobTitle ?? null,
      emails,
      phones,
      reachedAt: reachedAt.toISOString(),
      outdated,
      note,
      source: { provider: source.provider, retrievedAt: source.retrievedAt.toISOString() },
    })),
  };
}

/** The note a request's JSON body holds (`{ note }`, a string of NOTE_MAX_LENGTH at most), or null when it holds none. */
export async function noteOf(request: Request): Promise<string | null> {
  const body: unknown = await request.json().catch(() => null);
  const note = (body as { note?: unknown } | null)?.note;
  return typeof note === "string" && note.length <= NOTE_MAX_LENGTH ? note : null;
}
