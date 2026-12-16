import { createAiLayer } from "@jobhub/ai";
import { createFakeProvider, createMemoryUsageLog } from "@jobhub/ai/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createThrowawayDatabase } from "../test-support/throwaway-database";
import { createJobOffers, migrateJobOffers, type JobOffers } from "./index";
import { backfillJobOfferTexts, JOB_OFFER_TEXT_READ_QUEUE, queueTextReadings, readQueuedText } from "./text-reading";

const connectionString = process.env.DATABASE_URL;

/** What the AI reads in the invented postings below. */
const READ = JSON.stringify({ contractType: "cdi", requiredExperienceYears: 5, skills: ["SAP", "Contrôle de gestion"], salaryMin: 45000, salaryMax: 55000 });

/** An AI layer on a fake provider answering `reply`, each call costing what its tokens cost; its AI Usage kept. */
function fakeAi(reply = READ) {
  const provider = createFakeProvider({ id: "anthropic", reply, usage: { inputTokens: 1000, outputTokens: 200 } });
  const usage = createMemoryUsageLog();
  const ai = createAiLayer({ providers: [provider], routes: { offer_analysis: "anthropic" }, usage, warn: () => {} });
  return { ai, provider, usage };
}

describe.skipIf(!connectionString)("reading a stored Job Offer's text once (#1382; needs Postgres: DATABASE_URL)", () => {
  let throwaway: Awaited<ReturnType<typeof createThrowawayDatabase>>;
  let jobOffers: JobOffers;

  /** An invented posting stored with a title, a place and its text only. */
  async function stored(n: number, more: Record<string, unknown> = {}, trusted: Record<string, unknown> = {}): Promise<string> {
    const captured = await jobOffers.capture(
      { source: { url: `https://carrieres.societe-imaginaire.example/offres/${n}` }, title: `Contrôleur de gestion ${n}`, content: `Société Imaginaire, poste fictif ${n}. CDI, SAP, cinq ans d'expérience.`, location: "Villefranche-Exemple", ...more },
      "candidate",
      trusted,
    );
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    return captured.jobOffer.id;
  }
  const rowOf = async (id: string) => (await throwaway.pool.query("SELECT * FROM job_offer WHERE id = $1", [id])).rows[0] as Record<string, unknown>;

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_text_reading");
    await throwaway.pool.query("CREATE TABLE IF NOT EXISTS candidate (id text PRIMARY KEY)");
    await throwaway.pool.query("INSERT INTO candidate (id) VALUES ('candidate-1')");
    await migrateJobOffers(throwaway.pool);
    jobOffers = createJobOffers(throwaway.pool);
  });

  afterEach(async () => {
    await throwaway?.drop();
  });

  describe("queued by a page showing it, read by the worker", () => {
    it("queues a Job Offer lacking a field and never read once, however often it is shown; never one complete, read or expired", async () => {
      const lacking = await stored(1);
      const complete = await stored(2, { skills: ["SAP"], requiredExperienceYears: 5, contractType: "cdi", salary: { min: 45000 } });
      const read = await stored(3);
      await throwaway.pool.query("UPDATE job_offer SET text_read_at = now() WHERE id = $1", [read]);
      const expired = await stored(4);
      await throwaway.pool.query("UPDATE job_offer SET expired_at = now() WHERE id = $1", [expired]);
      const sent: { name: string; data: object }[] = [];
      const queue = { send: async (name: string, data: object) => void sent.push({ name, data }) };
      const shown = [lacking, complete, read, expired].map((id) => ({ id }));

      expect(await queueTextReadings(throwaway.pool, queue, shown, "candidate-1")).toBe(1);
      expect(await queueTextReadings(throwaway.pool, queue, shown, "candidate-1")).toBe(0);

      expect(sent).toEqual([{ name: JOB_OFFER_TEXT_READ_QUEUE, data: { jobOfferId: lacking, candidateId: "candidate-1" } }]);
    });

    it("never queues a Job Offer private to a Candidate", async () => {
      const privateOne = await stored(5, {}, { privateTo: "candidate-1" });
      const sent: object[] = [];

      expect(await queueTextReadings(throwaway.pool, { send: async (_name, data) => void sent.push(data) }, [{ id: privateOne }], "candidate-1")).toBe(0);
      expect(sent).toEqual([]);
    });

    it("the page is shown all the same when the queue fails", async () => {
      const lacking = await stored(6);

      expect(await queueTextReadings(throwaway.pool, { send: async () => Promise.reject(new Error("queue unavailable")) }, [{ id: lacking }], "candidate-1")).toBe(0);
    });

    it("the worker reads it once, its fields stored and its Provenance added, in AI Usage under the Candidate; title and text only", async () => {
      const id = await stored(7);
      const { ai, provider, usage } = fakeAi();

      expect(await readQueuedText(jobOffers, ai, { jobOfferId: id, candidateId: "candidate-1" })).toBe(true);
      expect(await readQueuedText(jobOffers, ai, { jobOfferId: id, candidateId: "candidate-1" })).toBe(true);

      expect(await jobOffers.get(id)).toMatchObject({ skills: ["SAP", "Contrôle de gestion"], requiredExperienceYears: 5, contractType: "cdi", salary: { min: 45000, max: 55000 }, location: "Villefranche-Exemple" });
      expect(provider.calls).toHaveLength(1);
      expect(provider.calls[0]!.messages).toEqual([{ role: "user", content: `Contrôleur de gestion 7\n\nSociété Imaginaire, poste fictif 7. CDI, SAP, cinq ans d'expérience.` }]);
      expect(usage.entries).toMatchObject([{ task: "offer_analysis", candidateId: "candidate-1" }]);
      expect((await jobOffers.provenance(id))?.steps).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "ai", task: "offer_analysis" })]));
      expect((await rowOf(id)).text_read_at).not.toBeNull();
    });
  });

  describe("the catch-up of the Job Offers stored before #1382", () => {
    it("a dry run lists the published, shared Job Offers lacking a field and never read, calls no AI and changes nothing", async () => {
      const lacking = await stored(1);
      await stored(2, { skills: ["SAP"], requiredExperienceYears: 5, contractType: "cdi", salary: { min: 45000 } });
      const privateOne = await stored(3, {}, { privateTo: "candidate-1" });
      const lines: string[] = [];

      const report = await backfillJobOfferTexts(throwaway.pool, jobOffers, { apply: false, onProgress: (line) => lines.push(line) });

      expect(report).toEqual({ toRead: 1, read: 0, failed: 0, costEur: 0, capped: false, applied: false });
      expect(lines).toEqual([`à lire ${lacking}`]);
      expect((await rowOf(lacking)).text_read_at).toBeNull();
      expect((await rowOf(privateOne)).text_read_at).toBeNull();
    });

    it("--apply reads each once in the name of no Candidate, and a second run lists none", async () => {
      const first = await stored(1);
      const second = await stored(2);
      const { ai, provider, usage } = fakeAi();

      const report = await backfillJobOfferTexts(throwaway.pool, jobOffers, { apply: true, ai, batchSize: 1 });

      expect(report).toMatchObject({ toRead: 2, read: 2, failed: 0, capped: false, applied: true });
      expect(report.costEur).toBeGreaterThan(0);
      for (const id of [first, second]) expect(await jobOffers.get(id)).toMatchObject({ skills: ["SAP", "Contrôle de gestion"], contractType: "cdi" });
      expect(usage.entries).toMatchObject([{ task: "offer_analysis", candidateId: null }, { task: "offer_analysis", candidateId: null }]);
      expect(await backfillJobOfferTexts(throwaway.pool, jobOffers, { apply: true, ai })).toMatchObject({ toRead: 0, read: 0 });
      expect(provider.calls).toHaveLength(2);
    });

    it("--apply stops once its cap on cost is spent, the rest left for the next run", async () => {
      await stored(1);
      await stored(2);
      await stored(3);
      const { ai, provider } = fakeAi();

      const report = await backfillJobOfferTexts(throwaway.pool, jobOffers, { apply: true, ai, maxEur: 1e-9 });

      expect(report).toMatchObject({ toRead: 3, read: 1, capped: true });
      expect(provider.calls).toHaveLength(1);
      expect(await backfillJobOfferTexts(throwaway.pool, jobOffers, { apply: false })).toMatchObject({ toRead: 2 });
    });

    it("--apply leaves a Job Offer whose reading fails to be read by the next run", async () => {
      const id = await stored(1);
      const { ai } = fakeAi("pas du JSON");

      const report = await backfillJobOfferTexts(throwaway.pool, jobOffers, { apply: true, ai });

      expect(report).toMatchObject({ toRead: 1, read: 0, failed: 1 });
      expect((await rowOf(id)).text_read_at).toBeNull();
    });
  });
});
