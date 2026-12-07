import type { Provenance } from "@jobhub/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createThrowawayDatabase } from "../test-support/throwaway-database";
import { captureTrail, markToRecapture } from "./capture-repair";
import { createJobOffers, migrateJobOffers, type JobOffers } from "./index";

const connectionString = process.env.DATABASE_URL;

/** Invented: a talent space's posting, named by the address's query, and the whole page a Capture read before #1303. */
const TALENT_SPACE = "https://espace.talents-fictifs.example/talent/recommandations?jobId=J-2048&recommendationId=R-77";
const POSTING = "Vous coordonnez le plan de sobriété énergétique des sites.\nProfil : trois ans d'expérience.";
const WHOLE_PAGE = `Mes candidatures\nRecommandé pour vous\nPoste recommandé fictif 1\nVoir l'offre\nPoste recommandé fictif 2\nVoir l'offre\n${POSTING}\nMentions légales`;

const pageRead: Provenance = {
  v: 1,
  steps: [{ kind: "tool", activity: "read", tool: "job-site", ms: 900, at: "2026-12-01T10:00:05.000Z", outcome: "ok", count: 1 }],
  sites: [{ kind: "web", domain: "carrieres.societe-imaginaire.example", links: ["https://carrieres.societe-imaginaire.example/offres/charge-de-mission"] }],
  startedAt: "2026-12-01T10:00:00.000Z",
  wallMs: 900,
};

describe.skipIf(!connectionString)("repairing a Job Offer captured with a whole page's text (#1303; needs Postgres: DATABASE_URL)", () => {
  let throwaway: Awaited<ReturnType<typeof createThrowawayDatabase>>;
  let jobOffers: JobOffers;

  /** A Job Offer as the reported one was stored: captured by the extension, its text a whole page's (before the guard). */
  async function reported(): Promise<string> {
    const captured = await jobOffers.capture({ source: { url: TALENT_SPACE }, title: "Chargée de mission transition énergétique (F/H)", content: POSTING }, "candidate", {}, { extension: { candidateId: "candidate-1", extensionVersion: "0.2.5" } });
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    await throwaway.pool.query("UPDATE job_offer SET content = $2 WHERE id = $1", [captured.jobOffer.id, WHOLE_PAGE]);
    return captured.jobOffer.id;
  }

  beforeEach(async () => {
    throwaway = await createThrowawayDatabase("test_capture_repair");
    await throwaway.pool.query("CREATE TABLE IF NOT EXISTS candidate (id text PRIMARY KEY)");
    await throwaway.pool.query("INSERT INTO candidate (id) VALUES ('candidate-1')");
    await migrateJobOffers(throwaway.pool);
    jobOffers = createJobOffers(throwaway.pool);
  });
  afterEach(async () => {
    await throwaway.drop();
  });

  it("establishes the path that captured it and on what kind of page, naming no one and quoting none of its text", async () => {
    const id = await reported();
    const trail = await captureTrail(throwaway.pool, id);
    expect(trail).toEqual({
      id,
      createdAt: expect.any(Date),
      path: "extension",
      capturedBy: "candidate",
      extensionCaptures: [{ at: expect.any(Date), extensionVersion: "0.2.5", byCandidate: true }],
      source: { host: "espace.talents-fictifs.example", name: "espace.talents-fictifs.example", path: "/talent/recommandations", queryKeys: ["jobId", "recommendationId"], postingNamedByQuery: true },
      content: { chars: WHOLE_PAGE.length, problem: "several_postings" },
      recaptureNeededAt: null,
    });
    expect(JSON.stringify(trail)).not.toContain("candidate-1");
    expect(JSON.stringify(trail)).not.toContain("sobriété");
  });

  it("tells a page the server read, and a Guest's capture", async () => {
    const read = await jobOffers.capture({ source: { url: "https://carrieres.societe-imaginaire.example/offres/charge-de-mission" }, title: "Chargée de mission", content: POSTING }, "guest", { provenance: pageRead });
    if (!read.ok) throw new Error("fixture Job Offer refused");
    expect(await captureTrail(throwaway.pool, read.jobOffer.id)).toMatchObject({ path: "server_read", capturedBy: "guest_only", extensionCaptures: [], content: { problem: null }, source: { postingNamedByQuery: false } });
    expect(await captureTrail(throwaway.pool, "00000000-0000-4000-8000-000000000000")).toBeNull();
    expect(await captureTrail(throwaway.pool, "pas-un-id")).toBeNull();
  });

  it("marks it to recapture only when applied, and its next Capture from its address gives the posting's text back", async () => {
    const id = await reported();
    expect(await markToRecapture(throwaway.pool, [id, "00000000-0000-4000-8000-000000000000"], { apply: false })).toEqual({ toRecapture: [id], alreadyMarked: [], notFound: ["00000000-0000-4000-8000-000000000000"], applied: false });
    expect((await jobOffers.get(id))?.recaptureNeeded).toBeUndefined();

    expect(await markToRecapture(throwaway.pool, [id], { apply: true })).toEqual({ toRecapture: [id], alreadyMarked: [], notFound: [], applied: true });
    expect((await jobOffers.get(id))?.recaptureNeeded).toBe(true);
    expect(await markToRecapture(throwaway.pool, [id], { apply: true })).toMatchObject({ toRecapture: [], alreadyMarked: [id] });

    const again = await jobOffers.capture({ source: { url: TALENT_SPACE }, title: "Chargée de mission transition énergétique (F/H)", content: POSTING });
    expect(again.ok && again.jobOffer).toMatchObject({ id, content: POSTING });
    expect(again.ok && again.jobOffer).not.toHaveProperty("recaptureNeeded");
  });
});
