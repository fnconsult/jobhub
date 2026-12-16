/**
 * Posting date (CONTEXT.md): when a Job Offer was first published, as its
 * source states it. Job discovery keeps a posting dated within the last
 * MAX_POSTING_AGE_DAYS, drops one dated longer ago, and keeps an undated one,
 * which ranks below a dated one with an equal Match Score.
 *
 *   const postedAt = believablePostingDate(parseStatedDate(jsonLd.datePosted), now);
 *   if (isPostingTooOld(postedAt, now)) skip("too_old");
 *   const shown = rankByMatchScore(scoredJobOffers);
 */

import { compareMatchScores, type MatchScore } from "./match-score";

/** A posting first published longer ago than this is dropped. */
export const MAX_POSTING_AGE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
/** The earliest Posting date taken seriously; the Job Offers store refuses earlier ones too. */
const EARLIEST = Date.UTC(2000, 0, 1);

/**
 * The instant a source states, in any of the forms sources use: epoch
 * milliseconds (Lever), an ISO 8601 date (UTC midnight) or date-time (UTC when
 * it has no offset: Brave; a space for its T is read too), an RFC 1123 date (Tavily), or a French day/month/year
 * date (UTC midnight: groupecreditagricole.jobs). Undefined otherwise.
 */
export function parseStatedDate(value: unknown): Date | undefined {
  let instant = NaN;
  if (typeof value === "number") instant = value;
  else if (typeof value === "string") {
    // « 2026-12-01 09:30:00 »: an ISO 8601 date-time some sites write with a space before its time (#1358).
    const text = value.trim().replace(/^(\d{4}-\d{2}-\d{2}) (?=\d{2}:\d{2})/, "$1T");
    const dayFirst = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    if (dayFirst) instant = utcDate(Number(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1]));
    else if (/^\d{4}-\d{2}-\d{2}$/.test(text)) instant = Date.parse(`${text}T00:00:00Z`);
    else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text)) instant = Date.parse(`${text}Z`);
    else if (/^\d{4}-\d{2}-\d{2}T/.test(text) || /^[A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}(:\d{2})? (GMT|UTC|[+-]\d{4})$/.test(text)) {
      instant = Date.parse(text);
    }
  }
  return Number.isFinite(instant) ? new Date(instant) : undefined;
}

/** UTC midnight of that day, or NaN when the day does not exist (31/02, a 19th month). */
function utcDate(year: number, month: number, day: number): number {
  const instant = Date.UTC(year, month - 1, day);
  const date = new Date(instant);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? instant : NaN;
}

/** The date, when it can be a Posting date at `now`: not before 2000, not in the future (a day of clock skew allowed). */
export function believablePostingDate(date: Date | undefined, now: Date): Date | undefined {
  if (!date || Number.isNaN(date.getTime())) return undefined;
  return date.getTime() >= EARLIEST && date.getTime() <= now.getTime() + DAY_MS ? date : undefined;
}

/**
 * Whether a posting first published at `postedAt` is more than `maxAgeDays` old at `now`: MAX_POSTING_AGE_DAYS by
 * default, else the web search's setting (#402). Undated: never.
 */
export function isPostingTooOld(postedAt: Date | undefined, now: Date, maxAgeDays: number = MAX_POSTING_AGE_DAYS): boolean {
  return postedAt !== undefined && now.getTime() - postedAt.getTime() > maxAgeDays * DAY_MS;
}

/** A Job Offer as Job Search results and Job Digests list it: with its Match Score. */
interface Ranked {
  jobOffer: { postedAt?: Date };
  matchScore: Pick<MatchScore, "score" | "breakdown">;
}

/**
 * The results, best Match Score first, an incomplete one after every reliable one whatever its figure (#1376,
 * `compareMatchScores`); at an equal Match Score, a Job Offer with a Posting date before an undated one. Otherwise in
 * the order given.
 */
export function rankByMatchScore<T extends Ranked>(results: readonly T[]): T[] {
  const undated = (result: T) => (result.jobOffer.postedAt ? 0 : 1);
  return [...results].sort((a, b) => compareMatchScores(a.matchScore, b.matchScore) || undated(a) - undated(b));
}
