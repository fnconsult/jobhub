/**
 * Repairing a Job Offer captured with a whole page's text instead of its posting's (#1303, reported on the Beta on
 * 2026-12-07). Run per environment by `npm run db:repair-job-offer-capture` (docs/ops/job-offer-capture-repair.md):
 *  - `captureTrail(database, id)`: read-only. Which path captured it (the extension, whose Capture writes an Extension
 *    Event `capture`; or a page the server read, which its Provenance records), by whom (a Candidate, or Guests only),
 *    on what kind of page (its address's host, path and query parameter names: a posting named by the query alone is a
 *    talent space's or a job board's list), and whether its text is one posting's (`postingContentProblem`). It names no
 *    one and quotes none of its text.
 *  - `markToRecapture(database, ids, { apply })`: marks them « à recapturer » (`recapture_needed_at`), only with
 *    `apply` (the product owner's go-ahead; a dry run otherwise). The Candidate is then invited to capture it again
 *    from its site, and that Capture replaces its text and has it read again (`capture`). Its text is left as is until
 *    then; nothing is deleted.
 */
import { postingContentProblem, postingNamedByQuery, type PostingContentProblem } from "@jobhub/shared";
import type { Pool } from "pg";

export interface CaptureTrail {
  id: string;
  createdAt: Date;
  /** `extension`: an Extension Event `capture` names it; `server_read`: its Provenance records a page read; else `unknown`. */
  path: "extension" | "server_read" | "unknown";
  /** `guest_only` while only Guests captured it (it is then forgotten within 24 hours, ADR-0003). */
  capturedBy: "candidate" | "guest_only";
  /** Each Capture the extension made of it: when, its Extension Version, and whether a Candidate made it (never who). */
  extensionCaptures: { at: Date; extensionVersion: string | null; byCandidate: boolean }[];
  /** Its address, without the values of its query: the kind of page it was captured on. */
  source: { host: string | null; name: string | null; path: string | null; queryKeys: string[]; postingNamedByQuery: boolean };
  /** Its text's length, and why it is not one posting's (null when it is). */
  content: { chars: number; problem: PostingContentProblem | null };
  recaptureNeededAt: Date | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function addressOf(url: string | null): Omit<CaptureTrail["source"], "name"> {
  if (!url) return { host: null, path: null, queryKeys: [], postingNamedByQuery: false };
  try {
    const parsed = new URL(url);
    return { host: parsed.hostname, path: parsed.pathname, queryKeys: [...new Set(parsed.searchParams.keys())], postingNamedByQuery: postingNamedByQuery(url) };
  } catch {
    return { host: null, path: null, queryKeys: [], postingNamedByQuery: false };
  }
}

/** How a Job Offer was captured (see the module's comment); null when there is none with that id. */
export async function captureTrail(database: Pool, id: string): Promise<CaptureTrail | null> {
  if (!UUID.test(id)) return null;
  const { rows } = await database.query<{
    id: string;
    created_at: Date;
    source_url: string | null;
    source_name: string | null;
    content: string;
    guest_expires_at: Date | null;
    server_read: boolean;
    recapture_needed_at: Date | null;
  }>(
    `SELECT id, created_at, source_url, source_name, content, guest_expires_at, recapture_needed_at,
            COALESCE(provenance -> 'steps' @> '[{"kind": "tool", "activity": "read"}]'::jsonb, false) AS server_read
       FROM job_offer WHERE id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  const events = await database.query<{ at: Date; extension_version: string | null; by_candidate: boolean }>(
    `SELECT at, extension_version, candidate_id IS NOT NULL AS by_candidate FROM extension_event
      WHERE kind = 'capture' AND object_type = 'job_offer' AND object_id = $1 ORDER BY at`,
    [id],
  );
  const extensionCaptures = events.rows.map((event) => ({ at: event.at, extensionVersion: event.extension_version, byCandidate: event.by_candidate }));
  return {
    id: row.id,
    createdAt: row.created_at,
    path: extensionCaptures.length > 0 ? "extension" : row.server_read ? "server_read" : "unknown",
    capturedBy: row.guest_expires_at === null ? "candidate" : "guest_only",
    extensionCaptures,
    source: { ...addressOf(row.source_url), name: row.source_name },
    content: { chars: row.content.length, problem: postingContentProblem(row.content) },
    recaptureNeededAt: row.recapture_needed_at,
  };
}

export interface MarkToRecaptureReport {
  /** Marked « à recapturer » (or that would be, in a dry run). */
  toRecapture: string[];
  /** Already marked: left alone. */
  alreadyMarked: string[];
  /** No Job Offer with that id. */
  notFound: string[];
  applied: boolean;
}

/** Marks the Job Offers « à recapturer »; lists what it would do unless `apply`. Idempotent. */
export async function markToRecapture(database: Pool, ids: readonly string[], { apply }: { apply: boolean }): Promise<MarkToRecaptureReport> {
  const report: MarkToRecaptureReport = { toRecapture: [], alreadyMarked: [], notFound: [], applied: apply };
  for (const id of ids) {
    const found = UUID.test(id) ? await database.query<{ marked: boolean }>(`SELECT recapture_needed_at IS NOT NULL AS marked FROM job_offer WHERE id = $1`, [id]) : { rows: [] };
    const row = found.rows[0];
    if (!row) report.notFound.push(id);
    else if (row.marked) report.alreadyMarked.push(id);
    else {
      if (apply) await database.query(`UPDATE job_offer SET recapture_needed_at = now() WHERE id = $1 AND recapture_needed_at IS NULL`, [id]);
      report.toRecapture.push(id);
    }
  }
  return report;
}
