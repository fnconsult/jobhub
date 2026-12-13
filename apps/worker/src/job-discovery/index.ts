/**
 * Job discovery: the AI Coach's search for Job Offers matching a Profile's Search Criteria.
 *
 *   const discovery = createJobDiscovery({ ai, jobOffers });
 *   const report = await discovery.discover({ candidateId, criteria });
 *
 * One run: up to 6 web searches through the AI layer, one per query of the Job
 * Search's plan (the Search Criteria title and up to 2 variants, in French and
 * English; built from the Search Criteria alone, ADR-0007), as many to a call as the
 * Search provider takes (Perplexity: 5, ADR-0043), each steered away
 * from forbidden sites and toward postings of the last 30 days. A query's next
 * page of results is searched only while its last page gave at least one new
 * readable posting (see search-pages.ts). Each result page is read politely
 * (robots.txt, site terms, no bot-protection workaround, ADR-0002). Result pages
 * are the provider's sources, then the URLs its answer text names, each once per
 * run: the answer itself never makes a Job Offer. A listing page has up to 5 of its postings on
 * the same site followed and read the same way (see listing-page.ts). A
 * Greenhouse, Lever, Ashby or Teamtailor posting is read through its ATS's public API (JSON, or Teamtailor's RSS feed)
 * instead of its page, politely too (see ats.ts): it then carries the posting
 * date the ATS states, and is dropped when closed or first published more
 * than 30 days ago; when its API cannot be read (too large, as a large
 * employer's whole Ashby board, down, or kept out by robots.txt), its page is
 * read instead, unless the API showed an anti-bot check. Each API answer is
 * kept for the run, so an employer's Ashby board is downloaded once. On a
 * page read, its `JobPosting` structured data is used first; without it, the
 * LLM reads the page. A posting's Posting date is the one its ATS or its
 * `JobPosting` (`datePosted`) states, else the search provider's date for the
 * page; a posting dated more than 30 days ago is dropped, an undated one kept
 * (the freshness rule, #116). Each posting is captured as a Job Offer; one already stored (same
 * source URL, or same text from another site) is returned, never duplicated,
 * and a known URL is not fetched again.
 *
 * When France Travail is configured (see france-travail/), a run first searches
 * its offers by structured filters (the ROME codes of the Search Criteria title,
 * the area, the contract type), for no more Job Offers than the budget has left;
 * each offer is captured like a posting read, at its France Travail page and
 * dated by its creation. France Travail refusing or failing never fails the run:
 * it is counted (`franceTravail` in the report) and the web search goes on.
 *
 * When Fantastic.jobs' key is set (see fantastic-jobs/), a run then searches its
 * ATS postings (`active-ats`: employers' own career pages) by the Search Criteria
 * title and location, the same way: for no more Job Offers than the budget has
 * left (each job it returns is charged), each captured at its ATS page and dated
 * by its posting, or found stored. Its refusal (key rejected, quota spent) or
 * failure never fails the run either: it is counted (`fantasticJobs` in the
 * report, with its estimated cost, kept apart from the AI calls') and the run
 * goes on with the other sources.
 *
 * Administrators set the Job discovery sources and sites in the Back Office (#188),
 * read at the start of each run (`settings`): a disabled source (France Travail,
 * Fantastic.jobs, the web search, the ATS APIs) is skipped; each enabled Job discovery site adds
 * one web search, the plan's first query restricted to that site, after the
 * plan's own queries; a result page on a disabled site is skipped
 * (`site_disabled`). When the settings cannot be read, every source is searched
 * and no site is listed, as before the Back Office managed them. Without the key of
 * its Search provider (#399), the web search is unavailable and skipped the same way:
 * the other sources still run.
 *
 * A run searches and reads result pages in order until its budget runs out: 30
 * Job Offers, €0.08 or 90 s by default, whichever comes first (see JobDiscoveryBudget).
 * France Travail's and Fantastic.jobs' offers count toward it like any other Job Offers, and their time too.
 *
 * Search Criteria with several locations (ADR-0025) get one search per location,
 * in their order (France Travail, Fantastic.jobs, then the web searches, for each), each query
 * naming every contract type and remote-work option wanted. The budget is shared
 * between the locations, never multiplied: of n locations, the k-th searches until
 * the run has used k/n of each limit (Job Offers, euros, seconds), so a location
 * using less than its share leaves the rest to the next one, and the last one may
 * use whatever remains. The job titles are planned once per run, and a page or
 * Job Offer found for one location is not read or counted again for another.
 *
 * The queries' wording and the job title step's instructions and AI are the "job-search-queries"
 * task Playbook's, read at the start of each run (ADR-0026); the LLM reading a page writes the Job
 * Offer Summary and sector only while the "job-offer-reading" task Playbook is served.
 *
 * The run's web searches go to the active Search provider until it fails (key missing, refused, rate limited, down):
 * then the rest of the run goes to its fallback, when its key is set, and the report says so (`searchFallback`).
 *
 * Each run is measured (its funnel and cost in €), also when it fails: the
 * error is then a JobDiscoveryError carrying what the run measured until then.
 *
 * Each Job Offer captured is handed its Provenance (`TrustedFacts.provenance`): how it was found (the web
 * search, or France Travail's or Fantastic.jobs' search), the listing page that led to it, its ATS API or page
 * read and the model that read the page (its summary's), on the site of its page. It names no Candidate.
 *
 * A run the Candidate stops (its request's `signal`, #331) starts no step after, its AI call on its way is stopped,
 * and it reports what it found until then, as a run whose budget is spent: it does not fail.
 *
 * A run for a Profile (`profileId`) also visits its Target Companies (#406, see target-companies/): after the
 * plan's queries (their first pages) and before the Job discovery sites, once per run, up to 5 of them, La Bonne
 * Boite's list refreshed first when due. A Target Company whose careers site is known has it read: its board on
 * Greenhouse, Lever, Ashby or Teamtailor through that ATS's public API (its postings for the Profile's job, at most 5; see careers-site-reading.ts, shared with Email intake's Employer lookup), any other
 * careers page like a listing page. Else one web search « title + company » finds its postings, and the careers
 * site its results show is kept for that company, for every Profile. All within the budget; La Bonne Boite refused
 * or down is skipped like an unavailable source (`targetCompanies` in the report).
 *
 * The run itself is recorded too (#330): every step of it (the job title variants, each source, each web
 * search, page read and the model that read it), each told to the request's `onEvent` as it starts and ends,
 * and kept, folded, in the report's `run`, which the caller goes on recording into (its Match Scores) before
 * it stores the run's Provenance. A failed run's partial report has it too.
 *
 * What the run has measured so far is told to the request's `onMetrics` each time it changes (#1001): where each active
 * source stands, the pages read and the Job Offers found until then, for AI Activity's « En ce moment » on the onboarding's page.
 */
