/**
 * Reading a company's Careers site (CONTEXT.md, ADR-0046): what the Target Companies' visit in Job discovery (#406)
 * and the Employer lookup of Email intake (ADR-0136) share.
 *
 *   const board = await careersSiteBoard(site, { atsApis, fetchJson, fetchFeed, now, maxAgeDays, step });
 *   // { read: "board", tool, postings } | { read: "refused", tool, reason } | { read: "page", tool }
 *   const postings = await careersPagePostings(site, { fetcher, ai, step }); // Employer lookup: the page as a listing page
 *   await careersPagePostings(`https://${domain}/`, { ..., home: true });     // its home page's careers page
 *   await careersPostingAt(postingUrl, { fetcher, ai, step });              // one posting page: the posting, or null
 *   await completedPosting(posting, ai); // the one kept: what its JSON-LD or ATS does not state, read by the AI (#1357)
 *
 * A board on Greenhouse, Lever, Ashby or Teamtailor is read through that ATS's public API (ats.ts), while the ATS APIs source
 * is on: every open posting of the employer's own board, never a list of an ATS's employers. When the site is no such
 * board, or its API could not be read (down, too large, kept out by robots.txt), its page is read instead, as a listing
 * page: Job discovery reads it with its own reader, within its budget; the Employer lookup with `careersPagePostings`.
 * The board's API showing an anti-bot check, or saying the board is gone, ends there (ADR-0002).
 *
 * Every page and API is read politely, by the caller's fetcher: robots.txt, giving up at bot protection or a sign-in.
 */
import { readJobPage, type AiLayer, type StepTool } from "@jobhub/ai";
import type { JobOfferDetails } from "@jobhub/shared";
import { countJobPostings, htmlToText, jobPostingLocations, jobPostingValidThrough, metaRobots, pageReadTool, readJobPosting, statedJobTitle, type createPoliteFetcher, type FeedResult, type JsonResult, type RefusalReason } from "@jobhub/shared/page-reading";
import { atsBoardToolOf, readAtsBoard } from "./job-discovery/ats";
import { listingPageLinks } from "./job-discovery/listing-page";
import { completeOfferFields } from "./offer-fields";

/** One posting read on a Careers site: its own address, and what it states. */
export interface CareersSitePosting {
  url: string;
  details: JobOfferDetails;
  /** Its page had no JobPosting: its details are the AI's reading of its text, which `completedPosting` does not read again. */
  readByAi?: true;
  /**
   * Every place its JobPosting states, when it states more than one (#1360): `details.location` keeps the first, as a
   * Job Offer keeps one place; the Employer lookup's matching compares the email's place to each.
   */
  locations?: string[];
}

/** An ATS whose board's API is read (a Tool). */
export type AtsBoardTool = NonNullable<ReturnType<typeof atsBoardToolOf>>;

/** Runs one step of the reading, as the caller records it (a Provenance step). */
export type ReadingStep = <T>(tool: StepTool, work: () => Promise<T>) => Promise<T>;

export type CareersSiteBoard =
  /** The board's open postings, through its ATS's API (those closed or older than the posting age rule left out). */
  | { read: "board"; tool: AtsBoardTool; postings: CareersSitePosting[] }
  /** The board's API says it is gone, or shows an anti-bot check: nothing more is read. */
  | { read: "refused"; tool: AtsBoardTool; reason: "gone" | Extract<RefusalReason, "bot_protection"> }
  /** No board (or the ATS APIs source off; `tool` null), or its API could not be read (`tool` set): its page is to be read. */
  | { read: "page"; tool: AtsBoardTool | null };

export interface CareersSiteBoardOptions {
  /** Whether the ATS APIs source is on (Back Office): off, a board is read as a page. */
  atsApis: boolean;
  /** Reads an API URL, politely. */
  fetchJson: (url: string) => Promise<JsonResult>;
  /** Reads a feed URL, politely: a Teamtailor careers site's. Without it, such a site is read as a page. */
  fetchFeed?: (url: string) => Promise<FeedResult>;
  now: Date;
  /** The oldest a posting may be, in days. */
  maxAgeDays?: number;
  step: ReadingStep;
}

/** A Careers site's board read through its ATS's API, or what to read instead (see above). */
export async function careersSiteBoard(site: string, options: CareersSiteBoardOptions): Promise<CareersSiteBoard> {
  const tool = options.atsApis ? atsBoardToolOf(site) : null;
  if (!tool) return { read: "page", tool: null };
  const answer = await options.step(tool, () => readAtsBoard(site, { fetchJson: options.fetchJson, ...(options.fetchFeed ? { fetchFeed: options.fetchFeed } : {}), now: options.now, ...(options.maxAgeDays ? { maxAgeDays: options.maxAgeDays } : {}) }));
  if (!answer) return { read: "page", tool };
  if (!answer.ok) return { read: "refused", tool, reason: answer.reason };
  return { read: "board", tool, postings: answer.postings };
}

/**
 * A Careers page that was not read: `retryable` when a later try may read it (the site did not answer, or timed out),
 * not when it refused (robots, bot protection, a sign-in, gone).
 */
export class CareersPageUnread extends Error {
  constructor(
    readonly url: string,
    readonly reason: RefusalReason,
  ) {
    super(`Careers page unread: ${reason}`);
    this.name = "CareersPageUnread";
  }
  get retryable(): boolean {
    return this.reason === "unreachable";
  }
}

