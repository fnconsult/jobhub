/**
 * Reading a posting hosted by an applicant tracking system (Greenhouse, Lever,
 * Ashby, Teamtailor) through that ATS's public API instead of its HTML page: the
 * API states the posting date, whether the posting is still open and its deadline.
 *
 *   const reading = await readAtsPosting(url, { fetchJson, fetchFeed, now });
 *   // null: not an ATS posting URL, or its API could not be read: read the page as usual.
 *
 * Only the one posting the URL names is asked for, at the employer's own
 * board: never a list of boards, never another employer's postings.
 * Greenhouse, Lever and Ashby answer JSON; Teamtailor, the RSS feed of the
 * employer's careers site (`fetchFeed`: without it, a Teamtailor posting is read as a page).
 *
 * The contract type and salary are read where the ATS's public documentation names them: Lever's `categories.commitment`
 * and `salaryRange` (https://github.com/lever/postings-api). No such field is read from Greenhouse, Ashby or Teamtailor
 * until their documentation is checked (#1357): what a posting does not state is read by the AI from its text once it is
 * kept (`completedPosting`, careers-site-reading.ts).
 */
import { isPostingTooOld, MAX_POSTING_AGE_DAYS, type ContractType, type JobOfferDetails, type RemoteWork, type SalaryRange } from "@jobhub/shared";
import { decodeEntities, htmlToText, type FeedResult, type JsonResult, type RefusalReason } from "@jobhub/shared/page-reading";

export type { FeedResult, JsonResult } from "@jobhub/shared/page-reading";

export { MAX_POSTING_AGE_DAYS };

export type AtsReading =
  | { ok: true; details: JobOfferDetails }
  /**
   * `gone`: closed (no longer published, or past its deadline); `too_old`: published more than MAX_POSTING_AGE_DAYS ago;
   * `bot_protection`: the ATS answered with an anti-bot check, so its page is not read either (ADR-0002).
   */
  | { ok: false; reason: "gone" | "too_old" | Extract<RefusalReason, "bot_protection"> };

