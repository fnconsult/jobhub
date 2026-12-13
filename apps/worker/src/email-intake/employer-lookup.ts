/**
 * The Employer lookup (« Recherche chez l'employeur », ADR-0136, #1316): an alert's offer Email intake cannot read (its
 * link on a Forbidden site, or its public source unread) looked for at the company the email names for it, before it is
 * left « À capturer ». Never for a recruiter's message (the caller asks only for an alert's offers).
 *
 *   const lookup = await createEmployerLookup({ sources, memory, caps, companies, webSearch, fetch }).forEmail(); // null: the source is off
 *   const outcome = await lookup.lookUp({ link, offer, candidateId, now }, part);
 *   // { found, foundBy, site, via? } | { remembered: { jobOfferId, foundBy, via? } } | { notFound: reason, remembered? }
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
 *  5. that site read: an ATS board through its public API (`careersSiteBoard`: Greenhouse, Lever, Ashby, Teamtailor), else its
 *     page as a listing page (`careersPagePostings`: JSON-LD, else the AI reading), politely (ADR-0002); after a web
 *     search, a page with the posting pages it showed on that site (`careersPostingAt`, at most MAX_SHOWN_POSTINGS);
 *  6. the matching, by rules only (`matchEmployerPosting`): the one posting that is the offer, or none; the one found has
 *     what its JSON-LD or ATS does not state (skills, experience, place, salary, contract, remote work) read by the AI
 *     from its text (`completedPosting`, the offer_analysis task as the `read_job_page` feature step, of no Candidate, #1357);
 *  7. the last resort (#1318), when nothing of the offer was found at the company's site (no careers site known, no site
 *     found, no posting matching), under a name the register lists as a company (ADR-0007), while the « Fantastic.jobs »
 *     source is on and its key set: one Fantastic.jobs `active-ats` search for the email's title and place (the place the
 *     matching reads, in full, without its télétravail words; France for télétravail alone: `searchedPlace`), posted in
 *     the last 30 days, asking for no more jobs than EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX (its client's own bound
 *     and the credits left may ask for fewer). Its quota guard (ADR-0031) is Job discovery's, the client being shared:
 *     a search it holds back makes no call, and the step is skipped. `active-ats` offers no organisation filter the
 *     repository could verify (docs/research/issue-1318.md): the jobs returned are kept by their organisation's name,
 *     the email's or the register's (`companyKeyOf`), then matched by the same rules. The one found is at its ATS
 *     address, with its organisation's URL (`employerUrl`), which the capture offers as Official domain `feed` (#1263).
 *     Its calls and credits are in External API usage under `fantastic_jobs`, by the client's recording fetch. The one
 *     found alone, never each job of the answer, has what the feed does not state read by the AI from the text the feed
 *     gave (`completedPosting`, as in step 6, of no Candidate, #1363): Fantastic.jobs is asked nothing more.
 * Steps 3 to 7 are steps of the offer's Provenance (the register, the web search, each API or page read, `employer_match`).
 *
 * A site that blocks the reading is drilled down past, never got round (the product owner, 11/12/2026, #1320, #1322):
 * its robots.txt, its terms (a Forbidden site), bot protection, a sign-in (401), a 403 or a 429, its page gone or not
 * readable (not the HTML or JSON asked for). The lookup goes on to the next site of the chain, down to the company's own
 * careers site (its Official domain, else the one a web search shows, which replaces the Careers site that blocked); none
 * left: back to the last site found, the job board's link, and the offer stays « À capturer » (no posting), unless the last resort (step 7) finds it. The posting not on a site that was read ends there too.
 * A block known beforehand (KNOWN_BLOCKS) is skipped without a request: Workday's sites (ADR-0143), never read, neither
 * page nor API, redirects included, and for which the web search asks for no result (`careersSiteOf` never gives them);
 * the SmartRecruiters API.
 *
 * A transient failure (the register, the web search, a site or an API that did not answer, Fantastic.jobs failing) throws
 * EmployerLookupUnavailable and is not remembered. A definite answer is remembered (but the cap reached): no company
 * named, not a company, no careers site known, no site found, no posting matching, several matching. Fantastic.jobs
 * refusing (its quota guard, its key rejected) or showing no posting of the company leaves the answer before it. The found one is
 * remembered by the caller, once its Job Offer exists: the job board's link becomes its Job board alias.
 *
 * What leaves Jobbbox is public and names no Candidate: the company's name (to the register), the offer's title and the
 * company's name (to the Search provider, outside the EU), then the requests of a polite reader to the employer's site or
 * ATS; to Fantastic.jobs (outside the EU), the offer's title and the email's place. Never the email's text.
 */
