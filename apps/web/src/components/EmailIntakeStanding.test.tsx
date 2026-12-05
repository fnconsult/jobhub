// @vitest-environment jsdom
import { createI18n } from "@jobhub/shared/i18n";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import type { EmailIntakeWeek } from "@/email-intake/received-offers";
import { EmailIntakeStanding } from "./EmailIntakeStanding";

const t = createI18n("fr").t;
const nothing: EmailIntakeWeek = { ignored: [], tooBroad: null };
const thursday = new Date("2026-11-05T14:00:00Z");

afterEach(() => vi.unstubAllGlobals());

describe("Mon compte › Réception par email: how forwarding fared this week (ADR-0124)", () => {
  it("lists the emails ignored this week by reason, sender's domain and date, never their content", () => {
    const week: EmailIntakeWeek = {
      ignored: [
        { reason: "other", senderDomain: "jobijoba.com", receivedAt: thursday },
        { reason: "guardrail", senderDomain: "piege.example", receivedAt: thursday },
      ],
      tooBroad: null,
    };
    renderInFrench(<EmailIntakeStanding week={week} switchedOn t={t} locale="fr" />);
    const section = screen.getByRole("region", { name: "2 mails ignorés cette semaine" });
    const rows = within(section).getByRole("list", { name: "Mails ignorés cette semaine" }).querySelectorAll("li");
    expect([...rows].map((row) => row.textContent)).toEqual(["Autre : jobijoba.com, le 5 novembre 2026", "Écarté par un garde-fou : piege.example, le 5 novembre 2026"]);
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("shows each sender's logo beside its domain, inside its sentence (#1269)", () => {
    const week: EmailIntakeWeek = { ignored: [{ reason: "other", senderDomain: "alertes.jobijoba.com", receivedAt: thursday }], tooBroad: null };
    renderInFrench(<EmailIntakeStanding week={week} switchedOn t={t} locale="fr" />);
    const site = screen.getByText("alertes.jobijoba.com", { selector: ".site-name" });
    expect(site.querySelector("img")!.getAttribute("src")).toBe("/logos/d/alertes.jobijoba.com.png?s=64");
    expect(site.parentElement!.textContent).toBe("Autre : alertes.jobijoba.com, le 5 novembre 2026");
  });

  it("says « Filtre trop large » with the day and count, leading to the forwarding wizard", () => {
    renderInFrench(<EmailIntakeStanding week={{ ignored: [], tooBroad: { day: "2026-11-02", count: 23 } }} switchedOn t={t} locale="fr" />);
    const notice = screen.getByRole("note", { name: "Filtre trop large" });
    expect(notice.textContent).toContain("23 emails sont arrivés à votre adresse de transfert le 2 novembre 2026");
    expect(within(notice).getByRole("link", { name: "Revoir le transfert pas à pas" }).getAttribute("href")).toBe("/compte/reception-email/assistant");
  });

  it("offers « C'est une alerte d'offres » on an unrecognised sender's email, which recognises its domain", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const week: EmailIntakeWeek = { ignored: [{ reason: "unrecognised_sender", senderDomain: "inconnu.example", receivedAt: thursday }], tooBroad: null };
    renderInFrench(<EmailIntakeStanding week={week} switchedOn t={t} locale="fr" />);
    await userEvent.click(screen.getByRole("button", { name: "inconnu.example : c'est une alerte d'offres" }));
    expect(await screen.findByRole("status")).toHaveProperty("textContent", "Reconnu pour vous à partir de son prochain email.");
    expect(fetch).toHaveBeenCalledWith("/api/account/email-intake/recognised-senders", expect.objectContaining({ method: "POST", body: JSON.stringify({ sender: "inconnu.example" }) }));
  });

  it("says a domain the Candidate already added is recognised, without the button", () => {
    const week: EmailIntakeWeek = { ignored: [{ reason: "unrecognised_sender", senderDomain: "mail.inconnu.example", receivedAt: thursday }], tooBroad: null };
    renderInFrench(<EmailIntakeStanding week={week} switchedOn ownSenders={["inconnu.example"]} t={t} locale="fr" />);
    expect(screen.getByRole("status").textContent).toBe("Reconnu pour vous désormais.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("explains « Pas un transfert » when one such email was ignored", () => {
    const week: EmailIntakeWeek = { ignored: [{ reason: "not_a_forward", senderDomain: "gmail.com", receivedAt: thursday }], tooBroad: null };
    renderInFrench(<EmailIntakeStanding week={week} switchedOn t={t} locale="fr" />);
    expect(screen.getByText(/un e-mail de l'une de vos adresses n'est lu que s'il transfère un message/)).toBeTruthy();
  });

  it("shows nothing while Email intake is off and nothing was ignored: the page already invites to set it up", () => {
    const { container } = renderInFrench(<EmailIntakeStanding week={nothing} switchedOn={false} t={t} locale="fr" />);
    expect(container.textContent).toBe("");
  });

  it("says no email was ignored this week while Email intake is on", () => {
    renderInFrench(<EmailIntakeStanding week={nothing} switchedOn t={t} locale="fr" />);
    expect(screen.getByRole("region", { name: "Aucun mail ignoré cette semaine" })).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });
});
