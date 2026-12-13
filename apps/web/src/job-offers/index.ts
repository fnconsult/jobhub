/**
 * Job Offers: job postings captured by the extension or found by the AI Coach.
 *
 * One deep module in front of Postgres. Callers get:
 *  - `createJobOffers(database)` — `capture` a posting (validated here; field
 *    errors come back, never an exception; a text that is not one posting's, too
 *    long or holding several, is refused: `postingContentProblem`, #1303), `get` one by id, and
 *    `findBySourceUrl` (so Job discovery does not fetch a known posting again), by its address or its Job board alias.
 *  - `migrateJobOffers(database)` — creates / upgrades the table.
 * Capturing a posting already stored returns the stored Job Offer: postings
 * are told apart by their source URL (without tracking parameters) and by
 * their content (ignoring case and spacing), so one posting seen on two sites
 * is one Job Offer.
 * A Job Offer belongs to no one: Candidates and Guests share it, so it needs no
 * account and is kept when a Candidate deletes theirs (ADR-0010). Except a private
 * one (ADR-0049: from a recruiter's message, `TrustedFacts.privateTo`): only its
 * Candidate sees it (`get`, `findBySourceUrl` and `keepForCandidate` take who reads,
 * other modules' SQL filters with `visibleTo`), it is never merged with a shared
 * Job Offer or another Candidate's, and it is deleted with its Candidate. One that only
 * Guests captured is forgotten within 24 hours (ADR-0003): see
 * `forgetExpiredGuestCaptures`, which the worker runs on a schedule. A Candidate
 * capturing it, or saving it as an Application (`keepForCandidate`), keeps it
 * for good.
 * Every few days the worker re-checks the source of each Job Offer an ongoing
 * Application follows (`createSourceChecks` schedules and records it); one found
 * no longer published there twice in a row becomes an Expired Job Offer
 * (`expiredAt`). Nothing else about it, or its Applications, changes.
 * Expiry is not for good: a later re-check finding it published, or capturing
 * its source page again, makes it a published Job Offer again.
 * A Job Offer captured without structured data (no JobPosting) has only a title
 * and its text: `fillFromText` adds, once per Job Offer, the fields an AI reads
 * from that text (the second phase of a Match Score), never replacing one stated.
 * The Job Offer Summary (two or three sentences the AI writes from the offer's
 * text) comes with that reading, or with Job discovery's reading of the page
 * (`TrustedFacts.summary`). A Job Offer stored without one gets it from
 * `summarize`, the first time its Application page is shown: read once, never
 * twice at a time in this process.
 * Its Provenance (`provenance`) is how it was obtained and its summary written: the
 * search, job board or ATS API, page read and model of the reading that captured it
 * (`TrustedFacts.provenance`), then the reading that wrote its summary later, if one did.
 * Like the Job Offer, it names no Candidate. None for an offer captured before it was
 * kept, or by the extension: « modèle non enregistré ».
 * A shared Job Offer an Employer lookup found at its employer (ADR-0136) keeps the job board's link of the alert as
 * its Job board alias (`keepJobBoardAlias`, read with it by `get`): another address of it, which names that one Job Offer
 * and goes with it. `findBySourceUrl` finds it by that link too, so the same link in a later email is « déjà vue »; a
 * shared Capture at that address (the extension, a Guest's) gives it, `created: false`, and leaves its text, the one
 * read at the employer's, as it is (#1319). A private Job Offer's Capture is told apart from it as from any shared one.
 * A Job Offer stored at that very address comes first.
 */
import { createHash } from "node:crypto";
import {
  CONTRACT_TYPES,
  JOB_OFFER_SECTOR_MAX_CHARS,
  JOB_OFFER_SUMMARY_MAX_CHARS,
  joinProvenance,
  postingContentProblem,
  readProvenance,
  REMOTE_WORK_OPTIONS,
  EMPLOYER_LOOKUP_FINDERS,
  EMPLOYER_LOOKUP_VIAS,
  type EmployerLookupFinder,
  type EmployerLookupVia,
  type JobBoardAlias,
  type JobOffer,
  type Provenance,
} from "@jobhub/shared";
import type { Pool } from "pg";
import * as z from "zod";
import { fieldErrors, type FieldError } from "../validation";
import { officialDomainIn } from "../company-dossiers/official-domains";
import { GUEST_EXPIRY_SQL } from "./guest-retention";
import { inTransaction, type Queryable } from "../database/pool";
import { migrateExtensionEvents, recordExtensionAction, type ExtensionCall } from "../extension-events";
import type { LogoQueue } from "../entity-logos";
import { holdsLinkedInSurroundings, LINKEDIN_JOB_URL } from "./linkedin-surroundings";

export { forgetExpiredGuestCaptures } from "./guest-retention";
export {
  createSourceChecks,
  EXPIRED_RECHECK_INTERVAL_DAYS,
  GONE_CHECKS_TO_EXPIRE,
  RECHECK_INTERVAL_DAYS,
  type SourceCheckOutcome,
  type SourceChecks,
} from "./source-checks";

export type { FieldError as JobOfferFieldError } from "../validation";

