import { createProvenanceRecorder, type AiLayer } from "@jobhub/ai";
import type { LiveDiscoveryMetrics, MasterCvContent, Provenance, ProvenanceEvent, SearchCriteria } from "@jobhub/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJobOffers, migrateJobOffers } from "@jobhub/web/job-offers";
import { createProfiles, migrateProfiles } from "@jobhub/web/profiles";
import { migrateOfferBox, offerBoxOf, recordArrivals } from "@jobhub/web/offer-box";
import { createApplications, migrateApplications } from "../../web/src/applications";
import { createCoachConversations, migrateCoachConversations } from "@jobhub/web/coach-conversations";
import { createAcceptances, migrateAcceptances } from "@jobhub/web/acceptances";
import { createBackOffice, migrateBackOfficeAudit } from "@jobhub/web/back-office";
import { createAssistantConversations, migrateAssistantConversations } from "@jobhub/web/back-office-assistant";
import { createBilling, migrateBilling, STARTING_PLAN_QUOTAS } from "@jobhub/web/billing";
import { createPostgresUsageLog, migrateAiUsage } from "@jobhub/web/ai-usage";
import { signInWithMagicLink, startTestAuth } from "../../web/src/auth/test-support";
import { createThrowawayDatabase } from "../../web/src/test-support/throwaway-database";
import { createGuardrailStore, migrateGuardrails } from "@jobhub/web/guardrails";
import { createUnansweredQuestions, migrateUnansweredQuestions } from "@jobhub/web/unanswered-questions";
import { createSignalements, migrateSignalements, signalementsOf } from "@jobhub/web/signalements";
import { consumptionOf, countUse, migrateConsumption } from "@jobhub/web/consumption";
import { extensionEventsOf, migrateExtensionEvents, recordExtensionAction } from "@jobhub/web/extension-events";
import { JobDiscoveryError, type DiscoverRequest, type DiscoveryReport } from "./job-discovery";
import type { JobSearchOutcome } from "@jobhub/web/job-searches";
import { createDiscoveryRuns, migrateDiscoveryRuns, type DiscoveryRunRecord } from "@jobhub/web/discovery-runs";
import { migrateJobSearches } from "@jobhub/web/job-searches";
import { migrateJobDigests, type DueJobDigest, type JobDigestResult } from "@jobhub/web/job-digests";
import { createSecretKey, randomBytes } from "node:crypto";
import { createEmailIntake, emailIntakeOf, migrateEmailIntake } from "../../web/src/email-intake";
import { createEmailIntakeActivity } from "../../web/src/email-intake/activity";
import { alertEmail, inboundRequest } from "../../web/src/email-intake/fixtures/inbound-emails";
import { createEmailIntakeInbound, receivedTextOf } from "@jobhub/web/email-intake";
import { createAesGcmCipher } from "../../web/src/provider-secrets/cipher";
import type { ReadyToCloseOutcome } from "@jobhub/web/signalements/ready-to-close";
import { migrateEnrichedContacts } from "@jobhub/web/enriched-contacts";
import { ACCEPTANCES_PURGE, AI_USAGE_PURGE, APPOINTMENT_REMINDERS, CONSUMPTION_PURGE, EXTENSION_EVENTS_PURGE, DELIVERY_STATUS_EMAIL, SIGNALEMENTS_READY_TO_CLOSE, LEGAL_TEXT_NOTICES, NOUVEAUTES_EMAILS, DISCOVERY_RUNS_PURGE, OFFER_BOX_PURGE, ENRICHED_CONTACTS_PURGE, ENTITY_LOGO_FETCH, JOB_OFFER_TEXT_READ, TARGET_COMPANY_SEARCH, EMAIL_INTAKE_PURGE, EMAIL_INTAKE_READ, EXCHANGE_CHECK, EXCHANGES_PURGE, BACK_OFFICE_ASSISTANT_PURGE, GUARDRAIL_TRIGGERS_PURGE, BACK_OFFICE_AUDIT_PURGE, COACH_CONVERSATIONS_PURGE, UNANSWERED_QUESTIONS_PURGE, SIGNALEMENTS_PURGE, PUSH_NOTIFICATIONS_SEND, PUSH_FAILURES_PURGE, createJobs, PROVIDER_SECRETS_REENCRYPT, REFERENCE_DATA_REFRESH, TOOL_QUOTA_ALERT, WEB_SEARCH_ALERT, FOLLOW_UPS, JOB_DIGEST_RUN, JOB_DIGEST_SCHEDULE, JOB_DISCOVERY, JOB_SEARCH_TIMEOUTS, SOURCE_RECHECK, type JobsDeps } from "./jobs";

const connectionString = process.env.DATABASE_URL;

/** For the jobs that never touch the database. */
const noDatabase: JobsDeps["database"] = {
  query: async () => {
    throw new Error("unexpected query");
  },
};

/** For the jobs that never touch Job Digests. */
const noJobDigests: JobsDeps["jobDigests"] = {
  claimDue: async () => [],
  deliver: async () => ({ digest: null, discovery: "not_run" }),
};

const criteria: SearchCriteria = { targetRole: "Directeur financier", locations: ["Lyon"], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };

const masterCv: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [],
  education: [],
  skills: ["IFRS"],
  languages: [],
};

const found = [
  { id: "offer-1", source: {}, title: "DAF H/F", content: "DAF à Lyon." },
  { id: "offer-2", source: {}, title: "Directeur financier", content: "Directeur financier à Lyon." },
];

/** A run's recorder for a fake Job discovery: its steps are timed Tools and rules, no AI call. */
const runRecorder = (onEvent?: (event: ProvenanceEvent) => void) => createProvenanceRecorder({} as AiLayer, { onEvent });

/** What Job discovery reports: the Job Offers found, what it measured, and the run's steps. */
function discoveryReport(report: Partial<DiscoveryReport> = {}): DiscoveryReport {
  return {
    run: runRecorder(),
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
    ...report,
  };
}

/** One Job Offer the Profile matches (its skill, in its town), one it does not. */
const strongMatch = { id: "offer-strong", source: {}, title: "Directrice financière", content: "DAF à Lyon, IFRS.", location: "Lyon", skills: ["IFRS"] };
const weakMatch = { id: "offer-weak", source: {}, title: "Développeur Java", content: "Java à Brest.", location: "Brest", skills: ["Java", "Kubernetes"], contractType: "freelance" as const };

/** A run that read 3 of 6 provider URLs, skipped 4 pages and kept 2 Job Offers, one of them from France Travail, one from a Target Company. */
const measuredRun = discoveryReport({
  jobOffers: [strongMatch, weakMatch],
  skipped: [
    { url: "https://fr.linkedin.com/jobs/1", reason: "site_terms" },
    { url: "https://emplois.example.fr/1", reason: "gone" },
    { url: "https://emplois.example.fr/2", reason: "gone" },
    { url: "https://emplois.example.fr/liste", reason: "not_a_job_offer" },
  ],
  funnel: { providerUrls: 6, fetched: 3, extracted: 2, alreadyStored: 1 },
  costEur: 0.0123,
  franceTravail: { status: "searched", offers: 1, calls: 2 },
  fantasticJobs: { status: "searched", offers: 3, calls: 1, costEur: 0.024 },
  searchFallback: { from: "perplexity", to: "brave", reason: "rate_limited" },
  targetCompanies: { laBonneBoite: "searched", calls: 3, visited: 2, offers: 1 },
  costByItem: { page_reading: 0.01, plan: 0.0003, web_search: 0.002, target_companies: 0 },
});

/** What the Job Search or Job Digest keeps of `measuredRun`. */
const measuredMetrics = {
  funnel: { providerUrls: 6, fetched: 3, extracted: 2, alreadyStored: 1, afterDedup: 2, matched: 1 },
  skipped: { robots: 0, site_terms: 1, bot_protection: 0, login_wall: 0, not_public: 0, gone: 2, unreachable: 0, not_a_job_offer: 1, invalid: 0, too_old: 0, site_disabled: 0 },
  costEur: 0.0123,
  franceTravail: { status: "searched", offers: 1, calls: 2 },
  fantasticJobs: { status: "searched", offers: 3, calls: 1, costEur: 0.024 },
  searchFallback: { from: "perplexity", to: "brave", reason: "rate_limited" },
  targetCompanies: { laBonneBoite: "searched", calls: 3, visited: 2, offers: 1 },
  costByItem: { page_reading: 0.01, plan: 0.0003, web_search: 0.002, target_companies: 0 },
};

/**
 * What the fake Job Digests module does with the Job discovery it is handed:
 * `true` runs it (the stored Job Offers were too few), `false` does not.
 */
type DigestPlan = { runsDiscovery: boolean };

function setup(
  discover?: (request: DiscoverRequest) => Promise<DiscoveryReport>,
  due: DueJobDigest[] = [],
  digestPlan: DigestPlan = { runsDiscovery: true },
  now?: () => Date,
  /** The Candidate asked to stop their Job Search (#331): `stopRequested` answers it. */
  stop: { requested: boolean } = { requested: false },
  /** Recording a run for Activité › Recherches fails (#404). */
  runsDown = false,
) {
  const runs: DiscoverRequest[] = [];
  /** Each run recorded for Activité › Recherches (#404). */
  const recordedRuns: DiscoveryRunRecord[] = [];
  const logs: string[] = [];
  const recorded: [string, JobSearchOutcome][] = [];
  /** Each write of a Job Search's live steps, and each outcome, in the order they came. */
  const written: string[] = [];
  const progressed: [string, ProvenanceEvent[]][] = [];
  /** Each write of a Job Search's live metrics (#1001). */
  const measuredLive: [string, LiveDiscoveryMetrics][] = [];
  const enqueued: { name: string; data: object }[] = [];
  /** Per delivery: the Candidate, the Profile, and what Job discovery gave the Job Digest (or how it failed). */
  const delivered: [string, string, string[] | string | null][] = [];
  /** Per delivery that ran Job discovery: the run's Provenance handed to the Job Digest (#336). */
  const handed: (Provenance | null)[] = [];
  const jobs = createJobs({
    database: noDatabase,
    discovery: {
      async discover(request): Promise<DiscoveryReport> {
        runs.push(request);
        if (discover) return discover(request);
        return discoveryReport({ skipped: [{ url: "https://fr.linkedin.com/jobs/1", reason: "site_terms" }] });
      },
    },
    jobSearches: {
      record: async (id, outcome) => {
        recorded.push([id, outcome]);
        written.push(`outcome ${id}`);
      },
      progress: async (id, steps) => {
        progressed.push([id, steps]);
        written.push(`progress ${id}`);
      },
      live: async (id, metrics) => {
        measuredLive.push([id, metrics]);
        written.push(`live ${id}`);
      },
      stopRequested: async () => stop.requested,
      expireTimedOut: async () => 0,
    },
    stopCheckMs: 5,
    followUps: { proposeDue: async () => {} },
    profiles: {
      async get(candidateId, profileId) {
        if (candidateId !== "candidate-1" || !["profile-1", "archived-1"].includes(profileId)) return null;
        return { archived: profileId === "archived-1", searchCriteria: criteria, masterCv: { content: masterCv } };
      },
    },
    jobDigests: {
      claimDue: async () => due.splice(0),
      async deliver(candidateId, profileId, discoverForDigest) {
        // One stored Job Offer qualified.
        const digest = { id: "digest-1", profile: { id: profileId, name: "DAF" }, sentAt: new Date(), results: [{} as JobDigestResult], provenance: null };
        if (!digestPlan.runsDiscovery) {
          delivered.push([candidateId, profileId, null]);
          return { digest, discovery: "not_run" };
        }
        try {
          const found = await discoverForDigest();
          delivered.push([candidateId, profileId, found.jobOfferIds]);
          handed.push(found.provenance);
          return { digest, discovery: "ran" };
        } catch (error) {
          delivered.push([candidateId, profileId, (error as Error).message]);
          return { digest, discovery: "failed" };
        }
      },
    },
    discoveryRuns: {
      async record(run) {
        if (runsDown) throw new Error("database down");
        recordedRuns.push(run);
        return `run-${recordedRuns.length}`;
      },
    },
    enqueue: async (name, data) => void enqueued.push({ name, data }),
    log: (line) => logs.push(line),
    now,
  });
  return { jobs, run: jobs[JOB_DISCOVERY]!.handler, runs, logs, recorded, written, progressed, measuredLive, enqueued, delivered, handed, recordedRuns };
}

