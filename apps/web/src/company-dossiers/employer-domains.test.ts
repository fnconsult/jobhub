import type { MasterCvContent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApplications, migrateApplications } from "../applications";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { createProfiles, migrateProfiles } from "../profiles";
import { createThrowawayDatabase, type ThrowawayDatabase } from "../test-support/throwaway-database";
import { createCompanyStore } from "./companies";
import { employerDomainsReader, withEmployerDomains, withListedEmployerDomains } from "./employer-domains";
import { migrateCompanyDossiers } from "./index";
import { createOfficialDomains } from "./official-domains";

const connectionString = process.env.DATABASE_URL;

const masterCv: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [],
  education: [],
  skills: [],
  languages: [],
};

/** A made-up posting at a made-up employer. */
const posting = (employer: string | undefined, text: string) => ({
  source: { url: `https://candidat.francetravail.fr/offres/recherche/detail/${encodeURIComponent(text)}` },
  title: "Directeur administratif et financier H/F",
  content: `Poste de DAF ${text}.`,
  ...(employer && { employer }),
});

describe.skipIf(!connectionString)("a Job Offer's employer's domain, read (ADR-0126, #1263; needs Postgres: DATABASE_URL)", () => {
  let throwaway: ThrowawayDatabase;
  let database: Pool;
  let queued: string[];
  let domains: ReturnType<typeof createOfficialDomains>;
  let jobOffers: JobOffers;

  /** Saves the Job Offer as an Application of the Candidate, its Company Dossier linked to the company `companyKey`. */
  async function applicationAt(candidateId: string, jobOfferId: string, companyKey: string) {
    await database.query("INSERT INTO candidate (id) VALUES ($1) ON CONFLICT DO NOTHING", [candidateId]);
    const profile = await createProfiles(database).create(candidateId, { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } });
    if (!profile.ok) throw new Error("fixture Profile refused");
    const saved = await createApplications(database, { jobOffers, profiles: createProfiles(database) }).save(candidateId, { jobOfferId, profileId: profile.profile.id });
    if (!saved.ok) throw new Error("fixture Application refused");
    await database.query("INSERT INTO company_dossier (application_id, confirmed_employer, company_key) VALUES ($1, 'Acme Industrie', $2)", [saved.application.id, companyKey]);
    return saved.application.id;
  }

  async function captured(input: ReturnType<typeof posting>, employerUrl?: string) {
    const result = await jobOffers.capture(input, "candidate", employerUrl ? { employerUrl } : {});
    if (!result.ok) throw new Error("fixture Job Offer refused");
    return result.jobOffer;
  }

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_employer_domains");
    database = throwaway.pool;
    // The candidate table as far as Profiles need it.
    await database.query("CREATE TABLE IF NOT EXISTS candidate (id text PRIMARY KEY)");
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateCompanyDossiers(database);
    queued = [];
    domains = createOfficialDomains(database, { enqueue: async (domain) => void queued.push(domain) });
    jobOffers = withEmployerDomains(createJobOffers(database), database, domains);
  }, 60_000);
  afterEach(async () => {
    await throwaway.drop();
  }, 60_000);

  it("is the domain of the company its employer names (the same name key), its merge into its SIREN followed", async () => {
    const offer = await captured(posting("ACME Industrie SAS", "a"));
    await domains.keep("name:acme industrie", "https://acme-industrie.fr", "careers_site");
    expect(await jobOffers.get(offer.id)).toMatchObject({ employer: "ACME Industrie SAS", employerDomain: "acme-industrie.fr" });

    await createCompanyStore(database).merge("name:acme industrie", "siren:552100554");
    await domains.keep("siren:552100554", "https://www.acme.fr", "dossier");

    expect(await jobOffers.get(offer.id)).toMatchObject({ employerDomain: "acme.fr" });
  });

  it("is, for the Candidate whose Application is linked to a company (their confirmed employer), that company's", async () => {
    const offer = await captured(posting("Cabinet Recrut", "b"));
    await domains.keep("name:cabinet recrut", "https://cabinet-recrut.fr", "dossier");
    await domains.keep("siren:552100554", "https://acme.fr", "dossier");
    await applicationAt("candidate-1", offer.id, "siren:552100554");

    expect(await jobOffers.get(offer.id, "candidate-1")).toMatchObject({ employerDomain: "acme.fr" });
    expect(await jobOffers.get(offer.id, "candidate-2")).toMatchObject({ employerDomain: "cabinet-recrut.fr" });
    expect(await jobOffers.get(offer.id)).toMatchObject({ employerDomain: "cabinet-recrut.fr" });
  });

  it("is the domain its job board's feed gave when no company gives one", async () => {
    const offer = await captured(posting(undefined, "c"), "https://www.negoce-sud.example");

    expect(await jobOffers.get(offer.id)).toMatchObject({ employerDomain: "negoce-sud.example" });
  });

  it("is none when neither a company nor its feed gives one", async () => {
    const offer = await captured(posting("Inconnue SARL", "d"), "https://www.linkedin.com/company/inconnue");

    expect(await jobOffers.get(offer.id)).toMatchObject({ employerDomain: null });
    expect(await jobOffers.get("00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("is none once an Administrator said « Aucun logo » for its company, its feed's domain no longer read (#1264)", async () => {
    const named = await captured(posting("Acme Industrie", "n1"), "https://acme-feed.example");
    const linked = await captured(posting("Cabinet Recrut", "n2"), "https://cabinet-feed.example");
    await applicationAt("candidate-1", linked.id, "siren:552100554");
    expect(await jobOffers.get(named.id)).toMatchObject({ employerDomain: "acme-feed.example" });
    expect(await jobOffers.get(linked.id, "candidate-1")).toMatchObject({ employerDomain: "cabinet-feed.example" });

    await domains.setByAdministrator("name:acme industrie", null);
    await domains.setByAdministrator("siren:552100554", null);

    expect(await jobOffers.get(named.id)).toMatchObject({ employerDomain: null });
    expect(await jobOffers.get(linked.id, "candidate-1")).toMatchObject({ employerDomain: null });
    // Another Candidate's reading of the second goes by its employer's name, which said nothing: its feed's domain.
    expect(await jobOffers.get(linked.id, "candidate-2")).toMatchObject({ employerDomain: "cabinet-feed.example" });
  });

  it("is given to each Application its Candidate lists, in one read, as `get` gives it", async () => {
    const linked = await captured(posting("Cabinet Recrut", "l1"));
    const named = await captured(posting("Acme Industrie", "l2"));
    const fed = await captured(posting(undefined, "l3"), "https://negoce-sud.example");
    await domains.keep("siren:552100554", "https://acme.fr", "dossier");
    await domains.keep("name:acme industrie", "https://acme-industrie.fr", "dossier");
    await applicationAt("candidate-1", linked.id, "siren:552100554");
    const applications = createApplications(database, { jobOffers, profiles: createProfiles(database) });
    const profileId = (await applications.list("candidate-1"))[0]!.profile.id;
    for (const offer of [named, fed]) await applications.save("candidate-1", { jobOfferId: offer.id, profileId });

    const listed = await withListedEmployerDomains(applications, database).list("candidate-1");

    const byOffer = new Map(listed.map((application) => [application.jobOffer.id, application.jobOffer.employerDomain]));
    expect(byOffer).toEqual(new Map([[linked.id, "acme.fr"], [named.id, "acme-industrie.fr"], [fed.id, "negoce-sud.example"]]));
    for (const offer of [linked, named, fed]) expect((await jobOffers.get(offer.id, "candidate-1"))!.employerDomain).toBe(byOffer.get(offer.id));
  });

  it("is read for several Job Offers at once, as a Candidate reads them, for the pages that hold their own rows (the Agenda, the AI Coach's cards, #1265)", async () => {
    const linked = await captured(posting("Cabinet Recrut", "r1"));
    const named = await captured(posting("Acme Industrie", "r2"));
    await domains.keep("siren:552100554", "https://acme.fr", "dossier");
    await domains.keep("name:acme industrie", "https://acme-industrie.fr", "dossier");
    await applicationAt("candidate-1", linked.id, "siren:552100554");
    const read = employerDomainsReader(database);

    const offers = [linked, named, { id: "00000000-0000-0000-0000-000000000000", employer: "Inconnue" }];
    expect(await read("candidate-1", offers)).toEqual(new Map([[linked.id, "acme.fr"], [named.id, "acme-industrie.fr"]]));
    expect((await read("candidate-2", offers)).get(linked.id)).toBeNull();
    expect(await read("candidate-1", [])).toEqual(new Map());
  });

  describe("a domain a job board's feed gives", () => {
    it("becomes its employer's company's, with its logo queued, so another of its Job Offers reads it too", async () => {
      const fed = await captured(posting("Acme Industrie", "e"), "https://www.acme-industrie.example");
      const other = await captured(posting("ACME INDUSTRIE", "f"));

      expect(await domains.of("name:acme industrie")).toEqual({ domain: "acme-industrie.example", source: "feed" });
      expect(queued).toEqual(["acme-industrie.example"]);
      expect(fed).toMatchObject({ employerDomain: "acme-industrie.example" });
      expect(await jobOffers.get(other.id)).toMatchObject({ employerDomain: "acme-industrie.example" });
    });

    it("never replaces its company's domain from a more reliable source", async () => {
      await domains.keep("name:acme industrie", "https://acme.fr", "dossier");

      const fed = await captured(posting("Acme Industrie", "g"), "https://acme-feed.example");

      expect(await domains.of("name:acme industrie")).toEqual({ domain: "acme.fr", source: "dossier" });
      expect(await jobOffers.get(fed.id)).toMatchObject({ employerDomain: "acme.fr" });
      expect(queued).toEqual(["acme.fr"]);
    });

    it("has its logo queued for a Job Offer that names no employer", async () => {
      await captured(posting(undefined, "h"), "https://negoce-sud.example");

      expect(queued).toEqual(["negoce-sud.example"]);
    });
  });
});
