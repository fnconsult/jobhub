import type { Provenance, ProvenanceStep } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { activityElement } from "./pane";

const at = "2026-10-23T08:40:00.000Z";
const ai = (overrides: Partial<Extract<ProvenanceStep, { kind: "ai" }>>): ProvenanceStep => ({
  kind: "ai",
  activity: "think_write",
  task: "coaching",
  provider: "anthropic",
  endpoint: "bedrock eu-north-1",
  model: "anthropic.claude-opus-5",
  tokens: { input: 1500, output: 300 },
  ms: 4200,
  at,
  outcome: "ok",
  count: 1,
  ...overrides,
});
const tool = (ms: number, count = 1): ProvenanceStep => ({ kind: "tool", activity: "read", tool: "job-site", ms, at, outcome: "ok", count });
const provenance = (steps: ProvenanceStep[], overrides: Partial<Provenance> = {}): Provenance => ({ v: 1, steps, sites: [], startedAt: at, wallMs: 5000, ...overrides });

/** `/offres/[id]`: the offer, found by a web search, its page read, then read by Claude Haiku. */
const offer = provenance(
  [
    ai({ activity: "web_search", task: "web_search", provider: "perplexity", endpoint: "api.perplexity.ai", model: "sonar", tokens: { input: 300, output: 800 }, ms: 4100 }),
    tool(900),
    ai({ activity: "read", task: "offer_analysis", model: "anthropic.claude-haiku-4-5", tokens: { input: 6000, output: 700 }, ms: 3900 }),
  ],
  { sites: [{ kind: "web", domain: "welcometothejungle.com", links: ["https://www.welcometothejungle.com/fr/companies/seb/jobs/daf-lyon"] }], wallMs: 9100 },
);
/** A Coach reply about it: Claude Opus 5, which read the offer's page again (two reads folded into one step), and a Guardrail check by Claude Haiku. */
const reply = provenance([ai({}), tool(600, 2), ai({ activity: "think", task: "guardrail", model: "anthropic.claude-haiku-4-5", tokens: { input: 1800, output: 200 }, ms: 1500 })], {
  sites: [
    { kind: "web", domain: "welcometothejungle.com", links: ["https://www.welcometothejungle.com/fr/companies/seb/jobs/daf-lyon", "https://www.welcometothejungle.com/fr/companies/seb"] },
    { kind: "candidate", links: ["/profils"] },
  ],
  startedAt: "2026-10-23T08:45:00.000Z",
  wallMs: 6400,
});

/** What an element served, its Provenance kept. */
const served = (element: ReturnType<typeof activityElement>) => element.served!;

