/**
 * The Offer box (« Boîte de réception », ADR-0090, ADR-0124): every Job Offer that reached a Candidate, and every
 * « À capturer » link of their Received offer emails, one Offer box entry each, until they decide on it.
 *
 * One deep module in front of Postgres. Callers get:
 *  - `recordArrivals(database, arrival)`: Job Offers reaching a Candidate's Offer box from one Arrival source (a Job
 *    Search's results, a Job Digest sent, a Received offer email's new offers, a Job Offer link's card). The first
 *    Arrival of a Job Offer makes its entry, with that Arrival's Profile (none: « Non classée ») and day; a later one
 *    adds its source, with its date, and moves nothing. A Job Offer private to another Candidate (ADR-0049) makes no
 *    entry. Each door calls it where it records what it brought, in the same transaction when it has one; each door's
 *    migration creates the table (`migrateOfferBox`) for that reason. A Capture (« Extension ») and a Share capture
 *    (« Partage ») arrive only once followed (#819): `applications.save` records them with the Application it creates,
 *    whose existence makes the entry « Suivie »; a Capture not followed records nothing.
 *    A Job Offer « même poste » (#1385, `sameJob`: one job published on another site) as one of the Candidate's entries
 *    makes no entry: it joins that card as a copy, its source added as for the same Job Offer. The card keeps its first
 *    copy (its title, « Lire l'offre »), shows every copy's « Voir l'offre sur … », reads the best copy's Match Score,
 *    and its decision is every copy's: « Écartée » makes each copy already seen, an Application of any copy makes it
 *    « Suivie », a copy arriving later takes its decision, and it counts once à traiter. Only among the Job Offers the
 *    Candidate sees (ADR-0049); the shared Job Offers stay apart (ADR-0013). `sameJobAsTheirs` tells Email intake.
 *  - `recordToCapture(database, arrival)`: the « À capturer » links of one Received offer email (a Forbidden site's, or a
 *    public source that could not be read: no Job Offer, ADR-0124), one entry per Candidate and link (told apart as Job
 *    Offers are, by `urlKey`; a Job Offer's Job board alias ties a link to it too, #1319), dated by when the email was read, source « Email », no Profile, with the company the email
 *    names for its offer when it names one (#1257). The same link again adds nothing; so does one the Exit Page refuses, or whose Job Offer the Candidate already has (in the box or followed).
 *    Once that link's Job Offer reaches the box or is followed (`attachToCapture`, which `recordArrivals` and
 *    `applications.save` run), the entry becomes that Job Offer's: its day and decision kept, the new source added, so a
 *    Capture or a Share capture followed makes it « Suivie » with « Extension » or « Partage ». Where that Job Offer had
 *    an entry already, the two become one, at the earliest day.
 *  - `createOfferBox(database, deps).read(candidateId)`: the Candidate's entries, the most recent first Arrival first
 *    (the Job Offers' in `entries`, the « À capturer » links' in `toCapture`),
 *    each with its Job Offer, its Match Score (rules only, scoreMatch: against its Profile's current Master CV, or for a
 *    « Non classée » one the active Profile it matches best), and where it stands. « Suivie » is read from the
 *    Application, not stored: an Application made anywhere (« Suivre », a Job Search's page, the extension, a Coach
 *    Action) makes its entry « Suivie » while it exists, and its deletion puts the entry back to à traiter. Making it
 *    replaces a dismissal (`dismissalReplacedBy`, which `applications.save` runs): the latest decision wins, so an entry
 *    écartée then suivie is à traiter, with no decision, once its Application is deleted. An entry
 *    écartée more than OFFER_BOX_DISMISSED_DAYS days ago is left out: « Écartées » shows the last 30 days'.
 *  - `.dismiss(candidateId, entryId, { reason })`: « Écarter » (#816), with a Dismissal reason or none; refused for an
 *    entry « Suivie », which is undone only by deleting its Application. Arriving again moves nothing: it stays écartée.
 *    `.reconsider(candidateId, entryId)`: « Revenir sur ce choix », the entry à traiter again, its reason forgotten.
 *    « Écarter » leaves a « Plus tard » date as it is (an écartée entry reads none and counts nowhere), so that undoing it
 *    (« Revenir sur ce choix », « Annuler », an Application made then deleted) puts the entry back exactly where it was:
 *    still « Plus tard », or back under « Aujourd'hui » on that Monday, then on its arrival day.
 *  - `.later(candidateId, entryId)`: « Plus tard » (#817), out of sight until the next Monday 00:00 Paris time
 *    (`nextMondayInParis`), when it comes back under « Aujourd'hui »; not a decision: it stays à traiter and counted.
 *    Refused for an entry « Suivie » or « Écartée ». `.cancelLater`: its « Annuler », back at once.
 *  - `.dismissAll(candidateId, entryIds)`: « Tout écarter (n) » (#817), the entries a tier of « Précédemment » shows,
 *    without a reason; those « Suivies » or already écartées are left as they are. `.reconsiderAll`: its « Annuler ».
 *  - An entry still undecided whose Posting date (its first Arrival when that is unknown, as for an « À capturer » link) passed 30 days reads
 *    « Expirée sans décision » (`isExpiredWithoutDecision`, #817): out of the count, « Écarter » still possible, never
 *    écartée for the Candidate. Read, not stored: nothing to run when the day comes.
 *  - `dismissedJobOffers(candidate)`: the SQL listing the Job Offers a Candidate écarta (and did not follow since), which the doors read so that an
 *    écartée Job Offer counts as already seen everywhere (ADR-0090): a Job Digest never sends it again, Email intake
 *    counts it « déjà vue », a Job Search's results show it « Écartée ». The shared Job Offer and other Candidates'
 *    entries are untouched.
 *  - `backfillOfferBox(database, now)`: at launch, the last 30 days' Arrivals the other tables already hold, without the
 *    Job Offers posted more than 30 days ago, and the last 30 days' « À capturer » links not followed since (#1232).
 *    Idempotent: run again, it changes nothing.
 *  - `purgeExpiredOfferBoxEntries(database, now)`: entries 12 months after their first Arrival, which the worker runs daily.
 *  - `offerBoxOf(database, candidateId)`: the Candidate's entries for their Data export.
 *  - `offersToHandle(database, candidateId, now)`, or `.toHandle(candidateId)`: « N à traiter » without reading the
 *    entries (#818), the count the Sidebar's « Recherches d'offres », the app's menu and icon badge, the Push
 *    notifications and the Job Digest's line show: neither « Suivie » nor « Écartée », « Plus tard » included, « Expirée
 *    sans décision » not.
 * An entry is the Candidate's (ADR-0010): deleted with their account, and with its Profile. Never read by the Back
 * Office nor given to the AI Coach.
 */
import { MAX_POSTING_AGE_DAYS, isExpiredWithoutDecision, compareMatchScores, nextMondayInParis, scoreMatch, type ArrivalSource, type JobOffer, type MatchScore } from "@jobhub/shared";
import { DISMISSAL_REASONS, type DismissalReason } from "@jobhub/shared/reads";
import type { Pool } from "pg";
import { utcBefore } from "../database/before";
import type { Queryable } from "../database/pool";
import { exitDestination } from "../external-links";
import { atAddress, urlKey, visibleTo, type JobOffers } from "../job-offers";
import type { Profiles } from "../profiles";
import { sameJob, type SameJobFacts } from "./same-job";