describe("the Job discovery job", () => {
  it("searches with the Profile's current Search Criteria, for that Profile (its Target Companies, #406)", async () => {
    const { run, runs, logs } = setup();

    await run({ candidateId: "candidate-1", profileId: "profile-1" });

    expect(runs).toEqual([{ candidateId: "candidate-1", profileId: "profile-1", criteria, onEvent: undefined }]);
    expect(logs).toEqual(["[job-discovery] profile profile-1: 0 Job Offer(s), 1 page(s) skipped (site_terms: 1)"]);
  });

  it("logs the Target Companies' part when La Bonne Boite is configured or some were visited (#406)", async () => {
    const visited = setup(async () => discoveryReport({ jobOffers: found, targetCompanies: { laBonneBoite: "kept", calls: 0, visited: 3, offers: 2 } }));
    const refused = setup(async () => discoveryReport({ targetCompanies: { laBonneBoite: "refused", calls: 1, visited: 0, offers: 0 } }));

    await visited.run({ candidateId: "candidate-1", profileId: "profile-1" });
    await refused.run({ candidateId: "candidate-1", profileId: "profile-1" });

    expect([...visited.logs, ...refused.logs]).toEqual([
      "[job-discovery] profile profile-1: 2 Job Offer(s), 0 page(s) skipped, Target Companies: 3 visited (2 Job Offer(s)), La Bonne Boite kept (0 call(s))",
      "[job-discovery] profile profile-1: 0 Job Offer(s), 0 page(s) skipped, Target Companies: 0 visited (0 Job Offer(s)), La Bonne Boite refused (1 call(s))",
    ]);
  });

  it("logs France Travail's part when it is configured", async () => {
    const searched = setup(async () => discoveryReport({ jobOffers: found, franceTravail: { status: "searched", offers: 1, calls: 2 } }));
    const refused = setup(async () => discoveryReport({ franceTravail: { status: "refused", offers: 0, calls: 2 } }));

    await searched.run({ candidateId: "candidate-1", profileId: "profile-1" });
    await refused.run({ candidateId: "candidate-1", profileId: "profile-1" });

    expect([...searched.logs, ...refused.logs]).toEqual([
      "[job-discovery] profile profile-1: 2 Job Offer(s), 0 page(s) skipped, France Travail searched (1 Job Offer(s), 2 call(s))",
      "[job-discovery] profile profile-1: 0 Job Offer(s), 0 page(s) skipped, France Travail refused (0 Job Offer(s), 2 call(s))",
    ]);
  });

  it("logs Fantastic.jobs' part, with its estimated cost, when its key is set", async () => {
    const searched = setup(async () => discoveryReport({ jobOffers: found, fantasticJobs: { status: "searched", offers: 2, calls: 1, costEur: 0.016 } }));
    const refused = setup(async () => discoveryReport({ fantasticJobs: { status: "refused", offers: 0, calls: 1, costEur: 0 } }));

    await searched.run({ candidateId: "candidate-1", profileId: "profile-1" });
    await refused.run({ candidateId: "candidate-1", profileId: "profile-1" });

    expect([...searched.logs, ...refused.logs]).toEqual([
      "[job-discovery] profile profile-1: 2 Job Offer(s), 0 page(s) skipped, Fantastic.jobs searched (2 Job Offer(s), 1 call(s), €0.016)",
      "[job-discovery] profile profile-1: 0 Job Offer(s), 0 page(s) skipped, Fantastic.jobs refused (0 Job Offer(s), 1 call(s), €0)",
    ]);
  });

  it("does nothing for a Profile that no longer exists or is archived, or a malformed job", async () => {
    const { run, runs } = setup();

    await run({ candidateId: "candidate-1", profileId: "gone" });
    await run({ candidateId: "candidate-1", profileId: "archived-1" });
    await run({ candidateId: 42 });

    expect(runs).toEqual([]);
  });
});

describe("the Job discovery job, for a Job Search the Candidate started", () => {
  it("reports the Job Offers found to the Job Search", async () => {
    const { run, recorded } = setup(async () => discoveryReport({ jobOffers: found }));

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(recorded).toEqual([["search-1", expect.objectContaining({ jobOfferIds: ["offer-1", "offer-2"] })]]);
  });

  it("reports with them the funnel, the pages skipped by reason and the cost in €", async () => {
    const { run, recorded } = setup(async () => measuredRun);

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(recorded).toEqual([["search-1", { jobOfferIds: ["offer-strong", "offer-weak"], metrics: measuredMetrics, provenance: expect.any(Object) }]]);
  });

  it("counts in the funnel only the Job Offers with a Match Score of 60 or more against the Profile's Master CV", async () => {
    const { run, recorded } = setup(async () => discoveryReport({ jobOffers: [strongMatch, strongMatch, weakMatch, weakMatch].map((offer, i) => ({ ...offer, id: `offer-${i}` })) }));

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(recorded[0]![1]).toMatchObject({ metrics: { funnel: { afterDedup: 4, matched: 2 } } });
  });

  it("reports what Job discovery found and measured before it broke: its Job Offers are kept (#331)", async () => {
    const { run, recorded } = setup(async () => Promise.reject(new JobDiscoveryError(measuredRun, new Error("LLM down"))));

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(recorded).toEqual([
      ["search-1", { failed: "discovery_failed", jobOfferIds: ["offer-strong", "offer-weak"], metrics: measuredMetrics, provenance: expect.any(Object) }],
    ]);
  });

  it("reports the Job Search as failed when its Profile is gone or archived", async () => {
    const { run, recorded } = setup();

    await run({ candidateId: "candidate-1", profileId: "gone", jobSearchId: "search-1" });
    await run({ candidateId: "candidate-1", profileId: "archived-1", jobSearchId: "search-2" });

    expect(recorded).toEqual([
      ["search-1", { failed: "profile_unavailable" }],
      ["search-2", { failed: "profile_unavailable" }],
    ]);
  });

  it("reports the Job Search as failed when Job discovery breaks, instead of trying again", async () => {
    const { run, recorded, logs } = setup(async () => Promise.reject(new Error("Perplexity answered 500")));

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(recorded).toEqual([["search-1", { failed: "discovery_failed" }]]);
    expect(logs).toEqual(["[job-discovery] profile profile-1: failed (Perplexity answered 500)"]);
  });
});

describe("the Job discovery job, for a Job Search the Candidate started: its Provenance and live steps (#330)", () => {
  /** A Job discovery that searches France Travail, telling the request's sink, then reports. */
  const searchingFranceTravail = async (request: DiscoverRequest) => {
    const run = runRecorder(request.onEvent);
    await run.step({ tool: "france-travail" }, async () => []);
    return discoveryReport({ jobOffers: [strongMatch], run });
  };
  const subjects = (events: ProvenanceEvent[]) =>
    events.map(({ type, step }) => `${type} ${"tool" in step ? step.tool : "rule" in step ? step.rule : step.task}`);

  it("writes on the Job Search each step of the run as it starts and ends, its Match Scores too, the last before its outcome", async () => {
    const { run, progressed, written } = setup(searchingFranceTravail);

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(progressed.every(([id]) => id === "search-1")).toBe(true);
    expect(subjects(progressed.at(-1)![1])).toEqual(["step_ended france-travail", "step_ended match_score"]);
    expect(written.at(-1)).toBe("outcome search-1");
  });

  it("keeps with the Job Search the run's Provenance: its steps, its Match Scores included", async () => {
    const { run, recorded } = setup(searchingFranceTravail);

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    const { provenance } = recorded[0]![1];
    expect(provenance?.steps).toMatchObject([
      { kind: "tool", tool: "france-travail", outcome: "ok" },
      { kind: "rules", rule: "match_score", outcome: "ok" },
    ]);
  });

  it("keeps with a failed Job Search the Provenance of the steps it ran", async () => {
    const { run, recorded } = setup(async (request) => {
      const partial = await searchingFranceTravail(request);
      await partial.run.step({ tool: "job-site" }, () => Promise.reject(new Error("timeout"))).catch(() => undefined);
      throw new JobDiscoveryError(partial, new Error("LLM down"));
    });

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(recorded[0]![1]).toMatchObject({ failed: "discovery_failed" });
    expect(recorded[0]![1].provenance?.steps).toMatchObject([
      { kind: "tool", tool: "france-travail", outcome: "ok" },
      { kind: "tool", tool: "job-site", outcome: "failed" },
      { kind: "rules", rule: "match_score" },
    ]);
  });

  it("writes no live steps for a run no Candidate is waiting on", async () => {
    const { run, runs, progressed } = setup(searchingFranceTravail);

    await run({ candidateId: "candidate-1", profileId: "profile-1" });

    expect(runs[0]!.onEvent).toBeUndefined();
    expect(progressed).toEqual([]);
  });
});

describe("the Job discovery job, for a Job Search the Candidate started: its live metrics (#1001)", () => {
  const searching: LiveDiscoveryMetrics = {
    step: "search",
    sources: [{ source: "france_travail", state: "searched" }, { source: "web_search", state: "searching" }],
    pagesRead: 4,
    offersAnalysed: 2,
    matched: null,
    jobOfferIds: [strongMatch.id, weakMatch.id],
  };

  it("writes on the Job Search what the run measured while it runs, then its analysis with the Job Offers matched, before its outcome", async () => {
    const { run, measuredLive, written } = setup(async (request) => {
      request.onMetrics?.({ ...searching, sources: [{ source: "france_travail", state: "searching" }], pagesRead: 0, offersAnalysed: 0, jobOfferIds: [] });
      request.onMetrics?.(searching);
      return discoveryReport({ jobOffers: [strongMatch, weakMatch], funnel: { providerUrls: 6, fetched: 5, extracted: 2, alreadyStored: 0 } });
    });

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(measuredLive.every(([id]) => id === "search-1")).toBe(true);
    expect(measuredLive.map(([, live]) => live.step)).toContain("search");
    // The last write is the analysis: what the report counted, the sources as they stood, the strong match only.
    expect(measuredLive.at(-1)![1]).toEqual({ ...searching, step: "analysis", pagesRead: 5, offersAnalysed: 2, matched: 1 });
    expect(written.lastIndexOf("live search-1")).toBeLessThan(written.indexOf("outcome search-1"));
  });

  it("writes the analysis of what a failed run had found, before saying it failed", async () => {
    const { run, measuredLive, recorded } = setup(async (request) => {
      request.onMetrics?.(searching);
      throw new JobDiscoveryError(discoveryReport({ jobOffers: [strongMatch] }), new Error("LLM down"));
    });

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(measuredLive.at(-1)![1]).toMatchObject({ step: "analysis", offersAnalysed: 1, matched: 1, jobOfferIds: [strongMatch.id] });
    expect(recorded[0]![1]).toMatchObject({ failed: "discovery_failed" });
  });

  it("measures nothing live for a run no Candidate is waiting on", async () => {
    const { run, runs, measuredLive } = setup(async () => discoveryReport({ jobOffers: [strongMatch] }));

    await run({ candidateId: "candidate-1", profileId: "profile-1" });

    expect(runs[0]!.onMetrics).toBeUndefined();
    expect(measuredLive).toEqual([]);
  });
});

describe("the Job discovery job, for a Job Search the Candidate stops (#331)", () => {
  /** A Job discovery that searches France Travail, then searches the web until its signal aborts, then reports what it found. */
  const searchingUntilStopped = async (request: DiscoverRequest) => {
    const run = runRecorder(request.onEvent);
    await run.step({ tool: "france-travail" }, async () => []);
    await run.step({ tool: "job-site" }, () => new Promise<void>((resolve) => request.signal?.addEventListener("abort", () => resolve())));
    return discoveryReport({ jobOffers: [strongMatch], run });
  };

  it("stops the run once the Candidate asks, and records the Job Search stopped, with the Job Offers found and the steps it finished", async () => {
    const stop = { requested: false };
    const { run, recorded, runs } = setup(searchingUntilStopped, [], undefined, undefined, stop);

    const running = run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    stop.requested = true;
    await running;

    expect(runs[0]!.signal?.aborted).toBe(true);
    expect(recorded).toEqual([["search-1", { stopped: true, jobOfferIds: ["offer-strong"], metrics: expect.any(Object), provenance: expect.any(Object) }]]);
    expect(recorded[0]![1].provenance?.steps).toMatchObject([
      { kind: "tool", tool: "france-travail", outcome: "ok" },
      { kind: "tool", tool: "job-site", outcome: "ok" },
      { kind: "rules", rule: "match_score", outcome: "ok" },
    ]);
  });

  it("records it stopped, not failed, when the stop made Job discovery break", async () => {
    const stop = { requested: false };
    const { run, recorded, runs } = setup(
      async (request) => {
        await new Promise((resolve) => request.signal?.addEventListener("abort", resolve));
        throw new JobDiscoveryError(discoveryReport({ jobOffers: [strongMatch] }), request.signal?.reason);
      },
      [],
      undefined,
      undefined,
      stop,
    );

    const running = run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    stop.requested = true;
    await running;

    expect(recorded).toEqual([["search-1", expect.objectContaining({ stopped: true, jobOfferIds: ["offer-strong"] })]]);
  });

  it("does not run Job discovery for a Job Search stopped before the worker began it: it is recorded stopped, with nothing found", async () => {
    const { run, recorded, runs } = setup(searchingUntilStopped, [], undefined, undefined, { requested: true });

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(runs).toEqual([]);
    expect(recorded).toEqual([["search-1", { stopped: true, jobOfferIds: [] }]]);
  });

  it("gives no stop to a run no Candidate is waiting on", async () => {
    const { run, runs } = setup();

    await run({ candidateId: "candidate-1", profileId: "profile-1" });

    expect(runs[0]!.signal).toBeUndefined();
  });
});

