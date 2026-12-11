import type { MasterCvContent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApplications, migrateApplications } from "@/applications";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "@/auth/test-support";
import { isTrustedOrigin } from "@/auth/trusted-origin";
import { createJobOffers, migrateJobOffers, type JobOffers } from "@/job-offers";
import { createOfferBox, migrateOfferBox, recordArrivals } from "@/offer-box";
import { createProfiles, migrateProfiles, type Profiles } from "@/profiles";

/**
 * The Capture's API (`POST /api/job-offers`) at a Job board alias (ADR-0136, #1319): the job board's page of a posting an
 * Employer lookup found at its employer gives that Job Offer, never a second one, and says when it is already in the
 * Candidate's Boîte de réception. Companies, postings and links invented.
 */

const WEB = "https://app.jobbbox.example";
const EXTENSION = "chrome-extension://jobbboxextensionid";

const handled = vi.hoisted(() => ({ candidate: null as { id: string; interfaceLanguage: string } | null, modules: {} as Record<string, unknown> }));
vi.mock("next/headers", () => ({
  headers: async () => {
    throw new Error("outside a request");
  },
}));
vi.mock("@/auth/server", () => ({
  getAuth: () => ({ options: { baseURL: `${WEB}/` } }),
  getCurrentCandidate: async () => handled.candidate,
  isFromTrustedOrigin: (request: Request) => isTrustedOrigin(request.headers, [WEB, EXTENSION]),
}));
vi.mock("@/job-offers/server", () => ({ getJobOffers: () => handled.modules.jobOffers }));
vi.mock("@/offer-box/server", () => ({ getOfferBox: () => handled.modules.offerBox }));

const captureRoute = await import("./route");

const masterCv: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Contrôleuse de gestion",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [{ title: "Contrôleuse de gestion", employer: "Société Exemple Services", location: "Lyon", period: "2015 – 2024", description: "Contrôle de gestion industriel." }],
  education: [],
  skills: ["SAP"],
  languages: [],
};

const BOARD = "https://www.linkedin.com/jobs/view/4099000001/";
/** The posting as its employer publishes it, which an Employer lookup found for an alert. */
const atEmployer = {
  source: { url: "https://carrieres.exemple-industrie.test/offres/7001-controleur-de-gestion" },
  title: "Contrôleur de gestion industriel H/F",
  content: "Société Exemple Industrie recrute son contrôleur de gestion industriel à Lyon. Texte lu chez l'employeur.",
  employer: "Société Exemple Industrie",
  location: "Lyon (69)",
};
/** What the extension captures of the job board's page of the same posting. */
const onBoard = { source: { url: `${BOARD}?trk=public_jobs_topcard` }, title: "Contrôleur de gestion industriel", content: "Le texte du job board, autour de l'annonce." };

describe.skipIf(!connectionString)("the Capture's API at a Job board alias (ADR-0136, #1319; needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let database: Pool;
  let jobOffers: JobOffers;
  let profiles: Profiles;
  let marie: { id: string; interfaceLanguage: string };
  let found: string;

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.database;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateOfferBox(database);
    jobOffers = createJobOffers(database);
    profiles = createProfiles(database);
    handled.modules = { jobOffers, offerBox: createOfferBox(database, { profiles, jobOffers }) };
    const cookie = await signInWithMagicLink(testAuth, "marie.dupont@example.fr");
    marie = { id: (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id, interfaceLanguage: "fr" };
    handled.candidate = marie;
    // An alert's offer found at its employer's, as Email intake leaves it: the job board's link is its alias.
    const captured = await jobOffers.capture(atEmployer);
    if (!captured.ok) throw new Error("fixture refused");
    found = captured.jobOffer.id;
    await jobOffers.keepJobBoardAlias(found, BOARD, "employer");
  }, 60_000);
  afterEach(async () => {
    await testAuth.stop();
  }, 60_000);

  const capture = async (body: unknown) => {
    const response = await captureRoute.POST(new Request(`${WEB}/api/job-offers`, { method: "POST", headers: { "content-type": "application/json", origin: EXTENSION }, body: JSON.stringify(body) }));
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  const jobOfferCount = async () => (await database.query("SELECT 1 FROM job_offer")).rowCount;

  it("gives the Job Offer found at the employer's, creates none, and keeps the text read there", async () => {
    await recordArrivals(database, { candidateId: marie.id, profileId: null, source: "email", at: new Date(), jobOfferIds: [found] });

    const { status, body } = await capture(onBoard);

    expect(status).toBe(200);
    expect(body).toMatchObject({ id: found, title: atEmployer.title, content: atEmployer.content, source: { url: atEmployer.source.url }, inOfferBox: true });
    expect(await jobOfferCount()).toBe(1);
  });

  it("says nothing of the Boîte de réception when the Job Offer is not in the Candidate's, nor for a Guest", async () => {
    const asCandidate = await capture(onBoard);
    handled.candidate = null;
    const asGuest = await capture(onBoard);

    expect(asCandidate.body).toMatchObject({ id: found });
    expect(asCandidate.body).not.toHaveProperty("inOfferBox");
    expect(asGuest.body).toMatchObject({ id: found });
    expect(asGuest.body).not.toHaveProperty("inOfferBox");
    expect(await jobOfferCount()).toBe(1);
  });

  it("an « À capturer » link that is no alias keeps its behaviour: the Capture creates its Job Offer", async () => {
    const { status, body } = await capture({ ...onBoard, source: { url: "https://www.linkedin.com/jobs/view/4099000002/" } });

    expect(status).toBe(200);
    expect(body.id).not.toBe(found);
    expect(await jobOfferCount()).toBe(2);
  });

  it("once followed from the extension, it is « déjà dans votre Boîte » too, « Suivie »", async () => {
    const created = await profiles.create(marie.id, { masterCv, searchCriteria: { targetRole: "Contrôleur de gestion", locations: ["Lyon"], contractTypes: ["cdi"] } });
    if (!created.ok) throw new Error("fixture Profile refused");
    const saved = await createApplications(database, { jobOffers, profiles }).save(marie.id, { jobOfferId: found, profileId: created.profile.id }, { extension: { candidateId: marie.id, extensionVersion: null } });
    if (!saved.ok) throw new Error("fixture Application refused");

    const { body } = await capture(onBoard);

    expect(body).toMatchObject({ id: found, inOfferBox: true });
  });
});
