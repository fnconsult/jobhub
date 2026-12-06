import { BUILT_IN_JOB_SITES, jobSitePatternHost } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createThrowawayDatabase, type ThrowawayDatabase } from "../test-support/throwaway-database";
import { createCompanyStore, migrateCompanies } from "./companies";
import { companyDomainSql, createOfficialDomains, DOMAIN_SOURCES, officialDomainIn, replacesDomain } from "./official-domains";

const connectionString = process.env.DATABASE_URL;

describe("the Official domain an address gives a company (ADR-0126 point 4, #1263)", () => {
  it("is its host as a logo is kept under: lower case, without its www.", () => {
    expect(officialDomainIn("https://www.Acme.fr/carrieres")).toBe("acme.fr");
    expect(officialDomainIn("https://recrutement.acme-industrie.fr")).toBe("recrutement.acme-industrie.fr");
    expect(officialDomainIn("acme.fr")).toBe("acme.fr");
  });

  it("is none on a job board or an ATS platform: the page is the company's, the domain the platform's", () => {
    for (const url of [
      "https://boards.greenhouse.io/acme",
      "https://job-boards.eu.greenhouse.io/acme",
      "https://jobs.lever.co/acme",
      "https://jobs.ashbyhq.com/acme",
      "https://www.welcometothejungle.com/fr/companies/acme",
      "https://acme.teamtailor.com/jobs",
      "https://acme.wd3.myworkdayjobs.com/fr-FR/careers",
      "https://jobs.workable.com/company/xyz/jobs-at-acme",
      "https://apply.workable.com/acme",
      "https://acme.recruitee.com",
      "https://www.linkedin.com/company/acme",
      "https://fr.indeed.com/cmp/Acme",
      "https://www.francetravail.fr/",
      "https://candidat.francetravail.fr/offres/recherche/detail/123",
      "https://www.apec.fr/recruteur/acme",
      "https://acme.jobs.personio.de",
      "https://acme.bamboohr.com/careers",
      "https://careers.smartrecruiters.com/Acme",
    ])
      expect(officialDomainIn(url), url).toBeNull();
  });

  it("counts every built-in Job Site of the extension as a job board", () => {
    for (const pattern of BUILT_IN_JOB_SITES) {
      const host = jobSitePatternHost(pattern).replace(/^\*\./, "acme.");
      expect(officialDomainIn(`https://${host}/`), pattern).toBeNull();
    }
  });

  it("is none for what can have no logo: an IP address, a sending platform, Jobbbox, not an address", () => {
    for (const url of ["https://192.168.1.10/", "https://em12.sendgrid.net", "https://app.jobbbox.fr", "pas un site", ""]) expect(officialDomainIn(url), url).toBeNull();
  });
});

describe("which source's domain a company keeps", () => {
  it("is the most reliable: an Administrator's, then its dossier's website, its Careers site, a job board's feed", () => {
    expect(DOMAIN_SOURCES).toEqual(["feed", "careers_site", "dossier", "admin"]);
    expect(replacesDomain(null, "feed")).toBe(true);
    expect(replacesDomain("feed", "careers_site")).toBe(true);
    expect(replacesDomain("careers_site", "dossier")).toBe(true);
    expect(replacesDomain("dossier", "admin")).toBe(true);
    expect(replacesDomain("admin", "dossier")).toBe(false);
    expect(replacesDomain("dossier", "careers_site")).toBe(false);
    expect(replacesDomain("careers_site", "feed")).toBe(false);
  });

  it("takes the newer word of the same source", () => {
    for (const source of DOMAIN_SOURCES) expect(replacesDomain(source, source), source).toBe(true);
  });
});

