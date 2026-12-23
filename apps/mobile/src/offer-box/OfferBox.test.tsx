import type { OfferBoxEntryRead, OfferBoxOfferResponse, OfferBoxResponse, OfferBoxToCaptureRead } from "@jobhub/shared/reads";
import { act, screen, userEvent, waitFor, within } from "@testing-library/react-native";
import { AccessibilityInfo, BackHandler, Linking } from "react-native";
import { found } from "../job-searches/testing";
import { Shell } from "../shell/Shell";
import { hardwareKeyboard, renderInApp, setWindow } from "../testing";
import { OfferBoxFilterArea } from "./filter";
import { OfferBox, pinRange } from "./OfferBox";

const TODAY = "2026-11-05";
/** Monday 9 November 2026, 00:00 in Paris: when « Plus tard » brings an entry of Thursday 5 November back. */
const MONDAY = "2026-11-08T23:00:00.000Z";

function entry(id: string, overrides: Partial<OfferBoxEntryRead> = {}): OfferBoxEntryRead {
  return {
    id,
    jobOffer: { id: `offer-${id}`, title: `Offre ${id}`, employer: "Acme Industrie", employerDomain: null, location: "Lyon", url: `https://www.example.com/${id}`, site: "www.example.com", jobBoardAlias: null, postedAt: null, expiredAt: null, contractType: "cdi" },
    copies: [],
    profile: { id: "p1", name: "DAF" },
    scoredWith: { id: "p1", name: "DAF" },
    matchScore: 70,
    matchScoreCompared: null,
    firstArrivalAt: "2026-11-05T08:00:00.000Z",
    arrivalDay: TODAY,
    sources: [{ source: "job_search", at: "2026-11-05T08:00:00.000Z" }],
    state: "to_handle",
    applicationId: null,
    followedAt: null,
    dismissalReason: null,
    dismissedAt: null,
    laterUntil: null,
    ...overrides,
  };
}

/** An « À capturer » entry (ADR-0124): a link of an email read today, à traiter, unless told otherwise. */
function link(id: string, overrides: Partial<OfferBoxToCaptureRead> = {}): OfferBoxToCaptureRead {
  return {
    id,
    kind: "to_capture",
    title: `Annonce ${id}`,
    link: `https://www.linkedin.com/jobs/view/${id}/`,
    senderDomain: "linkedin.com",
    employer: null,
    firstArrivalAt: "2026-11-05T07:00:00.000Z",
    arrivalDay: TODAY,
    sources: [{ source: "email", at: "2026-11-05T07:00:00.000Z" }],
    state: "to_handle",
    dismissalReason: null,
    dismissedAt: null,
    laterUntil: null,
    ...overrides,
  };
}

/** An entry's Job Offer as `GET /api/offer-box/:id` gives it (#692): Match Score 86, with why, its summary and its text. */
function opened(one: OfferBoxEntryRead): OfferBoxOfferResponse {
  const offer = found(one.jobOffer.id);
  return {
    profile: one.scoredWith!,
    found: { ...offer, jobOffer: { ...offer.jobOffer, title: one.jobOffer.title }, applicationId: one.applicationId, decision: one.applicationId ? "kept" : one.state === "dismissed" ? "dismissed" : null },
  };
}

/** The Boîte de réception's page in the shell, whose Work Pane an entry opens in. */
const inShell = () => (
  <Shell page={{ key: "/recherches", title: "Boîte de réception", pane: null }} paneContent={null} sidebar={() => null} onNewConversation={() => {}}>
    <OfferBox />
  </Shell>
);

/**
 * The web app's `GET /api/offer-box` (and one entry's, `GET /api/offer-box/:id`), `POST /api/applications`, `POST` /
 * `DELETE /api/offer-box/:id/dismissal`, `/api/offer-box/:id/later` and `/api/offer-box/dismissals`, at the network:
 * « Suivre » makes the entry's Application, so the box read again has it « Suivie »; « Écarter » makes it « Écartée »,
 * « Revenir sur ce choix » à traiter again; « Plus tard » puts it away until Monday 9 November; « Tout écarter » écarte
 * the entries it names.
 */
