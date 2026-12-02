// @vitest-environment jsdom
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { TargetCompanySearch } from "./TargetCompanySearch";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh }) }));

const REFERENCE = {
  sectors: [{ code: "C", label: { fr: "Industrie manufacturière" } }],
  subsectors: [{ code: "29", parent: "C", label: { fr: "Industrie automobile" } }],
  domains: [{ code: "M13", parent: "M", label: { fr: "Direction d'entreprise" } }],
};

type Answer = { status: number; body: unknown };
let answers: Record<string, Answer[]>;
let asked: { method: string; url: string; body: unknown }[];

beforeEach(() => {
  refresh.mockClear();
  asked = [];
  answers = { "GET /api/reference-data": [{ status: 200, body: REFERENCE }] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      asked.push({ method, url: input, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const list = answers[`${method} ${input}`] ?? [];
      const answer = list.length > 1 ? list.shift()! : list[0];
      return Response.json(answer?.body ?? {}, { status: answer?.status ?? 404 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const SEARCH = "/api/profiles/p-1/target-companies/search";
/** What the search's live region says. */
const said = () => document.getElementById("target-companies-search-said")?.textContent ?? "";
const running = { search: { status: "running", added: null, requestedAt: "2026-12-02T09:00:00Z", finishedAt: null } };
const done = (added: number) => ({ search: { status: "done", added, requestedAt: "2026-12-02T09:00:00Z", finishedAt: "2026-12-02T09:00:20Z" } });
const withIndustries = { sectors: ["C"], subsectors: [], domains: [] };
const noIndustries = { sectors: [], subsectors: [], domains: [] };

describe("« Rechercher des entreprises » (#1214)", () => {
  it("starts the search, says it is running, then how many companies it added, and shows them", async () => {
    answers[`POST ${SEARCH}`] = [{ status: 202, body: running }];
    answers[`GET ${SEARCH}`] = [{ status: 200, body: running }, { status: 200, body: done(12) }];
    const user = userEvent.setup();
    renderInFrench(<TargetCompanySearch profileId="p-1" industries={withIndustries} criteriaVersion="v1" latest={null} pollMs={10} />);

    await user.click(screen.getByRole("button", { name: "Rechercher des entreprises" }));

    expect(asked.find((call) => call.method === "POST")).toEqual({ method: "POST", url: SEARCH, body: {} });
    await waitFor(() => expect(said()).toContain("12 entreprises ajoutées"));
    expect(refresh).toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Rechercher des entreprises" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("says when the search added nothing new, or failed", async () => {
    answers[`POST ${SEARCH}`] = [{ status: 202, body: running }];
    answers[`GET ${SEARCH}`] = [{ status: 200, body: done(0) }];
    const user = userEvent.setup();
    renderInFrench(<TargetCompanySearch profileId="p-1" industries={withIndustries} criteriaVersion="v1" latest={null} pollMs={10} />);

    await user.click(screen.getByRole("button", { name: "Rechercher des entreprises" }));
    await waitFor(() => expect(said()).toContain("Aucune nouvelle entreprise"));

    answers[`GET ${SEARCH}`] = [{ status: 200, body: { search: { ...running.search, status: "failed" } } }];
    await user.click(screen.getByRole("button", { name: "Rechercher des entreprises" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("La recherche n'a pas abouti"));
  });

  it("says a search took place less than an hour ago", async () => {
    answers[`POST ${SEARCH}`] = [{ status: 429, body: { error: "too_soon", retryAt: "2026-12-02T10:00:00Z" } }];
    const user = userEvent.setup();
    renderInFrench(<TargetCompanySearch profileId="p-1" industries={withIndustries} criteriaVersion="v1" latest={null} pollMs={10} />);

    await user.click(screen.getByRole("button", { name: "Rechercher des entreprises" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Une recherche a eu lieu il y a moins d'une heure"));
  });

  it("goes on following a search already running when the page opens, the button disabled meanwhile", async () => {
    answers[`GET ${SEARCH}`] = [{ status: 200, body: running }, { status: 200, body: done(3) }];
    renderInFrench(<TargetCompanySearch profileId="p-1" industries={withIndustries} criteriaVersion="v1" latest={running.search as never} pollMs={10} />);

    expect((screen.getByRole("button", { name: "Recherche en cours…" }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(said()).toContain("3 entreprises ajoutées"));
  });

  it("asks for the Sectors, Subsectors or Domains when the Profile has none, saves them with the version seen, then searches", async () => {
    answers[`POST ${SEARCH}`] = [{ status: 202, body: running }];
    answers[`GET ${SEARCH}`] = [{ status: 200, body: done(5) }];
    const user = userEvent.setup();
    renderInFrench(<TargetCompanySearch profileId="p-1" industries={noIndustries} criteriaVersion="v1" latest={null} pollMs={10} />);

    await user.click(screen.getByRole("button", { name: "Rechercher des entreprises" }));
    const drawer = await screen.findByRole("dialog", { name: "Vos secteurs et domaines" });
    expect(asked.some((call) => call.method === "POST")).toBe(false);

    // None chosen: asked again, nothing sent.
    await user.click(screen.getByRole("button", { name: "Enregistrer et rechercher" }));
    expect(drawer.textContent).toContain("Choisissez au moins un secteur, un sous-secteur ou un domaine.");
    expect(asked.some((call) => call.method === "POST")).toBe(false);

    await user.click(await screen.findByRole("combobox", { name: /domaine/i }));
    await user.click(await screen.findByRole("option", { name: /Direction d'entreprise/ }));
    await user.click(screen.getByRole("button", { name: "Enregistrer et rechercher" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(asked.find((call) => call.method === "POST")?.body).toEqual({ industries: { sectors: [], subsectors: [], domains: ["M13"] }, basedOn: "v1" });
    await waitFor(() => expect(said()).toContain("5 entreprises ajoutées"));
    await act(async () => {});
  });
});