describe("the Job Digest jobs", () => {
  it("look, every day at 07:00 Europe/Paris, for the Job Digests due, and run each one on its own", async () => {
    const due = [
      { candidateId: "candidate-1", profileId: "profile-1" },
      { candidateId: "candidate-2", profileId: "profile-2" },
    ];
    const { jobs, enqueued } = setup(undefined, [...due]);

    expect(jobs[JOB_DIGEST_SCHEDULE]).toMatchObject({ cron: "0 7 * * *", tz: "Europe/Paris" });
    await jobs[JOB_DIGEST_SCHEDULE]!.handler({});

    expect(enqueued).toEqual(due.map((data) => ({ name: JOB_DIGEST_RUN, data })));
  });

  it("hand the Job Digest a Job discovery on the Profile's current Search Criteria, run only if it asks", async () => {
    const asked = setup(async () => discoveryReport({ jobOffers: found }));
    await asked.jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });
    expect(asked.runs).toEqual([{ candidateId: "candidate-1", criteria }]);
    expect(asked.delivered).toEqual([["candidate-1", "profile-1", ["offer-1", "offer-2"]]]);
    expect(asked.logs[0]).toBe("[job-digest] profile profile-1: Job Digest sent (1 Job Offer(s)), Job discovery ran");

    const enough = setup(async () => discoveryReport({ jobOffers: found }), [], { runsDiscovery: false });
    await enough.jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });
    expect(enough.runs).toEqual([]);
    expect(enough.delivered).toEqual([["candidate-1", "profile-1", null]]);
    expect(enough.logs[0]).toBe("[job-digest] profile profile-1: Job Digest sent (1 Job Offer(s)), Job discovery not needed");
  });

  it("hand the Job Digest its top-up run's Provenance, to keep with it (#336)", async () => {
    const { jobs, handed } = setup(async () => {
      const report = discoveryReport({ jobOffers: found });
      await report.run.step({ tool: "france-travail" }, () => undefined);
      return report;
    });

    await jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });

    expect(handed).toHaveLength(1);
    expect(handed[0]?.steps).toEqual([expect.objectContaining({ kind: "tool", activity: "search", tool: "france-travail", outcome: "ok" })]);
  });

  it("let a failed Job discovery fail without retrying: the Job Digest sends what it has", async () => {
    const { jobs, delivered, logs } = setup(async () => Promise.reject(new Error("Perplexity answered 503")));

    await expect(jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" })).resolves.toBeUndefined();

    expect(delivered).toEqual([["candidate-1", "profile-1", "Perplexity answered 503"]]);
    expect(logs[0]).toBe("[job-digest] profile profile-1: Job Digest sent (1 Job Offer(s)), Job discovery failed");
  });

  it("log a record of each run with the same metrics as a Job Search, and how long it took", async () => {
    let clock = Date.parse("2026-10-12T05:00:00Z");
    const tick = () => new Date((clock += 1500) - 1500);
    const { jobs, logs } = setup(async () => measuredRun, [], { runsDiscovery: true }, tick);

    await jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });

    expect(logs.slice(1).map((line) => JSON.parse(line))).toEqual([
      { event: "job_digest_run", profileId: "profile-1", discovery: "ran", sent: 1, metrics: { ...measuredMetrics, durationMs: 1500 } },
    ]);
  });

  it("log a run where Job discovery was not needed or broke, with what it measured", async () => {
    const enough = setup(async () => measuredRun, [], { runsDiscovery: false });
    await enough.jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });
    expect(JSON.parse(enough.logs[1]!)).toMatchObject({
      discovery: "not_run",
      metrics: { funnel: { providerUrls: 0, afterDedup: 0, matched: 0 }, skipped: { gone: 0 }, costEur: 0 },
    });

    const broke = setup(async () => Promise.reject(new JobDiscoveryError(measuredRun, new Error("LLM down"))));
    await broke.jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });
    expect(JSON.parse(broke.logs[1]!)).toMatchObject({ discovery: "failed", metrics: measuredMetrics });
  });

  it("do nothing for a Profile that is gone or archived, or a malformed job", async () => {
    const { jobs, runs, delivered } = setup();

    await jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "gone" });
    await jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "archived-1" });
    await jobs[JOB_DIGEST_RUN]!.handler({ profileId: 42 });

    expect(runs).toEqual([]);
    expect(delivered).toEqual([]);
  });
});

describe("each run of Job discovery, recorded for Activité › Recherches (#404)", () => {
  const searches = [{ kind: "plan" as const, queries: ["Offre d'emploi « Directeur financier » à Lyon"], page: 1, provider: "perplexity", fallback: false, results: 6, newJobOffers: 1, costEur: 0.00086 }];
  const reported = discoveryReport({ ...measuredRun, searches, newJobOffers: 1, stopReason: "job_offers" });

  it("records a Job Search's run: its Profile, criteria, Job Search, metrics, searches, new Job Offers, stop reason and duration", async () => {
    let clock = Date.parse("2026-10-26T15:02:00Z");
    const { run, recordedRuns } = setup(async () => reported, [], undefined, () => new Date((clock += 2000) - 2000));

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });

    expect(recordedRuns).toEqual([
      {
        trigger: "job_search",
        startedAt: new Date("2026-10-26T15:02:00Z"),
        durationMs: expect.any(Number),
        candidateId: "candidate-1",
        profileId: "profile-1",
        jobSearchId: "search-1",
        criteria,
        metrics: measuredMetrics,
        stopReason: "job_offers",
        newJobOffers: 1,
        searches,
      },
    ]);
    expect(recordedRuns[0]!.durationMs).toBeGreaterThan(0);
  });

  it("records a Job Digest's top-up run, with no Job Search; none when the Job Digest did not need one", async () => {
    const topUp = setup(async () => reported);
    await topUp.jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });
    expect(topUp.recordedRuns).toEqual([expect.objectContaining({ trigger: "job_digest", jobSearchId: null, profileId: "profile-1", searches, metrics: measuredMetrics })]);

    const enough = setup(async () => reported, [], { runsDiscovery: false });
    await enough.jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });
    expect(enough.recordedRuns).toEqual([]);
  });

  it("records a run that broke as failed, with what it measured until then, for a Job Search and a Job Digest alike", async () => {
    const broken = async () => Promise.reject(new JobDiscoveryError({ ...reported, stopReason: "failed" }, new Error("LLM down")));
    const search = setup(broken);
    await search.run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });
    const digest = setup(broken);
    await digest.jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });

    for (const { recordedRuns } of [search, digest]) expect(recordedRuns).toEqual([expect.objectContaining({ stopReason: "failed", searches, metrics: measuredMetrics })]);
  });

  it("records nothing for a run that never began: Job discovery unavailable, the Job Search stopped first, its Profile gone", async () => {
    const stoppedFirst = setup(async () => reported, [], undefined, undefined, { requested: true });
    await stoppedFirst.run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });
    await stoppedFirst.run({ candidateId: "candidate-1", profileId: "gone", jobSearchId: "search-2" });

    expect(stoppedFirst.recordedRuns).toEqual([]);
  });

  it("never fails the Job Search or the Job Digest when the run cannot be recorded: the log says so", async () => {
    const { run, jobs, recorded, delivered, logs } = setup(async () => reported, [], undefined, undefined, undefined, true);

    await run({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });
    await jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });

    expect(recorded).toEqual([["search-1", expect.objectContaining({ jobOfferIds: ["offer-strong", "offer-weak"] })]]);
    expect(delivered).toEqual([["candidate-1", "profile-1", ["offer-strong", "offer-weak"]]]);
    expect(logs.filter((line) => line.includes("could not be recorded"))).toHaveLength(2);
  });
});

describe("the worker without an AI layer", () => {
  // The local docker-compose worker has no AI keys: it must still run its other jobs.
  it("keeps the heartbeat and skips Job discovery, saying why", async () => {
    const logs: string[] = [];
    const recorded: [string, JobSearchOutcome][] = [];
    const jobs = createJobs({
      database: noDatabase,
      discovery: { unavailable: "Missing environment variable PERPLEXITY_API_KEY" },
      profiles: { get: async () => ({ archived: false, searchCriteria: criteria, masterCv: { content: masterCv } }) },
      jobSearches: { record: async (id, outcome) => void recorded.push([id, outcome]), progress: async () => {}, live: async () => {}, stopRequested: async () => false, expireTimedOut: async () => 0 },
      followUps: { proposeDue: async () => {} },
      jobDigests: {
        claimDue: async () => [],
        async deliver(_candidateId, _profileId, discover) {
          await expect(discover()).rejects.toThrow("Job discovery is unavailable (Missing environment variable PERPLEXITY_API_KEY)");
          return { digest: { id: "digest-1", profile: { id: "profile-1", name: "DAF" }, sentAt: new Date(), results: [{} as JobDigestResult], provenance: null }, discovery: "failed" };
        },
      },
      enqueue: async () => {},
      log: (line) => logs.push(line),
    });

    await jobs["system.heartbeat"]!.handler(undefined);
    await jobs[JOB_DISCOVERY]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });

    expect(logs[0]).toMatch(/^\[worker\] heartbeat /);
    expect(logs[1]).toBe(
      "[job-discovery] profile profile-1: skipped, Job discovery is unavailable (Missing environment variable PERPLEXITY_API_KEY)",
    );

    await jobs[JOB_DISCOVERY]!.handler({ candidateId: "candidate-1", profileId: "profile-1", jobSearchId: "search-1" });
    expect(recorded).toEqual([["search-1", { failed: "unavailable" }]]);

    // A Job Digest still sends what the stored Job Offers give.
    await jobs[JOB_DIGEST_RUN]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });
    expect(logs.at(-2)).toBe("[job-digest] profile profile-1: Job Digest sent (1 Job Offer(s)), Job discovery failed");
  });
});

describe("Job discovery asked for on each job (#208)", () => {
  it("runs once its keys appear, without a restart: the getter is asked again on each job", async () => {
    const logs: string[] = [];
    let current: Exclude<JobsDeps["discovery"], () => unknown> = { unavailable: "Missing environment variable MISTRAL_API_KEY" };
    const discover = vi.fn(async () => discoveryReport());
    const jobs = createJobs({
      ...otherDeps,
      database: noDatabase,
      discovery: () => current,
      profiles: { get: async () => ({ archived: false, searchCriteria: criteria, masterCv: { content: masterCv } }) },
      log: (line) => logs.push(line),
    });

    await jobs[JOB_DISCOVERY]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });
    current = { discover } as never;
    await jobs[JOB_DISCOVERY]!.handler({ candidateId: "candidate-1", profileId: "profile-1" });

    expect(logs[0]).toContain("skipped, Job discovery is unavailable (Missing environment variable MISTRAL_API_KEY)");
    expect(discover).toHaveBeenCalledTimes(1);
  });
});

const otherDeps = {
  discovery: { unavailable: "not under test" },
  profiles: { get: async () => null },
  jobSearches: { record: async () => {}, progress: async () => {}, live: async () => {}, stopRequested: async () => false, expireTimedOut: async () => 0 },
  followUps: { proposeDue: async () => {} },
  jobDigests: noJobDigests,
  enqueue: async () => {},
  log: () => {},
};

