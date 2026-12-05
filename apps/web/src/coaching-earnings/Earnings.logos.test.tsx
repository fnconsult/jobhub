// @vitest-environment jsdom
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/server", () => ({ getServerT: async () => (key: string) => key }));

import { Earnings } from "./Earnings";
import type { EarningsStatement } from "./index";

const statement = {
  seller: { id: "s1", name: "Camille Martin" },
  beneficiaries: [],
  month: "2026-11",
  generatedAt: new Date("2026-12-01T00:00:00Z"),
  sessionsHeld: 1,
  currencies: [
    { currency: "eur", payments: 1, collected: 12000, commission: 2400, refunded: 0, refundedCommission: 0, processingFees: 300, withheld: 0, net: 9300, outstanding: 9300, nextPayoutAt: null },
  ],
  offers: [],
  payouts: [],
} as unknown as EarningsStatement;

describe("Stripe, where the Human Coach's Revenus name it as a label, with its Entity Logo (ADR-0126 point 5, #1271)", () => {
  it("« Frais Stripe »", async () => {
    const { container } = render((await Earnings({ statement, path: "/espace-coach/revenus", locale: "fr", timeZone: "Europe/Paris" })) as ReactElement);
    const term = [...container.querySelectorAll("dt")].find((dt) => dt.textContent === "coachEarnings.fees")!;
    expect(term.querySelector("img")!.getAttribute("src")).toBe("/logos/d/stripe.com.png?s=64");
    // The other figures are Jobbbox's own: no logo.
    expect([...container.querySelectorAll("dt img")]).toHaveLength(1);
  });
});
