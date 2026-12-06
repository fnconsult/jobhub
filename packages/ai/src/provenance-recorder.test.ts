import { readProvenance, type ProvenanceEvent, type SearchCriteria } from "@jobhub/shared";
import { describe, expect, it, vi } from "vitest";
import { createAiLayer } from "./ai-layer";
import { createProvenanceRecorder, onProvenanceSite } from "./provenance-recorder";
import { createFakeProvider, createMemoryUsageLog } from "./testing";

const criteria: SearchCriteria = { targetRole: "Développeur", locations: ["Paris"], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] };

/** A clock the test moves: every reading is `step` ms after the last. */
function steppingClock(step = 10) {
  let ms = Date.parse("2026-10-23T10:00:00.000Z");
  return () => {
    const now = new Date(ms);
    ms += step;
    return now;
  };
}

function aiLayer() {
  const claude = createFakeProvider({ id: "anthropic", reply: '["Développeur web", "Ingénieur logiciel"]', usage: { inputTokens: 100, outputTokens: 20, cachedInputTokens: 50 } });
  const perplexity = createFakeProvider({ id: "perplexity", sources: ["https://www.apec.fr/offre/1"] });
  return createAiLayer({
    providers: [claude, perplexity],
    routes: { job_titles: "anthropic", offer_analysis: "anthropic", writing: "anthropic", web_search: "perplexity" },
    usage: createMemoryUsageLog(),
  });
}