describe("an AI Activity element, read from its Provenance (#332)", () => {
  it("sums each model's tokens and time across its steps, and keeps its tokens and its wall-clock time", () => {
    const element = served(activityElement("coach_reply", reply));

    expect(element.models.map(({ name, tokens, ms }) => ({ name, tokens, ms }))).toEqual([
      { name: "Claude Opus 5", tokens: 1800, ms: 4200 },
      { name: "Claude Haiku 4.5", tokens: 2000, ms: 1500 },
    ]);
    // Wall-clock: its start to its end; never the steps' times added up.
    expect({ tokens: element.tokens, ms: element.ms }).toEqual({ tokens: 3800, ms: 6400 });
    expect({ tokens: served(activityElement("job_offer", offer)).tokens, ms: served(activityElement("job_offer", offer)).ms }).toEqual({ tokens: 1100 + 6700, ms: 9100 });
  });

  it("sums each Tool's calls", () => {
    expect(served(activityElement("coach_reply", reply)).tools).toEqual([{ name: "Sites d'emploi", entity: { name: "Sites d'emploi", domain: null }, ms: 600 }]);
  });

  it("names each model for people, with where it ran, its raw id kept for the tooltip, and the EU AI Consent or outside-EU route", () => {
    const consent = provenance([ai({ provider: "mistral", endpoint: "api.eu.mistral.ai", model: "mistral-large-latest", euAiConsent: true }), ai({ provider: "anthropic", endpoint: "api.anthropic.com" })]);

    expect(served(activityElement("coach_reply", consent)).models).toEqual([
      { name: "Mistral Large", entity: { name: "Mistral AI", domain: "mistral.ai" }, ids: ["mistral-large-latest"], where: { fr: "Mistral AI · UE", en: "Mistral AI · EU" }, euAiConsent: true, outsideEu: false, tokens: 1800, ms: 4200 },
      { name: "Claude Opus 5", entity: { name: "Anthropic", domain: "anthropic.com" }, ids: ["anthropic.claude-opus-5"], where: { fr: "API Anthropic · hors UE", en: "Anthropic API · outside the EU" }, euAiConsent: false, outsideEu: true, tokens: 1800, ms: 4200 },
    ]);
  });

  it("keeps each Provenance site once, with the pages it read", () => {
    expect(served(activityElement("coach_reply", reply)).sites).toEqual([
      { kind: "web", domain: "welcometothejungle.com", links: ["https://www.welcometothejungle.com/fr/companies/seb/jobs/daf-lyon", "https://www.welcometothejungle.com/fr/companies/seb"] },
      { kind: "candidate", links: ["/profils"] },
    ]);
  });

  it("is « modèle non enregistré » when its Provenance was not kept: nothing served", () => {
    expect(activityElement("job_search", null, { at: "2026-10-20T08:00:00.000Z" })).toEqual({ kind: "job_search", at: "2026-10-20T08:00:00.000Z", end: { state: "done" }, served: null });
  });

  it("knows no time for a Coach reply saved before Provenance (its times unknown), but counts its tokens", () => {
    const partial = served(activityElement("coach_reply", provenance([ai({ endpoint: undefined, ms: 0 })], { wallMs: 0 })));

    expect(partial.models).toMatchObject([{ name: "Claude Opus 5", where: null, tokens: 1800, ms: null }]);
    expect({ tokens: partial.tokens, ms: partial.ms }).toEqual({ tokens: 1800, ms: null });
  });

  it("dates each element by when its action started, else by the date it was made", () => {
    expect(activityElement("coach_reply", reply).at).toBe("2026-10-23T08:45:00.000Z");
    expect(activityElement("job_offer", null, { at: "2026-10-01T08:00:00.000Z" }).at).toBe("2026-10-01T08:00:00.000Z");
    expect(activityElement("job_offer", null).at).toBeNull();
  });

  it("shows Jobbbox's rules as a Tool of its own, with their time", () => {
    const scored = provenance([{ kind: "rules", activity: "compute", rule: "match_score", ms: 12, at, outcome: "ok", count: 1 }]);

    expect(served(activityElement("job_offer", scored)).tools).toEqual([{ name: null, ms: 12 }]);
  });

  it("names no model and counts no token for a Coach Action's step (`act`, #726), as for « Calcul »: its Tool by name", () => {
    // A Routes locales Tool (a Coach Action's group) arrives with #713: any Tool of the catalog stands for it here.
    const acted = (proposes?: true): ProvenanceStep => ({ kind: "tool", activity: "act", tool: "job-site", ms: 40, at, outcome: "ok", count: 1, ...(proposes ? { proposes } : {}) });
    const answered = provenance([ai({}), acted(), acted(true)]);
    const element = served(activityElement("coach_reply", answered));

    expect(element.models.map(({ name, tokens }) => ({ name, tokens }))).toEqual([{ name: "Claude Opus 5", tokens: 1800 }]);
    expect(element.tokens).toBe(1800);
    expect(element.tools).toEqual([{ name: "Sites d'emploi", entity: { name: "Sites d'emploi", domain: null }, ms: 80 }]);
  });

  describe("each element's end state (#368)", () => {
    it("is stopped when one of its steps was stopped, ended when its action ended", () => {
      const stopped = provenance([ai({}), tool(600), ai({ activity: "read", task: "offer_analysis", outcome: "stopped", tokens: undefined, ms: 300 })], {
        startedAt: "2026-10-23T10:00:00.000Z",
        wallMs: 4 * 60 * 1000,
      });

      expect(activityElement("job_search", stopped).end).toEqual({ state: "stopped", at: "2026-10-23T10:04:00.000Z", reason: null });
    });

    it("is failed when its action failed (a Job Search's status), with its Failure Reason's wording", () => {
      const run = provenance([ai({ activity: "web_search", task: "web_search", outcome: "failed", tokens: undefined }), tool(900)], { startedAt: "2026-10-23T12:00:00.000Z", wallMs: 4 * 60 * 1000 });

      expect(activityElement("job_search", run, { ended: { state: "failed", reason: "jobSearch.failureReasons.discovery_failed" } }).end).toEqual({
        state: "failed",
        at: "2026-10-23T12:04:00.000Z",
        reason: "jobSearch.failureReasons.discovery_failed",
      });
    });

    it("is failed, at no known time, when its action failed before any Provenance was kept", () => {
      expect(activityElement("job_search", null, { at: "2026-10-23T12:00:00.000Z", ended: { state: "failed", reason: null } })).toMatchObject({
        end: { state: "failed", at: null, reason: null },
        served: null,
      });
    });

    it("is failed when the step that wrote it failed: without it, it is incomplete", () => {
      const written = provenance([ai({ activity: "web_search", task: "web_search" }), ai({ activity: "write", task: "writing", outcome: "failed", tokens: undefined })], {
        startedAt: "2026-10-23T12:00:00.000Z",
        wallMs: 4 * 60 * 1000,
      });

      expect(activityElement("tailored_documents", written).end).toEqual({ state: "failed", at: "2026-10-23T12:04:00.000Z", reason: null });
    });

    it("is done when a step it did without failed: a Guardrail that could not check, one source of many", () => {
      const reply = provenance([ai({ activity: "think", task: "guardrail", outcome: "failed", tokens: undefined }), ai({}), { kind: "tool", activity: "search", tool: "france-travail", ms: 300, at, outcome: "failed", count: 1 }]);

      expect(activityElement("coach_reply", reply).end).toEqual({ state: "done" });
    });

    it("is done for a Provenance kept before Outcomes meant anything but ok, and for none kept", () => {
      expect(activityElement("coach_reply", provenance([ai({ endpoint: undefined, ms: 0 })], { wallMs: 0 })).end).toEqual({ state: "done" });
      expect(activityElement("coach_reply", null).end).toEqual({ state: "done" });
    });

    it("still counts what a stopped or failed element spent", () => {
      const stopped = provenance([ai({ tokens: { input: 1000, output: 200 } }), ai({ activity: "read", task: "offer_analysis", outcome: "stopped", tokens: undefined })], { wallMs: 3000 });
      const failed = provenance([ai({ provider: "mistral", endpoint: "api.eu.mistral.ai", model: "mistral-large-latest", tokens: { input: 400, output: 100 } })], { wallMs: 2000 });

      const elements = [activityElement("job_search", stopped), activityElement("job_search", failed, { ended: { state: "failed", reason: null } })];

      expect(elements.map((element) => element.end.state)).toEqual(["stopped", "failed"]);
      expect(elements.map((element) => ({ tokens: element.served!.tokens, ms: element.served!.ms }))).toEqual([
        { tokens: 1200, ms: 3000 },
        { tokens: 500, ms: 2000 },
      ]);
    });

    it("is stopped rather than failed when a step was stopped", () => {
      const run = provenance([ai({ outcome: "stopped", tokens: undefined })]);

      expect(activityElement("job_search", run, { ended: { state: "failed", reason: "jobSearch.failureReasons.other" } }).end).toMatchObject({ state: "stopped" });
    });
  });

  it("holds no cost, prompt, AI task, Playbook Agent, Outcome or internal id: only what Activity shows", () => {
    const shown = JSON.stringify([activityElement("job_offer", offer, { name: "DAF Lyon" }), activityElement("coach_reply", reply)]);

    expect(shown).not.toMatch(/coaching|guardrail|offer_analysis|web_search|playbook|outcome|"ok"|eur|cost|prompt|[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });
});
