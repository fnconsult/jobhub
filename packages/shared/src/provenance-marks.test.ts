import { describe, expect, expectTypeOf, it } from "vitest";
import en from "./i18n/locales/en.json";
import fr from "./i18n/locales/fr.json";
import { markOf, markOfTool, type ProvenanceMark, STEP_LABELS, stepLabel } from "./provenance-marks";
import { type LogoEntity, toolById, TOOLS, type Tool } from "./tools";

describe("a Tool's logo (ADR-0126, which amends #318)", () => {
  it("is its Official domain's Entity Logo, which Jobbbox serves: no Tool carries a logo file of its own any more", () => {
    for (const tool of TOOLS as readonly Tool[]) expect(tool, tool.id).not.toHaveProperty("logo");
    expect(toolById("france-travail")?.officialDomain).toBe("francetravail.fr");
  });

  it("can only be a domain, never an address: the browser never loads a third party's favicon", () => {
    expectTypeOf<Tool["officialDomain"]>().toEqualTypeOf<string | null>();
    expectTypeOf<NonNullable<ProvenanceMark["entity"]>>().toEqualTypeOf<LogoEntity>();
  });
});

describe("what AI Activity shows for an element of a Provenance", () => {
  it("is 👤 for the Candidate's data", () => {
    expect(markOf({ kind: "candidate", links: ["/profils/4b1c"] })).toEqual({ glyph: "👤" });
  });

  it("is 🌐 for a site, with its domain in text", () => {
    expect(markOf({ kind: "web", domain: "apec.fr", links: [] })).toEqual({ glyph: "🌐", text: "apec.fr" });
  });

  it("is « J » for Jobbbox's rules", () => {
    expect(markOf({ kind: "rules", activity: "compute", rule: "match_score", ms: 2, at: "2026-10-23T10:00:00.000Z", outcome: "ok", count: 1 })).toEqual({ glyph: "J" });
  });

  it("is a Tool's name, with the Entity Logo of its Official domain (ADR-0126)", () => {
    const step = { kind: "tool", activity: "search", tool: "fantastic-jobs", ms: 400, at: "2026-10-23T10:00:00.000Z", outcome: "ok", count: 1 } as const;
    expect(markOf(step)).toEqual({ text: "Fantastic.jobs", entity: { name: "Fantastic.jobs", domain: "fantastic.jobs" } });
    expect(markOf({ ...step, tool: "france-travail" })).toEqual({ text: "France Travail", entity: { name: "France Travail", domain: "francetravail.fr" } });
  });

  it("is a State service's name with its Monogram, never the Marianne (#318 §7)", () => {
    const step = { kind: "tool", activity: "read", tool: "recherche-entreprises", ms: 400, at: "2026-10-23T10:00:00.000Z", outcome: "ok", count: 1 } as const;
    expect(markOf(step)).toEqual({ text: "recherche-entreprises.api.gouv.fr", entity: { name: "recherche-entreprises.api.gouv.fr", domain: null } });
  });

  it("is a Coach Action's group in text, with no Entity Logo: Jobbbox's own code keeps its glyph", () => {
    const step = { kind: "tool", activity: "act", tool: "applications", ms: 4, at: "2026-10-23T10:00:00.000Z", outcome: "ok", count: 1 } as const;
    expect(markOf(step)).toEqual({ text: "Candidatures" });
  });

  it("is the provider's name for an AI step, by the Tool that served it, with its Entity Logo", () => {
    const step = { kind: "ai", activity: "write", task: "writing", provider: "anthropic", endpoint: "bedrock eu-north-1", model: "anthropic.claude-opus-5", ms: 4000, at: "2026-10-23T10:00:00.000Z", outcome: "ok", count: 1 } as const;
    expect(markOf(step)).toEqual({ text: "Claude (AWS Bedrock)", entity: { name: "Claude (AWS Bedrock)", domain: "aws.amazon.com" } });
    expect(markOf({ ...step, provider: undefined, endpoint: undefined, model: undefined })).toEqual({});
  });
});

describe("a Tool credited where its data is shown, as France Travail beside La Bonne Boite's companies (#409)", () => {
  const franceTravail = toolById("france-travail")!;

  it("is its name with the Entity Logo of its Official domain: the same AI Activity shows", () => {
    expect(markOfTool(franceTravail)).toEqual({ text: "France Travail", entity: { name: "France Travail", domain: "francetravail.fr" } });
  });

  it("is its name with its Monogram where it has no Official domain; nothing for an unknown Tool", () => {
    expect(markOfTool({ ...franceTravail, officialDomain: null })).toEqual({ text: "France Travail", entity: { name: "France Travail", domain: null } });
    expect(markOfTool(undefined)).toEqual({});
  });
});

describe("what AI Activity calls a step while it runs (#328)", () => {
  const at = "2026-10-23T10:00:00.000Z";

  it("is its Activity's label", () => {
    expect(stepLabel({ kind: "ai", activity: "think_write", task: "coaching", at })).toBe("think_write");
    expect(stepLabel({ kind: "tool", activity: "read", tool: "job-site", at })).toBe("read");
    expect(stepLabel({ kind: "rules", activity: "compute", rule: "match_score", at })).toBe("compute");
  });

  it("is « Consulte vos données » for a Coach Action that reads, « Prépare une proposition » for one that proposes (#726)", () => {
    expect(stepLabel({ kind: "tool", activity: "act", tool: "job-site", at })).toBe("act");
    expect(stepLabel({ kind: "tool", activity: "act", tool: "job-site", proposes: true, at })).toBe("propose");
    expect(fr.aiActivity.steps.act).toBe("Consulte vos données");
    expect(fr.aiActivity.steps.propose).toBe("Prépare une proposition");
  });

  it("is a check for a Guardrail's, whatever its Activity", () => {
    expect(stepLabel({ kind: "ai", activity: "think", task: "guardrail", at })).toBe("check");
  });

  it("has words in every interface language", () => {
    for (const locale of [fr, en]) for (const label of STEP_LABELS) expect(locale.aiActivity.steps[label], label).toEqual(expect.any(String));
  });

  it("has its result in words in every interface language, one and many (« 1 page lue », « 12 pages lues »)", () => {
    for (const locale of [fr, en]) {
      const results: Record<string, string> = locale.aiActivity.live.result;
      for (const label of STEP_LABELS) for (const plural of ["one", "other"]) expect(results[`${label}_${plural}`], `${label}_${plural}`).toContain("{{count}}");
    }
  });
});