function serve(entries: OfferBoxEntryRead[], toCapture: OfferBoxToCaptureRead[] = []) {
  const box: OfferBoxResponse = { today: TODAY, toHandle: 0, entries, toCapture };
  const writes: { path: string; method?: string; body: unknown }[] = [];
  /** A decision on « À capturer » entries, as on the others. */
  const decideLinks = (ids: string[], change: Partial<OfferBoxToCaptureRead>) => {
    box.toCapture = box.toCapture.map((one) => (ids.includes(one.id) ? { ...one, ...change } : one));
  };
  jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/api/offer-box") {
      return Response.json({ ...box, toHandle: [...box.entries, ...box.toCapture].filter((one) => one.state === "to_handle" || one.state === "later").length });
    }
    const one = /^\/api\/offer-box\/([^/]+)$/.exec(url.pathname);
    const read = one && box.entries.find((each) => each.id === decodeURIComponent(one[1]!));
    if (read) return Response.json(opened(read));
    if (url.pathname === "/api/applications" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { jobOfferId: string; profileId: string };
      writes.push({ path: url.pathname, body });
      box.entries = box.entries.map((one) => (one.jobOffer.id === body.jobOfferId ? { ...one, state: "followed", applicationId: "app-1", followedAt: "2026-11-05T10:00:00.000Z" } : one));
      return Response.json({ id: "app-1" }, { status: 201 });
    }
    const dismissal = /^\/api\/offer-box\/([^/]+)\/dismissal$/.exec(url.pathname);
    if (dismissal) {
      const id = decodeURIComponent(dismissal[1]!);
      const body = init?.body ? (JSON.parse(String(init.body)) as { reason: OfferBoxEntryRead["dismissalReason"] }) : undefined;
      writes.push({ path: url.pathname, method: init?.method, body });
      decideLinks(
        [id],
        init?.method === "POST" ? { state: "dismissed", dismissalReason: body?.reason ?? null, dismissedAt: "2026-11-05T11:00:00.000Z" } : { state: "to_handle", dismissalReason: null, dismissedAt: null },
      );
      box.entries = box.entries.map((one) =>
        one.id !== id
          ? one
          : init?.method === "POST"
            ? { ...one, state: "dismissed", dismissalReason: body?.reason ?? null, dismissedAt: "2026-11-05T11:00:00.000Z" }
            : { ...one, state: "to_handle", dismissalReason: null, dismissedAt: null },
      );
      return new Response(null, { status: 204 });
    }
    const later = /^\/api\/offer-box\/([^/]+)\/later$/.exec(url.pathname);
    if (later) {
      const id = decodeURIComponent(later[1]!);
      writes.push({ path: url.pathname, method: init?.method, body: undefined });
      const laterUntil = init?.method === "POST" ? MONDAY : null;
      decideLinks([id], { state: laterUntil ? "later" : "to_handle", laterUntil });
      box.entries = box.entries.map((one) => (one.id === id ? { ...one, state: laterUntil ? "later" : "to_handle", laterUntil } : one));
      return laterUntil ? Response.json({ laterUntil }) : new Response(null, { status: 204 });
    }
    if (url.pathname === "/api/offer-box/dismissals") {
      const { entryIds } = JSON.parse(String(init?.body)) as { entryIds: string[] };
      writes.push({ path: url.pathname, method: init?.method, body: { entryIds } });
      const dismissing = init?.method === "POST";
      decideLinks(entryIds, { state: dismissing ? "dismissed" : "to_handle", dismissedAt: dismissing ? "2026-11-05T11:00:00.000Z" : null });
      box.entries = box.entries.map((one) =>
        entryIds.includes(one.id) ? { ...one, state: dismissing ? "dismissed" : "to_handle", dismissedAt: dismissing ? "2026-11-05T11:00:00.000Z" : null } : one,
      );
      return dismissing ? Response.json({ dismissed: entryIds }) : new Response(null, { status: 204 });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  });
  return { writes };
}