export interface CareersPageOptions {
  fetcher: Pick<ReturnType<typeof createPoliteFetcher>, "page">;
  /** Reads a posting page without JSON-LD (`read_job_page`), naming no Candidate. */
  ai: AiLayer;
  step: ReadingStep;
  /**
   * `site` is the company's home page (its Official domain): its careers page is the one it links to on its own site
   * (« Carrières », « Nous rejoindre », « Recrutement », « Jobs »), when it is no listing page itself. Never guessed.
   */
  home?: boolean;
  /** When the reading is made: a posting whose JobPosting's `validThrough` is already past is not kept (#1360). */
  now?: Date;
}

/** A link to a careers page, by its words or its address. */
const CAREERS_LINK = /carri[eè]res?|careers?|recrut|rejoindre|join[- ]us|nous[- ]rejoindre|emplois?|jobs?|offres?/i;

/** The careers page a home page links to on its own site: the first link whose address or words name one; null for none. */
export function careersPageLinkOf(page: { url: string; html: string }): string | null {
  const from = new URL(page.url);
  const site = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, "");
  for (const match of page.html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[1]!);
    const value = href?.[1] ?? href?.[2] ?? href?.[3];
    if (!value || !URL.canParse(value.trim(), page.url)) continue;
    const url = new URL(value.trim(), from);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || site(url) !== site(from) || url.pathname === from.pathname) continue;
    const words = htmlToText(match[2]!);
    if (CAREERS_LINK.test(url.pathname) || CAREERS_LINK.test(words)) {
      url.hash = "";
      return String(url);
    }
  }
  return null;
}

/**
 * The postings a Careers page shows, for the Employer lookup: the page's own posting when it describes one (its
 * JobPosting, else the AI reading of a page holding at most one), else the postings it links to as a listing page
 * (listing-page.ts: at most MAX_FOLLOWED_LINKS, on its own site), each read the same way. A page or posting that does
 * not answer throws CareersPageUnread (retryable). The Careers page itself (or the careers page a home page links to)
 * refusing (robots, its site's terms, bot protection, a sign-in) or gone throws CareersPageUnread too, not retryable:
 * the Employer lookup drills down past that site (#1322); a posting page that refuses gives nothing.
 */
export async function careersPagePostings(site: string, options: CareersPageOptions): Promise<CareersSitePosting[]> {
  let page = await readOrThrow(site, options);
  // A page stating its own posting (#1359) is that posting, whatever it links to.
  if (options.home && !readJobPosting(page.html) && listingPageLinks(page).length === 0) {
    // A home page: its careers page, when it links to one.
    const careers = careersPageLinkOf(page);
    if (!careers) return [];
    page = await readOrThrow(careers, options);
  }
  const links = listingPageLinks(page);
  if (links.length === 0) {
    const one = await posting(page, options);
    return one ? [one] : [];
  }
  const postings: CareersSitePosting[] = [];
  for (const link of links) {
    const linked = await read(link, options);
    const one = linked ? await posting(linked, options) : null;
    if (one) postings.push(one);
  }
  return postings;
}

/**
 * The posting one page of a Careers site describes, for the Employer lookup (a posting page its web search showed, #1317):
 * its JobPosting, else the AI reading of a page holding at most one; null when it refused or describes none. A page that
 * does not answer throws CareersPageUnread (retryable).
 */
export async function careersPostingAt(url: string, options: CareersPageOptions): Promise<CareersSitePosting | null> {
  const page = await read(url, options);
  return page ? posting(page, options) : null;
}

/** A page read politely, as a step; throws CareersPageUnread when it was not read, whatever the reason. */
async function readOrThrow(url: string, options: CareersPageOptions): Promise<{ url: string; html: string }> {
  const page = await options.step(pageReadTool(url), () => options.fetcher.page(url));
  if (page.ok === true) return page;
  throw new CareersPageUnread(url, page.ok === false ? page.reason : "unreachable");
}

/** A page read politely, as a step; null when it refused or is gone; throws when it did not answer. */
async function read(url: string, options: CareersPageOptions): Promise<{ url: string; html: string } | null> {
  try {
    return await readOrThrow(url, options);
  } catch (error) {
    if (error instanceof CareersPageUnread && !error.retryable) return null;
    throw error;
  }
}

/**
 * The one posting a page describes: its JobPosting, else the AI's reading of a page holding at most one; null for none,
 * and for one its JobPosting says is no longer valid (`validThrough` before `now`, #1360): an expired posting is none.
 */
async function posting(page: { url: string; html: string }, options: CareersPageOptions): Promise<CareersSitePosting | null> {
  if (metaRobots(page.html).some((value) => /\b(noindex|none)\b/.test(value))) return null;
  if (options.now) {
    const validThrough = jobPostingValidThrough(page.html);
    if (validThrough && validThrough < options.now) return null;
  }
  const structured = readJobPosting(page.html);
  if (structured) {
    const locations = jobPostingLocations(page.html);
    return { url: page.url, details: structured, ...(locations.length > 1 ? { locations } : {}) };
  }
  if (countJobPostings(page.html) > 1) return null;
  const details = await readJobPage(options.ai, null, htmlToText(page.html), null, statedJobTitle(page.html));
  return details ? { url: page.url, details, readByAi: true } : null;
}

/**
 * The posting kept (the one the Employer lookup matched, one Job discovery captures), with the fields its JobPosting or
 * its ATS's API does not state (skills, years of experience, place, salary, contract type, remote work) read by the AI
 * from its text, by `ai` (#1357): what it states wins. One the AI read already, or stating them all, is given as is, with
 * no call. Only the kept one is read, never every posting of a board or a listing page. Never throws.
 */
export async function completedPosting<P extends CareersSitePosting>(posting: P, ai: AiLayer): Promise<P> {
  if (posting.readByAi) return posting;
  const details = await completeOfferFields(ai, posting.details);
  return details === posting.details ? posting : { ...posting, details };
}
