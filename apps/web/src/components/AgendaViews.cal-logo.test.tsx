// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { createI18n } from "@jobhub/shared/i18n";
import { describe, expect, it, vi } from "vitest";
import type { AgendaItem } from "@/agenda";
import { renderInFrench } from "@/design/testing";
import { AgendaList, formatsFor, ToSchedule } from "./AgendaViews";

vi.mock("next/navigation", () => ({ usePathname: () => "/agenda", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));

const NOW = new Date("2026-11-02T08:00:00Z");
const t = createI18n("fr").t;
const CAL_LOGO = "/logos/d/cal.com.png?s=64";
const SESSION: AgendaItem = {
  kind: "coachingSession",
  id: "s1",
  scheduledAt: new Date("2030-03-13T10:00:00Z"),
  coach: { id: "c1", name: "Camille Martin" },
  durationMinutes: 60,
  changedBy: "cal_com",
  reschedules: [],
};

describe("Cal.com, where a label names it on the Agenda, with its Entity Logo (ADR-0126 point 5, #1271)", () => {
  it("« via Cal.com » on a Coaching Session moved through Cal.com", () => {
    renderInFrench(<AgendaList days={[{ day: "2030-03-13", items: [SESSION] }]} past={false} withdrawable={new Set()} formats={formatsFor("fr", NOW, { timeZone: "Europe/Paris" })} t={t} />);
    const label = screen.getByText(t("coachingBooking.viaCal")).closest(".agenda-item-changed")!;
    expect(label.querySelector("img")!.getAttribute("src")).toBe(CAL_LOGO);
  });

  it("« Choisir mon créneau … sur Cal.com », the link to the Human Coach's Cal.com page", () => {
    renderInFrench(
      <ToSchedule
        sessions={[{ id: "u1", coach: { id: "c1", name: "Camille Martin", bookingUrl: "https://cal.com/camille-martin/seance" }, paidAt: NOW, reschedules: [] }]}
        withdrawable={new Set()}
        formats={formatsFor("fr", NOW)}
        t={t}
      />,
    );
    const link = screen.getByRole("link", { name: /Choisir mon créneau avec Camille Martin sur Cal\.com/ });
    expect(link.querySelector("img")!.getAttribute("src")).toBe(CAL_LOGO);
  });
});
