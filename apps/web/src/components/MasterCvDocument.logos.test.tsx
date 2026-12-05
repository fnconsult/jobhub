// @vitest-environment jsdom
import type { MasterCvContent } from "@jobhub/shared";
import { monogramOf } from "@jobhub/shared";
import { describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { MasterCvDocument } from "./MasterCvDocument";

vi.mock("next/navigation", () => ({ usePathname: () => "/profils/p1", useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const job = (title: string, employer: string) => ({ title, employer, location: "Paris", period: "2020 – 2024", description: "" });

const content: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Directrice de BU",
  email: "",
  phone: "",
  location: "",
  summary: "",
  experience: [job("Directrice de BU", "Groupe Sorelis"), job("Consultante indépendante", "")],
  education: [],
  skills: [],
  languages: [],
};

describe("the Master CV's jobs (ADR-0126 point 8)", () => {
  it("show their employer's Monogram, never a logo: the employers are the Candidate's data", () => {
    const { container } = renderInFrench(<MasterCvDocument profileId="p1" version={3} savedOn={null} content={content} />);
    const marks = [...container.querySelectorAll<HTMLElement>(".cv-job .ds-entity-logo")];
    expect(marks.map((mark) => mark.textContent)).toEqual(["GS", "CI"]);
    expect(marks.map((mark) => mark.dataset.monogram)).toEqual([monogramOf("Groupe Sorelis").colour, monogramOf("Consultante indépendante").colour]);
    expect(container.querySelector(".cv-job img")).toBeNull();
    for (const mark of marks) expect(mark.getAttribute("aria-hidden")).toBe("true");
  });
});