import type { ExternalApiLog } from "@jobhub/shared";
import { createProvenanceRecorder, createWebSearchRun, readJobPage, readOfferFields, WebSearchUnavailable, type AiLayer, type OfferFields, type SearchFallback, type JobSearchQuery, type ProvenanceRecorder, type SearchFilters, type StepTool } from "@jobhub/ai";
import { servedTaskRun, taskRun, type TaskPlaybookReader } from "@jobhub/web/task-playbooks";
import {
  believablePostingDate,
  DEFAULT_JOB_DISCOVERY_SETTINGS,
  FORBIDDEN_SITES,
  isForbiddenSite,
  isOnDomain,
  isPostingTooOld,
  joinProvenance,
  NO_INDUSTRY_REFERENCE,
  DISCOVERY_SOURCES,
  type DiscoveryMetrics,
  type DiscoverySearch,
  type DiscoverySource,
  type LiveDiscoveryMetrics,
  type LiveSourceState,
  type TargetCompaniesMetrics,
  type DiscoveryStopReason,
  type IndustryReference,
  type JobDiscoverySettings,
  type FantasticJobsMetrics,
  type FranceTravailMetrics,
  type JobOffer,
  type JobOfferDetails,
  type Provenance,
  type ProvenanceEvent,
  type RunCostItem,
  type SearchCriteria,
  type SkipReason as CountedSkipReason,
} from "@jobhub/shared";
import { atsToolOf, readAtsPosting } from "./ats";
import { careersSiteBoard } from "../careers-site-reading";
import { lacksOfferFields, readMissingOfferFields } from "../offer-fields";
import { DEFAULT_BUDGET, type JobDiscoveryBudget } from "./budget";
import { DEFAULT_WEB_SEARCH_SETTINGS, type WebSearchSettings } from "./search-settings";
import type { FantasticJobs } from "./fantastic-jobs";
import type { FranceTravail } from "./france-travail";
import { listingPageLinks, listingPagePostings } from "./listing-page";
import { searchResultUrls } from "./search-results";
import { searchPages } from "./search-pages";
import type { TargetCompanies, TargetCompanyVisit } from "./target-companies";
import { careersSiteOf, isForTheJob, isLinkForTheJob } from "./target-companies/careers-site";
import {
  countJobPostings,
  createPoliteFetcher,
  DEFAULT_USER_AGENT,
  htmlToText,
  metaRobots,
  pageReadTool,
  readJobPosting,
  statedJobTitle,
  realClock,
  recordingSiteFetch,
  type Clock,
  type FeedResult,
  type JsonResult,
  type RefusalReason,
} from "@jobhub/shared/page-reading";

export { MAX_POSTING_AGE_DAYS } from "@jobhub/shared";
export { DEFAULT_BUDGET, jobDiscoveryBudgetFromEnv, type JobDiscoveryBudget } from "./budget";
export { DEFAULT_WEB_SEARCH_SETTINGS, webSearchSettingsFromEnv, type WebSearchSettings } from "./search-settings";
export type { RefusalReason } from "@jobhub/shared/page-reading";
export { franceTravailFromEnv, type FranceTravail } from "./france-travail";
export { chargedCostEur, eurPerJobFromEnv, fantasticJobsFromEnv, type FantasticJobs } from "./fantastic-jobs";
export { franceTravailApisFromEnv } from "./france-travail/la-bonne-boite";
export { createCityCodes, createTargetCompanies, targetCompanySettingsFromEnv, type CityCodes, type TargetCompanies } from "./target-companies";

/** Where Job Offers are stored. Satisfied by the web app's Job Offers module. */
export interface JobOfferStore {
  /** The Job Offer already captured from this source URL (ignoring tracking parameters), or null. */
  findBySourceUrl(url: string): Promise<JobOffer | null>;
  /** Stores a posting, or returns the stored Job Offer for the same posting; `created` when it was stored just now. */
  capture(
    input: { source: { url: string } } & Omit<JobOfferDetails, "postedAt" | "summary" | "sector" | "subsector">,
    capturedBy?: "candidate" | "guest",
    trusted?: { postedAt?: Date; summary?: string; sector?: string; subsector?: string; provenance?: Provenance; employerUrl?: string },
  ): Promise<{ ok: true; jobOffer: JobOffer; created?: boolean } | { ok: false; errors: unknown[] }>;
  /**
   * Fills the fields the stored Job Offer lacks from what `read` finds in its text, once per Job Offer: never calling
   * `read` again after a reading that succeeded (the web app's Job Offers module, its `text_read_at`). A field stated is
   * never replaced; the reading's Provenance is added to the stored one. Returns the Job Offer as stored afterwards, or
   * null. What `read` throws is thrown, and the next call reads again (#1382). Without it, stored offers are not read.
   */
  fillFromText?(id: string, read: (jobOffer: JobOffer) => Promise<StoredReading>): Promise<JobOffer | null>;
}

/** What a reading of a stored Job Offer's text gives `fillFromText`: the fields read, and that reading's Provenance. */
export type StoredReading = OfferFields & { provenance?: Provenance };

/** The fields a reading of its text may give a stored Job Offer, copied onto the one a run lists. */
const READ_FIELDS = ["employer", "location", "contractType", "remoteWork", "salary", "skills", "requiredExperienceYears", "summary", "sector", "subsector"] as const satisfies (keyof OfferFields)[];

export interface JobDiscoveryOptions {
  ai: AiLayer;
  jobOffers: JobOfferStore;
  /** Default: the global fetch. */
  fetch?: typeof globalThis.fetch;
  /** Where each call to a job board (Greenhouse, Lever, Ashby, Teamtailor, APEC) and each page read on another site (by its domain) is recorded (AI Usage's external APIs). Default: nowhere. */
  externalApis?: ExternalApiLog;
  /** How the crawler introduces itself to sites (and the name robots.txt rules address). */
  userAgent?: string;
  /** Hosts whose terms of use forbid crawling. Default: FORBIDDEN_SITES. */
  forbiddenSites?: readonly string[];
  /**
   * When a run stops reading result pages; what it leaves out is DEFAULT_BUDGET's. A getter is asked on
   * each run: the worker's follows its Platform Settings, so a change applies to the next run (#299).
   */
  budget?: Partial<JobDiscoveryBudget> | (() => Partial<JobDiscoveryBudget>);
  /**
   * How the run searches the web (#402): the country favoured, the oldest posting kept, the results per query, the job
   * titles per language and the languages; what it leaves out is DEFAULT_WEB_SEARCH_SETTINGS'. A getter is asked on each
   * run: the worker's follows its Platform Settings, so a change applies to the next run.
   */
  search?: Partial<WebSearchSettings> | (() => Partial<WebSearchSettings>);
  /** For waiting out robots.txt Crawl-delay and timing the budget. Default: real time. */
  clock?: Clock;
  /**
   * France Travail's offers, searched first. Default: none (its status is then `off`).
   * A getter is asked on each run: the worker's follows its Provider Secrets (#208).
   */
  franceTravail?: FranceTravail | null | (() => FranceTravail | null);
  /**
   * Fantastic.jobs' ATS postings, searched after France Travail. Default: none (its status is then `off`).
   * A getter is asked on each run: the worker's follows its Provider Secret (FANTASTIC_JOBS_API_KEY).
   */
  fantasticJobs?: FantasticJobs | null | (() => FantasticJobs | null);
  /**
   * The Job discovery sources and sites Administrators set in the Back Office, read at the start
   * of each run. Default, and when it throws: every source on, no site listed.
   */
  settings?: () => Promise<JobDiscoverySettings>;
  /**
   * The task Playbooks (ADR-0026), read at the start of each run: "job-search-queries" words the
   * queries (default: its built-in text), and "job-offer-reading", while one is served, has the
   * Job Offer Summary and sector written when the LLM reads a page (default: none written).
   */
  taskPlaybooks?: TaskPlaybookReader;
  /**
   * The NAF and ROME-domain labels (#236), read at the start of each run: the web searches name the
   * Sectors wanted by them. Default, and when it throws: none, so no Sector is named.
   */
  industries?: () => Promise<IndustryReference>;
  /**
   * The Profiles' Target Companies (#406), visited by a run for a Profile. Default: none. A getter is asked on each run.
   */
  targetCompanies?: TargetCompanies | null | (() => TargetCompanies | null);
}

