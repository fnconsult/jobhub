// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ApplicationsMenuRow } from "@/applications/menu";
import { renderInFrench } from "@/design/testing";
import { ApplicationEntries } from "./ApplicationEntries";

vi.mock("next/navigation", () => ({ usePathname: () => "/candidatures", useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }) }));

function row(id: string, overrides: Partial<ApplicationsMenuRow> = {}): ApplicationsMenuRow {
  return {
    id,
    title: `Poste ${id}`,
    employer: "Atlantique Agro",
    employerDomain: null,
    status: "applied",
    matchScore: 72,
    matchScoreCompared: null,
    toHandle: null,
    expired: false,
    reportedByYou: false,
    postedAt: "2026-12-03T09:00:00.000Z",
    savedAt: "2026-12-05T10:00:00.000Z",
    nextInterviewAt: null,
    profileName: "Acheteuse",
    url: null,
    site: null,
    ...overrides,
  };
}

const card = (name: string) => screen.getByRole("listitem", { name });

describe("Mes candidatures' cards (#1325), each Application as the Boîte de réception draws an entry", () => {
  it("names each card by its title, its employer and its status, and opens the Application from its one link", () => {
    renderInFrench(<ApplicationEntries rows={[row("a1", { title: "Acheteuse industrielle" }), row("a2", { title: "Acheteuse projets", employer: null, status: "to_apply" })]} />);

    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    const first = card("Acheteuse industrielle, Atlantique Agro, Postulée");
    const links = within(first).getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("/candidatures/a1");
    expect(within(first).getByRole("link", { name: "Acheteuse industrielle, Atlantique Agro, Postulée" })).toBe(links[0]);
    expect(within(card("Acheteuse projets, À postuler")).getByRole("link").getAttribute("href")).toBe("/candidatures/a2");
  });

  it("shows its Match Score on the Boîte de réception's scale, « — n.c. » when it is not computable", () => {
    renderInFrench(<ApplicationEntries rows={[row("a1", { title: "A", matchScore: 85 }), row("a2", { title: "B", matchScore: 65 }), row("a3", { title: "C", matchScore: null })]} />);

    const scores = screen.getAllByRole("img");
    expect(scores.map((score) => score.getAttribute("aria-label"))).toEqual(["Match Score 85", "Match Score 65", "Match Score non calculable"]);
    expect(screen.getAllByRole("listitem").map((item) => item.dataset.tier)).toEqual(["not_to_miss", "to_look_at", "less_suited"]);
    expect(scores[2]!.textContent).toBe("—n.c.");
  });

  it("shows no figure for an incomplete Match Score, « — incomplet », naming how many criteria were compared (#1376)", () => {
    renderInFrench(<ApplicationEntries rows={[row("a1", { title: "A", matchScore: null, matchScoreCompared: 1 })]} />);

    const [score] = screen.getAllByRole("img");
    expect(score!.getAttribute("aria-label")).toBe("Match Score incomplet : 1 critère sur 5 comparé");
    expect(score!.textContent).toBe("—incomplet");
    expect(screen.getByRole("listitem").dataset.tier).toBe("less_suited");
  });

  it("dates each card by its Job Offer's publication, else by the day it was saved, and by its next Interview", () => {
    renderInFrench(
      <ApplicationEntries
        rows={[
          row("a1", { title: "Publiée", postedAt: "2026-12-02T23:30:00.000Z" }),
          row("a2", { title: "Enregistrée", postedAt: null, status: "interview", nextInterviewAt: "2026-12-17T13:30:00.000Z" }),
        ]}
       
      />,
    );

    // 23:30 UTC on 2 December is 3 December in Paris.
    expect(within(card("Publiée, Atlantique Agro, Postulée")).getByText("publiée le 3 déc.")).toBeTruthy();
    const saved = card("Enregistrée, Atlantique Agro, Entretien");
    expect(within(saved).getByText("enregistrée le 5 déc.")).toBeTruthy();
    expect(within(saved).getByText("Entretien le 17 déc.")).toBeTruthy();
  });

  it("chips its Profile, what is à traiter, and an Expired Job Offer or one the Candidate reported", () => {
    renderInFrench(
      <ApplicationEntries
        rows={[
          row("a1", { title: "Relance", toHandle: "follow_up" }),
          row("a2", { title: "Silence", toHandle: "abandon_suggestion" }),
          row("a3", { title: "Expirée", expired: true }),
          row("a4", { title: "Signalée", expired: true, reportedByYou: true }),
        ]}
       
      />,
    );

    expect(within(card("Relance, Atlantique Agro, Postulée")).getByText("Acheteuse")).toBeTruthy();
    expect(within(card("Relance, Atlantique Agro, Postulée")).getByText("Relance prête")).toBeTruthy();
    expect(within(card("Silence, Atlantique Agro, Postulée")).getByText("Toujours sans réponse")).toBeTruthy();
    expect(within(card("Expirée, Atlantique Agro, Postulée")).getByText("Offre expirée")).toBeTruthy();
    const reported = card("Signalée, Atlantique Agro, Postulée");
    expect(within(reported).getByText("Signalée indisponible")).toBeTruthy();
    expect(within(reported).queryByText("Offre expirée")).toBeNull();
  });

  it("links the offer's own address through the Exit Page, a link of its own beside the card's", async () => {
    renderInFrench(<ApplicationEntries rows={[row("a1", { title: "Acheteuse", url: "https://emploi.example.org/offre/1", site: "emploi.example.org" })]} />);

    const links = within(card("Acheteuse, Atlantique Agro, Postulée")).getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[1]!.textContent).toBe("Voir l'offre sur emploi.example.org");
    expect(links[1]!.getAttribute("href")).toMatch(/^\/sortie\?/);

    // The keyboard: the card's link, then the offer's, once each.
    await userEvent.tab();
    expect(document.activeElement).toBe(links[0]);
    await userEvent.tab();
    expect(document.activeElement).toBe(links[1]);
  });
});
