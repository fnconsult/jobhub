/**
 * What AI Activity shows for each element of a Provenance (#318, #320): a Tool's name, beside the Entity Logo of its
 * Official domain, which Jobbbox serves (ADR-0126, which amends #318: no written permission needed, never a third-party
 * favicon); Jobbbox's own glyphs for the rest.
 *
 *   markOf(site)   👤 the Candidate's data, 🌐 a site (its domain in text)
 *   markOf(step)   « J » Jobbbox's rules; a Tool's or AI provider's name, with its Entity Logo
 *   markOfTool(t)  a Tool's name and Entity Logo, wherever its data is credited (France Travail beside La Bonne Boite's
 *                  Target Companies, #409): one `officialDomain`, so its logo shows everywhere
 *
 * And what a step is called while it runs (#328), beside its Activity's glyph: `stepLabel(step)`, worded by
 * `aiActivity.steps.<label>` in every interface language.
 */
import { ACTIVITIES, type ProvenanceSite, type ProvenanceStep, type StartedStep } from "./provenance";
import { entityOfTool, toolById, toolOfUsage, type LogoEntity, type Tool } from "./tools";

/** Jobbbox's own glyphs. */
export const PROVENANCE_GLYPHS = { candidate: "👤", site: "🌐", rules: "J" } as const;

export interface ProvenanceMark {
  /** The entity whose Entity Logo stands beside the text: a Tool's (its Monogram where it has no Official domain). */
  entity?: LogoEntity;
  glyph?: (typeof PROVENANCE_GLYPHS)[keyof typeof PROVENANCE_GLYPHS];
  /** A proper name or a domain, shown as it is. */
  text?: string;
}

/** What AI Activity shows for a site or a step: nothing for an AI step whose provider is not known (it failed first). */
export function markOf(element: ProvenanceSite | ProvenanceStep): ProvenanceMark {
  switch (element.kind) {
    case "candidate":
      return { glyph: PROVENANCE_GLYPHS.candidate };
    case "web":
      return { glyph: PROVENANCE_GLYPHS.site, text: element.domain };
    case "rules":
      return { glyph: PROVENANCE_GLYPHS.rules };
    case "tool":
      return markOfTool(toolById(element.tool));
    case "ai":
      return element.provider ? markOfTool(toolOfUsage({ table: "ai_usage", provider: element.provider, endpoint: element.endpoint ?? "" })) : {};
  }
}

/**
 * A Tool's name, with its Entity Logo (ADR-0126 point 5); a Coach Action's group without one, as Jobbbox's own code;
 * nothing for an unknown Tool.
 */
export function markOfTool(tool: Tool | undefined): ProvenanceMark {
  if (!tool) return {};
  const entity = entityOfTool(tool);
  return entity ? { text: tool.name, entity } : { text: tool.name };
}

/** What a running step is called: its Activity, a Guardrail's check, or a Coach Action's proposal. */
export const STEP_LABELS = [...ACTIVITIES, "check", "propose"] as const;
export type StepLabel = (typeof STEP_LABELS)[number];

/**
 * What AI Activity calls a step while it runs: its Activity's label, « Vérification » for a Guardrail's check; a Coach
 * Action's (`act`) is « Consulte vos données » when it reads, « Prépare une proposition » when it proposes (#726).
 */
export function stepLabel(step: StartedStep | ProvenanceStep): StepLabel {
  if (step.kind === "ai" && step.task === "guardrail") return "check";
  if (step.kind === "tool" && step.activity === "act" && step.proposes) return "propose";
  return step.activity;
}
