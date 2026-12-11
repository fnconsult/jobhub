/**
 * The Employer lookup (« Recherche chez l'employeur », ADR-0136, #1316): an alert's offer Email intake cannot read (its
 * link on a Forbidden site, or its public source unread) looked for at the company the email names for it, before it is
 * left « À capturer ». Never for a recruiter's message (the caller asks only for an alert's offers).
 *
 *   const lookup = await createEmployerLookup({ sources, memory, caps, companies, webSearch, fetch }).forEmail(); // null: the source is off
 *   const outcome = await lookup.lookUp({ link, offer, candidateId, receivedAt, now }, part);
 *   // { found, foundBy, site, via? } | { remembered: { jobOfferId, foundBy } } | { notFound: reason, remembered? }
 *   // or throws EmployerLookupUnavailable (retryable): a transient failure, the email is tried again
 *
 * The chain, in the email's reading try, stopping at the first definite answer:
 *  0. the lookup memory, by the job board's link: found (its Job Offer) or not found (why, for 7 days): nothing else;
 *  1. the company the email names: its employer, else the recruiting firm (intermediary) that publishes it;
 *  2. the daily caps, per Linked mailbox and for the platform (an answer from memory counted against neither);
 *  3. the company register (`resolve` of the Target Companies): its company key, and whether it is a company;
 *  4. what Jobbbox already knows for that key: its Careers site (`company_careers_site`), then its Official domain when
 *     an Administrator, its Company Dossier or a Careers site gave it (never a job board's feed): its home page's
 *     careers page. Never guessed (ADR-0128). Each is read in turn while the one before blocks the reading (below);
 *     none known, or each blocking: one web search « title + company » (#1317), as a Target Company's visit makes it
 *     (`searchWeb` with `employer`, its filters, the « job-search-queries » task Playbook's route, the fallback Search
 *     provider), only under a name the register lists as a company (`resolvedWebSearchName`, ADR-0007: never a sole
 *     trader's, nor a name it does not list), while the « Recherche web » source is on and its Search provider has its
 *     key (else skipped: no careers site). Its results are read as a Target Company's: the first Careers site they show
 *     (`careersSiteOf`) is kept for the company (`keepCareersSite`, which offers it as Official domain `careers_site`),
 *     so the company's next email needs no search; none: no site found. The search is in AI Usage under the web
 *     search, of no Candidate;
 *  5. that site read: an ATS board through its public API (`careersSiteBoard`: Greenhouse, Lever, Ashby), else its
 *     page as a listing page (`careersPagePostings`: JSON-LD, else the AI reading), politely (ADR-0002); after a web
 *     search, a page with the posting pages it showed on that site (`careersPostingAt`, at most MAX_SHOWN_POSTINGS);
 *  6. the matching, by rules only (`matchEmployerPosting`): the one posting that is the offer, or none.
 * Steps 3 to 6 are steps of the offer's Provenance (the register, the web search, each API or page read, `employer_match`).
 *
 * A site that blocks the reading is drilled down past, never got round (the product owner, 11/12/2026, #1320, #1322):
 * its robots.txt, its terms (a Forbidden site), bot protection, a sign-in (401), a 403 or a 429, its page gone or not
 * readable (not the HTML or JSON asked for). The lookup goes on to the next site of the chain, down to the company's own
 * careers site (its Official domain, else the one a web search shows, which replaces the Careers site that blocked); none
 * left: back to the last site found, the job board's link, and the offer stays « À capturer » (no posting). The posting not on a site that was read ends there too.
 * A block known beforehand (KNOWN_BLOCKS) is skipped without a request: Workday's sites (ADR-0143), never read, neither
 * page nor API, redirects included, and for which the web search asks for no result (`careersSiteOf` never gives them);
 * the SmartRecruiters API.
 *
 * A transient failure (the register, the web search, a site or an API that did not answer) throws
 * EmployerLookupUnavailable and is not remembered. A definite answer is remembered (but the cap reached): no company
 * named, not a company, no careers site known, no site found, no posting matching, several matching. The found one is
 * remembered by the caller, once its Job Offer exists: the job board's link becomes its Job board alias.
 *
 * What leaves Jobbbox is public and names no Candidate: the company's name (to the register), the offer's title and the
 * company's name (to the Search provider, outside the EU), then the requests of a polite reader to the employer's site or
 * ATS. Never the email's text.
 */
