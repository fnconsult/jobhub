// @vitest-environment jsdom
import type { Provenance } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { renderInFrench } from "@/design/testing";
import { ProvenanceLine } from "./ProvenanceLine";

const at = "2026-12-05T10:40:00.000Z";

/** An AI Coach reply that searched the web with Tavily, read a page, and was written by Claude on Bedrock. */
const reply: Provenance = {
  v: 1,
  steps: [
    { kind: "tool", activity: "web_search", tool: "tavily", ms: 900, at, outcome: "ok", count: 1 },
    { kind: "tool", activity: "read", tool: "recherche-entreprises", ms: 300, at, outcome: "ok", count: 1 },
    { kind: "ai", activity: "think_write", task: "coaching", provider: "anthropic", endpoint: "bedrock eu-north-1", model: "anthropic.claude-opus-5", tokens: { input: 1500, output: 600 }, ms: 4200, at, outcome: "ok", count: 1 },
  ],
  sites: [{ kind: "web", domain: "airbus.com", links: ["https://www.airbus.com/fr/careers"] }],
  startedAt: at,
  wallMs: 6400,
};

describe("the Provenance line under an AI Coach reply, with its providers' logos (ADR-0126 point 5, #1271)", () => {
  it("shows the model with its provider's Entity Logo and each Tool with its vendor's, all served by Jobbbox", () => {
    const { container } = renderInFrench(<ProvenanceLine provenance={reply} at={at} />);
    const line = container.querySelector(".provenance-line")!;
    expect([...line.querySelectorAll(".ds-entity-name img")].map((img) => img.getAttribute("src"))).toEqual(["/logos/d/anthropic.com.png?s=64", "/logos/d/tavily.com.png?s=64"]);
    // The Provenance site keeps its own logo (#1269, ADR-0129), apart from the providers'.
    expect([...line.querySelectorAll("img")].map((img) => img.getAttribute("src"))).toContain("/logos/d/airbus.com.png?s=64");
    expect(line.textContent).toContain("Claude Opus 5");
    expect(line.textContent).toContain("Tavily");
  });

  it("shows a State service with its Monogram, never the Marianne (#318 §7)", () => {
    const { container } = renderInFrench(<ProvenanceLine provenance={reply} at={at} />);
    const state = [...container.querySelectorAll(".ds-entity-name")].find((name) => name.textContent!.includes("recherche-entreprises.api.gouv.fr"))!;
    expect(state.querySelector("img")).toBeNull();
    expect(state.querySelector(".ds-entity-logo")!.hasAttribute("data-monogram")).toBe(true);
  });
});
