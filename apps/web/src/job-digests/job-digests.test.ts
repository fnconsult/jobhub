import type { MasterCvContent, Plan, Provenance } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApplications, migrateApplications, type Applications } from "../applications";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import type { MailMessage } from "../auth";
import { createBilling, migrateBilling, type Billing } from "../billing";
import { migrateEmailIntake } from "../email-intake";
import { migrateEmailReadings } from "../email-intake/reading";
import { createReceivedOffers } from "../email-intake/received-offers";
import { seedReceivedOfferEmail } from "../email-intake/test-support";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { createJobSearches, migrateJobSearches, type JobSearches } from "../job-searches";
import { offerBoxOf, recordArrivals } from "../offer-box";
import { createProfiles, migrateProfiles, type Profiles } from "../profiles";
import type { PushNotification } from "../push-notifications";
import { createJobDigests, migrateJobDigests, type JobDigestDiscovery, type JobDigests, type JobDigestsConfig } from "./index";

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

const HOUR = 3_600_000;

/** What Job discovery found: these Job Offers, and its run's Provenance (none kept, unless given). */
const discovered = (...jobOfferIds: string[]) => ({ jobOfferIds, provenance: null });

/** Job discovery that must not run. */
const noDiscovery: JobDigestDiscovery = async () => {
  throw new Error("Job discovery ran");
};

