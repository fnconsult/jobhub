/**
 * Repairing the Job Offers stored with HTML tags in clear in their text (#1353). Before #1353, a JobPosting whose
 * `description` was escaped HTML (`&lt;p&gt;…`) was read into a text holding its tags (`<p>…</p><br />…`); the
 * reading now gives its paragraphs (`htmlToText`). Run per environment by `npm run db:repair-job-offer-markup`
 * (docs/ops/job-offer-markup-repair.md), first as a dry run, `--apply` only with the product owner's go-ahead.
 *
 *  - Only a text that holds markup (`holdsMarkup`: a closing tag or a line break): a text that only speaks of angle
 *    brackets (« salaire < 50 k€ », « C++ ») is left as it is.
 *  - Its text alone is rewritten, read once more as the import now reads it: nothing else of the Job Offer changes
 *    (its title, its fields, its summary, its fingerprint), shared or private alike.
 *  - Idempotent: a text repaired holds no markup, and is left as it is when run again.
 *  - It prints Job Offer ids and lengths, never a text.
 */
import { holdsMarkup, htmlToText } from "@jobhub/shared/page-reading";
import type { Pool } from "pg";

export interface MarkupRepair {
  jobOfferId: string;
  charsBefore: number;
  charsAfter: number;
}

export interface MarkupRepairReport {
  /** The Job Offers whose text holds tags: listed in a dry run, rewritten when applied. */
  repairs: MarkupRepair[];
  applied: boolean;
}

/** The text a Job Offer's text is repaired to: read once more when it holds HTML tags in clear; null to leave it. */
export function repairedContent(content: string): string | null {
  if (!holdsMarkup(content)) return null;
  const repaired = htmlToText(content);
  return repaired && repaired !== content ? repaired : null;
}

/** Lists the Job Offers whose text holds HTML tags in clear; with `apply`, rewrites their text alone. */
export async function repairJobOfferMarkup(
  database: Pick<Pool, "query">,
  { apply, onProgress }: { apply: boolean; onProgress?: (line: string) => void },
): Promise<MarkupRepairReport> {
  // A first sieve in SQL (a closing tag or a line break), `holdsMarkup` deciding.
  const { rows } = await database.query<{ id: string; content: string }>(
    String.raw`SELECT id, content FROM job_offer WHERE content ~* '</[a-z]|<br' ORDER BY created_at, id`,
  );
  const report: MarkupRepairReport = { repairs: [], applied: apply };
  for (const row of rows) {
    const repaired = repairedContent(row.content);
    if (repaired === null) continue;
    const repair: MarkupRepair = { jobOfferId: row.id, charsBefore: row.content.length, charsAfter: repaired.length };
    if (apply) {
      // Only from the text read above: a Job Offer captured again meanwhile is left for the next run.
      const { rowCount } = await database.query("UPDATE job_offer SET content = $2 WHERE id = $1 AND content = $3", [row.id, repaired, row.content]);
      if (!rowCount) continue;
    }
    report.repairs.push(repair);
    onProgress?.(`${apply ? "réparé" : "à réparer"} ${row.id} : ${repair.charsBefore} → ${repair.charsAfter} caractères`);
  }
  return report;
}