/** The fields of a Job Offer `fillFromText` and `summarize` can fill from what its text states, and its Job Offer Summary. */
export type FieldsFromText = Pick<
  JobOffer,
  "employer" | "location" | "contractType" | "remoteWork" | "salary" | "skills" | "requiredExperienceYears" | "summary" | "sector" | "subsector"
>;

/** What `fillFromText` and `summarize` are given by their reading: the fields read, and the Provenance of that reading. */
export type TextReading = FieldsFromText & { provenance?: Provenance };

/** `created`: stored just now, not found already stored (a Job discovery run's new Job Offers, #404). */
export type CaptureJobOfferResult = { ok: true; jobOffer: JobOffer; created: boolean } | { ok: false; errors: FieldError[] };

/** Who captured a posting: a signed-in Candidate, or a Guest (no account). */
export type Captor = "candidate" | "guest";

/**
 * What the caller itself read from the posting's source, as opposed to `input`
 * (untrusted, from the browser): a posting date in `input` is ignored.
 */
export interface TrustedFacts {
  /** When the source states it first published the posting: never in the future. */
  postedAt?: Date;
  /** The Job Offer Summary an AI wrote from the posting (Job discovery's reading of its page). */
  summary?: string;
  /** The employer's sector and sub-sector, read by the same AI with the summary. */
  sector?: string;
  subsector?: string;
  /** How the caller found and read the posting (its search, page read and model): kept with a Job Offer it stores. */
  provenance?: Provenance;
  /**
   * It is no posting but a Spontaneous Application's (#409): what the Candidate applies for at a Target Company that
   * published nothing. Never offered in a Job Digest.
   */
  spontaneous?: true;
  /**
   * The Candidate it is private to (ADR-0049): a role a recruiter's message offered them. Only they see it; it is
   * deduplicated only against their own private Job Offers, and deleted with their account.
   */
  privateTo?: string;
  /**
   * The company URL a job board's feed states for the posting (France Travail's `entreprise.url`, Fantastic.jobs'
   * organisation URL): its domain is kept as the Job Offer's `employer_domain` (ADR-0126, #1263), unless it is a job
   * board's. Given to a Job Offer stored without one, never replacing one kept.
   */
  employerUrl?: string;
}

/**
 * SQL keeping the Job Offers `candidateParam` (a query parameter, e.g. "$2", null for a Guest or anyone) may see:
 * the shared ones and their own private ones. `alias`: the job_offer table's alias in the query, if any.
 */
export function visibleTo(candidateParam: string, alias?: string): string {
  const column = `${alias ? `${alias}.` : ""}private_to_candidate_id`;
  return `(${column} IS NULL OR ${column} = ${candidateParam}::text)`;
}

/**
 * The title of the Job Offer `offer` (the job_offer table's alias in the query) as the Candidate `candidateParam` sees it
 * (#1130, ADR-0117): the title they gave their Application on it (../applications), else its own. For SQL that reads a
 * Job Offer for one Candidate.
 */
export const offerTitleFor = (offer: string, candidateParam: string) =>
  `COALESCE((SELECT t.job_title FROM application t WHERE t.job_offer_id = ${offer}.id AND t.candidate_id = ${candidateParam}::text), ${offer}.title)`;

// A Date the caller built from what it read, never text to coerce: nothing from a request body reaches it.
const postedAtSchema = z
  .date()
  .min(new Date("2000-01-01T00:00:00Z"))
  .refine((date) => date.getTime() <= Date.now() + 24 * 60 * 60 * 1000);

/** How a Capture was asked. `extension`: from the browser extension, which records its Extension Event with it (#924). */
export interface CaptureOptions {
  extension?: ExtensionCall;
}

export interface JobOffers {
  /**
   * Stores a captured posting. `input` is untrusted (it comes from the browser).
   * A posting only Guests captured is forgotten within 24 hours.
   */
  capture(input: unknown, capturedBy?: Captor, trusted?: TrustedFacts, options?: CaptureOptions): Promise<CaptureJobOfferResult>;
  /**
   * The Candidate now holds on to this Job Offer (they saved it as an Application,
   * perhaps from what they did as a Guest), so it is never forgotten as a Guest
   * capture. Returns it, or null if there is none with this id they may see.
   */
  keepForCandidate(id: string, candidateId: string): Promise<JobOffer | null>;
  /**
   * The Job Offer, or null if there is none with this id that `candidateId` may see: a private Job Offer only its
   * Candidate sees; without `candidateId` (a Guest, anyone), only shared ones are seen.
   */
  get(id: string, candidateId?: string | null): Promise<JobOffer | null>;
  /**
   * The Job Offer captured from this source URL (ignoring tracking parameters) that `candidateId` may see, their
   * private one first; without `candidateId`, only a shared one. Else the shared Job Offer it is the Job board alias of
   * (ADR-0136). Null if none.
   */
  findBySourceUrl(url: string, candidateId?: string | null): Promise<JobOffer | null>;
  /**
   * Fills the fields the Job Offer lacks from what `read` finds in its text, once per Job Offer:
   * after a read that succeeded (even one finding nothing), `read` is never called for it again.
   * A field already stated is never replaced. Returns the Job Offer as stored afterwards, or
   * null if there is none with this id. What `read` throws is thrown, and the next call reads again.
   */
  fillFromText(id: string, read: (jobOffer: JobOffer) => Promise<TextReading>): Promise<JobOffer | null>;
  /**
   * The Job Offer with its Job Offer Summary: the stored one, else one `read` from its text, stored
   * with the fields it lacks (as `fillFromText` does). `read` is called once per Job Offer: never
   * again after a read that succeeded (even one giving no summary), and a second call while one
   * reads waits for it. Null if there is none with this id. What `read` throws is thrown, and the
   * next call reads again.
   */
  summarize(id: string, read: (jobOffer: JobOffer) => Promise<TextReading>): Promise<JobOffer | null>;
  /**
   * How the Job Offer was obtained and its summary written: its Provenance, its links as the link filter allows
   * them today. Null when it has none (« modèle non enregistré »), or there is none with this id.
   */
  provenance(id: string): Promise<Provenance | null>;
  /** Each of `ids`'s Provenance, as `provenance` reads it, in one read: what AI Activity lists for a page of Job Offers. */
  provenances(ids: readonly string[]): Promise<Map<string, Provenance | null>>;
  /**
   * Keeps the job board's link `url` an alert gave as a Job board alias of the shared Job Offer an Employer lookup found
   * (ADR-0136), at its employer or at the recruiting firm the alert named (`foundBy`), and how when not on a Careers site
   * already known (`via`, #1348). A link kept already stays as it is.
   */
  keepJobBoardAlias(id: string, url: string, foundBy: EmployerLookupFinder, via?: EmployerLookupVia): Promise<void>;
}