import { createWebSearchRun, WebSearchUnavailable, type AiLayer, type AiWarning, type EmailOffer, type ProvenanceRecorder, type Route, type SearchResult } from "@jobhub/ai";
import { FORBIDDEN_SITES, isForbiddenSite, WORKDAY_SITES, type EmployerLookupFinder, type ExternalApiLog, type JobDiscoverySource } from "@jobhub/shared";
import { createPoliteFetcher, DEFAULT_USER_AGENT, recordingSiteFetch, type Clock } from "@jobhub/shared/page-reading";
import type { EmployerLookupCaps, EmployerLookupMiss, EmployerLookups, EmployerLookupVia } from "@jobhub/web/email-intake/employer-lookups";
import { urlKey } from "@jobhub/web/job-offers";
import { resolvedWebSearchName, type ResolvedTargetCompany } from "@jobhub/web/target-companies";
import { careersPagePostings, CareersPageUnread, careersPostingAt, careersSiteBoard, type CareersSitePosting, type ReadingStep } from "../careers-site-reading";
import { searchResultUrls } from "../job-discovery/search-results";
import type { WebSearchSettings } from "../job-discovery/search-settings";
import { careersSiteOf } from "../job-discovery/target-companies/careers-site";
import { matchEmployerPosting, type FoundPosting } from "./employer-match";

/** A transient failure of the lookup: the email is tried again, as for an unread source. */
export class EmployerLookupUnavailable extends Error {
  constructor(why: string, options?: { cause?: unknown }) {
    super(`Employer lookup unavailable: ${why}`, options);
    this.name = "EmployerLookupUnavailable";
  }
}

/** Where a company's postings are read: its Careers site, or its home page (its Official domain). */
export type KnownCareersSite = { careersSite: string } | { home: string };

/**
 * Sites known beforehand to block the lookup's reading, skipped without a request (the product owner, 11/12/2026):
 * Workday's (ADR-0143: its terms forbid automated extraction) and the SmartRecruiters API, whose robots.txt keeps every
 * robot out and whose Posting API is for employers holding a key (#1320).
 */
export const KNOWN_BLOCKS: readonly string[] = [...WORKDAY_SITES, "api.smartrecruiters.com"];

const siteOf = (known: KnownCareersSite) => ("home" in known ? known.home : known.careersSite);

/** What the lookup knows of companies: the register's answer for a name, and the careers site known for a company. */
export interface EmployerLookupCompanies {
  /** The company `name` is, in the register; throws when the register does not answer. */
  resolve(name: string): Promise<ResolvedTargetCompany>;
  /**
   * Where the company's postings are read, in the order they are tried: its Careers site, then its Official domain from
   * `admin`, `dossier` or `careers_site`; none known: empty.
   */
  knownSites(companyKey: string): Promise<KnownCareersSite[]>;
  /** Keeps the Careers site a web search showed for the company, for every Profile and lookup, as its Official domain too. */
  keepCareersSite(companyKey: string, url: string, at: Date): Promise<void>;
}

/**
 * What the lookup knows of companies, from the Target Companies' register and the companies' Official domains: the
 * register's answer, which throws when it does not answer; the Careers site kept for the company (ADR-0046), then its
 * Official domain when an Administrator, its Company Dossier or a Careers site gave it, never a job board's feed (ADR-0128).
 */
export function knownCompanies(
  targets: {
    resolve(name: string, options: { unreachable: "throw" }): Promise<ResolvedTargetCompany>;
    careersSites(companyKeys: readonly string[]): Promise<Map<string, string>>;
    keepCareersSite(companyKey: string, url: string, at: Date): Promise<void>;
  },
  officialDomains: { of(companyKey: string): Promise<{ domain: string | null; source: string | null } | null> },
): EmployerLookupCompanies {
  return {
    resolve: (name) => targets.resolve(name, { unreachable: "throw" }),
    async knownSites(companyKey) {
      const careersSite = (await targets.careersSites([companyKey])).get(companyKey);
      const official = await officialDomains.of(companyKey);
      return [...(careersSite ? [{ careersSite }] : []), ...(official?.domain && official.source !== "feed" ? [{ home: `https://${official.domain}/` }] : [])];
    },
    keepCareersSite: (companyKey, url, at) => targets.keepCareersSite(companyKey, url, at),
  };
}

/**
 * How the web search « title + company » runs (#1317), as a Target Company's visit runs it: the « job-search-queries »
 * task Playbook's web-search route and its warnings (`taskRun`), and Paramètres › Recherche web's settings (the country
 * favoured, the oldest posting, the results asked).
 */
export interface EmployerWebSearch {
  route?: Route;
  warnings?: AiWarning[];
  settings: Pick<WebSearchSettings, "country" | "maxPostingAgeDays" | "resultsPerQuery">;
}

