// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import "@/design/testing";
import { EmployerFacts } from "./EmployerFacts";

const shown = (node: React.ReactNode) => render(<p>{node}</p>).container.firstElementChild as HTMLElement;

describe("EmployerFacts (ADR-0126, #1265)", () => {
  it("puts the employer first, its logo before its name, then the other facts joined by « · »", () => {
    const facts = shown(<EmployerFacts employer="Groupe Sorelis" domain="sorelis.fr" facts={["Lyon", null, "CDI"]} />);
    expect(facts.textContent).toBe("Groupe Sorelis · Lyon · CDI");
    expect(facts.querySelector(".ds-entity-name img")!.getAttribute("src")).toBe("/logos/d/sorelis.fr.png?s=64");
    expect(facts.querySelector<HTMLElement>(".ds-entity-logo")!.dataset.size).toBe("sm");
  });

  it("shows the Monogram with no domain, at the size asked", () => {
    const facts = shown(<EmployerFacts employer="Groupe Sorelis" domain={null} facts={["Lyon"]} size="md" />);
    expect(facts.querySelector<HTMLElement>(".ds-entity-logo")!.dataset.monogram).toMatch(/^monogram[1-8]$/);
    expect(facts.querySelector<HTMLElement>(".ds-entity-logo")!.dataset.size).toBe("md");
  });

  it("has no logo with no employer, and nothing with no fact", () => {
    expect(shown(<EmployerFacts employer={null} domain="sorelis.fr" facts={["Lyon", "CDI"]} />).innerHTML).toBe("Lyon · CDI");
    expect(shown(<EmployerFacts employer="  " domain={null} />).innerHTML).toBe("");
  });
});
