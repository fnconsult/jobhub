/**
 * The purge of LinkedIn's surroundings from Job Offers already stored (#1224, product owner's decision of 2026-12-02).
 * Up to Extension Version 0.2.4, a Capture on LinkedIn read the whole pane: its hiring team, « Infos exclusives…
 * Généré par Bing », « À propos de l'entreprise », its employees' posts, people named (#1210). #1211 stopped it, and
 * replaces such a text at the posting's next Capture; this purge cleans the ones never captured again.
 * Run once per environment, first as a dry run (docs/ops/linkedin-job-offer-purge.md).
 *
 *  - Only Job Offers from LinkedIn (`linkedin.com/jobs/…`) whose text holds one of those blocks, read line by line
 *    (`holdsLinkedInSurroundings`): any other text, or one already purged, is left alone, so it is idempotent.
 *  - Cleaned: its top card and its description are kept, LinkedIn's blocks left out (`withoutLinkedInSurroundings`),
 *    and what an AI read from the old text (skills, years asked, summary) is set aside, to be read again from the
 *    clean one: when its Application is next opened (its summary and fields), or at its next Match Score; a Match
 *    Score is worked out each time it is shown.
 *  - To recapture: with no description worth reading once they are out, its text is emptied and it is marked
 *    `recapture_needed_at`. Its next Capture gives it back (`capture`).
 *  - Never an Application nor a Job Offer deleted. The report holds counts and ids, never text.
 *  - A text that changed between the read and the write is left for the next run.
 */
import type { Pool } from "pg";
import { contentFingerprint as fingerprint, ownFingerprint } from "./index";
import { holdsLinkedInSurroundings, withoutLinkedInSurroundings } from "./linkedin-surroundings";

export interface LinkedInPurgeReport {
  /** LinkedIn Job Offers looked at. */
  read: number;
  /** The ids of those whose text is cleaned (or would be, in a dry run). */
  cleaned: string[];
  /** The ids of those whose text is emptied and marked to recapture (or would be). */
  toRecapture: string[];
  /** Those whose text holds none of LinkedIn's blocks: left alone. */
  untouched: number;
  /** The ids of those whose text changed while the purge ran: left for the next run. */
  changedMeanwhile: string[];
  applied: boolean;
}

/**
 * Purges LinkedIn's surroundings from the stored Job Offers: lists what it would do unless `apply`. `onProgress` gets
 * one line per Job Offer touched, its id and outcome only.
 */
export async function purgeLinkedInSurroundings(
  database: Pool,
  { apply, onProgress = () => {} }: { apply: boolean; onProgress?: (line: string) => void },
): Promise<LinkedInPurgeReport> {
  const report: LinkedInPurgeReport = { read: 0, cleaned: [], toRecapture: [], untouched: 0, changedMeanwhile: [], applied: apply };
  const { rows } = await database.query<{ id: string; content: string; private_to_candidate_id: string | null }>(
    `SELECT id, content, private_to_candidate_id FROM job_offer
      WHERE source_url ~* '^https://([a-z]+\\.)?linkedin\\.com/jobs/' ORDER BY created_at, id`,
  );
  for (const row of rows) {
    report.read += 1;
    if (!holdsLinkedInSurroundings(row.content)) {
      report.untouched += 1;
      continue;
    }
    const purged = withoutLinkedInSurroundings(row.content);
    const outcome = "content" in purged ? "cleaned" : "toRecapture";
    if (apply) {
      // An emptied text, or a clean one another Job Offer of the same visibility already has, gets a fingerprint of its own:
      // it is never merged with another posting by its text (its URL still finds it).
      const content = "content" in purged ? purged.content : "";
      const updated = await database.query(
        `UPDATE job_offer SET content = $2,
                content_fingerprint = CASE WHEN $4::boolean AND NOT EXISTS (
                    SELECT 1 FROM job_offer other WHERE other.content_fingerprint = $3 AND other.id <> job_offer.id
                       AND COALESCE(other.private_to_candidate_id, '') = COALESCE(job_offer.private_to_candidate_id, ''))
                  THEN $3 ELSE $5 END,
                skills = NULL, required_experience_years = NULL, text_read_at = NULL, text_read_queued_at = NULL, summary = NULL, summary_read_at = NULL,
                recapture_needed_at = CASE WHEN $4::boolean THEN NULL ELSE now() END
          WHERE id = $1 AND content = $6`,
        [row.id, content, fingerprint(content), outcome === "cleaned", ownFingerprint(row.id), row.content],
      );
      if (updated.rowCount === 0) {
        report.changedMeanwhile.push(row.id);
        onProgress(`changé entre-temps ${row.id}`);
        continue;
      }
    }
    report[outcome].push(row.id);
    onProgress(`${outcome === "cleaned" ? (apply ? "nettoyée" : "à nettoyer") : "à recapturer"} ${row.id}`);
  }
  return report;
}
