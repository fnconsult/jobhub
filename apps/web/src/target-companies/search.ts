/**
 * « Rechercher des entreprises » (#1214): the Candidate's search for Target Companies by their Profile's Search Criteria,
 * run by the worker (`target-companies.search`, apps/worker/src/target-company-search). This side starts it and tells
 * where it stands:
 *
 *   const searches = createTargetCompanySearches(database, { profiles, queue });
 *   await searches.start(candidateId, profileId);                         // { ok, search } | { ok: false, error }
 *   await searches.start(candidateId, profileId, { industries, basedOn }); // the Sectors, Subsectors and Domains saved first
 *   await searches.latest(candidateId, profileId);                        // { status, added, requestedAt, finishedAt } | null
 *   await searches.finish(profileId, { added: 12 }, now);                 // the worker's word: done, or { failed }
 *
 * A Profile with no Sector, Subsector nor Domain cannot search: `criteria_required`, and the page asks for them; given
 * with `start`, they are saved into its Search Criteria from the version the Candidate saw (`basedOn`), as any change
 * of them, then the search starts. One search at a time per Profile, and one an hour (SEARCH_INTERVAL_MS), a failed one not counted: its sources
 * are free, so no Plan Quota is used, and this and the worker's 20 companies at most are the only bound. A search the
 * worker never answered within RUNNING_TIMEOUT_MS failed. Only the Profile's latest search is kept, and it goes with it.
 */
import type { IndustryChoices } from "@jobhub/shared";
import type { Pool } from "pg";
import type { Profiles } from "../profiles";
import type { FieldError } from "../validation";

/** The worker's queue. Data: { candidateId, profileId }. */
export const TARGET_COMPANY_SEARCH_QUEUE = "target-companies.search";
/** At most one search an hour per Profile. */
export const SEARCH_INTERVAL_MS = 60 * 60 * 1000;
/** A search the worker has not answered within this long failed. */
export const RUNNING_TIMEOUT_MS = 15 * 60 * 1000;
/** The most new Target Companies one search adds. */
export const MAX_FOUND_PER_SEARCH = 20;

/** Where the Profile's latest search stands: `added`, how many new Target Companies it added, once done. */
export interface TargetCompanySearch {
  status: "running" | "done" | "failed";
  added: number | null;
  requestedAt: Date;
  finishedAt: Date | null;
}

/**
 * `criteria_required`: the Profile names no Sector, Subsector nor Domain; `running`: its search is not done yet;
 * `too_soon`: it searched less than an hour ago, again from `retryAt`; `conflict`: the Search Criteria changed since the
 * version the Candidate saw; `queue_unavailable`: the worker's queue could not take it (nothing kept, try again).
 */
export type StartTargetCompanySearchResult =
  | { ok: true; search: TargetCompanySearch }
  | { ok: false; error: "not_found" | "archived" | "criteria_required" | "running" | "conflict" | "queue_unavailable" }
  | { ok: false; error: "too_soon"; retryAt: Date }
  | { ok: false; errors: FieldError[] };

export interface StartTargetCompanySearchInput {
  /** The Sectors, Subsectors and Domains to save into the Search Criteria before searching. */
  industries?: IndustryChoices;
  /** The Search Criteria's version the Candidate saw (`searchCriteriaVersion`). */
  basedOn?: string;
}

/** What the worker tells of a search it ran. */
export type TargetCompanySearchOutcome = { added: number } | { failed: string };

export interface TargetCompanySearches {
  start(candidateId: string, profileId: string, input?: StartTargetCompanySearchInput): Promise<StartTargetCompanySearchResult>;
  /** The Profile's latest search, null when it never searched or is not the Candidate's. */
  latest(candidateId: string, profileId: string): Promise<TargetCompanySearch | null>;
  /** The worker ran the Profile's search: done with how many it added, or failed. A search no longer running is left as it is. */
  finish(profileId: string, outcome: TargetCompanySearchOutcome, at: Date): Promise<void>;
}

export interface TargetCompanySearchesDeps {
  profiles: Pick<Profiles, "get" | "changeSearchCriteria">;
  queue: { send(name: string, data: object): Promise<void> };
  now?: () => Date;
}

