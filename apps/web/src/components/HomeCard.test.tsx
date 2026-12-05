// @vitest-environment jsdom
import { createI18n } from "@jobhub/shared/i18n";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HomeCard } from "./HomeCard";

const fr = createI18n("fr").t;
const en = createI18n("en").t;

const link = (name: string) => screen.getByRole("link", { name }).getAttribute("href");

describe("the web home page's card in its Introduction (#983), as the app's (#979)", () => {
  afterEach(cleanup);

  it("« Votre point du jour »: each line a link to its page, what it is about under it, in the app's order", () => {
    render(
      <HomeCard
        card={{
          kind: "today",
          lines: [
            { kind: "offersToHandle", count: 3 },
            { kind: "interview", scheduledAt: "2026-11-12T14:00:00.000Z", applicationId: "a-1", jobTitle: "Responsable qualité", employer: "Aéroline", employerDomain: "aeroline.test" },
            { kind: "followUps", count: 3, titles: ["Chef de projet · Norelec", "Acheteur · Vialis"], applicationId: null },
            { kind: "resume", conversationId: "c-1", title: "Préparer mon pitch", lastMessageAt: "2026-11-11T10:00:00.000Z" },
          ],
        }}
        t={fr}
        locale="fr"
      />,
    );
    const card = screen.getByRole("region", { name: "Votre point du jour" });
    expect(within(card).getAllByRole("link").map((line) => line.textContent)).toEqual([
      "3 offres à traiter",
      "Entretien le jeudi 12 novembre à 15:00",
      "3 candidatures à relancer",
      "Reprendre « Préparer mon pitch »",
    ]);
    expect(link("3 offres à traiter")).toBe("/recherches");
    expect(link("Entretien le jeudi 12 novembre à 15:00")).toBe("/candidatures/a-1/entretiens");
    expect(link("3 candidatures à relancer")).toBe("/candidatures");
    expect(link("Reprendre « Préparer mon pitch »")).toBe("/conversations/c-1");
    expect(within(card).getByText("Responsable qualité · Aéroline")).toBeTruthy();
    // The employer's logo before what the Interview is about (ADR-0126, #1265).
    const logo = within(card).getByText("Responsable qualité · Aéroline").closest(".ds-entity-name")!.querySelector<HTMLElement>(".ds-entity-logo")!;
    expect(logo.dataset.size).toBe("sm");
    expect(logo.querySelector("img")!.getAttribute("src")).toBe("/logos/d/aeroline.test.png?s=64");
    expect(within(card).getByText("Chef de projet · Norelec, Acheteur · Vialis…")).toBeTruthy();
    // Its lines are no list items: the thread's messages are, and a page counts them.
    expect(within(card).queryAllByRole("listitem")).toHaveLength(0);
  });

  it("opens the Coaching Session, the Agenda for those to schedule, and the Application itself when one alone is to follow up", () => {
    render(
      <HomeCard
        card={{
          kind: "today",
          lines: [
            { kind: "coachingSession", scheduledAt: "2026-11-13T09:30:00.000Z", coachName: "Claire Martin", id: "s-1" },
            { kind: "followUps", count: 1, titles: ["Chef de projet · Norelec"], applicationId: "a-2" },
          ],
        }}
        t={fr}
        locale="fr"
      />,
    );
    expect(link("Séance le vendredi 13 novembre à 10:30")).toBe("/coachs#seance-s-1");
    expect(screen.getByText("Claire Martin")).toBeTruthy();
    expect(link("1 candidature à relancer")).toBe("/candidatures/a-2");
    cleanup();

    render(<HomeCard card={{ kind: "today", lines: [{ kind: "toSchedule", count: 2 }] }} t={fr} locale="fr" />);
    expect(link("2 séances à planifier")).toBe("/agenda");
  });

  it("« Pour commencer » for a Candidate without a Profile: their CV, or the questionnaire, both on the Profile's creation", () => {
    render(<HomeCard card={{ kind: "start" }} t={fr} locale="fr" />);
    const card = screen.getByRole("region", { name: "Pour commencer" });
    expect(within(card).getAllByRole("link").map((line) => [line.textContent, line.getAttribute("href")])).toEqual([
      ["Envoyer mon CV", "/profils/nouveau"],
      ["Je n'ai pas de CV à jour", "/profils/nouveau"],
    ]);
    expect(within(card).getByText("PDF ou Word, je le lis pour créer votre profil")).toBeTruthy();
    expect(within(card).getByText("Quelques questions, une à la fois")).toBeTruthy();
  });

  it("in English too", () => {
    render(<HomeCard card={{ kind: "today", lines: [{ kind: "interview", scheduledAt: "2026-11-12T14:00:00.000Z", applicationId: "a-1", jobTitle: "Quality manager", employer: null, employerDomain: null }] }} t={en} locale="en" />);
    expect(screen.getByRole("region", { name: "Your day at a glance" })).toBeTruthy();
    expect(link("Interview on Thursday, November 12 at 3:00 PM")).toBe("/candidatures/a-1/entretiens");
  });
});