describe.skipIf(!connectionString)("Job Digests (needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let database: Pool;
  let profiles: Profiles;
  let jobOffers: JobOffers;
  let applications: Applications;
  let billing: Billing;
  let jobSearches: JobSearches;
  let jobDigests: JobDigests;
  let outbox: MailMessage[];
  let clock: { now: Date };
  let candidateId: string;
  let otherCandidateId: string;
  let profileId: string;
  let captured: number;

  async function signIn(email: string) {
    const cookie = await signInWithMagicLink(testAuth, email);
    return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id as string;
  }

  async function createProfile(owner: string, targetRole = "DAF") {
    const created = await profiles.create(owner, { masterCv, searchCriteria: { targetRole, locations: ["Lyon"], contractTypes: ["cdi"] } });
    if (!created.ok) throw new Error("fixture Profile refused");
    return created.profile.id;
  }

  /** A Job Offer stored now (on the test clock), by a Candidate unless `guest`, with a Posting date if `postedAt`. */
  async function capture(title: string, details: object = {}, options: { guest?: boolean; storedAt?: Date; postedAt?: Date; privateTo?: string } = {}) {
    captured++;
    const result = await jobOffers.capture(
      { source: { url: `https://carrieres.example.fr/${encodeURIComponent(title)}/${captured}` }, title, content: `${title} (${captured}). Poste à pourvoir.`, ...details },
      options.guest ? "guest" : "candidate",
      { ...(options.postedAt && { postedAt: options.postedAt }), ...(options.privateTo && { privateTo: options.privateTo }) },
    );
    if (!result.ok) throw new Error("fixture Job Offer refused");
    await database.query("UPDATE job_offer SET created_at = $2 WHERE id = $1", [result.jobOffer.id, options.storedAt ?? clock.now]);
    return result.jobOffer.id;
  }

  /** A Job Offer that fits the Profile: Match Score 100. */
  const strong = (title: string, options?: { guest?: boolean; storedAt?: Date; postedAt?: Date; privateTo?: string }) =>
    capture(title, { employer: "Acme Industrie", location: "Lyon", contractType: "cdi", skills: ["IFRS", "SAP"] }, options);
  /** A Job Offer that does not: Match Score 0. */
  const weak = (title: string) => capture(title, { location: "Marseille", contractType: "cdd", skills: ["Excel"] });

  /** Puts the Candidate on a Plan, as the Stripe webhook would. */
  async function onPlan(owner: string, plan: Plan) {
    await database.query(
      `INSERT INTO candidate_plan (candidate_id, plan) VALUES ($1, $2) ON CONFLICT (candidate_id) DO UPDATE SET plan = $2`,
      [owner, plan],
    );
  }

  async function subscribed(frequency: "daily" | "weekly" = "weekly", owner = candidateId, profile = profileId) {
    const result = await jobDigests.subscribe(owner, profile, frequency);
    if (!result.ok) throw new Error(`fixture subscription refused: ${JSON.stringify(result)}`);
  }

  /** The Job Digests with `config` read at each delivery: change it, and the next one uses it. */
  function digestsWith(config: Partial<JobDigestsConfig>): JobDigests {
    return createJobDigests(database, {
      profiles,
      jobOffers,
      applications,
      billing,
      receivedOffers: createReceivedOffers(database),
      mailer: { send: async (message) => void outbox.push(message) },
      baseURL: "https://app.jobbbox.fr",
      now: () => clock.now,
      config: () => config,
    });
  }

  const at = (iso: string) => (clock.now = new Date(iso));
  const later = (hours: number) => (clock.now = new Date(clock.now.getTime() + hours * HOUR));

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.auth.options.database as Pool;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateBilling(database);
    await migrateJobSearches(database);
    await migrateJobDigests(database);
    await migrateEmailIntake(database);
    await migrateEmailReadings(database);
    // A Thursday, in French summer time.
    clock = { now: new Date("2026-10-15T08:00:00+02:00") };
    captured = 0;
    profiles = createProfiles(database);
    jobOffers = createJobOffers(database);
    applications = createApplications(database, { jobOffers, profiles });
    billing = createBilling({ database, baseURL: "http://localhost:3000", now: () => clock.now });
    jobSearches = createJobSearches(database, {
      profiles,
      jobOffers,
      applications,
      quotas: billing,
      queue: { send: async () => {} },
      now: () => clock.now,
    });
    outbox = [];
    jobDigests = digestsWith({});
    candidateId = await signIn("marie.dupont@example.fr");
    otherCandidateId = await signIn("paul.martin@example.fr");
    profileId = await createProfile(candidateId);
    await onPlan(candidateId, "standard");
  });
  afterEach(async () => {
    await testAuth.stop();
  });

  describe("opting in", () => {
    it("is off until the Candidate opts in for a Profile, at the frequency they pick within their Plan", async () => {
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: false, chosenFrequency: null, planFrequency: "weekly", digests: [] });

      expect(await jobDigests.subscribe(candidateId, profileId, "weekly")).toMatchObject({ ok: true });
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: true, chosenFrequency: "weekly", frequency: "weekly" });

      // A better Plan does not change what the Candidate picked; they may now pick daily.
      await onPlan(candidateId, "premium");
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: true, frequency: "weekly", planFrequency: "daily" });
      expect(await jobDigests.subscribe(candidateId, profileId, "daily")).toMatchObject({ ok: true, settings: { frequency: "daily" } });
    });

    it("refuses, server-side, a frequency above the Plan's, naming the Plan that includes it", async () => {
      expect(await jobDigests.subscribe(candidateId, profileId, "daily")).toEqual({
        ok: false,
        error: "above_plan",
        plan: "standard",
        planName: { fr: "Standard", en: "Standard" },
        planFrequency: "weekly",
        upgradeTo: "premium",
        upgradeToName: { fr: "Premium", en: "Premium" },
      });
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: false, chosenFrequency: null });

      expect(await jobDigests.subscribe(candidateId, profileId, "hourly")).toEqual({ ok: false, error: "invalid_frequency" });
      expect(await jobDigests.subscribe(candidateId, profileId, undefined)).toEqual({ ok: false, error: "invalid_frequency" });
    });

    it("tells, recording nothing, whether a frequency would be accepted, or why not, as `subscribe` would refuse it (#720)", async () => {
      expect(await jobDigests.allows(candidateId, profileId, "weekly")).toEqual({ ok: true });
      expect(await jobDigests.allows(candidateId, profileId, "daily")).toEqual({
        ok: false,
        error: "above_plan",
        plan: "standard",
        planName: { fr: "Standard", en: "Standard" },
        planFrequency: "weekly",
        upgradeTo: "premium",
        upgradeToName: { fr: "Premium", en: "Premium" },
      });
      expect(await jobDigests.allows(candidateId, profileId, "hourly")).toEqual({ ok: false, error: "invalid_frequency" });
      expect(await jobDigests.allows(otherCandidateId, profileId, "weekly")).toEqual({ ok: false, error: "not_found" });
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: false, chosenFrequency: null });
    });

    it("names no Plan above when the only one sending it daily is hidden", async () => {
      await billing.updatePlan("premium", { name: { fr: "Premium", en: "Premium" }, status: "hidden", stripeProductId: null, features: [] });

      expect(await jobDigests.subscribe(candidateId, profileId, "daily")).toMatchObject({ ok: false, error: "above_plan", upgradeTo: null, upgradeToName: null });
    });

    it("is per Profile", async () => {
      const otherProfile = await createProfile(candidateId, "Consultant transformation");
      await subscribed();

      expect(await jobDigests.settings(candidateId, otherProfile)).toMatchObject({ subscribed: false });
    });

    it("is refused on a Plan without the Job Digest, naming the Plan that includes it", async () => {
      await onPlan(candidateId, "free");

      expect(await jobDigests.subscribe(candidateId, profileId, "weekly")).toEqual({
        ok: false,
        error: "not_included",
        plan: "free",
        planName: { fr: "Gratuit", en: "Free" },
        upgradeTo: "standard",
        upgradeToName: { fr: "Standard", en: "Standard" },
      });
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: false, frequency: "none", planFrequency: "none", upgradeTo: "standard" });
    });

    it("only for the Candidate's own, active Profiles", async () => {
      const othersProfile = await createProfile(otherCandidateId);
      expect(await jobDigests.subscribe(candidateId, othersProfile, "weekly")).toEqual({ ok: false, error: "not_found" });
      expect(await jobDigests.settings(candidateId, othersProfile)).toBeNull();
      expect(await jobDigests.subscribe(candidateId, "not-a-profile", "weekly")).toEqual({ ok: false, error: "not_found" });

      await profiles.archive(candidateId, profileId);
      expect(await jobDigests.subscribe(candidateId, profileId, "weekly")).toEqual({ ok: false, error: "archived" });
    });

    it("is not received while the Plan has none, and the Candidate's choice is kept for when it does again", async () => {
      await onPlan(candidateId, "premium");
      await subscribed("daily");

      await onPlan(candidateId, "free");
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: false, chosenFrequency: "daily", frequency: "none", upgradeTo: "standard" });

      // Lowered from daily to weekly: sent weekly.
      await onPlan(candidateId, "standard");
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: true, chosenFrequency: "daily", frequency: "weekly" });
      await onPlan(candidateId, "premium");
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: true, frequency: "daily" });
    });

    it("can be undone from the app", async () => {
      await subscribed();

      await jobDigests.unsubscribe(candidateId, profileId);

      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: false, chosenFrequency: null });
    });
  });

  describe("selecting Job Offers", () => {
    it("picks the Job Offers stored since the last Job Digest whose Match Score reaches the threshold, best first, whoever stored them", async () => {
      const best = await strong("DAF H/F");
      const atThreshold = await capture("Responsable financier", { location: "Lyon", contractType: "cdd", skills: ["IFRS", "SAP", "Excel"] });
      await capture("Comptable", { location: "Lyon", contractType: "cdd", skills: ["IFRS", "Excel"] });
      await weak("Contrôleur de gestion");
      await subscribed();

      const { digest, discovery } = await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(digest?.results.map(({ jobOffer, matchScore }) => [jobOffer.id, matchScore.score])).toEqual([
        [best, 100],
        [atThreshold, 60],
      ]);
      // Two qualified, fewer than the target count (10): Job discovery topped up.
      expect(discovery).toBe("ran");
    });

    it("brings the Job Offers it sent to the Candidate's Offer box, with its Profile, at the time it is sent (ADR-0090)", async () => {
      const best = await strong("DAF H/F");
      await weak("Contrôleur de gestion");
      await subscribed();

      await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(await offerBoxOf(database, candidateId)).toEqual([
        expect.objectContaining({ jobOfferId: best, profileId, firstArrivalAt: clock.now, arrivalSources: [{ source: "job_digest", at: clock.now }] }),
      ]);
      expect(await offerBoxOf(database, otherCandidateId)).toEqual([]);
    });

    it("tells in its email the Candidate's offers à traiter, those it brings included, leading to Recherches d'offres (#818)", async () => {
      await strong("DAF H/F");
      await strong("DAF adjoint H/F");
      await subscribed();

      await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(outbox[0]!.text).toContain("Il vous reste 2 offres à traiter :\nhttps://app.jobbbox.fr/recherches");
      expect(outbox[0]!.html).toContain('href="https://app.jobbbox.fr/recherches"');
    });

    it("leaves out a Job Offer posted more than 30 days ago, and ranks an undated one below a dated one with an equal Match Score (#116)", async () => {
      const daysAgo = (days: number) => new Date(clock.now.getTime() - days * 24 * HOUR);
      const dated = await strong("DAF H/F – datée", { postedAt: daysAgo(5), storedAt: daysAgo(2) });
      await strong("DAF H/F – trop ancienne", { postedAt: daysAgo(31), storedAt: daysAgo(1) });
      const undated = await strong("DAF H/F – sans date");
      await subscribed();

      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(digest?.results.map(({ jobOffer, matchScore }) => [jobOffer.id, matchScore.score])).toEqual([
        [dated, 100],
        [undated, 100],
      ]);
      expect((await jobDigests.get(candidateId, digest!.id))?.results.map(({ jobOffer }) => jobOffer.id)).toEqual([dated, undated]);
    });

    it("looks back a week for the first Job Digest, then only at the Job Offers stored since the previous one", async () => {
      await strong("Trop ancienne", { storedAt: new Date(clock.now.getTime() - 8 * 24 * HOUR) });
      const lastWeek = await strong("De la semaine", { storedAt: new Date(clock.now.getTime() - 6 * 24 * HOUR) });
      await subscribed();
      const first = await jobDigests.deliver(candidateId, profileId, async () => discovered());
      expect(first.digest?.results.map((result) => result.jobOffer.id)).toEqual([lastWeek]);

      later(24);
      await strong("Avant le premier Job Digest", { storedAt: new Date(clock.now.getTime() - 25 * HOUR) });
      const since = await strong("Depuis");
      const second = await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(second.digest?.results.map((result) => result.jobOffer.id)).toEqual([since]);
    });

    it("looks back as many days as configured for the first Job Digest: none, and it is what Job discovery finds", async () => {
      jobDigests = digestsWith({ firstLookBackDays: 0 });
      // Stored an hour ago, by another Candidate as much as by this one: before the first Job Digest's pool.
      for (const title of ["DAF 1", "DAF 2", "DAF 3"]) await strong(title, { storedAt: new Date(clock.now.getTime() - HOUR) });
      await subscribed();
      const found = await strong("Trouvée par Job discovery");

      const { digest, discovery } = await jobDigests.deliver(candidateId, profileId, async () => discovered(found));

      expect(discovery).toBe("ran");
      expect(digest?.results.map((result) => result.jobOffer.id)).toEqual([found]);
    });

    it("leaves out Guest-only and Expired Job Offers, and those already shown: in a Job Digest, a Job Search, or saved as an Application", async () => {
      const inDigest = await strong("Déjà dans un Job Digest");
      await subscribed();
      await jobDigests.deliver(candidateId, profileId, async () => discovered());
      later(1);
      const guestOnly = await strong("Capturée par un invité", { guest: true });
      const expired = await strong("Expirée");
      await database.query("UPDATE job_offer SET expired_at = $2 WHERE id = $1", [expired, clock.now]);
      const saved = await strong("Enregistrée");
      const application = await applications.save(candidateId, { jobOfferId: saved, profileId });
      if (!application.ok) throw new Error("fixture Application refused");
      const searched = await strong("Vue dans une recherche");
      const started = await jobSearches.start(candidateId, { profileId });
      if (!started.ok) throw new Error("fixture Job Search refused");
      await jobSearches.record(started.jobSearch.id, { jobOfferIds: [searched] });
      const fresh = await strong("Nouvelle");

      // Job discovery finds them all again: still left out.
      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered(inDigest, guestOnly, expired, saved, searched, fresh));

      expect(digest?.results.map((result) => result.jobOffer.id)).toEqual([fresh]);
    });

    it("never sends a Job Offer the Candidate écarta from their Offer box, whatever its Profile; another Candidate's Job Digest still sends it (#816)", async () => {
      const dismissed = await strong("Écartée");
      const fresh = await strong("Nouvelle");
      const elsewhere = await createProfile(candidateId);
      await recordArrivals(database, { candidateId, profileId: elsewhere, source: "email", at: clock.now, jobOfferIds: [dismissed] });
      await database.query(`UPDATE offer_box_entry SET state = 'dismissed', decided_at = $3 WHERE candidate_id = $1 AND job_offer_id = $2`, [candidateId, dismissed, clock.now]);
      await subscribed();
      const paulsProfile = await createProfile(otherCandidateId);
      await onPlan(otherCandidateId, "standard");
      await subscribed("weekly", otherCandidateId, paulsProfile);

      // Job discovery finds it again: still left out.
      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered(dismissed, fresh));
      const { digest: paulsDigest } = await jobDigests.deliver(otherCandidateId, paulsProfile, async () => discovered(dismissed, fresh));

      expect(digest?.results.map((result) => result.jobOffer.id)).toEqual([fresh]);
      expect(paulsDigest?.results.map((result) => result.jobOffer.id).sort()).toEqual([dismissed, fresh].sort());
    });

    it("leaves out a Spontaneous Application's Job Offer, whoever prepared it: it is no posting (#409)", async () => {
      await subscribed();
      const spontaneous = await jobOffers.capture(
        { title: "Directeur financier", content: "Candidature spontanée : Directeur financier chez Acme Industrie (Lyon).", employer: "Acme Industrie", location: "Lyon", contractType: "cdi", skills: ["IFRS", "SAP"] },
        "candidate",
        { spontaneous: true },
      );
      if (!spontaneous.ok) throw new Error("fixture Job Offer refused");
      const fresh = await strong("Nouvelle");

      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered(spontaneous.jobOffer.id));

      expect(digest?.results.map((result) => result.jobOffer.id)).toEqual([fresh]);
    });

    it("never offers a Job Offer private to another Candidate, stored or handed back by Job discovery, and offers the Candidate's own (ADR-0049)", async () => {
      await subscribed();
      const theirs = await strong("Offre d'un recruteur à Paul", { privateTo: otherCandidateId });
      const mine = await strong("Offre d'un recruteur à Marie", { privateTo: candidateId });
      const shared = await strong("Nouvelle");

      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered(theirs));

      expect(digest?.results.map((result) => result.jobOffer.id).sort()).toEqual([mine, shared].sort());
      expect(await jobDigests.get(candidateId, digest!.id)).toMatchObject({ results: expect.not.arrayContaining([expect.objectContaining({ jobOffer: expect.objectContaining({ id: theirs }) })]) });
    });

    describe("from Email intake (#447)", () => {
      const DAY = 24 * HOUR;
      /** A Received offer email read now (on the test clock) that gave the Candidate these Job Offers, for `profile` (null: « Non classées »). */
      const receivedByEmail = (owner: string, profile: string | null, ...jobOfferIds: string[]) =>
        seedReceivedOfferEmail(database, {
          candidateId: owner,
          receivedAt: clock.now,
          offers: jobOfferIds.map((jobOfferId) => ({ disposition: "new" as const, jobOfferId, profileId: profile, matchScore: profile ? 100 : 40 })),
        });

      it("includes a new Email intake offer of the Profile once, even one stored long before, as the stored Job Offers' are", async () => {
        await subscribed();
        // A shared Job Offer someone stored a month ago, new for this Candidate when their alert brought it.
        const fromAlert = await strong("DAF reçue par email", { storedAt: new Date(clock.now.getTime() - 30 * DAY) });
        await receivedByEmail(candidateId, profileId, fromAlert);

        const first = await jobDigests.deliver(candidateId, profileId, async () => discovered());
        expect(first.digest?.results.map((result) => result.jobOffer.id)).toEqual([fromAlert]);

        later(7 * 24);
        await receivedByEmail(candidateId, profileId, fromAlert);
        const second = await jobDigests.deliver(candidateId, profileId, async () => discovered());
        expect(second.digest).toBeNull();
      });

      it("leaves out the Email intake offers of another Profile, « Non classées », and those read before the previous Job Digest", async () => {
        const otherProfile = await createProfile(candidateId, "Consultant transformation");
        const longAgo = new Date(clock.now.getTime() - 30 * DAY);
        const forOther = await strong("Pour l'autre Profil", { storedAt: longAgo });
        const unclassified = await strong("Non classée", { storedAt: longAgo });
        const beforeLookBack = await strong("Lue il y a huit jours", { storedAt: longAgo });
        await receivedByEmail(candidateId, otherProfile, forOther);
        await receivedByEmail(candidateId, null, unclassified);
        const now = clock.now;
        clock.now = new Date(now.getTime() - 8 * DAY);
        await receivedByEmail(candidateId, profileId, beforeLookBack);
        clock.now = now;
        await subscribed();

        const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered());

        expect(digest).toBeNull();
      });

      it("never includes a Job Offer private to another Candidate, even one an email of theirs gave", async () => {
        await subscribed();
        const othersProfile = await createProfile(otherCandidateId);
        const theirs = await strong("Offre d'un recruteur à Paul", { privateTo: otherCandidateId });
        const mine = await strong("Offre d'un recruteur à Marie", { privateTo: candidateId, storedAt: new Date(clock.now.getTime() - 30 * DAY) });
        await receivedByEmail(otherCandidateId, othersProfile, theirs);
        await receivedByEmail(candidateId, profileId, mine);
        // A row naming another's private Job Offer for this Candidate is never trusted to show it.
        await receivedByEmail(candidateId, profileId, theirs);

        const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered());

        expect(digest?.results.map((result) => result.jobOffer.id)).toEqual([mine]);
      });
    });

    it("leaves out the Job Offers a failed or a stopped Job Search kept and showed (#331)", async () => {
      await subscribed();
      const keptByFailed = await strong("Gardée par une recherche échouée");
      const failed = await jobSearches.start(candidateId, { profileId });
      if (!failed.ok) throw new Error("fixture Job Search refused");
      await jobSearches.record(failed.jobSearch.id, { failed: "discovery_failed", jobOfferIds: [keptByFailed] });
      const keptByStopped = await strong("Gardée par une recherche arrêtée");
      const stopped = await jobSearches.start(candidateId, { profileId });
      if (!stopped.ok) throw new Error("fixture Job Search refused");
      await jobSearches.record(stopped.jobSearch.id, { stopped: true, jobOfferIds: [keptByStopped] });
      const fresh = await strong("Nouvelle");

      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered(keptByFailed, keptByStopped, fresh));

      expect(digest?.results.map((result) => result.jobOffer.id)).toEqual([fresh]);
    });

    it("runs Job discovery only when the stored Job Offers give fewer than the target count", async () => {
      jobDigests = digestsWith({ targetCount: 2 });
      await subscribed();
      const pooled = [await strong("DAF 1"), await strong("DAF 2")];
      const discover = vi.fn(noDiscovery);

      const enough = await jobDigests.deliver(candidateId, profileId, discover);

      expect(discover).not.toHaveBeenCalled();
      expect(enough).toMatchObject({ discovery: "not_run" });
      expect(enough.digest?.results.map((result) => result.jobOffer.id).sort()).toEqual([...pooled].sort());

      later(24);
      const pooledAgain = await strong("DAF 3");
      // Found by Job discovery: scored the same way, and only kept above the threshold.
      const foundWeak = await weak("Trouvée, mais loin");
      const short = await jobDigests.deliver(candidateId, profileId, async () => {
        const found = await strong("DAF trouvée", { storedAt: new Date(clock.now.getTime() + 1) });
        return discovered(found, foundWeak);
      });

      expect(short.discovery).toBe("ran");
      expect(short.digest?.results).toHaveLength(2);
      expect(short.digest?.results.map((result) => result.jobOffer.title)).toContain("DAF trouvée");
      expect(short.digest?.results.map((result) => result.jobOffer.id)).toContain(pooledAgain);
    });

    it("lists one job published on two sites once (#1385)", async () => {
      const onABoard = await capture("Head of Procurement H/F", { employer: "Maison Verlaine", location: "Lyon (69)", contractType: "cdi", skills: ["IFRS", "SAP"] });
      const onAnAggregator = await capture("Head of Procurement (F/H)", { employer: "MAISON VERLAINE SA", location: "Lyon", contractType: "cdi", skills: ["IFRS"] });
      const other = await strong("DAF H/F");
      await subscribed();

      const { digest } = await jobDigests.deliver(candidateId, profileId, noDiscovery);

      const listed = digest!.results.map((result) => result.jobOffer.id);
      expect(listed).toHaveLength(2);
      expect(listed).toContain(other);
      expect(listed.filter((id) => id === onABoard || id === onAnAggregator)).toHaveLength(1);
      expect(outbox[0]!.text.match(/^- Head of Procurement/gm)).toHaveLength(1);
    });

    it("keeps at most the target count, and emails the top 10", async () => {
      jobDigests = digestsWith({ targetCount: 12 });
      await subscribed();
      for (let n = 0; n < 13; n++) await strong(`DAF ${n}`);

      const { digest } = await jobDigests.deliver(candidateId, profileId, noDiscovery);

      expect(digest?.results).toHaveLength(12);
      expect(outbox[0]!.subject).toContain("12 nouvelles offres");
      expect(outbox[0]!.text.match(/^- DAF/gm)).toHaveLength(10);
    });

    it("applies the Match Score threshold it is given", async () => {
      jobDigests = digestsWith({ minMatchScore: 50 });
      const half = await capture("Comptable", { location: "Lyon", contractType: "cdd", skills: ["IFRS", "Excel"] });
      await subscribed();

      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(digest?.results.map(({ jobOffer, matchScore }) => [jobOffer.id, matchScore.score])).toEqual([[half, 50]]);
    });

    it("reads its threshold at each delivery: one changed in the Back Office applies to the next Job Digest, without a restart", async () => {
      const config: Partial<JobDigestsConfig> = { minMatchScore: 60 };
      jobDigests = digestsWith(config);
      const half = await capture("Comptable", { location: "Lyon", contractType: "cdd", skills: ["IFRS", "Excel"] });
      await subscribed();
      expect(await jobDigests.deliver(candidateId, profileId, async () => discovered())).toMatchObject({ digest: null });

      config.minMatchScore = 50;
      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(digest?.results.map(({ jobOffer }) => jobOffer.id)).toEqual([half]);
    });

    it("sends what the stored Job Offers gave when Job discovery fails, and nothing when they gave nothing", async () => {
      const pooled = await strong("DAF H/F");
      await subscribed();
      const failing = async () => {
        throw new Error("Perplexity answered 503");
      };

      const partial = await jobDigests.deliver(candidateId, profileId, failing);

      expect(partial).toMatchObject({ discovery: "failed" });
      expect(partial.digest?.results.map((result) => result.jobOffer.id)).toEqual([pooled]);
      expect(outbox).toHaveLength(1);

      later(24);
      expect(await jobDigests.deliver(candidateId, profileId, failing)).toEqual({ digest: null, discovery: "failed" });
      expect(outbox).toHaveLength(1);
    });

    it("makes no Job Digest and sends no email when nothing qualifies", async () => {
      await weak("Contrôleur de gestion");
      await subscribed();

      expect(await jobDigests.deliver(candidateId, profileId, async () => discovered(await weak("Assistant comptable")))).toEqual({ digest: null, discovery: "ran" });
      expect(outbox).toEqual([]);
      expect((await jobDigests.settings(candidateId, profileId))?.digests).toEqual([]);
    });

    it("uses none of the Candidate's Match Score or Job Search Plan Quota", async () => {
      await onPlan(candidateId, "free");
      await database.query("UPDATE plan_quota SET job_digest = 'weekly' WHERE plan = 'free'");
      await strong("DAF H/F");
      await subscribed();

      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered(await strong("DAF trouvée")));

      expect(digest?.results).toHaveLength(2);
      expect((await billing.entitlements(candidateId)).usedThisWeek).toMatchObject({ matchScores: 0, jobSearches: 0 });
    });

    it("does nothing, Job discovery included, when the Candidate did not opt in, their Plan has none, or the Profile is archived", async () => {
      await strong("DAF H/F");
      const discover = vi.fn(noDiscovery);
      expect(await jobDigests.deliver(candidateId, profileId, discover)).toEqual({ digest: null, discovery: "not_run" });

      await subscribed();
      await onPlan(candidateId, "free");
      expect(await jobDigests.deliver(candidateId, profileId, discover)).toEqual({ digest: null, discovery: "not_run" });

      await onPlan(candidateId, "standard");
      await profiles.archive(candidateId, profileId);
      expect(await jobDigests.deliver(candidateId, profileId, discover)).toEqual({ digest: null, discovery: "not_run" });
      expect(discover).not.toHaveBeenCalled();
      expect(outbox).toEqual([]);
    });
  });

  describe("the Job Digest", () => {
    it("lists every Job Digest of the Candidate, of any Profile, newest first, with how many Job Offers each lists (#606)", async () => {
      expect(await jobDigests.list(candidateId)).toEqual([]);
      const secondProfile = await createProfile(candidateId, "Contrôleur de gestion");
      await subscribed();
      await subscribed("weekly", candidateId, secondProfile);
      await strong("DAF H/F");
      const first = (await jobDigests.deliver(candidateId, profileId, async () => discovered())).digest!;
      later(24);
      await strong("DAF adjoint H/F");
      const second = (await jobDigests.deliver(candidateId, secondProfile, async () => discovered())).digest!;
      const othersProfile = await createProfile(otherCandidateId);
      await onPlan(otherCandidateId, "standard");
      await subscribed("weekly", otherCandidateId, othersProfile);
      await jobDigests.deliver(otherCandidateId, othersProfile, async () => discovered());

      expect(await jobDigests.list(candidateId)).toEqual([
        { id: second.id, profile: { id: secondProfile, name: expect.any(String) }, sentAt: second.sentAt, count: second.results.length },
        { id: first.id, profile: { id: profileId, name: expect.any(String) }, sentAt: first.sentAt, count: 1 },
      ]);
    });

    it("is a page of its Job Offers ranked by Match Score, linked from the email and listed on the Profile", async () => {
      const best = await strong("DAF H/F");
      const second = await capture("Responsable financier", { location: "Lyon", contractType: "cdd", skills: ["IFRS", "SAP", "Excel"] });
      await subscribed();
      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered());
      const application = await applications.save(candidateId, { jobOfferId: second, profileId });
      if (!application.ok) throw new Error("fixture Application refused");

      const page = await jobDigests.get(candidateId, digest!.id);

      expect(page).toMatchObject({
        id: digest!.id,
        profile: { id: profileId, name: expect.any(String) },
        sentAt: clock.now,
        results: [
          { jobOffer: { id: best }, matchScore: { score: 100 }, applicationId: null },
          { jobOffer: { id: second }, matchScore: { score: 60 }, applicationId: application.application.id },
        ],
      });
      expect((await jobDigests.settings(candidateId, profileId))?.digests).toEqual([{ id: digest!.id, sentAt: clock.now, count: 2 }]);
      const email = outbox[0]!;
      expect(email).toMatchObject({ to: "marie.dupont@example.fr", subject: expect.stringContaining("2 nouvelles offres") });
      expect(email.text).toContain(`https://app.jobbbox.fr/job-digests/${digest!.id}`);
      // Its page scores it against the Job Digest's Profile, like the email (#163).
      expect(email.text).toContain(`https://app.jobbbox.fr/offres/${best}?profil=${profileId}\n`);
      expect(email.text.indexOf("DAF H/F")).toBeLessThan(email.text.indexOf("Responsable financier"));
      expect(email.text).toContain("- DAF H/F (Acme Industrie, Lyon)");
    });

    it("gives each Job Offer of the email its Posting date, or labels it \"date inconnue\" (#116)", async () => {
      await strong("DAF H/F – datée", { postedAt: new Date("2026-10-02T09:00:00Z") });
      await strong("DAF H/F – sans date");
      await subscribed();

      await jobDigests.deliver(candidateId, profileId, async () => discovered());

      const [dated, undated] = outbox[0]!.text.split("\n\n").filter((block) => block.startsWith("- DAF H/F"));
      expect(dated).toContain("publiée le 2 octobre 2026");
      expect(undated).toContain("date de publication : date inconnue");
    });

    it("keeps what made it (#336): its Match Scores, Jobbbox's rules, then the run of Job discovery that topped it up", async () => {
      const run: Provenance = {
        v: 1,
        steps: [{ kind: "ai", activity: "web_search", task: "web_search", provider: "perplexity", endpoint: "api.perplexity.ai", model: "sonar", tokens: { input: 300, output: 800 }, ms: 4100, at: "2026-10-23T10:00:00.000Z", outcome: "ok", count: 1 }],
        sites: [{ kind: "web", domain: "apec.fr", links: ["https://www.apec.fr/offre/1"] }],
        startedAt: "2026-10-23T10:00:00.000Z",
        wallMs: 4200,
      };
      await strong("DAF H/F");
      await subscribed();

      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => ({ jobOfferIds: [], provenance: run }));

      const scoring = { kind: "rules", activity: "compute", rule: "match_score", at: clock.now.toISOString(), outcome: "ok", count: 1 };
      expect(digest?.provenance).toMatchObject({ steps: [scoring, run.steps[0]], sites: run.sites });
      expect((await jobDigests.get(candidateId, digest!.id))?.provenance).toEqual(digest!.provenance);
    });

    it("is made by Jobbbox's rules alone when the stored Job Offers were enough, « Calcul » with no model (#336)", async () => {
      jobDigests = digestsWith({ targetCount: 1 });
      await strong("DAF H/F");
      await subscribed();

      const { digest } = await jobDigests.deliver(candidateId, profileId, noDiscovery);

      expect(digest?.provenance?.steps).toEqual([{ kind: "rules", activity: "compute", rule: "match_score", ms: 0, at: clock.now.toISOString(), outcome: "ok", count: 1 }]);
    });

    it("shows a Job Digest sent before its Provenance was kept as « non enregistré » (#336)", async () => {
      await strong("DAF H/F");
      await subscribed();
      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered());
      await database.query("UPDATE job_digest SET provenance = NULL WHERE id = $1", [digest!.id]);

      expect((await jobDigests.get(candidateId, digest!.id))?.provenance).toBeNull();
    });

    it("tells the Candidate of their new Job Digest by a Push notification, which opens it; nothing when there is nothing to send (#699)", async () => {
      const notified: { personId: string; notification: PushNotification; once: string | undefined }[] = [];
      const pushing = createJobDigests(database, {
        profiles,
        jobOffers,
        applications,
        billing,
        receivedOffers: createReceivedOffers(database),
        mailer: { send: async (message) => void outbox.push(message) },
        baseURL: "https://app.jobbbox.fr",
        now: () => clock.now,
        push: { notify: async (personId, notification, options) => (notified.push({ personId, notification, once: options?.once }), true) },
      });
      await strong("DAF H/F");
      await subscribed();

      const { digest } = await pushing.deliver(candidateId, profileId, async () => discovered());
      later(7 * 24);
      expect((await pushing.deliver(candidateId, profileId, noDiscovery)).digest).toBeNull();

      expect(notified).toEqual([{ personId: candidateId, notification: { event: "job_digest", jobDigestId: digest!.id }, once: `job_digest:${digest!.id}` }]);
    });

    it("belongs to its Candidate", async () => {
      await strong("DAF H/F");
      await subscribed();
      const { digest } = await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(await jobDigests.get(otherCandidateId, digest!.id)).toBeNull();
      expect(await jobDigests.get(candidateId, "not-a-digest")).toBeNull();
      expect(await jobDigests.deliver(otherCandidateId, profileId, noDiscovery)).toEqual({ digest: null, discovery: "not_run" });
      expect(await jobDigests.settings(otherCandidateId, profileId)).toBeNull();
    });

    it("draws each employer's logo left of its offer when one is stored when it is sent, else its Monogram; the text part unchanged (#1276)", async () => {
      const acme = await strong("DAF H/F");
      await capture("Responsable financier", { employer: "Cabinet Lumière", location: "Lyon", contractType: "cdi", skills: ["IFRS"] });
      await capture("Contrôleur de gestion", { employer: "Sans Domaine", location: "Lyon", contractType: "cdi", skills: ["SAP"] });
      await subscribed();
      const domains: Record<string, string> = { "Acme Industrie": "acme.fr", "Cabinet Lumière": "lumiere.fr" };
      const asked: string[][] = [];
      const withLogos = createJobDigests(database, {
        profiles,
        // Each Job Offer's employer's domain, as the reads give it (#1263).
        jobOffers: { get: async (id, reader) => {
          const jobOffer = await jobOffers.get(id, reader);
          return jobOffer && { ...jobOffer, employerDomain: domains[jobOffer.employer ?? ""] ?? null };
        } },
        applications,
        billing,
        receivedOffers: createReceivedOffers(database),
        mailer: { send: async (message) => void outbox.push(message) },
        baseURL: "https://app.jobbbox.fr",
        now: () => clock.now,
        logos: { stored: async (asking) => (asked.push([...asking]), new Set(asking.filter((domain) => domain === "acme.fr"))) },
      });

      await withLogos.deliver(candidateId, profileId, async () => discovered());

      const { text } = outbox[0]!;
      const html = outbox[0]!.html!;
      expect(asked).toHaveLength(1);
      expect([...asked[0]!].sort()).toEqual(["acme.fr", "lumiere.fr"]);
      const images = [...html.matchAll(/<img\b[^>]*\/logos\/d\/[^>]*>/g)].map(([image]) => image);
      expect(images).toHaveLength(1);
      expect(images[0]).toContain('src="https://jobbbox.ai/logos/d/acme.fr.png?s=64"');
      expect(html.indexOf(images[0]!)).toBeLessThan(html.indexOf(`/offres/${acme}?`));
      expect(html).toMatch(/class="jb-monogram\d"[^>]*>CL<\/td>/);
      expect(html).toMatch(/class="jb-monogram\d"[^>]*>SD<\/td>/);
      expect(html).not.toContain("lumiere.fr");
      expect(text).not.toContain("/logos/");
    });

    it("is still sent, with Monograms, when the logo store cannot be read (#1276)", async () => {
      const failing = createJobDigests(database, {
        profiles,
        jobOffers: { get: async (id, reader) => {
          const jobOffer = await jobOffers.get(id, reader);
          return jobOffer && { ...jobOffer, employerDomain: "acme.fr" };
        } },
        applications,
        billing,
        receivedOffers: createReceivedOffers(database),
        mailer: { send: async (message) => void outbox.push(message) },
        baseURL: "https://app.jobbbox.fr",
        now: () => clock.now,
        logos: { stored: async () => Promise.reject(new Error("down")) },
      });
      await strong("DAF H/F");
      await subscribed();

      await failing.deliver(candidateId, profileId, async () => discovered());

      expect(outbox).toHaveLength(1);
      expect(outbox[0]!.html).not.toContain("/logos/d/");
      expect(outbox[0]!.html).toMatch(/class="jb-monogram\d"[^>]*>AI<\/td>/);
    });

    it("draws no logo, only Monograms, when it cannot tell which are stored (#1276)", async () => {
      await strong("DAF H/F");
      await subscribed();

      await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(outbox[0]!.html).not.toContain("/logos/d/");
      expect(outbox[0]!.html).toMatch(/class="jb-monogram\d"[^>]*>AI<\/td>/);
    });

    it("greets the Candidate by their Preferred Name (#921)", async () => {
      await database.query(`UPDATE candidate SET given_name = 'Marie', preferred_name = 'Mimi' WHERE id = $1`, [candidateId]);
      await strong("DAF H/F");
      await subscribed();

      await jobDigests.deliver(candidateId, profileId, async () => discovered());

      expect(outbox[0]!.text.startsWith("Bonjour Mimi,\n\n")).toBe(true);
      expect(outbox[0]!.text).not.toContain("Marie");
    });

    it("is emailed in the Candidate's Interface Language, with an unsubscribe link and one-click unsubscribe headers", async () => {
      await database.query(`UPDATE candidate SET "interfaceLanguage" = 'en' WHERE id = $1`, [candidateId]);
      await strong("DAF H/F");
      await subscribed();

      await jobDigests.deliver(candidateId, profileId, async () => discovered());

      const email = outbox[0]!;
      expect(email.subject).toContain("1 new job offer");
      const unsubscribeUrl = email.headers?.["List-Unsubscribe"]?.match(/^<(https:\/\/app\.jobbbox\.fr\/[^>]+)>$/)?.[1];
      expect(unsubscribeUrl).toBeDefined();
      expect(email.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      const token = new URL(unsubscribeUrl!).searchParams.get("token")!;
      expect(email.text).toContain(`https://app.jobbbox.fr/desabonnement?token=${token}&lang=en`);

      expect(await jobDigests.unsubscribeByToken(token)).toBe(true);
      expect(await jobDigests.settings(candidateId, profileId)).toMatchObject({ subscribed: false });
      expect(await jobDigests.unsubscribeByToken(token)).toBe(false);
      expect(await jobDigests.unsubscribeByToken("forged")).toBe(false);
    });
  });

  describe("scheduling", () => {
    it("daily: at 07:00 Europe/Paris, not right after opting in", async () => {
      await onPlan(candidateId, "premium");
      await subscribed("daily");

      expect(await jobDigests.claimDue()).toEqual([]);
      at("2026-10-16T06:59:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([]);
      at("2026-10-16T07:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([{ candidateId, profileId }]);
      expect(await jobDigests.claimDue()).toEqual([]);
      at("2026-10-16T23:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([]);
      at("2026-10-17T07:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([{ candidateId, profileId }]);
    });

    it("weekly: on Monday at 07:00 Europe/Paris", async () => {
      await subscribed("weekly");

      for (const day of ["2026-10-16", "2026-10-17", "2026-10-18"]) {
        at(`${day}T07:00:00+02:00`);
        expect(await jobDigests.claimDue()).toEqual([]);
      }
      at("2026-10-19T07:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([{ candidateId, profileId }]);
      at("2026-10-20T07:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([]);
      // Winter time from 25 October.
      at("2026-10-26T07:00:00+01:00");
      expect(await jobDigests.claimDue()).toEqual([{ candidateId, profileId }]);
    });

    it("a daily choice is sent weekly once the Plan is lowered to weekly", async () => {
      await onPlan(candidateId, "premium");
      await subscribed("daily");
      at("2026-10-16T07:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([{ candidateId, profileId }]);

      await onPlan(candidateId, "standard");
      for (const day of ["2026-10-17", "2026-10-18"]) {
        at(`${day}T07:00:00+02:00`);
        expect(await jobDigests.claimDue()).toEqual([]);
      }
      at("2026-10-19T07:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([{ candidateId, profileId }]);
      at("2026-10-20T07:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([]);
    });

    it("is not due again sooner by opting out and in again", async () => {
      await subscribed("weekly");
      at("2026-10-19T07:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([{ candidateId, profileId }]);
      later(3);

      await jobDigests.unsubscribe(candidateId, profileId);
      await subscribed("weekly");
      expect(await jobDigests.claimDue()).toEqual([]);

      await strong("DAF H/F");
      await jobDigests.deliver(candidateId, profileId, async () => discovered());
      const token = new URL(outbox.at(-1)!.headers!["List-Unsubscribe"]!.slice(1, -1)).searchParams.get("token")!;
      await jobDigests.unsubscribeByToken(token);
      later(24);
      await subscribed("weekly");
      expect(await jobDigests.claimDue()).toEqual([]);

      at("2026-10-26T06:59:00+01:00");
      expect(await jobDigests.claimDue()).toEqual([]);
      at("2026-10-26T07:00:00+01:00");
      expect(await jobDigests.claimDue()).toEqual([{ candidateId, profileId }]);
    });

    it("skips Profiles whose Plan no longer includes the Job Digest, or that were archived, and takes them back when the Plan does", async () => {
      const archived = await createProfile(candidateId, "Consultant transformation");
      await subscribed("weekly", candidateId, archived);
      await profiles.archive(candidateId, archived);
      await subscribed();
      await onPlan(candidateId, "free");

      at("2026-10-19T07:00:00+02:00");
      expect(await jobDigests.claimDue()).toEqual([]);

      await onPlan(candidateId, "standard");
      expect(await jobDigests.claimDue()).toEqual([{ candidateId, profileId }]);
    });
  });
});
