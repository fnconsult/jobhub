import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { createCompanyStore, migrateCompanies } from "../company-dossiers/companies";
import { createOfficialDomains } from "../company-dossiers/official-domains";
import { migrateEntityLogos, type EnqueueOutcome } from "../entity-logos";
import { createBackOffice, migrateBackOfficeAudit, type BackOffice, type BackOfficeActor } from "./back-office";
import { createCompanyLogosBackOffice, type CompanyLogosBackOffice } from "./company-logos-back-office";

describe.skipIf(!connectionString)("an Administrator corrects a company's Official domain (#1264, ADR-0126 point 4; needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let database: Pool;
  let backOffice: BackOffice;
  let companies: CompanyLogosBackOffice;
  let asked: { domain: string; again: boolean }[];
  let answer: EnqueueOutcome;
  let claire: BackOfficeActor;

  const domains = () => createOfficialDomains(database);

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.database;
    await migrateCompanies(database);
    await migrateEntityLogos(database);
    await migrateBackOfficeAudit(database);
    // The Applications' links a merge moves (the Company Dossiers' own table).
    await database.query("CREATE TABLE IF NOT EXISTS company_dossier (application_id uuid PRIMARY KEY, company_key text)");
    const unused = async () => {
      throw new Error("not used here");
    };
    backOffice = createBackOffice(database, {
      billing: { setPlanQuotas: unused, resetWeeklyUsage: unused, createPlan: unused, updatePlan: unused, movePlan: unused, checkStripeProduct: unused, plans: unused, createCoupon: unused, deactivateCoupon: unused, reactivateCoupon: unused },
      humanCoaches: { add: unused, retire: unused },
    });
    asked = [];
    answer = "queued";
    companies = createCompanyLogosBackOffice(database, {
      backOffice,
      logos: {
        enqueue: async (domain, options) => {
          asked.push({ domain, again: options?.again ?? false });
          return answer;
        },
      },
    });
    const cookie = await signInWithMagicLink(testAuth, "claire@jobbbox.fr");
    const { user } = await (await testAuth.request("/api/auth/get-session", { cookie })).json();
    claire = { id: user.id, email: user.email };
    // Two companies: one known by its SIREN with a feed's domain and a stored logo, one by its name with none.
    await database.query("INSERT INTO company (company_key, siren, name) VALUES ('siren:552100554', '552100554', 'Acme Industrie'), ('name:atelier exemple', NULL, 'Atelier Exemple')");
    await domains().keep("siren:552100554", "https://acme-feed.example", "feed");
    await database.query("INSERT INTO entity_logo (domain, status, png_64, png_128, source, source_url, fetched_at) VALUES ('acme-feed.example', 'ok', '\\x00', '\\x00', 'site', 'https://acme-feed.example/favicon.ico', now())");
    // A name merged into its SIREN is no company of its own.
    await createCompanyStore(database).merge("name:acme industrie", "siren:552100554");
  }, 60_000);
  afterEach(async () => {
    await testAuth.stop();
  }, 60_000);

  const entries = async () => (await backOffice.journal({ section: "company_logos" })).reverse().map(({ section, target, action, before, after }) => ({ section, target, action, before, after }));

  describe("the companies, as listed and as each one's sheet", () => {
    it("lists each company once (an alias merged into its SIREN left out), by name, with its domain, its source and its logo", async () => {
      expect(await companies.list()).toEqual([
        { key: "siren:552100554", name: "Acme Industrie", siren: "552100554", domain: "acme-feed.example", source: "feed", logo: "ok" },
        { key: "name:atelier exemple", name: "Atelier Exemple", siren: null, domain: null, source: null, logo: null },
      ]);
      expect((await companies.list({ name: "atel" })).map((company) => company.key)).toEqual(["name:atelier exemple"]);
      expect((await companies.list({ name: "552100554" })).map((company) => company.key)).toEqual(["siren:552100554"]);
      expect(await companies.list({ name: "inconnue" })).toEqual([]);
    });

    it("reads one company's sheet, its merged name's key leading to it, with what its logo's last fetch gave", async () => {
      const sheet = await companies.company("name:acme industrie");
      expect(sheet).toMatchObject({
        key: "siren:552100554",
        name: "Acme Industrie",
        domain: "acme-feed.example",
        source: "feed",
        logo: { status: "ok", source: "site", sourceUrl: "https://acme-feed.example/favicon.ico", failedAt: null },
      });
      expect(sheet?.logo?.fetchedAt).toBeInstanceOf(Date);
      expect(await companies.company("name:atelier exemple")).toMatchObject({ domain: null, source: null, logo: null });
      expect(await companies.company("name:inconnue")).toBeNull();
    });

    it("says where its logo came from: its site, or Logo.dev, the fallback (#1277)", async () => {
      await database.query("UPDATE entity_logo SET source = 'logo_dev', source_url = 'https://api.logo.dev/v2/brands/logo?domain=acme-feed.example' WHERE domain = 'acme-feed.example'");
      expect((await companies.company("siren:552100554"))?.logo).toMatchObject({ status: "ok", source: "logo_dev" });
    });
  });

  it("« Modifier le domaine »: keeps it, source admin, queues its logo's fetch again, and the Back Office Audit records it", async () => {
    expect(await companies.correctDomain(claire, "siren:552100554", "  https://www.acme-group.example/fr ")).toEqual({ ok: true, domain: "acme-group.example" });

    expect(await domains().of("siren:552100554")).toEqual({ domain: "acme-group.example", source: "admin" });
    expect(asked).toEqual([{ domain: "acme-group.example", again: true }]);
    expect(await entries()).toEqual([
      {
        section: "company_logos",
        target: "Acme Industrie (siren:552100554)",
        action: "updated",
        before: { domain: "acme-feed.example", source: "feed" },
        after: { domain: "acme-group.example", source: "admin" },
      },
    ]);
    expect((await backOffice.journal({ section: "company_logos" }))[0]?.actor).toEqual({ candidateId: claire.id, email: "claire@jobbbox.fr" });
    // No less reliable source replaces it.
    expect(await domains().keep("siren:552100554", "https://acme.example", "dossier")).toBeNull();
  });

  it("refuses a domain that is no company's, an unknown company, or what is not text, recording nothing", async () => {
    expect(await companies.correctDomain(claire, "siren:552100554", "https://jobs.lever.co/acme")).toEqual({ ok: false, error: "invalid" });
    expect(await companies.correctDomain(claire, "siren:552100554", 42)).toEqual({ ok: false, error: "invalid" });
    expect(await companies.correctDomain(claire, "siren:552100554", "a".repeat(300) + ".fr")).toEqual({ ok: false, error: "invalid" });
    expect(await companies.correctDomain(claire, "name:inconnue", "acme.example")).toEqual({ ok: false, error: "not_found" });
    expect(await companies.noLogo(claire, "name:inconnue")).toEqual({ ok: false, error: "not_found" });
    expect(await companies.refetch(claire, "name:inconnue")).toEqual({ ok: false, error: "not_found" });

    expect(await domains().of("siren:552100554")).toEqual({ domain: "acme-feed.example", source: "feed" });
    expect(await entries()).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("« Aucun logo »: no domain, source admin, its Monogram kept; recorded; nothing queued", async () => {
    expect(await companies.noLogo(claire, "siren:552100554")).toEqual({ ok: true });

    expect(await companies.company("siren:552100554")).toMatchObject({ domain: null, source: "admin", logo: null });
    expect(await domains().keep("siren:552100554", "https://acme.example", "dossier")).toBeNull();
    expect(asked).toEqual([]);
    expect(await entries()).toEqual([
      { section: "company_logos", target: "Acme Industrie (siren:552100554)", action: "updated", before: { domain: "acme-feed.example", source: "feed" }, after: { domain: null, source: "admin" } },
    ]);
  });

  it("« Récupérer à nouveau »: queues its logo's fetch again, recorded; one already queued is said so, recording nothing; none without a domain", async () => {
    expect(await companies.refetch(claire, "siren:552100554")).toEqual({ ok: true, outcome: "queued" });
    answer = "not_due";
    expect(await companies.refetch(claire, "siren:552100554")).toEqual({ ok: true, outcome: "not_due" });
    expect(await companies.refetch(claire, "name:atelier exemple")).toEqual({ ok: false, error: "no_domain" });

    expect(asked).toEqual([
      { domain: "acme-feed.example", again: true },
      { domain: "acme-feed.example", again: true },
    ]);
    expect(await entries()).toEqual([{ section: "company_logos", target: "Acme Industrie (siren:552100554)", action: "fetched_again", before: null, after: { domain: "acme-feed.example" } }]);
  });
});