describe("the Email intake reading job (#445)", () => {
  it("reads each Received offer email queued by the inbound route, tried 3 times within 72 hours", async () => {
    const read: string[] = [];
    const logs: string[] = [];
    const job = createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line), emailReading: { read: async (id) => (read.push(id), { outcome: "offers_found" }) } })[EMAIL_INTAKE_READ];

    expect(EMAIL_INTAKE_READ).toBe("email-intake.read");
    expect(job?.retry).toEqual({ limit: 2, delaySeconds: 600, backoff: true });
    await job!.handler({ receivedOfferEmailId: "email-1" });
    await job!.handler({ nothing: true });

    expect(read).toEqual(["email-1"]);
    expect(logs).toEqual(["[email-intake] Received offer email email-1 read: offers_found", "[email-intake] ignored a malformed job"]);
  });

  it("throws what a failed try throws, for the job runner to try again", async () => {
    const job = createJobs({ ...otherDeps, database: noDatabase, emailReading: { read: async () => Promise.reject(new Error("provider down")) } })[EMAIL_INTAKE_READ];

    await expect(job!.handler({ receivedOfferEmailId: "email-1" })).rejects.toThrow("provider down");
  });
});

describe("the Exchanges' jobs (#1099)", () => {
  it("checks each Exchange the inbound route queued with the email Guardrail, tried 3 times", async () => {
    const checked: string[] = [];
    const logs: string[] = [];
    const job = createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line), exchangeCheck: async (id) => (checked.push(id), "kept") })[EXCHANGE_CHECK];

    expect(EXCHANGE_CHECK).toBe("exchanges.check");
    expect(job?.retry).toEqual({ limit: 2, delaySeconds: 600, backoff: true });
    await job!.handler({ exchangeId: "exchange-1" });
    await job!.handler({ nothing: true });

    expect(checked).toEqual(["exchange-1"]);
    expect(logs).toEqual(["[exchanges] Exchange exchange-1 checked: kept", "[exchanges] ignored a malformed job"]);
  });

  it("forgets the emails offered too long ago, hourly", () => {
    expect(createJobs({ ...otherDeps, database: noDatabase })[EXCHANGES_PURGE]?.cron).toBe("25 * * * *");
  });
});

describe("the Candidate's search for Target Companies (#1214)", () => {
  it("runs each search the web app queued, never tried again: the Candidate sees it failed and may search again", async () => {
    const ran: { candidateId: string; profileId: string }[] = [];
    const logs: string[] = [];
    const job = createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line), targetCompanySearch: { run: async (target) => (ran.push(target), { added: 3 }) } })[TARGET_COMPANY_SEARCH];

    expect(TARGET_COMPANY_SEARCH).toBe("target-companies.search");
    expect(job?.retry).toBeUndefined();
    await job!.handler({ candidateId: "marie", profileId: "p-daf" });
    await job!.handler({ profileId: "p-daf" });

    expect(ran).toEqual([{ candidateId: "marie", profileId: "p-daf" }]);
    expect(logs).toEqual(["[target-company-search] ignored a malformed job"]);
  });

  it("leaves the search waiting when this worker has none", async () => {
    const logs: string[] = [];
    await createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line) })[TARGET_COMPANY_SEARCH]!.handler({ candidateId: "marie", profileId: "p-daf" });

    expect(logs).toEqual(["[target-company-search] profile p-daf not searched: no search in this worker"]);
  });
});

describe("the reading of a stored Job Offer's text, queued by the web app (#1382)", () => {
  it("reads the Job Offer queued in the name of the Candidate it was shown to; a malformed job is ignored", async () => {
    const read: [string, string | null][] = [];
    const logs: string[] = [];
    const job = createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line), jobOfferTextRead: async (id, candidateId) => (read.push([id, candidateId]), id !== "gone") })[JOB_OFFER_TEXT_READ];

    expect(JOB_OFFER_TEXT_READ).toBe("job-offers.read-text");
    await job!.handler({ jobOfferId: "offer-1", candidateId: "marie" });
    await job!.handler({ jobOfferId: "gone", candidateId: null });
    await job!.handler({ jobOfferId: 42, candidateId: "marie" });

    expect(read).toEqual([["offer-1", "marie"], ["gone", null]]);
    expect(logs).toEqual(["[job-offers] Job Offer offer-1 text read (or read already)", "[job-offers] Job Offer gone text not found", "[job-offers] ignored a malformed text reading"]);
  });

  it("reads nothing in a worker without the reading", async () => {
    const logs: string[] = [];
    await createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line) })[JOB_OFFER_TEXT_READ]!.handler({ jobOfferId: "offer-1", candidateId: "marie" });
    expect(logs).toEqual(["[job-offers] Job Offer offer-1 not read: no reading in this worker"]);
  });
});

describe("the fetch of an Entity Logo (ADR-0126)", () => {
  it("fetches the logo of each domain the web app queued, never tried again: a failure is retried after 30 days", async () => {
    const ran: string[] = [];
    const logs: string[] = [];
    const job = createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line), entityLogoFetch: { run: async (domain) => (ran.push(domain), { outcome: "ok", source: "site", sourceUrl: `https://${domain}/apple-touch-icon.png` }) } })[ENTITY_LOGO_FETCH];

    expect(ENTITY_LOGO_FETCH).toBe("entity-logo-fetch");
    expect(job?.retry).toBeUndefined();
    await job!.handler({ domain: "acme.fr" });
    await job!.handler({ domain: "WWW.Acme.fr" });
    await job!.handler({ domain: 42 });

    expect(ran).toEqual(["acme.fr"]);
    expect(logs).toEqual(["[entity-logos] acme.fr: ok (https://acme.fr/apple-touch-icon.png)", "[entity-logos] ignored a malformed job", "[entity-logos] ignored a malformed job"]);
  });

  it("says when the logo came from Logo.dev, never its address (#1277)", async () => {
    const logs: string[] = [];
    const entityLogoFetch = { run: async () => ({ outcome: "ok" as const, source: "logo_dev" as const, sourceUrl: "https://api.logo.dev/v2/brands/logo?domain=acme.fr" }) };
    await createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line), entityLogoFetch })[ENTITY_LOGO_FETCH]!.handler({ domain: "acme.fr" });
    expect(logs).toEqual(["[entity-logos] acme.fr: ok (Logo.dev)"]);
  });

  it("says why a domain has no logo", async () => {
    const logs: string[] = [];
    const entityLogoFetch = { run: async () => ({ outcome: "none" as const, reasons: ["robots" as const] }) };
    await createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line), entityLogoFetch })[ENTITY_LOGO_FETCH]!.handler({ domain: "acme.fr" });
    expect(logs).toEqual(["[entity-logos] acme.fr: none (robots)"]);
  });

  it("leaves the domain pending when this worker cannot fetch: it is queued again an hour later", async () => {
    const logs: string[] = [];
    await createJobs({ ...otherDeps, database: noDatabase, log: (line) => logs.push(line) })[ENTITY_LOGO_FETCH]!.handler({ domain: "acme.fr" });
    expect(logs).toEqual(["[entity-logos] acme.fr not fetched: no fetch in this worker"]);
  });
});

describe("the Follow-ups job", () => {
  it("proposes, every working morning, the Follow-ups now due", async () => {
    const runs: Date[] = [];
    const now = new Date("2026-11-12T06:00:00Z");
    const job = createJobs({ ...otherDeps, database: noDatabase, now: () => now, followUps: { proposeDue: async (at) => void runs.push(at) } })[FOLLOW_UPS];

    expect(job?.cron).toBe("0 6 * * 1-5");
    await job!.handler({});
    expect(runs).toEqual([now]);
  });
});

describe("Livraison's daily email job", () => {
  it("emails the delivery status every day at 18:00 French time, saying how many; says why when the token is missing; quiet without recipients", async () => {
    const logs: string[] = [];
    const send = vi.fn(async () => ({ sent: 2, failed: 0 }) as const);
    const job = createJobs({ ...otherDeps, database: noDatabase, deliveryStatusEmails: { send }, log: (line) => logs.push(line) })[DELIVERY_STATUS_EMAIL]!;

    expect(job).toMatchObject({ cron: "0 18 * * *", tz: "Europe/Paris" });
    await job.handler({});
    send.mockResolvedValueOnce({ sent: 1, failed: 1 } as never);
    await job.handler({});
    send.mockResolvedValueOnce({ skipped: "missingToken" } as never);
    await job.handler({});
    send.mockResolvedValueOnce({ skipped: "noRecipients" } as never);
    await job.handler({});

    expect(logs).toEqual([
      "[delivery-status] 2 email(s) sent",
      "[delivery-status] 1 email(s) sent; 1 could not be sent",
      "[delivery-status] DELIVERY_STATUS_EMAIL_TO is set but GITHUB_STATUS_TOKEN is not: no email sent",
    ]);
    await expect(createJobs({ ...otherDeps, database: noDatabase })[DELIVERY_STATUS_EMAIL]!.handler({})).resolves.toBeUndefined();
  });
});

describe("the « Prêt à clore » job (#1141)", () => {
  it("checks the Signalements' issues against the deployed commit hourly (and when the worker starts), saying what it did", async () => {
    const logs: string[] = [];
    const afterDeploy = vi.fn(async (): Promise<ReadyToCloseOutcome> => ({ checked: 3, ready: ["a", "b"], failed: 0 }));
    const job = createJobs({ ...otherDeps, database: noDatabase, signalementsReadyToClose: { afterDeploy }, log: (line) => logs.push(line) })[SIGNALEMENTS_READY_TO_CLOSE]!;

    expect(job.cron).toBe("23 * * * *");
    await job.handler({});
    afterDeploy.mockResolvedValueOnce({ checked: 1, ready: [], failed: 1 } as never);
    await job.handler({});
    afterDeploy.mockResolvedValueOnce({ checked: 0, ready: [], failed: 0 } as never);
    await job.handler({});
    afterDeploy.mockResolvedValueOnce({ skipped: "missing_token" } as never);
    await job.handler({});

    expect(logs).toEqual([
      "[signalements] 3 issue(s) checked against the deployed commit; 2 Signalement(s) « Prêt à clore »",
      "[signalements] 1 issue(s) checked against the deployed commit; 0 Signalement(s) « Prêt à clore »; 1 could not be read, left to the next run",
      "[signalements] GITHUB_STATUS_TOKEN is not set: « Prêt à clore » not checked",
    ]);
    await expect(createJobs({ ...otherDeps, database: noDatabase })[SIGNALEMENTS_READY_TO_CLOSE]!.handler({})).resolves.toBeUndefined();
  });
});

describe("the Appointment Reminders job", () => {
  it("emails, every day at 18:00 French time, the Appointment Reminders due, saying how many", async () => {
    const logs: string[] = [];
    const sendDue = vi.fn(async () => ({ emails: 2, items: 3, failed: 0, notified: 0 }));
    const job = createJobs({ ...otherDeps, database: noDatabase, appointmentReminders: { sendDue }, log: (line) => logs.push(line) })[APPOINTMENT_REMINDERS]!;

    expect(job).toMatchObject({ cron: "0 18 * * *", tz: "Europe/Paris" });
    await job.handler({});
    sendDue.mockResolvedValueOnce({ emails: 1, items: 1, failed: 1, notified: 2 });
    await job.handler({});

    expect(sendDue).toHaveBeenCalledTimes(2);
    expect(logs).toEqual([
      "[appointment-reminders] 2 Appointment Reminder(s) sent, for 3 Agenda Item(s)",
      "[appointment-reminders] 1 Appointment Reminder(s) sent, for 1 Agenda Item(s); 1 could not be sent, left to the next run; 2 Push notification(s) queued",
    ]);
  });

  it("does nothing without Appointment Reminders, or before the web app has created their tables", async () => {
    await expect(createJobs({ ...otherDeps, database: noDatabase })[APPOINTMENT_REMINDERS]!.handler({})).resolves.toBeUndefined();
    const missingTable = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    const sendDue = vi.fn(async () => Promise.reject(missingTable));
    await expect(createJobs({ ...otherDeps, database: noDatabase, appointmentReminders: { sendDue } })[APPOINTMENT_REMINDERS]!.handler({})).resolves.toBeUndefined();
  });
});