/** How long an entry is kept after its first Arrival (ADR-0090). */
export const OFFER_BOX_RETENTION_MONTHS = 12;

/** How far back the launch's backfill looks, and how old a posting it takes (ADR-0090). */
export const OFFER_BOX_BACKFILL_DAYS = 30;

/** How long « Écartées » shows an entry after it was écartée (ADR-0090). */
export const OFFER_BOX_DISMISSED_DAYS = 30;

/** Job Offers reaching a Candidate from one Arrival source, at `at`, for a Profile (null: « Non classée »). */
export interface Arrival {
  candidateId: string;
  profileId: string | null;
  source: ArrivalSource;
  at: Date;
  jobOfferIds: readonly string[];
}

/** The « À capturer » links of one Received offer email reaching its Candidate's Offer box, at `at` (when it was read). */
export interface ToCaptureArrival {
  candidateId: string;
  /** The domain of the email's sender. */
  senderDomain: string;
  at: Date;
  /** Each link, its title and the company of its offer as the email names it (its employer, else who publishes it; #1257). */
  links: readonly { title: string; link: string; employer?: string | null }[];
}

/**
 * One « À capturer » entry as the page and `/api` read it (ADR-0124): no Job Offer, no Profile (« Non classée »), no Match
 * Score (« Peu adaptées »), its source « Email »; « Ouvrir pour capturer » opens `link` through the Exit Page. Never
 * « Suivie »: once that link's Job Offer is followed, the entry is that Job Offer's (`OfferBoxEntry`).
 */
export interface ToCaptureEntry {
  id: string;
  title: string;
  link: string;
  senderDomain: string;
  /** The company of its offer as its email named it (#1257): its employer, else who publishes it; null when it named none. */
  employer: string | null;
  /** When its email was read. */
  firstArrivalAt: Date;
  arrivalDay: string;
  sources: { source: ArrivalSource; at: Date }[];
  /** « Expirée sans décision » 30 days after its email was read. */
  state: "to_handle" | "later" | "dismissed" | "expired";
  dismissalReason: DismissalReason | null;
  dismissedAt: Date | null;
  laterUntil: Date | null;
}

/** One Offer box entry as the page and `/api` read it. */
export interface OfferBoxEntry {
  id: string;
  /** The copy that arrived first (#1385): it gives the card its title and « Lire l'offre ». */
  jobOffer: JobOffer;
  /**
   * The other Job Offers « même poste » as it (#1385), published on other sites, that joined the card, the first arrived
   * first: each gives its « Voir l'offre sur … ». Its Match Score is the best copy's.
   */
  copies: JobOffer[];
  /** The entry's Profile, the first Arrival's; null: « Non classée ». */
  profile: { id: string; name: string } | null;
  /** The Profile its Match Score is against, and « Suivre » saves it with; null when the Candidate has no active Profile. */
  scoredWith: { id: string; name: string } | null;
  /** Null when there is no Profile to score it against. */
  matchScore: MatchScore | null;
  firstArrivalAt: Date;
  /** The day of its first Arrival, in French time ("2026-11-05"). */
  arrivalDay: string;
  /** Each Arrival source, with when it first brought the Job Offer, oldest first. */
  sources: { source: ArrivalSource; at: Date }[];
  /** « Plus tard » until `laterUntil`; « Expirée sans décision » once undecided past 30 days of its posting. */
  state: "to_handle" | "later" | "followed" | "dismissed" | "expired";
  applicationId: string | null;
  followedAt: Date | null;
  /** Once « Écartée »: its Dismissal reason (null: « Écarter sans motif ») and when. */
  dismissalReason: DismissalReason | null;
  dismissedAt: Date | null;
  /** The Monday 00:00 Paris time « Plus tard » put it away until: while « Plus tard », and once back à traiter; none while écartée. */
  laterUntil: Date | null;
}

export interface OfferBoxContents {
  /** Today in French time, which « Aujourd'hui » is read against. */
  today: string;
  /** The entries still à traiter, « Plus tard » included, « Expirées sans décision » not; « À capturer » ones included. */
  toHandle: number;
  /** The Job Offers' entries. */
  entries: OfferBoxEntry[];
  /** The « À capturer » links' entries (ADR-0124), the most recent first. */
  toCapture: ToCaptureEntry[];
}

/** What « Écarter » and « Revenir sur ce choix » answer. */
export type OfferBoxDecision = { ok: true } | { ok: false; error: "not_found" | "followed" | "invalid_reason" };

export interface OfferBox {
  /** The Candidate's Offer box, the most recent first Arrival first. */
  read(candidateId: string): Promise<OfferBoxContents>;
  /**
   * The Candidate's entry of one Job Offer, as `read` gives it, however long ago it was écartée (#895): what the Work
   * Pane of a Job Offer a Job Search or a Job Digest found says was decided. Null when they have none.
   */
  entryOf(candidateId: string, jobOfferId: string): Promise<OfferBoxEntry | null>;
  /** « Écarter » one of the Candidate's entries, with a Dismissal reason or none (`reason` absent or null). */
  dismiss(candidateId: string, entryId: string, input: { reason?: unknown }): Promise<OfferBoxDecision>;
  /** « Revenir sur ce choix »: one of the Candidate's entries écartée back to à traiter (one not écartée is left as it is). */
  reconsider(candidateId: string, entryId: string): Promise<{ ok: true } | { ok: false; error: "not_found" }>;
  /** How many of the Candidate's entries are à traiter now: `offersToHandle`. */
  toHandle(candidateId: string): Promise<number>;
  /** « Plus tard »: one of the Candidate's entries out of sight until the next Monday 00:00 Paris time. */
  later(candidateId: string, entryId: string): Promise<{ ok: true; laterUntil: Date } | { ok: false; error: "not_found" | "followed" | "dismissed" }>;
  /** The « Plus tard » notice's « Annuler »: the entry back at once (one not « Plus tard » is left as it is). */
  cancelLater(candidateId: string, entryId: string): Promise<{ ok: true } | { ok: false; error: "not_found" }>;
  /** « Tout écarter (n) »: the Candidate's entries named, without a reason, but those « Suivies » or already écartées. */
  dismissAll(candidateId: string, entryIds: readonly unknown[]): Promise<{ dismissed: string[] }>;
  /** « Tout écarter »'s « Annuler »: the Candidate's entries named, écartées, back to à traiter. */
  reconsiderAll(candidateId: string, entryIds: readonly unknown[]): Promise<void>;
}

