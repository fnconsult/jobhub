/**
 * The Employer lookup (« Recherche chez l'employeur », ADR-0136, #1316): an alert's offer Email intake cannot read (its
 * link on a Forbidden site, or its public source unread) looked for at the company the email names for it, before it is
 * left « À capturer ». Never for a recruiter's message (the caller asks only for an alert's offers).
 *
 *   const lookup = await createEmployerLookup({ sources, memory, caps, companies, fetch }).forEmail(); // null: the source is off
 *   const outcome = await lookup.lookUp({ link, offer, candidateId, receivedAt, now }, part);
 *   // { found, foundBy, site } | { remembered: { jobOfferId, foundBy } } | { notFound: reason, remembered? }
 *   // or throws EmployerLookupUnavailable (retryable): a transient failure, the email is tried again
 *
 * The chain, in the email's reading try, stopping at the first definite answer:
 *  0. the lookup memory, by the job board's link: found (its Job Offer) or not found (why, for 7 days): nothing else;
 *  1. the company the email names: its employer, else the recruiting firm (intermediary) that publishes it;
 *  2. the daily caps, per Linked mailbox and for the platform (an answer from memory counted against neither);
 *  3. the company register (`resolve` of the Target Companies): its company key, and whether it is a company;
 *  4. what Jobbbox already knows for that key: its Careers site (`company_careers_site`), else its Official domain when
 *     an Administrator, its Company Dossier or a Careers site gave it (never a job board's feed): its home page's
 *     careers page. Never guessed (ADR-0128);
 *  5. that site read: an ATS board through its public API (`careersSiteBoard`: Greenhouse, Lever, Ashby), else its
 *     page as a listing page (`careersPagePostings`: JSON-LD, else the AI reading), politely (ADR-0002);
 *  6. the matching, by rules only (`matchEmployerPosting`): the one posting that is the offer, or none.
 * Steps 3, 5 and 6 are steps of the offer's Provenance (the register, each API or page read, `employer_match`).
 *
 * A transient failure (the register, a site or an API that did not answer) throws EmployerLookupUnavailable and is not
 * remembered. A definite answer is remembered (but the cap reached): no company named, not a company, no careers site
 * known, no posting matching, several matching. The found one is remembered by the caller, once its Job Offer exists:
 * the job board's link becomes its Job board alias.
 *
 * What leaves Jobbbox is public and names no Candidate: the company's name (to the register), then the requests of a
 * polite reader to the employer's site or ATS. Never the email's text.
 */
import type { AiLayer, EmailOffer, ProvenanceRecorder } from "@jobhub/ai";
import { FORBIDDEN_SITES, type EmployerLookupFinder, type ExternalApiLog, type JobDiscoverySource } from "@jobhub/shared";
import { createPoliteFetcher, DEFAULT_USER_AGENT, recordingSiteFetch, type Clock } from "@jobhub/shared/page-reading";
import type { EmployerLookupCaps, EmployerLookupMiss, EmployerLookups } from "@jobhub/web/email-intake/employer-lookups";
import type { ResolvedTargetCompany } from "@jobhub/web/target-companies";
import { careersPagePostings, CareersPageUnread, careersSiteBoard, type CareersSitePosting, type ReadingStep } from "../careers-site-reading";
import { matchEmployerPosting, type FoundPosting } from "./employer-match";

/** A transient failure of the lookup: the email is tried again, as for an unread source. */
export class EmployerLookupUnavailable extends Error {
  constructor(why: string, options?: { cause?: unknown }) {
    super(`Employer lookup unavailable: ${why}`, options);
    this.name = "EmployerLookupUnavailable";
  }
}

/** Where a company's postings are read: its Careers site, else its home page (its Official domain). */
export type KnownCareersSite = { careersSite: string } | { home: string };

/** What the lookup knows of companies: the register's answer for a name, and the careers site known for a company. */
export interface EmployerLookupCompanies {
  /** The company `name` is, in the register; throws when the register does not answer. */
  resolve(name: string): Promise<ResolvedTargetCompany>;
  /** The company's Careers site, else its Official domain from `admin`, `dossier` or `careers_site`; null for none. */
  careersSite(companyKey: string): Promise<KnownCareersSite | null>;
}

/**
 * What the lookup knows of companies, from the Target Companies' register and the companies' Official domains: the
 * register's answer, which throws when it does not answer; the Careers site kept for the company (ADR-0046), else its
 * Official domain when an Administrator, its Company Dossier or a Careers site gave it, never a job board's feed (ADR-0128).
 */