describe("a ProvenanceRecorder", () => {
  it("records each AI call as a step: its task's Activity, the provider, endpoint and model that served, tokens with the cached input", async () => {
    const recorder = createProvenanceRecorder(aiLayer(), { now: steppingClock() });

    await recorder.ai.generate({ task: "writing", candidateId: "c1", prompt: "Lettre" });

    const provenance = recorder.provenance();
    expect(provenance.steps).toEqual([
      {
        kind: "ai",
        activity: "write",
        task: "writing",
        provider: "anthropic",
        endpoint: expect.any(String),
        model: expect.any(String),
        tokens: { input: 150, output: 20 },
        ms: expect.any(Number),
        at: "2026-10-23T10:00:00.010Z",
        outcome: "ok",
        count: 1,
      },
    ]);
    expect(readProvenance(JSON.parse(JSON.stringify(provenance)))).toEqual(provenance);
  });

  it("keeps that a call went to the identity route under the Candidate's EU AI Consent, and folds it apart (#327)", async () => {
    const mistral = createFakeProvider({ id: "mistral", reply: "Lettre" });
    const ai = createAiLayer({
      providers: [createFakeProvider({ id: "anthropic", reply: "Lettre" }), mistral],
      routes: { writing: "anthropic" },
      identityRoute: { provider: "mistral", model: "mistral-large-latest" },
      euAiConsent: async () => true,
      usage: createMemoryUsageLog(),
    });
    const recorder = createProvenanceRecorder(ai);

    await recorder.ai.generate({ task: "writing", candidateId: "c1", containsIdentity: true, prompt: "Lettre de Marie Dupont" });
    await recorder.ai.generate({ task: "writing", candidateId: "c1", prompt: "Lettre" });

    const provenance = recorder.provenance();
    expect(provenance.steps).toMatchObject([
      { kind: "ai", provider: "mistral", euAiConsent: true },
      { kind: "ai", provider: "anthropic" },
    ]);
    expect(provenance.steps[1]).not.toHaveProperty("euAiConsent");
    expect(readProvenance(JSON.parse(JSON.stringify(provenance)))).toEqual(provenance);
  });

  it("records a feature step's calls with its Activity", async () => {
    const recorder = createProvenanceRecorder(aiLayer());

    await recorder.aiFor("read_job_page").generate({ task: "offer_analysis", candidateId: null, prompt: "Page" });
    await recorder.ai.generate({ task: "offer_analysis", candidateId: null, prompt: "Offre" });

    expect(recorder.provenance().steps.map(({ activity }) => activity)).toEqual(["read", "think_write"]);
  });

  it("records the job title step of a Job Search plan, and the web search of Company News", async () => {
    const recorder = createProvenanceRecorder(aiLayer());

    await recorder.ai.planJobSearch({ candidateId: null, criteria });
    await recorder.ai.searchCompanyNews({ candidateId: null, employer: "Acme" });

    expect(recorder.provenance().steps).toMatchObject([
      { kind: "ai", task: "job_titles", activity: "think", provider: "anthropic", outcome: "ok" },
      { kind: "ai", task: "web_search", activity: "web_search", provider: "perplexity", outcome: "ok" },
    ]);
  });

  it("times a Tool call and a rule as steps of their own", async () => {
    const recorder = createProvenanceRecorder(aiLayer(), { now: steppingClock(30) });

    const offers = await recorder.step({ tool: "france-travail" }, async () => ["offre"]);
    const score = await recorder.step({ rule: "match_score" }, () => 72);

    expect([offers, score]).toEqual([["offre"], 72]);
    expect(recorder.provenance().steps).toEqual([
      { kind: "tool", activity: "search", tool: "france-travail", ms: 30, at: "2026-10-23T10:00:00.030Z", outcome: "ok", count: 1 },
      { kind: "rules", activity: "compute", rule: "match_score", ms: 30, at: "2026-10-23T10:00:00.090Z", outcome: "ok", count: 1 },
    ]);
  });

  it("times a Coach Action as an `act` step of its group's Tool, one that proposes said so and folded apart from the reads (#713)", async () => {
    const recorder = createProvenanceRecorder(aiLayer(), { now: steppingClock(10) });
    const events: ProvenanceEvent[] = [];
    const live = createProvenanceRecorder(aiLayer(), { now: steppingClock(10), onEvent: (event) => events.push(event) });

    await recorder.step({ tool: "applications" }, async () => "lue");
    await recorder.step({ tool: "applications", proposes: true }, async () => "proposée");
    await recorder.step({ tool: "applications" }, async () => "lue");
    await live.step({ tool: "agenda", proposes: true }, async () => "proposée");

    expect(recorder.provenance().steps).toEqual([
      { kind: "tool", activity: "act", tool: "applications", ms: 20, at: "2026-10-23T10:00:00.010Z", outcome: "ok", count: 2 },
      { kind: "tool", activity: "act", tool: "applications", proposes: true, ms: 10, at: "2026-10-23T10:00:00.030Z", outcome: "ok", count: 1 },
    ]);
    expect(events.map((event) => event.step)).toEqual([
      { kind: "tool", activity: "act", tool: "agenda", proposes: true, at: "2026-10-23T10:00:00.010Z" },
      expect.objectContaining({ kind: "tool", activity: "act", tool: "agenda", proposes: true, outcome: "ok" }),
    ]);
  });

  it("keeps which Coach Action ran and what it saw, its names sent live only, each call's objects folded once (#788)", async () => {
    const events: ProvenanceEvent[] = [];
    const recorder = createProvenanceRecorder(aiLayer(), { now: steppingClock(10), onEvent: (event) => events.push(event) });
    const airbus = { type: "application" as const, href: "/candidatures/a1", name: "Airbus · Contrôleuse de gestion" };

    await recorder.step({ tool: "applications", action: "list_objects" }, async () => "liste", () => [{ type: "application", count: 12 }]);
    await recorder.step({ tool: "applications", action: "read_application" }, async () => "lue", () => [airbus]);
    await recorder.step({ tool: "applications", action: "read_application" }, async () => "lue", () => [airbus]);
    await recorder.step({ tool: "applications", action: "read_application" }, async () => "rien", () => undefined);

    expect(recorder.provenance().steps).toEqual([
      { kind: "tool", activity: "act", tool: "applications", action: "list_objects", seen: [{ type: "application", count: 12 }], ms: 10, at: "2026-10-23T10:00:00.010Z", outcome: "ok", count: 1 },
      // Read twice, Airbus is listed once; no name is kept (ADR-0034).
      { kind: "tool", activity: "act", tool: "applications", action: "read_application", seen: [{ type: "application", href: "/candidatures/a1" }], ms: 30, at: "2026-10-23T10:00:00.030Z", outcome: "ok", count: 3 },
    ]);
    const ended = events.filter((event) => event.type === "step_ended");
    expect(ended.map((event) => (event.type === "step_ended" ? event.names : undefined))).toEqual([[null], ["Airbus · Contrôleuse de gestion"], ["Airbus · Contrôleuse de gestion"], undefined]);
    expect(ended[1]?.step).toMatchObject({ action: "read_application", seen: [{ type: "application", href: "/candidatures/a1" }] });
    const stored = recorder.provenance();
    expect(JSON.stringify(stored)).not.toContain("Airbus");
    expect(readProvenance(stored)).toEqual(stored);
  });

  it("records a failed call or Tool as failed, and rethrows", async () => {
    const failing = createAiLayer({ providers: [createFakeProvider({ fail: new Error("down") })], routes: { writing: "anthropic" }, usage: createMemoryUsageLog() });
    const recorder = createProvenanceRecorder(failing);

    await expect(recorder.ai.generate({ task: "writing", candidateId: null, prompt: "Lettre" })).rejects.toThrow();
    await expect(recorder.step({ tool: "job-site" }, () => Promise.reject(new Error("404")))).rejects.toThrow("404");

    expect(recorder.provenance().steps).toMatchObject([
      { kind: "ai", task: "writing", outcome: "failed", count: 1 },
      { kind: "tool", tool: "job-site", outcome: "failed", count: 1 },
    ]);
    expect(recorder.provenance().steps[0]).not.toHaveProperty("model");
  });

  it("records a call the Candidate stopped as stopped", async () => {
    const pending = createAiLayer({ providers: [createFakeProvider({ pending: true })], routes: { writing: "anthropic" }, usage: createMemoryUsageLog() });
    const recorder = createProvenanceRecorder(pending);
    const stop = new AbortController();

    const call = recorder.ai.generate({ task: "writing", candidateId: null, prompt: "Lettre", signal: stop.signal });
    stop.abort();
    await expect(call).rejects.toBeDefined();

    expect(recorder.provenance().steps).toMatchObject([{ kind: "ai", task: "writing", outcome: "stopped" }]);
  });

  it("stops every AI call of the action with the action's own signal (#328), each recorded stopped", async () => {
    const provider = createFakeProvider({ pending: true });
    const pending = createAiLayer({ providers: [provider], routes: { writing: "anthropic", guardrail: "anthropic" }, usage: createMemoryUsageLog() });
    const stop = new AbortController();
    const recorder = createProvenanceRecorder(pending, { signal: stop.signal });

    const writing = recorder.ai.generate({ task: "writing", candidateId: null, prompt: "Lettre" });
    const check = recorder.aiFor("coach_choice").generate({ task: "guardrail", candidateId: null, prompt: "Vérifie" });
    await vi.waitFor(() => expect(provider.calls).toHaveLength(2));
    stop.abort();
    await expect(writing).rejects.toBeDefined();
    await expect(check).rejects.toBeDefined();

    expect(provider.calls.map((call) => call.signal?.aborted)).toEqual([true, true]);
    expect(recorder.provenance().steps).toMatchObject([
      { kind: "ai", task: "writing", outcome: "stopped" },
      { kind: "ai", task: "guardrail", outcome: "stopped" },
    ]);
  });

  it("stops the AI calls of the action's parts with the action's signal too (#328)", async () => {
    const provider = createFakeProvider({ pending: true });
    const pending = createAiLayer({ providers: [provider], routes: { writing: "anthropic" }, usage: createMemoryUsageLog() });
    const stop = new AbortController();
    const recorder = createProvenanceRecorder(pending, { signal: stop.signal });
    const part = recorder.part();

    const writing = part.ai.generate({ task: "writing", candidateId: null, prompt: "Lettre" });
    await vi.waitFor(() => expect(provider.calls).toHaveLength(1));
    stop.abort();
    await expect(writing).rejects.toBeDefined();

    expect(provider.calls[0]?.signal?.aborted).toBe(true);
    expect(part.provenance().steps).toMatchObject([{ kind: "ai", task: "writing", outcome: "stopped" }]);
  });

  it("emits step_started and step_ended for each call, to its sink", async () => {
    const events: ProvenanceEvent[] = [];
    const recorder = createProvenanceRecorder(aiLayer(), { onEvent: (event) => events.push(event), now: steppingClock() });

    await recorder.step({ tool: "france-travail" }, async () => []);
    await recorder.ai.generate({ task: "writing", candidateId: null, prompt: "Lettre" });

    expect(events).toEqual([
      { type: "step_started", id: 1, step: { kind: "tool", activity: "search", tool: "france-travail", at: "2026-10-23T10:00:00.010Z" } },
      { type: "step_ended", id: 1, step: expect.objectContaining({ kind: "tool", tool: "france-travail", outcome: "ok", count: 1 }) },
      { type: "step_started", id: 2, step: { kind: "ai", activity: "write", task: "writing", at: "2026-10-23T10:00:00.030Z" } },
      { type: "step_ended", id: 2, step: expect.objectContaining({ kind: "ai", task: "writing", provider: "anthropic", outcome: "ok", count: 1 }) },
    ]);
  });

  it("records a part of the action (one Job Offer's reading) in its own Provenance and in the action's, with the action's event ids (#330)", async () => {
    const events: ProvenanceEvent[] = [];
    const run = createProvenanceRecorder(aiLayer(), { onEvent: (event) => events.push(event), now: steppingClock() });

    await run.ai.planJobSearch({ candidateId: null, criteria });
    const offer = run.part();
    await offer.step({ tool: "greenhouse" }, async () => "posting");
    await offer.aiFor("read_job_page").generate({ task: "offer_analysis", candidateId: null, prompt: "Page" });
    offer.site("https://boards.greenhouse.io/acme/jobs/1");
    const other = run.part();
    await other.step({ tool: "job-site" }, async () => "page");

    expect(offer.provenance()).toMatchObject({
      steps: [
        { kind: "tool", tool: "greenhouse" },
        { kind: "ai", task: "offer_analysis", activity: "read" },
      ],
      sites: [{ kind: "web", domain: "boards.greenhouse.io" }],
      startedAt: "2026-10-23T10:00:00.030Z",
    });
    expect(other.provenance().steps).toMatchObject([{ kind: "tool", tool: "job-site" }]);
    expect(run.provenance()).toMatchObject({
      steps: [
        { kind: "ai", task: "job_titles" },
        { kind: "tool", tool: "greenhouse" },
        { kind: "ai", task: "offer_analysis" },
        { kind: "tool", tool: "job-site" },
      ],
      sites: [{ kind: "web", domain: "boards.greenhouse.io", links: ["https://boards.greenhouse.io/acme/jobs/1"] }],
      startedAt: "2026-10-23T10:00:00.000Z",
    });
    expect(events.map(({ type, id }) => `${type} ${id}`)).toEqual([
      "step_started 1",
      "step_ended 1",
      "step_started 2",
      "step_ended 2",
      "step_started 3",
      "step_ended 3",
      "step_started 4",
      "step_ended 4",
    ]);
  });

  it("is not stopped by a sink that throws", async () => {
    const recorder = createProvenanceRecorder(aiLayer(), {
      onEvent: () => {
        throw new Error("sink down");
      },
    });

    await expect(recorder.step({ rule: "ats_score" }, () => 80)).resolves.toBe(80);
  });

  it("keeps the sites read, each link through the link filter, the Candidate's own pages apart", () => {
    const recorder = createProvenanceRecorder(aiLayer());

    recorder.site("https://www.apec.fr/offre/1?xtor=AL");
    recorder.site("https://apec.fr/offre/2");
    recorder.site("https://www.apec.fr/offre/1");
    recorder.site("https://www.linkedin.com/in/jean-dupont");
    recorder.site("https://boards.greenhouse.io/acme/jobs/4567890");
    recorder.site("/profils/4b1c");
    recorder.site("/admin/outils");
    recorder.site("http://intranet/offre/1");

    expect(recorder.provenance().sites).toEqual([
      { kind: "web", domain: "apec.fr", links: ["https://www.apec.fr/offre/1", "https://apec.fr/offre/2"] },
      { kind: "web", domain: "boards.greenhouse.io", links: ["https://boards.greenhouse.io/acme/jobs/4567890"] },
      { kind: "candidate", links: ["/profils/4b1c"] },
    ]);
  });

  it("tells whoever listens of each web site an action records, once, its parts' included, never the Candidate's pages (#1269)", () => {
    const heard: string[] = [];
    const stop = onProvenanceSite((link) => heard.push(link));
    const failing = onProvenanceSite(() => {
      throw new Error("listener down");
    });
    try {
      const run = createProvenanceRecorder(aiLayer());
      run.site("https://www.apec.fr/offre/1");
      run.site("https://apec.fr/offre/2");
      run.part().site("https://boards.greenhouse.io/acme/jobs/1");
      run.site("https://boards.greenhouse.io/acme/jobs/2");
      run.site("/profils/4b1c");
      run.site("http://intranet/offre/1");
      expect(heard).toEqual(["https://www.apec.fr/offre/1", "https://boards.greenhouse.io/acme/jobs/1"]);
      expect(run.provenance().sites).toHaveLength(3);
    } finally {
      stop();
      failing();
    }
    createProvenanceRecorder(aiLayer()).site("https://www.cadremploi.fr/offre/1");
    expect(heard).toHaveLength(2);
  });

  it("builds the stored object with the action's start and wall-clock time", () => {
    const recorder = createProvenanceRecorder(aiLayer(), { now: steppingClock(500) });

    expect(recorder.provenance()).toEqual({ v: 1, steps: [], sites: [], startedAt: "2026-10-23T10:00:00.000Z", wallMs: 500 });
  });

  it("folds a 30-offer Job Search to a few dozen steps", async () => {
    const recorder = createProvenanceRecorder(aiLayer());
    const plan = await recorder.ai.planJobSearch({ candidateId: null, criteria });
    for (const query of plan.queries) await recorder.ai.searchWeb({ candidateId: null, criteria, query });
    await recorder.step({ tool: "france-travail" }, async () => []);
    await recorder.step({ tool: "france-travail" }, async () => []);
    await recorder.step({ tool: "fantastic-jobs" }, async () => []);
    for (let offer = 1; offer <= 30; offer++) {
      const read = offer <= 10 ? "greenhouse" : offer <= 15 ? "lever" : offer <= 20 ? "apec" : "job-site";
      await recorder.step({ tool: read }, async () => offer).catch(() => undefined);
      await recorder.aiFor("read_job_page").generate({ task: "offer_analysis", candidateId: null, prompt: `Page ${offer}` });
      await recorder.step({ rule: "offer_dedup" }, () => true);
      await recorder.step({ rule: "offer_freshness" }, () => true);
      await recorder.step({ rule: "match_score" }, () => 70);
      recorder.site(`https://jobs.example${offer % 4}.com/offre/${offer}`);
    }
    await recorder.step({ tool: "job-site" }, () => Promise.reject(new Error("timeout"))).catch(() => undefined);

    const provenance = recorder.provenance();

    const calls = 1 + plan.queries.length + 3 + 30 * 5 + 1;
    expect(provenance.steps.reduce((sum, step) => sum + step.count, 0)).toBe(calls);
    expect(calls).toBeGreaterThan(150);
    expect(provenance.steps.length).toBeLessThanOrEqual(36);
    expect(provenance.steps.map((step) => [step.kind === "ai" ? step.task : step.kind === "tool" ? step.tool : step.rule, step.outcome, step.count])).toEqual([
      ["job_titles", "ok", 1],
      ["web_search", "ok", plan.queries.length],
      ["france-travail", "ok", 2],
      ["fantastic-jobs", "ok", 1],
      ["greenhouse", "ok", 10],
      ["offer_analysis", "ok", 30],
      ["offer_dedup", "ok", 30],
      ["offer_freshness", "ok", 30],
      ["match_score", "ok", 30],
      ["lever", "ok", 5],
      ["apec", "ok", 5],
      ["job-site", "ok", 10],
      ["job-site", "failed", 1],
    ]);
    const analysis = provenance.steps.find((step) => step.kind === "ai" && step.task === "offer_analysis");
    expect(analysis).toMatchObject({ activity: "read", tokens: { input: 30 * 150, output: 30 * 20 } });
    expect(provenance.sites).toHaveLength(4);
    expect(readProvenance(JSON.parse(JSON.stringify(provenance)))).toEqual(provenance);
  });
});
