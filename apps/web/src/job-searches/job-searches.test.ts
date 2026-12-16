import type { LiveDiscoveryMetrics, MasterCvContent, Provenance, ProvenanceEvent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApplications, migrateApplications, type Applications } from "../applications";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { createBilling, migrateBilling, STARTING_PLAN_QUOTAS, type Billing } from "../billing";
import { createConsumption } from "../consumption";
import { JOB_OFFER_TEXT_READ_QUEUE } from "../job-offers/text-reading";
import { createJobOffers, createSourceChecks, migrateJobOffers, type JobOffers } from "../job-offers";
import { offerBoxOf } from "../offer-box";
import { createProfiles, migrateProfiles, type Profiles } from "../profiles";
import type { PushNotification } from "../push-notifications";
import { createJobSearchReports, createJobSearches, JOB_DISCOVERY_QUEUE, migrateJobSearches, type JobSearches } from "./index";

const masterCv: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [{ title: "Directrice financière", employer: "Groupe Seb", location: "Lyon", period: "2005 – 2024", description: "Consolidation IFRS." }],
  education: [],
  skills: ["IFRS", "SAP"],
  languages: [],
};

describe.skipIf(!connectionString)("Job Searches (needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let database: Pool;
  let profiles: Profiles;
  let jobOffers: JobOffers;
  let applications: Applications;
  let billing: Billing;
  let jobSearches: JobSearches;
  let sent: { name: string; data: object }[];
  let clock: { now: Date };
  let candidateId: string;
  let otherCandidateId: string;
  let profileId: string;

  async function signIn(email: string) {
    const cookie = await signInWithMagicLink(testAuth, email);
    return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id as string;
  }

  async function createProfile(owner: string) {
    const created = await profiles.create(owner, { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"], contractTypes: ["cdi"], remoteWorkOptions: [] } });
    if (!created.ok) throw new Error("fixture Profile refused");
    return created.profile.id;
  }

  async function capture(title: string, details: object, postedAt?: Date) {
    const captured = await jobOffers.capture(
      { source: { url: `https://carrieres.example.fr/${encodeURIComponent(title)}` }, title, content: `${title}. Poste à pourvoir.`, ...details },
      "candidate",
      postedAt ? { postedAt } : {},
    );
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    return captured.jobOffer.id;
  }

  async function started(owner = candidateId, profile = profileId) {
    const result = await jobSearches.start(owner, { profileId: profile });
    if (!result.ok) throw new Error(`fixture Job Search refused: ${JSON.stringify(result)}`);
    return result.jobSearch;
  }

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.auth.options.database as Pool;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateBilling(database);
    await migrateJobSearches(database);
    clock = { now: new Date("2026-10-15T10:00:00+02:00") };
    profiles = createProfiles(database);
    jobOffers = createJobOffers(database);
    applications = createApplications(database, { jobOffers, profiles });
    billing = createBilling({ database, baseURL: "http://localhost:3000", now: () => clock.now });
    // Three Job Searches a week on Free (it starts with one), so a test can search more than once.
    await billing.setPlanQuotas("free", { ...STARTING_PLAN_QUOTAS.free, jobSearches: 3 });
    sent = [];
    jobSearches = createJobSearches(database, {
      profiles,
      jobOffers,
      applications,
      quotas: billing,
      queue: { send: async (name, data) => void sent.push({ name, data }) },
      now: () => clock.now,
    });
    candidateId = await signIn("marie.dupont@example.fr");
    otherCandidateId = await signIn("paul.martin@example.fr");
    profileId = await createProfile(candidateId);
  });
  afterEach(async () => {
    await testAuth.stop();
  });

  it("starting a Job Search for one of the Candidate's Profiles asks for Job discovery on that Profile", async () => {
    const result = await jobSearches.start(candidateId, { profileId });

    expect(result).toMatchObject({ ok: true, jobSearch: { status: "searching", profile: { id: profileId, name: "DAF" }, results: [] } });
    const jobSearchId = result.ok ? result.jobSearch.id : "";
    expect(sent).toEqual([{ name: JOB_DISCOVERY_QUEUE, data: { candidateId, profileId, jobSearchId } }]);
    expect(await jobSearches.get(candidateId, jobSearchId)).toMatchObject({ id: jobSearchId, status: "searching" });
  });

  it("shows the Job Offers found, best Match Score first, each with the Application the Candidate already has", async () => {
    const weak = await capture("Contrôleur de gestion", { location: "Marseille", contractType: "cdd", skills: ["Excel"] });
    const strong = await capture("DAF H/F", { employer: "Acme Industrie", location: "Lyon", contractType: "cdi", skills: ["IFRS", "SAP"] });
    const jobSearch = await started();
    const saved = await applications.save(candidateId, { jobOfferId: strong, profileId });
    if (!saved.ok) throw new Error("fixture Application refused");

    await jobSearches.record(jobSearch.id, { jobOfferIds: [weak, strong] });

    const done = await jobSearches.get(candidateId, jobSearch.id);
    expect(done?.status).toBe("done");
    expect(done?.results.map((result) => [result.jobOffer.title, result.applicationId])).toEqual([
      ["DAF H/F", saved.application.id],
      ["Contrôleur de gestion", null],
    ]);
    expect(done?.results[0]).toMatchObject({ jobOffer: { employer: "Acme Industrie", location: "Lyon", contractType: "cdi" }, matchScore: { score: 100 } });
    expect(done!.results[0]!.matchScore.score).toBeGreaterThan(done!.results[1]!.matchScore.score);
  });

  it("queues the worker's reading of a Job Offer shown that lacks a field and was never read, once, never reading it itself (#1382)", async () => {
    const lacking = await capture("Contrôleur de gestion", { location: "Lyon" });
    const complete = await capture("DAF H/F", { location: "Lyon", contractType: "cdi", skills: ["IFRS"], requiredExperienceYears: 10, salary: { min: 90000 } });
    const jobSearch = await started();
    await jobSearches.record(jobSearch.id, { jobOfferIds: [lacking, complete] });
    sent = [];

    await jobSearches.get(candidateId, jobSearch.id);
    await jobSearches.get(candidateId, jobSearch.id);

    expect(sent).toEqual([{ name: JOB_OFFER_TEXT_READ_QUEUE, data: { jobOfferId: lacking, candidateId } }]);
  });

  it("brings the Job Offers it kept to the Candidate's Offer box, with its Profile, done, stopped or failed (ADR-0090)", async () => {
    const found = await capture("DAF H/F", { employer: "Acme Industrie", location: "Lyon" });
    const stoppedWith = await capture("Contrôleur de gestion", { location: "Lyon" });
    const done = await started();
    await jobSearches.record(done.id, { jobOfferIds: [found] });
    const stopped = await started();
    clock.now = new Date(clock.now.getTime() + 60_000);
    await jobSearches.record(stopped.id, { stopped: true, jobOfferIds: [stoppedWith, found] });
    // A later report changes nothing: the Job Search is over.
    await jobSearches.record(done.id, { jobOfferIds: [] });

    expect((await offerBoxOf(database, candidateId)).map(({ jobOfferId, profileId: profile, arrivalSources }) => [jobOfferId, profile, arrivalSources.map((arrival) => arrival.source)])).toEqual([
      [found, profileId, ["job_search"]],
      [stoppedWith, profileId, ["job_search"]],
    ]);
    expect(await offerBoxOf(database, otherCandidateId)).toEqual([]);
  });

  it("shows a Job Offer the Candidate écarta from their Offer box « Écartée », and only to them (#816)", async () => {
    const dismissed = await capture("DAF H/F", { employer: "Acme Industrie", location: "Lyon" });
    const undecided = await capture("Contrôleur de gestion", { location: "Lyon" });
    const theirs = await started();
    await jobSearches.record(theirs.id, { jobOfferIds: [dismissed, undecided] });
    const others = await started(otherCandidateId, await createProfile(otherCandidateId));
    await jobSearches.record(others.id, { jobOfferIds: [dismissed] });
    await database.query(`UPDATE offer_box_entry SET state = 'dismissed', decided_at = now() WHERE candidate_id = $1 AND job_offer_id = $2`, [candidateId, dismissed]);

    const results = (await jobSearches.get(candidateId, theirs.id))!.results;
    expect(Object.fromEntries(results.map((result) => [result.jobOffer.id, result.dismissed]))).toEqual({ [dismissed]: true, [undecided]: false });
    expect((await jobSearches.get(otherCandidateId, others.id))!.results.map((result) => result.dismissed)).toEqual([false]);
  });

  it("names the Search Criteria its Match Scores are against: the Profile's current ones", async () => {
    const jobSearch = await started();
    const changed = await profiles.changeSearchCriteria(candidateId, profileId, {
      searchCriteria: { targetRole: "DAF", locations: ["Villeurbanne"], contractTypes: ["cdi"], remoteWorkOptions: [], minSalary: 85000 },
    });
    expect(changed.ok).toBe(true);

    expect((await jobSearches.get(candidateId, jobSearch.id))?.profile).toEqual({
      id: profileId,
      name: "DAF",
      searchCriteria: { targetRole: "DAF", locations: ["Villeurbanne"], contractTypes: ["cdi"], remoteWorkOptions: [], minSalary: 85000, sectors: [], subsectors: [], domains: [] },
    });
  });

  it("ranks an undated Job Offer below a dated one with an equal Match Score, never above a lower one (#116)", async () => {
    const lyon = { location: "Lyon", contractType: "cdi", skills: ["IFRS", "SAP"] };
    const undated = await capture("DAF H/F – A", lyon);
    const dated = await capture("DAF H/F – B", lyon, new Date("2026-10-01T00:00:00Z"));
    const weakDated = await capture("Contrôleur de gestion", { location: "Marseille", contractType: "cdd" }, new Date("2026-10-10T00:00:00Z"));
    const jobSearch = await started();

    await jobSearches.record(jobSearch.id, { jobOfferIds: [weakDated, undated, dated] });

    const results = (await jobSearches.get(candidateId, jobSearch.id))!.results;
    expect(results.map((result) => [result.jobOffer.id, result.jobOffer.postedAt])).toEqual([
      [dated, new Date("2026-10-01T00:00:00Z")],
      [undated, undefined],
      [weakDated, new Date("2026-10-10T00:00:00Z")],
    ]);
    expect(results[0]!.matchScore.score).toBe(results[1]!.matchScore.score);
    expect(results[1]!.matchScore.score).toBeGreaterThan(results[2]!.matchScore.score);
  });

  it("leaves Expired Job Offers out of the results", async () => {
    const expired = await capture("DAF H/F", { location: "Lyon", contractType: "cdi" });
    const published = await capture("Contrôleur de gestion", { location: "Lyon" });
    const jobSearch = await started();
    await jobSearches.record(jobSearch.id, { jobOfferIds: [expired, published] });
    expect((await jobSearches.get(candidateId, jobSearch.id))?.results).toHaveLength(2);

    // Two gone checks in a row at its source make it an Expired Job Offer.
    const sourceChecks = createSourceChecks(testAuth.auth.options.database as Pool);
    await sourceChecks.record(expired, "gone", new Date(Date.now() + 3 * 86_400_000));
    await sourceChecks.record(expired, "gone", new Date(Date.now() + 6 * 86_400_000));

    expect((await jobSearches.get(candidateId, jobSearch.id))?.results.map((result) => result.jobOffer.id)).toEqual([published]);
  });

  it("never shows, nor counts, a Job Offer private to another Candidate among its results (ADR-0049)", async () => {
    const theirs = await jobOffers.capture({ title: "DAF H/F, client confidentiel", content: "Mon client cherche son DAF à Lyon." }, "candidate", { privateTo: otherCandidateId });
    if (!theirs.ok) throw new Error("fixture Job Offer refused");
    const published = await capture("Contrôleur de gestion", { location: "Lyon" });
    const jobSearch = await started();
    await jobSearches.record(jobSearch.id, { jobOfferIds: [theirs.jobOffer.id, published] });

    expect((await jobSearches.get(candidateId, jobSearch.id))?.results.map((result) => result.jobOffer.id)).toEqual([published]);
    expect((await jobSearches.notifications(candidateId)).notifications[0]?.outcome).toMatchObject({ status: "done", found: 1 });
  });

  it("gives the Profile's latest done Job Search, with its results, to the Candidate only", async () => {
    expect(await jobSearches.latest(candidateId, profileId)).toBeNull();
    const older = await started();
    await jobSearches.record(older.id, { jobOfferIds: [await capture("Contrôleur de gestion", { location: "Lyon" })] });
    clock.now = new Date("2026-10-16T10:00:00+02:00");
    const newer = await started();
    await jobSearches.record(newer.id, { jobOfferIds: [await capture("DAF H/F", { location: "Lyon", contractType: "cdi" })] });
    clock.now = new Date("2026-10-17T10:00:00+02:00");
    await started(); // still searching: not done yet

    const latest = await jobSearches.latest(candidateId, profileId);

    expect(latest).toMatchObject({ id: newer.id, status: "done" });
    expect(latest?.results.map((result) => result.jobOffer.title)).toEqual(["DAF H/F"]);
    expect(await jobSearches.latest(otherCandidateId, profileId)).toBeNull();
    expect(await jobSearches.latest(candidateId, "not-a-uuid")).toBeNull();
  });

  it("gives the Profile's Job Search still searching, to the Candidate only, until it is done or past its time", async () => {
    expect(await jobSearches.searching(candidateId, profileId)).toBeNull();
    const first = await started();
    expect(await jobSearches.searching(candidateId, profileId)).toMatchObject({ id: first.id, status: "searching" });
    expect(await jobSearches.searching(otherCandidateId, profileId)).toBeNull();
    expect(await jobSearches.searching(candidateId, "not-a-uuid")).toBeNull();

    await jobSearches.record(first.id, { jobOfferIds: [] });
    expect(await jobSearches.searching(candidateId, profileId)).toBeNull();

    const forgotten = await started();
    clock.now = new Date(clock.now.getTime() + 16 * 60 * 1000);
    expect(await jobSearches.searching(candidateId, profileId)).toBeNull();
    expect(await jobSearches.get(candidateId, forgotten.id)).toMatchObject({ status: "failed", failure: "timeout" });
  });

  it("lists the Candidate's Job Searches, most recent first, each with its Profile, outcome, Job Offers found and whether it is still unseen (#606)", async () => {
    expect(await jobSearches.list(candidateId)).toEqual([]);
    const done = await started();
    await jobSearches.record(done.id, { jobOfferIds: [await capture("DAF H/F", { location: "Lyon" }), await capture("Contrôleur de gestion", { location: "Lyon" })] });
    clock.now = new Date("2026-10-16T10:00:00+02:00");
    const seen = await started();
    await jobSearches.record(seen.id, { jobOfferIds: [] });
    await jobSearches.dismissNotification(candidateId, seen.id);
    clock.now = new Date("2026-10-17T10:00:00+02:00");
    const running = await started();
    await started(otherCandidateId, await createProfile(otherCandidateId));

    expect(await jobSearches.list(candidateId)).toEqual([
      { id: running.id, profile: { id: profileId, name: "DAF" }, status: "searching", startedAt: new Date("2026-10-17T10:00:00+02:00"), found: 0, unseen: false },
      { id: seen.id, profile: { id: profileId, name: "DAF" }, status: "done", startedAt: new Date("2026-10-16T10:00:00+02:00"), found: 0, unseen: false },
      { id: done.id, profile: { id: profileId, name: "DAF" }, status: "done", startedAt: new Date("2026-10-15T10:00:00+02:00"), found: 2, unseen: true },
    ]);
  });

  it("lists a Job Search nobody finished in time as failed (#606)", async () => {
    const forgotten = await started();
    clock.now = new Date(clock.now.getTime() + 16 * 60 * 1000);

    expect(await jobSearches.list(candidateId)).toMatchObject([{ id: forgotten.id, status: "failed", unseen: true }]);
  });

  it("only searches for the Candidate's own, active Profiles", async () => {
    const othersProfile = await createProfile(otherCandidateId);
    expect(await jobSearches.start(candidateId, { profileId: othersProfile })).toEqual({ ok: false, error: "not_found" });
    expect(await jobSearches.start(candidateId, {})).toMatchObject({ ok: false, errors: [{ field: "profileId" }] });

    await profiles.archive(candidateId, profileId);
    expect(await jobSearches.start(candidateId, { profileId })).toEqual({ ok: false, error: "archived" });
    expect(sent).toEqual([]);
  });

  it("keeps each Candidate's Job Searches to themselves", async () => {
    const jobSearch = await started();

    expect(await jobSearches.get(otherCandidateId, jobSearch.id)).toBeNull();
    expect(await jobSearches.get(candidateId, "not-a-job-search")).toBeNull();
  });

  it("lets a Free Candidate start 3 Job Searches a week (as their Plan grants), then shows what Plan lets them go on, without searching", async () => {
    for (let i = 0; i < 3; i++) await started();

    expect(await jobSearches.start(candidateId, { profileId })).toEqual({
      ok: false,
      error: "quota_exceeded",
      refusal: { allowed: false, quota: "jobSearches", plan: "free", planName: { fr: "Gratuit", en: "Free" }, limit: 3, upgradeTo: "standard", upgradeToName: { fr: "Standard", en: "Standard" } },
    });
    expect(sent).toHaveLength(3);

    await billing.setPlanQuotas("free", { ...STARTING_PLAN_QUOTAS.free, jobSearches: 4 });
    expect((await jobSearches.start(candidateId, { profileId })).ok).toBe(true);
  });

  it("shows a Job Search as failed when Job discovery could not run, or never answered", async () => {
    const failed = await started();
    await jobSearches.record(failed.id, { failed: "unavailable" });
    expect(await jobSearches.get(candidateId, failed.id)).toMatchObject({ status: "failed", failure: "unavailable", results: [] });

    const forgotten = await started();
    clock.now = new Date(clock.now.getTime() + 14 * 60 * 1000);
    expect((await jobSearches.get(candidateId, forgotten.id))?.status).toBe("searching");
    clock.now = new Date(clock.now.getTime() + 2 * 60 * 1000);
    expect(await jobSearches.get(candidateId, forgotten.id)).toMatchObject({ status: "failed", failure: "timeout" });
  });

  describe("its Push notification (#699)", () => {
    let notified: { personId: string; notification: PushNotification; once: string | undefined }[];
    let reports: ReturnType<typeof createJobSearchReports>;
    beforeEach(() => {
      notified = [];
      reports = createJobSearchReports(testAuth.auth.options.database as Pool, {
        quotas: billing,
        now: () => clock.now,
        push: { notify: async (personId, notification, options) => (notified.push({ personId, notification, once: options?.once }), true) },
      });
    });

    it("tells the Candidate of the new results of their Job Search, which it opens, once however often Job discovery reports", async () => {
      const jobOfferId = await capture("DAF H/F", { location: "Lyon" });
      const jobSearch = await started();

      await reports.record(jobSearch.id, { jobOfferIds: [jobOfferId] });
      await reports.record(jobSearch.id, { jobOfferIds: [jobOfferId] });

      expect(notified).toEqual([{ personId: candidateId, notification: { event: "job_search_results", jobSearchId: jobSearch.id }, once: `job_search_results:${jobSearch.id}` }]);
    });

    it("tells nothing of a Job Search that found nothing, failed, or that the Candidate stopped", async () => {
      const jobOfferId = await capture("DAF H/F", { location: "Lyon" });
      await reports.record((await started()).id, { jobOfferIds: [] });
      await reports.record((await started()).id, { failed: "unavailable" });
      await reports.record((await started()).id, { stopped: true, jobOfferIds: [jobOfferId] });

      expect(notified).toEqual([]);
    });

    it("records the Job Search all the same when its notification cannot be queued", async () => {
      const jobOfferId = await capture("DAF H/F", { location: "Lyon" });
      const jobSearch = await started();
      const failing = createJobSearchReports(testAuth.auth.options.database as Pool, {
        quotas: billing,
        push: {
          notify: async () => {
            throw new Error("queue unavailable");
          },
        },
      });

      await failing.record(jobSearch.id, { jobOfferIds: [jobOfferId] });

      expect((await jobSearches.get(candidateId, jobSearch.id))?.status).toBe("done");
    });
  });

  it("does not change a finished Job Search when Job discovery reports again", async () => {
    const jobOfferId = await capture("DAF H/F", { location: "Lyon" });
    const jobSearch = await started();
    await jobSearches.record(jobSearch.id, { jobOfferIds: [jobOfferId] });

    await jobSearches.record(jobSearch.id, { failed: "unavailable" });

    expect(await jobSearches.get(candidateId, jobSearch.id)).toMatchObject({ status: "done", results: [{ jobOffer: { id: jobOfferId } }] });
  });

  it("shows the Job Search as failed when Job discovery cannot be queued", async () => {
    const searches = createJobSearches(testAuth.auth.options.database as Pool, {
      profiles,
      jobOffers,
      applications,
      quotas: billing,
      queue: { send: async () => Promise.reject(new Error("connection refused")) },
    });

    const result = await searches.start(candidateId, { profileId });

    expect(result).toMatchObject({ ok: true, jobSearch: { status: "failed" } });
  });
  describe("what a Job Search measured", () => {
    const measured = {
      funnel: { providerUrls: 10, fetched: 4, extracted: 2, alreadyStored: 1, afterDedup: 2, matched: 1 },
      skipped: { robots: 1, site_terms: 2, bot_protection: 3, login_wall: 0, not_public: 0, gone: 1, unreachable: 0, not_a_job_offer: 2, invalid: 0, too_old: 0, site_disabled: 0 },
      costEur: 0.0142,
    };
    const nothing = {
      funnel: { providerUrls: 0, fetched: 0, extracted: 0, alreadyStored: 0, afterDedup: 0, matched: 0 },
      skipped: { robots: 0, site_terms: 0, bot_protection: 0, login_wall: 0, not_public: 0, gone: 0, unreachable: 0, not_a_job_offer: 0, invalid: 0, too_old: 0, site_disabled: 0 },
      costEur: 0,
    };
    const later = (ms: number) => (clock.now = new Date(clock.now.getTime() + ms));

    it("is unknown while it is searching", async () => {
      const jobSearch = await started();

      expect((await jobSearches.get(candidateId, jobSearch.id))?.metrics).toBeNull();
    });

    it("keeps with a finished Job Search its funnel, pages skipped by reason, cost, and how long the Candidate waited", async () => {
      const jobOfferId = await capture("DAF H/F", { location: "Lyon" });
      const jobSearch = await started();
      later(42_500);

      await jobSearches.record(jobSearch.id, { jobOfferIds: [jobOfferId], metrics: measured });

      expect((await jobSearches.get(candidateId, jobSearch.id))?.metrics).toEqual({ ...measured, durationMs: 42_500 });
    });

    it("keeps with a failed Job Search what Job discovery measured before failing", async () => {
      const jobSearch = await started();
      later(8_000);

      await jobSearches.record(jobSearch.id, { failed: "discovery_failed", metrics: measured });

      expect((await jobSearches.get(candidateId, jobSearch.id))?.metrics).toEqual({ ...measured, durationMs: 8_000 });
    });

    it("counts nothing for a Job Search that failed before Job discovery ran, never answered, or could not be queued", async () => {
      const unavailable = await started();
      later(1_000);
      await jobSearches.record(unavailable.id, { failed: "unavailable" });
      expect((await jobSearches.get(candidateId, unavailable.id))?.metrics).toEqual({ ...nothing, durationMs: 1_000 });

      const expired = await started();
      later(20 * 60 * 1000);
      await createJobSearchReports(testAuth.auth.options.database as Pool, { quotas: billing, now: () => clock.now }).expireTimedOut();
      expect((await jobSearches.get(candidateId, expired.id))?.metrics).toEqual({ ...nothing, durationMs: 20 * 60 * 1000 });

      const forgotten = await started();
      later(16 * 60 * 1000);
      expect(await jobSearches.get(candidateId, forgotten.id)).toMatchObject({ status: "failed", metrics: { ...nothing, durationMs: 16 * 60 * 1000 } });

      const searches = createJobSearches(testAuth.auth.options.database as Pool, {
        profiles,
        jobOffers,
        applications,
        quotas: billing,
        queue: { send: async () => Promise.reject(new Error("connection refused")) },
        now: () => clock.now,
      });
      const unqueued = await searches.start(candidateId, { profileId });
      expect(unqueued.ok && (await jobSearches.get(candidateId, unqueued.jobSearch.id))?.metrics).toEqual({ ...nothing, durationMs: 0 });
    });
  });

  describe("the Plan Quota of Job Searches", () => {
    const used = async () => (await billing.entitlements(candidateId)).usedThisWeek.jobSearches;

    it("a successful Job Search uses one", async () => {
      const jobOfferId = await capture("DAF H/F", { location: "Lyon" });
      const jobSearch = await started();
      await jobSearches.record(jobSearch.id, { jobOfferIds: [jobOfferId] });

      expect(await used()).toBe(1);
    });

    it("a Job Search that cannot be queued leaves it unchanged", async () => {
      const searches = createJobSearches(testAuth.auth.options.database as Pool, {
        profiles,
        jobOffers,
        applications,
        quotas: billing,
        queue: { send: async () => Promise.reject(new Error("connection refused")) },
        now: () => clock.now,
      });
      await started();

      expect(await searches.start(candidateId, { profileId })).toMatchObject({ ok: true, jobSearch: { status: "failed" } });

      expect(await used()).toBe(1);
    });

    it("a Job Search the worker records as failed gives its use back, once", async () => {
      const reports = createJobSearchReports(testAuth.auth.options.database as Pool, { quotas: billing, now: () => clock.now });
      await started();
      const failed = await started();

      await reports.record(failed.id, { failed: "discovery_failed" });
      await reports.record(failed.id, { failed: "discovery_failed" });
      await jobSearches.record(failed.id, { failed: "unavailable" });

      expect(await used()).toBe(1);
    });

    it("a Job Search the worker never answered gives its use back once it is shown as failed", async () => {
      await started();
      const forgotten = await started();
      clock.now = new Date(clock.now.getTime() + 16 * 60 * 1000);

      expect((await jobSearches.get(candidateId, forgotten.id))?.status).toBe("failed");
      await jobSearches.get(candidateId, forgotten.id);

      expect(await used()).toBe(1);
    });

    it("Job Searches the worker never answered give their use back when expired, even unseen, once", async () => {
      const reports = createJobSearchReports(testAuth.auth.options.database as Pool, { quotas: billing, now: () => clock.now });
      const forgotten = await started();
      clock.now = new Date(clock.now.getTime() + 10 * 60 * 1000);
      const recent = await started();
      clock.now = new Date(clock.now.getTime() + 6 * 60 * 1000);

      expect(await reports.expireTimedOut()).toBe(1);
      expect(await reports.expireTimedOut()).toBe(0);
      await reports.record(forgotten.id, { failed: "discovery_failed" });

      expect(await used()).toBe(1);
      expect((await jobSearches.get(candidateId, forgotten.id))?.status).toBe("failed");
      expect((await jobSearches.get(candidateId, recent.id))?.status).toBe("searching");
    });

    it("a Job Search already done keeps its use when a failure is reported after", async () => {
      const jobSearch = await started();
      await jobSearches.record(jobSearch.id, { jobOfferIds: [] });

      await jobSearches.record(jobSearch.id, { failed: "unavailable" });

      expect(await used()).toBe(1);
    });
  });
  describe("the Job Search the onboarding offers (ADR-0106, #1000)", () => {
    const used = async () => (await billing.entitlements(candidateId)).usedThisWeek.jobSearches;
    const counted = async () => (await createConsumption(database).forCandidate(candidateId, { from: clock.now, to: clock.now })).totals.jobSearch;
    let bornId: string;
    let ordinaryId: string;

    async function offered(profile = bornId) {
      const result = await jobSearches.startOffered(candidateId, profile);
      if (!result.ok) throw new Error(`fixture offered Job Search refused: ${JSON.stringify(result)}`);
      return result;
    }

    beforeEach(async () => {
      const born = await profiles.create(candidateId, {
        masterCv,
        searchCriteria: { targetRole: "Contrôleuse de gestion", locations: ["Lyon"], contractTypes: [], remoteWorkOptions: [] },
        onboarding: "in_progress",
      });
      if (!born.ok) throw new Error("fixture Profile refused");
      bornId = born.profile.id;
      // The Free Plan's one Job Search a week, spent before the onboarding (done: it keeps its use).
      await billing.setPlanQuotas("free", { ...STARTING_PLAN_QUOTAS.free, jobSearches: 1 });
      ordinaryId = (await started()).id;
      await jobSearches.record(ordinaryId, { jobOfferIds: [] });
    });

    it("starts for a Profile born during its onboarding even with the Plan Quota spent, using none, and Votre consommation does not count it", async () => {
      expect(await jobSearches.start(candidateId, { profileId: bornId })).toMatchObject({ ok: false, error: "quota_exceeded" });

      const { jobSearch, offered: which } = await offered();

      expect(which).toBe("first");
      expect(jobSearch).toMatchObject({ status: "searching", offered: "first", profile: { id: bornId } });
      expect(sent.at(-1)).toEqual({ name: JOB_DISCOVERY_QUEUE, data: { candidateId, profileId: bornId, jobSearchId: jobSearch.id } });
      expect(await jobSearches.get(candidateId, jobSearch.id)).toMatchObject({ offered: "first" });
      expect(await used()).toBe(1);
      expect(await counted()).toBe(1);
      // An ordinary one is not marked.
      expect(await jobSearches.get(candidateId, ordinaryId)).not.toHaveProperty("offered");
    });

    it("is an ordinary Job Search: listed, and its outcome notified", async () => {
      const { jobSearch } = await offered();
      await jobSearches.record(jobSearch.id, { jobOfferIds: [await capture("Contrôleuse de gestion H/F", { location: "Lyon" })] });

      expect((await jobSearches.list(candidateId)).map((summary) => [summary.id, summary.status, summary.found])).toContainEqual([jobSearch.id, "done", 1]);
      expect((await jobSearches.notifications(candidateId)).notifications.map((one) => one.jobSearchId)).toContain(jobSearch.id);
      expect(await used()).toBe(1);
    });

    it("gives no Plan Quota use back, nor takes one off Votre consommation, when it fails, is stopped empty or never answered", async () => {
      const reports = createJobSearchReports(database, { quotas: billing, now: () => clock.now });
      const first = await offered();
      await reports.record(first.jobSearch.id, { failed: "discovery_failed" });
      const restart = await offered();
      clock.now = new Date(clock.now.getTime() + 16 * 60 * 1000);
      expect(await reports.expireTimedOut()).toBe(1);
      expect((await jobSearches.get(candidateId, restart.jobSearch.id))?.status).toBe("failed");

      expect(await used()).toBe(1);
      expect(await counted()).toBe(1);
    });

    it("starts again once, when the target role or locations changed, stopping the first still searching; refused beyond", async () => {
      const first = await offered();

      const restart = await offered();

      expect(restart).toMatchObject({ offered: "restart", jobSearch: { status: "searching", offered: "restart" } });
      expect(await createJobSearchReports(database, { quotas: billing }).stopRequested(first.jobSearch.id)).toBe(true);
      expect(await createJobSearchReports(database, { quotas: billing }).stopRequested(restart.jobSearch.id)).toBe(false);
      expect(await jobSearches.startOffered(candidateId, bornId)).toEqual({ ok: false, error: "used_up" });
      expect(await used()).toBe(1);
    });

    it("does not stop a first one already over when it starts again", async () => {
      const first = await offered();
      await jobSearches.record(first.jobSearch.id, { jobOfferIds: [] });

      await offered();

      expect(await createJobSearchReports(database, { quotas: billing }).stopRequested(first.jobSearch.id)).toBe(false);
      expect((await jobSearches.get(candidateId, first.jobSearch.id))?.status).toBe("done");
    });

    it("never gives a Profile more than its first and its restart, even asked at once", async () => {
      const results = await Promise.all([1, 2, 3, 4].map(() => jobSearches.startOffered(candidateId, bornId)));

      expect(results.filter((result) => result.ok).length).toBeLessThanOrEqual(2);
      const { rows } = await database.query<{ offered: string }>("SELECT offered FROM job_search WHERE profile_id = $1 AND offered IS NOT NULL ORDER BY offered", [bornId]);
      expect(rows.length).toBeLessThanOrEqual(2);
      expect(new Set(rows.map((row) => row.offered)).size).toBe(rows.length);
      await expect(
        database.query("INSERT INTO job_search (candidate_id, profile_id, started_at, offered) VALUES ($1, $2, now(), 'first'), ($1, $2, now(), 'first')", [candidateId, bornId]),
      ).rejects.toThrow();
    });

    it("is refused for a Profile not created by the onboarding, one whose onboarding is finished, an archived one, or anyone else's", async () => {
      expect(await jobSearches.startOffered(candidateId, profileId)).toEqual({ ok: false, error: "not_onboarding" });
      expect(await jobSearches.startOffered(otherCandidateId, bornId)).toEqual({ ok: false, error: "not_found" });
      expect(await jobSearches.startOffered(candidateId, "not-a-uuid")).toEqual({ ok: false, error: "not_found" });
      await database.query("UPDATE profile SET onboarding = 'done' WHERE id = $1", [bornId]);
      expect(await jobSearches.startOffered(candidateId, bornId)).toEqual({ ok: false, error: "not_onboarding" });
      await database.query("UPDATE profile SET onboarding = 'in_progress' WHERE id = $1", [bornId]);
      await profiles.archive(candidateId, bornId);
      expect(await jobSearches.startOffered(candidateId, bornId)).toEqual({ ok: false, error: "archived" });
      expect(sent.filter((one) => (one.data as { profileId: string }).profileId === bornId)).toEqual([]);
    });
  });

  describe("Job Search notifications", () => {
    it("counts only the Job Offers the Job Search page shows: not Expired ones", async () => {
      const expired = await capture("DAF H/F", { location: "Lyon" });
      const published = await capture("Contrôleur de gestion", { location: "Lyon" });
      const jobSearch = await started();
      await jobSearches.record(jobSearch.id, { jobOfferIds: [expired, published] });
      const sourceChecks = createSourceChecks(testAuth.auth.options.database as Pool);
      await sourceChecks.record(expired, "gone", new Date(Date.now() + 3 * 86_400_000));
      await sourceChecks.record(expired, "gone", new Date(Date.now() + 6 * 86_400_000));

      expect((await jobSearches.notifications(candidateId)).notifications[0]?.outcome).toEqual({ status: "done", at: expect.any(String), found: 1, steps: [] });
    });

    it("stops telling the Candidate once they dismiss it, and only they can", async () => {
      const first = await started();
      await jobSearches.record(first.id, { jobOfferIds: [] });
      const second = await started();
      await jobSearches.record(second.id, { failed: "unavailable" });

      await jobSearches.dismissNotification(otherCandidateId, first.id);
      expect((await jobSearches.notifications(candidateId)).notifications).toHaveLength(2);
      expect(await jobSearches.notifications(otherCandidateId)).toEqual({ notifications: [], searching: false, running: [] });

      await jobSearches.dismissNotification(candidateId, first.id);
      await jobSearches.dismissNotification(candidateId, "not-a-uuid");
      expect((await jobSearches.notifications(candidateId)).notifications.map((notification) => notification.jobSearchId)).toEqual([second.id]);
    });

    it("still tells the Candidate when a Job Search finishes, even if dismissed while searching", async () => {
      const jobSearch = await started();
      await jobSearches.dismissNotification(candidateId, jobSearch.id);

      await jobSearches.record(jobSearch.id, { jobOfferIds: [] });

      expect((await jobSearches.notifications(candidateId)).notifications).toHaveLength(1);
    });

    it("tells the Candidate a Job Search failed, when, and why, including one the worker never answered", async () => {
      const failed = await started();
      await jobSearches.record(failed.id, { failed: "discovery_failed" });
      const forgotten = await started();
      clock.now = new Date(clock.now.getTime() + 16 * 60 * 1000);

      expect(await jobSearches.notifications(candidateId)).toEqual({
        notifications: [
          { jobSearchId: forgotten.id, profile: { id: profileId, name: "DAF" }, outcome: { status: "failed", failure: "timeout", at: clock.now.toISOString(), step: null, found: 0 } },
          { jobSearchId: failed.id, profile: { id: profileId, name: "DAF" }, outcome: { status: "failed", failure: "discovery_failed", at: "2026-10-15T08:00:00.000Z", step: null, found: 0 } },
        ],
        searching: false,
        running: [],
      });
    });

    it("words an unknown failure as 'other'", async () => {
      const failed = await started();
      await jobSearches.record(failed.id, { failed: "something new" });

      expect((await jobSearches.notifications(candidateId)).notifications.map((notification) => notification.outcome)).toMatchObject([{ status: "failed", failure: "other" }]);
    });

    it("tells the Candidate a Job Search is done, when, with the number of Job Offers found", async () => {
      const daf = await capture("DAF H/F", { location: "Lyon" });
      const controleur = await capture("Contrôleur de gestion", { location: "Lyon" });
      const jobSearch = await started();
      expect(await jobSearches.notifications(candidateId)).toEqual({
        notifications: [],
        searching: true,
        running: [{ jobSearchId: jobSearch.id, profile: { id: profileId, name: "DAF" }, startedAt: jobSearch.startedAt.toISOString(), steps: [], live: null }],
      });

      clock.now = new Date("2026-10-15T10:00:16+02:00");
      await jobSearches.record(jobSearch.id, { jobOfferIds: [daf, controleur] });

      expect(await jobSearches.notifications(candidateId)).toEqual({
        notifications: [{ jobSearchId: jobSearch.id, profile: { id: profileId, name: "DAF" }, outcome: { status: "done", at: "2026-10-15T08:00:16.000Z", found: 2, steps: [] } }],
        searching: false,
        running: [],
      });
    });
  });
  describe("stopping a Job Search (#331)", () => {
    const used = async () => (await billing.entitlements(candidateId)).usedThisWeek.jobSearches;
    let reports: ReturnType<typeof createJobSearchReports>;
    beforeEach(() => {
      reports = createJobSearchReports(testAuth.auth.options.database as Pool, { quotas: billing, now: () => clock.now });
    });

    it("the Candidate stops their Job Search: the worker is asked to, and writes the outcome itself", async () => {
      const jobSearch = await started();
      expect(await reports.stopRequested(jobSearch.id)).toBe(false);

      expect(await jobSearches.stop(candidateId, jobSearch.id)).toEqual({ ok: true });

      expect(await reports.stopRequested(jobSearch.id)).toBe(true);
      expect((await jobSearches.get(candidateId, jobSearch.id))?.status).toBe("searching");
    });

    it("another Candidate cannot stop it", async () => {
      const jobSearch = await started();

      expect(await jobSearches.stop(otherCandidateId, jobSearch.id)).toEqual({ ok: false, error: "forbidden" });

      expect(await reports.stopRequested(jobSearch.id)).toBe(false);
    });

    it("there is nothing to stop once it is over, nor for a Job Search that does not exist", async () => {
      const jobSearch = await started();
      await reports.record(jobSearch.id, { jobOfferIds: [] });

      expect(await jobSearches.stop(candidateId, jobSearch.id)).toEqual({ ok: false, error: "over" });
      expect(await jobSearches.stop(candidateId, "00000000-0000-4000-8000-000000000000")).toEqual({ ok: false, error: "not_found" });
      expect(await jobSearches.stop(candidateId, "not-a-uuid")).toEqual({ ok: false, error: "not_found" });
      expect(await reports.stopRequested("not-a-uuid")).toBe(false);
    });

    it("stopped mid-search, it is 'stopped', with the Job Offers found so far and the Provenance of the steps it finished", async () => {
      const daf = await capture("DAF H/F", { location: "Lyon" });
      const jobSearch = await started();
      const provenance: Provenance = {
        v: 1,
        steps: [
          { kind: "tool", activity: "search", tool: "france-travail", ms: 640, at: "2026-10-15T08:00:02.200Z", outcome: "ok", count: 1 },
          { kind: "ai", activity: "web_search", task: "web_search", ms: 300, at: "2026-10-15T08:00:03.000Z", outcome: "stopped", count: 1 },
        ],
        sites: [],
        startedAt: "2026-10-15T08:00:00.000Z",
        wallMs: 3400,
      };

      await reports.record(jobSearch.id, { stopped: true, jobOfferIds: [daf], provenance });

      expect(await jobSearches.get(candidateId, jobSearch.id)).toMatchObject({ status: "stopped", failure: null, results: [{ jobOffer: { id: daf } }], provenance });
      expect(await jobSearches.notifications(candidateId)).toMatchObject({ searching: false, running: [] });
    });

    it("stopped with no Job Offer kept, it gives its use back; with Job Offers kept, it counts", async () => {
      const daf = await capture("DAF H/F", { location: "Lyon" });
      const empty = await started();
      const kept = await started();

      await reports.record(empty.id, { stopped: true, jobOfferIds: [] });
      await reports.record(empty.id, { stopped: true, jobOfferIds: [] });
      await reports.record(kept.id, { stopped: true, jobOfferIds: [daf] });

      expect(await used()).toBe(1);
    });

    it("a Job Search stopped empty, whose quota use is given back, leaves jobSearch where it was in Consumption (#799)", async () => {
      const consumption = createConsumption(testAuth.auth.options.database as Pool);
      const counted = async () => (await consumption.forCandidate(candidateId, { from: clock.now, to: clock.now })).totals.jobSearch;
      const daf = await capture("DAF H/F", { location: "Lyon" });
      const kept = await started();
      await reports.record(kept.id, { stopped: true, jobOfferIds: [daf] });
      expect(await counted()).toBe(1);

      const empty = await started();
      expect(await counted()).toBe(2);
      await reports.record(empty.id, { stopped: true, jobOfferIds: [] });
      await reports.record(empty.id, { stopped: true, jobOfferIds: [] });

      expect(await counted()).toBe(1);
      expect(await used()).toBe(1);
    });

    it("tells the Candidate when it was stopped, and the Job Offers it kept", async () => {
      const daf = await capture("DAF H/F", { location: "Lyon" });
      const jobSearch = await started();
      clock.now = new Date("2026-10-15T10:42:00+02:00");

      await reports.record(jobSearch.id, { stopped: true, jobOfferIds: [daf] });

      expect((await jobSearches.notifications(candidateId)).notifications).toEqual([
        { jobSearchId: jobSearch.id, profile: { id: profileId, name: "DAF" }, outcome: { status: "stopped", at: "2026-10-15T08:42:00.000Z", found: 1 } },
      ]);
    });

    it("tells the Candidate when a Job Search failed, at which step, why, and the Job Offers it kept", async () => {
      const daf = await capture("DAF H/F", { location: "Lyon" });
      const jobSearch = await started();
      clock.now = new Date("2026-10-15T12:04:00+02:00");
      const provenance: Provenance = {
        v: 1,
        steps: [
          { kind: "tool", activity: "search", tool: "france-travail", ms: 640, at: "2026-10-15T10:00:02.200Z", outcome: "ok", count: 1 },
          { kind: "tool", activity: "read", tool: "job-site", ms: 900, at: "2026-10-15T10:00:03.000Z", outcome: "failed", count: 1 },
          { kind: "ai", activity: "web_search", task: "web_search", ms: 300, at: "2026-10-15T10:00:04.000Z", outcome: "failed", count: 1 },
        ],
        sites: [],
        startedAt: "2026-10-15T10:00:00.000Z",
        wallMs: 4400,
      };

      await reports.record(jobSearch.id, { failed: "discovery_failed", jobOfferIds: [daf], provenance });

      expect((await jobSearches.notifications(candidateId)).notifications).toEqual([
        {
          jobSearchId: jobSearch.id,
          profile: { id: profileId, name: "DAF" },
          outcome: { status: "failed", failure: "discovery_failed", at: "2026-10-15T10:04:00.000Z", step: "web_search", found: 1 },
        },
      ]);
    });

    it("failed part-way, it keeps the Job Offers it had found (regression: they were dropped)", async () => {
      const daf = await capture("DAF H/F", { location: "Lyon" });
      const jobSearch = await started();

      await reports.record(jobSearch.id, { failed: "discovery_failed", jobOfferIds: [daf] });

      expect(await jobSearches.get(candidateId, jobSearch.id)).toMatchObject({ status: "failed", failure: "discovery_failed", results: [{ jobOffer: { id: daf } }] });
    });
  });

  describe("a Job Search's Provenance and live progress (#330)", () => {
    const at = "2026-10-15T08:00:01.000Z";
    const titles: ProvenanceEvent = { type: "step_started", id: 1, step: { kind: "ai", activity: "think", task: "job_titles", at } };
    const titlesEnded: ProvenanceEvent = {
      type: "step_ended",
      id: 1,
      step: { kind: "ai", activity: "think", task: "job_titles", provider: "anthropic", endpoint: "bedrock eu-north-1", model: "anthropic.claude-opus-5", tokens: { input: 900, output: 40 }, ms: 1200, at, outcome: "ok", count: 1 },
    };
    const franceTravail: ProvenanceEvent = { type: "step_started", id: 2, step: { kind: "tool", activity: "search", tool: "france-travail", at: "2026-10-15T08:00:02.200Z" } };
    const provenance: Provenance = {
      v: 1,
      steps: [
        (titlesEnded as Extract<ProvenanceEvent, { type: "step_ended" }>).step,
        { kind: "tool", activity: "search", tool: "france-travail", ms: 640, at: "2026-10-15T08:00:02.200Z", outcome: "ok", count: 1 },
        { kind: "rules", activity: "compute", rule: "match_score", ms: 2, at: "2026-10-15T08:00:09.000Z", outcome: "ok", count: 2 },
      ],
      sites: [{ kind: "web", domain: "francetravail.fr", links: ["https://candidat.francetravail.fr/offres/recherche/detail/123ABC"] }],
      startedAt: "2026-10-15T08:00:00.000Z",
      wallMs: 9100,
    };
    let reports: ReturnType<typeof createJobSearchReports>;
    beforeEach(() => {
      reports = createJobSearchReports(testAuth.auth.options.database as Pool, { quotas: billing, now: () => clock.now });
    });

    it("shows, on any page's poll, the steps the worker wrote of a Job Search still searching: each one's latest", async () => {
      const jobSearch = await started();

      await reports.progress(jobSearch.id, [titles]);
      await reports.progress(jobSearch.id, [titlesEnded, franceTravail]);

      expect((await jobSearches.notifications(candidateId)).running).toEqual([
        { jobSearchId: jobSearch.id, profile: { id: profileId, name: "DAF" }, startedAt: jobSearch.startedAt.toISOString(), steps: [titlesEnded, franceTravail], live: null },
      ]);
      expect((await jobSearches.notifications(otherCandidateId)).running).toEqual([]);
    });

    it("keeps with a finished Job Search its Provenance, and its live steps are gone: nothing running to poll", async () => {
      const daf = await capture("DAF H/F", { location: "Lyon" });
      const jobSearch = await started();
      await reports.progress(jobSearch.id, [titlesEnded, franceTravail]);

      await reports.record(jobSearch.id, { jobOfferIds: [daf], provenance });

      expect((await jobSearches.get(candidateId, jobSearch.id))?.provenance).toEqual(provenance);
      expect(await jobSearches.notifications(candidateId)).toMatchObject({ searching: false, running: [] });
    });

    it("keeps with a failed Job Search the Provenance of the steps it ran", async () => {
      const jobSearch = await started();

      await reports.record(jobSearch.id, { failed: "discovery_failed", provenance });

      expect(await jobSearches.get(candidateId, jobSearch.id)).toMatchObject({ status: "failed", provenance });
    });

    it("writes no step once the Job Search is over", async () => {
      const jobSearch = await started();
      await reports.record(jobSearch.id, { jobOfferIds: [] });

      await reports.progress(jobSearch.id, [titles]);
      await reports.progress("not-a-uuid", [titles]);

      const { rows } = await (testAuth.auth.options.database as Pool).query("SELECT progress FROM job_search WHERE id = $1", [jobSearch.id]);
      expect(rows[0]).toEqual({ progress: null });
    });

    it("has none for a Job Search searching, failed before Job discovery ran, or recorded without one (« modèle non enregistré »), nor one naming an id", async () => {
      const searching = await started();
      const unavailable = await started();
      await reports.record(unavailable.id, { failed: "unavailable" });
      const naming = await started();
      const withId = { ...provenance, steps: [{ ...provenance.steps[1]!, candidateId }] } as unknown as Provenance;
      await reports.record(naming.id, { jobOfferIds: [], provenance: withId });

      for (const { id } of [searching, unavailable, naming]) expect((await jobSearches.get(candidateId, id))?.provenance).toBeNull();
    });
  });

  describe("a Job Search's live metrics, for the onboarding's page (#1001)", () => {
    let reports: ReturnType<typeof createJobSearchReports>;
    beforeEach(() => {
      reports = createJobSearchReports(testAuth.auth.options.database as Pool, { quotas: billing, now: () => clock.now });
    });
    const measuring = (jobOfferIds: string[]): LiveDiscoveryMetrics => ({
      step: "search",
      sources: [
        { source: "france_travail", state: "searched" },
        { source: "web_search", state: "searching" },
      ],
      pagesRead: 7,
      offersAnalysed: jobOfferIds.length,
      matched: null,
      jobOfferIds,
    });

    it("gives what the run measured so far with the Job Offers found until then, as the Match Score reads them, but those the page has", async () => {
      const strong = await capture("DAF H/F", { employer: "Acme Industrie", location: "Lyon", contractType: "cdi", skills: ["IFRS", "SAP"] });
      const weak = await capture("Contrôleur de gestion", { location: "Marseille", contractType: "cdd" });
      const jobSearch = await started();

      expect(await jobSearches.live(candidateId, jobSearch.id, [])).toEqual({ id: jobSearch.id, status: "searching", failure: null, live: null, jobOffers: [] });
      await reports.live(jobSearch.id, measuring([strong, weak]));

      const polled = await jobSearches.live(candidateId, jobSearch.id, []);
      expect(polled?.live).toEqual(measuring([strong, weak]));
      expect(polled?.jobOffers).toEqual([
        { id: strong, title: "DAF H/F", content: "DAF H/F. Poste à pourvoir.", employer: "Acme Industrie", location: "Lyon", contractType: "cdi", skills: ["IFRS", "SAP"] },
        { id: weak, title: "Contrôleur de gestion", content: "Contrôleur de gestion. Poste à pourvoir.", location: "Marseille", contractType: "cdd" },
      ]);
      expect((await jobSearches.live(candidateId, jobSearch.id, [strong]))?.jobOffers.map((offer) => offer.id)).toEqual([weak]);
    });

    it("brings its measures, without the Job Offers' ids, with its steps on every page's poll, for AI Activity", async () => {
      const strong = await capture("DAF H/F", { location: "Lyon", contractType: "cdi" });
      const jobSearch = await started();
      await reports.live(jobSearch.id, measuring([strong]));
      const { step, sources, pagesRead, offersAnalysed, matched } = measuring([strong]);
      const measures = { step, sources, pagesRead, offersAnalysed, matched };
      expect((await jobSearches.notifications(candidateId)).running).toMatchObject([{ jobSearchId: jobSearch.id, live: measures }]);
      expect((await jobSearches.notifications(candidateId)).running[0]!.live).not.toHaveProperty("jobOfferIds");
    });

    it("keeps the last measure once over, with the Job Offers kept, and writes none after", async () => {
      const strong = await capture("DAF H/F", { location: "Lyon", contractType: "cdi" });
      const jobSearch = await started();
      await reports.live(jobSearch.id, { ...measuring([strong]), step: "analysis", matched: 1 });
      await reports.record(jobSearch.id, { jobOfferIds: [strong] });
      await reports.live(jobSearch.id, measuring([]));

      expect(await jobSearches.live(candidateId, jobSearch.id, [])).toMatchObject({
        status: "done",
        live: { step: "analysis", matched: 1, jobOfferIds: [strong] },
        jobOffers: [{ id: strong }],
      });
    });

    it("says a failed run failed, with what it had found; one the worker never answered as a timeout", async () => {
      const jobSearch = await started();
      await reports.record(jobSearch.id, { failed: "discovery_failed" });
      expect(await jobSearches.live(candidateId, jobSearch.id, [])).toMatchObject({ status: "failed", failure: "discovery_failed" });

      const lost = await started();
      clock.now = new Date(clock.now.getTime() + 16 * 60 * 1000);
      expect(await jobSearches.live(candidateId, lost.id, [])).toMatchObject({ status: "failed", failure: "timeout" });
    });

    it("is nobody else's, and keeps nothing that is not of its shape", async () => {
      const jobSearch = await started();
      await reports.live(jobSearch.id, { ...measuring([]), step: "guessing" } as unknown as LiveDiscoveryMetrics);

      expect(await jobSearches.live(otherCandidateId, jobSearch.id, [])).toBeNull();
      expect(await jobSearches.live(candidateId, "not-an-id", [])).toBeNull();
      expect((await jobSearches.live(candidateId, jobSearch.id, []))?.live).toBeNull();
    });
  });
});