describe("the Push notifications job (#698)", () => {
  it("sends one notification to the person's devices, saying how it went", async () => {
    const logs: string[] = [];
    const send = vi.fn(async () => ({ sent: 2, failed: 1, removed: 1 }));
    const job = createJobs({ ...otherDeps, database: noDatabase, pushNotifications: { send }, log: (line) => logs.push(line) })[PUSH_NOTIFICATIONS_SEND]!;

    await job.handler({ personId: "cand_marie", notification: { event: "job_search_results", jobSearchId: "7f1c2a0e-3b4d-4e5f-8a9b-0c1d2e3f4a5b" } });
    await job.handler({ personId: "cand_admin", notification: { event: "test" }, platform: "ios" });

    expect(send.mock.calls).toEqual([
      ["cand_marie", { event: "job_search_results", jobSearchId: "7f1c2a0e-3b4d-4e5f-8a9b-0c1d2e3f4a5b" }, {}],
      ["cand_admin", { event: "test" }, { platform: "ios" }],
    ]);
    expect(logs).toEqual([
      "[push-notifications] job_search_results: 2 sent, 1 failed (1 device removed)",
      "[push-notifications] test: 2 sent, 1 failed (1 device removed)",
    ]);
  });

  it("drops a job that names no person or no event it knows, and is not retried: a notification late is no use", async () => {
    const logs: string[] = [];
    const send = vi.fn(async () => ({ sent: 0, failed: 0, removed: 0 }));
    const job = createJobs({ ...otherDeps, database: noDatabase, pushNotifications: { send }, log: (line) => logs.push(line) })[PUSH_NOTIFICATIONS_SEND]!;
    await job.handler({ notification: { event: "test" } });
    await job.handler({ personId: "cand_marie", notification: { event: "spam" } });
    await job.handler({ personId: "cand_marie", notification: { event: "test" }, platform: "windows" });
    expect(send).not.toHaveBeenCalled();
    expect(logs).toHaveLength(3);
    expect(job.retry).toEqual({ limit: 0, delaySeconds: 0 });
  });

  it("deletes the failures 90 days old, nightly", async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 4 }));
    const logs: string[] = [];
    const job = createJobs({ ...otherDeps, database: { query } as unknown as JobsDeps["database"], log: (line) => logs.push(line) })[PUSH_FAILURES_PURGE]!;
    expect(job.cron).toBeDefined();
    await job.handler({});
    expect(logs).toEqual(["[push-notifications] 4 failure(s) purged, 90 days after"]);
  });
});

describe("the Legal Text notices job (#547)", () => {
  it("emails the notices due every day, and is tried again while some could not be sent, saying how many", async () => {
    const logs: string[] = [];
    const sendDue = vi.fn(async () => ({ emails: 3, failed: 0 }));
    const job = createJobs({ ...otherDeps, database: noDatabase, legalTextNotices: { sendDue }, log: (line) => logs.push(line) })[LEGAL_TEXT_NOTICES]!;

    expect(job.cron).toMatch(/^\d+ \d+ \* \* \*$/);
    expect(job.retry).toMatchObject({ limit: expect.any(Number), backoff: true });
    await job.handler({});
    sendDue.mockResolvedValueOnce({ emails: 0, failed: 0 });
    await job.handler({});
    sendDue.mockResolvedValueOnce({ emails: 1, failed: 2 });
    await expect(job.handler({})).rejects.toThrow("2 Legal Text notice(s) could not be sent");

    expect(logs).toEqual(["[legal-text-notices] 3 notice email(s) sent", "[legal-text-notices] 1 notice email(s) sent; 2 could not be sent, left to the next try"]);
  });

  it("does nothing without Legal Text notices, or before the web app has created their tables", async () => {
    await expect(createJobs({ ...otherDeps, database: noDatabase })[LEGAL_TEXT_NOTICES]!.handler({})).resolves.toBeUndefined();
    const missingTable = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    const sendDue = vi.fn(async () => Promise.reject(missingTable));
    await expect(createJobs({ ...otherDeps, database: noDatabase, legalTextNotices: { sendDue } })[LEGAL_TEXT_NOTICES]!.handler({})).resolves.toBeUndefined();
  });
});

describe("private Coach agreement notices",()=>{
  it("retries failed deliveries with backoff and completes after the remaining recipient succeeds",async()=>{
    const sendNotices=vi.fn(async()=>({sent:1,failed:1}));
    const job=createJobs({...otherDeps,database:noDatabase,coachSpaceV2:()=>true,coachContracts:{sendNotices,purge:async()=>0}})["coach-contracts.notices"]!;
    expect(job.retry).toMatchObject({backoff:true});
    await expect(job.handler({})).rejects.toThrow("Coach agreement notices require retry");
    sendNotices.mockResolvedValueOnce({sent:1,failed:0});
    await expect(job.handler({})).resolves.toBeUndefined();
  });
});

describe("« Espace coach v2 » off (ADR-0107): the Human Coach epic's jobs", () => {
  const epic = () => {
    const calls: string[] = [];
    const called = (name: string) => async () => {
      calls.push(name);
      return name.endsWith("sendNotices") ? { sent: 0, failed: 0 } : 0;
    };
    const deps = {
      coachingTaxes: { deliverCopies: called("tax.deliverCopies"), purge: called("tax.purge"), reencrypt: called("tax.reencrypt") },
      coachingContentReports: { deliverNotices: called("reports.deliverNotices"), purge: called("reports.purge") },
      coachingNotifications: { sendDue: called("notifications.sendDue"), purge: called("notifications.purge") },
      coachingCancellations: { expireChoices: called("cancellations.expireChoices"), retiredCoaches: called("cancellations.retiredCoaches"), deliverNotices: called("cancellations.deliverNotices") },
      coachingRefunds: { runPending: called("refunds.runPending"), purge: called("refunds.purge") },
      coachingBooking: {
        replayPending: called("booking.replayPending"),
        deliverCancellations: called("booking.deliverCancellations"),
        deliverNotices: called("booking.deliverNotices"),
        purge: called("booking.purge"),
        observeLegal: async () => (calls.push("booking.observeLegal"), true),
      },
      coachingConnect: { runMonthly: called("connect.runMonthly"), purge: called("connect.purge") },
      coachPages: { deliverNotices: called("pages.deliverNotices"), purge: called("pages.purge") },
      coachAssociations: { deliverInvitations: called("associations.deliverInvitations"), purge: called("associations.purge") },
      coachContracts: { sendNotices: called("contracts.sendNotices"), purge: called("contracts.purge") },
      coachEnrolments: { deliverNotices: called("enrolments.deliverNotices"), purge: called("enrolments.purge") },
    } as unknown as Partial<JobsDeps>;
    return { calls, deps };
  };
  const SENDING = [
    "coaching-tax.copies",
    "coaching-content-reports.send",
    "coaching-notifications.send",
    "coaching-cancellations.reconcile",
    "coaching-refunds.reconcile",
    "coaching-booking.sync",
    "coaching-connect.payouts",
    "coach-pages.notices",
    "coach-associations.invitations",
    "coach-contracts.notices",
    "coach-enrolments.notices",
  ];

  it("send, sync and pay nothing while it is off, or not given", async () => {
    for (const coachSpaceV2 of [() => false, undefined]) {
      const { calls, deps } = epic();
      const jobs = createJobs({ ...otherDeps, database: noDatabase, ...deps, ...(coachSpaceV2 ? { coachSpaceV2 } : {}) });
      for (const name of SENDING) await jobs[name]!.handler({});
      expect(calls).toEqual([]);
    }
  });

  it("run as before once it is on, asked at each run (no restart)", async () => {
    let on = false;
    const { calls, deps } = epic();
    const jobs = createJobs({ ...otherDeps, database: noDatabase, ...deps, coachSpaceV2: () => on });
    await jobs["coaching-notifications.send"]!.handler({});
    expect(calls).toEqual([]);
    on = true;
    for (const name of SENDING) await jobs[name]!.handler({});
    expect(calls).toEqual([
      "tax.deliverCopies",
      "reports.deliverNotices",
      "notifications.sendDue",
      "cancellations.retiredCoaches",
      "cancellations.expireChoices",
      "cancellations.deliverNotices",
      "refunds.runPending",
      "booking.replayPending",
      "booking.deliverCancellations",
      "booking.deliverNotices",
      "booking.observeLegal",
      "connect.runMonthly",
      "pages.deliverNotices",
      "associations.deliverInvitations",
      "contracts.sendNotices",
      "enrolments.deliverNotices",
    ]);
  });

  it("still purge their own tables while it is off: they send nothing to anybody", async () => {
    const { calls, deps } = epic();
    const jobs = createJobs({ ...otherDeps, database: noDatabase, ...deps, coachSpaceV2: () => false });
    for (const name of ["coaching-tax.retention", "coaching-notifications.purge", "coach-contracts.purge"]) await jobs[name]!.handler({});
    expect(calls).toEqual(["tax.reencrypt", "tax.purge", "notifications.purge", "contracts.purge"]);
  });
});

describe("the Nouveautés email job (#566)", () => {
  it("sends the Nouveautés emails due every day, saying how many went and how many are left to the next run", async () => {
    const logs: string[] = [];
    const sendDue = vi.fn(async () => ({ emails: 2, failed: 0 }));
    const job = createJobs({ ...otherDeps, database: noDatabase, nouveautesEmails: { sendDue }, log: (line) => logs.push(line) })[NOUVEAUTES_EMAILS]!;

    expect(job.cron).toMatch(/^\d+ \d+ \* \* \*$/);
    await job.handler({});
    sendDue.mockResolvedValueOnce({ emails: 0, failed: 0 });
    await job.handler({});
    sendDue.mockResolvedValueOnce({ emails: 1, failed: 1 });
    await job.handler({});

    expect(logs).toEqual(["[nouveautes-emails] 2 Nouveautés email(s) sent", "[nouveautes-emails] 1 Nouveautés email(s) sent; 1 could not be sent, left to the next run"]);
  });

  it("does nothing without the Nouveautés email, or before the web app has created its tables", async () => {
    await expect(createJobs({ ...otherDeps, database: noDatabase })[NOUVEAUTES_EMAILS]!.handler({})).resolves.toBeUndefined();
    const missingTable = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    const sendDue = vi.fn(async () => Promise.reject(missingTable));
    await expect(createJobs({ ...otherDeps, database: noDatabase, nouveautesEmails: { sendDue } })[NOUVEAUTES_EMAILS]!.handler({})).resolves.toBeUndefined();
  });
});

describe("the Provider Secrets re-encryption job", () => {
  it("re-encrypts, every night and when asked, the Provider Secrets not under the newest master key, saying how many", async () => {
    const logs: string[] = [];
    const reencrypt = vi.fn(async () => 2);
    const job = createJobs({ ...otherDeps, database: noDatabase, providerSecrets: { reencrypt }, log: (line) => logs.push(line) })[PROVIDER_SECRETS_REENCRYPT]!;

    expect(job.cron).toBe("15 4 * * *");
    await job.handler({});

    expect(reencrypt).toHaveBeenCalledTimes(1);
    expect(logs).toEqual(["[provider-secrets] 2 Provider Secret(s) re-encrypted under the newest master key"]);
  });

  it("re-encrypts the Exchanges with them, sealed under the same master keys, so that an older key can be removed (#1099)", async () => {
    const logs: string[] = [];
    const exchanges = { reencrypt: vi.fn(async () => 3) };
    const job = createJobs({ ...otherDeps, database: noDatabase, providerSecrets: { reencrypt: async () => 0 }, exchanges, log: (line) => logs.push(line) })[PROVIDER_SECRETS_REENCRYPT]!;

    await job.handler({});

    expect(exchanges.reencrypt).toHaveBeenCalledTimes(1);
    expect(logs).toEqual(["[exchanges] 3 Exchange(s) re-encrypted under the newest master key"]);
  });

  it("does nothing without Provider Secrets, or before the web app has created their table", async () => {
    await expect(createJobs({ ...otherDeps, database: noDatabase })[PROVIDER_SECRETS_REENCRYPT]!.handler({})).resolves.toBeUndefined();
    const missingTable = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    const reencrypt = vi.fn(async () => Promise.reject(missingTable));
    await expect(createJobs({ ...otherDeps, database: noDatabase, providerSecrets: { reencrypt } })[PROVIDER_SECRETS_REENCRYPT]!.handler({})).resolves.toBeUndefined();
  });
});