/** An Offer box entry as the Candidate's Data export holds it. */
export interface ExportedOfferBoxEntry {
  /** Null for an « À capturer » link whose Job Offer was never followed nor found. */
  jobOfferId: string | null;
  /** The other Job Offers « même poste » that joined it (#1385), the first arrived first. */
  copies: string[];
  /** Null: « Non classée ». */
  profileId: string | null;
  /** The « À capturer » link it was made for (ADR-0124), kept once its Job Offer is followed; null for any other entry. */
  toCapture: { title: string; link: string; senderDomain: string; employer: string | null } | null;
  firstArrivalAt: Date;
  arrivalSources: { source: ArrivalSource; at: Date }[];
  /** « Suivie » while an Application of the Job Offer exists. */
  state: "to_handle" | "later" | "dismissed" | "followed";
  decidedAt: Date | null;
  dismissalReason: string | null;
  laterUntil: Date | null;
}

export { DISMISSAL_REASONS, type DismissalReason };

/**
 * The SQL listing the Job Offers the Candidate named by `candidate` (a parameter, "$1") écarta from their Offer box, one
 * `job_offer_id` each: what the doors leave out or mark, so that « Écartée » means already seen everywhere (ADR-0090).
 */
export function dismissedJobOffers(candidate: string): string {
  return `SELECT j.job_offer_id FROM offer_box_entry e CROSS JOIN LATERAL ${jobOffersOf("e")} j (job_offer_id)
           WHERE e.candidate_id = ${candidate} AND e.state = 'dismissed' AND j.job_offer_id IS NOT NULL AND NOT ${followed("e")}`;
}

/**
 * Where an entry stands once its « Écartée » is undone: « Plus tard » again when it had been put away (its date kept),
 * which the read shows as such until that Monday and under « Aujourd'hui » on it; else à traiter.
 */
const UNDECIDED = `CASE WHEN later_until IS NULL THEN 'to_handle' ELSE 'later' END`;

/**
 * The statement that makes an Application's creation replace a dismissal (ADR-0090): an entry has one decision at a time,
 * the latest, so the Candidate's entries écartées for the Job Offers `jobOffers` (SQL giving `job_offer_id`s) lose their
 * « Écartée », its Dismissal reason and its date. Once that Application is deleted, the entry has no decision: à traiter
 * (« Plus tard » until its date, if it had one).
 * Run by `applications.save` in the statement that creates the Application.
 */
export function dismissalReplacedBy(candidate: string, jobOffers: string): string {
  return `UPDATE offer_box_entry SET state = ${UNDECIDED}, decided_at = NULL, dismissal_reason = NULL
           WHERE candidate_id = ${candidate} AND state = 'dismissed'
             AND (job_offer_id IN (${jobOffers}) OR id IN (SELECT entry_id FROM offer_box_copy WHERE job_offer_id IN (${jobOffers})))`;
}

/** Creates or upgrades the Offer box table. Run after the Candidate, Profile and Job Offer tables. Safe to run repeatedly. */
export async function migrateOfferBox(database: Queryable): Promise<void> {
  await database.query(`
    -- One row per Candidate and Job Offer (ADR-0090): its Profile (null: « Non classée »), its first Arrival and each
    -- Arrival source with the date it first brought it ({ "job_search": "2026-11-05T08:00:00.000Z", … }), and the
    -- Candidate's decision: « Plus tard » until later_until, or « Écartée » with its Dismissal reason, decided_at. « Suivie »
    -- is not stored: it is the Application's existence.
    CREATE TABLE IF NOT EXISTS offer_box_entry (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      candidate_id text NOT NULL REFERENCES candidate (id) ON DELETE CASCADE,
      job_offer_id uuid NOT NULL REFERENCES job_offer (id) ON DELETE CASCADE,
      profile_id uuid REFERENCES profile (id) ON DELETE CASCADE,
      first_arrival_at timestamptz NOT NULL,
      arrival_sources jsonb NOT NULL,
      state text NOT NULL DEFAULT 'to_handle' CHECK (state IN ('to_handle', 'later', 'dismissed')),
      decided_at timestamptz,
      dismissal_reason text CHECK (dismissal_reason IN (${DISMISSAL_REASONS.map((reason) => `'${reason}'`).join(", ")})),
      later_until timestamptz,
      UNIQUE (candidate_id, job_offer_id)
    );
    CREATE INDEX IF NOT EXISTS offer_box_entry_first_arrival_idx ON offer_box_entry (first_arrival_at);

    -- An « À capturer » link's entry (ADR-0124, #1232): no Job Offer until that link's is followed or found, its link,
    -- title and sender's domain as its Received offer email gave them, and the key it is told apart by (the link's
    -- urlKey, as job_offer.url_key): one per Candidate and link, kept once the entry becomes its Job Offer's.
    ALTER TABLE offer_box_entry ALTER COLUMN job_offer_id DROP NOT NULL;
    ALTER TABLE offer_box_entry
      ADD COLUMN IF NOT EXISTS capture_key text,
      ADD COLUMN IF NOT EXISTS capture_link text,
      ADD COLUMN IF NOT EXISTS capture_title text,
      ADD COLUMN IF NOT EXISTS capture_sender_domain text,
      -- The company of the link's offer as its email named it (#1257): null when it named none, as for links read before.
      ADD COLUMN IF NOT EXISTS capture_employer text;
    CREATE UNIQUE INDEX IF NOT EXISTS offer_box_entry_capture_key ON offer_box_entry (candidate_id, capture_key);
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'offer_box_entry_job_offer_or_link') THEN
        ALTER TABLE offer_box_entry ADD CONSTRAINT offer_box_entry_job_offer_or_link CHECK (job_offer_id IS NOT NULL OR capture_key IS NOT NULL);
      END IF;
    END $$;

    -- The other copies of an entry's Job Offer (#1385): Job Offers « même poste » as it, published on other sites, which
    -- joined its card rather than making one each. One row per Candidate and Job Offer, with when it first came by; the
    -- entry keeps the sources and the decision, which are the card's.
    CREATE TABLE IF NOT EXISTS offer_box_copy (
      entry_id uuid NOT NULL REFERENCES offer_box_entry (id) ON DELETE CASCADE,
      candidate_id text NOT NULL REFERENCES candidate (id) ON DELETE CASCADE,
      job_offer_id uuid NOT NULL REFERENCES job_offer (id) ON DELETE CASCADE,
      first_arrival_at timestamptz NOT NULL,
      PRIMARY KEY (candidate_id, job_offer_id)
    );
    CREATE INDEX IF NOT EXISTS offer_box_copy_entry_idx ON offer_box_copy (entry_id);
  `);
}

/** SQL: the Job Offers of the entry `entry` (the offer_box_entry table's alias): its own, then its copies' (#1385). */
const jobOffersOf = (entry: string) => `(SELECT ${entry}.job_offer_id UNION ALL SELECT c.job_offer_id FROM offer_box_copy c WHERE c.entry_id = ${entry}.id)`;

/** SQL: whether the entry `entry` holds the Job Offer `jobOffer` (an SQL expression), as its own or as a copy. */
const holds = (entry: string, jobOffer: string) =>
  `(${entry}.job_offer_id = ${jobOffer} OR EXISTS (SELECT 1 FROM offer_box_copy c WHERE c.entry_id = ${entry}.id AND c.job_offer_id = ${jobOffer}))`;