interface Row {
  status: TargetCompanySearch["status"];
  added: number | null;
  requested_at: Date;
  finished_at: Date | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const hasIndustries = (choices: Partial<IndustryChoices>) => [choices.sectors, choices.subsectors, choices.domains].some((codes) => (codes?.length ?? 0) > 0);

export function createTargetCompanySearches(database: Pick<Pool, "query">, deps: TargetCompanySearchesDeps): TargetCompanySearches {
  const now = deps.now ?? (() => new Date());

  /** A row as the Candidate is told of it: a running one the worker never answered has failed. */
  const searchOf = (row: Row, at: Date): TargetCompanySearch => {
    const stale = row.status === "running" && at.getTime() - row.requested_at.getTime() >= RUNNING_TIMEOUT_MS;
    return { status: stale ? "failed" : row.status, added: row.added, requestedAt: row.requested_at, finishedAt: row.finished_at };
  };

  async function row(profileId: string): Promise<Row | null> {
    const { rows } = await database.query<Row>("SELECT status, added, requested_at, finished_at FROM target_company_search WHERE profile_id = $1", [profileId]);
    return rows[0] ?? null;
  }

  /** Why the Profile cannot search at `at`, its latest search being `last`; null when it can. */
  function refusal(last: Row | null, at: Date): StartTargetCompanySearchResult | null {
    if (!last || at.getTime() - last.requested_at.getTime() >= SEARCH_INTERVAL_MS) return null;
    const status = searchOf(last, at).status;
    // A search that failed (its sources unavailable, or never answered) added nothing: it may be asked again at once.
    if (status === "failed") return null;
    if (status === "running") return { ok: false, error: "running" };
    return { ok: false, error: "too_soon", retryAt: new Date(last.requested_at.getTime() + SEARCH_INTERVAL_MS) };
  }

  return {
    async start(candidateId, profileId, input = {}) {
      if (!UUID.test(profileId)) return { ok: false, error: "not_found" };
      const profile = await deps.profiles.get(candidateId, profileId);
      if (!profile) return { ok: false, error: "not_found" };
      if (profile.archived) return { ok: false, error: "archived" };
      const at = now();
      const refused = refusal(await row(profileId), at);
      if (refused) return refused;

      if (input.industries) {
        if (!hasIndustries(input.industries)) return { ok: false, error: "criteria_required" };
        const searchCriteria = { ...profile.searchCriteria, ...input.industries };
        const changed = await deps.profiles.changeSearchCriteria(candidateId, profileId, { searchCriteria }, input.basedOn === undefined ? {} : { basedOn: input.basedOn });
        if (!changed.ok) {
          if ("errors" in changed) return { ok: false, errors: changed.errors };
          return { ok: false, error: changed.error === "archived" ? "archived" : changed.error === "conflict" ? "conflict" : "not_found" };
        }
      } else if (!hasIndustries(profile.searchCriteria)) return { ok: false, error: "criteria_required" };

      // Claimed at once: a search started meanwhile, or one done within the hour, leaves nothing to claim; a failed one does.
      const before = await row(profileId);
      const { rows } = await database.query<Row>(
        `INSERT INTO target_company_search (profile_id, status, requested_at) VALUES ($1, 'running', $2)
         ON CONFLICT (profile_id) DO UPDATE SET status = 'running', added = NULL, requested_at = EXCLUDED.requested_at, finished_at = NULL
           WHERE target_company_search.requested_at <= $2::timestamptz - make_interval(secs => $3)
              OR target_company_search.status = 'failed'
              OR (target_company_search.status = 'running' AND target_company_search.requested_at <= $2::timestamptz - make_interval(secs => $4))
         RETURNING status, added, requested_at, finished_at`,
        [profileId, at, SEARCH_INTERVAL_MS / 1000, RUNNING_TIMEOUT_MS / 1000],
      );
      const claimed = rows[0];
      if (!claimed) return refusal(await row(profileId), at) ?? { ok: false, error: "running" };
      try {
        await deps.queue.send(TARGET_COMPANY_SEARCH_QUEUE, { candidateId, profileId });
      } catch (error) {
        console.warn("[target-companies] could not queue the search:", error instanceof Error ? error.message : error);
        // As it was: the Candidate may try again at once.
        if (before) {
          await database.query("UPDATE target_company_search SET status = $2, added = $3, requested_at = $4, finished_at = $5 WHERE profile_id = $1", [
            profileId,
            before.status,
            before.added,
            before.requested_at,
            before.finished_at,
          ]);
        } else await database.query("DELETE FROM target_company_search WHERE profile_id = $1", [profileId]);
        return { ok: false, error: "queue_unavailable" };
      }
      return { ok: true, search: searchOf(claimed, at) };
    },

    async latest(candidateId, profileId) {
      if (!UUID.test(profileId)) return null;
      const { rows } = await database.query<Row>(
        `SELECT s.status, s.added, s.requested_at, s.finished_at FROM target_company_search s JOIN profile p ON p.id = s.profile_id
          WHERE s.profile_id = $1 AND p.candidate_id = $2`,
        [profileId, candidateId],
      );
      return rows[0] ? searchOf(rows[0], now()) : null;
    },

    async finish(profileId, outcome, at) {
      if (!UUID.test(profileId)) return;
      const added = "added" in outcome ? outcome.added : null;
      await database.query(
        "UPDATE target_company_search SET status = $2, added = $3, finished_at = $4 WHERE profile_id = $1 AND status = 'running'",
        [profileId, added === null ? "failed" : "done", added, at],
      );
    },
  };
}

/** Creates the table of each Profile's latest search. Run after the Profile table. Safe to run repeatedly. */
export async function migrateTargetCompanySearches(database: Pick<Pool, "query">): Promise<void> {
  await database.query(`
    CREATE TABLE IF NOT EXISTS target_company_search (
      profile_id uuid PRIMARY KEY REFERENCES profile (id) ON DELETE CASCADE,
      status text NOT NULL CHECK (status IN ('running', 'done', 'failed')),
      added integer,
      requested_at timestamptz NOT NULL,
      finished_at timestamptz
    );
  `);
}