describe("the reference data refresh job (#236)", () => {
  it("asks INSEE and France Travail again for the Sectors', Subsectors' and Domains' labels once a month, saying how each went", async () => {
    const logs: string[] = [];
    const refresh = vi.fn(async () => ({ naf: "refreshed" as const, romeDomains: { failed: "api.francetravail.fr answered 503" } }));
    const job = createJobs({ ...otherDeps, database: noDatabase, referenceData: { refresh }, log: (line) => logs.push(line) })[REFERENCE_DATA_REFRESH]!;

    expect(job.cron).toBe("0 5 2 * *");
    await job.handler({});

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(logs).toEqual(["[reference-data] naf: refreshed, romeDomains: failed (api.francetravail.fr answered 503), its labels kept"]);
  });

  it("does nothing without reference data, or before the web app has created its table", async () => {
    await expect(createJobs({ ...otherDeps, database: noDatabase })[REFERENCE_DATA_REFRESH]!.handler({})).resolves.toBeUndefined();
    const missingTable = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    const refresh = vi.fn(async () => Promise.reject(missingTable));
    await expect(createJobs({ ...otherDeps, database: noDatabase, referenceData: { refresh } })[REFERENCE_DATA_REFRESH]!.handler({})).resolves.toBeUndefined();
  });
});

describe("the monthly web search alert job (#403)", () => {
  it("checks the month's web search spend against its threshold every 10 minutes, saying when super-admins were emailed", async () => {
    const logs: string[] = [];
    const check = vi.fn(async () => ({ month: "2026-10", spendEur: 2.4, thresholdEur: 2, outcome: "sent" as const }));
    const job = createJobs({ ...otherDeps, database: noDatabase, webSearchAlert: { check }, log: (line) => logs.push(line) })[WEB_SEARCH_ALERT]!;

    expect(job.cron).toBe("*/10 * * * *");
    await job.handler({});

    expect(check).toHaveBeenCalledTimes(1);
    expect(logs).toEqual(["[web-search-alert] 2026-10: web search spend €2.40 reached its alert threshold of €2.00, super-admins emailed; nothing is cut"]);
  });

  it("says nothing below the threshold or once emailed; does nothing without it, or before the web app has created its tables", async () => {
    const logs: string[] = [];
    const below = vi.fn(async () => ({ month: "2026-10", spendEur: 1, thresholdEur: 2, outcome: "below" as const }));
    await createJobs({ ...otherDeps, database: noDatabase, webSearchAlert: { check: below }, log: (line) => logs.push(line) })[WEB_SEARCH_ALERT]!.handler({});
    expect(logs).toEqual([]);
    await expect(createJobs({ ...otherDeps, database: noDatabase })[WEB_SEARCH_ALERT]!.handler({})).resolves.toBeUndefined();
    const missingTable = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    await expect(createJobs({ ...otherDeps, database: noDatabase, webSearchAlert: { check: async () => Promise.reject(missingTable) } })[WEB_SEARCH_ALERT]!.handler({})).resolves.toBeUndefined();
  });
});

describe("the daily « Quota atteint » email job (#1117)", () => {
  it("checks the Tools' quotas every 10 minutes, saying when the Administrators were emailed", async () => {
    const logs: string[] = [];
    const check = vi.fn(async () => ({ day: "2026-11-25", tools: ["openai", "tavily"], outcome: "sent" as const }));
    const job = createJobs({ ...otherDeps, database: noDatabase, toolQuotaAlert: { check }, log: (line) => logs.push(line) })[TOOL_QUOTA_ALERT]!;

    expect(job.cron).toBe("*/10 * * * *");
    await job.handler({});

    expect(check).toHaveBeenCalledTimes(1);
    expect(logs).toEqual(["[tool-quota-alert] 2026-11-25: quota reached for openai, tavily; every Administrator emailed, no other email today"]);
  });

  it("says nothing with no quota reached or once emailed; does nothing without it, or before the web app has created its tables", async () => {
    const logs: string[] = [];
    for (const outcome of ["none", "already_sent"] as const) {
      const check = vi.fn(async () => ({ day: "2026-11-25", tools: [], outcome }));
      await createJobs({ ...otherDeps, database: noDatabase, toolQuotaAlert: { check }, log: (line) => logs.push(line) })[TOOL_QUOTA_ALERT]!.handler({});
    }
    expect(logs).toEqual([]);
    await expect(createJobs({ ...otherDeps, database: noDatabase })[TOOL_QUOTA_ALERT]!.handler({})).resolves.toBeUndefined();
    const missingTable = Object.assign(new Error("relation does not exist"), { code: "42P01" });
    await expect(createJobs({ ...otherDeps, database: noDatabase, toolQuotaAlert: { check: async () => Promise.reject(missingTable) } })[TOOL_QUOTA_ALERT]!.handler({})).resolves.toBeUndefined();
  });

  it("fails the run when the emails could not be sent, so the next one tries again", async () => {
    const check = vi.fn(async () => Promise.reject(new Error("SMTP down")));
    await expect(createJobs({ ...otherDeps, database: noDatabase, toolQuotaAlert: { check } })[TOOL_QUOTA_ALERT]!.handler({})).rejects.toThrow("SMTP down");
  });
});

describe("the Job Search timeouts job", () => {
  it("fails, every 5 minutes, the Job Searches the worker never answered, so they give their use back", async () => {
    let expired = 0;
    const logs: string[] = [];
    const job = createJobs({
      ...otherDeps,
      database: noDatabase,
      jobSearches: { record: async () => {}, progress: async () => {}, live: async () => {}, stopRequested: async () => false, expireTimedOut: async () => ++expired },
      log: (line) => void logs.push(line),
    })[JOB_SEARCH_TIMEOUTS];

    expect(job?.cron).toBe("*/5 * * * *");
    await job!.handler({});
    expect(expired).toBe(1);
    expect(logs).toEqual(["[job-searches] 1 Job Search(es) timed out, their use given back"]);
  });

  it("has nothing to expire before the web app has created its tables", async () => {
    const job = createJobs({
      ...otherDeps,
      database: noDatabase,
      jobSearches: { record: async () => {}, progress: async () => {}, live: async () => {}, stopRequested: async () => false, expireTimedOut: async () => Promise.reject(Object.assign(new Error("no table"), { code: "42P01" })) },
    })[JOB_SEARCH_TIMEOUTS];

    await expect(job!.handler({})).resolves.toBeUndefined();
  });
});

