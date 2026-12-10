import type { MasterCvContent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { createJobOffers, createSourceChecks, forgetExpiredGuestCaptures, migrateJobOffers, type JobOffers } from "../job-offers";
import { createProfiles, migrateProfiles, type Profiles } from "../profiles";
import { createApplications, interviewEndsAt, interviewPlaceParts, interviewWallClock, MAX_APPLICATION_TITLE_LENGTH, migrateApplications, withApplicationTitles, type Applications } from "./index";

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

describe("interviewWallClock", () => {
  it("gives an Interview's date and time as typed in French time, the way the Interview form reads it back", () => {
    expect(interviewWallClock(new Date("2026-11-12T13:30:00.000Z"))).toBe("2026-11-12T14:30"); // winter: UTC+1
    expect(interviewWallClock(new Date("2026-06-03T07:00:00.000Z"))).toBe("2026-06-03T09:00"); // summer: UTC+2
    expect(interviewWallClock(new Date("2026-12-31T23:05:00.000Z"))).toBe("2027-01-01T00:05");
  });
});

describe("interviewEndsAt", () => {
  it("ends an Interview its duration after it starts, an hour when the Candidate did not say", () => {
    expect(interviewEndsAt({ scheduledAt: new Date("2026-11-12T13:30:00.000Z"), durationMinutes: 45 })).toEqual(new Date("2026-11-12T14:15:00.000Z"));
    expect(interviewEndsAt({ scheduledAt: new Date("2026-11-12T13:30:00.000Z"), durationMinutes: null })).toEqual(new Date("2026-11-12T14:30:00.000Z"));
  });
});

describe("interviewPlaceParts", () => {
  it("makes a whole http or https link a link", () => {
    expect(interviewPlaceParts("https://meet.example.com/abc-defg")).toEqual([{ text: "https://meet.example.com/abc-defg", href: "https://meet.example.com/abc-defg" }]);
    expect(interviewPlaceParts("http://visio.example.fr/salle?id=4")).toEqual([{ text: "http://visio.example.fr/salle?id=4", href: "http://visio.example.fr/salle?id=4" }]);
  });

  it("links the web address within a place written in words, leaving out the punctuation that ends a sentence", () => {
    expect(interviewPlaceParts("Teams : https://teams.example.com/l/x, code 123.")).toEqual([
      { text: "Teams : " },
      { text: "https://teams.example.com/l/x", href: "https://teams.example.com/l/x" },
      { text: ", code 123." },
    ]);
    expect(interviewPlaceParts("Lien (https://zoom.example.com/j/9).")).toEqual([
      { text: "Lien (" },
      { text: "https://zoom.example.com/j/9", href: "https://zoom.example.com/j/9" },
      { text: ")." },
    ]);
  });

  it("links nothing but http and https", () => {
    expect(interviewPlaceParts("12 rue de la Paix, 75002 Paris")).toEqual([{ text: "12 rue de la Paix, 75002 Paris" }]);
    expect(interviewPlaceParts("javascript:alert(1)")).toEqual([{ text: "javascript:alert(1)" }]);
    expect(interviewPlaceParts("ftp://files.example.com/plan.pdf")).toEqual([{ text: "ftp://files.example.com/plan.pdf" }]);
    expect(interviewPlaceParts("")).toEqual([]);
  });
});

describe.skipIf(!connectionString)("Applications (needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let profiles: Profiles;
  let applications: Applications;
  let jobOffers: JobOffers;
  let database: Pool;
  let candidateId: string;
  let otherCandidateId: string;
  let jobOfferId: string;
  let profileId: string;

  async function signIn(email: string) {
    const cookie = await signInWithMagicLink(testAuth, email);
    return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id as string;
  }

  async function createProfile(owner: string, targetRole: string) {
    const created = await profiles.create(owner, { masterCv, searchCriteria: { targetRole, locations: ["Lyon"], contractTypes: ["cdi"] } });
    if (!created.ok) throw new Error("fixture Profile refused");
    return created.profile.id;
  }

  async function save(input: unknown, owner = candidateId) {
    const saved = await applications.save(owner, input);
    if (!saved.ok) throw new Error(`fixture Application refused: ${JSON.stringify(saved)}`);
    return saved.application;
  }

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.auth.options.database as Pool;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    profiles = createProfiles(database);
    jobOffers = createJobOffers(database);
    applications = createApplications(database, { jobOffers, profiles });
    candidateId = await signIn("marie.dupont@example.fr");
    otherCandidateId = await signIn("paul.martin@example.fr");
    profileId = await createProfile(candidateId, "DAF");
    const captured = await jobOffers.capture({
      source: { url: "https://www.apec.fr/offre/1" },
      title: "DAF H/F",
      content: "DAF pour un groupe industriel. 15 ans d'expérience.",
      employer: "Acme Industrie",
      location: "Lyon",
      contractType: "cdi",
      skills: ["IFRS", "SAP", "Power BI"],
    });
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    jobOfferId = captured.jobOffer.id;
  });
  afterEach(async () => {
    await testAuth.stop();
  });

  it("saving a Job Offer with one of the Candidate's Profiles creates an Application to apply to", async () => {
    const result = await applications.save(candidateId, { jobOfferId, profileId });

    expect(result).toMatchObject({
      ok: true,
      created: true,
      application: { status: "to_apply", profile: { id: profileId, name: "DAF" }, jobOffer: { id: jobOfferId, title: "DAF H/F" }, interviews: [] },
    });
  });

  it("keeps at most one Application per Candidate per Job Offer: saving it again returns the one they have", async () => {
    const first = await save({ jobOfferId, profileId });
    const otherProfileId = await createProfile(candidateId, "Consultant transformation");

    const again = await applications.save(candidateId, { jobOfferId, profileId: otherProfileId });

    expect(again).toMatchObject({ ok: true, created: false, application: { id: first.id, profile: { id: profileId } } });
  });

  it("saves a Job Offer private to the Candidate as their Application, but never one private to another Candidate (ADR-0049)", async () => {
    const fromRecruiter = { title: "DAF H/F, client confidentiel", content: "Mon client cherche son DAF à Lyon." };
    const mine = await jobOffers.capture(fromRecruiter, "candidate", { privateTo: candidateId });
    const theirs = await jobOffers.capture(fromRecruiter, "candidate", { privateTo: otherCandidateId });
    if (!mine.ok || !theirs.ok) throw new Error("fixture Job Offer refused");

    const saved = await applications.save(candidateId, { jobOfferId: mine.jobOffer.id, profileId });

    expect(saved).toMatchObject({ ok: true, application: { jobOffer: { id: mine.jobOffer.id, content: fromRecruiter.content } } });
    expect(saved.ok && (await applications.get(candidateId, saved.application.id))).toMatchObject({ jobOffer: { id: mine.jobOffer.id } });
    expect(await applications.save(candidateId, { jobOfferId: theirs.jobOffer.id, profileId })).toEqual({ ok: false, error: "not_found" });
  });

  it("lets another Candidate save the same Job Offer as their own Application", async () => {
    const mine = await save({ jobOfferId, profileId });
    const theirProfileId = await createProfile(otherCandidateId, "DAF");

    const theirs = await save({ jobOfferId, profileId: theirProfileId }, otherCandidateId);

    expect(theirs.id).not.toBe(mine.id);
  });

  it("keeps a Job Offer a Guest captured once it is saved as an Application, and still forgets the other Guest captures (ADR-0003)", async () => {
    const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000);
    const capture = async (url: string) => {
      const captured = await jobOffers.capture({ source: { url }, title: "DAF H/F", content: `Offre ${url}` }, "guest");
      if (!captured.ok) throw new Error("fixture Job Offer refused");
      return captured.jobOffer.id;
    };
    const savedByGuest = await capture("https://www.apec.fr/offre/guest-then-candidate");
    const leftByGuest = await capture("https://www.apec.fr/offre/guest-only");
    const application = await save({ jobOfferId: savedByGuest, profileId });

    expect(await forgetExpiredGuestCaptures(database, hoursFromNow(48))).toBe(1);

    expect(await jobOffers.get(leftByGuest)).toBeNull();
    expect(await jobOffers.get(savedByGuest)).not.toBeNull();
    expect(await applications.get(candidateId, application.id)).not.toBeNull();
  });

  it("refuses a Profile that is not the Candidate's, and a Job Offer that does not exist", async () => {
    const theirProfileId = await createProfile(otherCandidateId, "DAF");

    expect(await applications.save(candidateId, { jobOfferId, profileId: theirProfileId })).toEqual({ ok: false, error: "not_found" });
    expect(await applications.save(candidateId, { jobOfferId: "00000000-0000-4000-8000-000000000000", profileId })).toEqual({
      ok: false,
      error: "not_found",
    });
    expect(await applications.save(candidateId, { jobOfferId: "not-an-id", profileId })).toEqual({ ok: false, error: "not_found" });
  });

  it("names the missing fields of a save request", async () => {
    expect(await applications.save(candidateId, { profileId })).toEqual({ ok: false, errors: [{ field: "jobOfferId", code: "required" }] });
  });

  it("shows an Application only to its Candidate", async () => {
    const application = await save({ jobOfferId, profileId });

    expect(await applications.get(candidateId, application.id)).toMatchObject({ id: application.id });
    expect(await applications.get(otherCandidateId, application.id)).toBeNull();
    expect(await applications.get(candidateId, "not-an-id")).toBeNull();
  });

  it("shows the full Job Offer and the Match Score of the Profile's Master CV, with its breakdown", async () => {
    const application = await save({ jobOfferId, profileId });

    const shown = await applications.get(candidateId, application.id);

    expect(shown?.jobOffer).toMatchObject({ content: "DAF pour un groupe industriel. 15 ans d'expérience.", employer: "Acme Industrie" });
    expect(shown?.matchScore).toEqual({
      score: 85, // skills 2/3 of 40 + seniority 20 + location 15 + contract type 15, out of 90 (no salary on the offer)
      breakdown: {
        skills: { status: "partial", covered: ["IFRS", "SAP"], missing: ["Power BI"] },
        seniority: { status: "match", cvYears: 19, requiredYears: 15 },
        location: { status: "match", offer: "Lyon", wanted: ["Lyon"] },
        salary: { status: "unknown" },
        contractType: { status: "match", offer: "cdi", wanted: ["cdi"] },
      },
    });
  });

  it("gives the Match Score of each of the Candidate's Applications at once, for Mes candidatures (#604)", async () => {
    const scored = await save({ jobOfferId, profileId });
    const unscored = await save({ jobOfferId: await captureOffer("Contrôleur de gestion"), profileId });
    const theirs = await save({ jobOfferId, profileId: await createProfile(otherCandidateId, "DAF") }, otherCandidateId);

    const scores = await applications.matchScores(candidateId);

    expect([...scores.keys()].sort()).toEqual([scored.id, unscored.id].sort());
    expect(scores.get(scored.id)?.score).toBe(85); // as its page shows it, above
    expect(scores.get(unscored.id)).toEqual((await applications.get(candidateId, unscored.id))?.matchScore);
    expect(scores.has(theirs.id)).toBe(false);
  });

  async function captureOffer(title: string) {
    const captured = await createJobOffers(testAuth.auth.options.database as Pool).capture({ title, content: `${title} : poste à Lyon.` });
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    return captured.jobOffer.id;
  }

  it("lists the Candidate's Applications, newest first, with their Job Offer, Profile and status", async () => {
    const first = await save({ jobOfferId, profileId });
    const second = await save({ jobOfferId: await captureOffer("Contrôleur de gestion"), profileId });
    await save({ jobOfferId, profileId: await createProfile(otherCandidateId, "DAF") }, otherCandidateId);

    const list = await applications.list(candidateId);

    expect(list).toEqual([
      {
        id: second.id,
        status: "to_apply",
        statusChangedAt: expect.any(Date),
        createdAt: expect.any(Date),
        jobOffer: { id: second.jobOffer.id, title: "Contrôleur de gestion", source: {} },
        profile: { id: profileId, name: "DAF", archived: false },
        interviews: [],
      },
      {
        id: first.id,
        status: "to_apply",
        statusChangedAt: expect.any(Date),
        createdAt: expect.any(Date),
        jobOffer: { id: jobOfferId, title: "DAF H/F", employer: "Acme Industrie", location: "Lyon", source: { url: "https://www.apec.fr/offre/1", name: "apec.fr" } },
        profile: { id: profileId, name: "DAF", archived: false },
        interviews: [],
      },
    ]);
  });

  it("lists each Application with its Job Offer's Posting date and its employer's Official domain, for its card (#1325)", async () => {
    const captured = await jobOffers.capture(
      { source: { url: "https://emplois.example.org/offre/7", name: "Emplois Exemple" }, title: "Responsable comptable", content: "Responsable comptable à Lyon, groupe industriel.", employer: "Sorelis" },
      "candidate",
      { postedAt: new Date("2026-10-02T23:30:00Z"), employerUrl: "https://www.sorelis.example.com/" },
    );
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    const dated = await save({ jobOfferId: captured.jobOffer.id, profileId });
    const undated = await save({ jobOfferId: await captureOffer("Contrôleur de gestion"), profileId });

    const [first, second] = await applications.list(candidateId);

    expect(first).toMatchObject({ id: undated.id, jobOffer: { title: "Contrôleur de gestion", source: {} } });
    expect(first!.jobOffer).not.toHaveProperty("postedAt");
    expect(second).toMatchObject({
      id: dated.id,
      jobOffer: { postedAt: new Date("2026-10-02T23:30:00Z"), employerDomain: "sorelis.example.com", source: { url: "https://emplois.example.org/offre/7", name: "Emplois Exemple" } },
    });
  });

  it("changes the Application Status when the Candidate says so", async () => {
    const application = await save({ jobOfferId, profileId });

    const changed = await applications.change(candidateId, application.id, { status: "applied" });

    expect(changed).toMatchObject({ ok: true, application: { status: "applied" } });
    expect((await applications.get(candidateId, application.id))?.status).toBe("applied");
    if (changed.ok) expect(changed.application.statusChangedAt.getTime()).toBeGreaterThanOrEqual(application.statusChangedAt.getTime());
  });

  it("refuses a status that is not an Application Status, and someone else's Application", async () => {
    const application = await save({ jobOfferId, profileId });

    expect(await applications.change(candidateId, application.id, { status: "hired" })).toEqual({
      ok: false,
      errors: [{ field: "status", code: "invalid" }],
    });
    expect(await applications.change(otherCandidateId, application.id, { status: "applied" })).toEqual({ ok: false, error: "not_found" });
    expect((await applications.get(candidateId, application.id))?.status).toBe("to_apply");
  });

  describe("a change applied from a Coach proposal (#715)", () => {
    const CARD = "44444444-4444-4444-8444-444444444444";
    const origin = (appliedAt = new Date("2026-11-04T17:20:00Z")) => ({ origin: "coach_proposal" as const, cardId: CARD, appliedAt });

    it("gives the Application Status's version, which every status change moves and nothing else does", async () => {
      const { id } = await save({ jobOfferId, profileId });
      const first = await applications.statusOf(candidateId, id);

      expect(first).toEqual({ status: "to_apply", version: expect.any(String), origin: null });
      await applications.change(candidateId, id, { reportedUnavailable: true });
      expect(await applications.statusOf(candidateId, id)).toEqual(first);
      await applications.change(candidateId, id, { status: "applied" });
      expect((await applications.statusOf(candidateId, id))?.version).not.toBe(first?.version);
      expect(await applications.statusOf(otherCandidateId, id)).toBeNull();
      expect(await applications.statusOf(candidateId, "not-a-uuid")).toBeNull();
    });

    it("refuses a change made from a version the Application Status has moved on from, as a conflict: nothing is changed", async () => {
      const { id } = await save({ jobOfferId, profileId });
      const seen = await applications.statusOf(candidateId, id);
      await applications.change(candidateId, id, { status: "applied" }); // on its page, meanwhile

      expect(await applications.change(candidateId, id, { status: "interview" }, { version: seen!.version, origin: origin() })).toEqual({ ok: false, error: "conflict" });
      expect(await applications.statusOf(candidateId, id)).toMatchObject({ status: "applied", origin: null });
    });

    it("keeps where the status came from, hidden with it: the Coach proposal's card and when it was applied; the Candidate's own change clears it", async () => {
      const { id } = await save({ jobOfferId, profileId });
      const seen = await applications.statusOf(candidateId, id);

      const changed = await applications.change(candidateId, id, { status: "interview" }, { version: seen!.version, origin: origin() });

      expect(changed).toMatchObject({ ok: true, application: { status: "interview", statusOrigin: origin() } });
      expect(await applications.statusOf(candidateId, id)).toMatchObject({ status: "interview", origin: origin() });
      await applications.change(candidateId, id, { status: "accepted" });
      expect(await applications.get(candidateId, id)).not.toHaveProperty("statusOrigin");
    });

    it("validates what is applied as the page's form does", async () => {
      const { id } = await save({ jobOfferId, profileId });
      const seen = await applications.statusOf(candidateId, id);

      expect(await applications.change(candidateId, id, { status: "hired" }, { version: seen!.version, origin: origin() })).toEqual({ ok: false, errors: [{ field: "status", code: "invalid" }] });
    });
  });

  describe("the Candidatures Coach Actions' changes (#716)", () => {
    const CARD = "55555555-5555-4555-8555-555555555555";
    const origin = (appliedAt = new Date("2026-11-05T09:30:00Z")) => ({ origin: "coach_proposal" as const, cardId: CARD, appliedAt });

    it("saves a Job Offer from a Coach proposal with its Origin on the status « À postuler »; saved again, the Application they have is kept as it is", async () => {
      const saved = await applications.save(candidateId, { jobOfferId, profileId }, { origin: origin() });

      expect(saved).toMatchObject({ ok: true, created: true, application: { status: "to_apply", statusOrigin: origin() } });
      const again = await applications.save(candidateId, { jobOfferId, profileId }, { origin: origin(new Date("2026-11-06T09:00:00Z")) });
      expect(again).toMatchObject({ ok: true, created: false, application: { statusOrigin: origin() } });
    });

    it("gives the Profile an Application uses, which changes from the Profile seen only (a conflict otherwise), keeping its Origin until the Candidate changes it", async () => {
      const { id } = await save({ jobOfferId, profileId });
      const otherProfileId = await createProfile(candidateId, "Consultant transformation");
      const third = await createProfile(candidateId, "DG");
      const seen = await applications.profileOf(candidateId, id);
      expect(seen).toEqual({ profileId, origin: null });
      expect(await applications.profileOf(otherCandidateId, id)).toBeNull();

      const changed = await applications.change(candidateId, id, { profileId: otherProfileId }, { version: profileId, origin: origin() });
      expect(changed).toMatchObject({ ok: true, application: { profile: { id: otherProfileId }, profileOrigin: origin() } });
      expect(await applications.profileOf(candidateId, id)).toEqual({ profileId: otherProfileId, origin: origin() });

      expect(await applications.change(candidateId, id, { profileId: third }, { version: profileId, origin: origin() })).toEqual({ ok: false, error: "conflict" });
      expect((await applications.profileOf(candidateId, id))?.profileId).toBe(otherProfileId);

      await applications.change(candidateId, id, { profileId: third });
      expect(await applications.get(candidateId, id)).not.toHaveProperty("profileOrigin");
    });

    it("removes an Application a Coach proposal created while it is intact: same status and Profile, nothing added to it", async () => {
      const { id } = await save({ jobOfferId, profileId });
      const seen = (await applications.statusOf(candidateId, id))!;

      expect(await applications.removeIntact(otherCandidateId, id, { version: seen.version, profileId })).toEqual({ ok: false, error: "not_found" });
      expect(await applications.removeIntact(candidateId, id, { version: seen.version, profileId })).toEqual({ ok: true });
      expect(await applications.get(candidateId, id)).toBeNull();
      expect(await applications.removeIntact(candidateId, id, { version: seen.version, profileId })).toEqual({ ok: false, error: "not_found" });
      // Its Job Offer is kept.
      expect(await jobOffers.get(jobOfferId, candidateId)).not.toBeNull();
    });

    it("refuses to remove it, as a conflict, once its status or Profile changed or something was added to it (an Interview)", async () => {
      const { id } = await save({ jobOfferId, profileId });
      const seen = (await applications.statusOf(candidateId, id))!;
      const otherProfileId = await createProfile(candidateId, "Consultant transformation");

      await applications.change(candidateId, id, { profileId: otherProfileId });
      expect(await applications.removeIntact(candidateId, id, { version: seen.version, profileId })).toEqual({ ok: false, error: "conflict" });
      await applications.change(candidateId, id, { profileId });
      await applications.addInterview(candidateId, id, { scheduledAt: "2026-11-12T14:30", moveToInterview: true });
      expect(await applications.removeIntact(candidateId, id, { version: seen.version, profileId })).toEqual({ ok: false, error: "conflict" });

      const other = await jobOffers.capture({ source: { url: "https://www.apec.fr/offre/2" }, title: "DG H/F", content: "DG.", employer: "Globex" });
      if (!other.ok) throw new Error("fixture Job Offer refused");
      const second = await save({ jobOfferId: other.jobOffer.id, profileId });
      const secondSeen = (await applications.statusOf(candidateId, second.id))!;
      // Something added that moves neither its status nor its Profile.
      await database.query(`INSERT INTO interview (application_id, scheduled_at) VALUES ($1, now())`, [second.id]);
      expect(await applications.removeIntact(candidateId, second.id, { version: secondSeen.version, profileId })).toEqual({ ok: false, error: "conflict" });
      expect(await applications.get(candidateId, second.id)).not.toBeNull();
    });
  });

  it("lets the Candidate pick another of their Profiles for the Application, and scores that one", async () => {
    const application = await save({ jobOfferId, profileId });
    const otherProfileId = await createProfile(candidateId, "Consultant transformation");
    const theirProfileId = await createProfile(otherCandidateId, "DAF");

    const changed = await applications.change(candidateId, application.id, { profileId: otherProfileId });

    expect(changed).toMatchObject({ ok: true, application: { profile: { id: otherProfileId, name: "Consultant transformation" } } });
    expect(await applications.change(candidateId, application.id, { profileId: theirProfileId })).toEqual({ ok: false, error: "not_found" });
  });

  describe("Interviews", () => {
    async function inInterview() {
      const application = await save({ jobOfferId, profileId });
      await applications.change(candidateId, application.id, { status: "interview" });
      return application.id;
    }

    it("holds one or more dated Interviews while the Application is at \"Entretien\", in date order", async () => {
      const applicationId = await inInterview();

      await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-11T14:30:00.000Z", note: "Avec le PDG" });
      const added = await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00:00.000Z" });

      expect(added).toMatchObject({
        ok: true,
        application: {
          interviews: [
            { id: expect.any(String), scheduledAt: new Date("2026-11-04T09:00:00.000Z"), note: "" },
            { id: expect.any(String), scheduledAt: new Date("2026-11-11T14:30:00.000Z"), note: "Avec le PDG" },
          ],
        },
      });
      expect((await applications.list(candidateId))[0]?.interviews).toHaveLength(2);
    });

    it("reads a date and time without an offset as French time, as the Candidate typed it", async () => {
      const applicationId = await inInterview();

      await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-12T14:30" }); // winter: UTC+1
      const added = await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-06-03T09:00" }); // summer: UTC+2

      expect(added.ok && added.application.interviews.map((interview) => interview.scheduledAt)).toEqual([
        new Date("2026-06-03T07:00:00.000Z"),
        new Date("2026-11-12T13:30:00.000Z"),
      ]);
    });

    it("adds Interviews only to an Application at \"Entretien\"", async () => {
      const application = await save({ jobOfferId, profileId });

      expect(await applications.addInterview(candidateId, application.id, { scheduledAt: "2026-11-04T09:00:00.000Z" })).toEqual({
        ok: false,
        error: "not_in_interview",
      });
    });

    it("moves an Application to \"Entretien\" and adds the Interview together, when asked to", async () => {
      const application = await save({ jobOfferId, profileId });
      await applications.change(candidateId, application.id, { status: "applied" });

      const added = await applications.addInterview(candidateId, application.id, { scheduledAt: "2026-11-04T09:00", format: "phone", moveToInterview: true });

      expect(added).toMatchObject({ ok: true, application: { status: "interview", interviews: [{ scheduledAt: new Date("2026-11-04T08:00:00.000Z"), format: "phone" }] } });
    });

    it("saves neither the move to \"Entretien\" nor the Interview when the Interview cannot be added", async () => {
      const application = await save({ jobOfferId, profileId });
      await applications.change(candidateId, application.id, { status: "applied" });
      // Postgres refusing the Interview once the Application has moved, as a broken connection or a constraint would.
      await database.query(`
        CREATE FUNCTION refuse_interview() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$;
        CREATE TRIGGER refuse_interview BEFORE INSERT ON interview FOR EACH ROW EXECUTE FUNCTION refuse_interview();
      `);

      await expect(applications.addInterview(candidateId, application.id, { scheduledAt: "2026-11-04T09:00", moveToInterview: true })).rejects.toThrow();

      expect(await applications.get(candidateId, application.id)).toMatchObject({ status: "applied", interviews: [] });
    });

    it("keeps the Interviews when the Application moves on from \"Entretien\"", async () => {
      const applicationId = await inInterview();
      await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00:00.000Z" });

      const changed = await applications.change(candidateId, applicationId, { status: "offer_received" });

      expect(changed.ok && changed.application.interviews).toHaveLength(1);
    });

    it("needs a date for an Interview, and refuses someone else's Application", async () => {
      const applicationId = await inInterview();

      expect(await applications.addInterview(candidateId, applicationId, { note: "Avec la DRH" })).toEqual({
        ok: false,
        errors: [{ field: "scheduledAt", code: "required" }],
      });
      expect(await applications.addInterview(candidateId, applicationId, { scheduledAt: "demain" })).toEqual({
        ok: false,
        errors: [{ field: "scheduledAt", code: "invalid" }],
      });
      expect(await applications.addInterview(otherCandidateId, applicationId, { scheduledAt: "2026-11-04T09:00:00.000Z" })).toEqual({
        ok: false,
        error: "not_found",
      });
    });

    it("edits an Interview's date, time and note, keeping them in date order", async () => {
      const applicationId = await inInterview();
      await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00:00.000Z", note: "Avec la DRH" });
      const added = await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-11T14:30:00.000Z" });
      const firstId = added.ok ? added.application.interviews[0]!.id : "";

      const edited = await applications.editInterview(candidateId, applicationId, firstId, { scheduledAt: "2026-11-18T10:15", note: "Avec le PDG" });

      expect(edited).toMatchObject({
        ok: true,
        application: {
          interviews: [
            { scheduledAt: new Date("2026-11-11T14:30:00.000Z"), note: "" },
            { id: firstId, scheduledAt: new Date("2026-11-18T09:15:00.000Z"), note: "Avec le PDG" },
          ],
        },
      });
    });

    describe("Reschedules and cancelling (fixed clock)", () => {
      /** What the clock says: starts on Tuesday 20 October 2026, 10:00 French time. */
      let now: Date;
      let clocked: Applications;
      const later = (minutes: number) => {
        now = new Date(now.getTime() + minutes * 60_000);
      };

      beforeEach(() => {
        now = new Date("2026-10-20T08:00:00.000Z");
        clocked = createApplications(database, { jobOffers, profiles, now: () => now });
      });

      async function enteredInterview(scheduledAt = "2026-11-04T09:00") {
        const applicationId = await inInterview();
        const added = await clocked.addInterview(candidateId, applicationId, { scheduledAt });
        if (!added.ok) throw new Error("fixture Interview refused");
        return { applicationId, interviewId: added.application.interviews[0]!.id };
      }

      it("records nothing when the date changes 30 minutes after it was entered: a correction", async () => {
        const { applicationId, interviewId } = await enteredInterview();
        later(30);

        const edited = await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T09:00" });

        expect(edited).toMatchObject({ ok: true, application: { interviews: [{ scheduledAt: new Date("2026-11-05T08:00:00.000Z"), reschedules: [] }] } });
      });

      it("records a Reschedule, by the Candidate, when the date changes 2 hours after it was entered", async () => {
        const { applicationId, interviewId } = await enteredInterview();
        later(120);

        const edited = await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T09:00" });

        expect(edited).toMatchObject({
          ok: true,
          application: {
            interviews: [
              {
                scheduledAt: new Date("2026-11-05T08:00:00.000Z"),
                reschedules: [{ previousAt: new Date("2026-11-04T08:00:00.000Z"), newAt: new Date("2026-11-05T08:00:00.000Z"), by: "candidate", at: new Date("2026-10-20T10:00:00.000Z") }],
              },
            ],
          },
        });
      });

      it("keeps every Reschedule in order; a correction within the hour after one leaves no trace, and the hour counts from the last change", async () => {
        const { applicationId, interviewId } = await enteredInterview("2026-11-04T09:00");
        later(120);
        await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T09:00" });
        later(20);
        await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T10:00" }); // a correction of the Reschedule
        later(50);
        await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T11:00" }); // 50 minutes after the correction
        later(24 * 60);
        await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-12T09:00" });

        const [interview] = (await clocked.get(candidateId, applicationId))!.interviews;
        expect(interview!.reschedules.map(({ previousAt, newAt }) => [previousAt.toISOString(), newAt!.toISOString()])).toEqual([
          ["2026-11-04T08:00:00.000Z", "2026-11-05T08:00:00.000Z"],
          ["2026-11-05T10:00:00.000Z", "2026-11-12T08:00:00.000Z"],
        ]);
      });

      it("records nothing when the date stays the same or only the note changes", async () => {
        const { applicationId, interviewId } = await enteredInterview();
        later(120);

        await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-04T09:00", note: "Avec la DRH" });
        later(120);
        await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T09:00" });

        // The note changed in between: the date was set long before, so this is a Reschedule all the same.
        expect((await clocked.get(candidateId, applicationId))!.interviews[0]!.reschedules).toHaveLength(1);
      });

      it("a cancelled Interview stays, with the date it was cancelled; cancelling it again keeps that date", async () => {
        const { applicationId, interviewId } = await enteredInterview();
        later(60 * 24);

        const cancelled = await clocked.cancelInterview(candidateId, applicationId, interviewId);
        later(10);
        await clocked.cancelInterview(candidateId, applicationId, interviewId);

        expect(cancelled).toMatchObject({ ok: true, application: { interviews: [{ id: interviewId, scheduledAt: new Date("2026-11-04T08:00:00.000Z"), cancelledAt: new Date("2026-10-21T08:00:00.000Z") }] } });
        expect((await clocked.get(candidateId, applicationId))!.interviews[0]!.cancelledAt).toEqual(new Date("2026-10-21T08:00:00.000Z"));
        expect((await clocked.list(candidateId))[0]!.interviews[0]!.cancelledAt).toEqual(new Date("2026-10-21T08:00:00.000Z"));
      });

      it("an Interview not cancelled says so, and someone else's or an unknown one cannot be cancelled", async () => {
        const { applicationId, interviewId } = await enteredInterview();

        expect((await clocked.get(candidateId, applicationId))!.interviews[0]!.cancelledAt).toBeNull();
        expect(await clocked.cancelInterview(otherCandidateId, applicationId, interviewId)).toEqual({ ok: false, error: "not_found" });
        expect(await clocked.cancelInterview(candidateId, applicationId, "00000000-0000-4000-8000-000000000000")).toEqual({ ok: false, error: "not_found" });
        expect(await clocked.cancelInterview(candidateId, applicationId, "pas-un-id")).toEqual({ ok: false, error: "not_found" });
        expect((await clocked.get(candidateId, applicationId))!.interviews[0]!.cancelledAt).toBeNull();
      });

      it("someone else's Interview cannot be Rescheduled", async () => {
        const { applicationId, interviewId } = await enteredInterview();
        later(120);

        expect(await clocked.editInterview(otherCandidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T09:00" })).toEqual({ ok: false, error: "not_found" });
        expect((await clocked.get(candidateId, applicationId))!.interviews[0]).toMatchObject({ scheduledAt: new Date("2026-11-04T08:00:00.000Z"), reschedules: [] });
      });

      describe("applied from a Coach proposal (#718)", () => {
        const CARD = "55555555-5555-4555-8555-555555555555";
        const origin = () => ({ origin: "coach_proposal" as const, cardId: CARD, appliedAt: new Date("2026-11-04T17:20:00Z") });
        const stateOf = async (applicationId: string, interviewId: string) => (await clocked.interviewOf(candidateId, applicationId, interviewId))!;

        it("gives an Interview's version, which every change to it moves, and when its date was set; none of someone else's", async () => {
          const { applicationId, interviewId } = await enteredInterview();
          const first = await clocked.interviewOf(candidateId, applicationId, interviewId);

          expect(first).toEqual({ interview: expect.objectContaining({ id: interviewId, scheduledAt: new Date("2026-11-04T08:00:00.000Z") }), version: expect.any(String), dateSetAt: now });
          expect(await clocked.interviewOf(candidateId, applicationId, interviewId)).toEqual(first);
          await clocked.editInterview(candidateId, applicationId, interviewId, { place: "Siège, Lyon" });
          expect((await stateOf(applicationId, interviewId)).version).not.toBe(first!.version);
          expect(await clocked.interviewOf(otherCandidateId, applicationId, interviewId)).toBeNull();
          expect(await clocked.interviewOf(candidateId, applicationId, "pas-un-id")).toBeNull();
        });

        it("adds an Interview from the Application Status's version seen, moving it to « Entretien » with it; both keep the Origin, and the new Interview's id comes back", async () => {
          const { id } = await save({ jobOfferId, profileId });
          const seen = await clocked.statusOf(candidateId, id);

          const added = await clocked.addInterview(candidateId, id, { scheduledAt: "2026-11-12T14:00", durationMinutes: 45, format: "video", moveToInterview: true }, { version: seen!.version, origin: origin() });

          expect(added).toMatchObject({ ok: true, interviewId: expect.any(String), application: { status: "interview", statusOrigin: origin(), interviews: [{ scheduledAt: new Date("2026-11-12T13:00:00.000Z"), durationMinutes: 45, format: "video", origin: origin() }] } });
          if (added.ok) expect(added.application.interviews[0]!.id).toBe(added.interviewId);
        });

        it("refuses to add an Interview once the Application Status moved on from the version seen, as a conflict: nothing is added", async () => {
          const { id } = await save({ jobOfferId, profileId });
          const seen = await clocked.statusOf(candidateId, id);
          await clocked.change(candidateId, id, { status: "applied" }); // on its page, meanwhile

          expect(await clocked.addInterview(candidateId, id, { scheduledAt: "2026-11-12T14:00", moveToInterview: true }, { version: seen!.version, origin: origin() })).toEqual({ ok: false, error: "conflict" });
          expect(await clocked.get(candidateId, id)).toMatchObject({ status: "applied", interviews: [] });
        });

        it("an Interview the Candidate edits themselves keeps no Origin", async () => {
          const { applicationId, interviewId } = await enteredInterview();
          await clocked.editInterview(candidateId, applicationId, interviewId, { place: "Siège" }, { version: (await stateOf(applicationId, interviewId)).version, origin: origin() });
          expect((await stateOf(applicationId, interviewId)).interview.origin).toEqual(origin());

          await clocked.editInterview(candidateId, applicationId, interviewId, { place: "Siège, Lyon" });

          expect((await stateOf(applicationId, interviewId)).interview).not.toHaveProperty("origin");
        });

        it("refuses an edit or a cancellation from a version the Interview moved on from, as a conflict: nothing is changed", async () => {
          const { applicationId, interviewId } = await enteredInterview();
          const seen = await stateOf(applicationId, interviewId);
          await clocked.editInterview(candidateId, applicationId, interviewId, { note: "Avec la DRH" }); // on its page, meanwhile

          expect(await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T09:00" }, { version: seen.version, origin: origin() })).toEqual({ ok: false, error: "conflict" });
          expect(await clocked.cancelInterview(candidateId, applicationId, interviewId, { version: seen.version, origin: origin() })).toEqual({ ok: false, error: "conflict" });
          expect((await stateOf(applicationId, interviewId)).interview).toMatchObject({ scheduledAt: new Date("2026-11-04T08:00:00.000Z"), cancelledAt: null, note: "Avec la DRH" });
        });

        it("« Annuler » a Reschedule within the hour after it was applied: the state before, and no trace in the Reschedule history", async () => {
          const { applicationId, interviewId } = await enteredInterview("2026-11-04T09:00");
          later(24 * 60);
          const before = await stateOf(applicationId, interviewId);
          await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T09:00", format: "video" }, { version: before.version, origin: origin() });
          expect((await stateOf(applicationId, interviewId)).interview.reschedules).toHaveLength(1);
          later(30);

          const restored = await clocked.restoreInterview(candidateId, applicationId, interviewId, before, { version: (await stateOf(applicationId, interviewId)).version });

          expect(restored).toMatchObject({ ok: true });
          expect(await stateOf(applicationId, interviewId)).toEqual(before);
        });

        it("« Annuler » a Reschedule more than an hour after it was applied: the date before, the Reschedule kept in the history with the change back", async () => {
          const { applicationId, interviewId } = await enteredInterview("2026-11-04T09:00");
          later(24 * 60);
          const before = await stateOf(applicationId, interviewId);
          await clocked.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "2026-11-05T09:00" }, { version: before.version, origin: origin() });
          later(90);

          await clocked.restoreInterview(candidateId, applicationId, interviewId, before, { version: (await stateOf(applicationId, interviewId)).version });

          const { interview } = await stateOf(applicationId, interviewId);
          expect(interview).toMatchObject({ scheduledAt: new Date("2026-11-04T08:00:00.000Z") });
          expect(interview).not.toHaveProperty("origin");
          expect(interview.reschedules.map(({ previousAt, newAt }) => [previousAt.toISOString(), newAt!.toISOString()])).toEqual([
            ["2026-11-04T08:00:00.000Z", "2026-11-05T08:00:00.000Z"],
            ["2026-11-05T08:00:00.000Z", "2026-11-04T08:00:00.000Z"],
          ]);
        });

        it("« Annuler » a cancellation: the Interview is planned again, as it was", async () => {
          const { applicationId, interviewId } = await enteredInterview();
          const before = await stateOf(applicationId, interviewId);
          later(10);
          const cancelled = await clocked.cancelInterview(candidateId, applicationId, interviewId, { version: before.version, origin: origin() });
          expect(cancelled).toMatchObject({ ok: true, application: { interviews: [{ cancelledAt: now, origin: origin() }] } });

          await clocked.restoreInterview(candidateId, applicationId, interviewId, before, { version: (await stateOf(applicationId, interviewId)).version });

          expect(await stateOf(applicationId, interviewId)).toEqual(before);
        });

        it("refuses « Annuler » once the Interview changed since, as a conflict, and removes an added one only as it was added", async () => {
          const { applicationId, interviewId } = await enteredInterview();
          const before = await stateOf(applicationId, interviewId);
          await clocked.editInterview(candidateId, applicationId, interviewId, { format: "phone" }, { version: before.version, origin: origin() });
          const applied = await stateOf(applicationId, interviewId);
          await clocked.editInterview(candidateId, applicationId, interviewId, { place: "Siège" }); // on its page, meanwhile

          expect(await clocked.restoreInterview(candidateId, applicationId, interviewId, before, { version: applied.version })).toEqual({ ok: false, error: "conflict" });
          expect(await clocked.removeInterview(candidateId, applicationId, interviewId, { version: applied.version })).toEqual({ ok: false, error: "conflict" });
          expect((await stateOf(applicationId, interviewId)).interview).toMatchObject({ format: "phone", place: "Siège" });
          expect(await clocked.removeInterview(candidateId, applicationId, interviewId, { version: (await stateOf(applicationId, interviewId)).version })).toMatchObject({ ok: true, application: { interviews: [] } });
          expect(await clocked.restoreInterview(otherCandidateId, applicationId, interviewId, before, { version: applied.version })).toEqual({ ok: false, error: "not_found" });
        });
      });
    });

    it("changes only what an edit names, even once the Application has moved on from \"Entretien\"", async () => {
      const applicationId = await inInterview();
      const added = await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00:00.000Z", note: "Avec la DRH" });
      const interviewId = added.ok ? added.application.interviews[0]!.id : "";
      await applications.change(candidateId, applicationId, { status: "offer_received" });

      const renoted = await applications.editInterview(candidateId, applicationId, interviewId, { note: "  En visioconférence " });
      const cleared = await applications.editInterview(candidateId, applicationId, interviewId, { note: "" });

      expect(renoted).toMatchObject({ ok: true, application: { interviews: [{ scheduledAt: new Date("2026-11-04T09:00:00.000Z"), note: "En visioconférence" }] } });
      expect(cleared).toMatchObject({ ok: true, application: { interviews: [{ scheduledAt: new Date("2026-11-04T09:00:00.000Z"), note: "" }] } });
    });

    it("refuses an invalid date, and someone else's or an unknown Interview", async () => {
      const applicationId = await inInterview();
      const added = await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00:00.000Z" });
      const interviewId = added.ok ? added.application.interviews[0]!.id : "";

      expect(await applications.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "demain" })).toEqual({
        ok: false,
        errors: [{ field: "scheduledAt", code: "invalid" }],
      });
      expect(await applications.editInterview(candidateId, applicationId, interviewId, { scheduledAt: "" })).toMatchObject({ ok: false, errors: [{ field: "scheduledAt" }] });
      expect(await applications.editInterview(otherCandidateId, applicationId, interviewId, { note: "x" })).toEqual({ ok: false, error: "not_found" });
      expect(await applications.editInterview(candidateId, applicationId, "00000000-0000-4000-8000-000000000000", { note: "x" })).toEqual({ ok: false, error: "not_found" });
      expect(await applications.editInterview(candidateId, applicationId, "pas-un-id", { note: "x" })).toEqual({ ok: false, error: "not_found" });
      expect((await applications.get(candidateId, applicationId))?.interviews).toMatchObject([{ scheduledAt: new Date("2026-11-04T09:00:00.000Z"), note: "" }]);
    });

    it("holds what the Candidate needs on the day: a duration, a format and a place or link, each optional", async () => {
      const applicationId = await inInterview();

      await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00", durationMinutes: 45, format: "video", place: "  https://meet.example.com/abc " });
      const added = await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-11T14:30" });

      expect(added).toMatchObject({
        ok: true,
        application: {
          interviews: [
            { durationMinutes: 45, format: "video", place: "https://meet.example.com/abc" },
            { durationMinutes: null, format: null, place: "" },
          ],
        },
      });
      expect((await applications.list(candidateId))[0]?.interviews[0]).toMatchObject({ durationMinutes: 45, format: "video", place: "https://meet.example.com/abc" });
    });

    it("refuses a duration that is not a whole number of minutes, an unknown format and a place over 500 characters", async () => {
      const applicationId = await inInterview();

      expect(
        await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00", durationMinutes: 0, format: "telepathy", place: "x".repeat(501) }),
      ).toMatchObject({ ok: false, errors: [{ field: "durationMinutes" }, { field: "format" }, { field: "place" }] });
      expect(await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00", durationMinutes: 12.5 })).toMatchObject({
        ok: false,
        errors: [{ field: "durationMinutes" }],
      });
    });

    it("edits an Interview's duration, format and place, and clears them", async () => {
      const applicationId = await inInterview();
      const added = await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00", note: "Avec la DRH" });
      const interviewId = added.ok ? added.application.interviews[0]!.id : "";

      const edited = await applications.editInterview(candidateId, applicationId, interviewId, { durationMinutes: 90, format: "on_site", place: "12 rue de la Paix, Paris" });
      const cleared = await applications.editInterview(candidateId, applicationId, interviewId, { durationMinutes: null, format: null, place: "" });

      expect(edited).toMatchObject({
        ok: true,
        application: { interviews: [{ note: "Avec la DRH", durationMinutes: 90, format: "on_site", place: "12 rue de la Paix, Paris" }] },
      });
      expect(cleared).toMatchObject({ ok: true, application: { interviews: [{ note: "Avec la DRH", durationMinutes: null, format: null, place: "" }] } });
    });

    it("removes an Interview the Candidate added by mistake", async () => {
      const applicationId = await inInterview();
      const added = await applications.addInterview(candidateId, applicationId, { scheduledAt: "2026-11-04T09:00:00.000Z" });
      const interviewId = added.ok ? added.application.interviews[0]!.id : "";

      expect(await applications.removeInterview(otherCandidateId, applicationId, interviewId)).toEqual({ ok: false, error: "not_found" });
      const removed = await applications.removeInterview(candidateId, applicationId, interviewId);

      expect(removed).toMatchObject({ ok: true, application: { interviews: [] } });
      expect(await applications.removeInterview(candidateId, applicationId, interviewId)).toEqual({ ok: false, error: "not_found" });
    });
  });

  describe("on an Expired Job Offer", () => {
    /** Two gone checks in a row, the second at `confirmedAt`: what makes it an Expired Job Offer. */
    async function expire(id: string, confirmedAt: Date) {
      const sourceChecks = createSourceChecks(database);
      await sourceChecks.record(id, "gone", new Date(confirmedAt.getTime() - 3 * 86_400_000));
      await sourceChecks.record(id, "gone", confirmedAt);
    }

    it("is flagged, in the list and on its page, and keeps the Application Status the Candidate gave it", async () => {
      const { id } = await save({ jobOfferId, profileId });
      await applications.change(candidateId, id, { status: "applied" });
      const before = await applications.get(candidateId, id);
      const foundAt = new Date(Date.now() + 4 * 86_400_000);

      await expire(jobOfferId, foundAt);

      const after = await applications.get(candidateId, id);
      expect(after).toMatchObject({ status: "applied", statusChangedAt: before!.statusChangedAt, jobOffer: { expiredAt: foundAt } });
      expect(await applications.list(candidateId)).toMatchObject([
        { id, status: "applied", statusChangedAt: before!.statusChangedAt, jobOffer: { id: jobOfferId, expiredAt: foundAt } },
      ]);
    });

    it("is not flagged while its Job Offer is still published", async () => {
      await save({ jobOfferId, profileId });

      const [summary] = await applications.list(candidateId);

      expect(summary!.jobOffer).not.toHaveProperty("expiredAt");
    });

    it("can still be moved on by the Candidate", async () => {
      const { id } = await save({ jobOfferId, profileId });
      await expire(jobOfferId, new Date());

      expect(await applications.change(candidateId, id, { status: "abandoned" })).toMatchObject({ ok: true, application: { status: "abandoned" } });
    });
  });

  describe("Reported Unavailable", () => {
    it("the Candidate reports the Job Offer no longer published on their Application, which is flagged and keeps its status", async () => {
      const { id } = await save({ jobOfferId, profileId });
      await applications.change(candidateId, id, { status: "applied" });
      const before = await applications.get(candidateId, id);

      const reported = await applications.change(candidateId, id, { reportedUnavailable: true });

      expect(reported).toMatchObject({ ok: true, application: { status: "applied", statusChangedAt: before!.statusChangedAt } });
      const reportedAt = reported.ok ? reported.application.reportedUnavailableAt : undefined;
      expect(reportedAt).toBeInstanceOf(Date);
      expect(await applications.get(candidateId, id)).toMatchObject({ reportedUnavailableAt: reportedAt });
      expect(await applications.list(candidateId)).toMatchObject([{ id, status: "applied", reportedUnavailableAt: reportedAt }]);
    });

    it("can be undone", async () => {
      const { id } = await save({ jobOfferId, profileId });
      await applications.change(candidateId, id, { reportedUnavailable: true });

      const undone = await applications.change(candidateId, id, { reportedUnavailable: false });

      expect(undone.ok && undone.application).not.toHaveProperty("reportedUnavailableAt");
      expect(await applications.get(candidateId, id)).not.toHaveProperty("reportedUnavailableAt");
      expect((await applications.list(candidateId))[0]).not.toHaveProperty("reportedUnavailableAt");
    });

    it("keeps the date it was first reported when reported again", async () => {
      const { id } = await save({ jobOfferId, profileId });
      const first = await applications.change(candidateId, id, { reportedUnavailable: true });

      const again = await applications.change(candidateId, id, { reportedUnavailable: true });

      expect(again.ok && again.application.reportedUnavailableAt).toEqual(first.ok && first.application.reportedUnavailableAt);
    });

    it("flags that Candidate's Application only: never the shared Job Offer, nor another Candidate's Application on it", async () => {
      const mine = await save({ jobOfferId, profileId });
      const theirs = await save({ jobOfferId, profileId: await createProfile(otherCandidateId, "DAF") }, otherCandidateId);

      await applications.change(candidateId, mine.id, { reportedUnavailable: true });

      expect(await jobOffers.get(jobOfferId)).not.toHaveProperty("expiredAt");
      expect(await applications.get(otherCandidateId, theirs.id)).not.toHaveProperty("reportedUnavailableAt");
      expect((await applications.list(otherCandidateId))[0]).not.toHaveProperty("reportedUnavailableAt");
    });

    it("cannot be reported on someone else's Application", async () => {
      const { id } = await save({ jobOfferId, profileId });

      expect(await applications.change(otherCandidateId, id, { reportedUnavailable: true })).toEqual({ ok: false, error: "not_found" });
      expect(await applications.get(candidateId, id)).not.toHaveProperty("reportedUnavailableAt");
    });

    it("refuses anything but true or false", async () => {
      const { id } = await save({ jobOfferId, profileId });

      expect(await applications.change(candidateId, id, { reportedUnavailable: "oui" })).toMatchObject({ ok: false, errors: [{ field: "reportedUnavailable" }] });
    });
  });

  describe("its own title (#1130, ADR-0117)", () => {
    const TITLE = "Senior Program Director – Delivery Management";

    it("is the Candidate's, wherever they read the Application, the Job Offer keeping its own for everyone else", async () => {
      const { id } = await save({ jobOfferId, profileId });
      const otherProfile = await createProfile(otherCandidateId, "DAF");
      const theirs = await save({ jobOfferId, profileId: otherProfile }, otherCandidateId);

      const renamed = await applications.change(candidateId, id, { title: `  Senior Program Director\n –   Delivery Management  ` });

      expect(renamed).toMatchObject({ ok: true, application: { jobOffer: { id: jobOfferId, title: TITLE }, offerTitle: "DAF H/F" } });
      expect(renamed.ok && renamed.application).not.toHaveProperty("titleOrigin");
      expect(await applications.list(candidateId)).toMatchObject([{ id, jobOffer: { title: TITLE } }]);
      expect(await applications.titleOf(candidateId, id)).toEqual({ title: TITLE, offerTitle: "DAF H/F", renamed: true, version: TITLE, origin: null });
      // Another Candidate's Application on the same Job Offer, and the Job Offer itself, keep its title.
      expect(await applications.get(otherCandidateId, theirs.id)).toMatchObject({ jobOffer: { title: "DAF H/F" } });
      expect(await applications.get(otherCandidateId, theirs.id)).not.toHaveProperty("offerTitle");
      expect(await applications.list(otherCandidateId)).toMatchObject([{ jobOffer: { title: "DAF H/F" } }]);
      expect((await jobOffers.get(jobOfferId))?.title).toBe("DAF H/F");
      expect(await applications.titleOf(candidateId, theirs.id)).toBeNull();
    });

    it("comes with the Job Offer wherever the Candidate reads it, and only them", async () => {
      const { id } = await save({ jobOfferId, profileId });
      await applications.change(candidateId, id, { title: TITLE });
      const asRead = withApplicationTitles(jobOffers, database);

      expect((await asRead.get(jobOfferId, candidateId))?.title).toBe(TITLE);
      expect((await asRead.get(jobOfferId, otherCandidateId))?.title).toBe("DAF H/F");
      expect((await asRead.get(jobOfferId))?.title).toBe("DAF H/F");
      expect(asRead.capture).toBe(jobOffers.capture);
    });

    it("gives back the Job Offer's title when cleared, or given back as it is", async () => {
      const { id } = await save({ jobOfferId, profileId });
      await applications.change(candidateId, id, { title: TITLE });

      expect(await applications.change(candidateId, id, { title: null })).toMatchObject({ ok: true, application: { jobOffer: { title: "DAF H/F" } } });
      expect(await applications.titleOf(candidateId, id)).toMatchObject({ title: "DAF H/F", renamed: false });

      await applications.change(candidateId, id, { title: TITLE });
      const back = await applications.change(candidateId, id, { title: "DAF H/F" });
      expect(back.ok && back.application).not.toHaveProperty("offerTitle");
      expect(await applications.titleOf(candidateId, id)).toMatchObject({ renamed: false });
    });

    it("keeps each change in its history, the title before, the Job Offer's own the first time; none for a title given again", async () => {
      const { id } = await save({ jobOfferId, profileId });

      await applications.change(candidateId, id, { title: TITLE });
      await applications.change(candidateId, id, { title: TITLE });
      await applications.change(candidateId, id, { title: "Directeur de programme" }, { version: TITLE, proposalCard: "card-7" });
      await applications.change(candidateId, id, { title: null });

      expect(await applications.titleChanges(candidateId, id)).toEqual([
        { before: "DAF H/F", after: TITLE, at: expect.any(Date) },
        { before: TITLE, after: "Directeur de programme", cardId: "card-7", at: expect.any(Date) },
        { before: "Directeur de programme", after: "DAF H/F", at: expect.any(Date) },
      ]);
      expect(await applications.titleChanges(otherCandidateId, id)).toEqual([]);
    });

    it("is refused empty, too long, or on someone else's Application; from a Coach proposal, only from the title it saw", async () => {
      const { id } = await save({ jobOfferId, profileId });

      expect(await applications.change(candidateId, id, { title: "   " })).toMatchObject({ ok: false, errors: [{ field: "title" }] });
      expect(await applications.change(candidateId, id, { title: "x".repeat(MAX_APPLICATION_TITLE_LENGTH + 1) })).toMatchObject({ ok: false, errors: [{ field: "title", code: "too_long" }] });
      expect(await applications.change(otherCandidateId, id, { title: TITLE })).toEqual({ ok: false, error: "not_found" });

      const origin = { origin: "coach_proposal" as const, cardId: "card-1", appliedAt: new Date("2026-11-25T10:00:00Z") };
      expect(await applications.change(candidateId, id, { title: TITLE }, { version: "Autre titre", origin })).toEqual({ ok: false, error: "conflict" });
      expect(await applications.titleOf(candidateId, id)).toMatchObject({ renamed: false });
      expect(await applications.change(candidateId, id, { title: TITLE }, { version: "DAF H/F", origin })).toMatchObject({ ok: true, application: { titleOrigin: origin } });
      // The Candidate's own change drops the Origin.
      await applications.change(candidateId, id, { title: "Directeur administratif et financier" });
      expect(await applications.titleOf(candidateId, id)).toMatchObject({ origin: null });
    });
  });
});
