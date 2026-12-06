// @vitest-environment jsdom
import { createI18n } from "@jobhub/shared/i18n";
import { describe, expect, it, vi } from "vitest";
import type { AgendaItem } from "@/agenda";
import { renderInFrench } from "@/design/testing";
import { AgendaList, formatsFor } from "./AgendaViews";

vi.mock("next/navigation", () => ({ usePathname: () => "/agenda", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const NOW = new Date("2026-11-02T08:00:00Z");
const t = createI18n("fr").t;
const formats = formatsFor("fr", NOW);
const interview = (id: string, more: Partial<Extract<AgendaItem, { kind: "interview" }>>): AgendaItem => ({
  kind: "interview",
  id,
  applicationId: `a-${id}`,
  jobTitle: "DAF H/F",
  scheduledAt: new Date("2026-11-04T09:00:00Z"),
  durationMinutes: null,
  format: null,
  place: "",
  reschedules: [],
  ...more,
});

describe("the Agenda's Interviews and their employer (ADR-0126, #1265)", () => {
  it("show the employer's logo beside its name, or its Monogram with no domain, and none with no employer", () => {
    const items = [
      interview("known", { employer: "Atelier Exemple", employerDomain: "atelier-exemple.test" }),
      interview("unknown", { employer: "Globex", employerDomain: null }),
      interview("none", {}),
    ];
    const { container } = renderInFrench(<AgendaList days={[{ day: "2026-11-04", items }]} past={false} withdrawable={new Set()} formats={formats} t={t} />);
    const [known, unknown, none] = [...container.querySelectorAll("li.agenda-item")];

    const employer = known!.querySelector(".agenda-item-employer .ds-entity-name")!;
    expect(employer.textContent).toBe("Atelier Exemple");
    expect(employer.querySelector<HTMLElement>(".ds-entity-logo")!.dataset.size).toBe("sm");
    expect(employer.querySelector("img")!.getAttribute("src")).toBe("/logos/d/atelier-exemple.test.png?s=64");
    expect(unknown!.querySelector<HTMLElement>(".agenda-item-employer .ds-entity-logo")!.dataset.monogram).toMatch(/^monogram[1-8]$/);
    expect(unknown!.querySelector(".agenda-item-employer .ds-entity-name__text")!.textContent).toBe("Globex");
    expect(none!.querySelector(".ds-entity-logo")).toBeNull();
  });
});
