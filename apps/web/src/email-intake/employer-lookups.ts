/**
 * The Employer lookup's memory and caps (ADR-0136, #1316): what Email intake remembers of each job board's link it
 * looked for at an employer, and how many lookups it may still make today. Shared, of no Candidate but for the caps.
 *
 *   const lookups = createEmployerLookups(database, { now });
 *   await lookups.recall(link);                                  // { found: { jobOfferId, foundBy, via? } } | { notFound: reason } | null
 *   await lookups.rememberNotFound(link, "several_postings");    // kept EMPLOYER_LOOKUP_MEMORY_DAYS
 *   await lookups.claim(candidateId, { perMailbox, platform });   // true: one more lookup counted today; false: a cap is reached
 *
 * The outcome of a lookup is kept by job board's link (its url_key, as Job Offers tell links apart):
 *  - found: the link is the Job board alias of the Job Offer found at the employer (`JobOffers.keepJobBoardAlias`), for
 *    as long as the Job Offer lives, with how when not on a Careers site already known (`via`, #1348);
 *  - not found, with why, for EMPLOYER_LOOKUP_MEMORY_DAYS: no company named, not a company, no careers site known, no
 *    site of the company in a web search's results (#1317), no posting matching, several matching.
 * A transient failure (`unreachable`) and the cap reached are not kept: another try, another Linked mailbox, or
 * tomorrow, may do better. So the same link received by several Candidates, or the same email tried again, is looked
 * up once.
 *
 * The caps count the lookups made (an answer from memory is none) per Paris calendar day: per Linked mailbox (its
 * Candidate's, EMAIL_INTAKE_EMPLOYER_LOOKUPS_PER_DAY) and for the platform (EMAIL_INTAKE_EMPLOYER_LOOKUPS_PLATFORM_PER_DAY).
 * Only the current day's counts are kept, and a Candidate's go with their account. No Plan Quota is involved.
 */
import type { EmployerLookupFinder, EmployerLookupVia } from "@jobhub/shared";
import type { Pool } from "pg";
import { inTransaction, type Queryable } from "../database/pool";
import { urlKey } from "../job-offers";

/** Why an Employer lookup found no posting (Activité › Emails reçus names each). */
export const EMPLOYER_LOOKUP_MISSES = ["no_company", "not_a_company", "no_careers_site", "no_site_found", "no_posting", "several_postings", "cap_reached", "unreachable"] as const;
export type EmployerLookupMiss = (typeof EMPLOYER_LOOKUP_MISSES)[number];

/** The definite answers the memory keeps: every miss but the cap reached and a transient failure. */
export const REMEMBERED_MISSES: readonly EmployerLookupMiss[] = ["no_company", "not_a_company", "no_careers_site", "no_site_found", "no_posting", "several_postings"];

/** How long a « not found » is remembered. */
export const EMPLOYER_LOOKUP_MEMORY_DAYS = 7;

export type { EmployerLookupVia };

/**
 * What an Employer lookup made of an alert's offer, as Activité › Emails reçus shows it: found, on which site (its host),
 * at whom and, when not on a Careers site already known, how (`via`); or why not; `remembered` when the memory answered,
 * nothing being looked up.
 */
export type EmployerLookupOutcome =
  | { found: { site: string; foundBy: EmployerLookupFinder; via?: EmployerLookupVia }; remembered?: true }
  | { notFound: EmployerLookupMiss; remembered?: true };

/** What the memory holds of a link: found, at whom and how (`via`, #1348: none for a Careers site already known), or not. */
export type RecalledLookup = { found: { jobOfferId: string; foundBy: EmployerLookupFinder; via?: EmployerLookupVia } } | { notFound: EmployerLookupMiss };

/** The daily caps, as Platform Settings set them (`emailIntakeLimits(...).employerLookups`). */
export interface EmployerLookupCaps {
  perMailbox: number;
  platform: number;
}

export interface EmployerLookups {
  /** What is remembered of the job board's link: found (while its Job Offer lives), not found (within its days), or null. */
  recall(link: string): Promise<RecalledLookup | null>;
  /** Remembers that the link's posting was not found, and why; a miss that is not kept (cap, unreachable) is ignored. */
  rememberNotFound(link: string, reason: EmployerLookupMiss): Promise<void>;
  /** Counts one lookup for the Candidate's Linked mailbox and for the platform today, unless either cap is reached (false). */
  claim(candidateId: string, caps: EmployerLookupCaps): Promise<boolean>;
}

const DAY_MS = 86_400_000;
const PARIS_DAY = (param: string) => `(${param}::timestamptz AT TIME ZONE 'Europe/Paris')::date`;