export interface DiscoverRequest {
  /** The Candidate the search runs for (for AI usage and Plan Quotas). */
  candidateId: string;
  /** The Profile the search runs for: its Target Companies are visited (#406). Default: none, so none are. */
  profileId?: string;
  criteria: SearchCriteria;
  /** Where each step of the run goes as it starts and ends (the Job Search's progress). Default: nowhere. */
  onEvent?: (event: ProvenanceEvent) => void;
  /**
   * Where what the run has measured so far goes, each time it changes (#1001): a source starting or ending, a page read,
   * a Job Offer found. Only its `search` step: the caller says when it analyses. Default: nowhere.
   */
  onMetrics?: (live: LiveDiscoveryMetrics) => void;
  /**
   * Stops the run (the Candidate stopped their Job Search, #331): once it aborts, no step starts any more, the AI call
   * on its way is stopped (its step `stopped`), and the run reports what it found until then, as when its budget is spent.
   */
  signal?: AbortSignal;
}

/**
 * Why a result page gave no Job Offer. `too_old`: its Posting date (stated by
 * its ATS, its JobPosting data or the search provider, or stored with the Job
 * Offer it leads to) is more than MAX_POSTING_AGE_DAYS ago. `site_disabled`: it is on a Job
 * discovery site an Administrator disabled.
 */
export type SkipReason = RefusalReason | "not_a_job_offer" | "invalid" | "too_old" | "site_disabled";
// The Job discovery metrics count pages by these reasons: the two lists must stay the same.
const sameSkipReasons: [SkipReason, CountedSkipReason] extends [CountedSkipReason, SkipReason] ? true : never = true;
void sameSkipReasons;

export interface DiscoveryReport {
  /** The Job Offers found, new or already stored, each once. */
  jobOffers: JobOffer[];
  /** Result pages that gave no Job Offer, and why. */
  skipped: { url: string; reason: SkipReason }[];
  /** How many results went how far: the stages before deduplication (`jobOffers` is the one after). */
  funnel: DiscoveryFunnel;
  /** The estimated cost in € of the run's AI calls: the job title step, each web search and each page the LLM read. */
  costEur: number;
  /** France Travail's part of the run (its offers are in the funnel too). */
  franceTravail: FranceTravailMetrics;
  /** Fantastic.jobs' part of the run (its offers are in the funnel too), with its estimated cost, not in `costEur`. */
  fantasticJobs: FantasticJobsMetrics;
  /** The run's switch to the fallback Search provider, once the active one failed (ADR-0043); null when it did not. */
  searchFallback: SearchFallback | null;
  /** Each web search of the run, in order, with what it gave (#404): one that failed is not there. */
  searches: DiscoverySearch[];
  /** Of `jobOffers`, how many were stored for the first time by this run. */
  newJobOffers: number;
  /**
   * Why the run ended (#404, #408): the first limit of the whole budget it had reached, in the order Job Offers, spend,
   * duration; else its searches ran out (`exhausted`); or the Candidate stopped it; `failed` in a failed run's report.
   */
  stopReason: DiscoveryStopReason;
  /** The Target Companies' part of the run (#406): La Bonne Boite's, how many were visited and the Job Offers they gave (in the funnel too). */
  targetCompanies: TargetCompaniesMetrics;
  /** Where `costEur` went, per item (#408): whatever a Target Company's visit cost (its search, its pages) is `target_companies`. */
  costByItem: Record<RunCostItem, number>;
  /**
   * The run's steps, recorded as it ran: the caller records its own after it (the Match Scores) and stores
   * `run.provenance()`, the run's Provenance, folded, with its wall-clock time until then.
   */
  run: ProvenanceRecorder;
}

/** The funnel's stages up to deduplication. Provider URLs are looked at in order until the budget runs out. */
export type DiscoveryFunnel = Omit<DiscoveryMetrics["funnel"], "afterDedup" | "matched">;

export type { TargetCompaniesMetrics } from "@jobhub/shared";

/** The most postings for the job taken from one Target Company's careers site in a run (its ATS board or its careers page), as from a listing page. */
const MAX_POSTINGS_PER_TARGET_COMPANY = 5;

/**
 * The most postings of a Target Company's careers page read in a run while looking for its postings for the job
 * (#1366): those whose link's text names another job are never read, and do not count.
 */
const MAX_CAREERS_PAGE_READS = 3 * MAX_POSTINGS_PER_TARGET_COMPANY;

/**
 * A Target Company's careers page without ATS being read (#1363, #1366): as from its ATS board, only its postings for
 * the Profile's job (`titles`) are taken, at most MAX_POSTINGS_PER_TARGET_COMPANY (`taken` so far), each completed by the AI.
 */
interface CareersPageVisit {
  titles: readonly string[];
  taken: number;
}

/** Job discovery failed part-way: `partial` is what the run found and measured until then. */
export class JobDiscoveryError extends Error {
  constructor(
    readonly partial: DiscoveryReport,
    readonly cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = "JobDiscoveryError";
  }
}

export interface JobDiscovery {
  discover(request: DiscoverRequest): Promise<DiscoveryReport>;
}

export { DEFAULT_USER_AGENT } from "@jobhub/shared/page-reading";

/**
 * Sites whose terms of use forbid automated access (ADR-0002). They are covered
 * only by the browser extension, which captures what the Candidate is viewing.
 * Shared with the Back Office, which never lets them be a Job discovery site.
 */
export { FORBIDDEN_SITES } from "@jobhub/shared";

/** A job API searched before the web (France Travail, Fantastic.jobs): what Job discovery needs of it. */
interface JobApi {
  search(
    criteria: SearchCriteria,
    options: { max: number; now: Date; location?: string },
  ): Promise<
    | { ok: true; offers: { url: string; details: JobOfferDetails; employerUrl?: string }[]; calls: number; costEur?: number }
    | { ok: false; reason: "refused" | "failed"; detail: string; calls: number }
  >;
}

/**
 * One web search of a run: queries of the Job Search's plan, as many as one call of the Search provider takes
 * (ADR-0043), or the plan's first query restricted to one Job discovery site.
 */
interface PlannedSearch {
  queries: JobSearchQuery[];
  /** The Job discovery site the search is restricted to. */
  site?: string;
}

/** `items` in groups of `size` (at least 1), in order. */
function inGroupsOf<T>(items: readonly T[], size: number): T[][] {
  const step = Math.max(1, Math.floor(size));
  const groups: T[][] = [];
  for (let first = 0; first < items.length; first += step) groups.push(items.slice(first, first + step));
  return groups;
}

/** The Sectors' labels; when they cannot be read, the run goes on without naming any. */
async function readIndustries(industries: JobDiscoveryOptions["industries"]): Promise<IndustryReference> {
  if (!industries) return NO_INDUSTRY_REFERENCE;
  try {
    return await industries();
  } catch (error) {
    console.warn(`[job-discovery] the Sectors' labels could not be read, the web searches name none: ${error instanceof Error ? error.message : String(error)}`);
    return NO_INDUSTRY_REFERENCE;
  }
}