export interface AtsReadOptions {
  /** Reads an API URL (politely: robots.txt, site terms). */
  fetchJson: (url: string) => Promise<JsonResult>;
  /** Reads a feed URL (politely, as `fetchJson`): a Teamtailor careers site's. Without it, Teamtailor is not read through its feed. */
  fetchFeed?: (url: string) => Promise<FeedResult>;
  now: Date;
  /** The oldest a posting may be, in days (the web search's setting, #402). Default: MAX_POSTING_AGE_DAYS. */
  maxAgeDays?: number;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

/** An instant from epoch milliseconds or an ISO date; a date without a time means the end of that day (UTC). */
function date(value: unknown): Date | undefined {
  const dateOnly = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
  const instant =
    typeof value === "number" ? value : typeof value === "string" ? Date.parse(dateOnly ? `${value.trim()}T23:59:59.999Z` : value) : NaN;
  return Number.isFinite(instant) ? new Date(instant) : undefined;
}

/** What an ATS API says about a posting. */
interface AtsPosting {
  details: JobOfferDetails;
  /** When applications close, when the ATS states it. */
  closesAt?: Date;
}

/** One ATS: the API URL for a posting URL it hosts, and how to read the API's answer. */
interface Ats {
  /** The ATS as a Tool: a step of the Job Offer's Provenance. */
  tool: "greenhouse" | "lever" | "ashby" | "teamtailor";
  /** What its API answers: JSON (the default), or an RSS feed, whose XML `read` and `readBoard` are given as is. */
  format?: "feed";
  /** The API URL of the posting `url` names, or null when `url` is not one of its postings. */
  apiUrl(url: URL): string | null;
  /** The posting, or null when the answer does not hold it. */
  read(data: unknown, url: URL): AtsPosting | null;
  /** The company board a posting or board URL is on (its hosted page), or null when `url` is not on this ATS. */
  board(url: URL): string | null;
  /** The name the board `board` (as `board` gives it) bears: the company's, as the ATS spells it ("acme"). */
  boardName(board: URL): string;
  /** The API URL listing every posting of the board `board` (as `board` gives it). */
  boardApiUrl(board: URL): string;
  /** The postings of the API's answer for the board `board`, each at its own address, unlisted ones left out. */
  readBoard(data: unknown, board: URL): { url: string; posting: AtsPosting }[];
  /** Whether the answer may lack a posting still open (one page of a longer feed): one it lacks is then not said to be closed. */
  mayLack?(data: unknown): boolean;
  /**
   * Whether the answer cannot be read for `url` (a posting or a board): a feed whose items all link to another site
   * (a careers site moved to the employer's own domain). Its page is then read as any other, never said to be closed.
   */
  unreadable?(data: unknown, url: URL): boolean;
}

/** The first path segment of `url`: an ATS board's name ("acme" in jobs.lever.co/acme/…), or null. */
const boardName = (url: URL) => /^\/([^/?#]+)/.exec(url.pathname)?.[1] ?? null;
/** The name of a board whose address is its name's path (job-boards.greenhouse.io/acme). */
const pathBoardName = (board: URL) => boardName(board) ?? "";
/** Path segments that are an ATS's own pages, never a company's board. */
const NOT_BOARDS = new Set(["embed", "api", "v1", "v0", "jobs", "careers"]);

const greenhouse: Ats = {
  tool: "greenhouse",
  apiUrl(url) {
    if (!/^(job-)?boards\.greenhouse\.io$/i.test(url.hostname)) return null;
    const match = /^\/([^/]+)\/jobs\/(\d+)\/?$/.exec(url.pathname);
    if (!match) return null;
    return `https://boards-api.greenhouse.io/v1/boards/${match[1]}/jobs/${match[2]}`;
  },
  read(data) {
    if (!isObject(data)) return null;
    const title = str(data.title);
    const content = typeof data.content === "string" ? htmlToText(decodeEntities(data.content)) : "";
    if (!title || !content) return null;
    const details: JobOfferDetails = { title, content };
    const employer = str(data.company_name);
    if (employer) details.employer = employer;
    const location = isObject(data.location) ? str(data.location.name) : undefined;
    if (location) details.location = location;
    const postedAt = date(data.first_published);
    if (postedAt) details.postedAt = postedAt;
    return { details, closesAt: date(data.application_deadline) };
  },
  board(url) {
    const name = /^(job-)?boards\.greenhouse\.io$/i.test(url.hostname) ? boardName(url) : null;
    return name && !NOT_BOARDS.has(name.toLowerCase()) ? `https://job-boards.greenhouse.io/${name}` : null;
  },
  boardName: pathBoardName,
  boardApiUrl(board) {
    return `https://boards-api.greenhouse.io/v1/boards/${boardName(board)}/jobs?content=true`;
  },
  readBoard(data) {
    const jobs = isObject(data) && Array.isArray(data.jobs) ? data.jobs.filter(isObject) : [];
    return jobs.flatMap((job) => {
      const url = str(job.absolute_url);
      const posting = url && URL.canParse(url) ? greenhouse.read(job, new URL(url)) : null;
      return url && posting ? [{ url, posting }] : [];
    });
  },
};

/** How much remote work an ATS's workplace type means ("remote", "hybrid", "onsite", any case or spelling). */
function remoteWork(value: unknown): RemoteWork | undefined {
  const type = typeof value === "string" ? value.toLowerCase().replace(/[^a-z]/g, "") : "";
  if (type === "remote") return "full_remote";
  if (type === "hybrid") return "hybrid";
  if (type === "onsite") return "on_site";
  return undefined;
}

const PER_YEAR: Record<string, number> = { "per-year-salary": 1, "per-month-salary": 12 };

/** A Lever salary range, as a gross annual salary in euros; left out in another currency or per hour or day. */
function leverSalary(range: unknown): SalaryRange | undefined {
  if (!isObject(range) || range.currency !== "EUR") return undefined;
  const factor = PER_YEAR[String(range.interval)];
  if (!factor) return undefined;
  const salary: SalaryRange = {};
  if (typeof range.min === "number" && range.min > 0) salary.min = Math.round(range.min * factor);
  if (typeof range.max === "number" && range.max > 0) salary.max = Math.round(range.max * factor);
  return salary.min === undefined && salary.max === undefined ? undefined : salary;
}

/**
 * The contract type a Lever commitment names (`categories.commitment`, free text the employer sets: « CDI », « Permanent »,
 * « Fixed-term », « Freelance »…, https://github.com/lever/postings-api), read as a JobPosting's `employmentType` is;
 * none from a working time alone (« Full Time »), left to the AI reading of the kept posting's text (#1357).
 */
function leverContract(commitment: unknown): ContractType | undefined {
  const type = typeof commitment === "string" ? commitment.toLowerCase() : "";
  if (/\bcdi\b|(?<!non[- ]?)\bpermanent\b/.test(type)) return "cdi";
  if (/\bcdd\b|fixed[-_ ]?term/.test(type)) return "cdd";
  if (/freelance|contractor|ind[ée]pendant/.test(type)) return "freelance";
  if (/int[ée]rim/.test(type)) return "interim";
  return undefined;
}

const lever: Ats = {
  tool: "lever",
  apiUrl(url) {
    const host = /^jobs\.(eu\.)?lever\.co$/i.exec(url.hostname);
    if (!host) return null;
    const match = /^\/([^/]+)\/([0-9a-f-]{36})(\/apply)?\/?$/i.exec(url.pathname);
    if (!match) return null;
    return `https://api.${host[1] ?? ""}lever.co/v0/postings/${match[1]}/${match[2]}`;
  },
  read(data) {
    if (!isObject(data)) return null;
    const title = str(data.text);
    // The description, then each list under its heading, then the closing text.
    const lists = (Array.isArray(data.lists) ? data.lists : []).filter(isObject).map((list) =>
      [str(list.text), typeof list.content === "string" ? htmlToText(list.content) : undefined].filter(Boolean).join("\n\n"),
    );
    const content = [str(data.descriptionPlain), ...lists, str(data.additionalPlain)].filter(Boolean).join("\n\n");
    if (!title || !content) return null;
    const details: JobOfferDetails = { title, content };
    const location = isObject(data.categories) ? str(data.categories.location) : undefined;
    if (location) details.location = location;
    const contract = isObject(data.categories) ? leverContract(data.categories.commitment) : undefined;
    if (contract) details.contractType = contract;
    const remote = remoteWork(data.workplaceType);
    if (remote) details.remoteWork = remote;
    const salary = leverSalary(data.salaryRange);
    if (salary) details.salary = salary;
    const postedAt = date(data.createdAt);
    if (postedAt) details.postedAt = postedAt;
    return { details };
  },
  board(url) {
    const host = /^jobs\.(eu\.)?lever\.co$/i.exec(url.hostname);
    const name = host ? boardName(url) : null;
    return name && !NOT_BOARDS.has(name.toLowerCase()) ? `https://jobs.${host![1] ?? ""}lever.co/${name}` : null;
  },
  boardName: pathBoardName,
  boardApiUrl(board) {
    const eu = /^jobs\.eu\./i.test(board.hostname) ? "eu." : "";
    return `https://api.${eu}lever.co/v0/postings/${boardName(board)}?mode=json`;
  },
  readBoard(data) {
    const postings = Array.isArray(data) ? data.filter(isObject) : [];
    return postings.flatMap((item) => {
      const url = str(item.hostedUrl);
      const posting = url && URL.canParse(url) ? lever.read(item, new URL(url)) : null;
      return url && posting ? [{ url, posting }] : [];
    });
  },
};

/**
 * Ashby documents no single-posting endpoint: the employer's own job board is
 * read and the posting picked from it by id. Absent from it means closed.
 */
const ashby: Ats = {
  tool: "ashby",
  apiUrl(url) {
    if (url.hostname.toLowerCase() !== "jobs.ashbyhq.com") return null;
    const match = /^\/([^/]+)\/([0-9a-f-]{36})(\/application)?\/?$/i.exec(url.pathname);
    if (!match) return null;
    return `https://api.ashbyhq.com/posting-api/job-board/${match[1]}`;
  },
  read(data, url) {
    const id = /^\/[^/]+\/([0-9a-f-]{36})/i.exec(url.pathname)?.[1]?.toLowerCase();
    const job = ashbyJobs(data).find((candidate) => typeof candidate.id === "string" && candidate.id.toLowerCase() === id);
    return job ? readAshbyJob(job) : null;
  },
  board(url) {
    const name = url.hostname.toLowerCase() === "jobs.ashbyhq.com" ? boardName(url) : null;
    return name && !NOT_BOARDS.has(name.toLowerCase()) ? `https://jobs.ashbyhq.com/${name}` : null;
  },
  boardName: pathBoardName,
  boardApiUrl(board) {
    return `https://api.ashbyhq.com/posting-api/job-board/${boardName(board)}`;
  },
  readBoard(data) {
    return ashbyJobs(data)
      .filter((job) => job.isListed !== false)
      .flatMap((job) => {
        const url = str(job.jobUrl);
        const posting = url ? readAshbyJob(job) : null;
        return url && posting ? [{ url, posting }] : [];
      });
  },
};

/** The jobs of an Ashby board answer. */
const ashbyJobs = (data: unknown): Json[] => (isObject(data) && Array.isArray(data.jobs) ? data.jobs.filter(isObject) : []);

/** One job of an Ashby board, or null without a title or a description. */
function readAshbyJob(job: Json): AtsPosting | null {
  const title = str(job.title);
  const content = str(job.descriptionPlain) ?? (typeof job.descriptionHtml === "string" ? htmlToText(job.descriptionHtml) : undefined);
  if (!title || !content) return null;
  const details: JobOfferDetails = { title, content };
  const location = str(job.location);
  if (location) details.location = location;
  const remote = remoteWork(job.workplaceType) ?? (job.isRemote === true ? "full_remote" : undefined);
  if (remote) details.remoteWork = remote;
  const postedAt = date(job.publishedAt);
  if (postedAt) details.postedAt = postedAt;
  return { details };
}

/**
 * A Teamtailor careers site, `{employer}.teamtailor.com` (`{employer}.na.teamtailor.com` in North America): its public
 * RSS feed, `/jobs.rss`, lists the employer's published postings, each with its publication date. Teamtailor documents
 * no single-posting endpoint: the posting is picked from the feed by its id, and absent from it means closed, unless the
 * feed is a full page (it may hold more). A careers site on the employer's own domain is not recognised: it is read as a page.
 */
const teamtailor: Ats = {
  tool: "teamtailor",
  format: "feed",
  apiUrl(url) {
    const site = teamtailorSite(url);
    return site && teamtailorPostingId(url.pathname) ? `${site}/jobs.rss` : null;
  },
  read(data, url) {
    const id = teamtailorPostingId(url.pathname);
    const site = teamtailorSite(url);
    const item = feedItems(data).find((each) => {
      const link = teamtailorLink(each);
      return link !== null && teamtailorSite(link) === site && teamtailorPostingId(link.pathname) === id;
    });
    return item ? readTeamtailorItem(item) : null;
  },
  board(url) {
    const site = teamtailorSite(url);
    return site ? `${site}/jobs` : null;
  },
  boardName(board) {
    return board.hostname.toLowerCase().split(".")[0]!;
  },
  boardApiUrl(board) {
    return `${teamtailorSite(board)}/jobs.rss`;
  },
  readBoard(data, board) {
    const site = teamtailorSite(board);
    return feedItems(data).flatMap((item) => {
      const link = teamtailorLink(item);
      // Its employer's postings alone, at their own address on its careers site.
      if (!link || teamtailorSite(link) !== site || !teamtailorPostingId(link.pathname)) return [];
      const posting = readTeamtailorItem(item);
      return posting ? [{ url: link.toString(), posting }] : [];
    });
  },
  mayLack(data) {
    return feedItems(data).length >= TEAMTAILOR_FEED_PAGE;
  },
  unreadable(data, url) {
    const site = teamtailorSite(url);
    const items = feedItems(data);
    return items.length > 0 && !items.some((item) => {
      const link = teamtailorLink(item);
      return link !== null && teamtailorSite(link) === site;
    });
  },
};

/** The most postings one page of a Teamtailor feed is said to hold. */
const TEAMTAILOR_FEED_PAGE = 100;

/** Teamtailor's own sub-domains, never an employer's careers site. */
const TEAMTAILOR_OWN = new Set(["www", "app", "api", "docs", "support", "help", "status", "partner", "partners", "developer", "developers", "assets", "cdn", "trust", "na"]);

/** The origin of the Teamtailor careers site `url` is on ("https://acme.teamtailor.com"), or null. */
function teamtailorSite(url: URL): string | null {
  const host = /^([a-z0-9][a-z0-9-]*)\.(?:na\.)?teamtailor\.com$/.exec(url.hostname.toLowerCase());
  return host && !TEAMTAILOR_OWN.has(host[1]!) ? `https://${host[0]}` : null;
}

/** The id of the posting a Teamtailor path names (/jobs/4821731-daf, its application page, under a language), or null. */
const teamtailorPostingId = (path: string) => /^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/jobs\/(\d+)(?:-[^/]*)?(?:\/applications(?:\/new)?)?\/?$/i.exec(path)?.[1] ?? null;

/** The address a feed item links to, or null. */
function teamtailorLink(item: string): URL | null {
  const link = feedText(item, "link") ?? feedText(item, "guid");
  return link && URL.canParse(link) ? new URL(link) : null;
}

/** How much remote work Teamtailor's remote status means ("fully", "hybrid", "none"); left out for any other. */
const TEAMTAILOR_REMOTE: Record<string, RemoteWork> = { fully: "full_remote", hybrid: "hybrid", none: "on_site" };

/** One item of a Teamtailor feed, or null without a title or a description. */
function readTeamtailorItem(item: string): AtsPosting | null {
  const title = str(feedText(item, "title"));
  const description = feedText(item, "description");
  const content = description ? htmlToText(description) : "";
  if (!title || !content) return null;
  const details: JobOfferDetails = { title, content };
  const place = feedElement(item, "tt:location") ?? item;
  const location = str(feedText(place, "tt:city")) ?? str(feedText(place, "tt:name"));
  if (location) details.location = location;
  const status = feedText(item, "remoteStatus")?.trim().toLowerCase() ?? "";
  const remote = TEAMTAILOR_REMOTE[status] ?? remoteWork(status);
  if (remote) details.remoteWork = remote;
  const postedAt = date(feedText(item, "pubDate"));
  if (postedAt) details.postedAt = postedAt;
  return { details };
}

/** The items of an RSS feed's XML, each as its XML. */
const feedItems = (xml: unknown): string[] =>
  typeof xml === "string" ? [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/gi)].map((match) => match[1]!) : [];

/** The XML inside the first `name` element of `xml`, or undefined. */
function feedElement(xml: string, name: string): string | undefined {
  return new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}\\s*>`, "i").exec(xml)?.[1];
}

/** The text of the first `name` element of `xml`: its CDATA as is, else its entities decoded. */
function feedText(xml: string, name: string): string | undefined {
  const inner = feedElement(xml, name);
  if (inner === undefined) return undefined;
  return inner.includes("<![CDATA[") ? inner.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1") : decodeEntities(inner);
}

/** Whether `xml` is an RSS feed. */
const isFeed = (xml: string) => /<rss\b[\s\S]*<channel\b/i.test(xml);

const ATS: readonly Ats[] = [greenhouse, lever, ashby, teamtailor];

/**
 * What `ats`'s API answers at `apiUrl`, as JSON or as a feed's XML (`data`); null when it cannot be asked (a feed without
 * `fetchFeed`). An answer that is no feed where one is expected is unreachable.
 */
async function answerOf(ats: Ats, apiUrl: string, options: AtsReadOptions): Promise<JsonResult | null> {
  if (ats.format !== "feed") return options.fetchJson(apiUrl);
  if (!options.fetchFeed) return null;
  const answer = await options.fetchFeed(apiUrl);
  if (!answer.ok) return answer;
  return isFeed(answer.xml) ? { ok: true, data: answer.xml } : { ok: false, reason: "unreachable" };
}

/**
 * What an API's refusal means: the posting or board gone, or an anti-bot check; null (its page read as any other) for
 * any other. A feed that is gone is not its postings: a careers site may answer without one, so its page is read.
 */
function refusalOf(ats: Ats, reason: string): { ok: false; reason: "gone" | "bot_protection" } | null {
  if (reason === "bot_protection") return { ok: false, reason };
  return reason === "gone" && ats.format !== "feed" ? { ok: false, reason } : null;
}

/** The ATS whose API `readAtsPosting` reads for `address` (a Tool), or null when it is not a Greenhouse, Lever, Ashby or Teamtailor posting. */
export function atsToolOf(address: string): Ats["tool"] | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  return ATS.find((ats) => ats.apiUrl(url) !== null)?.tool ?? null;
}

/**
 * The posting a Greenhouse, Lever, Ashby or Teamtailor URL names, read through
 * that ATS's public API, or null when the URL is not such a posting or the API
 * could not be read (down, too large, not JSON or no feed, kept out by the API's
 * robots.txt), or a page of a feed lacks it: its page is then read as any other,
 * under its own site's rules. Only an API stating the posting is gone, or
 * showing an anti-bot check, ends there.
 */
export async function readAtsPosting(address: string, options: AtsReadOptions): Promise<AtsReading | null> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  for (const ats of ATS) {
    const apiUrl = ats.apiUrl(url);
    if (!apiUrl) continue;
    const answer = await answerOf(ats, apiUrl, options);
    if (!answer) return null;
    if (!answer.ok) return refusalOf(ats, answer.reason);
    if (ats.unreadable?.(answer.data, url)) return null;
    const posting = ats.read(answer.data, url);
    if (!posting && ats.mayLack?.(answer.data)) return null;
    if (!posting || (posting.closesAt && posting.closesAt < options.now)) return { ok: false, reason: "gone" };
    const { postedAt } = posting.details;
    if (isPostingTooOld(postedAt, options.now, options.maxAgeDays)) return { ok: false, reason: "too_old" };
    return { ok: true, details: posting.details };
  }
  return null;
}

/**
 * The company board (its hosted page: job-boards.greenhouse.io/acme, jobs.lever.co/acme, jobs.ashbyhq.com/acme,
 * acme.teamtailor.com/jobs) `address` is on, or null.
 */
export function atsBoardOf(address: string): string | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  for (const ats of ATS) {
    const board = ats.board(url);
    if (board) return board;
  }
  return null;
}

/** The name the company board `address` is on bears ("acme" for jobs.lever.co/acme or acme.teamtailor.com/jobs), or null for no board. */
export function atsBoardNameOf(address: string): string | null {
  const board = atsBoardOf(address);
  if (!board) return null;
  const url = new URL(board);
  return ATS.find((ats) => ats.board(url) !== null)!.boardName(url);
}

/** The ATS (a Tool) whose board `address` is, or null when it is no board on Greenhouse, Lever, Ashby or Teamtailor. */
export function atsBoardToolOf(address: string): Ats["tool"] | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  return ATS.find((ats) => ats.board(url) !== null)?.tool ?? null;
}

export type AtsBoardReading =
  | { ok: true; tool: Ats["tool"]; postings: { url: string; details: JobOfferDetails }[] }
  | { ok: false; reason: "gone" | Extract<RefusalReason, "bot_protection"> };

/**
 * Every open posting of a company's board on Greenhouse, Lever, Ashby or Teamtailor (a Target Company's careers site,
 * #406), through that ATS's public API (Teamtailor's: the first page of its feed): those closed, past their deadline or first published more than
 * MAX_POSTING_AGE_DAYS ago left out, each at its own address. Null when `board` is no such board, or its API
 * could not be read (down, too large, not JSON or no feed, kept out by robots.txt, a feed without `fetchFeed`);
 * `gone` when the board is no more.
 */
export async function readAtsBoard(board: string, options: AtsReadOptions): Promise<AtsBoardReading | null> {
  const address = atsBoardOf(board);
  if (!address) return null;
  const url = new URL(address);
  const ats = ATS.find((each) => each.board(url) !== null)!;
  const answer = await answerOf(ats, ats.boardApiUrl(url), options);
  if (!answer) return null;
  if (!answer.ok) return refusalOf(ats, answer.reason);
  if (ats.unreadable?.(answer.data, url)) return null;
  const postings = ats
    .readBoard(answer.data, url)
    .filter(({ posting }) => !(posting.closesAt && posting.closesAt < options.now) && !isPostingTooOld(posting.details.postedAt, options.now))
    .map(({ url: postingUrl, posting }) => ({ url: postingUrl, details: posting.details }));
  return { ok: true, tool: ats.tool, postings };
}
