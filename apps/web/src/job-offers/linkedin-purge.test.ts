import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createThrowawayDatabase } from "../test-support/throwaway-database";
import { createJobOffers, migrateJobOffers, type JobOffers } from "./index";
import { purgeLinkedInSurroundings } from "./linkedin-purge";
import { DESCRIPTION, EMPLOYER_HEADING_TEXT, JOB_VIEW_TEXT, NO_DESCRIPTION_TEXT, SEARCH_VIEW_TEXT, TOP_CARD } from "./linkedin-surroundings.fixtures";

const connectionString = process.env.DATABASE_URL;
const CLEAN = [...TOP_CARD, ...DESCRIPTION].join("\n");

describe.skipIf(!connectionString)("the purge of LinkedIn's surroundings from stored Job Offers (#1224; needs Postgres: DATABASE_URL)", () => {
  let throwaway: Awaited<ReturnType<typeof createThrowawayDatabase>>;
  let jobOffers: JobOffers;
  const ids: Record<string, string> = {};

  /** Stores a Job Offer, then gives it what an AI read from its text, as the Beta did. */
  async function stored(name: string, url: string, content: string) {
    const captured = await jobOffers.capture({ source: { url }, title: "Directeurs de Programme IT (H/F)", content });
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    await jobOffers.fillFromText(captured.jobOffer.id, async () => ({ skills: ["Gouvernance"], requiredExperienceYears: 30, summary: "Un programme." }) as never);
    ids[name] = captured.jobOffer.id;
  }

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_linkedin_purge");
    await throwaway.pool.query("CREATE TABLE IF NOT EXISTS candidate (id text PRIMARY KEY)");
    await migrateJobOffers(throwaway.pool);
    await throwaway.pool.query("CREATE TABLE application (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_offer_id uuid REFERENCES job_offer (id))");
    jobOffers = createJobOffers(throwaway.pool);
    await stored("searchView", "https://www.linkedin.com/jobs/view/4100000081/", SEARCH_VIEW_TEXT);
    await stored("jobView", "https://www.linkedin.com/jobs/view/4100000082/", JOB_VIEW_TEXT);
    await stored("noDescription", "https://www.linkedin.com/jobs/view/4100000083/", NO_DESCRIPTION_TEXT);
    await stored("employerHeading", "https://www.linkedin.com/jobs/view/4100000084/", EMPLOYER_HEADING_TEXT);
    // Another site's posting with the same blocks is never LinkedIn's to purge.
    await stored("otherSite", "https://www.welcometothejungle.com/fr/companies/esn/jobs/dir-programme", `${SEARCH_VIEW_TEXT}\nAutre site.`);
    await throwaway.pool.query("INSERT INTO application (job_offer_id) SELECT id FROM job_offer");
  });
  afterEach(async () => {
    await throwaway.drop();
  });

  const row = async (id: string) =>
    (await throwaway.pool.query(`SELECT content, skills, required_experience_years, summary, text_read_at, recapture_needed_at FROM job_offer WHERE id = $1`, [id])).rows[0];

  it("changes nothing in a dry run, and says what it would do by counts and ids only", async () => {
    const before = (await throwaway.pool.query("SELECT id, content, content_fingerprint FROM job_offer ORDER BY id")).rows;
    const lines: string[] = [];

    const report = await purgeLinkedInSurroundings(throwaway.pool, { apply: false, onProgress: (line) => lines.push(line) });

    expect(report).toEqual({
      read: 4,
      cleaned: [ids.searchView, ids.jobView],
      toRecapture: [ids.noDescription],
      untouched: 1,
      changedMeanwhile: [],
      applied: false,
    });
    expect((await throwaway.pool.query("SELECT id, content, content_fingerprint FROM job_offer ORDER BY id")).rows).toEqual(before);
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line).toMatch(/^(à nettoyer|à recapturer) [0-9a-f-]{36}$/);
  });

  it("keeps each posting's top card and description, sets aside what an AI read to read it again, and empties one with no description", async () => {
    await purgeLinkedInSurroundings(throwaway.pool, { apply: true });

    for (const name of ["searchView", "jobView"]) {
      expect(await row(ids[name]!)).toEqual({ content: CLEAN, skills: null, required_experience_years: null, summary: null, text_read_at: null, recapture_needed_at: null });
    }
    expect(await row(ids.noDescription!)).toMatchObject({ content: "", skills: null, required_experience_years: null, summary: null, recapture_needed_at: expect.any(Date) });
    // Read again from the clean text: the employer's 30 years are gone.
    let read = "";
    const filled = await jobOffers.fillFromText(ids.searchView!, async (offer) => ((read = offer.content), { skills: ["Gouvernance"] }) as never);
    expect(read).toBe(CLEAN);
    expect(filled?.requiredExperienceYears).toBeUndefined();
  });

  it("deletes no Job Offer nor Application, and leaves the others alone", async () => {
    const untouched = await row(ids.employerHeading!);
    const other = await row(ids.otherSite!);

    await purgeLinkedInSurroundings(throwaway.pool, { apply: true });

    expect(Number((await throwaway.pool.query("SELECT count(*) FROM job_offer")).rows[0].count)).toBe(5);
    expect(Number((await throwaway.pool.query("SELECT count(*) FROM application")).rows[0].count)).toBe(5);
    expect(await row(ids.employerHeading!)).toEqual(untouched);
    expect(await row(ids.otherSite!)).toEqual(other);
  });

  it("is idempotent: run again, it finds nothing to do", async () => {
    await purgeLinkedInSurroundings(throwaway.pool, { apply: true });
    const after = (await throwaway.pool.query("SELECT * FROM job_offer ORDER BY id")).rows;

    expect(await purgeLinkedInSurroundings(throwaway.pool, { apply: true })).toMatchObject({ read: 4, cleaned: [], toRecapture: [], untouched: 4 });
    expect((await throwaway.pool.query("SELECT * FROM job_offer ORDER BY id")).rows).toEqual(after);
  });

  it("gives a clean text another Job Offer already has a fingerprint of its own, so both stay", async () => {
    const clean = await jobOffers.capture({ source: { url: "https://www.linkedin.com/jobs/view/4100000085/" }, title: "Directeurs de Programme IT (H/F)", content: CLEAN });
    expect(clean.ok).toBe(true);

    const report = await purgeLinkedInSurroundings(throwaway.pool, { apply: true });

    expect(report.cleaned).toEqual([ids.searchView, ids.jobView]);
    expect((await row(ids.searchView!)).content).toBe(CLEAN);
    expect((await row(ids.jobView!)).content).toBe(CLEAN);
  });

  it("gives back a Job Offer to recapture at its next clean Capture, read again", async () => {
    await purgeLinkedInSurroundings(throwaway.pool, { apply: true });

    const again = await jobOffers.capture({ source: { url: "https://www.linkedin.com/jobs/view/4100000083/" }, title: "Directeurs de Programme IT (H/F)", content: CLEAN });

    expect(again.ok && again.jobOffer).toMatchObject({ id: ids.noDescription, content: CLEAN });
    expect(await row(ids.noDescription!)).toMatchObject({ content: CLEAN, recapture_needed_at: null, text_read_at: null });
  });
});