/** Where the Back Office's settings come from; when they cannot be read, the run goes on with the defaults. */
async function readSettings(settings: JobDiscoveryOptions["settings"]): Promise<JobDiscoverySettings> {
  if (!settings) return DEFAULT_JOB_DISCOVERY_SETTINGS;
  try {
    return await settings();
  } catch (error) {
    console.warn(`[job-discovery] the Job discovery sources and sites could not be read, every source is searched: ${error instanceof Error ? error.message : String(error)}`);
    return DEFAULT_JOB_DISCOVERY_SETTINGS;
  }
}

export function createJobDiscovery(options: JobDiscoveryOptions): JobDiscovery {
  const clock = options.clock ?? realClock;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const forbiddenSites: readonly string[] = options.forbiddenSites ?? FORBIDDEN_SITES;

  return {
    async discover({ candidateId, profileId, criteria, onEvent, onMetrics, signal }) {
      const startedAt = clock.now();
      const budget: JobDiscoveryBudget = { ...DEFAULT_BUDGET, ...(typeof options.budget === "function" ? options.budget() : options.budget) };
      const web: WebSearchSettings = { ...DEFAULT_WEB_SEARCH_SETTINGS, ...(typeof options.search === "function" ? options.search() : options.search) };
      /**
       * What each web search asks of the provider, where it can: no forbidden site (none could be read, and most are
       * listing pages, #105), postings of the last 30 days by default (older ones are dropped), in France by default,
       * and as many results as the web search's settings say (#402).
       */
      const searchFilters: SearchFilters = { excludeDomains: [...forbiddenSites], maxAgeDays: web.maxPostingAgeDays, country: web.country, maxResults: web.resultsPerQuery };
      const tooOld = (postedAt: Date | undefined, now: Date) => isPostingTooOld(postedAt, now, web.maxPostingAgeDays);
      const settings = await readSettings(options.settings);
      const industries = await readIndustries(options.industries);
      const configuredFranceTravail = typeof options.franceTravail === "function" ? options.franceTravail() : options.franceTravail;
      const franceTravail = settings.sources.france_travail ? configuredFranceTravail : null;
      const configuredFantasticJobs = typeof options.fantasticJobs === "function" ? options.fantasticJobs() : options.fantasticJobs;
      const fantasticJobs = settings.sources.fantastic_jobs ? configuredFantasticJobs : null;
      /** Job discovery sites searched on purpose; a forbidden site never is, whatever the settings say. */
      const searchedSites = settings.sites.filter((site) => site.enabled && !isForbiddenSite(site.domain, forbiddenSites)).map((site) => site.domain);
      const disabledSites = settings.sites.filter((site) => !site.enabled).map((site) => site.domain);
      const onDisabledSite = (url: string) => {
        try {
          const { hostname } = new URL(url);
          return disabledSites.some((domain) => isOnDomain(hostname, domain));
        } catch {
          return false;
        }
      };
      const fetch = options.fetch ?? globalThis.fetch;
      const fetcher = createPoliteFetcher({
        fetch: options.externalApis ? recordingSiteFetch(fetch, options.externalApis) : fetch,
        userAgent,
        forbiddenSites,
        timeoutMs: 15_000,
        maxBytes: 3 * 1024 * 1024,
        clock,
      });
      const found = new Map<string, JobOffer>();
      /** Set while the Target Companies are visited: what their searches and pages cost is their item (#408). */
      let visitingTargets = false;
      const ai = costing(stoppable(options.ai, signal), (eur, item) => {
        report.costEur += eur;
        report.costByItem[visitingTargets ? "target_companies" : item] += eur;
      });
      const run = createProvenanceRecorder(ai, { now: () => new Date(clock.now()), onEvent });
      const report: DiscoveryReport = {
        jobOffers: [],
        skipped: [],
        funnel: { providerUrls: 0, fetched: 0, extracted: 0, alreadyStored: 0 },
        costEur: 0,
        franceTravail: { status: "off", offers: 0, calls: 0 },
        fantasticJobs: { status: "off", offers: 0, calls: 0, costEur: 0 },
        searchFallback: null,
        searches: [],
        newJobOffers: 0,
        stopReason: "exhausted",
        targetCompanies: { laBonneBoite: "off", calls: 0, visited: 0, offers: 0 },
        costByItem: { page_reading: 0, plan: 0, web_search: 0, target_companies: 0 },
        run,
      };
      /** The Job Offers this run stored for the first time. */
      const created = new Set<string>();
      /** The run's web searches: once the Search provider fails, the rest go to its fallback (ADR-0043). */
      const webSearches = createWebSearchRun();
      /** The steps of one search or one page read, for the Provenance of the Job Offers it leads to: steps of the run too. */
      const recording = () => run.part();
      /** `howFound`, the steps that led to a Job Offer, on the site of its page `url`. */
      const onItsPage = (howFound: Provenance | null, url: string) => {
        const page = recording();
        page.site(url);
        return joinProvenance(howFound, page.provenance());
      };
      const [queryWording, offerReading] = await Promise.all([
        taskRun(options.taskPlaybooks, "job-search-queries", options.ai),
        servedTaskRun(options.taskPlaybooks, "job-offer-reading", options.ai),
      ]);
      const offerReadingInstructions = offerReading?.instructions() ?? null;
      // Without its Search provider's key, the web search is skipped like a disabled source (#399); the other sources run.
      let webSearch = settings.sources.web_search;
      if (webSearch && !options.ai.webSearchAvailable(queryWording.searchRoute)) {
        webSearch = false;
        console.warn("[job-discovery] the web search is unavailable (its Search provider's key is missing): skipped, the other sources are searched");
      }
      const { funnel, skipped } = report;
      /**
       * Where each active source stands (#1001), in DISCOVERY_SOURCES' order: the job APIs configured and on, the web
       * search when it can run, the ATS APIs when on and something can lead to them (the web search, Target Companies);
       * the Target Companies join once the run has some to visit.
       */
      const sourceStates = new Map<DiscoverySource, LiveSourceState>();
      const targetsConfigured = Boolean(profileId && (typeof options.targetCompanies === "function" ? options.targetCompanies() : options.targetCompanies));
      const active: Record<DiscoverySource, boolean> = {
        france_travail: Boolean(franceTravail),
        fantastic_jobs: Boolean(fantasticJobs),
        web_search: webSearch,
        ats_apis: settings.sources.ats_apis && (webSearch || targetsConfigured),
        target_companies: false,
      };
      for (const source of DISCOVERY_SOURCES) if (active[source]) sourceStates.set(source, "waiting");
      /** What the run has measured so far, to `onMetrics`. */
      const measuredSoFar = () =>
        onMetrics?.({
          step: "search",
          sources: DISCOVERY_SOURCES.flatMap((source) => {
            const state = sourceStates.get(source);
            return state ? [{ source, state }] : [];
          }),
          pagesRead: funnel.fetched,
          offersAnalysed: found.size,
          matched: null,
          jobOfferIds: [...found.keys()],
        });
      /** The sources searched at least once: one refusing or failing for another location still was (as its metrics say). */
      const searchedOnce = new Set<DiscoverySource>();
      /** A source's new state, measured. */
      const sourceIs = (source: DiscoverySource, state: LiveSourceState) => {
        if (state === "searched") searchedOnce.add(source);
        const now = (state === "refused" || state === "failed") && searchedOnce.has(source) ? "searched" : state;
        if (sourceStates.get(source) === now) return;
        sourceStates.set(source, now);
        measuredSoFar();
      };
      /** A page read: counted, and measured. */
      const pageRead = () => {
        funnel.fetched++;
        measuredSoFar();
      };
      measuredSoFar();
      /** The share of the budget the location being searched may use up to (k/n for the k-th of n locations). */
      let share = 1;
      // The Candidate stopping the run spends it too: no step starts after.
      /** The limit of the budget's `part` reached first, in the order Job Offers, spend, duration; null while none is. */
      const limitReached = (part: number): DiscoveryStopReason | null => {
        if (found.size >= budget.jobOffers * part) return "job_offers";
        if (report.costEur >= budget.spendEur * part) return "spend";
        if (clock.now() - startedAt >= budget.seconds * 1000 * part) return "duration";
        return null;
      };
      const budgetSpent = () => signal?.aborted === true || limitReached(share) !== null;
      /** Why the run ended (#404, #408): stopped by the Candidate, the whole budget's first limit reached (whichever location it ended on), else its searches ran out. */
      const ended = (): DiscoveryStopReason => (signal?.aborted ? "stopped" : (limitReached(1) ?? "exhausted"));
      /**
       * Each ATS API URL's answer in this run: an Ashby board, or a Teamtailor careers site's feed, holds all its
       * employer's postings, downloaded once.
       */
      const atsAnswers = new Map<string, Promise<JsonResult>>();
      const fetchAtsJson = (api: string) => {
        let answer = atsAnswers.get(api);
        if (!answer) atsAnswers.set(api, (answer = fetcher.json(api)));
        return answer;
      };
      const atsFeeds = new Map<string, Promise<FeedResult>>();
      const fetchAtsFeed = (feed: string) => {
        let answer = atsFeeds.get(feed);
        if (!answer) atsFeeds.set(feed, (answer = fetcher.feed(feed)));
        return answer;
      };
      /** URLs looked at in this run, so a posting a listing page links to is not read twice. */
      const seen = new Set<string>();
      const storedAt = (url: string) => options.jobOffers.findBySourceUrl(url).catch(() => null);
      /**
       * Lists a Job Offer stored by an earlier run (or earlier in this one) that `url` leads to, unless its Posting
       * date is now more than 30 days ago: the freshness rule holds for every Job Offer a Job Search finds, stored or not.
       */
      const alreadyStored = (url: string, jobOffer: JobOffer) => {
        if (tooOld(jobOffer.postedAt, new Date(clock.now()))) {
          skipped.push({ url, reason: "too_old" });
          return;
        }
        found.set(jobOffer.id, jobOffer);
        if (lacksOfferFields(jobOffer) && !toRead.has(jobOffer.id) && !created.has(jobOffer.id)) toRead.set(jobOffer.id, null);
        funnel.alreadyStored++;
        measuredSoFar();
      };
      /**
       * The Job Offers this run found stored (or stored completed) that lack a required field (#1382), to have their text
       * read once the searches are done: by id, what this run's AI already read from the same text (a stated posting
       * completed before it was captured, the AI having answered), else null.
       */
      const toRead = new Map<string, { fields: OfferFields; provenance: Provenance | null } | null>();
      /**
       * Reads the text of the Job Offers in `toRead`, each at most once ever (`fillFromText`, the mark of a Match Score's
       * second phase), as the `offer_analysis` task of the run's Candidate, a step added to its Provenance; one this run
       * read already is stored as read, with no second call, whatever: even when the run stopped or its budget is spent. No
       * new reading once the Candidate stopped the run, or its spend or duration ran out: the offer is left to be read.
       * A reading failing leaves the offer as found: the next run reads it again.
       */
      const readStoredTexts = async () => {
        const fill = options.jobOffers.fillFromText;
        if (!fill) return;
        for (const [id, already] of toRead) {
          if (!already && (signal?.aborted || report.costEur >= budget.spendEur || clock.now() - startedAt >= budget.seconds * 1000)) continue;
          const filled = await fill
            .call(options.jobOffers, id, async (stored) => {
              if (already) return { ...already.fields, ...(already.provenance && { provenance: already.provenance }) };
              const reading = recording();
              if (stored.source.url) reading.site(stored.source.url);
              const fields = await readOfferFields(reading.aiFor("read_job_page"), { candidateId, jobOffer: stored, reading: offerReadingInstructions });
              return { ...fields, provenance: reading.provenance() };
            })
            .catch((error: unknown) => {
              console.warn(`[job-discovery] a stored Job Offer's text could not be read: ${error instanceof Error ? error.message : error}`);
              return null;
            });
          const listed = found.get(id);
          if (filled && listed) {
            const read: Partial<JobOffer> = {};
            for (const key of READ_FIELDS) if (filled[key] !== undefined) Object.assign(read, { [key]: filled[key] });
            found.set(id, { ...listed, ...read });
          }
        }
      };

      /**
       * Stores the posting read at `url` as a Job Offer (or finds the one stored for it), unless its Posting date is
       * more than 30 days ago. That date is the one its ATS or its JobPosting data states, else the search provider's
       * (`searchDate`, weaker: it may be when the page was last updated); a date in the future is no date.
       * The store may answer with a Job Offer stored earlier with the same text (a mirror, an aggregator): that one
       * keeps its own Posting date, so the rule is applied to it too. `howFound`: the steps that led to it, for its Provenance.
       * `employerUrl`: the company URL a job board's feed states for it, for its Official domain (#1263).
       * `complete`: `details` are what a stated posting states (an ATS's API, #1357; a JobPosting on a Target Company's
       * careers page, a Fantastic.jobs posting, #1363): what they do not state (skills, experience, place, salary, contract, remote work) is read
       * by the AI from the posting's text first, a step of its Provenance.
       */
      const capture = async (url: string, read: JobOfferDetails, searchDate: Date | undefined, howFound: Provenance | null, employerUrl?: string, complete = false) => {
        const now = new Date(clock.now());
        const postedAt = believablePostingDate(read.postedAt, now) ?? believablePostingDate(searchDate, now);
        if (tooOld(postedAt, now)) {
          skipped.push({ url, reason: "too_old" });
          return;
        }
        funnel.extracted++;
        let details = read;
        /** What the AI read from this posting's text, when it did: the same text stored is then not read again (#1382). */
        let readNow: { fields: OfferFields; provenance: Provenance | null } | null = null;
        if (complete) {
          const completing = recording();
          const completion = await readMissingOfferFields(completing.aiFor("read_job_page"), read, { candidateId });
          details = completion.details;
          const completed = completing.provenance();
          // Only a reading the AI answered: one that failed leaves the offer to be read (#1382).
          if (completion.read) readNow = { fields: details, provenance: completed };
          howFound = joinProvenance(howFound, completed);
        }
        const { summary, sector, subsector, ...untrusted } = details;
        // Its Posting date, read above, is trusted alone.
        delete untrusted.postedAt;
        // The Posting date is what the worker read from the source itself, and the Job Offer Summary what its AI wrote
        // from the page: trusted, unlike anything a browser sends.
        const provenance = onItsPage(howFound, url);
        const trusted = {
          ...(postedAt && { postedAt }),
          ...(summary && { summary }),
          ...(sector && { sector }),
          ...(subsector && { subsector }),
          ...(provenance && { provenance }),
          ...(employerUrl && { employerUrl }),
        };
        const captured = await options.jobOffers.capture({ source: { url }, ...untrusted }, "candidate", trusted);
        if (!captured.ok) skipped.push({ url, reason: "invalid" });
        else if (tooOld(captured.jobOffer.postedAt, now)) skipped.push({ url, reason: "too_old" });
        else {
          const { jobOffer } = captured;
          found.set(jobOffer.id, jobOffer);
          if (captured.created) created.add(jobOffer.id);
          // Stored now from a text the AI read: marked read. Found stored by an earlier run (with its fields of before): read,
          // once (#1382). One this run stored (a mirror of a posting it read) is read by a later run, or when shown.
          if (lacksOfferFields(jobOffer) && !toRead.get(jobOffer.id)) {
            const sameText = readNow !== null && jobOffer.content.trim() === read.content.trim();
            if (sameText) toRead.set(jobOffer.id, readNow);
            else if (!captured.created && !created.has(jobOffer.id)) toRead.set(jobOffer.id, null);
          }
          report.newJobOffers = created.size;
          measuredSoFar();
        }
      };

      /**
       * Reads one page, and when `follow` and it is a listing page, the postings it links to.
       * `searchDate`: the date the search provider states for it; `howFound`: the steps that led to it.
       * `careers`: a Target Company's careers page (#1363, #1366): as on its ATS board, only its postings for the job are
       * taken, at most MAX_POSTINGS_PER_TARGET_COMPANY: a link whose text names another job is never followed, and a
       * posting whose own title (its JobPosting's, its heading's, else the AI's reading) is not for the job is set aside
       * before the AI reads it, or else before it is captured; what a taken posting's JobPosting does not state is read by
       * the AI from its text before it is captured, as an ATS posting's is; one the AI read already is not read again; one
       * stored already (at its URL or where it redirects) is set aside by its stored title too, before it is taken.
       */
      const read = async (url: string, follow: boolean, searchDate: Date | undefined, howFound: Provenance | null, careers?: CareersPageVisit): Promise<void> => {
        if (seen.has(url)) return;
        seen.add(url);
        /** Whether a posting titled so is set aside, not for the job of the careers page's Target Company being read. */
        const offTheJob = (title: string | undefined) => careers !== undefined && title !== undefined && !isForTheJob(title, careers.titles);
        const take = () => {
          if (careers) careers.taken++;
        };
        if (onDisabledSite(url)) {
          skipped.push({ url, reason: "site_disabled" });
          return;
        }
        // A posting stored by an earlier run (or earlier in this one) is set aside by its stored title as any other.
        const known = await storedAt(url);
        if (known) {
          if (offTheJob(known.title)) return;
          take();
          alreadyStored(url, known);
          return;
        }
        // A Greenhouse, Lever, Ashby or Teamtailor posting is read through its ATS's public API, which states its date and status;
        // when that API cannot be read, its page is read below like any other.
        const reading = recording();
        const atsTool = settings.sources.ats_apis ? atsToolOf(url) : null;
        const ats = atsTool ? await reading.step({ tool: atsTool }, () => readAtsPosting(url, { fetchJson: fetchAtsJson, fetchFeed: fetchAtsFeed, now: new Date(clock.now()), maxAgeDays: web.maxPostingAgeDays })) : null;
        // Its API answered (a posting, or why none) or could not be read: consulted either way (#1001).
        if (atsTool) sourceIs("ats_apis", ats ? "searched" : "failed");
        if (ats) {
          if (!ats.ok) {
            skipped.push({ url, reason: ats.reason });
            return;
          }
          pageRead();
          if (offTheJob(ats.details.title)) return;
          take();
          await capture(url, ats.details, searchDate, joinProvenance(howFound, reading.provenance()), undefined, true);
          return;
        }
        // A result can redirect to a page captured earlier (in this run or before): use that Job Offer.
        const page = await reading.step({ tool: pageReadTool(url) }, () => fetcher.page(url, storedAt));
        if (page.ok === "known") {
          if (offTheJob(page.known.title)) return;
          take();
          alreadyStored(url, page.known);
          return;
        }
        if (!page.ok) {
          skipped.push({ url, reason: page.reason });
          return;
        }
        pageRead();
        // The postings of a listing page are read too, one level only, while the budget lasts; a careers page's, those
        // its links do not show to be for another job, while fewer than its Target Company's most are taken.
        const listed = follow ? listingPagePostings(page) : [];
        const links = careers
          ? listed
              .filter(({ text }) => isLinkForTheJob(text, careers.titles) !== false)
              .slice(0, MAX_CAREERS_PAGE_READS)
              .map((posting) => posting.url)
          : follow
            ? listingPageLinks(page)
            : [];
        const followListing = async () => {
          for (const link of links) {
            if (budgetSpent() || (careers && careers.taken >= MAX_POSTINGS_PER_TARGET_COMPANY)) break;
            await read(link, false, undefined, joinProvenance(howFound, reading.provenance()), careers);
          }
        };
        // A page asking not to be indexed is never a Job Offer; its links may still be followed, unless it says nofollow.
        if (metaRobots(page.html).some((value) => /\b(noindex|none)\b/.test(value))) {
          skipped.push({ url, reason: "robots" });
          await followListing();
          return;
        }
        let details = readJobPosting(page.html);
        // Its JobPosting's details, else the AI's reading of its text, never read by the AI a second time.
        const stated = details !== null;
        if (!details && listed.length > 0) {
          skipped.push({ url, reason: "not_a_job_offer" });
          await followListing();
          return;
        }
        const title = statedJobTitle(page.html);
        // A posting for another job is set aside before the AI reads it, when its page states its title.
        if (offTheJob(details?.title ?? title?.title)) return;
        if (!details && countJobPostings(page.html) <= 1) details = await readJobPage(reading.aiFor("read_job_page"), candidateId, htmlToText(page.html), offerReadingInstructions, title);
        if (!details) {
          skipped.push({ url, reason: "not_a_job_offer" });
          return;
        }
        if (offTheJob(details.title)) return;
        take();
        await capture(page.url, details, searchDate, joinProvenance(howFound, reading.provenance()), undefined, careers !== undefined && stated);
      };

      /**
       * A job API's offers (France Travail's, Fantastic.jobs') for the Search Criteria, no more than the budget's Job
       * Offers left, each captured like a posting read (at its page, dated by the API) or found stored, and counted in
       * its part of the report; a Fantastic.jobs posting captured completed by the AI (#1363), never one too old nor one
       * stored. Never throws. `tool`: the API, as its offers' Provenance names it.
       */
      const searchJobApi = async (api: JobApi, tool: StepTool, metrics: FranceTravailMetrics | FantasticJobsMetrics, location: string) => {
        const before = found.size;
        const max = Math.max(Math.ceil(budget.jobOffers * share) - found.size, 1);
        const searching = recording();
        const source: DiscoverySource = tool === "france-travail" ? "france_travail" : "fantastic_jobs";
        sourceIs(source, "searching");
        const result = await searching.step({ tool }, () => api.search(criteria, { max, now: new Date(clock.now()), location }));
        sourceIs(source, result.ok ? "searched" : result.reason);
        const searched = searching.provenance();
        metrics.calls += result.calls;
        if (result.ok && result.costEur !== undefined && "costEur" in metrics) metrics.costEur = Math.round((metrics.costEur + result.costEur) * 1e6) / 1e6;
        // One location searched is enough for the run to have searched the API.
        if (metrics.status !== "searched") metrics.status = result.ok ? "searched" : result.reason;
        for (const offer of result.ok ? result.offers : []) {
          if (budgetSpent()) break;
          if (seen.has(offer.url)) continue;
          seen.add(offer.url);
          const known = await storedAt(offer.url);
          if (known) alreadyStored(offer.url, known);
          // A Fantastic.jobs posting is a stated posting: what its feed does not state is read by the AI (#1363).
          else await capture(offer.url, offer.details, undefined, searched, offer.employerUrl, tool === "fantastic-jobs");
        }
        metrics.offers += found.size - before;
      };

      /** URLs the provider gave in this run, each counted once in the funnel. */
      const providerUrls = new Set<string>();
      /** The job titles to search, planned once for every location. */
      let plan: Awaited<ReturnType<AiLayer["planJobSearch"]>> | undefined;

      /** Whether this run has visited its Target Companies: once a run, whatever its locations. */
      let targetsVisited = false;
      /**
       * The Profile's Target Companies (#406): each one's careers site read when known, else one web search « title +
       * company », whose results are read like any others and may show its careers site, then kept. Never throws but
       * when the run is stopped.
       */
      const visitTargetCompanies = async () => {
        if (targetsVisited) return;
        targetsVisited = true;
        const targets = typeof options.targetCompanies === "function" ? options.targetCompanies() : options.targetCompanies;
        if (!targets || !profileId || budgetSpent()) return;
        visitingTargets = true;
        try {
          await visitEach(targets, profileId);
        } finally {
          visitingTargets = false;
        }
      };
      const visitEach = async (targets: TargetCompanies, profileId: string) => {
        const metrics = report.targetCompanies;
        const before = found.size;
        const now = () => new Date(clock.now());
        const forRun = await targets.forRun({ candidateId, profileId, criteria, now: now(), step: (work) => recording().step({ tool: "france-travail" }, work) });
        Object.assign(metrics, { laBonneBoite: forRun.laBonneBoite.status, calls: forRun.laBonneBoite.calls });
        // A source of the run only when the Profile has Target Companies to visit (#1001).
        if (forRun.visits.length > 0) sourceIs("target_companies", "searching");
        const visited: TargetCompanyVisit[] = [];
        /** Those the register said are not companies: not visited, but recorded as such, never to be picked again. */
        const notCompanies: TargetCompanyVisit[] = [];
        const titles = plan?.queries.map((query) => query.title) ?? [criteria.targetRole];
        let searchable = webSearch;
        for (const visit of forRun.visits) {
          if (budgetSpent()) break;
          if (visit.careersSite) {
            visited.push(visit);
            await readCareersSite(visit.careersSite, titles);
            continue;
          }
          // Without a careers site, one web search, as long as the run can search the web, and only under a company's
          // name: the register is asked first, and a sole trader's name (a private person's) never leaves (ADR-0007).
          const first = plan?.queries[0];
          if (!searchable || !first) continue;
          const searching = recording();
          const vetted = await targets.webSearchName(visit, (work) => searching.step({ tool: "recherche-entreprises" }, work));
          if ("refused" in vetted) {
            // The register's definite « not a company » is kept: else it would take one of the run's places, and one
            // register call, in every run. The register unreachable, it stays due, asked again next run.
            if (vetted.refused === "not_a_company") notCompanies.push(visit);
            continue;
          }
          const employer = vetted.name;
          visited.push(visit);
          try {
            const search = await searching.ai
              .searchWeb({ candidateId, criteria, query: first, employer, filters: searchFilters, route: queryWording.searchRoute, warnings: queryWording.warnings, run: webSearches })
              .finally(() => (report.searchFallback = webSearches.fallback));
            const searched = searching.provenance();
            const results = searchResultUrls(search);
            const careersSite = results.map((url) => careersSiteOf(url, visit.name)).find((site) => site !== null);
            if (careersSite) await targets.keepCareersSite(visit, careersSite, now());
            const fresh = results.filter((url) => !providerUrls.has(url));
            for (const url of fresh) providerUrls.add(url);
            funnel.providerUrls = providerUrls.size;
            // Recorded for Activité › Recherches (#404) before its pages are read, as the plan's searches are.
            const fallback = webSearches.fallback;
            const recorded: DiscoverySearch = {
              kind: "target_company",
              site: employer,
              queries: search.queries ?? [],
              page: 1,
              provider: search.provider,
              fallback: fallback !== null && search.provider === fallback.to,
              results: results.length,
              newJobOffers: 0,
              costEur: Math.round(search.costEur * 1e6) / 1e6,
            };
            report.searches.push(recorded);
            const createdBefore = created.size;
            for (const url of fresh) {
              if (budgetSpent()) break;
              await read(url, true, search.sourceDates?.[url], searched);
              recorded.newJobOffers = created.size - createdBefore;
            }
          } catch (error) {
            if (signal?.aborted) throw error;
            // The web search failing leaves the other Target Companies' careers sites to read; the run goes on.
            searchable = false;
            if (error instanceof WebSearchUnavailable) webSearch = false;
            console.warn(`[job-discovery] a Target Company's web search failed, the others are not searched: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
        metrics.visited = visited.length;
        if (forRun.visits.length > 0) sourceIs("target_companies", "searched");
        metrics.offers = found.size - before;
        await targets.visited(profileId, visited, now());
        await targets.notACompany(profileId, notCompanies, now());
      };

      /**
       * A Target Company's careers site: its ATS board read through the ATS's API, its postings for the Profile's job
       * (`titles`) captured, at most MAX_POSTINGS_PER_TARGET_COMPANY; any other careers page read like a listing page,
       * with the same filter and the same most (#1366).
       */
      const readCareersSite = async (site: string, titles: string[]) => {
        const reading = recording();
        const board = await careersSiteBoard(site, {
          atsApis: settings.sources.ats_apis,
          fetchJson: fetchAtsJson,
          fetchFeed: fetchAtsFeed,
          now: new Date(clock.now()),
          maxAgeDays: web.maxPostingAgeDays,
          step: (tool, work) => reading.step({ tool }, work),
        });
        if (board.tool) sourceIs("ats_apis", board.read === "page" ? "failed" : "searched");
        if (board.read === "page") {
          // No board, or its API could not be read: the page itself, as a listing page, its postings for the job alone,
          // at most MAX_POSTINGS_PER_TARGET_COMPANY (#1366), completed (#1363).
          await read(site, true, undefined, null, { titles, taken: 0 });
          return;
        }
        if (board.read === "refused") {
          skipped.push({ url: site, reason: board.reason });
          return;
        }
        const howFound = reading.provenance();
        for (const posting of board.postings.filter((each) => isForTheJob(each.details.title, titles)).slice(0, MAX_POSTINGS_PER_TARGET_COMPANY)) {
          if (budgetSpent()) break;
          if (seen.has(posting.url)) continue;
          seen.add(posting.url);
          pageRead();
          const known = await storedAt(posting.url);
          if (known) alreadyStored(posting.url, known);
          else await capture(posting.url, posting.details, undefined, howFound, undefined, true);
        }
      };

      /** The web searches for one location, within its share of the budget. */
      const searchTheWeb = async (location: string) => {
        plan ??= await run.ai.planJobSearch({
          candidateId,
          criteria,
          instructions: {
            titles: queryWording.instructions("intitulés"),
            openings: { fr: queryWording.text("requête fr"), en: queryWording.text("requête en") },
          },
          // Its searches go to the web-search provider the task Playbook names (else the configured one): paged as it pages.
          route: queryWording.searchRoute,
          // As many job titles per language, in the languages, the web search's settings say (#402).
          shape: { titlesPerLanguage: web.titlesPerLanguage, languages: web.queryLanguages },
        });
        // The plan's queries go in as few calls as the provider takes; each Job discovery site is searched on purpose
        // too: the plan's first query, restricted to it.
        const first = plan.queries[0];
        const planned: PlannedSearch[] = [
          ...inGroupsOf(plan.queries, plan.queriesPerCall).map((queries) => ({ queries })),
          ...(first ? searchedSites.map((site) => ({ queries: [first], site })) : []),
        ];
        const pager = searchPages(planned, plan.pages);
        for (let next = pager.next(); next && !budgetSpent(); next = pager.next()) {
          const before = found.size;
          const { queries, site } = next.query;
          // The Target Companies come after the plan's queries, before the Job discovery sites (#406).
          if (site && !targetsVisited) {
            await visitTargetCompanies();
            if (budgetSpent()) break;
          }
          const filters = site ? { ...searchFilters, includeDomains: [site] } : searchFilters;
          const searching = recording();
          const search = await searching.ai
            .searchWeb({ candidateId, criteria, queries, page: next.page, filters, location, route: queryWording.searchRoute, industries, warnings: queryWording.warnings, run: webSearches })
            .finally(() => (report.searchFallback = webSearches.fallback));
          const searched = searching.provenance();
          // The answer text only points at pages to read: a Job Offer always comes from a page read.
          const given = searchResultUrls(search);
          const fresh = given.filter((url) => !providerUrls.has(url));
          for (const url of fresh) providerUrls.add(url);
          funnel.providerUrls = providerUrls.size;
          // Recorded before its pages are read, so a run failing while reading them still lists it.
          const fallback = webSearches.fallback;
          const recorded: DiscoverySearch = {
            kind: site ? "site" : "plan",
            ...(site ? { site } : {}),
            queries: search.queries ?? [],
            page: next.page,
            provider: search.provider,
            fallback: fallback !== null && search.provider === fallback.to,
            results: given.length,
            newJobOffers: 0,
            costEur: Math.round(search.costEur * 1e6) / 1e6,
          };
          report.searches.push(recorded);
          const createdBefore = created.size;
          for (const url of fresh) {
            if (budgetSpent()) break;
            await read(url, true, search.sourceDates?.[url], searched);
            recorded.newJobOffers = created.size - createdBefore;
          }
          pager.gave(next, found.size - before);
        }
      };

      try {
        const { locations } = criteria;
        // Fantastic.jobs is searched once a run, at the first location the budget leaves room for: every call
        // spends one of its plan's API requests (a hard limit) and its jobs Jobs credits (ADR-0031).
        let fantasticJobsSearched = false;
        for (const [index, location] of locations.entries()) {
          share = (index + 1) / locations.length;
          if (franceTravail && !budgetSpent()) await searchJobApi(franceTravail, "france-travail", report.franceTravail, location);
          if (fantasticJobs && !fantasticJobsSearched && !budgetSpent()) {
            fantasticJobsSearched = true;
            await searchJobApi(fantasticJobs, "fantastic-jobs", report.fantasticJobs, location);
          }
          if (!budgetSpent() && webSearch) {
            try {
              sourceIs("web_search", "searching");
              await searchTheWeb(location);
              sourceIs("web_search", "searched");
            } catch (error) {
              // Its key cleared during the run: the web search is skipped from now on, as when unavailable at its start.
              if (!(error instanceof WebSearchUnavailable)) throw error;
              webSearch = false;
              sourceIs("web_search", "failed");
              console.warn(`[job-discovery] the web search became unavailable during the run: ${error.message}`);
            }
          }
          // Without Job discovery sites (or without the web search), the Target Companies come after the plan's queries.
          if (!budgetSpent()) await visitTargetCompanies();
        }
      } catch (error) {
        report.jobOffers = [...found.values()];
        // Stopped by the Candidate, the AI call on its way broke: the run reports what it found, as when stopped between steps.
        if (signal?.aborted) {
          report.stopReason = "stopped";
          // What this run read already is stored as read: no new reading.
          await readStoredTexts();
          report.jobOffers = [...found.values()];
          return report;
        }
        report.stopReason = "failed";
        throw new JobDiscoveryError(report, error);
      }
      // Why the searches ended, then the stored offers' texts read (within what the budget has left, ./readStoredTexts).
      report.stopReason = ended();
      await readStoredTexts();
      report.jobOffers = [...found.values()];
      return report;
    },
  };
}

/** The AI layer, each call it sends stopped once `signal` aborts (#331). Without a signal, the layer itself. */
function stoppable(ai: AiLayer, signal: AbortSignal | undefined): AiLayer {
  if (!signal) return ai;
  return {
    generate: (request) => ai.generate({ ...request, signal }),
    // The job title step is short, and never fails: it runs to its end.
    planJobSearch: (request) => ai.planJobSearch(request),
    searchWeb: (request) => ai.searchWeb({ ...request, signal }),
    searchCompany: (request) => ai.searchCompany({ ...request, signal }),
    lookUpWeb: (request) => ai.lookUpWeb({ ...request, signal }),
    searchCompanyNews: (request) => ai.searchCompanyNews({ ...request, signal }),
    searchCompanyNewsWithCall: (request) => ai.searchCompanyNewsWithCall({ ...request, signal }),
    agentModels: () => ai.agentModels(),
    searchModels: () => ai.searchModels(),
    webSearchAvailable: (route) => ai.webSearchAvailable(route),
    forEval: () => stoppable(ai.forEval(), signal),
  };
}

/**
 * The AI layer, telling `spend` what AI Usage recorded each call made through it cost, in € (#403): the run's budget
 * spends the same cost, each billed unit at the price in use, never an estimate of its own.
 */
function costing(ai: AiLayer, spend: (eur: number, item: RunCostItem) => void): AiLayer {
  return {
    // Job discovery generates text only to read a page.
    async generate(request) {
      const result = await ai.generate(request);
      spend(result.costEur, "page_reading");
      return result;
    },
    async planJobSearch(request) {
      const plan = await ai.planJobSearch(request);
      if (plan.call) spend(plan.call.costEur, "plan");
      return plan;
    },
    async searchWeb(request) {
      const result = await ai.searchWeb(request);
      spend(result.costEur, "web_search");
      return result;
    },
    async searchCompany(request) {
      const result = await ai.searchCompany(request);
      spend(result.costEur, "web_search");
      return result;
    },
    // Only the AI Coach looks up the web (#1159), and only a Company Dossier searches for Company News: Job discovery never does.
    lookUpWeb: (request) => ai.lookUpWeb(request),
    searchCompanyNews: (request) => ai.searchCompanyNews(request),
    searchCompanyNewsWithCall: (request) => ai.searchCompanyNewsWithCall(request),
    agentModels: () => ai.agentModels(),
    searchModels: () => ai.searchModels(),
    webSearchAvailable: (route) => ai.webSearchAvailable(route),
    forEval: () => costing(ai.forEval(), spend),
  };
}