import { createWebSearchRun, WebSearchUnavailable, type AiLayer, type AiWarning, type EmailOffer, type ProvenanceRecorder, type Route, type SearchResult } from "@jobhub/ai";
import { FORBIDDEN_SITES, isForbiddenSite, WORKDAY_SITES, type EmployerLookupFinder, type ExternalApiLog, type JobDiscoverySource } from "@jobhub/shared";
import { createPoliteFetcher, DEFAULT_USER_AGENT, recordingSiteFetch, type Clock } from "@jobhub/shared/page-reading";
import type { EmployerLookupCaps, EmployerLookupMiss, EmployerLookups, EmployerLookupVia } from "@jobhub/web/email-intake/employer-lookups";
import { urlKey } from "@jobhub/web/job-offers";
import { companyKeyOf, resolvedWebSearchName, type ResolvedTargetCompany } from "@jobhub/web/target-companies";
import { careersPagePostings, CareersPageUnread, careersPostingAt, careersSiteBoard, completedPosting, type CareersSitePosting, type ReadingStep } from "../careers-site-reading";
import { searchResultUrls } from "../job-discovery/search-results";
import type { WebSearchSettings } from "../job-discovery/search-settings";
import { careersSiteOf } from "../job-discovery/target-companies/careers-site";
import type { FantasticJobs } from "../job-discovery/fantastic-jobs";
import { hasMatchablePlace, matchEmployerPosting, searchedPlace, type EmployerMatch, type FoundPosting } from "./employer-match";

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

/**
 * Fantastic.jobs, the lookup's last resort (#1318): its client while its key is set (null: the step is skipped), shared
 * with Job discovery for its quota guard (ADR-0031), and the most jobs one search asks for
 * (EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX), each read at the lookup.
 */
export interface EmployerFantasticJobs {
  client: () => FantasticJobs | null;
  max: () => number;
}

/** The misses after which Fantastic.jobs is asked: nothing of the offer found at the company's own site. */
const LAST_RESORT_AFTER: readonly EmployerLookupMiss[] = ["no_careers_site", "no_site_found", "no_posting"];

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
  /** Fantastic.jobs, the last resort (#1318); none: never asked. It also needs the « Fantastic.jobs » source on. */
  fantasticJobs?: EmployerFantasticJobs;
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
  now: Date;
}

