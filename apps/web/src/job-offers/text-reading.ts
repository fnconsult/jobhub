/**
 * Reading, once, the text of a stored Job Offer that lacks a required field (#1382), outside a Match Score's second
 * phase: what its text states (skills, years of experience, place, salary, contract type) is stored with it by
 * `fillFromText`, under the same « read once » mark (`text_read_at`), the reading a step of its Provenance. Only its
 * title and text are sent (the `offer_analysis` task): never a CV, never an identity.
 *
 *  - `queueTextReadings`: a page listing Job Offers (a Job Search's results) never calls the AI. It queues, for the
 *    worker, each one it shows that lacks a field and was never read, once (`text_read_queued_at`), in the name of the
 *    Candidate it shows them to.
 *  - `readQueuedText`: the worker's job reading one, in AI Usage under that Candidate.
 *  - `backfillJobOfferTexts`: the catch-up of the Job Offers stored before #1382 (docs/ops/job-offer-text-backfill.md),
 *    a dry run unless `apply`, in batches, under a cap on what its AI calls cost, in the name of no Candidate.
 */
import { readOfferFields, type AiLayer, type TaskInstructions } from "@jobhub/ai";
import type { JobOffer } from "@jobhub/shared";
import type { Pool } from "pg";
import type { JobOffers, TextReading } from "./index";
import { recordedReading } from "./summary-reading";

/**
 * Queue name: read a stored Job Offer's text for the fields it lacks. Data: { jobOfferId, candidateId }, queued by the
 * web app when it shows a Job Offer never read, once per Job Offer.
 */
export const JOB_OFFER_TEXT_READ_QUEUE = "job-offers.read-text";

/**
 * SQL: the job_offer row lacks a required field, the ones whose absence has a posting read (`lacksOfferFields` in the
 * worker): skills, years of experience, place, salary, contract type. Remote work alone does not count.
 */
export const LACKS_A_REQUIRED_FIELD = `(COALESCE(cardinality(skills), 0) = 0 OR required_experience_years IS NULL OR location IS NULL
  OR (salary_min IS NULL AND salary_max IS NULL) OR contract_type IS NULL)`;

/** SQL: never read, lacking a required field, published, shared and a posting: a Job Offer whose text is to be read. */
const TO_READ = `text_read_at IS NULL AND ${LACKS_A_REQUIRED_FIELD} AND expired_at IS NULL
  AND private_to_candidate_id IS NULL AND spontaneous = false`;

/**
 * The reading of a Job Offer's text on `ai`: its fields (and its summary and sector while the "job-offer-reading" task
 * Playbook is served, `reading`), with that reading's Provenance. `candidateId`: whose action it is in AI Usage, if anyone's.
 */
export function storedTextReader(ai: AiLayer, { candidateId, reading = null }: { candidateId: string | null; reading?: TaskInstructions | null }) {
  return (jobOffer: JobOffer): Promise<TextReading> => recordedReading(ai, jobOffer, (recorded) => readOfferFields(recorded, { candidateId, jobOffer, reading }));
}

/**
 * Queues the reading of each of `jobOffers` the Candidate is shown that is still to be read, unless queued already:
 * marked queued first, so a Job Offer is queued once, however often it is shown. Returns how many were queued; never
 * throws (a page is shown all the same).
 */
export async function queueTextReadings(
  database: Pick<Pool, "query">,
  queue: { send(name: string, data: object): Promise<void> },
  jobOffers: readonly Pick<JobOffer, "id">[],
  candidateId: string,
): Promise<number> {
  if (!jobOffers.length) return 0;
  try {
    const { rows } = await database.query<{ id: string }>(
      `UPDATE job_offer SET text_read_queued_at = now()
        WHERE id = ANY($1::uuid[]) AND text_read_queued_at IS NULL AND ${TO_READ}
        RETURNING id`,
      [jobOffers.map((jobOffer) => jobOffer.id)],
    );
    for (const { id } of rows) await queue.send(JOB_OFFER_TEXT_READ_QUEUE, { jobOfferId: id, candidateId });
    return rows.length;
  } catch (error) {
    console.warn("[job-offers] the reading of a Job Offer's text could not be queued:", error instanceof Error ? error.message : error);
    return 0;
  }
}