export function knownCompanies(
  targets: { resolve(name: string, options: { unreachable: "throw" }): Promise<ResolvedTargetCompany>; careersSites(companyKeys: readonly string[]): Promise<Map<string, string>> },
  officialDomains: { of(companyKey: string): Promise<{ domain: string | null; source: string | null } | null> },
): EmployerLookupCompanies {
  return {
    resolve: (name) => targets.resolve(name, { unreachable: "throw" }),
    async careersSite(companyKey) {
      const careersSite = (await targets.careersSites([companyKey])).get(companyKey);
      if (careersSite) return { careersSite };
      const official = await officialDomains.of(companyKey);
      return official?.domain && official.source !== "feed" ? { home: `https://${official.domain}/` } : null;
    },
  };
}

export interface EmployerLookupOptions {
  /** The Job discovery sources as the Back Office sets them: `employer_lookup` (off by default) and `ats_apis`. */
  sources: () => Promise<Record<JobDiscoverySource, boolean>>;
  memory: Pick<EmployerLookups, "recall" | "rememberNotFound" | "claim">;
  /** The daily caps in use (Platform Settings). */
  caps: () => EmployerLookupCaps;
  companies: EmployerLookupCompanies;
  /** Reads a posting page without JSON-LD, naming no Candidate. */
  ai?: AiLayer;
  fetch?: typeof globalThis.fetch;
  externalApis?: ExternalApiLog;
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
  /** A posting found just now, at its employer's or at the recruiting firm's (`foundBy`), on `site`. */
  | { found: FoundPosting; foundBy: EmployerLookupFinder; site: string }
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

export function createEmployerLookup(options: EmployerLookupOptions): EmployerLookup {
  const fetch = options.fetch ?? globalThis.fetch;
  const fetcher = createPoliteFetcher({
    fetch: options.externalApis ? recordingSiteFetch(fetch, options.externalApis) : fetch,
    userAgent: DEFAULT_USER_AGENT,
    forbiddenSites: options.forbiddenSites ?? FORBIDDEN_SITES,
    timeoutMs: 15_000,
    maxBytes: 3 * 1024 * 1024,
    ...(options.clock ? { clock: options.clock } : {}),
  });

  /** The postings of the company's site, read as Job discovery reads a Target Company's; throws when it does not answer. */
  async function postingsAt(known: KnownCareersSite, atsApis: boolean, now: Date, part: ProvenanceRecorder): Promise<CareersSitePosting[]> {
    const step: ReadingStep = (tool, work) => part.step({ tool }, work);
    // A posting page without JSON-LD is read by the AI, as a feature step of its own; it names no Candidate.
    const reading = { fetcher, ai: options.ai ?? part.aiFor("read_job_page"), step };
    if ("home" in known) return careersPagePostings(known.home, { ...reading, home: true });
    const board = await careersSiteBoard(known.careersSite, { atsApis, fetchJson: (url) => fetcher.json(url), now, step });
    if (board.read === "board") return board.postings;
    if (board.read === "refused") return [];
    return careersPagePostings(known.careersSite, reading);
  }

  async function lookUp(request: EmployerLookupRequest, part: ProvenanceRecorder, atsApis: boolean): Promise<EmployerLookupResult> {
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

    const known = await options.companies.careersSite(resolved.companyKey);
    if (!known) return notFound("no_careers_site");

    let postings: CareersSitePosting[];
    try {
      postings = await postingsAt(known, atsApis, request.now, part);
    } catch (error) {
      if (error instanceof CareersPageUnread && !error.retryable) return notFound("no_posting");
      throw new EmployerLookupUnavailable(`its careers site did not answer (${"home" in known ? hostOf(known.home) : hostOf(known.careersSite)})`, { cause: error });
    }
    const match = await part.step({ rule: "employer_match" }, async () => matchEmployerPosting(offer, postings, { receivedAt: request.receivedAt, now: request.now }));
    if ("notFound" in match) return notFound(match.notFound);
    return { found: match.found, foundBy, site: hostOf(match.found.url) };
  }

  return {
    async forEmail() {
      const sources = await options.sources();
      if (!sources.employer_lookup) return null;
      return { lookUp: (request, part) => lookUp(request, part, sources.ats_apis) };
    },
  };
}
