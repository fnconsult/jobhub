import { beforeEach, describe, expect, it, vi } from "vitest";

const redirect = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
);
vi.mock("next/navigation", () => ({ redirect, permanentRedirect: redirect }));
// The page's own reads: none is reached on the way to the redirect.
const getCurrentCandidate = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/auth/server", () => ({ getCurrentCandidate, signInRedirect: () => redirect("/connexion") }));
vi.mock("@/components/CandidateLayout", () => ({ CandidateLayout: () => null }));
vi.mock("@/components/JobSearchesMenuPage", () => ({ JobSearchesMenuPage: () => null }));
vi.mock("@/components/OfferBox", () => ({ OfferBoxFilterProvider: () => null, OfferBoxTopBarTitle: () => null }));
vi.mock("@/i18n/server", () => ({ getServerT: async () => (key: string) => key }));
vi.mock("@/offer-box/server", () => ({ readOfferBox: async () => ({ toHandle: 0 }) }));
vi.mock("./recherches.css", () => ({}));

import JobSearchesPage from "./page";

const open = (params: Record<string, string>) => JobSearchesPage({ searchParams: Promise.resolve(params) });

describe("/recherches (ADR-0124)", () => {
  beforeEach(() => {
    redirect.mockClear();
    getCurrentCandidate.mockClear();
  });

  it("leads the former « Reçues par email » address, `?recues=1`, to the Boîte de réception on its « Email » chip (#1234)", async () => {
    await expect(open({ recues: "1" })).rejects.toThrow("NEXT_REDIRECT /recherches?source=email");
    expect(redirect).toHaveBeenCalledWith("/recherches?source=email");
    expect(getCurrentCandidate).not.toHaveBeenCalled();
  });

  it("leaves its other addresses to the page", async () => {
    await expect(open({ profils: "1" })).rejects.toThrow("NEXT_REDIRECT /connexion");
    expect(redirect).not.toHaveBeenCalledWith("/recherches?source=email");
  });
});