export function createEmployerLookups(database: Pool, options: { now?: () => Date } = {}): EmployerLookups {
  const now = options.now ?? (() => new Date());
  const keyOf = (link: string) => (URL.canParse(link) ? urlKey(link) : null);

  /** One more lookup on `at`'s day for `candidateId` (null: the platform), unless `cap` is reached: whether it was counted. */
  const count = async (client: Queryable, candidateId: string | null, cap: number, at: Date) => {
    const { rows } = await client.query(
      `INSERT INTO employer_lookup_day (day, candidate_id, lookups) VALUES (${PARIS_DAY("$1")}, $2, 1)
       ON CONFLICT (day, (coalesce(candidate_id, ''))) DO UPDATE SET lookups = employer_lookup_day.lookups + 1
         WHERE employer_lookup_day.lookups < $3
       RETURNING lookups`,
      [at, candidateId, cap],
    );
    return rows.length > 0;
  };

  return {
    async recall(link) {
      const key = keyOf(link);
      if (!key) return null;
      const found = await database.query<{ job_offer_id: string; found_by: EmployerLookupFinder; via: EmployerLookupVia | null }>(
        `SELECT job_offer_id, found_by, via FROM job_board_alias WHERE url_key = $1`,
        [key],
      );
      const alias = found.rows[0];
      if (alias) return { found: { jobOfferId: alias.job_offer_id, foundBy: alias.found_by, ...(alias.via ? { via: alias.via } : {}) } };
      const missed = await database.query<{ reason: EmployerLookupMiss }>(`SELECT reason FROM employer_lookup_miss WHERE url_key = $1 AND decided_at > $2`, [
        key,
        new Date(now().getTime() - EMPLOYER_LOOKUP_MEMORY_DAYS * DAY_MS),
      ]);
      return missed.rows[0] ? { notFound: missed.rows[0].reason } : null;
    },

    async rememberNotFound(link, reason) {
      const key = keyOf(link);
      if (!key || !REMEMBERED_MISSES.includes(reason)) return;
      const at = now();
      await database.query(`DELETE FROM employer_lookup_miss WHERE decided_at <= $1`, [new Date(at.getTime() - EMPLOYER_LOOKUP_MEMORY_DAYS * DAY_MS)]);
      await database.query(
        `INSERT INTO employer_lookup_miss (url_key, reason, decided_at) VALUES ($1, $2, $3)
         ON CONFLICT (url_key) DO UPDATE SET reason = EXCLUDED.reason, decided_at = EXCLUDED.decided_at`,
        [key, reason, at],
      );
    },

    async claim(candidateId, caps) {
      const at = now();
      await database.query(`DELETE FROM employer_lookup_day WHERE day < ${PARIS_DAY("$1")}`, [at]);
      return inTransaction(database, async (client) => {
        if ((await count(client, null, caps.platform, at)) && (await count(client, candidateId, caps.perMailbox, at))) return true;
        // A cap is reached: nothing is counted, the platform's count included.
        throw CAP_REACHED;
      }).catch((error: unknown) => {
        if (error === CAP_REACHED) return false;
        throw error;
      });
    },
  };
}

/** Thrown inside `claim`'s transaction to roll it back when a cap is reached. */
const CAP_REACHED = Symbol("cap reached");

/** Creates or upgrades the Employer lookup's tables. Run after the Job Offers' (its Job board aliases) and the Candidates'. */
export async function migrateEmployerLookups(database: Pick<Pool, "query">): Promise<void> {
  await database.query(`
    -- A job board's link whose posting an Employer lookup did not find (ADR-0136), by its url_key, and why: kept
    -- ${EMPLOYER_LOOKUP_MEMORY_DAYS} days. Of no Candidate. Found ones are the Job Offers' Job board aliases.
    CREATE TABLE IF NOT EXISTS employer_lookup_miss (
      url_key text PRIMARY KEY,
      reason text NOT NULL CHECK (reason IN (${REMEMBERED_MISSES.map((reason) => `'${reason}'`).join(", ")})),
      decided_at timestamptz NOT NULL
    );
    -- The Employer lookups made on a Paris day, per Linked mailbox (its Candidate's) and for the platform (no Candidate).
    CREATE TABLE IF NOT EXISTS employer_lookup_day (
      day date NOT NULL,
      candidate_id text REFERENCES candidate (id) ON DELETE CASCADE,
      lookups integer NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS employer_lookup_day_per_mailbox ON employer_lookup_day (day, (coalesce(candidate_id, '')));
  `);
  // A table made before a reason was added (`no_site_found`, #1317) checks the reasons anew.
  const reasons = REMEMBERED_MISSES.map((reason) => `'${reason}'`);
  const { rows } = await database.query<{ check: string }>(
    `SELECT pg_get_constraintdef(oid) AS check FROM pg_constraint WHERE conrelid = 'employer_lookup_miss'::regclass AND conname = 'employer_lookup_miss_reason_check'`,
  );
  if (rows[0] && reasons.every((reason) => rows[0]!.check.includes(reason))) return;
  await database.query(`
    ALTER TABLE employer_lookup_miss DROP CONSTRAINT IF EXISTS employer_lookup_miss_reason_check;
    ALTER TABLE employer_lookup_miss ADD CONSTRAINT employer_lookup_miss_reason_check CHECK (reason IN (${reasons.join(", ")}));
  `);
}