describe("Recherches d'offres in the app: the Offer box (ADR-0090), on the web's read", () => {
  beforeEach(() => jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("heads with « N à traiter » and « k traitées », then « Aujourd'hui » and « Précédemment » by Importance tier", async () => {
    serve([
      entry("top", { matchScore: 88 }),
      entry("low", { matchScore: null, profile: null }),
      entry("old", { matchScore: 65, arrivalDay: "2026-11-02", firstArrivalAt: "2026-11-02T08:00:00.000Z" }),
      entry("done", { state: "followed", applicationId: "app-done", followedAt: "2026-11-05T09:00:00.000Z" }),
    ]);
    await renderInApp(<OfferBox />);

    expect(await screen.findByRole("heading", { name: "Offres à traiter" })).toBeOnTheScreen();
    expect(screen.getByText("3 à traiter · 1 traitée")).toBeOnTheScreen();
    expect(screen.getAllByRole("heading").map((heading) => heading.props.children)).toEqual(["Offres à traiter", "Aujourd'hui", "À ne pas manquer", "Peu adaptées", "Précédemment", "À regarder"]);
    expect(screen.getByText(/· Non classée$/)).toBeOnTheScreen();
    expect(screen.getByText(/arrivée le 2 nov\./)).toBeOnTheScreen();
    expect(screen.getByText("Suivies aujourd'hui (1)")).toBeOnTheScreen();
  });

  it("filters by a source chip, each with how many of its entries are à traiter", async () => {
    serve([entry("a", { sources: [{ source: "email", at: "2026-11-05T08:00:00.000Z" }] }), entry("b")]);
    await renderInApp(<OfferBox />);
    await screen.findByRole("heading", { name: "Offres à traiter" });

    await userEvent.setup().press(screen.getByRole("button", { name: "Email, 1 à traiter" }));

    expect(screen.getByRole("button", { name: "Email, 1 à traiter" }).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByRole("link", { name: "Offre a · Acme Industrie" })).toBeOnTheScreen();
    expect(screen.queryByRole("link", { name: "Offre b · Acme Industrie" })).toBeNull();
  });

  it("« Partage » joins the chips: a Share capture followed is under it, « Suivie », as a Capture followed is under « Extension » (#819)", async () => {
    const followed = { state: "followed", applicationId: "app", followedAt: "2026-11-05T10:00:00.000Z" } as const;
    serve([
      entry("capturée", { sources: [{ source: "extension", at: "2026-11-05T10:00:00.000Z" }], ...followed }),
      entry("partagée", { sources: [{ source: "share", at: "2026-11-05T11:00:00.000Z" }], ...followed }),
      entry("trouvée"),
    ]);
    await renderInApp(<OfferBox />);
    await screen.findByRole("heading", { name: "Offres à traiter" });
    const user = userEvent.setup();

    await user.press(screen.getByRole("button", { name: "Partage, 0 à traiter" }));
    await user.press(screen.getByRole("button", { name: "Suivies aujourd'hui (1)" }));
    expect(screen.getByRole("link", { name: "Offre partagée · Acme Industrie" })).toBeOnTheScreen();
    expect(screen.queryByRole("link", { name: "Offre capturée · Acme Industrie" })).toBeNull();

    await user.press(screen.getByRole("button", { name: "Extension, 0 à traiter" }));
    expect(screen.getByRole("link", { name: "Offre capturée · Acme Industrie" })).toBeOnTheScreen();
    expect(screen.queryByRole("link", { name: "Offre partagée · Acme Industrie" })).toBeNull();
  });

  it("« Suivre » saves the Job Offer as an Application with the entry's Profile, and the box read again shows it « Suivie »", async () => {
    const { writes } = serve([entry("a", { profile: null, scoredWith: { id: "p2", name: "Contrôleuse" } })]);
    await renderInApp(<OfferBox />);
    const line = await screen.findByLabelText("Offre a");

    await userEvent.setup().press(within(line).getByRole("button", { name: "Suivre : Offre a" }));

    expect(writes).toEqual([{ path: "/api/applications", body: { jobOfferId: "offer-a", profileId: "p2" } }]);
    await waitFor(() => expect(screen.getByText("0 à traiter · 1 traitée")).toBeOnTheScreen());
    expect(screen.getByText("Suivies aujourd'hui (1)")).toBeOnTheScreen();
  });

  it("« Écarter » opens the Dismissal reasons and « Écarter sans motif »; a reason écarte the entry, out of the count, with « Annuler » (#816)", async () => {
    const { writes } = serve([entry("a"), entry("b")]);
    const user = userEvent.setup();
    await renderInApp(<OfferBox />);
    const line = await screen.findByLabelText("Offre a");

    await user.press(within(line).getByRole("button", { name: "Écarter : Offre a" }));
    expect(within(line).getByText("Pourquoi ? (facultatif)")).toBeOnTheScreen();
    for (const reason of ["Pas pour moi", "Salaire", "Lieu", "Contrat", "Déjà postulé ailleurs", "Écarter sans motif"]) expect(within(line).getByRole("button", { name: reason })).toBeOnTheScreen();
    await user.press(within(line).getByRole("button", { name: "Contrat" }));

    expect(writes).toEqual([{ path: "/api/offer-box/a/dismissal", method: "POST", body: { reason: "contract" } }]);
    await waitFor(() => expect(screen.getByText("1 à traiter · 1 traitée")).toBeOnTheScreen());
    expect(screen.getByText("« Offre a » écartée.")).toBeOnTheScreen();
    // aria-live says nothing on iOS: VoiceOver is told.
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith("« Offre a » écartée.");

    await user.press(screen.getByRole("button", { name: "Annuler" }));
    expect(writes.at(-1)).toEqual({ path: "/api/offer-box/a/dismissal", method: "DELETE", body: undefined });
    await waitFor(() => expect(screen.getByText("2 à traiter · 0 traitée")).toBeOnTheScreen());
    expect(screen.queryByText(/n'a pas abouti/)).toBeNull();
  });

  it("an « Annuler » that fails tells the Candidate the offer is still écartée", async () => {
    serve([entry("a")]);
    const user = userEvent.setup();
    await renderInApp(<OfferBox />);
    const line = await screen.findByLabelText("Offre a");
    await user.press(within(line).getByRole("button", { name: "Écarter : Offre a" }));
    await user.press(within(line).getByRole("button", { name: "Lieu" }));
    await screen.findByText("« Offre a » écartée.");
    const fetch = jest.mocked(globalThis.fetch);
    const served = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (input, init) => (init?.method === "DELETE" ? Response.json({ error: "unavailable" }, { status: 503 }) : served(input, init)));

    await user.press(screen.getByRole("button", { name: "Annuler" }));

    const said = "« Annuler » n'a pas abouti : l'offre reste écartée. Réessayez avec « Revenir sur ce choix », dans « Écartées ».";
    expect(await screen.findByText(said)).toBeOnTheScreen();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(said);
    expect(screen.getByText("0 à traiter · 1 traitée")).toBeOnTheScreen();
  });

  it("« Écarter sans motif » écarte with no reason; « Écartées » folds them, each with its reason and « Revenir sur ce choix »", async () => {
    const { writes } = serve([entry("a"), entry("b", { state: "dismissed", dismissalReason: "salary", dismissedAt: "2026-11-05T09:00:00.000Z" })]);
    const user = userEvent.setup();
    await renderInApp(<OfferBox />);
    const line = await screen.findByLabelText("Offre a");

    await user.press(within(line).getByRole("button", { name: "Écarter : Offre a" }));
    await user.press(within(line).getByRole("button", { name: "Écarter sans motif" }));
    expect(writes).toEqual([{ path: "/api/offer-box/a/dismissal", method: "POST", body: { reason: null } }]);

    const fold = await screen.findByRole("button", { name: "Écartées (2)" });
    expect(screen.queryByText("Écartée · Salaire")).toBeNull();
    await user.press(fold);
    expect(screen.getByText("Écartée · Salaire")).toBeOnTheScreen();
    expect(screen.getByText("Écartée")).toBeOnTheScreen();

    await user.press(screen.getByRole("button", { name: "Revenir sur ce choix : Offre b" }));
    expect(writes.at(-1)).toEqual({ path: "/api/offer-box/b/dismissal", method: "DELETE", body: undefined });
    await waitFor(() => expect(screen.getByRole("button", { name: "Écartées (1)" })).toBeOnTheScreen());
  });

  describe("« Plus tard », « Expirées sans décision » and « Tout écarter » (#817)", () => {
    const earlier = (id: string, matchScore: number, overrides: Partial<OfferBoxEntryRead> = {}) =>
      entry(id, { matchScore, arrivalDay: "2026-11-03", firstArrivalAt: "2026-11-03T08:00:00.000Z", ...overrides });

    it("« Plus tard » puts the entry away until Monday, still counted, folded under « Plus tard » with when it comes back; « Annuler » brings it back", async () => {
      const { writes } = serve([entry("a"), entry("b")]);
      const user = userEvent.setup();
      await renderInApp(<OfferBox />);
      const line = await screen.findByLabelText("Offre a");

      await user.press(within(line).getByRole("button", { name: "Plus tard : Offre a" }));

      expect(writes).toEqual([{ path: "/api/offer-box/a/later", method: "POST", body: undefined }]);
      const said = "« Offre a » revient lundi 9 nov. : elle reste dans le compteur.";
      expect(await screen.findByText(said)).toBeOnTheScreen();
      expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(said);
      expect(screen.getByText("2 à traiter · 0 traitée")).toBeOnTheScreen();
      await user.press(screen.getByRole("button", { name: "Plus tard (1)" }));
      const away = screen.getByLabelText("Offre a");
      expect(within(away).getByText("Plus tard · revient lundi 9 nov.")).toBeOnTheScreen();
      expect(within(away).queryByRole("button", { name: "Plus tard : Offre a" })).toBeNull();
      expect(within(away).getByRole("button", { name: "Écarter : Offre a" })).toBeOnTheScreen();

      await user.press(screen.getByRole("button", { name: "Annuler" }));
      expect(writes.at(-1)).toEqual({ path: "/api/offer-box/a/later", method: "DELETE", body: undefined });
      await waitFor(() => expect(screen.queryByRole("button", { name: "Plus tard (1)" })).toBeNull());
    });

    it("folds « Expirées sans décision », out of the count, where « Écarter » is still offered", async () => {
      serve([entry("a"), earlier("old", 85, { state: "expired" })]);
      const user = userEvent.setup();
      await renderInApp(<OfferBox />);

      expect(await screen.findByText("1 à traiter · 0 traitée")).toBeOnTheScreen();
      expect(screen.queryByLabelText("Offre old")).toBeNull();
      await user.press(screen.getByRole("button", { name: "Expirées sans décision (1)" }));
      const line = screen.getByLabelText("Offre old");
      expect(within(line).getByRole("button", { name: "Écarter : Offre old" })).toBeOnTheScreen();
      expect(within(line).queryByRole("button", { name: "Suivre : Offre old" })).toBeNull();
      expect(within(line).queryByRole("button", { name: "Plus tard : Offre old" })).toBeNull();
    });

    it("« Tout écarter (n) » in « Précédemment » écarte that tier's entries within the source chip, with « Annuler »", async () => {
      const email = [{ source: "email" as const, at: "2026-11-03T08:00:00.000Z" }];
      const { writes } = serve([entry("today1", { matchScore: 70 }), entry("today2", { matchScore: 72 }), earlier("m1", 70), earlier("m2", 65, { sources: email }), earlier("m3", 62)]);
      const user = userEvent.setup();
      await renderInApp(<OfferBox />);
      await screen.findByRole("heading", { name: "Offres à traiter" });

      // « Aujourd'hui » offers none; « Précédemment »'s « À regarder » does.
      expect(screen.getAllByRole("button", { name: /^Tout écarter/ })).toHaveLength(1);
      await user.press(screen.getByRole("button", { name: "Recherche, 4 à traiter" }));
      await user.press(screen.getByRole("button", { name: "Tout écarter dans « À regarder » (2)" }));

      expect(writes).toEqual([{ path: "/api/offer-box/dismissals", method: "POST", body: { entryIds: ["m1", "m3"] } }]);
      expect(await screen.findByText("2 offres écartées.")).toBeOnTheScreen();
      expect(screen.getByText("3 à traiter · 2 traitées")).toBeOnTheScreen();

      await user.press(screen.getByRole("button", { name: "Annuler" }));
      expect(writes.at(-1)).toEqual({ path: "/api/offer-box/dismissals", method: "DELETE", body: { entryIds: ["m1", "m3"] } });
      await waitFor(() => expect(screen.getByText("5 à traiter · 0 traitée")).toBeOnTheScreen());
    });
  });

  it("an entry opens in the Work Pane as a Job Search's Job Offer does: its Match Score and why, its summary, its text and « Suivre » (#692)", async () => {
    const { writes } = serve([entry("a")]);
    const user = userEvent.setup();
    await renderInApp(inShell());

    await user.press(await screen.findByRole("link", { name: "Offre a · Acme Industrie" }));

    expect(await screen.findByText("Score de correspondance avec le profil « DAF » :")).toBeOnTheScreen();
    await user.press(screen.getByRole("button", { name: "Pourquoi 86 ?" }));
    expect(screen.getByText("Compétences : 1 sur 2 sur votre CV ; absentes : SAP")).toBeOnTheScreen();
    expect(screen.getByText("Piloter la consolidation IFRS d'un groupe industriel.")).toBeOnTheScreen();
    expect(screen.getByText("Vous pilotez la consolidation IFRS sous SAP.")).toBeOnTheScreen();

    await user.press(screen.getByRole("button", { name: "Suivre : Offre a" }));
    expect(writes).toEqual([{ path: "/api/applications", body: { jobOfferId: "offer-a", profileId: "p1" } }]);
    expect(await screen.findByRole("button", { name: "Voir la candidature" })).toBeOnTheScreen();
  });

  describe("« Voir l'offre sur <site> », the Job Offer's own address (#1295, as on the web)", () => {
    const at = (id: string, url: string | null, overrides: Partial<OfferBoxEntryRead> = {}) => entry(id, { jobOffer: { ...entry(id).jobOffer, url, site: url ? "emplois-exemple.test" : null }, ...overrides });

    it("opens the offer's address in the browser, named by its site as the Application's Fiche names it, and by the offer's title", async () => {
      const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
      serve([at("a", "https://www.emplois-exemple.test/offres/42")]);
      await renderInApp(<OfferBox />);
      const line = await screen.findByLabelText("Offre a");

      const link = within(line).getByRole("button", { name: "Voir l'offre sur emplois-exemple.test : Offre a" });
      expect(within(link).getByText("Voir l'offre sur emplois-exemple.test")).toBeOnTheScreen();
      await userEvent.setup().press(link);
      expect(open).toHaveBeenCalledWith("https://www.emplois-exemple.test/offres/42");
    });

    it("an offer received by email opens the offer's address, not the email", async () => {
      const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
      serve([at("a", "https://emplois-exemple.test/offres/7", { sources: [{ source: "email", at: "2026-11-05T08:00:00.000Z" }] })]);
      await renderInApp(<OfferBox />);

      await userEvent.setup().press(within(await screen.findByLabelText("Offre a")).getByRole("button", { name: /^Voir l'offre sur/ }));
      expect(open).toHaveBeenCalledWith("https://emplois-exemple.test/offres/7");
    });

    it("none for an offer with no address of its own (a Private Job Offer, a pasted text)", async () => {
      serve([at("a", null)]);
      await renderInApp(<OfferBox />);

      expect(within(await screen.findByLabelText("Offre a")).queryByRole("button", { name: /^Voir l'offre sur/ })).toBeNull();
    });
  });

  describe("an offer found at its employer by the Employer lookup (ADR-0136, #1316), as on the web", () => {
    const found = (foundBy: "employer" | "intermediary") =>
      entry("a", {
        jobOffer: { ...entry("a").jobOffer, url: "https://carrieres.exemple-industrie.test/offres/7001", site: "carrieres.exemple-industrie.test", jobBoardAlias: { url: "https://www.linkedin.com/jobs/view/4099000001/", foundBy } },
        sources: [{ source: "email", at: "2026-11-05T08:00:00.000Z" }],
      });

    it("says « Trouvée sur le site de l'employeur » and opens the posting received, the job board's link, in the browser", async () => {
      const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
      serve([found("employer")]);
      await renderInApp(<OfferBox />);
      const line = within(await screen.findByLabelText("Offre a"));

      expect(line.getByText("Trouvée sur le site de l'employeur")).toBeOnTheScreen();
      // Its Match Score and its Profile, as any offer's.
      expect(line.getByText("Match Score 70")).toBeOnTheScreen();
      await userEvent.setup().press(line.getByRole("button", { name: "Voir l'annonce reçue : Offre a" }));
      expect(open).toHaveBeenCalledWith("https://www.linkedin.com/jobs/view/4099000001/");
    });

    it("« du recruteur » when the alert named the recruiting firm; nothing for an offer found otherwise", async () => {
      serve([found("intermediary"), entry("b")]);
      await renderInApp(<OfferBox />);

      expect(within(await screen.findByLabelText("Offre a")).getByText("Trouvée sur le site du recruteur")).toBeOnTheScreen();
      expect(within(screen.getByLabelText("Offre b")).queryByText(/^Trouvée sur le site/)).toBeNull();
    });
  });

  describe("the logos of the employers and of the sites (ADR-0126, #1267)", () => {
    const hidden = { includeHiddenElements: true } as const;
    const logoUris = (within_: ReturnType<typeof within>) => within_.queryAllByTestId("entity-logo-image", hidden).map((image) => image.props.source.uri);

    it("leads a Job Offer's row with its employer's logo, served by Jobbbox for its Official domain, its site's on « Voir l'offre sur » (#1295)", async () => {
      serve([entry("a", { jobOffer: { ...entry("a").jobOffer, employer: "Acme Industrie", employerDomain: "acme-industrie.fr" } })]);
      await renderInApp(<OfferBox />);
      const line = within(await screen.findByLabelText("Offre a"));
      expect(logoUris(line)).toEqual(["https://jobbbox.ai/logos/d/acme-industrie.fr.png?s=128", "https://jobbbox.ai/logos/d/example.com.png?s=128"]);
    });

    it("shows the Monogram of an employer with no Official domain, and no logo for a Job Offer naming none", async () => {
      serve([entry("a"), entry("b", { jobOffer: { ...entry("b").jobOffer, employer: null, url: null, site: null } })]);
      await renderInApp(<OfferBox />);
      const named = within(await screen.findByLabelText("Offre a"));
      expect(named.getByText("AI", hidden)).toBeTruthy();
      // Its row is named « Offre b » too, with no employer after the title: the entry is the first so named.
      expect(within(screen.getAllByLabelText("Offre b")[0]!).queryAllByTestId("entity-logo", hidden)).toHaveLength(0);
    });

    it("puts the logo of the site an « À capturer » entry's email came from before its line", async () => {
      serve([], [link("x", { senderDomain: "alertes.apec.fr" })]);
      await renderInApp(<OfferBox />);
      const line = within(await screen.findByLabelText("Annonce x"));
      expect(logoUris(line)).toEqual(["https://jobbbox.ai/logos/d/alertes.apec.fr.png?s=128"]);
    });
  });

  describe("« À capturer » entries (ADR-0124, #1232)", () => {
    it("say « À capturer », with the link's title, the sender's domain and day, no Match Score, « Email » and « Non classée », in « Peu adaptées », counted", async () => {
      serve([entry("a", { matchScore: 88 })], [link("x")]);
      await renderInApp(<OfferBox />);

      const line = await screen.findByLabelText("Annonce x");
      expect(screen.getByText("2 à traiter · 0 traitée")).toBeOnTheScreen();
      expect(screen.getAllByRole("heading").map((heading) => heading.props.children)).toEqual(["Offres à traiter", "Aujourd'hui", "À ne pas manquer", "Peu adaptées", "Précédemment"]);
      expect(within(line).getByText("À capturer")).toBeOnTheScreen();
      expect(within(line).getByText("Match Score non calculable")).toBeOnTheScreen();
      expect(within(line).getByText("reçue de linkedin.com le 5 nov.")).toBeOnTheScreen();
      expect(within(line).getByText("Email · Non classée")).toBeOnTheScreen();
      expect(within(line).queryByRole("button", { name: /^Suivre/ })).toBeNull();
      expect(screen.getByRole("button", { name: "Email, 1 à traiter" })).toBeOnTheScreen();
    });

    it("show the company its email named at the head of the facts line, as a Job Offer's entry does; none named, the line is unchanged (#1257)", async () => {
      serve([], [link("x", { title: "Engagement Director", employer: "Exemple Conseil" }), link("y", { title: "Contrôleur de gestion" })]);
      await renderInApp(<OfferBox />);

      const named = await screen.findByLabelText("Engagement Director");
      expect(within(named).getByText("Exemple Conseil · reçue de linkedin.com le 5 nov.")).toBeOnTheScreen();
      const unnamed = screen.getByLabelText("Contrôleur de gestion");
      expect(within(unnamed).getByText("reçue de linkedin.com le 5 nov.")).toBeOnTheScreen();
    });

    it("« Ouvrir pour capturer » opens its link and reminds « Partager vers Jobbbox »", async () => {
      const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
      serve([], [link("x")]);
      await renderInApp(<OfferBox />);
      const line = await screen.findByLabelText("Annonce x");

      expect(within(line).getByText(/« Partager vers Jobbbox »/)).toBeOnTheScreen();
      await userEvent.setup().press(within(line).getByRole("button", { name: "Ouvrir pour capturer : Annonce x" }));

      expect(open).toHaveBeenCalledWith("https://www.linkedin.com/jobs/view/x/");
    });

    it("« Écarter » with a reason and « Plus tard » take it as any entry, with « Annuler »", async () => {
      const { writes } = serve([], [link("x"), link("y")]);
      const user = userEvent.setup();
      await renderInApp(<OfferBox />);
      const line = await screen.findByLabelText("Annonce x");

      await user.press(within(line).getByRole("button", { name: "Écarter : Annonce x" }));
      await user.press(within(line).getByRole("button", { name: "Pas pour moi" }));
      expect(writes).toEqual([{ path: "/api/offer-box/x/dismissal", method: "POST", body: { reason: "not_for_me" } }]);
      expect(await screen.findByText("« Annonce x » écartée.")).toBeOnTheScreen();
      await waitFor(() => expect(screen.getByText("1 à traiter · 1 traitée")).toBeOnTheScreen());

      await user.press(within(screen.getByLabelText("Annonce y")).getByRole("button", { name: "Plus tard : Annonce y" }));
      expect(writes.at(-1)).toEqual({ path: "/api/offer-box/y/later", method: "POST", body: undefined });
      expect(await screen.findByText(/« Annonce y » revient lundi/)).toBeOnTheScreen();
    });
  });

  it("says when nothing has arrived yet", async () => {
    serve([]);
    await renderInApp(<OfferBox />);

    expect(await screen.findByText("Aucune offre pour l'instant")).toBeOnTheScreen();
  });

  describe("on a phone, its header behind the Top Bar's filter icon (#899, as the web's #898)", () => {
    const PHONE = { width: 390, height: 844 };
    const TABLET = { width: 1366, height: 1024 };
    const earlier = (id: string, matchScore: number, overrides: Partial<OfferBoxEntryRead> = {}) =>
      entry(id, { matchScore, arrivalDay: "2026-11-03", firstArrivalAt: "2026-11-03T08:00:00.000Z", ...overrides });
    const email = [{ source: "email" as const, at: "2026-11-05T08:00:00.000Z" }];
    const entries = () => [entry("a", { sources: email }), entry("b", { matchScore: 88 }), earlier("m1", 65), earlier("m2", 62)];
    /** The Boîte de réception's page: its Top Bar, the box in its filter's area, as JobSearchesMenu has it; `source`, its address's `source=`. */
    const page = (source?: string) => (
      <Shell page={{ key: "/recherches", title: "Boîte de réception", pane: null }} paneContent={null} sidebar={() => null} onNewConversation={() => {}}>
        <OfferBoxFilterArea source={source}>
          <OfferBox />
        </OfferBoxFilterArea>
      </Shell>
    );
    const ALL = "Filtrer les offres à traiter : 4 à traiter, toutes les sources";
    const icon = (name = ALL) => screen.getByRole("button", { name });
    const focused = () => jest.spyOn(AccessibilityInfo, "sendAccessibilityEvent").mockImplementation(() => {});
    const focusedOn = (spy: jest.SpyInstance, name: string | RegExp) =>
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({ props: expect.objectContaining({ accessibilityLabel: typeof name === "string" ? name : expect.stringMatching(name) }) }),
        "focus",
      );
    /** The filter icon, whatever its name says of the count and the source. */
    const THE_ICON = /^Filtrer les offres à traiter : /;

    beforeEach(() => setWindow(PHONE));

    it("keeps only its heading, for screen readers: the count and the chips behind the icon, named by the count and the source", async () => {
      serve(entries());
      await renderInApp(page());

      expect(await screen.findByRole("heading", { name: "Offres à traiter" })).toBeOnTheScreen();
      expect(icon().props.accessibilityState).toMatchObject({ expanded: false });
      expect(screen.queryByText("4 à traiter · 0 traitée")).toBeNull();
      expect(screen.queryByRole("button", { name: "Toutes, 4 à traiter" })).toBeNull();
      // « Aujourd'hui » says what arrived today and what is à traiter.
      expect(screen.getByText("2 arrivées aujourd'hui · 4 à traiter")).toBeOnTheScreen();
    });

    it("opens the header under the bar, the focus on the chip chosen; a source filters, closes it, dots the icon and brings the focus back", async () => {
      serve(entries());
      const focus = focused();
      const user = userEvent.setup();
      await renderInApp(page());
      await screen.findByRole("heading", { name: "Offres à traiter" });

      await user.press(icon());
      expect(icon().props.accessibilityState).toMatchObject({ expanded: true });
      expect(icon()).toHaveStyle({ borderWidth: 1 });
      const panel = screen.getByTestId("offer-box-filter-panel");
      expect(within(panel).getByText("4 à traiter · 0 traitée")).toBeOnTheScreen();
      focusedOn(focus, "Toutes, 4 à traiter");

      await user.press(within(panel).getByRole("button", { name: "Email, 1 à traiter" }));
      expect(screen.queryByTestId("offer-box-filter-panel")).toBeNull();
      const chosen = icon("Filtrer les offres à traiter : 4 à traiter, source Email");
      expect(within(chosen).getByTestId("control-badge", { includeHiddenElements: true })).toBeTruthy();
      focusedOn(focus, THE_ICON);
      expect(screen.getByRole("link", { name: "Offre a · Acme Industrie" })).toBeOnTheScreen();
      expect(screen.queryByRole("link", { name: "Offre b · Acme Industrie" })).toBeNull();
    });

    it("closes on a touch of the scrim, on Échap and on Android's back, the focus back on the icon", async () => {
      serve(entries());
      const focus = focused();
      const back = jest.spyOn(BackHandler, "addEventListener");
      const user = userEvent.setup();
      await renderInApp(page());
      await screen.findByRole("heading", { name: "Offres à traiter" });

      await user.press(icon());
      await user.press(screen.getByTestId("offer-box-scrim"));
      expect(screen.queryByTestId("offer-box-filter-panel")).toBeNull();
      focusedOn(focus, THE_ICON);

      await user.press(icon());
      await hardwareKeyboard.press("Échap");
      expect(screen.queryByTestId("offer-box-filter-panel")).toBeNull();

      await user.press(icon());
      const onBack = back.mock.calls.filter(([event]) => event === "hardwareBackPress").at(-1)![1];
      let handled: boolean | null | undefined;
      await act(async () => {
        handled = (onBack as () => boolean | null | undefined)();
      });
      expect(handled).toBe(true);
      expect(screen.queryByTestId("offer-box-filter-panel")).toBeNull();
      expect(icon().props.accessibilityState).toMatchObject({ expanded: false });
    });

    it("pins each tier on one row, its day before it and « Tout écarter (n) » after it", async () => {
      serve(entries());
      await renderInApp(page());
      await screen.findByRole("heading", { name: "Offres à traiter" });

      const rows = screen.getAllByTestId("offer-box-tier-row");
      expect(rows.map((row) => within(row).queryAllByText(/.+/, { includeHiddenElements: true }).map((text) => text.props.children))).toEqual([
        ["Aujourd'hui · ", "À ne pas manquer"],
        ["Aujourd'hui · ", "À regarder"],
        ["Précédemment · ", "À regarder", "Tout écarter (2)"],
      ].map((texts) => expect.arrayContaining(texts)));
      expect(within(rows[2]!).getByRole("button", { name: "Tout écarter dans « À regarder » (2)" })).toBeOnTheScreen();
    });

    it("puts the focus on the filter icon, in view, once « Annuler » is pressed, never on the hidden heading", async () => {
      serve(entries());
      const focus = focused();
      const user = userEvent.setup();
      await renderInApp(page());
      const line = await screen.findByLabelText("Offre a");
      await user.press(within(line).getByRole("button", { name: "Plus tard : Offre a" }));
      await user.press(await screen.findByRole("button", { name: "Annuler" }));

      focusedOn(focus, THE_ICON);
    });

    it("keeps its header in the box with columns, unfolded, the filter icon on the wide bar pressed", async () => {
      setWindow(TABLET);
      serve(entries());
      await renderInApp(page());

      expect(await screen.findByText("4 à traiter · 0 traitée")).toBeOnTheScreen();
      expect(screen.getByRole("button", { name: "Toutes, 4 à traiter" })).toBeOnTheScreen();
      expect(icon().props.accessibilityState).toMatchObject({ expanded: true });
      expect(screen.queryByTestId("offer-box-filter-panel")).toBeNull();
      expect(screen.queryByText(/arrivées aujourd'hui/)).toBeNull();
      expect(screen.queryByTestId("offer-box-tier-row")).toBeNull();
    });

    it("with columns, the filter icon folds the header to its count and unfolds it, as the web does on a computer (#1312); a source chosen stays on the icon", async () => {
      setWindow(TABLET);
      serve(entries());
      const user = userEvent.setup();
      await renderInApp(page());
      await screen.findByText("4 à traiter · 0 traitée");

      await user.press(screen.getByRole("button", { name: "Email, 1 à traiter" }));
      await user.press(icon("Filtrer les offres à traiter : 4 à traiter, source Email"));

      const folded = icon("Filtrer les offres à traiter : 4 à traiter, source Email");
      expect(folded.props.accessibilityState).toMatchObject({ expanded: false });
      expect(within(folded).getByTestId("control-badge", { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByText("4 à traiter · 0 traitée")).toBeOnTheScreen();
      expect(screen.queryByRole("button", { name: "Toutes, 4 à traiter" })).toBeNull();
      expect(screen.queryByTestId("offer-box-filter-panel")).toBeNull();
      expect(screen.queryByRole("link", { name: "Offre b · Acme Industrie" })).toBeNull();

      // Unfolded by the icon: the chips back.
      await user.press(folded);
      expect(icon("Filtrer les offres à traiter : 4 à traiter, source Email").props.accessibilityState).toMatchObject({ expanded: true });
      expect(screen.getByRole("button", { name: "Email, 1 à traiter" })).toBeOnTheScreen();
    });

    it("opens on the chip its address's `source=` chooses (#1231, ADR-0124): the icon says so, the box shows its entries alone", async () => {
      serve(entries());
      await renderInApp(page("email"));

      expect(await screen.findByRole("button", { name: "Filtrer les offres à traiter : 4 à traiter, source Email" })).toBeOnTheScreen();
      expect(screen.getByRole("link", { name: "Offre a · Acme Industrie" })).toBeOnTheScreen();
      expect(screen.queryByRole("link", { name: "Offre b · Acme Industrie" })).toBeNull();
    });

    it("with columns, the chip `source=` chooses is selected in the box; an unknown value is ignored", async () => {
      setWindow(TABLET);
      serve(entries());
      const view = await renderInApp(page("email"));

      expect((await screen.findByRole("button", { name: "Email, 1 à traiter" })).props.accessibilityState).toMatchObject({ selected: true });
      view.unmount();

      await renderInApp(page("inconnue"));
      expect((await screen.findByRole("button", { name: "Toutes, 4 à traiter" })).props.accessibilityState).toMatchObject({ selected: true });
    });

    it("pins a tier's row while its entries scroll under it, from its top to its last entry", () => {
      expect(pinRange(400, 300, 44)).toEqual([400, 656]);
      expect(pinRange(400, 44, 44)).toBeNull();
      expect(pinRange(400, 300, 0)).toBeNull();
    });
  });
});