/**
 * The worker's job: reads the queued Job Offer's text, unless read since (`fillFromText` reads once). `false` when there
 * is no such Job Offer. What the AI throws is thrown: the Job Offer stays to be read.
 */
export async function readQueuedText(
  jobOffers: Pick<JobOffers, "fillFromText">,
  ai: AiLayer,
  { jobOfferId, candidateId, reading = null }: { jobOfferId: string; candidateId: string | null; reading?: TaskInstructions | null },
): Promise<boolean> {
  return (await jobOffers.fillFromText(jobOfferId, storedTextReader(ai, { candidateId, reading }))) !== null;
}

export interface TextBackfillReport {
  /** The Job Offers to read: listed in a dry run, read (or tried) when applied, the most recent first. */
  toRead: number;
  /** Read and stored (applied only). */
  read: number;
  /** Whose reading failed (applied only): left to be read. */
  failed: number;
  /** What the AI calls cost, in € (AI Usage's cost). */
  costEur: number;
  /** Stopped before the end: the cap on cost reached. */
  capped: boolean;
  applied: boolean;
}

/** The cap on what one catch-up's AI calls cost, in €, when none is given (docs/ops/job-offer-text-backfill.md). */
export const DEFAULT_BACKFILL_MAX_EUR = 5;

/**
 * Lists the Job Offers whose text is to be read (published, shared, never read, lacking a required field); with `apply`,
 * reads them on `ai`, the most recent first, `batchSize` at a time, until `maxEur` is spent. In the name of no Candidate.
 * Prints ids and counts, never a text. Idempotent: a Job Offer read is not listed again.
 */
export async function backfillJobOfferTexts(
  database: Pick<Pool, "query">,
  jobOffers: Pick<JobOffers, "fillFromText">,
  {
    apply,
    ai,
    reading = null,
    maxEur = DEFAULT_BACKFILL_MAX_EUR,
    batchSize = 20,
    onProgress,
  }: { apply: boolean; ai?: AiLayer; reading?: TaskInstructions | null; maxEur?: number; batchSize?: number; onProgress?: (line: string) => void },
): Promise<TextBackfillReport> {
  const { rows } = await database.query<{ id: string }>(`SELECT id FROM job_offer WHERE ${TO_READ} ORDER BY created_at DESC, id`);
  const report: TextBackfillReport = { toRead: rows.length, read: 0, failed: 0, costEur: 0, capped: false, applied: apply };
  if (!apply) {
    for (const { id } of rows) onProgress?.(`à lire ${id}`);
    return report;
  }
  if (!ai) throw new Error("--apply needs the AI layer");
  // What AI Usage records each call costs, spent against the cap.
  const costing: AiLayer = Object.assign(Object.create(ai) as AiLayer, {
    async generate(request: Parameters<AiLayer["generate"]>[0]) {
      const result = await ai.generate(request);
      report.costEur += result.costEur;
      return result;
    },
  });
  const read = storedTextReader(costing, { candidateId: null, reading });
  for (let start = 0; start < rows.length; start += batchSize) {
    for (const { id } of rows.slice(start, start + batchSize)) {
      if (report.costEur >= maxEur) {
        report.capped = true;
        onProgress?.(`plafond de ${maxEur} € atteint : arrêt, le reste au prochain passage`);
        return report;
      }
      try {
        await jobOffers.fillFromText(id, read);
        report.read++;
        onProgress?.(`lue ${id}`);
      } catch (error) {
        report.failed++;
        onProgress?.(`échec ${id} : ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    onProgress?.(`lot ${start / batchSize + 1} : ${report.read} lues, ${report.failed} échecs, ${report.costEur.toFixed(4)} €`);
  }
  return report;
}