/** Drops NUL characters: text scraped from a page can carry them, and Postgres cannot store them in text columns. */
const withoutNul = z.string().overwrite((value) => value.replaceAll("\0", ""));
const text = withoutNul.trim();
const optionalText = text.max(500).optional().transform((value) => value || undefined);
const salary = z.number().int().positive().max(10_000_000).optional();

const inputSchema = z.object({
  source: z
    .object({
      url: withoutNul.pipe(z.url({ protocol: /^https?$/ }).max(2000)).optional(),
      name: optionalText,
    })
    .prefault({}),
  title: text.min(1).max(500),
  content: text.min(1).max(100_000),
  employer: optionalText,
  location: optionalText,
  contractType: z.enum(CONTRACT_TYPES).optional(),
  remoteWork: z.enum(REMOTE_WORK_OPTIONS).optional(),
  salary: z.object({ min: salary, max: salary }).optional(),
  skills: z
    .array(text.max(200))
    .max(200)
    .optional()
    .transform((items) => items?.filter(Boolean)),
  requiredExperienceYears: z.number().int().min(0).max(60).optional(),
});

/** The fields `fillFromText` may fill, validated as a captured posting's are. */
const FILLABLE = ["employer", "location", "contractType", "remoteWork", "salary", "skills", "requiredExperienceYears"] as const satisfies (keyof FieldsFromText)[];
const fillableSchema = inputSchema.pick(Object.fromEntries(FILLABLE.map((name) => [name, true])) as Record<(typeof FILLABLE)[number], true>);
/** A Job Offer Summary: only ever from an AI reading (never from a browser), checked like any text. */
const summarySchema = text
  .transform((value) => value.replace(/\s+/g, " "))
  .pipe(z.string().min(1).max(JOB_OFFER_SUMMARY_MAX_CHARS))
  .optional();
/** A sector or sub-sector the AI read: a few words on one line. */
const sectorSchema = text
  .transform((value) => value.replace(/\s+/g, " "))
  .pipe(z.string().min(1).max(JOB_OFFER_SECTOR_MAX_CHARS))
  .optional();

interface JobOfferRow {
  id: string;
  /** Set when its text is to be captured again (the purge of #1224 emptied it, or it held a whole page's, #1303): its next Capture gives it back. */
  recapture_needed_at: Date | null;
  source_url: string | null;
  source_name: string | null;
  title: string;
  content: string;
  employer: string | null;
  location: string | null;
  contract_type: JobOffer["contractType"] | null;
  remote_work: JobOffer["remoteWork"] | null;
  salary_min: number | null;
  salary_max: number | null;
  skills: string[] | null;
  required_experience_years: number | null;
  posted_at: Date | null;
  expired_at: Date | null;
  summary: string | null;
  sector: string | null;
  subsector: string | null;
}

const COLUMNS = `id, source_url, source_name, title, content, employer, location, contract_type, remote_work,
  salary_min, salary_max, skills, required_experience_years, posted_at, expired_at, summary, sector, subsector, recapture_needed_at`;

/** SQL: the id of the shared Job Offer whose Job board alias has the url_key `keyParam` (ADR-0136); null for none. */
const ALIASED = (keyParam: string) => `(SELECT job_offer_id FROM job_board_alias WHERE url_key = ${keyParam})`;

/**
 * SQL keeping the Job Offer `offer` (the job_offer table's alias in the query) when the address of url_key `key` (an SQL
 * expression) is its own or its Job board alias (ADR-0136): what ties an « À capturer » link to its Job Offer (#1319).
 */
export const atAddress = (offer: string, key: string) => `(${offer}.url_key = ${key} OR ${offer}.id = ${ALIASED(key)})`;

