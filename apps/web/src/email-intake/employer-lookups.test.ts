import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJobOffers, migrateJobOffers, urlKey } from "../job-offers";
import { createThrowawayDatabase, type ThrowawayDatabase } from "../test-support/throwaway-database";
import { createEmployerLookups, EMPLOYER_LOOKUP_MEMORY_DAYS, migrateEmployerLookups, type EmployerLookups } from "./employer-lookups";

const connectionString = process.env.DATABASE_URL;
const DAY = 86_400_000;
/** An alert's job board link (invented). */
const LINK = "https://www.linkedin.com/jobs/view/4099000001/";

describe.skipIf(!connectionString)("the Employer lookup's memory and caps (ADR-0136; needs Postgres: DATABASE_URL)", () => {
  let throwaway: ThrowawayDatabase;
  let now: Date;
  let lookups: EmployerLookups;

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_employer_lookups");
    await throwaway.pool.query("CREATE TABLE IF NOT EXISTS candidate (id text PRIMARY KEY)");
    await throwaway.pool.query("INSERT INTO candidate (id) VALUES ('marie'), ('paul')");
    await migrateJobOffers(throwaway.pool);
    await migrateEmployerLookups(throwaway.pool);
    await migrateEmployerLookups(throwaway.pool); // safe to run twice
    now = new Date("2026-11-20T09:00:00Z");
    lookups = createEmployerLookups(throwaway.pool, { now: () => now });
  });
  afterEach(async () => {
    await throwaway.drop();
  });

  describe("remembers each job board link's outcome, of no Candidate", () => {
    it("found: the Job Offer the link is the Job board alias of, as long as it lives", async () => {
      const jobOffers = createJobOffers(throwaway.pool);
      const captured = await jobOffers.capture({ source: { url: "https://job-boards.greenhouse.io/exemple-industrie/jobs/7001" }, title: "Contrôleur de gestion industriel", content: "Poste à Lyon." });
      if (!captured.ok) throw new Error("fixture refused");
      expect(await lookups.recall(LINK)).toBeNull();

      await jobOffers.keepJobBoardAlias(captured.jobOffer.id, LINK, "employer");

      expect(await lookups.recall(`${LINK}?trackingId=abc`)).toEqual({ found: { jobOfferId: captured.jobOffer.id, foundBy: "employer" } });
      now = new Date(now.getTime() + 60 * DAY);
      expect(await lookups.recall(LINK)).toEqual({ found: { jobOfferId: captured.jobOffer.id, foundBy: "employer" } });
      await throwaway.pool.query("DELETE FROM job_offer");
      expect(await lookups.recall(LINK)).toBeNull();
    });

    it("found by a web search « title + company » (#1317) or Fantastic.jobs: how, too (#1348)", async () => {
      const jobOffers = createJobOffers(throwaway.pool);
      const captured = await jobOffers.capture({ source: { url: "https://carrieres.exemple-logistique.fr/offres/42" }, title: "Responsable d'entrepôt", content: "Poste à Lille." });
      if (!captured.ok) throw new Error("fixture refused");
      const other = "https://fr.indeed.com/viewjob?jk=0f0e0d0c0b0a0001";

      await jobOffers.keepJobBoardAlias(captured.jobOffer.id, LINK, "employer", "web_search");
      await jobOffers.keepJobBoardAlias(captured.jobOffer.id, other, "intermediary", "fantastic_jobs");

      expect(await lookups.recall(LINK)).toEqual({ found: { jobOfferId: captured.jobOffer.id, foundBy: "employer", via: "web_search" } });
      expect(await lookups.recall(other)).toEqual({ found: { jobOfferId: captured.jobOffer.id, foundBy: "intermediary", via: "fantastic_jobs" } });
    });

    it("a Job board alias kept before `via` (#1348) reads as before: found on a Careers site already known", async () => {
      // The table as #1319 made it: no `via`.
      await throwaway.pool.query("DROP TABLE job_board_alias");
      await throwaway.pool.query(
        `CREATE TABLE job_board_alias (url_key text PRIMARY KEY, url text NOT NULL, job_offer_id uuid NOT NULL REFERENCES job_offer (id) ON DELETE CASCADE,
          found_by text NOT NULL CHECK (found_by IN ('employer', 'intermediary')), created_at timestamptz NOT NULL DEFAULT now())`,
      );
      const jobOffers = createJobOffers(throwaway.pool);
      const captured = await jobOffers.capture({ source: { url: "https://job-boards.greenhouse.io/exemple-industrie/jobs/7002" }, title: "Acheteur industriel", content: "Poste à Lyon." });
      if (!captured.ok) throw new Error("fixture refused");
      // An alias as its code then kept it.
      await throwaway.pool.query(`INSERT INTO job_board_alias (url_key, url, job_offer_id, found_by) VALUES ($1, $2, $3, 'employer')`, [urlKey(LINK), LINK, captured.jobOffer.id]);

      await migrateJobOffers(throwaway.pool);
      await migrateJobOffers(throwaway.pool); // safe to run twice

      expect(await lookups.recall(LINK)).toEqual({ found: { jobOfferId: captured.jobOffer.id, foundBy: "employer" } });
    });

    it(`not found, with why, for ${EMPLOYER_LOOKUP_MEMORY_DAYS} days`, async () => {
      await lookups.rememberNotFound(LINK, "several_postings");

      expect(await lookups.recall(LINK)).toEqual({ notFound: "several_postings" });
      now = new Date(now.getTime() + (EMPLOYER_LOOKUP_MEMORY_DAYS * DAY - 60_000));
      expect(await lookups.recall(LINK)).toEqual({ notFound: "several_postings" });
      now = new Date(now.getTime() + 120_000);
      expect(await lookups.recall(LINK)).toBeNull();
    });

    it("no site of the company in a web search's results (#1317), on a table made before that reason too", async () => {
      // The table as #1316 made it: its reasons checked without this one.
      await throwaway.pool.query("DROP TABLE employer_lookup_miss");
      await throwaway.pool.query(
        `CREATE TABLE employer_lookup_miss (url_key text PRIMARY KEY, reason text NOT NULL CHECK (reason IN ('no_company', 'not_a_company', 'no_careers_site', 'no_posting', 'several_postings')), decided_at timestamptz NOT NULL)`,
      );
      await migrateEmployerLookups(throwaway.pool);

      await lookups.rememberNotFound(LINK, "no_site_found");

      expect(await lookups.recall(LINK)).toEqual({ notFound: "no_site_found" });
    });

    it("never a transient failure or a cap reached: another try, mailbox or day may do better", async () => {
      await lookups.rememberNotFound(LINK, "unreachable");
      await lookups.rememberNotFound(LINK, "cap_reached");

      expect(await lookups.recall(LINK)).toBeNull();
      expect(await lookups.recall("pas un lien")).toBeNull();
    });
  });

  describe("caps the lookups per Linked mailbox and for the platform, per Paris calendar day", () => {
    it("per Linked mailbox: past its cap, no more today; the next Paris day, again", async () => {
      const caps = { perMailbox: 2, platform: 100 };

      expect(await lookups.claim("marie", caps)).toBe(true);
      expect(await lookups.claim("marie", caps)).toBe(true);
      expect(await lookups.claim("marie", caps)).toBe(false);
      // Another Candidate's Linked mailbox has its own.
      expect(await lookups.claim("paul", caps)).toBe(true);

      // 23:30 in Paris is still the same day; 00:30 is the next.
      now = new Date("2026-11-20T22:30:00Z");
      expect(await lookups.claim("marie", caps)).toBe(false);
      now = new Date("2026-11-20T23:30:00Z");
      expect(await lookups.claim("marie", caps)).toBe(true);
    });

    it("for the platform: past its cap, no mailbox looks up, and a refused claim counts for none", async () => {
      const caps = { perMailbox: 10, platform: 2 };

      expect(await lookups.claim("marie", caps)).toBe(true);
      expect(await lookups.claim("paul", caps)).toBe(true);
      expect(await lookups.claim("marie", caps)).toBe(false);
      expect(await lookups.claim("paul", caps)).toBe(false);

      // A mailbox at its own cap counts nothing for the platform either.
      now = new Date("2026-11-21T09:00:00Z");
      expect(await lookups.claim("marie", { perMailbox: 1, platform: 2 })).toBe(true);
      expect(await lookups.claim("marie", { perMailbox: 1, platform: 2 })).toBe(false);
      expect(await lookups.claim("paul", { perMailbox: 1, platform: 2 })).toBe(true);
    });

    it("keeps only today's counts, and a Candidate's go with their account", async () => {
      await lookups.claim("marie", { perMailbox: 5, platform: 5 });
      now = new Date("2026-11-22T09:00:00Z");
      await lookups.claim("paul", { perMailbox: 5, platform: 5 });

      await throwaway.pool.query("DELETE FROM candidate WHERE id = 'paul'");

      expect((await throwaway.pool.query("SELECT candidate_id, lookups FROM employer_lookup_day")).rows).toEqual([{ candidate_id: null, lookups: 1 }]);
    });
  });
});