describe.skipIf(!connectionString)("a company's Official domain, kept (needs Postgres: DATABASE_URL)", () => {
  let throwaway: ThrowawayDatabase;
  let database: Pool;
  let queued: string[];

  const domains = () => createOfficialDomains(database, { enqueue: async (domain) => void queued.push(domain) });
  const kept = async (key: string) => (await database.query("SELECT domain, domain_source FROM company WHERE company_key = $1", [key])).rows[0] ?? null;

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_official_domains");
    database = throwaway.pool;
    await migrateCompanies(database);
    await migrateCompanies(database);
    // The Applications' links a merge moves (the Company Dossiers' own table, migrated after the Applications').
    await database.query("CREATE TABLE company_dossier (application_id uuid PRIMARY KEY, company_key text)");
    queued = [];
  }, 60_000);
  afterEach(async () => {
    await throwaway.drop();
  }, 60_000);

  it("keeps the domain an address gives as the company's, with its source, and queues its logo once", async () => {
    expect(await domains().keep("siren:552100554", "https://www.acme.fr/a-propos", "dossier")).toBe("acme.fr");
    expect(await domains().keep("siren:552100554", "https://acme.fr", "dossier")).toBeNull();

    expect(await kept("siren:552100554")).toEqual({ domain: "acme.fr", domain_source: "dossier" });
    expect(await domains().of("siren:552100554")).toEqual({ domain: "acme.fr", source: "dossier" });
    expect(queued).toEqual(["acme.fr"]);
  });

  it("lets a more reliable source replace a domain, never a less reliable one: admin > dossier > careers_site > feed", async () => {
    const key = "name:acme industrie";
    expect(await domains().keep(key, "https://acme-feed.fr", "feed")).toBe("acme-feed.fr");
    expect(await domains().keep(key, "https://carrieres.acme.fr", "careers_site")).toBe("carrieres.acme.fr");
    expect(await domains().keep(key, "https://other-feed.fr", "feed")).toBeNull();
    expect(await domains().keep(key, "https://acme.fr", "dossier")).toBe("acme.fr");
    expect(await domains().keep(key, "https://jobs.acme.fr", "careers_site")).toBeNull();
    expect(await domains().keep(key, "https://acme-group.com", "admin")).toBe("acme-group.com");
    expect(await domains().keep(key, "https://acme.fr", "dossier")).toBeNull();

    expect(await kept(key)).toEqual({ domain: "acme-group.com", domain_source: "admin" });
    expect(queued).toEqual(["acme-feed.fr", "carrieres.acme.fr", "acme.fr", "acme-group.com"]);
  });

  it("keeps nothing from a job board or an ATS: a Careers site on Greenhouse is not the company's domain", async () => {
    expect(await domains().keep("name:acme", "https://boards.greenhouse.io/acme", "careers_site")).toBeNull();
    expect(await domains().keep("name:acme", "https://jobs.workable.com/company/x/jobs-at-acme", "feed")).toBeNull();

    expect(await kept("name:acme")).toBeNull();
    expect(queued).toEqual([]);
  });

  it("keeps it under the SIREN a name key was merged into", async () => {
    await createCompanyStore(database).merge("name:acme industrie", "siren:552100554");

    expect(await domains().keep("name:acme industrie", "https://acme.fr", "feed")).toBe("acme.fr");

    expect(await kept("siren:552100554")).toEqual({ domain: "acme.fr", domain_source: "feed" });
    expect(await domains().of("name:acme industrie")).toEqual({ domain: "acme.fr", source: "feed" });
  });

  it("keeps the domain even when its logo cannot be queued", async () => {
    const failing = createOfficialDomains(database, {
      enqueue: async () => {
        throw new Error("queue down");
      },
    });

    expect(await failing.keep("siren:552100554", "https://acme.fr", "dossier")).toBe("acme.fr");
    expect(await kept("siren:552100554")).toEqual({ domain: "acme.fr", domain_source: "dossier" });
  });

  describe("an Administrator's word (#1264)", () => {
    let asked: { domain: string; again: boolean }[];
    const administered = () => createOfficialDomains(database, { enqueue: async (domain, options) => void asked.push({ domain, again: options?.again ?? false }) });
    beforeEach(() => {
      asked = [];
    });

    it("corrects the domain, source admin, says what it was, and queues its logo again", async () => {
      await domains().keep("siren:552100554", "https://acme-feed.fr", "feed");

      expect(await administered().setByAdministrator("siren:552100554", "https://www.Acme-Group.com/fr")).toEqual({
        ok: true,
        before: { domain: "acme-feed.fr", source: "feed" },
        after: { domain: "acme-group.com", source: "admin" },
      });

      expect(await kept("siren:552100554")).toEqual({ domain: "acme-group.com", domain_source: "admin" });
      expect(asked).toEqual([{ domain: "acme-group.com", again: true }]);
      expect(await domains().keep("siren:552100554", "https://acme.fr", "dossier")).toBeNull();
    });

    it("gives a company with none its first domain, its row made", async () => {
      expect(await administered().setByAdministrator("name:acme", "acme.fr")).toEqual({ ok: true, before: { domain: null, source: null }, after: { domain: "acme.fr", source: "admin" } });
      expect(await kept("name:acme")).toEqual({ domain: "acme.fr", domain_source: "admin" });
    });

    it("refuses what is no company's domain (a job board, an ATS, not an address), changing nothing", async () => {
      await domains().keep("siren:552100554", "https://acme.fr", "dossier");

      for (const url of ["https://jobs.lever.co/acme", "pas un site", ""]) expect(await administered().setByAdministrator("siren:552100554", url), url).toEqual({ ok: false, error: "invalid" });

      expect(await kept("siren:552100554")).toEqual({ domain: "acme.fr", domain_source: "dossier" });
      expect(asked).toEqual([]);
    });

    it("« Aucun logo »: keeps none, source admin, which no other source replaces; nothing queued", async () => {
      await domains().keep("siren:552100554", "https://acme.fr", "dossier");

      expect(await administered().setByAdministrator("siren:552100554", null)).toEqual({ ok: true, before: { domain: "acme.fr", source: "dossier" }, after: { domain: null, source: "admin" } });

      expect(await kept("siren:552100554")).toEqual({ domain: null, domain_source: "admin" });
      expect(await domains().of("siren:552100554")).toBeNull();
      for (const source of ["feed", "careers_site", "dossier"] as const) expect(await domains().keep("siren:552100554", "https://acme.fr", source), source).toBeNull();
      expect(await kept("siren:552100554")).toEqual({ domain: null, domain_source: "admin" });
      expect(asked).toEqual([]);

      // An Administrator may give it one again.
      expect(await administered().setByAdministrator("siren:552100554", "acme.fr")).toMatchObject({ ok: true, after: { domain: "acme.fr", source: "admin" } });
    });

    it("follows a name key's merge into its SIREN, both ways", async () => {
      await domains().keep("siren:552100554", "https://acme-feed.fr", "feed");
      await domains().keep("name:acme industrie", "https://acme-industrie.fr", "careers_site");
      await administered().setByAdministrator("name:acme industrie", null);

      await createCompanyStore(database).merge("name:acme industrie", "siren:552100554");

      // The Administrator's « Aucun logo » goes to the SIREN; the alias's own domain is not read through it.
      expect(await kept("siren:552100554")).toEqual({ domain: null, domain_source: "admin" });
      expect(await domains().of("name:acme industrie")).toBeNull();
      const { rows } = await database.query(`SELECT ${companyDomainSql("$1::text")} AS domain`, ["name:acme industrie"]);
      expect(rows[0].domain).toBeNull();

      // Corrected through its alias: kept under the SIREN.
      await administered().setByAdministrator("name:acme industrie", "acme.fr");
      expect(await kept("siren:552100554")).toEqual({ domain: "acme.fr", domain_source: "admin" });
    });
  });

  describe("merging a company known by name into its SIREN", () => {
    it("carries the name's domain to the SIREN when the SIREN has none, or a less reliable one", async () => {
      await domains().keep("name:acme industrie", "https://acme.fr", "dossier");
      await domains().keep("siren:552100554", "https://acme-feed.fr", "feed");

      await createCompanyStore(database).merge("name:acme industrie", "siren:552100554");

      expect(await kept("siren:552100554")).toEqual({ domain: "acme.fr", domain_source: "dossier" });
    });

    it("keeps the SIREN's domain when it is as reliable or more", async () => {
      await domains().keep("name:acme industrie", "https://acme-feed.fr", "feed");
      await domains().keep("siren:552100554", "https://acme.fr", "careers_site");
      await domains().keep("name:other", "https://other.fr", "careers_site");

      await createCompanyStore(database).merge("name:acme industrie", "siren:552100554");
      await createCompanyStore(database).merge("name:other", "siren:552100554");

      expect(await kept("siren:552100554")).toEqual({ domain: "acme.fr", domain_source: "careers_site" });
    });

    it("gives the SIREN the name's domain when it had no row yet", async () => {
      await domains().keep("name:acme industrie", "https://acme.fr", "feed");

      await createCompanyStore(database).merge("name:acme industrie", "siren:552100554");

      expect(await domains().of("siren:552100554")).toEqual({ domain: "acme.fr", source: "feed" });
    });
  });
});