/** SQL: the first Job board alias of the Job Offer of the row (ADR-0136), as `JobBoardAlias`; null for none. */
const JOB_BOARD_ALIAS = `(SELECT json_build_object('url', a.url, 'foundBy', a.found_by) FROM job_board_alias a
  WHERE a.job_offer_id = job_offer.id ORDER BY a.created_at, a.url_key LIMIT 1) AS job_board_alias`;

function jobOfferFrom(row: JobOfferRow): JobOffer {
  const jobOffer: JobOffer = { id: row.id, source: {}, title: row.title, content: row.content };
  if (row.source_url !== null) jobOffer.source.url = row.source_url;
  if (row.source_name !== null) jobOffer.source.name = row.source_name;
  if (row.employer !== null) jobOffer.employer = row.employer;
  if (row.location !== null) jobOffer.location = row.location;
  if (row.contract_type !== null) jobOffer.contractType = row.contract_type;
  if (row.remote_work !== null) jobOffer.remoteWork = row.remote_work;
  if (row.salary_min !== null || row.salary_max !== null) {
    jobOffer.salary = {};
    if (row.salary_min !== null) jobOffer.salary.min = row.salary_min;
    if (row.salary_max !== null) jobOffer.salary.max = row.salary_max;
  }
  if (row.skills !== null) jobOffer.skills = row.skills;
  if (row.required_experience_years !== null) jobOffer.requiredExperienceYears = row.required_experience_years;
  if (row.posted_at !== null) jobOffer.postedAt = row.posted_at;
  if (row.expired_at !== null) jobOffer.expiredAt = row.expired_at;
  if (row.summary !== null) jobOffer.summary = row.summary;
  if (row.sector !== null) jobOffer.sector = row.sector;
  if (row.subsector !== null) jobOffer.subsector = row.subsector;
  if (row.recapture_needed_at !== null) jobOffer.recaptureNeeded = true;
  return jobOffer;
}

/** Query parameters that track where the visitor came from, not which posting it is. */
const TRACKING = /^(utm_.*|fbclid|gclid|msclkid|mc_[a-z]+|ref|refid|trk|trackingid|origin|from|src|source)$/i;

/**
 * The posting's URL without scheme, "www.", fragment, trailing slash or tracking parameters: what tells postings apart
 * (`job_offer.url_key`), and what ties an « À capturer » link to the Job Offer later captured from it (ADR-0124).
 */
export function urlKey(url: string): string {
  const parsed = new URL(url);
  const params = [...parsed.searchParams].filter(([name]) => !TRACKING.test(name)).sort(([a], [b]) => a.localeCompare(b));
  const query = new URLSearchParams(params).toString();
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  return `${host}${parsed.pathname.replace(/\/+$/, "")}${query ? `?${query}` : ""}`;
}

/** The posting's text, ignoring case and spacing. */
/**
 * The fingerprint of a Job Offer whose text another one of its visibility already has, or that has none (#1224): its own,
 * so the two are never merged by their text (its URL still finds it).
 */
export const ownFingerprint = (id: string) => contentFingerprint(`own:${id}`);

/** The key a Job Offer is deduplicated by its text with (`job_offer.content_fingerprint`). */
export function contentFingerprint(content: string): string {
  return createHash("sha256").update(content.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim()).digest("hex");
}

const siteName = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, "");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ReadRow = JobOfferRow & { text_read_at: Date | null; summary_read_at: Date | null; sector_read_at: Date | null; provenance: unknown };

/** A Provenance as it may be stored: one naming an id, or of a shape this version does not know, is not kept. */
const storable = (provenance: Provenance | undefined): string | null => {
  const kept = readProvenance(provenance);
  return kept ? JSON.stringify(kept) : null;
};

/**
 * Whether a posting's stored text is to be replaced by the one just captured from its address: it is marked to
 * recapture (`recapture_needed_at`: emptied by the purge of #1224, or holding a whole page's text, #1303), it is not
 * one posting's (`postingContentProblem`, stored before the guard, #1303), or it holds what LinkedIn shows around a
 * posting, read by the extension up to 0.2.4 (#1210); and the new one is clean.
 */
function storedTextToReplace(stored: JobOfferRow, content: string): boolean {
  const linkedIn = !!stored.source_url && LINKEDIN_JOB_URL.test(stored.source_url);
  if (linkedIn && holdsLinkedInSurroundings(content)) return false;
  if (stored.recapture_needed_at !== null || postingContentProblem(stored.content) !== null) return true;
  return linkedIn && holdsLinkedInSurroundings(stored.content);
}

export interface JobOffersOptions {
  /** Queues the fetch of the logo of a saved Job Offer's site, by its source URL (ADR-0126, #1269). */
  queueLogo?: LogoQueue;
}

