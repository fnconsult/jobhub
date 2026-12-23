import type { MasterCvContent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApplications, migrateApplications, type Applications } from "../applications";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { createProfiles, migrateProfiles } from "../profiles";
import { createOfferBox, dismissedJobOffers, migrateOfferBox, offersToHandle, type OfferBox } from "./index";
import { repairSameJobCards } from "./same-job-repair";

const masterCv: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Acheteuse",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [],
  education: [],
  skills: ["Achats"],
  languages: [],
};

const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!connectionString)("grouping the « même poste » cards already in the Offer boxes (#1385; needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let database: Pool;
  let jobOffers: JobOffers;
  let applications: Applications;
  let offerBox: OfferBox;
  let marie: string;
  let paul: string;
  let profileId: string;
  let captured = 0;
  const now = new Date("2026-12-21T10:00:00+01:00");

  /** A copy of one invented job, as `site` publishes it, or another job with `title`. */
  async function copyOn(site: string, title = "Head of Procurement H/F") {
    captured++;
    const result = await jobOffers.capture(
      { source: { url: `https://${site}/offres/${captured}` }, title, content: `${title}, ${site} (${captured}).`, employer: "Maison Verlaine", location: "Paris (75)", contractType: "cdi" },
      "candidate",
    );
    if (!result.ok) throw new Error("fixture Job Offer refused");
    return result.jobOffer.id;
  }

  /** An entry as the Offer box made them before #1385: one per Job Offer, whatever the job. */
  async function entryBefore(candidateId: string, jobOfferId: string, at: Date, source: string, decision: { state?: string; reason?: string; laterUntil?: Date } = {}) {
    const { rows } = await database.query<{ id: string }>(
      `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources, state, decided_at, dismissal_reason, later_until)
       VALUES ($1, $2, $3, $4, jsonb_build_object($5::text, to_char($4::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), $6, $7, $8, $9) RETURNING id`,
      [
        candidateId,
        jobOfferId,
        candidateId === marie ? profileId : null,
        at,
        source,
        decision.state ?? "to_handle",
        decision.state === "dismissed" ? at : null,
        decision.reason ?? null,
        decision.laterUntil ?? null,
      ],
    );
    return rows[0]!.id;
  }

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.auth.options.database as Pool;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateOfferBox(database);
    const profiles = createProfiles(database);
    jobOffers = createJobOffers(database);
    applications = createApplications(database, { jobOffers, profiles });
    offerBox = createOfferBox(database, { profiles, jobOffers, now: () => now });
    const signIn = async (email: string) => {
      const cookie = await signInWithMagicLink(testAuth, email);
      return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id as string;
    };
    marie = await signIn("marie.dupont@example.fr");
    paul = await signIn("paul.martin@example.fr");
    const created = await profiles.create(marie, { masterCv, searchCriteria: { targetRole: "Acheteuse", locations: ["Paris"], contractTypes: ["cdi"] } });
    if (!created.ok) throw new Error("fixture Profile refused");
    profileId = created.profile.id;
  });
  afterEach(async () => {
    await testAuth.stop();
  });

  it("lists the cards to group in a dry run, changing nothing", async () => {
    const [first, second] = [await copyOn("emplois-exemple.test"), await copyOn("agregateur-exemple.test")];
    const kept = await entryBefore(marie, first, new Date(now.getTime() - 2 * DAY), "job_search");
    const joining = await entryBefore(marie, second, now, "job_digest");
    await entryBefore(marie, await copyOn("emplois-exemple.test", "Head of Logistics H/F"), now, "job_search");

    const report = await repairSameJobCards(database, { apply: false });

    expect(report).toEqual({ applied: false, cards: [{ entryId: kept, joined: [joining], decision: "to_handle" }] });
    expect((await offerBox.read(marie)).entries).toHaveLength(3);
  });

  it("with --apply, makes them one card at its first Arrival: every source, every copy, the first one's Profile", async () => {
    const [first, second, third] = [await copyOn("emplois-exemple.test"), await copyOn("agregateur-exemple.test"), await copyOn("troisieme-site.test")];
    const firstAt = new Date(now.getTime() - 2 * DAY);
    const kept = await entryBefore(marie, first, firstAt, "job_search");
    await entryBefore(marie, second, now, "job_digest");
    await entryBefore(marie, third, new Date(now.getTime() - DAY), "email");

    const report = await repairSameJobCards(database, { apply: true });

    expect(report.applied).toBe(true);
    expect(report.cards).toHaveLength(1);
    const box = await offerBox.read(marie);
    expect(box.entries).toHaveLength(1);
    expect(box.entries[0]).toMatchObject({ id: kept, firstArrivalAt: firstAt, profile: { id: profileId } });
    expect(box.entries[0]!.jobOffer.id).toBe(first);
    expect(box.entries[0]!.copies.map((copy) => copy.id)).toEqual([third, second]);
    expect(box.entries[0]!.sources.map((source) => source.source)).toEqual(["job_search", "email", "job_digest"]);
    expect(await offersToHandle(database, marie, now)).toBe(1);

    // Run again, it finds nothing left to group.
    expect(await repairSameJobCards(database, { apply: true })).toEqual({ applied: true, cards: [] });
  });

  it("keeps the card's strongest decision: « Suivie », then « Écartée », then « Plus tard », then à traiter", async () => {
    const laterUntil = new Date("2026-12-28T00:00:00+01:00");
    // « Écartée » wins over « Plus tard »: both copies count as already seen.
    const [dismissed, putAway] = [await copyOn("emplois-exemple.test"), await copyOn("agregateur-exemple.test")];
    await entryBefore(marie, putAway, new Date(now.getTime() - DAY), "job_search", { state: "later", laterUntil });
    await entryBefore(marie, dismissed, now, "email", { state: "dismissed", reason: "salary" });
    // « Plus tard » wins over à traiter.
    const [handled, later] = [await copyOn("emplois-exemple.test", "Head of Logistics H/F"), await copyOn("agregateur-exemple.test", "Head of Logistics H/F")];
    await entryBefore(marie, handled, new Date(now.getTime() - DAY), "job_search");
    await entryBefore(marie, later, now, "email", { state: "later", laterUntil });
    // « Suivie » (an Application of a copy) wins over « Écartée »: the dismissal is replaced, as following one does.
    const [followed, dismissedToo] = [await copyOn("emplois-exemple.test", "Head of Audit H/F"), await copyOn("agregateur-exemple.test", "Head of Audit H/F")];
    await entryBefore(marie, dismissedToo, new Date(now.getTime() - DAY), "job_search", { state: "dismissed", reason: "location" });
    await entryBefore(marie, followed, now, "job_digest");
    await applications.save(marie, { jobOfferId: followed, profileId });

    const report = await repairSameJobCards(database, { apply: true });

    expect(report.cards.map((card) => card.decision).sort()).toEqual(["dismissed", "followed", "later"]);
    const states = Object.fromEntries((await offerBox.read(marie)).entries.map((entry) => [entry.jobOffer.title, [entry.state, entry.dismissalReason, entry.laterUntil]]));
    expect(states).toEqual({
      "Head of Procurement H/F": ["dismissed", "salary", null],
      "Head of Logistics H/F": ["later", null, laterUntil],
      "Head of Audit H/F": ["followed", null, null],
    });
    const seen = (await database.query<{ job_offer_id: string }>(dismissedJobOffers("$1"), [marie])).rows.map((row) => row.job_offer_id).sort();
    expect(seen).toEqual([dismissed, putAway].sort());
  });

  it("groups each Candidate's cards alone, never across Candidates", async () => {
    const [first, second] = [await copyOn("emplois-exemple.test"), await copyOn("agregateur-exemple.test")];
    await entryBefore(marie, first, now, "job_search");
    await entryBefore(paul, second, now, "job_search");

    expect(await repairSameJobCards(database, { apply: true })).toEqual({ applied: true, cards: [] });
    expect((await offerBox.read(marie)).entries).toHaveLength(1);
    expect((await offerBox.read(paul)).entries).toHaveLength(1);
  });
});