export type EmployerLookupResult =
  /** A posting found just now, at its employer's or at the recruiting firm's (`foundBy`), on `site`; `via` a web search or Fantastic.jobs. */
  | { found: FoundPosting; foundBy: EmployerLookupFinder; site: string; via?: EmployerLookupVia }
  /** Found by an earlier lookup of this link: its Job Offer, while it lives, and how it was found then (`via`, #1348). */
  | { remembered: { jobOfferId: string; foundBy: EmployerLookupFinder; via?: EmployerLookupVia } }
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
    // A posting already past its JobPosting's `validThrough` is not read as one (#1360).
    const reading = { ...readingFor(reader, part), now };
    if ("home" in known) return careersPagePostings(known.home, { ...reading, home: true });
    const board = await careersSiteBoard(known.careersSite, { atsApis, fetchJson: (url) => reader.fetcher.json(url), fetchFeed: (url) => reader.fetcher.feed(url), now, step: reading.step });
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

  async function lookUp(
    request: EmployerLookupRequest,
    part: ProvenanceRecorder,
    atsApis: boolean,
    search: EmailWebSearch | null,
    reader: EmailReader,
    fantastic: EmployerFantasticJobs | null,
  ): Promise<EmployerLookupResult> {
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

    const company = resolvedWebSearchName(resolved);
    const atSite = await atCompanySite(request, resolved.companyKey, "name" in company ? company.name : null, part, atsApis, search, reader);
    if ("found" in atSite) return { ...atSite, foundBy };
    // Without a precise place (nor télétravail) no posting could match: a France-wide search would only spend credits.
    if (!fantastic || !("name" in company) || !LAST_RESORT_AFTER.includes(atSite.notFound) || !hasMatchablePlace(offer)) return notFound(atSite.notFound);
    // The last resort: Fantastic.jobs, for a posting of the company under the email's name or the register's.
    const match = await atFantasticJobs(request, [company.name, name], fantastic, part);
    if (!match || ("notFound" in match && match.notFound === "no_posting")) return notFound(atSite.notFound);
    if ("notFound" in match) return notFound(match.notFound);
    // The one found alone has what its feed does not state read by the AI from its text, never each job answered (#1363).
    const found = await completedPosting(match.found, readingFor(reader, part).ai);
    return { found, foundBy, site: hostOf(found.url), via: "fantastic_jobs" };
  }

  /**
   * Steps 4 to 6: the posting at the company's own site, or why not. The sites known for the company are read in turn, a
   * block known beforehand skipped without a request, each drilled down past while it blocks; none known, or each
   * blocking: one web search for the company's own careers site, only under `searchName` (a name the register lists as a
   * company, ADR-0007). A host that blocked is never asked again under another address: a block is never got round.
   * Throws EmployerLookupUnavailable on a transient failure.
   */
  async function atCompanySite(
    request: EmployerLookupRequest,
    companyKey: string,
    searchName: string | null,
    part: ProvenanceRecorder,
    atsApis: boolean,
    search: EmailWebSearch | null,
    reader: EmailReader,
  ): Promise<{ found: FoundPosting; site: string; via?: EmployerLookupVia } | { notFound: EmployerLookupMiss }> {
    const { offer } = request;
    /**
     * The postings of the site read, matched by rules only: the offer, or why not (the lookup ends there). The one found
     * has what its JSON-LD or ATS does not state read by the AI from its text, as a page is read (#1357).
     */
    const matched = async (postings: CareersSitePosting[], via?: EmployerLookupVia): Promise<{ found: FoundPosting; site: string; via?: EmployerLookupVia } | { notFound: EmployerLookupMiss }> => {
      const match = await part.step({ rule: "employer_match" }, async () => matchEmployerPosting(offer, postings, { now: request.now }));
      if ("notFound" in match) return match;
      const kept = postings.find((posting) => posting === match.found) ?? match.found;
      const found = await completedPosting(kept, readingFor(reader, part).ai);
      return { found, site: hostOf(found.url), ...(via ? { via } : {}) };
    };

    const known = (await options.companies.knownSites(companyKey)).filter((site) => !isNeverRead(siteOf(site)));
    const blockedHosts = new Set<string>();
    for (const site of known) {
      if (blockedHosts.has(hostOf(siteOf(site)))) continue;
      const postings = await readSite(site, [], atsApis, request.now, reader, part);
      if (postings !== "blocked") return matched(postings);
      blockedHosts.add(hostOf(siteOf(site)));
    }
    // Nothing more found: back to the last site found, the job board's link (« À capturer »).
    const blocked = blockedHosts.size > 0;
    const found = search && searchName !== null ? await searched(offer, searchName, search, part) : null;
    if (!found) return { notFound: blocked ? "no_posting" : "no_careers_site" };
    const site = found.site;
    if (!site || blockedHosts.has(hostOf(site))) return { notFound: blocked ? "no_posting" : "no_site_found" };
    await options.companies.keepCareersSite(companyKey, site, request.now);
    const postings = await readSite({ careersSite: site }, found.postings, atsApis, request.now, reader, part);
    if (postings === "blocked") return { notFound: "no_posting" };
    return matched(postings, "web_search");
  }

  /**
   * Step 7, the last resort: one Fantastic.jobs search for the offer's title and the email's place, its jobs of the
   * company (under one of `names`) matched by rules; null when it is skipped (no key, its quota guard or a refusal).
   * Throws EmployerLookupUnavailable when it failed otherwise.
   */
  async function atFantasticJobs(request: EmployerLookupRequest, names: readonly string[], fantastic: EmployerFantasticJobs, part: ProvenanceRecorder): Promise<EmployerMatch | null> {
    const client = fantastic.client();
    if (!client) return null;
    const { offer } = request;
    // Of no Candidate: the offer's title and the email's place are all that leave. Its place is the one the matching
    // reads, written in full by the client, France for télétravail: never the email's words around it (« Télétravail »,
    // « (Hybride) »), which Fantastic.jobs' place filter knows not and would answer with nothing.
    const criteria = { targetRole: offer.title, locations: [searchedPlace(offer)], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };
    const searched = await part.step({ tool: "fantastic-jobs" }, () => client.search(criteria, { max: fantastic.max(), now: request.now }));
    if (!searched.ok) {
      if (searched.reason === "refused") return null;
      throw new EmployerLookupUnavailable("Fantastic.jobs did not answer", { cause: new Error(searched.detail) });
    }
    const company = new Set(names.map((name) => companyKeyOf({ name })));
    const ofCompany = searched.offers.filter((job) => job.details.employer !== undefined && company.has(companyKeyOf({ name: job.details.employer })));
    return part.step({ rule: "employer_match" }, async () => matchEmployerPosting(offer, ofCompany, { now: request.now }));
  }

  return {
    async forEmail() {
      const sources = await options.sources();
      if (!sources.employer_lookup) return null;
      const webSearch = options.webSearch;
      let how: Promise<EmployerWebSearch> | undefined;
      const search = sources.web_search && webSearch ? { how: () => (how ??= webSearch()), run: createWebSearchRun() } : null;
      const reader = emailReader();
      const fantastic = sources.fantastic_jobs ? (options.fantasticJobs ?? null) : null;
      return { lookUp: (request, part) => lookUp(request, part, sources.ats_apis, search, reader, fantastic) };
    },
  };
}