export function createJobOffers(database: Pool, { queueLogo }: JobOffersOptions = {}): JobOffers {
  /** The summaries being read now, by Job Offer id: a second call waits for the first one's. */
  const summarizingNow = new Map<string, Promise<JobOffer | null>>();

  async function readRow(id: string): Promise<ReadRow | undefined> {
    const { rows } = await database.query<ReadRow>(`SELECT ${COLUMNS}, text_read_at, summary_read_at, sector_read_at, provenance FROM job_offer WHERE id = $1`, [id]);
    return rows[0];
  }

  /**
   * Stores what `read` finds in the Job Offer's text: the fields it lacks (never replacing one stated)
   * and its summary (unless it has one), and that its text was read, for both; that reading's Provenance after the stored one.
   */
  async function storeRead(row: ReadRow, read: (jobOffer: JobOffer) => Promise<TextReading>): Promise<JobOffer | null> {
    // Each field is checked as a captured posting's is: one that fails is left out, the rest kept.
    const found = await read(jobOfferFrom(row));
    const valid: Record<string, unknown> = {};
    for (const name of FILLABLE) {
      const field = fillableSchema.shape[name].safeParse(found[name]);
      if (field.success && field.data !== undefined) valid[name] = field.data;
    }
    const fields = valid as FieldsFromText;
    const summary = summarySchema.safeParse(found.summary);
    const sector = sectorSchema.safeParse(found.sector);
    const subsector = sectorSchema.safeParse(found.subsector);
    const updated = await database.query<JobOfferRow>(
      `UPDATE job_offer SET
         employer = COALESCE(employer, $2),
         location = COALESCE(location, $3),
         contract_type = COALESCE(contract_type, $4),
         remote_work = COALESCE(remote_work, $5),
         salary_min = CASE WHEN salary_min IS NULL AND salary_max IS NULL THEN $6 ELSE salary_min END,
         salary_max = CASE WHEN salary_min IS NULL AND salary_max IS NULL THEN $7 ELSE salary_max END,
         skills = CASE WHEN COALESCE(cardinality(skills), 0) = 0 THEN $8 ELSE skills END,
         required_experience_years = COALESCE(required_experience_years, $9),
         summary = COALESCE(summary, $10),
         sector = COALESCE(sector, $11),
         subsector = CASE WHEN sector IS NULL THEN $12 ELSE subsector END,
         text_read_at = now(),
         summary_read_at = now(),
         sector_read_at = now(),
         provenance = COALESCE($13::jsonb, provenance)
       WHERE id = $1
       RETURNING ${COLUMNS}`,
      [
        row.id,
        fields.employer ?? null,
        fields.location ?? null,
        fields.contractType ?? null,
        fields.remoteWork ?? null,
        fields.salary?.min ?? null,
        fields.salary?.max ?? null,
        fields.skills?.length ? fields.skills : null,
        fields.requiredExperienceYears ?? null,
        (summary.success && summary.data) || null,
        (sector.success && sector.data) || null,
        (sector.success && sector.data && subsector.success && subsector.data) || null,
        storable(joinProvenance(readProvenance(row.provenance), readProvenance(found.provenance)) ?? undefined),
      ],
    );
    return updated.rows[0] ? jobOfferFrom(updated.rows[0]) : null;
  }

  /** A Capture, its every statement on `db`: the pool, or the transaction an Extension Event is written on with it (#924). */
  async function captureOn(db: Queryable, input: unknown, capturedBy: Captor, trusted: TrustedFacts): Promise<CaptureJobOfferResult> {
    const parsed = inputSchema.safeParse(input, { reportInput: true });
    if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
    const offer = parsed.data;
    // Never a whole page's text, whatever captured it (#1303): refused, never cut, and logged by its site alone.
    const problem = postingContentProblem(offer.content);
    if (problem) {
      console.warn(`[job-offers] capture refused (${problem}) from ${offer.source.url ? siteName(offer.source.url) : "no address"}`);
      return { ok: false, errors: [{ field: "content", code: problem === "too_long" ? "too_long" : "invalid" }] };
    }
    let postedAt: Date | undefined;
    if (trusted.postedAt !== undefined) {
      const stated = postedAtSchema.safeParse(trusted.postedAt);
      if (!stated.success) return { ok: false, errors: [{ field: "postedAt", code: "invalid" }] };
      postedAt = stated.data;
    }
    // Read by the same AI as the summary: kept when of the right shape, left out otherwise.
    const sectorRead = sectorSchema.safeParse(trusted.sector);
    const sector = (sectorRead.success && sectorRead.data) || undefined;
    const subsectorRead = sectorSchema.safeParse(trusted.subsector);
    const subsector = (subsectorRead.success && subsectorRead.data) || undefined;
    let summary: string | undefined;
    if (trusted.summary !== undefined) {
      const stated = summarySchema.safeParse(trusted.summary);
      // A summary of the wrong shape is left out: the posting is still worth keeping, and gets one later.
      if (stated.success) summary = stated.data;
    }
    const url = offer.source.url;
    const keys = [url ? urlKey(url) : null, contentFingerprint(offer.content)];
    // Deduplicated within its visibility only: shared with shared, private with the same Candidate's private.
    const privateTo = trusted.privateTo ?? null;
    // At a Job board alias (ADR-0136, #1319), with no shared Job Offer at that very address: the Job Offer found at the
    // employer's, as it is. The text captured on the job board's page replaces nothing, and makes no second Job Offer.
    if (keys[0] !== null && privateTo === null) {
      const aliased = await db.query<JobOfferRow>(
        `SELECT ${COLUMNS} FROM job_offer WHERE id = ${ALIASED("$1")} AND private_to_candidate_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM job_offer own WHERE own.url_key = $1 AND own.private_to_candidate_id IS NULL)`,
        [keys[0]],
      );
      if (aliased.rows[0]) {
        if (capturedBy === "candidate") await db.query(`UPDATE job_offer SET guest_expires_at = NULL WHERE id = $1 AND guest_expires_at IS NOT NULL`, [aliased.rows[0].id]);
        return { ok: true, jobOffer: jobOfferFrom(aliased.rows[0]), created: false };
      }
    }
    const employerDomain = trusted.employerUrl ? officialDomainIn(trusted.employerUrl) : null;

    const { rows } = await db.query<JobOfferRow>(
      `INSERT INTO job_offer (url_key, content_fingerprint, source_url, source_name, title, content, employer, location,
                              contract_type, remote_work, salary_min, salary_max, skills, required_experience_years,
                              posted_at, guest_expires_at, summary, summary_read_at, sector, subsector, sector_read_at, provenance, spontaneous,
                              private_to_candidate_id, employer_domain)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
               CASE WHEN $16 = 'guest' THEN ${GUEST_EXPIRY_SQL} END,
               $17::text, CASE WHEN $17::text IS NOT NULL THEN now() END,
               $18::text, $19::text, CASE WHEN $17::text IS NOT NULL THEN now() END, $20::jsonb, $21, $22, $23)
       ON CONFLICT DO NOTHING
       RETURNING ${COLUMNS}`,
      [
        ...keys,
        url ?? null,
        offer.source.name ?? (url ? siteName(url) : null),
        offer.title,
        offer.content,
        offer.employer ?? null,
        offer.location ?? null,
        offer.contractType ?? null,
        offer.remoteWork ?? null,
        offer.salary?.min ?? null,
        offer.salary?.max ?? null,
        offer.skills ?? null,
        offer.requiredExperienceYears ?? null,
        postedAt ?? null,
        capturedBy,
        summary ?? null,
        sector ?? null,
        (sector && subsector) ?? null,
        storable(trusted.provenance),
        trusted.spontaneous === true,
        privateTo,
        employerDomain,
      ],
    );
    if (rows[0]) return { ok: true, jobOffer: jobOfferFrom(rows[0]), created: true };

    // Already captured: the same URL first, else the same text.
    const existing = await db.query<JobOfferRow>(
      `SELECT ${COLUMNS} FROM job_offer
        WHERE (url_key = $1 OR content_fingerprint = $2) AND private_to_candidate_id IS NOT DISTINCT FROM $3::text
        ORDER BY (url_key IS NOT DISTINCT FROM $1) DESC, created_at
        LIMIT 1`,
      [...keys, privateTo],
    );
    const row = existing.rows[0]!;
    // Captured with what the site shows around the posting (#1210, #1303), or marked to recapture (#1224, #1303): its text
    // becomes the posting's alone, and what an AI read from the old one (skills, years, summary) is read again. When another
    // Job Offer already has that text, it keeps a fingerprint of its own (`ownFingerprint`): its URL still finds it.
    if (keys[0] !== null && storedTextToReplace(row, offer.content)) {
      const replaced = await db.query<JobOfferRow>(
        `UPDATE job_offer SET content = $2,
                content_fingerprint = CASE WHEN EXISTS (
                    SELECT 1 FROM job_offer other WHERE other.content_fingerprint = $3 AND other.id <> job_offer.id
                       AND COALESCE(other.private_to_candidate_id, '') = COALESCE(job_offer.private_to_candidate_id, ''))
                  THEN $5 ELSE $3 END,
                skills = NULL, required_experience_years = NULL,
                text_read_at = NULL, text_read_queued_at = NULL, summary = NULL, summary_read_at = NULL, recapture_needed_at = NULL
          WHERE id = $1 AND url_key = $4
          RETURNING ${COLUMNS}`,
        [row.id, offer.content, keys[1], keys[0], ownFingerprint(row.id)],
      );
      if (replaced.rows[0]) Object.assign(row, replaced.rows[0]);
    }
    if (capturedBy === "candidate") {
      await db.query(`UPDATE job_offer SET guest_expires_at = NULL WHERE id = $1 AND guest_expires_at IS NOT NULL`, [row.id]);
    }
    if (employerDomain) await db.query(`UPDATE job_offer SET employer_domain = $2 WHERE id = $1 AND employer_domain IS NULL`, [row.id, employerDomain]);
    // Captured again from its own source page: that page publishes it, so it is not expired,
    // and the gone checks so far no longer count (as after a live re-check).
    if (keys[0] !== null) {
      const revived = await db.query(
        `UPDATE job_offer SET expired_at = NULL, gone_checks = 0
          WHERE id = $1 AND url_key = $2 AND (expired_at IS NOT NULL OR gone_checks > 0)`,
        [row.id, keys[0]],
      );
      if (revived.rowCount) row.expired_at = null;
    }
    // Stored without a summary: the one just read is kept, with how it was read when the offer has no Provenance yet.
    if (summary !== undefined && row.summary === null) {
      await db.query(
        `UPDATE job_offer SET summary = $2, summary_read_at = now(),
                sector = COALESCE(sector, $3), subsector = CASE WHEN sector IS NULL THEN $4 ELSE subsector END, sector_read_at = now(),
                provenance = COALESCE(provenance, $5::jsonb)
          WHERE id = $1 AND summary IS NULL`,
        [row.id, summary, sector ?? null, (sector && subsector) ?? null, storable(trusted.provenance)],
      );
      row.summary = summary;
      if (row.sector === null && sector) {
        row.sector = sector;
        row.subsector = subsector ?? null;
      }
    }
    return { ok: true, jobOffer: jobOfferFrom(row), created: false };
  }

  return {
    async capture(input, capturedBy = "candidate", trusted = {}, { extension } = {}) {
      const captured = extension
        ? await inTransaction(database, async (client) => {
            const done = await captureOn(client, input, capturedBy, trusted);
            if (done.ok) await recordExtensionAction(client, extension, "capture", { type: "job_offer", id: done.jobOffer.id });
            return done;
          })
        : await captureOn(database, input, capturedBy, trusted);
      // Its site's logo, once the Job Offer is saved: never when a page is viewed (ADR-0126).
      if (captured.ok && captured.jobOffer.source.url) await queueLogo?.(captured.jobOffer.source.url);
      return captured;
    },

    async keepForCandidate(id, candidateId) {
      if (!UUID.test(id)) return null;
      const { rows } = await database.query<JobOfferRow>(
        `UPDATE job_offer SET guest_expires_at = NULL WHERE id = $1 AND ${visibleTo("$2")} RETURNING ${COLUMNS}`,
        [id, candidateId],
      );
      return rows[0] ? jobOfferFrom(rows[0]) : null;
    },

    async get(id, candidateId = null) {
      if (!UUID.test(id)) return null;
      const { rows } = await database.query<JobOfferRow & { job_board_alias: JobBoardAlias | null }>(
        `SELECT ${COLUMNS}, ${JOB_BOARD_ALIAS} FROM job_offer WHERE id = $1 AND ${visibleTo("$2")}`,
        [id, candidateId],
      );
      const row = rows[0];
      if (!row) return null;
      const jobOffer = jobOfferFrom(row);
      if (row.job_board_alias) jobOffer.jobBoardAlias = row.job_board_alias;
      return jobOffer;
    },

    async keepJobBoardAlias(id, url, foundBy, via) {
      if (!UUID.test(id) || !URL.canParse(url) || !EMPLOYER_LOOKUP_FINDERS.includes(foundBy) || (via !== undefined && !EMPLOYER_LOOKUP_VIAS.includes(via))) return;
      await database.query(
        `INSERT INTO job_board_alias (url_key, url, job_offer_id, found_by, via)
         SELECT $1, $2, id, $4, $5 FROM job_offer WHERE id = $3 AND private_to_candidate_id IS NULL
         ON CONFLICT (url_key) DO NOTHING`,
        [urlKey(url), url, id, foundBy, via ?? null],
      );
    },

    async findBySourceUrl(url, candidateId = null) {
      if (!URL.canParse(url)) return null;
      const { rows } = await database.query<JobOfferRow>(
        `SELECT ${COLUMNS} FROM job_offer WHERE (url_key = $1 OR id = ${ALIASED("$1")}) AND ${visibleTo("$2")}
          ORDER BY private_to_candidate_id IS NULL, url_key IS NOT DISTINCT FROM $1 DESC, created_at LIMIT 1`,
        [urlKey(url), candidateId],
      );
      return rows[0] ? jobOfferFrom(rows[0]) : null;
    },

    async fillFromText(id, read) {
      if (!UUID.test(id)) return null;
      const row = await readRow(id);
      if (!row) return null;
      if (row.text_read_at !== null) return jobOfferFrom(row);
      return storeRead(row, read);
    },

    async summarize(id, read) {
      if (!UUID.test(id)) return null;
      let summarizing = summarizingNow.get(id);
      if (!summarizing) {
        summarizing = (async () => {
          const row = await readRow(id);
          if (!row) return null;
          // Read once: the summary, and the sector added since (an offer read before has none yet).
          if ((row.summary !== null || row.summary_read_at !== null) && row.sector_read_at !== null) return jobOfferFrom(row);
          return storeRead(row, read);
        })().finally(() => summarizingNow.delete(id));
        summarizingNow.set(id, summarizing);
      }
      return summarizing;
    },

    async provenance(id) {
      if (!UUID.test(id)) return null;
      const { rows } = await database.query<{ provenance: unknown }>(`SELECT provenance FROM job_offer WHERE id = $1`, [id]);
      return readProvenance(rows[0]?.provenance);
    },

    async provenances(ids) {
      const valid = ids.filter((id) => UUID.test(id));
      const { rows } = valid.length
        ? await database.query<{ id: string; provenance: unknown }>(`SELECT id, provenance FROM job_offer WHERE id = ANY($1::uuid[])`, [valid])
        : { rows: [] };
      const stored = new Map(rows.map((row) => [row.id, readProvenance(row.provenance)]));
      return new Map(ids.map((id) => [id, stored.get(id) ?? null]));
    },
  };
}

