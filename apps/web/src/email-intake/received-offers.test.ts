import type { MasterCvContent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrateApplications } from "../applications";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { createProfiles, migrateProfiles, type Profiles } from "../profiles";
import { migrateEmailIntake } from "./index";
import { migrateEmailReadings } from "./reading";
import { createReceivedOffers, type ReceivedOffers } from "./received-offers";
import { seedReceivedOfferEmail } from "./test-support";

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

describe.skipIf(!connectionString)("Email intake: how the Candidate's forwarding fared, for Mon compte (needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let database: Pool;
  let profiles: Profiles;
  let jobOffers: JobOffers;
  let received: ReceivedOffers;
  let clock: { now: Date };
  let threshold: number;
  let marie: string;
  let paul: string;
  let daf: string;
  let captured: number;

  async function candidate(email: string): Promise<string> {
    const cookie = await signInWithMagicLink(testAuth, email);
    return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id;
  }

  async function createProfile(owner: string, targetRole: string) {
    const created = await profiles.create(owner, { masterCv, searchCriteria: { targetRole, locations: ["Lyon"], contractTypes: ["cdi"] } });
    if (!created.ok) throw new Error("fixture Profile refused");
    return created.profile.id;
  }

  /** A shared Job Offer that fits Marie's Profile. */
  async function offer(title: string) {
    captured++;
    const result = await jobOffers.capture(
      {
        source: { url: `https://carrieres.example.fr/${encodeURIComponent(title)}/${captured}` },
        title,
        content: `${title} (${captured}). Poste à pourvoir.`,
        employer: "Acme Industrie",
        location: "Lyon",
        contractType: "cdi",
        skills: ["IFRS", "SAP"],
      },
      "candidate",
    );
    if (!result.ok) throw new Error("fixture Job Offer refused");
    return result.jobOffer.id;
  }

  const hoursAgo = (hours: number) => new Date(clock.now.getTime() - hours * HOUR);

  /** An alert read `hoursAgo` hours ago that gave Marie these Job Offers for `profile` (null: « Non classées »). */
  const alert = (owner: string, hours: number, profile: string | null, ...jobOfferIds: string[]) =>
    seedReceivedOfferEmail(database, {
      candidateId: owner,
      senderDomain: "linkedin.com",
      receivedAt: hoursAgo(hours),
      offers: jobOfferIds.map((jobOfferId) => ({ disposition: "new" as const, jobOfferId, profileId: profile, matchScore: profile ? 100 : 45 })),
    });

  const standingOf = (owner: string) => received.standing(owner, { broadFilterThreshold: threshold });

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.auth.options.database as Pool;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateEmailIntake(database);
    await migrateEmailReadings(database);
    // A Thursday afternoon, in French winter time: the week began on Monday 2026-11-02 at 00:00, Paris time.
    clock = { now: new Date("2026-11-05T15:00:00+01:00") };
    threshold = 20;
    captured = 0;
    profiles = createProfiles(database);
    jobOffers = createJobOffers(database);
    received = createReceivedOffers(database, { now: () => clock.now });
    marie = await candidate("marie.dupont@example.fr");
    paul = await candidate("paul.martin@example.fr");
    daf = await createProfile(marie, "DAF");
  });
  afterEach(async () => {
    await testAuth.stop();
  });

  it("lists the emails ignored this week, newest first, with their reason, sender's domain and date, never another's", async () => {
    const ignored = (owner: string, hours: number, outcome: "other" | "unrecognised_sender" | "guardrail" | "failed" | "over_daily_cap" | "forwarding_confirmation", senderDomain: string) =>
      seedReceivedOfferEmail(database, { candidateId: owner, outcome, senderDomain, receivedAt: hoursAgo(hours) });
    await ignored(marie, 4 * 24, "other", "lastweek.example"); // Sunday: last week
    await ignored(marie, 3 * 24, "other", "jobijoba.com");
    await ignored(marie, 30, "unrecognised_sender", "inconnu.example");
    await ignored(marie, 20, "guardrail", "piege.example");
    await ignored(marie, 2, "failed", "cadremploi.fr");
    await ignored(marie, 1, "forwarding_confirmation", "google.com");
    await ignored(paul, 1, "other", "paul.example");
    await alert(marie, 1, daf, await offer("DAF"));

    expect((await standingOf(marie)).ignored).toEqual([
      { reason: "failed", senderDomain: "cadremploi.fr", receivedAt: hoursAgo(2) },
      { reason: "guardrail", senderDomain: "piege.example", receivedAt: hoursAgo(20) },
      { reason: "unrecognised_sender", senderDomain: "inconnu.example", receivedAt: hoursAgo(30) },
      { reason: "other", senderDomain: "jobijoba.com", receivedAt: hoursAgo(3 * 24) },
    ]);
  });

  it("says the filter is too broad from the threshold of emails a day this week, Gmail's confirmation aside", async () => {
    const emails = async (count: number, hours: number) => {
      for (let n = 0; n < count; n++) await seedReceivedOfferEmail(database, { candidateId: marie, outcome: n % 2 ? "other" : "over_daily_cap", receivedAt: hoursAgo(hours) });
    };
    threshold = 3;
    await emails(5, 4 * 24); // Sunday: last week
    await emails(2, 2 * 24);
    await seedReceivedOfferEmail(database, { candidateId: marie, outcome: "forwarding_confirmation", senderDomain: "google.com", receivedAt: hoursAgo(2 * 24) });
    expect((await standingOf(marie)).tooBroad).toBeNull();

    await emails(3, 3 * 24); // Monday
    expect((await standingOf(marie)).tooBroad).toEqual({ day: "2026-11-02", count: 3 });
    await emails(4, 1); // Thursday
    expect((await standingOf(marie)).tooBroad).toEqual({ day: "2026-11-05", count: 4 });
    expect((await standingOf(paul)).tooBroad).toBeNull();
  });

  it("gives Mon compte › Réception par email only the emails ignored and « Filtre trop large », none of the Job Offers (ADR-0124)", async () => {
    threshold = 1;
    await alert(marie, 1, daf, await offer("DAF"));
    await seedReceivedOfferEmail(database, { candidateId: marie, outcome: "unrecognised_sender", senderDomain: "inconnu.example", receivedAt: hoursAgo(1) });

    expect(await standingOf(marie)).toEqual({
      ignored: [{ reason: "unrecognised_sender", senderDomain: "inconnu.example", receivedAt: hoursAgo(1) }],
      tooBroad: { day: "2026-11-05", count: 2 },
    });
    // The Job Offers themselves are the Boîte de réception's, under « Email » (#1234): nothing here lists them.
    expect(Object.keys(received).sort()).toEqual(["givenTo", "standing"]);
  });
});