describe.skipIf(!connectionString)("worker jobs (needs Postgres: DATABASE_URL)", () => {
  let throwaway: Awaited<ReturnType<typeof createThrowawayDatabase>>;
  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_worker_jobs");
    // The candidate table as far as private Job Offers need it.
    await throwaway.pool.query("CREATE TABLE IF NOT EXISTS candidate (id text PRIMARY KEY)");
    await migrateJobOffers(throwaway.pool);
  });
  afterEach(async () => {
    await throwaway.drop();
  });

  it("forgets, every 15 minutes, the Job Offers Guests captured more than 23 hours ago (ADR-0003)", async () => {
    const jobOffers = createJobOffers(throwaway.pool);
    const captured = await jobOffers.capture({ title: "DAF", content: "Poste de DAF à Lyon." }, "guest");
    const tomorrow = new Date(Date.now() + 24 * 3_600_000);

    const job = createJobs({ ...otherDeps, database: throwaway.pool, now: () => tomorrow })["guests.forget"];

    expect(job?.cron).toBe("*/15 * * * *");
    await job!.handler({});
    expect(await jobOffers.get(captured.ok ? captured.jobOffer.id : "")).toBeNull();
  });

  it("has nothing to forget before the web app has created its tables", async () => {
    const empty = await createThrowawayDatabase("test_worker_jobs_empty");
    try {
      await expect(createJobs({ ...otherDeps, database: empty.pool })["guests.forget"]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
    }
  });

  it("re-checks every day the Job Offers Candidates are applying to, and expires those gone at their source twice in a row", async () => {
    // Applications need Candidates: a database with the Candidate accounts too.
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateProfiles(database);
      await migrateJobOffers(database);
      await migrateApplications(database);
      const jobOffers = createJobOffers(database);
      const profiles = createProfiles(database);
      const applications = createApplications(database, { jobOffers, profiles });
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const session = (await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } };
      const candidateId = session.user.id;
      const profile = await profiles.create(candidateId, { masterCv, searchCriteria: criteria });
      const followed = await jobOffers.capture({ source: { url: "https://emploi.example.fr/offres/daf" }, title: "DAF", content: "Poste de DAF à Lyon." });
      const unfollowed = await jobOffers.capture({ source: { url: "https://emploi.example.fr/offres/autre" }, title: "DAF", content: "Autre poste de DAF." });
      if (!profile.ok || !followed.ok || !unfollowed.ok) throw new Error("fixture refused");
      const saved = await applications.save(candidateId, { jobOfferId: followed.jobOffer.id, profileId: profile.profile.id });
      if (!saved.ok) throw new Error("fixture Application refused");
      const id = followed.jobOffer.id;

      const requested: string[] = [];
      const fetch = (async (input: string) => {
        requested.push(String(input));
        return String(input).endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response("", { status: 410 });
      }) as typeof globalThis.fetch;
      const logs: string[] = [];
      const jobAt = (days: number) => {
        const at = new Date(Date.now() + days * 86_400_000);
        return { at, job: createJobs({ ...otherDeps, database, now: () => at, fetch, log: (line) => logs.push(line) })[SOURCE_RECHECK]! };
      };

      const first = jobAt(4);
      expect(first.job.cron).toBe("0 4 * * *");
      await first.job.handler({});
      expect(await jobOffers.get(id)).not.toHaveProperty("expiredAt");

      const second = jobAt(7.5);
      await second.job.handler({});
      expect(await jobOffers.get(id)).toMatchObject({ expiredAt: second.at });

      expect(logs).toEqual([
        "[source-recheck] 1 Job Offer(s) re-checked, 1 gone, 0 expired, 0 unread",
        "[source-recheck] 1 Job Offer(s) re-checked, 1 gone, 1 expired, 0 unread",
      ]);
      expect(requested).not.toContain("https://emploi.example.fr/offres/autre");
      expect(await jobOffers.get(unfollowed.jobOffer.id)).not.toHaveProperty("expiredAt");
    } finally {
      await testAuth.stop();
    }
  });

  it("purges, every night, the Coach Conversations whose last message is 12 months old", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateProfiles(database);
      await migrateJobOffers(database);
      await migrateApplications(database);
      await migrateJobSearches(database);
      await migrateJobDigests(database);
      await migrateCoachConversations(database);
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const session = (await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } };
      const conversations = createCoachConversations(database, {
        coach: {
          reply: async () => ({
            ok: true,
            reply: "Bonjour Marie",
            outcome: "replied",
            cost: { provider: "mistral", model: "mistral-large-latest", inputTokens: 100, outputTokens: 50, cachedInputTokens: 0, eur: 0.0001 },
            provenance: { v: 1, steps: [], sites: [], startedAt: "2026-10-13T08:00:00.000Z", wallMs: 0 },
            playbooks: [],
            consultations: [],
          }),
        },
        profiles: createProfiles(database),
      });
      const sent = await conversations.send(session.user.id, { message: "Bonjour" });
      if (!sent.ok) throw new Error("fixture refused");
      const logs: string[] = [];
      const jobAt = (days: number) =>
        createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[COACH_CONVERSATIONS_PURGE]!;

      expect(jobAt(0).cron).toBe("30 3 * * *");
      await jobAt(360).handler({});
      expect(await conversations.open(session.user.id, sent.conversation.id)).not.toBeNull();

      await jobAt(370).handler({});
      expect(await conversations.open(session.user.id, sent.conversation.id)).toBeNull();
      expect(logs).toEqual(["[coach-conversations] 1 Coach Conversation(s) purged, 12 months after their last message"]);
    } finally {
      await testAuth.stop();
    }
  });

  it("purges, every night, the Back Office Assistant conversations whose last message is 12 months old", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateAssistantConversations(database);
      const cookie = await signInWithMagicLink(testAuth, "claire@jobbbox.fr");
      const session = (await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } };
      const conversations = createAssistantConversations(database, {
        assistant: {
          reply: async () => ({
            ok: true,
            reply: "Bonjour Claire",
            outcome: "replied",
            cost: { provider: "mistral", model: "mistral-large-latest", inputTokens: 100, outputTokens: 50, cachedInputTokens: 0, eur: 0.0001 },
            sections: ["planQuotas"],
            provenance: { v: 1, steps: [], sites: [], startedAt: "2026-10-13T08:00:00.000Z", wallMs: 0 },
          }),
        },
      });
      const sent = await conversations.send({ id: session.user.id, access: { roles: ["support"], can: () => true } }, { message: "Bonjour" });
      if (!sent.ok) throw new Error("fixture refused");
      const logs: string[] = [];
      const jobAt = (days: number) =>
        createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[BACK_OFFICE_ASSISTANT_PURGE]!;

      expect(jobAt(0).cron).toBe("35 3 * * *");
      await jobAt(360).handler({});
      expect(await conversations.open(session.user.id, sent.conversation.id)).not.toBeNull();

      await jobAt(370).handler({});
      expect(await conversations.open(session.user.id, sent.conversation.id)).toBeNull();
      expect(logs).toEqual(["[back-office-assistant] 1 Back Office Assistant conversation(s) purged, 12 months after their last message"]);
    } finally {
      await testAuth.stop();
    }
  });

  it("has no Back Office Assistant conversation to purge before the web app has created its tables", async () => {
    const empty = await createThrowawayDatabase("test_worker_jobs_empty");
    try {
      await expect(createJobs({ ...otherDeps, database: empty.pool })[BACK_OFFICE_ASSISTANT_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
    }
  });

  it("purges, every night, the Back Office Audit entries 3 years old", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateBilling(database);
      await migrateBackOfficeAudit(database);
      const cookie = await signInWithMagicLink(testAuth, "claire@jobbbox.fr");
      const session = (await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string; email: string } };
      const unused = async () => {
        throw new Error("not under test");
      };
      const backOffice = createBackOffice(database, { billing: createBilling({ database, baseURL: "http://localhost:3000" }), humanCoaches: { add: unused, retire: unused } });
      await backOffice.setPlanQuotas(session.user, "free", { ...STARTING_PLAN_QUOTAS.free, matchScores: 4 });
      const logs: string[] = [];
      const jobAt = (days: number) =>
        createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[BACK_OFFICE_AUDIT_PURGE]!;

      expect(jobAt(0).cron).toBe("45 3 * * *");
      await jobAt(3 * 365 - 5).handler({});
      expect(await backOffice.journal()).toHaveLength(1);

      await jobAt(3 * 365 + 5).handler({});
      expect(await backOffice.journal()).toEqual([]);
      expect(logs).toEqual(["[back-office-audit] 1 Back Office Audit entry(ies) purged, 3 years after they were made"]);
    } finally {
      await testAuth.stop();
    }
  });

  it("purges, every night, the Acceptances of deleted accounts: the CGU ones 5 years after the deletion, the CGV ones 10 years after (#510)", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateAcceptances(database);
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const candidateId = ((await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } }).user.id;
      const registry = () => [
        { text: "cgu" as const, version: "2026-01-01", url: "/legal/cgu/2026-01-01", sha256: "a".repeat(64), change: "substantielle" as const },
        { text: "cgv" as const, version: "2026-01-01", url: "/legal/cgv/2026-01-01", sha256: "b".repeat(64), change: "substantielle" as const },
      ];
      const acceptances = createAcceptances(database, { registry, secret: "test-secret-test-secret-test-secret-0123" });
      await acceptances.accept(candidateId, "2026-01-01");
      await acceptances.acceptAtCheckout(candidateId, { channel: "paiement_plan", checkoutSessionId: "cs_test_1", immediateExecutionRequested: true });
      await database.query(`DELETE FROM candidate WHERE id = $1`, [candidateId]);
      const logs: string[] = [];
      const jobAt = (days: number) =>
        createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[ACCEPTANCES_PURGE]!;
      const kept = async () => (await database.query<{ text: string }>(`SELECT text FROM legal_acceptance ORDER BY id`)).rows.map((row) => row.text);

      expect(jobAt(0).cron).toBe("10 4 * * *");
      await jobAt(5 * 365 - 5).handler({});
      expect(await kept()).toEqual(["cgu", "cgv"]);
      await jobAt(5 * 365 + 5).handler({});
      expect(await kept()).toEqual(["cgv"]);
      await jobAt(10 * 365 + 5).handler({});
      expect(await kept()).toEqual([]);
      expect(logs).toEqual([
        "[acceptances] 1 Acceptance(s) of deleted accounts purged (CGU 5 years, CGV 10 years after the deletion)",
        "[acceptances] 1 Acceptance(s) of deleted accounts purged (CGU 5 years, CGV 10 years after the deletion)",
      ]);
      const empty = await createThrowawayDatabase("test_worker_jobs_empty");
      try {
        await expect(createJobs({ ...otherDeps, database: empty.pool })[ACCEPTANCES_PURGE]!.handler({})).resolves.toBeUndefined();
      } finally {
        await empty.drop();
      }
    } finally {
      await testAuth.stop();
    }
  });

  it("purges, every night, the Job discovery runs' query texts 30 days old, keeping their figures, and the runs 24 months old (#404)", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      for (const migrate of [migrateProfiles, migrateJobOffers, migrateBilling, migrateJobSearches, migrateBackOfficeAudit, migrateDiscoveryRuns]) await migrate(database);
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const candidateId = ((await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } }).user.id;
      const created = await createProfiles(database).create(candidateId, { masterCv, searchCriteria: { targetRole: "Directeur financier", locations: ["Lyon"] } });
      if (!created.ok) throw new Error("fixture Profile refused");
      const runs = createDiscoveryRuns(database, { now: () => new Date(Date.now() + 1000 * 86_400_000) });
      const id = await runs.record({
        trigger: "job_digest",
        startedAt: new Date(),
        durationMs: 1000,
        candidateId,
        profileId: created.profile.id,
        jobSearchId: null,
        criteria,
        metrics: measuredMetrics as never,
        stopReason: "exhausted",
        newJobOffers: 1,
        searches: [{ kind: "plan", queries: ["Offre d'emploi « Directeur financier » à Lyon"], page: 1, provider: "perplexity", fallback: false, results: 6, newJobOffers: 1, costEur: 0.00086 }],
      });
      const logs: string[] = [];
      const jobAt = (days: number) => createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[DISCOVERY_RUNS_PURGE]!;

      expect(jobAt(0).cron).toBe("5 4 * * *");
      await jobAt(29).handler({});
      expect((await runs.get(id))?.searches[0]?.queries).toEqual(["Offre d'emploi « Directeur financier » à Lyon"]);

      await jobAt(31).handler({});
      expect(await runs.get(id)).toMatchObject({ queriesKept: false, searches: [{ queries: [], results: 6, newJobOffers: 1 }], newJobOffers: 1, metrics: measuredMetrics });

      await jobAt(2 * 366).handler({});
      expect(await runs.get(id)).toBeNull();
      expect(logs).toEqual([
        "[discovery-runs] 1 run(s)' query texts purged after 30 days, 0 run(s) after 24 months",
        "[discovery-runs] 0 run(s)' query texts purged after 30 days, 1 run(s) after 24 months",
      ]);
    } finally {
      await testAuth.stop();
    }
  });

  it("purges, every hour, the Received offer emails' texts 72 hours after they arrived, and the emails 12 months after (#442)", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateEmailIntake(database);
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const candidateId = ((await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } }).user.id;
      const arrived = new Date("2026-10-27T09:30:00Z");
      const emailIntake = createEmailIntake(database, { domain: () => "alertes.jobbbox.test", now: () => arrived });
      const { address } = await emailIntake.switchOn(candidateId);
      const cipher = createAesGcmCipher(new Map([[1, createSecretKey(randomBytes(32))]]));
      const inbound = createEmailIntakeInbound(database, {
        switchedOn: async () => true,
        emailIntake,
        cipher: () => cipher,
        queue: { send: async () => {} },
        settings: () => ({ secret: "inbound-secret", mtaIpRanges: [], dailyCap: 10 }),
        now: () => arrived,
      });
      await inbound.handle(new Request("http://localhost/api/email-intake/inbound", { method: "POST", ...inboundRequest(alertEmail(address), "inbound-secret") }));
      const [email] = (await emailIntakeOf(database, candidateId)).receivedOfferEmails;
      const logs: string[] = [];
      const jobAt = (hours: number) => createJobs({ ...otherDeps, database, now: () => new Date(arrived.getTime() + hours * 3_600_000), log: (line) => logs.push(line) })[EMAIL_INTAKE_PURGE]!;

      expect(jobAt(0).cron).toBe("20 * * * *");
      await jobAt(71).handler({});
      expect(await receivedTextOf(database, cipher, email!.id)).not.toBeNull();

      await jobAt(73).handler({});
      expect(await receivedTextOf(database, cipher, email!.id)).toBeNull();
      expect((await emailIntakeOf(database, candidateId)).receivedOfferEmails).toHaveLength(1);

      await jobAt(366 * 24).handler({});
      expect((await emailIntakeOf(database, candidateId)).receivedOfferEmails).toEqual([]);
      expect(logs).toEqual([
        "[email-intake] 1 Received offer email text(s) purged after 72 hours, 0 Received offer email(s) after 12 months",
        "[email-intake] 0 Received offer email text(s) purged after 72 hours, 1 Received offer email(s) after 12 months",
      ]);
    } finally {
      await testAuth.stop();
    }
  });

  it("purges, with them, Activité's Emails reçus rows and the Linked mailbox events 24 months after, not with the emails (#449)", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateEmailIntake(database);
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const candidateId = ((await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } }).user.id;
      const arrived = new Date("2026-10-27T09:30:00Z");
      const emailIntake = createEmailIntake(database, { domain: () => "alertes.jobbbox.test", now: () => arrived });
      await emailIntake.switchOn(candidateId);
      const activity = createEmailIntakeActivity(database);
      const logs: string[] = [];
      const jobAt = (days: number) => createJobs({ ...otherDeps, database, now: () => new Date(arrived.getTime() + days * 86_400_000), log: (line) => logs.push(line) })[EMAIL_INTAKE_PURGE]!;

      await jobAt(366).handler({});
      expect(await activity.linkedMailboxEvents(10)).toHaveLength(1);

      await jobAt(731).handler({});
      expect(await activity.linkedMailboxEvents(10)).toEqual([]);
      expect(logs).toEqual(["[email-intake] 0 Emails reçus row(s) and 1 Linked mailbox event(s) purged after 24 months"]);
    } finally {
      await testAuth.stop();
    }
  });

  it("purges, every night, the Offer box entries 12 months after their first Arrival (ADR-0090), none before the web app has created its table", async () => {
    const testAuth = await startTestAuth();
    const empty = await createThrowawayDatabase("test_worker_jobs_offer_box_empty");
    try {
      const database = testAuth.database;
      for (const migrate of [migrateProfiles, migrateJobOffers, migrateApplications, migrateOfferBox]) await migrate(database);
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const candidateId = ((await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } }).user.id;
      const captured = await createJobOffers(database).capture({ source: { url: "https://carrieres.example.fr/daf" }, title: "DAF H/F", content: "Poste à pourvoir." });
      if (!captured.ok) throw new Error("fixture Job Offer refused");
      await recordArrivals(database, { candidateId, profileId: null, source: "email", at: new Date(), jobOfferIds: [captured.jobOffer.id] });
      const logs: string[] = [];
      const jobAt = (days: number) => createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[OFFER_BOX_PURGE]!;

      expect(jobAt(0).cron).toBe("25 4 * * *");
      await jobAt(360).handler({});
      expect(await offerBoxOf(database, candidateId)).toHaveLength(1);
      await jobAt(370).handler({});
      expect(await offerBoxOf(database, candidateId)).toEqual([]);
      expect(logs).toEqual(["[offer-box] 1 Offer box entry(ies) purged, 12 months after their first Arrival"]);
      await expect(createJobs({ ...otherDeps, database: empty.pool })[OFFER_BOX_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
      await testAuth.stop();
    }
  });

  it("purges, every night, the Enriched Contacts 180 days after they were last reached (ADR-0122, #1219), none before the web app has created its tables", async () => {
    const testAuth = await startTestAuth();
    const empty = await createThrowawayDatabase("test_worker_jobs_enriched_contacts_empty");
    try {
      const database = testAuth.database;
      await database.query(`CREATE TABLE company (company_key text PRIMARY KEY, siren text, name text, merged_into text, updated_at timestamptz NOT NULL DEFAULT now())`);
      await migrateEnrichedContacts(database);
      await database.query(`INSERT INTO company (company_key, name) VALUES ('name:acme', 'Acme')`);
      await database.query(
        `INSERT INTO company_contact (company_key, provider, provider_person_id, name, found_name, found_at, retrieved_at, last_reached_at) VALUES ('name:acme', 'apollo', 'p-1', 'Claire', 'Claire', now(), now(), now())`,
      );
      const logs: string[] = [];
      const jobAt = (days: number) => createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[ENRICHED_CONTACTS_PURGE]!;

      expect(jobAt(0).cron).toBe("35 4 * * *");
      await jobAt(179).handler({});
      expect((await database.query(`SELECT count(*)::int AS n FROM company_contact`)).rows).toEqual([{ n: 1 }]);
      await jobAt(181).handler({});
      expect((await database.query(`SELECT count(*)::int AS n FROM company_contact`)).rows).toEqual([{ n: 0 }]);
      expect(logs).toEqual(["[enriched-contacts] 1 Enriched Contact(s) purged, 180 days after they were last reached"]);
      await expect(createJobs({ ...otherDeps, database: empty.pool })[ENRICHED_CONTACTS_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
      await testAuth.stop();
    }
  });

  it("has no Received offer email to purge before the web app has created its tables", async () => {
    const empty = await createThrowawayDatabase("test_worker_jobs_email_intake_empty");
    try {
      await expect(createJobs({ ...otherDeps, database: empty.pool })[EMAIL_INTAKE_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
    }
  });

  it("has no Job discovery run to purge before the web app has created its tables", async () => {
    const empty = await createThrowawayDatabase("test_worker_jobs_runs_empty");
    try {
      await expect(createJobs({ ...otherDeps, database: empty.pool })[DISCOVERY_RUNS_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
    }
  });

  it("purges, every night, the AI Message Log 30 days old and the AI Usage 24 months old", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateAiUsage(database);
      const usage = createPostgresUsageLog(database);
      const call = { candidateId: null, task: "scoring" as const, provider: "mistral" as const, endpoint: "fake", model: "m", inputTokens: 1, outputTokens: 1, outcome: "ok" as const, sent: true, durationMs: 1, costEur: 0, tools: [] };
      await usage.record({ ...call, transcript: { messages: [{ role: "user", content: "Score" }], reply: "82" }, at: new Date() });
      const logs: string[] = [];
      const jobAt = (days: number) => createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[AI_USAGE_PURGE]!;
      const counted = async () => (await database.query<{ usage: number; logs: number }>(`SELECT (SELECT count(*) FROM ai_usage)::int AS usage, (SELECT count(*) FROM ai_message_log)::int AS logs`)).rows[0];

      expect(jobAt(0).cron).toBe("50 3 * * *");
      await jobAt(29).handler({});
      expect(await counted()).toEqual({ usage: 1, logs: 1 });

      await jobAt(31).handler({});
      expect(await counted()).toEqual({ usage: 1, logs: 0 });

      await jobAt(2 * 366).handler({});
      expect(await counted()).toEqual({ usage: 0, logs: 0 });
      expect(logs).toEqual([
        "[ai-usage] 1 AI Message Log(s) purged after 30 days, 0 AI call(s) and 0 external API call(s) after 24 months",
        "[ai-usage] 0 AI Message Log(s) purged after 30 days, 1 AI call(s) and 0 external API call(s) after 24 months",
      ]);
    } finally {
      await testAuth.stop();
    }
  });

  it("has no AI Usage to purge before the web app has created its tables", async () => {
    const empty = await createThrowawayDatabase("test_worker_jobs_empty");
    try {
      await expect(createJobs({ ...otherDeps, database: empty.pool })[AI_USAGE_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
    }
  });

  it("purges, every night, the Unanswered Questions last asked 12 months ago (#344)", async () => {
    const throwaway = await createThrowawayDatabase("test_worker_jobs_unanswered");
    try {
      const database = throwaway.pool;
      await migrateUnansweredQuestions(database);
      await createUnansweredQuestions(database, { identityOf: async () => null }).notice("marie", {
        question: "Où est passé le losange vert ?",
        reply: { text: "En haut à droite.", outcome: "replied", aboutJobbbox: true },
        language: "fr",
      });
      const logs: string[] = [];
      const jobAt = (days: number) =>
        createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[UNANSWERED_QUESTIONS_PURGE]!;
      const counted = async () => (await database.query<{ n: number }>("SELECT count(*)::int AS n FROM unanswered_question")).rows[0]!.n;

      expect(jobAt(0).cron).toBe("50 3 * * *");
      await jobAt(300).handler({});
      expect(await counted()).toBe(1);
      await jobAt(367).handler({});
      expect(await counted()).toBe(0);
      expect(logs).toEqual(["[unanswered-questions] 1 Unanswered Question(s) purged"]);
      await expect(createJobs({ ...otherDeps, database: (await createThrowawayDatabase("test_worker_jobs_empty")).pool })[UNANSWERED_QUESTIONS_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await throwaway.drop();
    }
  });

  it("purges, every night, the Signalements marked « traité » 12 months ago, never one still « nouveau » (#374)", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateSignalements(database);
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const marie = ((await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } }).user.id;
      const signalements = createSignalements(database, { version: "test" });
      const sent = async () => {
        const result = await signalements.send(marie, { type: "bug", message: "Le bouton « Enregistrer » ne fait rien.", path: "/", textSize: "standard" }, { userAgent: null, interfaceLanguage: "fr" });
        if (!result.ok) throw new Error("fixture Signalement refused");
        return result.signalement.id;
      };
      const handled = await sent();
      await signalements.changeStatus(handled, "traite");
      const nouveau = await sent();
      const logs: string[] = [];
      const jobAt = (days: number) => createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[SIGNALEMENTS_PURGE]!;
      const kept = async () => (await signalementsOf(database, marie)).map((signalement) => signalement.id).sort();

      expect(jobAt(0).cron).toBe("40 3 * * *");
      await jobAt(360).handler({});
      expect(await kept()).toEqual([handled, nouveau].sort());

      await jobAt(370).handler({});
      expect(await kept()).toEqual([nouveau]);
      await jobAt(5_000).handler({});
      expect(await kept()).toEqual([nouveau]);
      expect(logs).toEqual(["[signalements] 1 Signalement(s) purged, 12 months after they were marked traité"]);
    } finally {
      await testAuth.stop();
    }
  });

  it("purges, every night, the Consumption days more than 12 months old, French time (#799)", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateConsumption(database);
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const marie = ((await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } }).user.id;
      await countUse(database, marie, "coach", new Date("2025-11-04T12:00:00Z"));
      await countUse(database, marie, "coach", new Date("2025-11-05T12:00:00Z"));
      await countUse(database, marie, "jobSearch", new Date("2026-11-05T12:00:00Z"));
      const logs: string[] = [];
      const jobAt = (iso: string) => createJobs({ ...otherDeps, database, now: () => new Date(iso), log: (line) => logs.push(line) })[CONSUMPTION_PURGE]!;
      const kept = async () => (await consumptionOf(database, marie)).map((row) => `${row.day} ${row.tool}`);

      expect(jobAt("2026-11-05T12:00:00Z").cron).toBe("25 4 * * *");
      await jobAt("2026-11-05T12:00:00Z").handler({});
      expect(await kept()).toEqual(["2026-11-05 jobSearch", "2025-11-05 coach"]);
      await jobAt("2026-11-05T23:30:00Z").handler({}); // 00:30 on the 6th in Paris
      await jobAt("2026-11-05T23:30:00Z").handler({});

      expect(await kept()).toEqual(["2026-11-05 jobSearch"]);
      expect(logs).toEqual(["[consumption] 1 day(s) of Consumption purged, 12 months old", "[consumption] 1 day(s) of Consumption purged, 12 months old"]);
      await expect(createJobs({ ...otherDeps, database: (await createThrowawayDatabase("test_worker_jobs_empty")).pool })[CONSUMPTION_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await testAuth.stop();
    }
  });

  it("purges, every night, the Extension Events 12 months old, and a Guest's 30 days old (#924)", async () => {
    const testAuth = await startTestAuth();
    try {
      const database = testAuth.database;
      await migrateExtensionEvents(database);
      const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
      const marie = ((await (await testAuth.request("/api/auth/get-session", { cookie })).json()) as { user: { id: string } }).user.id;
      const recordedAt = async (iso: string, candidateId: string | null) => {
        await recordExtensionAction(database, { candidateId, extensionVersion: "0.2.0" }, "capture");
        await database.query(`UPDATE extension_event SET at = $1 WHERE id = (SELECT max(id) FROM extension_event)`, [iso]);
      };
      await recordedAt("2025-11-01T12:00:00Z", marie);
      await recordedAt("2026-10-01T12:00:00Z", marie);
      await recordedAt("2026-10-01T12:00:00Z", null);
      await recordedAt("2026-11-01T12:00:00Z", null);
      const logs: string[] = [];
      const jobAt = (iso: string) => createJobs({ ...otherDeps, database, now: () => new Date(iso), log: (line) => logs.push(line) })[EXTENSION_EVENTS_PURGE]!;
      const kept = async () => (await database.query<{ day: string; guest: boolean }>(`SELECT to_char(at, 'YYYY-MM-DD') AS day, candidate_id IS NULL AS guest FROM extension_event ORDER BY at, guest`)).rows;

      expect(jobAt("2026-11-05T12:00:00Z").cron).toBe("20 4 * * *");
      await jobAt("2026-11-05T12:00:00Z").handler({});
      await jobAt("2026-11-05T12:00:00Z").handler({});

      expect(await kept()).toEqual([
        { day: "2026-10-01", guest: false },
        { day: "2026-11-01", guest: true },
      ]);
      expect((await extensionEventsOf(database, marie)).map((event) => event.at.toISOString().slice(0, 10))).toEqual(["2026-10-01"]);
      expect(logs).toEqual(["[extension-events] 2 Extension Event(s) purged, 12 months old, or 30 days for a Guest's"]);
      const empty = await createThrowawayDatabase("test_worker_jobs_empty");
      try {
        await expect(createJobs({ ...otherDeps, database: empty.pool })[EXTENSION_EVENTS_PURGE]!.handler({})).resolves.toBeUndefined();
      } finally {
        await empty.drop();
      }
    } finally {
      await testAuth.stop();
    }
  });

  it("has no Signalement to purge before the web app has created its tables", async () => {
    const empty = await createThrowawayDatabase("test_worker_jobs_empty");
    try {
      await expect(createJobs({ ...otherDeps, database: empty.pool })[SIGNALEMENTS_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
    }
  });

  it("purges, every night, the Guardrail Triggers 24 months old (#228)", async () => {
    const throwaway = await createThrowawayDatabase("test_worker_jobs_guardrails");
    try {
      const database = throwaway.pool;
      await migrateGuardrails(database);
      await createGuardrailStore(database, { serving: "latest" }).triggers.record({ guardrail: "distress", setting: "block", action: "blocked", agent: "ai_coach", at: new Date() });
      const logs: string[] = [];
      const jobAt = (days: number) =>
        createJobs({ ...otherDeps, database, now: () => new Date(Date.now() + days * 86_400_000), log: (line) => logs.push(line) })[GUARDRAIL_TRIGGERS_PURGE]!;
      const counted = async () => (await database.query<{ n: number }>("SELECT count(*)::int AS n FROM guardrail_trigger")).rows[0]!.n;

      expect(jobAt(0).cron).toBe("55 3 * * *");
      await jobAt(365).handler({});
      expect(await counted()).toBe(1);
      await jobAt(2 * 366).handler({});
      expect(await counted()).toBe(0);
      expect(logs).toEqual(["[guardrails] 1 Guardrail Trigger(s) purged, 24 months after they were recorded"]);
      await expect(createJobs({ ...otherDeps, database: (await createThrowawayDatabase("test_worker_jobs_empty")).pool })[GUARDRAIL_TRIGGERS_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await throwaway.drop();
    }
  });

  it("has no Back Office Audit to purge before the web app has created its tables", async () => {
    const empty = await createThrowawayDatabase("test_worker_jobs_empty");
    try {
      await expect(createJobs({ ...otherDeps, database: empty.pool })[BACK_OFFICE_AUDIT_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
    }
  });

  it("has nothing to purge before the web app has created its tables", async () => {
    const empty = await createThrowawayDatabase("test_worker_jobs_empty");
    try {
      await expect(createJobs({ ...otherDeps, database: empty.pool })[COACH_CONVERSATIONS_PURGE]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
    }
  });

  it("has nothing to re-check before the web app has created its tables", async () => {
    const empty = await createThrowawayDatabase("test_worker_jobs_empty");
    try {
      await expect(createJobs({ ...otherDeps, database: empty.pool })[SOURCE_RECHECK]!.handler({})).resolves.toBeUndefined();
    } finally {
      await empty.drop();
    }
  });
});