/** A Job Offer private to a Candidate, as their Data export holds it: when it was stored, too. */
export type ExportedPrivateJobOffer = JobOffer & { createdAt: Date };

/** The Job Offers private to the Candidate (ADR-0049), newest first: what their Data export holds of them. */
export async function privateJobOffersOf(database: Pool, candidateId: string): Promise<ExportedPrivateJobOffer[]> {
  const { rows } = await database.query<JobOfferRow & { created_at: Date }>(
    `SELECT ${COLUMNS}, created_at FROM job_offer WHERE private_to_candidate_id = $1 ORDER BY created_at DESC, id`,
    [candidateId],
  );
  return rows.map((row) => ({ ...jobOfferFrom(row), createdAt: row.created_at }));
}

/** Creates or upgrades the Job Offer table. Safe to run repeatedly. */
export async function migrateJobOffers(database: Pool): Promise<void> {
  // A Capture from the extension writes its Extension Event (#924).
  await migrateExtensionEvents(database);
  await database.query(`
    CREATE TABLE IF NOT EXISTS job_offer (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      url_key text,
      content_fingerprint text NOT NULL,
      source_url text,
      source_name text,
      title text NOT NULL,
      content text NOT NULL,
      employer text,
      location text,
      contract_type text,
      remote_work text,
      salary_min integer,
      salary_max integer,
      skills text[],
      required_experience_years integer,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    -- A Spontaneous Application's Job Offer (#409): no posting, never offered in a Job Digest.
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS spontaneous boolean NOT NULL DEFAULT false;
    -- Set while only Guests have captured the posting: when to forget it (ADR-0003).
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS guest_expires_at timestamptz;
    CREATE INDEX IF NOT EXISTS job_offer_guest_expires_at ON job_offer (guest_expires_at) WHERE guest_expires_at IS NOT NULL;
    -- Source re-checks (Expired Job Offers): when the source was last read, and when it was found no longer publishing the posting.
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS source_checked_at timestamptz;
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS expired_at timestamptz;
    -- Gone checks in a row: GONE_CHECKS_TO_EXPIRE of them make it expired, a live check resets it.
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS gone_checks integer NOT NULL DEFAULT 0;
    -- When the source first published the posting, when it states it in a form we trust (e.g. an ATS's API).
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS posted_at timestamptz;
    -- When an AI read the posting's text for the fields its structured data lacks (fillFromText): done once.
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS text_read_at timestamptz;
    -- When a page showing it queued the worker's reading of its text (#1382, ./text-reading): queued once.
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS text_read_queued_at timestamptz;
    -- The Job Offer Summary an AI wrote from the posting's text, and when that text was read for it: done once.
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS summary text;
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS summary_read_at timestamptz;
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS sector text;
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS subsector text;
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS sector_read_at timestamptz;
    -- Its Provenance (ADR-0034): how it was obtained and its summary written, never a Candidate; null: « modèle non enregistré ».
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS provenance jsonb;
    -- The Candidate it is private to (ADR-0049), deleted with them; null: shared.
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS private_to_candidate_id text REFERENCES candidate (id) ON DELETE CASCADE;
    -- Set when the purge of LinkedIn's surroundings (#1224) emptied its text, which said nothing else: its next Capture gives it back.
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS recapture_needed_at timestamptz;
    -- One posting per visibility: a private Job Offer is never merged with a shared one or another Candidate's.
    CREATE UNIQUE INDEX IF NOT EXISTS job_offer_url_key_per_visibility ON job_offer (url_key, COALESCE(private_to_candidate_id, ''));
    CREATE UNIQUE INDEX IF NOT EXISTS job_offer_content_fingerprint_per_visibility ON job_offer (content_fingerprint, COALESCE(private_to_candidate_id, ''));
    ALTER TABLE job_offer DROP CONSTRAINT IF EXISTS job_offer_url_key_key;
    ALTER TABLE job_offer DROP CONSTRAINT IF EXISTS job_offer_content_fingerprint_key;
    CREATE INDEX IF NOT EXISTS job_offer_private_to_candidate_id ON job_offer (private_to_candidate_id) WHERE private_to_candidate_id IS NOT NULL;
    -- The domain of the company URL its job board's feed gave (ADR-0126, #1263): its employer's domain when no company gives one.
    ALTER TABLE job_offer ADD COLUMN IF NOT EXISTS employer_domain text;
    -- Its Job board aliases (ADR-0136): the job board's link of an alert whose offer an Employer lookup found at its
    -- employer's (or the recruiting firm's), by its url_key; gone with the Job Offer. A shared Job Offer's only.
    CREATE TABLE IF NOT EXISTS job_board_alias (
      url_key text PRIMARY KEY,
      url text NOT NULL,
      job_offer_id uuid NOT NULL REFERENCES job_offer (id) ON DELETE CASCADE,
      found_by text NOT NULL CHECK (found_by IN (${EMPLOYER_LOOKUP_FINDERS.map((finder) => `'${finder}'`).join(", ")})),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS job_board_alias_job_offer ON job_board_alias (job_offer_id);
    -- How the lookup found it when not on a Careers site already known (#1348): none for an alias kept before.
    ALTER TABLE job_board_alias ADD COLUMN IF NOT EXISTS via text CHECK (via IN (${EMPLOYER_LOOKUP_VIAS.map((via) => `'${via}'`).join(", ")}));
  `);
}