/** SQL: whether the entry `entry` is « Suivie »: an Application of any of its Job Offers exists. */
const followed = (entry: string) =>
  `EXISTS (SELECT 1 FROM application a WHERE a.candidate_id = ${entry}.candidate_id AND a.job_offer_id IN ${jobOffersOf(entry)})`;

/** An instant as Arrival sources keep it: ISO 8601 in UTC, so the earliest is the smallest text. */
const ISO = (at: string) => `to_char(${at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/**
 * Where a row for a Job Offer already there joins it: the earliest first Arrival and its Profile stay, each source keeps
 * the date it first came by.
 */
const MERGE = `
  ON CONFLICT (candidate_id, job_offer_id) DO UPDATE SET
    first_arrival_at = LEAST(offer_box_entry.first_arrival_at, EXCLUDED.first_arrival_at),
    profile_id = CASE WHEN EXCLUDED.first_arrival_at < offer_box_entry.first_arrival_at THEN EXCLUDED.profile_id
                      -- An « À capturer » link's entry had no Profile to give: its Job Offer's first Arrival with one gives it.
                      WHEN offer_box_entry.profile_id IS NULL AND offer_box_entry.capture_key IS NOT NULL THEN EXCLUDED.profile_id
                      ELSE offer_box_entry.profile_id END,
    arrival_sources = (
      SELECT jsonb_object_agg(key, value) FROM (
        SELECT key, min(value) AS value
          FROM (SELECT * FROM jsonb_each_text(offer_box_entry.arrival_sources) UNION ALL SELECT * FROM jsonb_each_text(EXCLUDED.arrival_sources)) sources
         GROUP BY key
      ) earliest
    )`;

/**
 * Records an Arrival: an entry for each Job Offer the Candidate can see, or its source added to the one there (an
 * « À capturer » link's entry made that Job Offer's first, `attachToCapture`).
 */
export async function recordArrivals(database: Queryable, { candidateId, profileId, source, at, jobOfferIds }: Arrival): Promise<void> {
  if (jobOfferIds.length === 0) return;
  await attachToCapture(database, candidateId, jobOfferIds);
  const { entries, copies } = await sameJobCards(database, candidateId, [...new Set(jobOfferIds)]);
  const { rows: made } = await database.query<{ id: string; job_offer_id: string }>(
    `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
     SELECT $1, o.id, $3::uuid, $4::timestamptz, jsonb_build_object($5::text, ${ISO("$4::timestamptz")})
       FROM job_offer o WHERE o.id = ANY ($2::uuid[]) AND ${visibleTo("$1", "o")}
     ${MERGE}
     RETURNING id, job_offer_id`,
    [candidateId, entries, profileId, at, source],
  );
  const entryOf = new Map(made.map((row) => [row.job_offer_id, row.id]));
  for (const { jobOfferId, entryId, sameAs } of copies) {
    const into = entryId ?? entryOf.get(sameAs!);
    if (into) await joinCard(database, { candidateId, entryId: into, jobOfferId, source, at });
  }
}

/** A Job Offer arriving as a copy of a card (#1385): of the entry `entryId` already there, or of the Job Offer `sameAs` arriving with it. */
interface Copy {
  jobOfferId: string;
  entryId: string | null;
  sameAs: string | null;
}

/**
 * Sorts the Job Offers arriving for a Candidate (those they can see) into those that make or join an entry of their own
 * (`entries`: none yet, or theirs already) and those that join a card (`copies`): already a copy of one, « même poste »
 * as a Job Offer of the Candidate's Offer box (the earliest card's), or as one arriving before it.
 */
async function sameJobCards(database: Queryable, candidateId: string, jobOfferIds: readonly string[]): Promise<{ entries: string[]; copies: Copy[] }> {
  const { rows: arriving } = await database.query<SameJobRow & { entry_id: string | null; own: boolean }>(
    `SELECT o.id, o.title, o.employer, o.employer_domain, o.location, o.contract_type,
            coalesce(e.id, c.entry_id) AS entry_id, e.id IS NOT NULL AS own
       FROM job_offer o
       LEFT JOIN offer_box_entry e ON e.candidate_id = $1 AND e.job_offer_id = o.id
       LEFT JOIN offer_box_copy c ON c.candidate_id = $1 AND c.job_offer_id = o.id
      WHERE o.id = ANY ($2::uuid[]) AND ${visibleTo("$1", "o")}`,
    [candidateId, jobOfferIds],
  );
  const byId = new Map(arriving.map((row) => [row.id, row]));
  const newcomers = jobOfferIds.map((id) => byId.get(id)).filter((row) => row !== undefined && row.entry_id === null) as SameJobRow[];
  const inTheBox = newcomers.length > 0 ? await jobOffersInTheBox(database, candidateId) : [];
  const entries: string[] = [];
  const copies: Copy[] = [];
  const leaders: SameJobRow[] = [];
  for (const id of jobOfferIds) {
    const row = byId.get(id);
    if (!row) continue;
    if (row.own) entries.push(id);
    else if (row.entry_id) copies.push({ jobOfferId: id, entryId: row.entry_id, sameAs: null });
    else {
      const card = inTheBox.find((held) => sameJob(factsOf(held), factsOf(row)));
      const leader = card ? undefined : leaders.find((first) => sameJob(factsOf(first), factsOf(row)));
      if (card) copies.push({ jobOfferId: id, entryId: card.entry_id, sameAs: null });
      else if (leader) copies.push({ jobOfferId: id, entryId: null, sameAs: leader.id });
      else {
        leaders.push(row);
        entries.push(id);
      }
    }
  }
  return { entries, copies };
}

/**
 * Whether the Job Offer `jobOfferId` is « même poste » (#1385) as another the Candidate already has: in their Offer box
 * (an entry's, or a copy's) or followed (an Application's). What Email intake counts « déjà vue » besides the Job Offer
 * itself; never one they cannot see (ADR-0049).
 */
export async function sameJobAsTheirs(database: Queryable, candidateId: string, jobOfferId: string): Promise<boolean> {
  const { rows } = await database.query<SameJobRow & { theirs: boolean }>(
    `SELECT o.id, o.title, o.employer, o.employer_domain, o.location, o.contract_type, o.id <> $2::uuid AS theirs
       FROM job_offer o
      WHERE ${visibleTo("$1", "o")} AND o.employer IS NOT NULL
        AND (o.id = $2::uuid
          OR o.id IN (SELECT j.job_offer_id FROM offer_box_entry e CROSS JOIN LATERAL ${jobOffersOf("e")} j (job_offer_id) WHERE e.candidate_id = $1)
          OR o.id IN (SELECT a.job_offer_id FROM application a WHERE a.candidate_id = $1))`,
    [candidateId, jobOfferId],
  );
  const arriving = rows.find((row) => !row.theirs);
  return arriving !== undefined && rows.some((row) => row.theirs && sameJob(factsOf(row), factsOf(arriving)));
}

/** What « même poste » reads of a Job Offer, as job_offer holds it. */
interface SameJobRow {
  id: string;
  title: string;
  employer: string | null;
  employer_domain: string | null;
  location: string | null;
  contract_type: string | null;
}

const factsOf = (row: SameJobRow): SameJobFacts => ({
  title: row.title,
  employer: row.employer,
  employerDomain: row.employer_domain,
  location: row.location,
  contractType: row.contract_type,
});

/** The Job Offers of the Candidate's Offer box that have an employer (none other is « même poste »), with their entry, the earliest card first. */
async function jobOffersInTheBox(database: Queryable, candidateId: string): Promise<(SameJobRow & { entry_id: string })[]> {
  const { rows } = await database.query<SameJobRow & { entry_id: string }>(
    `SELECT o.id, o.title, o.employer, o.employer_domain, o.location, o.contract_type, e.id AS entry_id
       FROM offer_box_entry e CROSS JOIN LATERAL ${jobOffersOf("e")} j (job_offer_id) JOIN job_offer o ON o.id = j.job_offer_id
      WHERE e.candidate_id = $1 AND o.employer IS NOT NULL AND ${visibleTo("$1", "o")}
      ORDER BY e.first_arrival_at, e.id`,
    [candidateId],
  );
  return rows;
}

/**
 * Makes the Job Offer `jobOfferId` a copy of the entry `entryId` (#1385), or adds this Arrival to it once it is one: the
 * card keeps its Profile and its decision (a copy arriving after « Écarter » is écartée with it), its day moves only to
 * an earlier Arrival, and its sources gain this one at its earliest date, as `MERGE` does.
 */
async function joinCard(database: Queryable, { candidateId, entryId, jobOfferId, source, at }: { candidateId: string; entryId: string; jobOfferId: string; source: ArrivalSource; at: Date }) {
  await database.query(
    `WITH copy AS (
       INSERT INTO offer_box_copy (entry_id, candidate_id, job_offer_id, first_arrival_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (candidate_id, job_offer_id) DO UPDATE SET first_arrival_at = LEAST(offer_box_copy.first_arrival_at, EXCLUDED.first_arrival_at)
     )
     UPDATE offer_box_entry x SET
       first_arrival_at = LEAST(x.first_arrival_at, $4::timestamptz),
       arrival_sources = (
         SELECT jsonb_object_agg(key, value) FROM (
           SELECT key, min(value) AS value
             FROM (SELECT * FROM jsonb_each_text(x.arrival_sources) UNION ALL SELECT $5::text, ${ISO("$4::timestamptz")}) sources
            GROUP BY key
         ) earliest
       )
      WHERE x.id = $1 AND x.candidate_id = $2`,
    [entryId, candidateId, jobOfferId, at, source],
  );
}

/** The key an « À capturer » link is told apart by: its Job Offer's `urlKey`; null for one the Exit Page refuses. */
function captureKeyOf(link: string): string | null {
  return exitDestination(link) ? urlKey(link.trim()) : null;
}

/**
 * Records the « À capturer » links of one Received offer email (ADR-0124): an entry for each link the Candidate has none
 * for, unless its Job Offer is already theirs (in the box, or followed). Run by Email intake's reading, in its transaction.
 */
export async function recordToCapture(database: Queryable, { candidateId, senderDomain, at, links }: ToCaptureArrival): Promise<void> {
  for (const { title, link, employer } of links) {
    const key = captureKeyOf(link);
    if (!key) continue;
    await database.query(
      `INSERT INTO offer_box_entry (candidate_id, first_arrival_at, arrival_sources, capture_key, capture_link, capture_title, capture_sender_domain, capture_employer)
       SELECT $1, $2::timestamptz, jsonb_build_object('email', ${ISO("$2::timestamptz")}), $3, $4, $5, $6, $7
        WHERE NOT EXISTS (
          SELECT 1 FROM job_offer o
           WHERE ${atAddress("o", "$3")} AND ${visibleTo("$1", "o")}
             AND (EXISTS (SELECT 1 FROM offer_box_entry e WHERE e.candidate_id = $1 AND ${holds("e", "o.id")})
               OR EXISTS (SELECT 1 FROM application a WHERE a.candidate_id = $1 AND a.job_offer_id = o.id))
        )
       ON CONFLICT (candidate_id, capture_key) DO NOTHING`,
      [candidateId, at, key, link.trim(), title, senderDomain, employer?.trim() || null],
    );
  }
}

/**
 * Makes the Candidate's « À capturer » entries whose link is one of `jobOfferIds` (by `urlKey`, its own address or its Job board alias, #1319) those Job Offers'
 * entries (ADR-0124): the entry keeps its day, its sources and its decision, and a Job Offer that already had an entry
 * gets the link's merged into it (the earliest day, its own Profile, every source at its earliest date), the link's
 * removed. The Job Offer's next Arrival with a Profile gives one to an entry the link made (`MERGE`).
 * Run by `recordArrivals` and by `applications.save`, in its transaction: once followed, the entry is « Suivie ».
 */
export async function attachToCapture(database: Queryable, candidateId: string, jobOfferIds: readonly string[]): Promise<void> {
  if (jobOfferIds.length === 0) return;
  const linked = `SELECT c.id AS capture_id, o.id AS job_offer_id
                    FROM offer_box_entry c JOIN job_offer o ON ${atAddress("o", "c.capture_key")}
                   WHERE c.candidate_id = $1 AND c.job_offer_id IS NULL AND o.id = ANY ($2::uuid[]) AND ${visibleTo("$1", "o")}`;
  const ids = [...new Set(jobOfferIds)];
  // The Job Offer has its entry already: the link's is merged into it.
  await database.query(
    `WITH merged AS (
       DELETE FROM offer_box_entry c USING (${linked}) l, offer_box_entry x
        WHERE c.id = l.capture_id AND x.candidate_id = $1 AND ${holds("x", "l.job_offer_id")}
       RETURNING x.id AS into_id, c.first_arrival_at, c.arrival_sources
     )
     UPDATE offer_box_entry x SET
       first_arrival_at = LEAST(x.first_arrival_at, m.first_arrival_at),
       arrival_sources = (
         SELECT jsonb_object_agg(key, value) FROM (
           SELECT key, min(value) AS value
             FROM (SELECT * FROM jsonb_each_text(x.arrival_sources) UNION ALL SELECT * FROM jsonb_each_text(m.arrival_sources)) sources
            GROUP BY key
         ) earliest
       )
       FROM merged m WHERE x.id = m.into_id`,
    [candidateId, ids],
  );
  // Else the link's entry becomes the Job Offer's.
  await database.query(
    `UPDATE offer_box_entry c SET job_offer_id = l.job_offer_id
       FROM (SELECT DISTINCT ON (capture_id) * FROM (${linked}) found ORDER BY capture_id, job_offer_id) l
      WHERE c.id = l.capture_id
        AND NOT EXISTS (SELECT 1 FROM offer_box_entry x WHERE x.candidate_id = $1 AND ${holds("x", "l.job_offer_id")})`,
    [candidateId, ids],
  );
}

/**
 * Fills the Offer box at launch (ADR-0090) from the last OFFER_BOX_BACKFILL_DAYS days: the Job Offers of the Candidates'
 * Job Searches (those they kept), Job Digests, Received offer emails (the new ones, with their Profile) and Job Offer
 * cards (not a Share capture's set reply: a Share capture enters only once followed), without those posted longer ago.
 * Each source at its own date, the earliest Arrival making the entry. Idempotent.
 */
export async function backfillOfferBox(database: Queryable, now: Date): Promise<number> {
  const { rowCount } = await database.query(
    `WITH arrivals (candidate_id, job_offer_id, profile_id, source, at) AS (
       SELECT s.candidate_id, unnest(s.job_offer_ids), s.profile_id, 'job_search', coalesce(s.finished_at, s.started_at)
         FROM job_search s WHERE s.status <> 'searching' AND coalesce(s.finished_at, s.started_at) >= $1
       UNION ALL
       SELECT d.candidate_id, unnest(d.job_offer_ids), d.profile_id, 'job_digest', d.sent_at FROM job_digest d WHERE d.sent_at >= $1
       UNION ALL
       SELECT f.candidate_id, f.job_offer_id, f.profile_id, 'email', coalesce(e.read_at, e.received_at)
         FROM received_offer_email_offer f JOIN received_offer_email e ON e.id = f.received_offer_email_id
        WHERE f.disposition = 'new' AND f.job_offer_id IS NOT NULL AND coalesce(e.read_at, e.received_at) >= $1
       UNION ALL
       SELECT c.candidate_id, m.job_offer_id, c.profile_id, 'job_offer_link', m.created_at
         FROM coach_message m JOIN coach_conversation c ON c.id = m.conversation_id
        WHERE m.author = 'coach' AND m.job_offer_id IS NOT NULL AND NOT m.blocked AND NOT m.share_capture AND m.created_at >= $1
     ),
     kept AS (
       SELECT a.* FROM arrivals a JOIN job_offer o ON o.id = a.job_offer_id
        WHERE ${visibleTo("a.candidate_id", "o")} AND (o.posted_at IS NULL OR o.posted_at >= $1)
          -- A copy of a card (#1385) is that card's: it makes no entry of its own.
          AND NOT EXISTS (SELECT 1 FROM offer_box_copy c WHERE c.candidate_id = a.candidate_id AND c.job_offer_id = a.job_offer_id)
     ),
     per_source AS (SELECT candidate_id, job_offer_id, source, min(at) AS at FROM kept GROUP BY candidate_id, job_offer_id, source),
     entries AS (
       SELECT candidate_id, job_offer_id, min(at) AS first_arrival_at, jsonb_object_agg(source, ${ISO("at")}) AS arrival_sources
         FROM per_source GROUP BY candidate_id, job_offer_id
     ),
     firsts AS (SELECT DISTINCT ON (candidate_id, job_offer_id) candidate_id, job_offer_id, profile_id FROM kept ORDER BY candidate_id, job_offer_id, at, source)
     INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
     SELECT e.candidate_id, e.job_offer_id, f.profile_id, e.first_arrival_at, e.arrival_sources FROM entries e JOIN firsts f USING (candidate_id, job_offer_id)
     ${MERGE}`,
    [new Date(now.getTime() - OFFER_BOX_BACKFILL_DAYS * 24 * 60 * 60 * 1000)],
  );
  return (rowCount ?? 0) + (await backfillToCapture(database, now));
}

/**
 * The last OFFER_BOX_BACKFILL_DAYS days' « À capturer » links (#1232, ADR-0124), each dated by the first email that gave
 * it in that time, as `recordToCapture` records them: none the Candidate followed or has in the box. Idempotent.
 */
async function backfillToCapture(database: Queryable, now: Date): Promise<number> {
  const { rows } = await database.query<{ candidate_id: string; title: string; link: string; employer: string | null; sender_domain: string; at: Date }>(
    `SELECT f.candidate_id, f.title, f.link, f.employer, e.sender_domain, coalesce(e.read_at, e.received_at) AS at
       FROM received_offer_email_offer f JOIN received_offer_email e ON e.id = f.received_offer_email_id
      WHERE f.disposition = 'to_capture' AND f.title IS NOT NULL AND f.link IS NOT NULL AND e.candidate_id = f.candidate_id
        AND e.outcome = 'offers_found' AND coalesce(e.read_at, e.received_at) >= $1
      ORDER BY at, e.id, f.position`,
    [new Date(now.getTime() - OFFER_BOX_BACKFILL_DAYS * 24 * 60 * 60 * 1000)],
  );
  const before = await database.query<{ count: number }>(`SELECT count(*)::int AS count FROM offer_box_entry WHERE job_offer_id IS NULL`);
  for (const row of rows) {
    await recordToCapture(database, { candidateId: row.candidate_id, senderDomain: row.sender_domain, at: row.at, links: [{ title: row.title, link: row.link, employer: row.employer }] });
  }
  const after = await database.query<{ count: number }>(`SELECT count(*)::int AS count FROM offer_box_entry WHERE job_offer_id IS NULL`);
  return after.rows[0]!.count - before.rows[0]!.count;
}

/** Deletes the entries whose first Arrival is OFFER_BOX_RETENTION_MONTHS old. Returns how many. */
export async function purgeExpiredOfferBoxEntries(database: Queryable, now: Date): Promise<number> {
  const { rowCount } = await database.query(`DELETE FROM offer_box_entry WHERE first_arrival_at < ${utcBefore("$1", "make_interval(months => $2)")}`, [now, OFFER_BOX_RETENTION_MONTHS]);
  return rowCount ?? 0;
}

/**
 * How many of the Candidate's Offer box entries are à traiter at `now` (#818, ADR-0090): neither « Suivie » (an
 * Application of its Job Offer exists) nor « Écartée »; « Plus tard » counts, it is not a decision; « Expirée sans
 * décision » does not: its Posting date, or its first Arrival when that is unknown, more than MAX_POSTING_AGE_DAYS French
 * days before `now`. One query, no Match Score: cheap enough for every page's Sidebar and every Push notification.
 */
export async function offersToHandle(database: Queryable, candidateId: string, now: Date): Promise<number> {
  const parisDay = (instant: string) => `(${instant} AT TIME ZONE 'Europe/Paris')::date`;
  const { rows } = await database.query<{ count: number }>(
    `SELECT count(*)::int AS count
       FROM offer_box_entry e LEFT JOIN job_offer o ON o.id = e.job_offer_id
      WHERE e.candidate_id = $1 AND e.state <> 'dismissed' AND (e.job_offer_id IS NULL OR ${visibleTo("$1", "o")})
        AND NOT ${followed("e")}
        AND ${parisDay("$2::timestamptz")} - ${parisDay("coalesce(o.posted_at, e.first_arrival_at)")} <= $3`,
    [candidateId, now, MAX_POSTING_AGE_DAYS],
  );
  return rows[0]?.count ?? 0;
}

interface EntryRow {
  id: string;
  job_offer_id: string | null;
  capture_link: string | null;
  capture_title: string | null;
  capture_sender_domain: string | null;
  capture_employer: string | null;
  profile_id: string | null;
  first_arrival_at: Date;
  arrival_sources: Record<string, string>;
  application_id: string | null;
  followed_at: Date | null;
  state: "to_handle" | "later" | "dismissed";
  decided_at: Date | null;
  dismissal_reason: DismissalReason | null;
  later_until: Date | null;
  /** Its copies' Job Offers (#1385), the first arrived first. */
  copy_ids: string[];
}

/**
 * SQL, for a LATERAL join on the entry `e`: the Application that makes it « Suivie », its own Job Offer's first, else the
 * first made of a copy's (#1385).
 */
const APPLICATION_OF_ENTRY = `SELECT a.id, a.created_at FROM application a
  WHERE a.candidate_id = e.candidate_id AND a.job_offer_id IN ${jobOffersOf("e")}
  ORDER BY a.job_offer_id = e.job_offer_id DESC, a.created_at, a.id LIMIT 1`;

/** An entry's Arrival sources, oldest first. */
const sourcesOf = (kept: Record<string, string>) =>
  Object.entries(kept)
    .map(([source, at]) => ({ source: source as ArrivalSource, at: new Date(at) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a.source.localeCompare(b.source));

/** The Candidate's Offer box entries for their Data export, oldest first Arrival first. */
export async function offerBoxOf(database: Queryable, candidateId: string): Promise<ExportedOfferBoxEntry[]> {
  const { rows } = await database.query<Omit<EntryRow, "state"> & { state: ExportedOfferBoxEntry["state"]; later_until: Date | null }>(
    `SELECT e.job_offer_id, e.profile_id, e.first_arrival_at, e.arrival_sources, e.decided_at, e.dismissal_reason, e.later_until,
            e.capture_link, e.capture_title, e.capture_sender_domain, e.capture_employer,
            CASE WHEN ${followed("e")} THEN 'followed' ELSE e.state END AS state,
            ARRAY(SELECT c.job_offer_id FROM offer_box_copy c WHERE c.entry_id = e.id ORDER BY c.first_arrival_at, c.job_offer_id)::text[] AS copy_ids
       FROM offer_box_entry e
      WHERE e.candidate_id = $1 ORDER BY e.first_arrival_at, e.id`,
    [candidateId],
  );
  return rows.map((row) => ({
    jobOfferId: row.job_offer_id,
    copies: row.copy_ids,
    profileId: row.profile_id,
    toCapture:
      row.capture_link !== null
        ? { title: row.capture_title ?? "", link: row.capture_link, senderDomain: row.capture_sender_domain ?? "", employer: row.capture_employer }
        : null,
    firstArrivalAt: row.first_arrival_at,
    arrivalSources: sourcesOf(row.arrival_sources),
    state: row.state,
    decidedAt: row.decided_at,
    dismissalReason: row.dismissal_reason,
    laterUntil: row.later_until,
  }));
}

const isDismissalReason = (reason: unknown): reason is DismissalReason => (DISMISSAL_REASONS as readonly unknown[]).includes(reason);

const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });

/** An entry's id is a uuid: anything else names none (and would make Postgres refuse the query). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The uuids among `entryIds`, once each: the others name no entry. */
const entryIdsOf = (entryIds: readonly unknown[]) => [...new Set(entryIds.filter((id): id is string => typeof id === "string" && UUID.test(id)))];

/** Where an undecided row stands at `now`, on `today` (French time): « Expirée sans décision » wins over « Plus tard ». */
function undecidedState(row: EntryRow, postedAt: Date | null, now: Date, today: string): "to_handle" | "later" | "expired" {
  if (isExpiredWithoutDecision({ postedAt, firstArrivalAt: row.first_arrival_at }, today)) return "expired";
  return row.state === "later" && row.later_until !== null && row.later_until > now ? "later" : "to_handle";
}

/** An « À capturer » link's entry from its row (`job_offer_id` null): « Expirée sans décision » 30 days after its email was read. */
function toCaptureEntry(row: EntryRow, now: Date, today: string): ToCaptureEntry {
  const dismissed = row.state === "dismissed";
  const state = dismissed ? "dismissed" : undecidedState(row, null, now, today);
  return {
    id: row.id,
    title: row.capture_title ?? "",
    link: row.capture_link ?? "",
    senderDomain: row.capture_sender_domain ?? "",
    employer: row.capture_employer,
    firstArrivalAt: row.first_arrival_at,
    arrivalDay: PARIS_DAY.format(row.first_arrival_at),
    sources: sourcesOf(row.arrival_sources),
    state,
    dismissalReason: dismissed ? row.dismissal_reason : null,
    dismissedAt: dismissed ? row.decided_at : null,
    laterUntil: (state === "later" || state === "to_handle") && row.state === "later" ? row.later_until : null,
  };
}

export interface OfferBoxDeps {
  profiles: Pick<Profiles, "list" | "get">;
  jobOffers: Pick<JobOffers, "get">;
  now?: () => Date;
}

export function createOfferBox(database: Pool, deps: OfferBoxDeps): OfferBox {
  const now = deps.now ?? (() => new Date());

  /**
   * The Candidate's entries `filter` (SQL on `e` and its Application `a`, after `$1`) keeps, the most recent first Arrival
   * first: the Job Offers' and the « À capturer » links'.
   */
  async function entriesWhere(candidateId: string, filter: string, params: readonly unknown[]): Promise<{ today: string; entries: OfferBoxEntry[]; toCapture: ToCaptureEntry[] }> {
    const [{ rows }, listed] = await Promise.all([
      database.query<EntryRow>(
        `SELECT e.id, e.job_offer_id, e.profile_id, e.first_arrival_at, e.arrival_sources, e.state, e.decided_at, e.dismissal_reason,
                e.later_until, a.id AS application_id, a.created_at AS followed_at, e.capture_link, e.capture_title, e.capture_sender_domain,
                e.capture_employer,
                ARRAY(SELECT c.job_offer_id FROM offer_box_copy c WHERE c.entry_id = e.id ORDER BY c.first_arrival_at, c.job_offer_id)::text[] AS copy_ids
           FROM offer_box_entry e LEFT JOIN LATERAL (${APPLICATION_OF_ENTRY}) a ON true
          WHERE e.candidate_id = $1 AND ${filter}
          ORDER BY e.first_arrival_at DESC, e.id`,
        [candidateId, ...params],
      ),
      deps.profiles.list(candidateId),
    ]);
    // Each Profile and Job Offer read once, however many entries share it.
    const profileReads = new Map<string, ReturnType<Profiles["get"]>>();
    const profileOf = (id: string) => profileReads.get(id) ?? profileReads.set(id, deps.profiles.get(candidateId, id)).get(id)!;
    const active = listed.filter((profile) => !profile.archived);
    const at = now();
    const today = PARIS_DAY.format(at);

    const toCapture = rows.filter((row) => row.job_offer_id === null).map((row) => toCaptureEntry(row, at, today));
    const entries = await Promise.all(
      rows.map(async (row): Promise<OfferBoxEntry | null> => {
        if (row.job_offer_id === null) return null;
        const jobOffer = await deps.jobOffers.get(row.job_offer_id, candidateId);
        if (!jobOffer) return null;
        // Its other copies (#1385), those the Candidate can see, the first arrived first.
        const copies = (await Promise.all(row.copy_ids.map((id) => deps.jobOffers.get(id, candidateId)))).filter((copy) => copy !== null);
        const own = row.profile_id ? await profileOf(row.profile_id) : null;
        const candidates = own ? [own] : (await Promise.all(active.map((profile) => profileOf(profile.id)))).filter((profile) => profile !== null);
        let best: { profile: { id: string; name: string }; score: MatchScore } | null = null;
        for (const profile of candidates) {
          // The card's Match Score is its best copy's (#1385).
          for (const copy of [jobOffer, ...copies]) {
            const score = scoreMatch({ cv: profile.masterCv.content, searchCriteria: profile.searchCriteria, jobOffer: copy });
            // A reliable Match Score wins over an incomplete one, whatever its figure (#1376).
            if (!best || compareMatchScores(score, best.score) < 0) best = { profile: { id: profile.id, name: profile.name }, score };
          }
        }
        const dismissed = !row.application_id && row.state === "dismissed";
        const state = row.application_id ? "followed" : dismissed ? "dismissed" : undecidedState(row, jobOffer.postedAt ?? null, at, today);
        return {
          id: row.id,
          jobOffer,
          copies,
          profile: own ? { id: own.id, name: own.name } : null,
          scoredWith: best?.profile ?? null,
          matchScore: best?.score ?? null,
          firstArrivalAt: row.first_arrival_at,
          arrivalDay: PARIS_DAY.format(row.first_arrival_at),
          sources: sourcesOf(row.arrival_sources),
          state,
          applicationId: row.application_id,
          followedAt: row.followed_at,
          dismissalReason: dismissed ? row.dismissal_reason : null,
          dismissedAt: dismissed ? row.decided_at : null,
          laterUntil: (state === "later" || state === "to_handle") && row.state === "later" ? row.later_until : null,
        };
      }),
    );
    return { today, entries: entries.filter((entry) => entry !== null), toCapture };
  }

  return {
    async read(candidateId) {
      // An entry écartée more than OFFER_BOX_DISMISSED_DAYS days ago is left out, unless followed since.
      const { today, entries: kept, toCapture } = await entriesWhere(
        candidateId,
        `(e.state <> 'dismissed' OR a.id IS NOT NULL OR e.decided_at >= ${utcBefore("$2", "make_interval(days => $3)")})`,
        [now(), OFFER_BOX_DISMISSED_DAYS],
      );
      const toHandle = [...kept, ...toCapture].filter((entry) => entry.state === "to_handle" || entry.state === "later").length;
      return { today, toHandle, entries: kept, toCapture };
    },

    async entryOf(candidateId, jobOfferId) {
      if (!UUID.test(jobOfferId)) return null;
      return (await entriesWhere(candidateId, holds("e", "$2::uuid"), [jobOfferId])).entries[0] ?? null;
    },

    async dismiss(candidateId, entryId, { reason = null }) {
      if (reason !== null && !isDismissalReason(reason)) return { ok: false, error: "invalid_reason" };
      if (!UUID.test(entryId)) return { ok: false, error: "not_found" };
      // A data-modifying CTE runs whether or not it is read: one statement, so an Application made meanwhile cannot slip between.
      const { rows } = await database.query<{ followed: boolean }>(
        `WITH own AS (
           SELECT e.id, ${followed("e")} AS followed
             FROM offer_box_entry e WHERE e.id = $1 AND e.candidate_id = $2
         ),
         dismissed AS (
           UPDATE offer_box_entry e SET state = 'dismissed', decided_at = $3, dismissal_reason = $4
             FROM own WHERE e.id = own.id AND NOT own.followed
         )
         SELECT followed FROM own`,
        [entryId, candidateId, now(), reason],
      );
      if (!rows[0]) return { ok: false, error: "not_found" };
      return rows[0].followed ? { ok: false, error: "followed" } : { ok: true };
    },

    toHandle: (candidateId) => offersToHandle(database, candidateId, now()),
    async later(candidateId, entryId) {
      if (!UUID.test(entryId)) return { ok: false, error: "not_found" };
      const laterUntil = nextMondayInParis(now());
      // One statement, as « Écarter »: an Application made meanwhile cannot slip between the check and the change.
      const { rows } = await database.query<{ followed: boolean; dismissed: boolean }>(
        `WITH own AS (
           SELECT e.id, e.state = 'dismissed' AS dismissed,
                  ${followed("e")} AS followed
             FROM offer_box_entry e WHERE e.id = $1 AND e.candidate_id = $2
         ),
         later AS (
           UPDATE offer_box_entry e SET state = 'later', later_until = $3
             FROM own WHERE e.id = own.id AND NOT own.followed AND NOT own.dismissed
         )
         SELECT followed, dismissed FROM own`,
        [entryId, candidateId, laterUntil],
      );
      if (!rows[0]) return { ok: false, error: "not_found" };
      if (rows[0].followed) return { ok: false, error: "followed" };
      return rows[0].dismissed ? { ok: false, error: "dismissed" } : { ok: true, laterUntil };
    },

    async cancelLater(candidateId, entryId) {
      if (!UUID.test(entryId)) return { ok: false, error: "not_found" };
      const { rows } = await database.query(
        `WITH own AS (SELECT id FROM offer_box_entry WHERE id = $1 AND candidate_id = $2),
              back AS (UPDATE offer_box_entry e SET state = 'to_handle', later_until = NULL FROM own WHERE e.id = own.id AND e.state = 'later')
         SELECT id FROM own`,
        [entryId, candidateId],
      );
      return rows[0] ? { ok: true } : { ok: false, error: "not_found" };
    },

    async dismissAll(candidateId, entryIds) {
      const ids = entryIdsOf(entryIds);
      if (ids.length === 0) return { dismissed: [] };
      const { rows } = await database.query<{ id: string }>(
        `UPDATE offer_box_entry e SET state = 'dismissed', decided_at = $3, dismissal_reason = NULL
          WHERE e.id = ANY ($1::uuid[]) AND e.candidate_id = $2 AND e.state <> 'dismissed'
            AND NOT ${followed("e")}
          RETURNING e.id`,
        [ids, candidateId, now()],
      );
      return { dismissed: rows.map((row) => row.id) };
    },

    async reconsiderAll(candidateId, entryIds) {
      const ids = entryIdsOf(entryIds);
      if (ids.length === 0) return;
      await database.query(
        `UPDATE offer_box_entry SET state = ${UNDECIDED}, decided_at = NULL, dismissal_reason = NULL
          WHERE id = ANY ($1::uuid[]) AND candidate_id = $2 AND state = 'dismissed'`,
        [ids, candidateId],
      );
    },

    async reconsider(candidateId, entryId) {
      if (!UUID.test(entryId)) return { ok: false, error: "not_found" };
      const { rows } = await database.query(
        `WITH own AS (SELECT id FROM offer_box_entry WHERE id = $1 AND candidate_id = $2),
              undone AS (
                UPDATE offer_box_entry e SET state = ${UNDECIDED}, decided_at = NULL, dismissal_reason = NULL
                  FROM own WHERE e.id = own.id AND e.state = 'dismissed'
              )
         SELECT id FROM own`,
        [entryId, candidateId],
      );
      return rows[0] ? { ok: true } : { ok: false, error: "not_found" };
    },
  };
}
