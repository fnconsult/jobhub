import { expect, test, type Page } from "@playwright/test";
import { applicationResponseSchema, applicationsResponseSchema, companyDossierResponseSchema, jobOfferLineSchema, offerBoxResponseSchema } from "@jobhub/shared/reads";
import pg from "pg";
import { signInWithMagicLink } from "./support/candidate";
import { newAddress } from "./support/mailbox";

// Issue #1263 (ADR-0126 point 4): the Official domain of the companies and of the Job Offers, as seen from the web app's
// public entry point, its HTTP API (the one the web, the app and the extension read): `domain` / `domain_source` on the
// shared `company` (ADR-0122), `employerDomain` beside the employer's name in the reads of a Job Offer, an Offer box
// entry, an Application (the list and the one), a Target Company and a Company Dossier, the logo queued for each new
// domain, the Data export unchanged, no Candidate in `company`. Sources set from the web app: the website of the Company
// Dossier (`dossier`); the feed's company URL (`feed`) and the Careers site (`careers_site`) are the worker's, in
// e2e/job-discovery-official-domain.spec.ts, and an Administrator's (`admin`) has no screen yet: its rows are written in
// the database. The company register and the web search behind a dossier are faked in the web server
// (e2e/support/fake-company-sources.mjs): « Atlantis Labs » has a web dossier whose website is atlantis-labs.example,
// « Sans Chiffres » is the register's company of SIREN 552100555.
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;
const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const masterCv = {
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

const database = new pg.Pool({ connectionString: databaseUrl, max: 2 });
test.afterAll(async () => {
  await database.end();
});

// Building a dossier calls the (faked) register and web search: allow it more than the default when the machine is busy.
test.describe.configure({ mode: "serial", timeout: 120_000 });

interface Signed {
  page: Page;
  candidateId: string;
  profileId: string;
}

async function signedIn(page: Page, label: string): Promise<Signed> {
  await signInWithMagicLink(page, newAddress(label));
  const candidateId = (await (await page.request.get("/api/auth/get-session")).json()).user.id as string;
  const profile = await page.request.post("/api/profiles", { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"] } } });
  expect(profile.status(), await profile.text()).toBe(201);
  return { page, candidateId, profileId: (await profile.json()).id };
}

/** A Job Offer at `employer`, a new one each time, and the Candidate's Application for it. */
async function apply({ page, profileId }: Signed, employer: string) {
  const offer = await page.request.post("/api/job-offers", {
    headers: { origin },
    data: { title: "DAF H/F", content: `(réf. ${unique()}) Poste de DAF chez ${employer}.`, employer, location: "Lyon" },
  });
  expect(offer.status(), await offer.text()).toBe(200);
  const jobOfferId = (await offer.json()).id as string;
  const application = await page.request.post("/api/applications", { headers: { origin }, data: { jobOfferId, profileId } });
  expect(application.ok(), await application.text()).toBe(true);
  return { jobOfferId, applicationId: (await application.json()).id as string };
}

/**
 * Builds the Company Dossier of the Application, as « Constituer le dossier » does, then reads it as the app does
 * (GET, parsed with the shared type): its status and its Official domain.
 */
async function buildDossier(page: Page, applicationId: string) {
  const built = await page.request.post(`/api/applications/${applicationId}/company-dossier`, { headers: { origin } });
  expect(built.status(), await built.text()).toBe(200);
  const read = await page.request.get(`/api/applications/${applicationId}/company-dossier`);
  expect(read.status()).toBe(200);
  const state = companyDossierResponseSchema.parse(await read.json());
  return { status: state.status, domain: state.status === "built" ? state.domain : null };
}

/** The employer's domain, in every read of the Job Offer and of its Application. */
async function employerDomains(page: Page, ids: { jobOfferId: string; applicationId: string }) {
  const offer = await page.request.get(`/api/job-offers/${ids.jobOfferId}`);
  expect(offer.status()).toBe(200);
  const application = applicationResponseSchema.parse(await (await page.request.get(`/api/applications/${ids.applicationId}`)).json());
  const list = applicationsResponseSchema.parse(await (await page.request.get("/api/applications")).json());
  return {
    jobOffer: (await offer.json()).employerDomain as string | null | undefined,
    application: application.jobOffer.employerDomain,
    list: list.applications.find((row) => row.id === ids.applicationId)?.employerDomain,
  };
}

/** The same domain on each of the three reads. */
const everywhere = (domain: string | null) => ({ jobOffer: domain, application: domain, list: domain });

async function companyRow(key: string) {
  return (await database.query<{ domain: string | null; domain_source: string | null; merged_into: string | null }>("SELECT domain, domain_source, merged_into FROM company WHERE company_key = $1", [key])).rows[0];
}

/** A company kept as a source gave it. */
async function keepCompany(key: string, domain: string | null, source: string | null) {
  await database.query(
    `INSERT INTO company (company_key, siren, name, domain, domain_source) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (company_key) DO UPDATE SET domain = EXCLUDED.domain, domain_source = EXCLUDED.domain_source, merged_into = NULL`,
    [key, /^siren:(\d{9})$/.exec(key)?.[1] ?? null, key.replace(/^(name|siren):/, ""), domain, source],
  );
}

/**
 * The logo store's claim on `domain`'s fetch (apps/web/src/entity-logos): `enqueue` writes it (`pending`, with its
 * `requested_at`) before it sends the job and takes it back when the queue refuses the job, so a claim left `pending`
 * is the trace of the one queuing. None when the domain's logo was never queued.
 */
async function logoClaim(domain: string): Promise<{ status: string; requested_at: Date | null } | null> {
  return (await database.query<{ status: string; requested_at: Date | null }>("SELECT status, requested_at FROM entity_logo WHERE domain = $1", [domain])).rows[0] ?? null;
}

/**
 * Fetch jobs queued for the worker (pg-boss) for `domain`: none when its tables do not exist yet. Not a trace of the
 * queuing on its own (#1297: read 0 in CI right after a build that queued the logo): it only shows a fetch is never
 * queued twice, nor by a read.
 */
async function queuedFetches(domain: string): Promise<number> {
  const exists = await database.query("SELECT to_regclass('pgboss.job') AS t");
  if (!exists.rows[0].t) return 0;
  return (await database.query("SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'entity-logo-fetch' AND data->>'domain' = $1", [domain])).rows[0].n;
}
async function forgetFetches(domain: string) {
  const exists = await database.query("SELECT to_regclass('pgboss.job') AS t");
  if (exists.rows[0].t) await database.query("DELETE FROM pgboss.job WHERE name = 'entity-logo-fetch' AND data->>'domain' = $1", [domain]);
  await database.query("DELETE FROM entity_logo WHERE domain = $1", [domain]);
}

/** The Job Offer in the Candidate's Offer box (a Job Offer reaches it by an Arrival, written here as the Coach Panel's does). */
async function offerBoxDomain({ page, candidateId, profileId }: Signed, jobOfferId: string) {
  await database.query(
    `INSERT INTO offer_box_entry (candidate_id, job_offer_id, profile_id, first_arrival_at, arrival_sources)
     VALUES ($1, $2, $3, now(), '{"job_offer_link":"2026-01-01T00:00:00.000Z"}'::jsonb) ON CONFLICT DO NOTHING`,
    [candidateId, jobOfferId, profileId],
  );
  const box = offerBoxResponseSchema.parse(await (await page.request.get("/api/offer-box")).json());
  const entry = box.entries.find((each) => each.jobOffer.id === jobOfferId);
  expect(entry, "the Job Offer is in the Offer box").toBeDefined();
  expect(() => jobOfferLineSchema.parse(entry!.jobOffer)).not.toThrow();
  return entry!.jobOffer.employerDomain;
}

test.describe("An employer's Official domain (#1263, ADR-0126)", () => {
  test("the company table has domain and domain_source, a source outside dossier | careers_site | feed | admin is refused, and no Candidate is in it", async () => {
    const columns = (await database.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'company' ORDER BY column_name")).rows;
    expect(columns).toEqual(expect.arrayContaining([expect.objectContaining({ column_name: "domain", data_type: "text" }), expect.objectContaining({ column_name: "domain_source", data_type: "text" })]));
    // ADR-0122: a shared company holds no Candidate's data.
    expect(columns.map((column) => column.column_name).filter((name) => /account|candidate|user|profile|email|application/.test(name))).toEqual([]);
    for (const source of ["dossier", "careers_site", "feed", "admin"]) {
      await expect(keepCompany(`name:source check ${source} ${unique()}`, "source-check.example", source)).resolves.toBeUndefined();
    }
    await expect(keepCompany(`name:source check ${unique()}`, "source-check.example", "guessed")).rejects.toThrow(/domain_source/);
    const jobOfferColumns = (await database.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'job_offer'")).rows.map((row) => row.column_name);
    expect(jobOfferColumns).toContain("employer_domain");
  });

  test("a Job Offer with no company domain and no feed domain reads employerDomain null, everywhere, and the domain is never guessed from the name", async ({ page }) => {
    const candidate = await signedIn(page, "official-domain-none");
    const ids = await apply(candidate, `Zorglub Industries ${unique()}`);

    expect(await employerDomains(page, ids)).toEqual(everywhere(null));
    expect(await offerBoxDomain(candidate, ids.jobOfferId)).toBeNull();
    const row = await database.query("SELECT employer_domain FROM job_offer WHERE id = $1", [ids.jobOfferId]);
    expect(row.rows[0].employer_domain).toBeNull();
    // A Job Offer with no employer reads null too.
    const anonymous = await page.request.post("/api/job-offers", { headers: { origin }, data: { title: "DAF H/F", content: `(réf. ${unique()}) Poste de DAF, sans employeur.`, location: "Lyon" } });
    expect(anonymous.status()).toBe(200);
    expect((await anonymous.json()).employerDomain ?? null).toBeNull();
  });

  test("a Job Offer whose feed gave a domain reads it, the attached company's domain first when it has one", async ({ page }) => {
    const candidate = await signedIn(page, "official-domain-feed");
    const employer = `Feedco ${unique()}`;
    const ids = await apply(candidate, employer);
    const fed = `feed-${unique()}.example`;
    await database.query("UPDATE job_offer SET employer_domain = $2 WHERE id = $1", [ids.jobOfferId, fed]);

    // The feed's domain, the company having none.
    expect(await employerDomains(page, ids)).toEqual(everywhere(fed));
    expect(await offerBoxDomain(candidate, ids.jobOfferId)).toBe(fed);

    // The company the employer's name is matched to, once it has a domain of its own: it comes first.
    const own = `company-${unique()}.example`;
    await keepCompany(`name:${employer.toLowerCase()}`, own, "feed");
    expect(await employerDomains(page, ids)).toEqual(everywhere(own));
    expect(await offerBoxDomain(candidate, ids.jobOfferId)).toBe(own);
  });

  test("the website of the Company Dossier is the company's domain (source dossier): in the dossier, the Job Offer, its Offer box entry and its Application, and its logo is queued", async ({ page }) => {
    const candidate = await signedIn(page, "official-domain-dossier");
    const employer = `Atlantis Labs ${unique()}`;
    const ids = await apply(candidate, employer);
    await forgetFetches("atlantis-labs.example");
    expect(await employerDomains(page, ids)).toEqual(everywhere(null));

    const built = await buildDossier(page, ids.applicationId);
    expect(built.status).toBe("built");
    expect(built.domain).toBe("atlantis-labs.example");

    expect(await employerDomains(page, ids)).toEqual(everywhere("atlantis-labs.example"));
    expect(await offerBoxDomain(candidate, ids.jobOfferId)).toBe("atlantis-labs.example");
    expect(await companyRow(`name:${employer.toLowerCase()}`)).toMatchObject({ domain: "atlantis-labs.example", domain_source: "dossier" });
    // The new domain's logo is queued for the worker, once (#1297): its claim, made by this build (forgotten above), is
    // waited for, and no more than one fetch job is ever queued for it.
    await expect
      .poll(() => logoClaim("atlantis-labs.example"), { message: "the build queued the logo of atlantis-labs.example" })
      .toEqual({ status: "pending", requested_at: expect.any(Date) });
    const claimed = await logoClaim("atlantis-labs.example");
    const queued = await queuedFetches("atlantis-labs.example");
    expect(queued).toBeLessThanOrEqual(1);

    // Another Candidate's Application at the same company reads it too: it is the company's, not the Candidate's.
    const other = await signedIn(await (await page.context().browser()!.newContext({ baseURL: origin })).newPage(), "official-domain-dossier-other");
    const theirs = await apply(other, employer);
    expect(await employerDomains(other.page, theirs)).toEqual(everywhere("atlantis-labs.example"));
    // Reading never queues a logo: the claim is the build's, unchanged, and no fetch job was added.
    expect(await logoClaim("atlantis-labs.example")).toEqual(claimed);
    expect(await queuedFetches("atlantis-labs.example")).toBe(queued);
    await other.page.context().close();
  });

  test("the more reliable source wins: a dossier replaces a feed's or a Careers site's domain, an Administrator's stays", async ({ page }) => {
    const candidate = await signedIn(page, "official-domain-order");

    // feed < dossier, careers_site < dossier
    for (const [word, source] of [["feed", "feed"], ["careers", "careers_site"]]) {
      const employer = `Atlantis Labs ${word} ${unique()}`;
      const ids = await apply(candidate, employer);
      await keepCompany(`name:${employer.toLowerCase()}`, `older-${unique()}.example`, source);
      expect(await employerDomains(page, ids)).not.toEqual(everywhere("atlantis-labs.example"));
      await buildDossier(page, ids.applicationId);
      expect(await companyRow(`name:${employer.toLowerCase()}`)).toMatchObject({ domain: "atlantis-labs.example", domain_source: "dossier" });
      expect(await employerDomains(page, ids)).toEqual(everywhere("atlantis-labs.example"));
    }

    // admin > dossier: the Administrator's word stays.
    const employer = `Atlantis Labs admin ${unique()}`;
    const ids = await apply(candidate, employer);
    const chosen = `admin-${unique()}.example`;
    await keepCompany(`name:${employer.toLowerCase()}`, chosen, "admin");
    const built = await buildDossier(page, ids.applicationId);
    expect(built.domain).toBe(chosen);
    expect(await companyRow(`name:${employer.toLowerCase()}`)).toMatchObject({ domain: chosen, domain_source: "admin" });
    expect(await employerDomains(page, ids)).toEqual(everywhere(chosen));
    // Building it again changes nothing, and queues no logo for a domain that did not become the company's.
    await buildDossier(page, ids.applicationId);
    expect(await companyRow(`name:${employer.toLowerCase()}`)).toMatchObject({ domain: chosen, domain_source: "admin" });
    expect(await logoClaim(chosen)).toBeNull();
    expect(await queuedFetches(chosen)).toBe(0);
  });

  test.describe("a merge of a name into its SIREN (the register finds « Sans Chiffres » as SIREN 552100555)", () => {
    const NAME = "name:sans chiffres";
    const SIREN = "siren:552100555";
    const cases: { title: string; name: [string, string] | null; siren: [string, string] | null; expected: [string, string] | null }[] = [
      { title: "the name's feed domain goes to the SIREN, which had none", name: ["from-name.example", "feed"], siren: null, expected: ["from-name.example", "feed"] },
      { title: "the name's dossier domain replaces the SIREN's feed domain", name: ["from-name.example", "dossier"], siren: ["from-siren.example", "feed"], expected: ["from-name.example", "dossier"] },
      { title: "the SIREN's admin domain stays over the name's feed domain", name: ["from-name.example", "feed"], siren: ["from-siren.example", "admin"], expected: ["from-siren.example", "admin"] },
      { title: "the name's admin domain replaces the SIREN's dossier domain", name: ["from-name.example", "admin"], siren: ["from-siren.example", "dossier"], expected: ["from-name.example", "admin"] },
      { title: "at the same reliability the SIREN keeps its own", name: ["from-name.example", "careers_site"], siren: ["from-siren.example", "careers_site"], expected: ["from-siren.example", "careers_site"] },
    ];
    for (const scenario of cases) {
      test(scenario.title, async ({ page }) => {
        // As if the two had never met: the shared companies of this suite's database are other specs' too.
        await database.query("DELETE FROM company_dossier_shared WHERE company_key = ANY($1)", [[NAME, SIREN]]);
        await database.query("UPDATE company SET merged_into = NULL, domain = NULL, domain_source = NULL WHERE company_key = ANY($1)", [[NAME, SIREN]]);
        if (scenario.name) await keepCompany(NAME, ...scenario.name);
        if (scenario.siren) await keepCompany(SIREN, ...scenario.siren);

        const candidate = await signedIn(page, "official-domain-merge");
        const ids = await apply(candidate, "Sans Chiffres");
        // Before the build the employer is the name's company.
        expect(await employerDomains(page, ids)).toEqual(everywhere(scenario.name?.[0] ?? null));
        const built = await buildDossier(page, ids.applicationId);
        expect(built.status).toBe("built");

        expect(await companyRow(NAME)).toMatchObject({ merged_into: SIREN });
        expect(await companyRow(SIREN)).toMatchObject({ domain: scenario.expected?.[0], domain_source: scenario.expected?.[1] });
        const [domain] = scenario.expected!;
        expect(built.domain).toBe(domain);
        expect(await employerDomains(page, ids)).toEqual(everywhere(domain));

        // A Target Company added by that name is the SIREN's company: it reads the same domain.
        const added = await page.request.post(`/api/profiles/${candidate.profileId}/target-companies`, { headers: { origin }, data: { name: "Sans Chiffres" } });
        expect(added.status(), await added.text()).toBe(201);
        expect((await added.json()).company).toMatchObject({ name: expect.stringMatching(/sans chiffres/i), domain });
      });
    }
  });

  test("a Target Company whose company has no domain reads domain null", async ({ page }) => {
    const candidate = await signedIn(page, "official-domain-target");
    await database.query("UPDATE company SET merged_into = NULL, domain = NULL, domain_source = NULL WHERE company_key = 'siren:552100557'");
    const added = await page.request.post(`/api/profiles/${candidate.profileId}/target-companies`, { headers: { origin }, data: { name: "552100557" } });
    expect(added.status(), await added.text()).toBe(201);
    expect((await added.json()).company).toMatchObject({ domain: null });
  });

  test("the Data export is unchanged: the employer's domain is in none of it, and the company holds nothing of the Candidate", async ({ page }) => {
    const candidate = await signedIn(page, "official-domain-export");
    const employer = `Atlantis Labs export ${unique()}`;
    const ids = await apply(candidate, employer);
    const fed = `export-feed-${unique()}.example`;
    await database.query("UPDATE job_offer SET employer_domain = $2 WHERE id = $1", [ids.jobOfferId, fed]);
    await buildDossier(page, ids.applicationId);
    expect((await employerDomains(page, ids)).jobOffer).toBe("atlantis-labs.example");
    await offerBoxDomain(candidate, ids.jobOfferId);

    const exported = await page.request.get("/api/account/export");
    expect(exported.status()).toBe(200);
    const text = await exported.text();
    expect(text).not.toContain("employerDomain");
    expect(text).not.toContain("employer_domain");
    expect(text).not.toContain("domain_source");
    // No field of it is a domain (the dossier's own « website » and its sources, the Candidate's Application's, were in it before).
    const pathsIn = (value: unknown, at = ""): string[] => (Array.isArray(value) ? value.flatMap((each, index) => pathsIn(each, `${at}[${index}]`)) : value && typeof value === "object" ? Object.entries(value).flatMap(([key, each]) => [`${at}.${key}`, ...pathsIn(each, `${at}.${key}`)]) : []);
    // Only what it held before: the Search Criteria's Domains (ROME) and the sites of a dossier's Provenance.
    expect(pathsIn(JSON.parse(text)).filter((path) => /domain/i.test(path))).toEqual([".profiles[0].searchCriteria.domains", ".applications[0].companyDossier.provenance.sites[0].domain"]);
    expect(text).not.toContain(fed);
    // The Application and the Offer box entry are in it, as before.
    const data = JSON.parse(text);
    expect(JSON.stringify(data.applications)).toContain(employer);
    expect(data.offerBox).toHaveLength(1);

    // ADR-0122: nothing of this Candidate was written to the shared companies.
    const key = `name:${employer.toLowerCase()}`;
    const rows = (await database.query("SELECT * FROM company WHERE company_key = $1 OR merged_into = $1", [key])).rows;
    expect(rows.length).toBeGreaterThan(0);
    const dumped = JSON.stringify([rows, (await database.query("SELECT * FROM company_dossier_shared WHERE company_key = $1", [key])).rows]);
    expect(dumped).not.toContain(candidate.candidateId);
    expect(dumped).not.toContain(candidate.profileId);
    expect(dumped).not.toContain(ids.applicationId);
    expect(dumped).not.toContain("marie.dupont@example.fr");
  });
});