/** The most posting pages a web search showed on the company's site that are read besides its Careers site. */
export const MAX_SHOWN_POSTINGS = 3;

export interface EmployerLookupOptions {
  /** The Job discovery sources as the Back Office sets them: `employer_lookup` (off by default) and `ats_apis`. */
  sources: () => Promise<Record<JobDiscoverySource, boolean>>;
  memory: Pick<EmployerLookups, "recall" | "rememberNotFound" | "claim">;
  /** The daily caps in use (Platform Settings). */
  caps: () => EmployerLookupCaps;
  companies: EmployerLookupCompanies;
  /**
   * The web search « title + company » (#1317), read once per email when needed; none: never searched. It also needs the
   * « Recherche web » source on, and its Search provider's key, else it is skipped.
   */
  webSearch?: () => Promise<EmployerWebSearch>;
  /** Reads a posting page without JSON-LD, naming no Candidate. */
  ai?: AiLayer;
  fetch?: typeof globalThis.fetch;
  externalApis?: ExternalApiLog;
  /**
   * Default: FORBIDDEN_SITES; asked for in no web search, never read. Workday's sites (WORKDAY_SITES) are always added
   * (ADR-0143), and the lookup never reads KNOWN_BLOCKS either.
   */
  forbiddenSites?: readonly string[];
  clock?: Clock;
}

export interface EmployerLookupRequest {
  /** The job board's link the email gives for the offer. */
  link: string;
  offer: EmailOffer;
  /** The Linked mailbox's Candidate, for its daily cap only: nothing of them leaves. */
  candidateId: string;
  receivedAt: Date;
  now: Date;
}

export type EmployerLookupResult =
  /** A posting found just now, at its employer's or at the recruiting firm's (`foundBy`), on `site`; `via` a web search. */
  | { found: FoundPosting; foundBy: EmployerLookupFinder; site: string; via?: EmployerLookupVia }
  /** Found by an earlier lookup of this link: its Job Offer, while it lives. */
  | { remembered: { jobOfferId: string; foundBy: EmployerLookupFinder } }
  /** Not found, and why; `remembered` when an earlier lookup said so. */
  | { notFound: EmployerLookupMiss; remembered?: true };

export interface EmployerLookup {
  /** The lookup for one email, the sources read once for it; null while the source is off: nothing changes then. */
  forEmail(): Promise<EmailEmployerLookup | null>;
}

export interface EmailEmployerLookup {
  /** Looks the offer up (see above), its steps recorded on `part`. Throws EmployerLookupUnavailable on a transient failure. */
  lookUp(request: EmployerLookupRequest, part: ProvenanceRecorder): Promise<EmployerLookupResult>;
}

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/**
 * A site's answer that cannot be read (« page illisible »): a success whose content type is not the kind the polite
 * reader asked for (JSON for an ATS's API, else HTML), which it would leave unread.
 */
function unreadable(response: Response, init: RequestInit | undefined): boolean {
  if (!response.ok) return false;
  const accept = new Headers(init?.headers).get("accept") ?? "";
  const contentType = response.headers.get("content-type") ?? "";
  return !(/json/i.test(accept) ? /json/i : /html/i).test(contentType);
}

/** One email's web search: how it runs, read once when an offer first needs it, and its run (one fallback for the email). */
interface EmailWebSearch {
  how: () => Promise<EmployerWebSearch>;
  run: ReturnType<typeof createWebSearchRun>;
}

/** What a web search showed of a company: its Careers site and the posting pages on it, or no site (`site` null). */
type Searched = { site: string; postings: string[] } | { site: null };

