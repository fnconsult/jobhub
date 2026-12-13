/** Public alert links only: reuse discovery's polite reader and posting extractors. Never search for email text. */
import { readJobPage, type AiLayer } from "@jobhub/ai";
import { FORBIDDEN_SITES, type ExternalApiLog, type JobOfferDetails } from "@jobhub/shared";
import { countJobPostings, createPoliteFetcher, DEFAULT_USER_AGENT, htmlToText, jobPostingValidThrough, metaRobots, readJobPosting, realClock, recordingSiteFetch, statedJobTitle, type Clock } from "@jobhub/shared/page-reading";
import { completeOfferFields } from "../offer-fields";

/**
 * A public source that was not read. `retryable` when a later try may read it (the site did not answer, or timed out);
 * not when the site refused it (Forbidden site, robots, login wall, bot protection, gone), it is no job offer, or its
 * JobPosting's `validThrough` is past (`expired`, #1360).
 */
export class EmailSourceUnread extends Error {
  constructor(
    readonly reason: string,
    readonly retryable: boolean,
  ) {
    super(`Email source unread: ${reason}`);
    this.name = "EmailSourceUnread";
  }
}

/** Whether a failed source reading may succeed on the email's next try: any failure but a definite refusal. */
export function isRetryableSourceFailure(error: unknown): boolean {
  return error instanceof EmailSourceUnread ? error.retryable : true;
}

export function createEmailSourceReader(options: { fetch?: typeof globalThis.fetch; externalApis?: ExternalApiLog; forbiddenSites?: readonly string[]; clock?: Clock } = {}) {
  const fetch = options.fetch ?? globalThis.fetch;
  const reader = createPoliteFetcher({ fetch: options.externalApis ? recordingSiteFetch(fetch, options.externalApis) : fetch, userAgent: DEFAULT_USER_AGENT, forbiddenSites: options.forbiddenSites ?? FORBIDDEN_SITES, timeoutMs: 15_000, maxBytes: 3 * 1024 * 1024, clock: options.clock });
  return async (url: string, ai: AiLayer): Promise<{ url: string; details: JobOfferDetails }> => {
    const page = await reader.page(url);
    if (page.ok !== true) {
      // reader.page is called without a `known` lookup: a failure is the only other answer.
      const reason = page.ok === false ? page.reason : "unreachable";
      throw new EmailSourceUnread(reason, reason === "unreachable");
    }
    if (metaRobots(page.html).some((value) => /\b(noindex|none)\b/.test(value))) throw new EmailSourceUnread("robots", false);
    // A posting already past its JobPosting's `validThrough` is no offer to read (#1360): a definite answer, looked for at
    // its employer like any unread source, where an expired posting is not kept either.
    const validThrough = jobPostingValidThrough(page.html);
    if (validThrough && validThrough.getTime() < (options.clock ?? realClock).now()) throw new EmailSourceUnread("expired", false);
    const structured = readJobPosting(page.html);
    const details = structured ?? (countJobPostings(page.html) <= 1 ? await readJobPage(ai, null, htmlToText(page.html), null, statedJobTitle(page.html)) : null);
    if (!details) throw new EmailSourceUnread("not_a_job_offer", false);
    // Read only the public posting text. Existing structured fields remain authoritative; a failed AI step leaves them unknown.
    return { url: page.url, details: structured ? await completeOfferFields(ai, structured) : details };
  };
}
