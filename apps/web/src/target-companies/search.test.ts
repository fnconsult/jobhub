import type { MasterCvContent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProfiles, migrateProfiles, searchCriteriaVersion, type Profiles } from "../profiles";
import { createThrowawayDatabase, type ThrowawayDatabase } from "../test-support/throwaway-database";
import { migrateTargetCompanies } from "./index";
import { createTargetCompanySearches, RUNNING_TIMEOUT_MS, SEARCH_INTERVAL_MS, TARGET_COMPANY_SEARCH_QUEUE, type TargetCompanySearches } from "./search";

const connectionString = process.env.DATABASE_URL;
const NOW = new Date("2026-12-02T09:00:00Z");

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

describe.skipIf(!connectionString)("The Candidate's search for Target Companies (#1214, needs Postgres: DATABASE_URL)", () => {
  let throwaway: ThrowawayDatabase;
  let database: Pool;
  let profiles: Profiles;
  let now: Date;
  let sent: { name: string; data: object }[];
  let queueDown: boolean;
  let searches: TargetCompanySearches;

  async function newProfile(candidateId: string, criteria: Record<string, unknown> = { sectors: ["C"] }): Promise<string> {
    await database.query("INSERT INTO candidate (id) VALUES ($1) ON CONFLICT DO NOTHING", [candidateId]);
    const created = await profiles.create(candidateId, { masterCv, searchCriteria: { targetRole: "Directeur financier", locations: ["Lyon"], ...criteria } });
    if (!created.ok) throw new Error("fixture Profile refused");
    return created.profile.id;
  }

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_target_company_search");
    database = throwaway.pool;
    await database.query("CREATE TABLE IF NOT EXISTS candidate (id text PRIMARY KEY)");
    await migrateProfiles(database);
    await migrateTargetCompanies(database);
    await migrateTargetCompanies(database);
    profiles = createProfiles(database);
    now = NOW;
    sent = [];
    queueDown = false;
    const queue = {
      send: async (name: string, data: object) => {
        if (queueDown) throw new Error("queue down");
        sent.push({ name, data });
      },
    };
    searches = createTargetCompanySearches(database, { profiles, queue, now: () => now });
  }, 60_000);
  afterEach(async () => {
    await throwaway.drop();
  }, 60_000);

  it("queues the worker's search for a Profile with a Sector, Subsector or Domain, and says it is running", async () => {
    const profileId = await newProfile("candidate-1");
    expect(await searches.latest("candidate-1", profileId)).toBeNull();

    const started = await searches.start("candidate-1", profileId);

    expect(started).toEqual({ ok: true, search: { status: "running", added: null, requestedAt: NOW, finishedAt: null } });
    expect(sent).toEqual([{ name: TARGET_COMPANY_SEARCH_QUEUE, data: { candidateId: "candidate-1", profileId } }]);
    expect(await searches.latest("candidate-1", profileId)).toEqual({ status: "running", added: null, requestedAt: NOW, finishedAt: null });
  });

  it("asks for the Sectors, Subsectors or Domains when the Profile has none, queueing nothing", async () => {
    const profileId = await newProfile("candidate-1", {});

    expect(await searches.start("candidate-1", profileId)).toEqual({ ok: false, error: "criteria_required" });
    expect(sent).toEqual([]);
  });

  it("saves the Sectors, Subsectors and Domains given into the Search Criteria, from the version seen, then searches", async () => {
    const profileId = await newProfile("candidate-1", {});
    const seen = searchCriteriaVersion((await profiles.get("candidate-1", profileId))!.searchCriteria);

    const started = await searches.start("candidate-1", profileId, { industries: { sectors: [], subsectors: ["29"], domains: ["M13"] }, basedOn: seen });

    expect(started.ok).toBe(true);
    expect((await profiles.get("candidate-1", profileId))!.searchCriteria).toMatchObject({ targetRole: "Directeur financier", locations: ["Lyon"], sectors: ["C"], subsectors: ["29"], domains: ["M13"] });
    expect(sent).toHaveLength(1);
  });

  it("refuses criteria given from a version moved on since, and empty ones, saving nothing", async () => {
    const profileId = await newProfile("candidate-1", {});

    expect(await searches.start("candidate-1", profileId, { industries: { sectors: ["C"], subsectors: [], domains: [] }, basedOn: "stale-version" })).toEqual({ ok: false, error: "conflict" });
    const seen = searchCriteriaVersion((await profiles.get("candidate-1", profileId))!.searchCriteria);
    expect(await searches.start("candidate-1", profileId, { industries: { sectors: [], subsectors: [], domains: [] }, basedOn: seen })).toEqual({ ok: false, error: "criteria_required" });
    expect((await profiles.get("candidate-1", profileId))!.searchCriteria.sectors).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("runs one search at a time per Profile, and at most one an hour", async () => {
    const profileId = await newProfile("candidate-1");
    await searches.start("candidate-1", profileId);

    expect(await searches.start("candidate-1", profileId)).toEqual({ ok: false, error: "running" });
    await searches.finish(profileId, { added: 7 }, new Date(NOW.getTime() + 60_000));
    now = new Date(NOW.getTime() + 10 * 60_000);
    expect(await searches.start("candidate-1", profileId)).toEqual({ ok: false, error: "too_soon", retryAt: new Date(NOW.getTime() + SEARCH_INTERVAL_MS) });
    expect(sent).toHaveLength(1);

    now = new Date(NOW.getTime() + SEARCH_INTERVAL_MS);
    expect(await searches.start("candidate-1", profileId)).toMatchObject({ ok: true });
    expect(sent).toHaveLength(2);
  });

  it("tells how many companies the search added once the worker is done, or that it failed", async () => {
    const profileId = await newProfile("candidate-1");
    await searches.start("candidate-1", profileId);
    const at = new Date(NOW.getTime() + 30_000);

    await searches.finish(profileId, { added: 12 }, at);
    expect(await searches.latest("candidate-1", profileId)).toEqual({ status: "done", added: 12, requestedAt: NOW, finishedAt: at });

    // Finished once: a second word from the worker changes nothing.
    await searches.finish(profileId, { failed: "late" }, at);
    expect(await searches.latest("candidate-1", profileId)).toMatchObject({ status: "done", added: 12 });
  });

  it("says a search the worker never answered failed, and lets the Candidate search again at once", async () => {
    const profileId = await newProfile("candidate-1");
    await searches.start("candidate-1", profileId);

    now = new Date(NOW.getTime() + RUNNING_TIMEOUT_MS);

    expect(await searches.latest("candidate-1", profileId)).toMatchObject({ status: "failed" });
    expect(await searches.start("candidate-1", profileId)).toMatchObject({ ok: true });
  });

  it("does not count a failed search against the hour: it added nothing", async () => {
    const profileId = await newProfile("candidate-1");
    await searches.start("candidate-1", profileId);
    await searches.finish(profileId, { failed: "sources_unavailable" }, new Date(NOW.getTime() + 30_000));
    now = new Date(NOW.getTime() + 60_000);

    expect(await searches.start("candidate-1", profileId)).toMatchObject({ ok: true });
    // Running again: a second click waits for it.
    expect(await searches.start("candidate-1", profileId)).toEqual({ ok: false, error: "running" });
  });

  it("leaves the Candidate free to search again when the worker's queue could not take it", async () => {
    const profileId = await newProfile("candidate-1");
    queueDown = true;

    expect(await searches.start("candidate-1", profileId)).toEqual({ ok: false, error: "queue_unavailable" });
    expect(await searches.latest("candidate-1", profileId)).toBeNull();

    queueDown = false;
    expect(await searches.start("candidate-1", profileId)).toMatchObject({ ok: true });
  });

  it("is the Candidate's own Profile's only, never while archived, and goes with the Profile", async () => {
    const profileId = await newProfile("candidate-1");
    await newProfile("candidate-2");

    expect(await searches.start("candidate-2", profileId)).toEqual({ ok: false, error: "not_found" });
    expect(await searches.start("candidate-1", "not-a-uuid")).toEqual({ ok: false, error: "not_found" });
    expect(await searches.latest("candidate-2", profileId)).toBeNull();

    await searches.start("candidate-1", profileId);
    expect(await searches.latest("candidate-2", profileId)).toBeNull();
    await profiles.archive("candidate-1", profileId);
    now = new Date(NOW.getTime() + SEARCH_INTERVAL_MS);
    expect(await searches.start("candidate-1", profileId)).toEqual({ ok: false, error: "archived" });

    await database.query("DELETE FROM profile WHERE id = $1", [profileId]);
    expect((await database.query("SELECT 1 FROM target_company_search")).rows).toEqual([]);
  });
});