export function createEmployerLookup(options: EmployerLookupOptions): EmployerLookup {
  const fetch = options.fetch ?? globalThis.fetch;
  const forbiddenSites = [...(options.forbiddenSites ?? FORBIDDEN_SITES), ...WORKDAY_SITES];
  const neverRead = [...forbiddenSites, ...KNOWN_BLOCKS];
  const isNeverRead = (url: string) => URL.canParse(url) && isForbiddenSite(new URL(url).hostname, neverRead);

  /**
   * One email's reader, polite (ADR-0002), never requesting a site it may not read (`neverRead`), and telling whether a
   * site answered but refused or could not be read while it was read (`watch`): a 403, a 429, or a page that is not the
   * kind asked for (a PDF, an image... where HTML or JSON was asked: « page illisible »). The polite reader gives each
   * as « unreachable », as for a site that did not answer; for the lookup it is a block it drills down past, not a
   * failure to try again. One per email: its lookups run one after the other.
   */
  function emailReader() {
    let refused = false;
    const watching: typeof globalThis.fetch = async (input, init) => {
      const response = await fetch(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (!url.endsWith("/robots.txt") && (response.status === 403 || response.status === 429 || unreadable(response, init))) refused = true;
      return response;
    };
    const fetcher = createPoliteFetcher({
      fetch: options.externalApis ? recordingSiteFetch(watching, options.externalApis) : watching,
      userAgent: DEFAULT_USER_AGENT,
      forbiddenSites: neverRead,
      timeoutMs: 15_000,
      maxBytes: 3 * 1024 * 1024,
      ...(options.clock ? { clock: options.clock } : {}),
    });
    return {
      fetcher,
      /** Starts watching for a 403 or a 429: the function it gives says whether one came since. */
      watch(): () => boolean {
        refused = false;
        return () => refused;
      },
    };
  }
  type EmailReader = ReturnType<typeof emailReader>;

  /** How a page is read for the lookup: politely, a page without JSON-LD by the AI as a feature step of its own, naming no Candidate. */
  const readingFor = (reader: EmailReader, part: ProvenanceRecorder) => {
    const step: ReadingStep = (tool, work) => part.step({ tool }, work);
    return { fetcher: reader.fetcher, ai: options.ai ?? part.aiFor("read_job_page"), step };
  };

  /**
   * The postings of the company's site, read as Job discovery reads a Target Company's; throws when it does not answer,
   * or when its page is not read (CareersPageUnread). A site read as a page, with the posting pages a web search showed
   * on it (`shown`) that it does not list; an ATS board read through its API lists them all, and one that refused
   * blocks (ADR-0002).
   */
  async function postingsAt(known: KnownCareersSite, shown: readonly string[], atsApis: boolean, now: Date, reader: EmailReader, part: ProvenanceRecorder): Promise<CareersSitePosting[] | "blocked"> {
    const reading = readingFor(reader, part);
    if ("home" in known) return careersPagePostings(known.home, { ...reading, home: true });
    const board = await careersSiteBoard(known.careersSite, { atsApis, fetchJson: (url) => reader.fetcher.json(url), now, step: reading.step });
    if (board.read === "board") return board.postings;
    if (board.read === "refused") return "blocked";
    const postings = await careersPagePostings(known.careersSite, reading);
    // Compared as Job Offers are (`urlKey`): a page shown with a trailing slash, « www. » or a tracking parameter is the
    // posting the site lists, never read twice nor counted twice by the matching.
    const listed = new Set(postings.map((posting) => urlKey(posting.url)));
    for (const url of shown) {
      if (listed.has(urlKey(url))) continue;
      const posting = await careersPostingAt(url, reading);
      if (!posting || listed.has(urlKey(posting.url))) continue;
      listed.add(urlKey(posting.url));
      postings.push(posting);
    }
    return postings;
  }

  /**
   * One site of the chain read: its postings, or « blocked » when it refused the reading (robots, its terms, bot
   * protection, a sign-in, a 403 or a 429, its page gone or not readable): the lookup drills down past it. Throws
   * EmployerLookupUnavailable when it did not answer, to try the email again.
   */
  async function readSite(known: KnownCareersSite, shown: readonly string[], atsApis: boolean, now: Date, reader: EmailReader, part: ProvenanceRecorder): Promise<CareersSitePosting[] | "blocked"> {
    const refused = reader.watch();
    try {
      return await postingsAt(known, shown, atsApis, now, reader, part);
    } catch (error) {
      if (error instanceof CareersPageUnread && (!error.retryable || refused())) return "blocked";
      throw new EmployerLookupUnavailable(`its careers site did not answer (${hostOf(siteOf(known))})`, { cause: error });
    }
  }

  /**
   * One web search « title + company » for the offer, as a Target Company's visit makes it: what it showed of the
   * company, or null when it is skipped (its Search provider has no key). Throws EmployerLookupUnavailable when it failed.
   */
  async function searched(offer: EmailOffer, company: string, search: EmailWebSearch, part: ProvenanceRecorder): Promise<Searched | null> {
    const { route, warnings, settings } = await search.how();
    if (!part.ai.webSearchAvailable(route)) return null;
    let result: SearchResult;
    try {
      result = await part.ai.searchWeb({
        // Of no Candidate: the offer's title (as the Search Criteria's own) and the company's name are all that leave.
        candidateId: null,
        criteria: { targetRole: offer.title, locations: [], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] },
        employer: company,
        filters: { excludeDomains: [...forbiddenSites], maxAgeDays: settings.maxPostingAgeDays, country: settings.country, maxResults: settings.resultsPerQuery },
        ...(route ? { route } : {}),
        ...(warnings ? { warnings } : {}),
        run: search.run,
      });
    } catch (error) {
      if (error instanceof WebSearchUnavailable) return null;
      throw new EmployerLookupUnavailable("the web search did not answer", { cause: error });
    }
    const results = searchResultUrls(result).filter((url) => !isNeverRead(url));
    const site = results.map((url) => careersSiteOf(url, company)).find((each) => each !== null) ?? null;
    if (!site) return { site: null };
    return { site, postings: results.filter((url) => url !== site && careersSiteOf(url, company) === site).slice(0, MAX_SHOWN_POSTINGS) };
  }

  async function lookUp(request: EmployerLookupRequest, part: ProvenanceRecorder, atsApis: boolean, search: EmailWebSearch | null, reader: EmailReader): Promise<EmployerLookupResult> {
    const { link, offer } = request;
    const recalled = await options.memory.recall(link);
    if (recalled) return "found" in recalled ? { remembered: recalled.found } : { notFound: recalled.notFound, remembered: true };

    const notFound = async (reason: EmployerLookupMiss): Promise<EmployerLookupResult> => {
      await options.memory.rememberNotFound(link, reason);
      return { notFound: reason };
    };
    const name = offer.employer ?? offer.intermediary;
    if (!name) return notFound("no_company");
    const foundBy: EmployerLookupFinder = offer.employer ? "employer" : "intermediary";
    if (!(await options.memory.claim(request.candidateId, options.caps()))) return { notFound: "cap_reached" };

    let resolved: ResolvedTargetCompany;
    try {
      resolved = await part.step({ tool: "recherche-entreprises" }, () => options.companies.resolve(name));
    } catch (error) {
      throw new EmployerLookupUnavailable("the company register did not answer", { cause: error });
    }
    if (!resolved.ok) return notFound(resolved.error === "not_a_company" ? "not_a_company" : "no_company");

    /** The postings of the site read, matched by rules only: the offer, or why not (the lookup ends there). */
    const matched = async (postings: CareersSitePosting[], via?: EmployerLookupVia): Promise<EmployerLookupResult> => {
      const match = await part.step({ rule: "employer_match" }, async () => matchEmployerPosting(offer, postings, { receivedAt: request.receivedAt, now: request.now }));
      if ("notFound" in match) return notFound(match.notFound);
      return { found: match.found, foundBy, site: hostOf(match.found.url), ...(via ? { via } : {}) };
    };

    // The sites known for the company, a block known beforehand skipped without a request, each drilled down past while
    // it blocks. A host that blocked is never asked again under another address: a block is never got round.
    const known = (await options.companies.knownSites(resolved.companyKey)).filter((site) => !isNeverRead(siteOf(site)));
    const blockedHosts = new Set<string>();
    for (const site of known) {
      if (blockedHosts.has(hostOf(siteOf(site)))) continue;
      const postings = await readSite(site, [], atsApis, request.now, reader, part);
      if (postings !== "blocked") return matched(postings);
      blockedHosts.add(hostOf(siteOf(site)));
    }
    // None known, or each blocking: one web search for the company's own careers site, only under a name the register
    // lists as a company (ADR-0007). Nothing more: back to the last site found, the job board's link (« À capturer »).
    const blocked = blockedHosts.size > 0;
    const company = resolvedWebSearchName(resolved);
    const found = search && "name" in company ? await searched(offer, company.name, search, part) : null;
    if (!found) return notFound(blocked ? "no_posting" : "no_careers_site");
    const site = found.site;
    if (!site || blockedHosts.has(hostOf(site))) return notFound(blocked ? "no_posting" : "no_site_found");
    await options.companies.keepCareersSite(resolved.companyKey, site, request.now);
    const postings = await readSite({ careersSite: site }, found.postings, atsApis, request.now, reader, part);
    if (postings === "blocked") return notFound("no_posting");
    return matched(postings, "web_search");
  }

  return {
    async forEmail() {
      const sources = await options.sources();
      if (!sources.employer_lookup) return null;
      const webSearch = options.webSearch;
      let how: Promise<EmployerWebSearch> | undefined;
      const search = sources.web_search && webSearch ? { how: () => (how ??= webSearch()), run: createWebSearchRun() } : null;
      const reader = emailReader();
      return { lookUp: (request, part) => lookUp(request, part, sources.ats_apis, search, reader) };
    },
  };
}
