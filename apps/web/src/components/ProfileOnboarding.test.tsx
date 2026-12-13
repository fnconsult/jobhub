// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resources } from "@jobhub/shared/i18n";
import { renderInFrench } from "@/design/testing";
import { AiActivityContent, AiActivityProvider } from "./AiActivity";
import { AiActivityLiveProvider } from "./AiActivityLive";
import { EnCeMoment } from "./EnCeMoment";
import { JobSearchNotifications } from "./JobSearchNotifications";
import { ProfileBuilding } from "./ProfileBuilding";
import { ProfileOnboarding } from "./ProfileOnboarding";
import { WorkPane, WorkPaneProvider } from "./WorkPane";

const push = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => "/profils/nouveau", useRouter: () => ({ push, refresh: vi.fn() }) }));

/**
 * /profils/nouveau: the conversation in the page, the Work Pane beside it, and its Activity (#810), fed by the Job Search
 * poll. Outside a FicheProvider, the screen is a phone's (no Activité column to open); `firstWelcome`: no finished Profile (#1051).
 * The Candidate has given EU AI Consent unless a test says otherwise: the CV is then read without asking (#1052).
 */
function NewProfilePage({ firstWelcome = false, euAiConsentGiven = true }: { firstWelcome?: boolean; euAiConsentGiven?: boolean } = {}) {
  return (
    <AiActivityLiveProvider>
      <JobSearchNotifications initial={{ notifications: [], searching: false, running: [] }} everyMs={20} />
      <AiActivityProvider>
        <WorkPaneProvider version="1.2.3">
          <main>
            <ProfileOnboarding firstWelcome={firstWelcome} euAiConsentGiven={euAiConsentGiven} />
          </main>
          <WorkPane />
          <aside aria-label="Activité">
            {/* In the first welcome's split (#1051), the Profile in construction first (Fiche). */}
            {firstWelcome ? <ProfileBuilding /> : null}
            <EnCeMoment />
            <AiActivityContent />
          </aside>
        </WorkPaneProvider>
      </AiActivityProvider>
    </AiActivityLiveProvider>
  );
}

/**
 * The AI Coach's interview as `/api/onboarding/interview` streams it (#1002): each call the next of `turns`, a turn with
 * its Provenance, or "down" (the AI unavailable: the scripted questions take over). Past them, the AI is down too.
 */
function interviewReply(turns: (object | "down")[]): Response {
  const next = turns.shift() ?? "down";
  if (next === "down") return Response.json({ error: "failed", reason: "provider_unavailable" }, { status: 500 });
  const provenance = {
    v: 1,
    steps: [{ kind: "ai", activity: "think_write", task: "onboarding_interview", provider: "mistral", endpoint: "api.eu.mistral.ai", model: "mistral-medium-2508", ms: 800, at: new Date().toISOString(), outcome: "ok", count: 1, tokens: { input: 1200, output: 80 } }],
    sites: [{ kind: "candidate", links: [] }],
    startedAt: new Date().toISOString(),
    wallMs: 800,
  };
  return new Response(`${JSON.stringify({ type: "done", turn: next, provenance })}\n`, { headers: { "content-type": "application/x-ndjson" } });
}

/** A turn of the coach, as the route gives it once the code checked it. */
const ask = (field: string, question: string, extra: object = {}) => ({ ask: { field, question, kind: "text", optional: !["targetRole", "locations"].includes(field), ...extra }, done: false });
const ROLE = ask("targetRole", "Quel poste recherchez-vous ?");
const PLACE = ask("locations", "Dans quelle ville souhaitez-vous travailler ?");
const CONTRACT = {
  ...ask("contractTypes", "Quel type de contrat recherchez-vous ?", { kind: "choice", choices: ["cdi", "cdd", "freelance", "interim"] }),
  proposal: { field: "contractTypes", value: ["cdi"], because: "Un poste de direction est le plus souvent en CDI.", shown: "CDI" },
};
const DONE = { ...ask("summary", "Merci."), done: true };

const conversation = () => screen.getByRole("region", { name: "Créer un profil avec votre coach" });
const thread = () => screen.getByRole("list", { name: "Votre échange avec le coach" });
const reviewPane = () => screen.getByRole("complementary", { name: "Vérifiez votre CV et vos critères de recherche" });
/** The summary's card in the thread (#1004). */
const summary = () => within(thread()).getByRole("region", { name: "Votre recherche d'offres" });

/** The AI unavailable but for one turn, `DONE`: the interview ends at once, its draft empty. */
const interviewDoneAtOnce = () => vi.stubGlobal("fetch", async (url: string) => (url === "/api/onboarding/interview" ? interviewReply([DONE]) : new Response(null, { status: 404 })));

/**
 * To the summary with nothing in the draft, now that « Partir de zéro » is gone (#1006): the questions started, the
 * interview done at once (the fetch stub gives `DONE`).
 */
async function toEmptySummary(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
  await within(thread()).findByRole("region", { name: "Votre recherche d'offres" });
}

describe("creating a Profile is a conversation with the AI Coach (ADR-0070)", () => {
  beforeEach(() => {
    push.mockClear();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    // The AI unavailable: the scripted questions (#1002's fallback), unless a test says otherwise.
    vi.stubGlobal("fetch", async (url: string) => (url === "/api/onboarding/interview" ? interviewReply([]) : new Response(null, { status: 404 })));
  });
  afterEach(() => {
    // Unmounted first: AI Activity's Job Search poll renders nothing more once the stubs are gone.
    cleanup();
    vi.unstubAllGlobals();
  });

  it("opens on the Coach's Introduction, the CV's drop zone a card in the thread, the Questionnaire a suggestion above the box", () => {
    renderInFrench(<NewProfilePage />);
    expect(within(thread()).getByText(/Je vous aide à construire votre CV de référence/)).toBeTruthy();
    expect(within(thread()).getByRole("heading", { name: "J'ai un CV" })).toBeTruthy();
    expect(within(thread()).getByLabelText("Votre CV")).toBeTruthy();
    // « Partir de zéro » is gone (#1006): without a CV, the coach's questions.
    expect(screen.queryByText(/Partir de zéro/)).toBeNull();
    expect(screen.queryByText(/Pas de CV sous la main/)).toBeNull();
    const suggestions = within(conversation()).getByRole("group", { name: "Suggestions" });
    expect(within(suggestions).getByRole("button", { name: "Répondre aux questions de mon coach" })).toBeTruthy();
  });

  describe("« Plus tard », as the « Entretien d'accueil » opens for a Candidate without any Profile (#1050)", () => {
    it("is offered among the suggestions, and postpones the onboarding once clicked", async () => {
      const user = userEvent.setup();
      const postpone = vi.fn(async () => {});
      renderInFrench(<ProfileOnboarding euAiConsentGiven postpone={postpone} />);
      const suggestions = within(conversation()).getByRole("group", { name: "Suggestions" });
      await user.click(within(suggestions).getByRole("button", { name: "Plus tard" }));
      expect(postpone).toHaveBeenCalledTimes(1);
    });

    it("is not offered once the questions start, nor to a Candidate who has a Profile already", async () => {
      const user = userEvent.setup();
      renderInFrench(<ProfileOnboarding euAiConsentGiven postpone={vi.fn(async () => {})} />);
      await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
      expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
      cleanup();
      renderInFrench(<ProfileOnboarding euAiConsentGiven />);
      expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
    });
  });

  it("asks the scripted questions in the thread when the AI cannot lead the interview, and takes the answers in the box at the foot", async () => {
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage />);
    await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));

    const box = await screen.findByLabelText("Votre réponse");
    expect(within(thread()).getByText(/Je continue avec mes questions habituelles, sans l'IA/)).toBeTruthy();
    // The target role first, then the location, then the name (#1047): the Profile is born on the first two.
    expect(within(thread()).getByText("Quel poste recherchez-vous ? Par exemple : « Directeur financier ».")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(box.getAttribute("rows")).toBe("1");
    expect(box.closest(".coach-panel-composer-inline")).toBeTruthy();
    expect(within(thread()).getByText(/Très bien. Je vous pose mes questions une à une/)).toBeTruthy();
    expect(within(thread()).getByText("Répondre aux questions de mon coach")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "J'ai un CV" })).toBeNull();

    // A required question can't be left empty.
    await user.click(screen.getByRole("button", { name: "Envoyer au coach" }));
    expect(screen.getByRole("alert").textContent).not.toBe("");

    await user.type(box, "Directrice financière{Enter}");
    expect(within(thread()).getByText("Directrice financière")).toBeTruthy();
    expect(document.activeElement).toBe((await screen.findByLabelText("Votre réponse")));
    expect(within(thread()).getByText("Dans quelle ville habitez-vous, ou souhaitez-vous travailler ?")).toBeTruthy();
    await user.type(await screen.findByLabelText("Votre réponse"), "Lyon{Enter}");
    expect(await within(thread()).findByText("Quels sont vos prénom et nom ?")).toBeTruthy();
    // Still required.
    await user.click(screen.getByRole("button", { name: "Envoyer au coach" }));
    expect(screen.getByRole("alert").textContent).not.toBe("");
  });

  it("has the coach's look of every conversation (#997): the welcome panel, the « Coach IA » badge, « Envoyer au coach »", async () => {
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage />);
    const welcome = thread().querySelector(".welcome-panel")!;
    expect(welcome.textContent).toMatch(/Je suis un coach IA, pas une personne/);
    // Not the help greeting of the other conversations: this page's box answers no question from the help (#997).
    expect(welcome.textContent).not.toMatch(/Posez votre question/);
    expect(welcome.textContent).toMatch(/Je vous aide à construire votre CV de référence/);
    const box = screen.getByLabelText("Votre message");
    expect(box.closest(".coach-panel-composer-inline")).toBeTruthy();
    expect(within(conversation()).getByRole("button", { name: "Envoyer au coach" })).toBeTruthy();

    await user.click(within(conversation()).getByRole("button", { name: "Le Coach IA : qui il est, ce qu'il voit" }));
    expect(await screen.findByRole("dialog", { name: "Votre coach IA" })).toBeTruthy();
  });

  it("starts the questions from what is typed in the box, and takes « oui » typed for a yes-or-no question", async () => {
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage />);
    await user.type(screen.getByLabelText("Votre message"), "Je n'ai pas de CV à jour{Enter}");
    expect(within(thread()).getByText("Je n'ai pas de CV à jour")).toBeTruthy();
    for (const said of ["Directrice financière", "Lyon", "Marie Dupont", "", "", "Directrice financière", "Acme", "Lyon", "2019 - 2024", "Pilotage"]) {
      if (said) await user.type((await screen.findByLabelText("Votre réponse")), `${said}{Enter}`);
      else await user.click(screen.getByRole("button", { name: "Passer cette question" }));
    }
    await user.type((await screen.findByRole("textbox", { name: "Votre réponse" })), "Non{Enter}");
    expect(within(thread()).getAllByText("Non").length).toBeGreaterThan(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("answers what is sent at the review by sending the Candidate back to it, without AI", async () => {
    interviewDoneAtOnce();
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage />);
    await toEmptySummary(user);
    await user.type(screen.getByLabelText("Votre message"), "Et ensuite ?{Enter}");
    expect(within(thread()).getByText("Et ensuite ?")).toBeTruthy();
    expect(within(thread()).getByText(/Ici, je vous aide seulement à créer ce profil/)).toBeTruthy();
  });

  it("sums up the draft first (#1004), the review form opened in the Work Pane by « Voir le détail », what is changed there shown in the summary", async () => {
    interviewDoneAtOnce();
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage />);
    await toEmptySummary(user);

    // The summary, not the form: an empty draft says so.
    expect(within(thread()).queryByText("Presque fini")).toBeNull();
    expect(within(thread()).getByText("Voici comment je comprends ce que vous recherchez. Ai-je bien compris ?")).toBeTruthy();
    expect(summary().textContent).toMatch(/Je ne sais encore rien de ce que vous recherchez/);
    expect(screen.queryByRole("complementary", { name: "Vérifiez votre CV et vos critères de recherche" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Relire et enregistrer" })).toBeNull();

    await user.click(within(summary()).getByRole("button", { name: "Voir le détail" }));
    await user.type(within(reviewPane()).getByLabelText("Nom et prénom"), "Marie Dupont");
    await user.type(within(reviewPane()).getByLabelText("Poste recherché"), "Comptable");
    await user.click(within(reviewPane()).getByRole("button", { name: "Fermer" }));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Vérifiez votre CV et vos critères de recherche" })).toBeNull());
    expect(summary().querySelector(".onb-summary")!.textContent).toBe("Vous recherchez un poste de Comptable.");
    expect(within(summary()).getByText("Comptable").tagName).toBe("STRONG");

    // Opened again, it keeps what was changed.
    await user.click(within(summary()).getByRole("button", { name: "Voir le détail" }));
    expect((within(reviewPane()).getByLabelText("Nom et prénom") as HTMLInputElement).value).toBe("Marie Dupont");
  });

  it("starts over from the review: the two paths again, the pane closed", async () => {
    interviewDoneAtOnce();
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage />);
    await toEmptySummary(user);
    await user.click(within(summary()).getByRole("button", { name: "Voir le détail" }));
    await user.click(within(reviewPane()).getByRole("button", { name: "Recommencer" }));

    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Vérifiez votre CV et vos critères de recherche" })).toBeNull());
    expect(within(thread()).getByRole("heading", { name: "J'ai un CV" })).toBeTruthy();
  });

  describe("the Profile born at its target role and location (ADR-0106, #999)", () => {
    type Call = { url: string; method: string; body: Record<string, unknown> };
    const interviewCalls: Record<string, unknown>[] = [];
    let calls: Call[];
    let created: number;
    let turns: (object | "down")[];
    let searches: number;
    let polled: string[];
    /** The Job Offers the offered Job Search found: o1 and o2 match the criteria answered (Directrice financière, Lyon). */
    let found: object[];
    const measures = {
      step: "search",
      sources: [
        { source: "france_travail", state: "searched" },
        { source: "web_search", state: "searching" },
      ],
      pagesRead: 3,
      offersAnalysed: 2,
      matched: null,
    };
    const activity = () => screen.getByRole("complementary", { name: "Activité" });
    const now = () => within(activity()).getByRole("region", { name: "En ce moment" });

    beforeEach(() => {
      calls = [];
      polled = [];
      created = 201;
      turns = [];
      searches = 0;
      found = [
        { id: "o1", title: "DAF", employer: "Groupe Ferlac", employerDomain: "ferlac.test", content: "Directrice financière à Lyon.", skills: ["Directrice financière"], location: "Lyon", contractType: "cdi" },
        { id: "o2", title: "DAF", content: "Directrice financière à Lyon.", skills: ["Directrice financière"], location: "Lyon", contractType: "cdd" },
      ];
      vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
        // The Sectors' and Domains' labels: none here.
        if (url === "/api/reference-data") return new Response(null, { status: 404 });
        if (url === "/api/onboarding/interview") {
          interviewCalls.push(JSON.parse(String(init.body)));
          return interviewReply(turns);
        }
        // AI Activity's poll (#1001): the offered Job Search, searching, its run's measures; then the Job Offers it found.
        if (url === "/api/job-searches/notifications") {
          polled.push(url);
          const running = searches > 0 ? [{ jobSearchId: `s${searches}`, profile: { id: "p1", name: "Directrice financière" }, startedAt: new Date().toISOString(), steps: [], live: measures }] : [];
          return Response.json({ notifications: [], searching: running.length > 0, running });
        }
        if (url.startsWith("/api/job-searches/")) {
          polled.push(url);
          return Response.json({
            id: "s1",
            status: "searching",
            failure: null,
            live: { ...measures, jobOfferIds: found.map((offer) => (offer as { id: string }).id) },
            jobOffers: url.includes("known=") ? [] : found,
          });
        }
        calls.push({ url, method: init.method ?? "GET", body: JSON.parse(String(init.body ?? "{}")) });
        if (url === "/api/profiles") return Response.json(created === 201 ? { id: "p1" } : { error: "plan_quota_reached", prompt: null }, { status: created });
        if (url === "/api/profiles/p1/onboarding") return Response.json({ id: "p1", version: 2 });
        if (url === "/api/profiles/p1/onboarding-search") {
          searches += 1;
          return searches > 2 ? Response.json({ error: "used_up" }, { status: 409 }) : Response.json({ id: `s${searches}`, offered: searches === 1 ? "first" : "restart" }, { status: 201 });
        }
        return Response.json({ id: "p1" });
      });
    });

    /** Answers the Questionnaire's first questions in the box, then skips each question left, to its review. */
    async function answerUpToReview(user: ReturnType<typeof userEvent.setup>, answers: string[]) {
      await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
      for (const said of answers) await user.type((await screen.findByLabelText("Votre réponse")), `${said}{Enter}`);
      while (!within(thread()).queryByRole("region", { name: "Votre recherche d'offres" })) {
        await user.click(screen.getByRole("button", { name: "Passer cette question" }));
      }
    }

    it("creates the Profile once the target role and location are answered, its onboarding in progress, starts its offered Job Search, then nothing more until the review", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
      await user.type((await screen.findByLabelText("Votre réponse")), "Directrice financière{Enter}");
      expect(calls).toEqual([]);

      // Born on its second answer (#1047), as in the interview the AI leads: its name is asked after.
      await user.type((await screen.findByLabelText("Votre réponse")), "Lyon{Enter}");
      await waitFor(() => expect(calls).toHaveLength(2));
      expect(calls[1]).toMatchObject({ url: "/api/profiles/p1/onboarding-search", method: "POST" });
      expect(calls[0]).toMatchObject({
        url: "/api/profiles",
        method: "POST",
        body: {
          onboarding: "in_progress",
          searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"] },
          masterCv: { fullName: "", headline: "Directrice financière", location: "Lyon", email: "" },
        },
      });
      expect(within(thread()).getByText("Quels sont vos prénom et nom ?")).toBeTruthy();

      await user.type((await screen.findByLabelText("Votre réponse")), "Marie Dupont{Enter}");
      await user.type((await screen.findByLabelText("Votre réponse")), "marie.dupont@example.fr{Enter}");
      expect(calls).toHaveLength(2);

      // Its Activity says « Profil créé » as soon as it is born, still « En cours ».
      const activity = screen.getByRole("complementary", { name: "Activité" });
      const row = within(activity).getByRole("button", { name: /Création du profil/ });
      await user.click(row);
      expect(document.getElementById(row.getAttribute("aria-controls")!)!.textContent).toMatch(/Profil créé/);
    });

    it("« Cela semble correct » saves the summary on the Profile born: its Search Criteria, then one Master CV Version that finishes it (#1004)", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await answerUpToReview(user, ["Directrice financière", "Lyon", "Marie Dupont", "marie.dupont@example.fr"]);
      expect(summary().querySelector(".onb-summary")!.textContent).toBe("Vous recherchez un poste de Directrice financière ; lieu : Lyon.");
      await user.click(within(summary()).getByRole("button", { name: "Cela semble correct" }));

      // The coach says it is saved, in the thread; the Candidate goes on to the Profile when they choose.
      const toProfile = await within(thread()).findByRole("link", { name: "Continuer vers mon profil" });
      expect(toProfile.getAttribute("href")).toBe("/profils/p1");
      expect(within(thread()).getByText(/C'est noté : votre profil est enregistré/)).toBeTruthy();
      expect(within(summary()).queryByRole("button", { name: "Cela semble correct" })).toBeNull();
      expect(push).not.toHaveBeenCalled();
      // The first offers are Activity's (#1006): one line of the coach says so, « Dans l'activité » under it.
      const firstOffers = within(thread()).getByText(/Vos premières offres s'affichent dans « Activité »/).closest("li")!;
      expect(firstOffers.classList.contains("chat-coach")).toBe(true);
      expect(within(firstOffers).getByRole("button", { name: "Dans l'activité" })).toBeTruthy();
      expect(firstOffers.querySelector(".ds-card")).toBeNull();
      expect(calls.map(({ url, method }) => `${method} ${url}`)).toEqual([
        "POST /api/profiles",
        "POST /api/profiles/p1/onboarding-search",
        "PATCH /api/profiles/p1",
        "POST /api/profiles/p1/onboarding",
      ]);
      expect(calls[2]!.body).toMatchObject({ searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"] } });
      expect(calls[3]!.body).toMatchObject({ basedOnVersion: 1, masterCv: { fullName: "Marie Dupont", email: "marie.dupont@example.fr" } });
    });

    describe("« Et maintenant ? » once the Profile is saved (#1053)", () => {
      /** What POST /api/coach was sent; it replies as it does without streaming. */
      let coachSent: Record<string, unknown>[];
      beforeEach(() => {
        coachSent = [];
        const stub = fetch;
        vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
          if (url !== "/api/coach") return stub(url, init);
          coachSent.push(JSON.parse(String(init.body)));
          return Response.json({
            conversation: { id: "c1", title: "Directrice financière" },
            reply: "Commencez par vos offres à traiter : je vous aide à choisir lesquelles suivre.",
            blocked: { message: false, reply: false },
            provenance: null,
            at: new Date().toISOString(),
            sent: null,
            couldNotAnswer: false,
          });
        });
      });

      /** To « Cela semble correct », clicked: the group of what comes next. */
      async function saved(user: ReturnType<typeof userEvent.setup>) {
        await answerUpToReview(user, ["Directrice financière", "Lyon", "Marie Dupont"]);
        await user.click(within(summary()).getByRole("button", { name: "Cela semble correct" }));
        return within(thread()).findByRole("group", { name: "Et maintenant ?" });
      }

      it("offers two actions, a labelled group reached by the keyboard: « Voir mes offres à traiter », focused, then « Continuer vers mon profil »", async () => {
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        const next = await saved(user);
        const links = within(next).getAllByRole("link");
        expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
          ["Voir mes offres à traiter", "/recherches?profil=p1"],
          ["Continuer vers mon profil", "/profils/p1"],
        ]);
        await waitFor(() => expect(document.activeElement).toBe(links[0]));
        await user.tab();
        expect(document.activeElement).toBe(links[1]);
        expect(push).not.toHaveBeenCalled();
      });

      it("sends to the help under the actions: « Pour la suite, l'aide vous montre ce que Jobbbox sait faire. » opens the Coach Panel's help", async () => {
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        const next = await saved(user);
        const help = within(thread()).getByRole("button", { name: "Pour la suite, l'aide vous montre ce que Jobbbox sait faire." });
        // Under the actions, not one of them.
        expect(next.contains(help)).toBe(false);
        expect(next.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        await user.click(help);
        const dialog = await screen.findByRole("dialog", { name: "Votre coach IA" });
        expect(within(dialog).getByText(/je cherche d'abord dans l'aide de Jobbbox, sans IA/)).toBeTruthy();
      });

      it("answers a message sent once saved with a real reply of the AI Coach, in the Profile's Coach Conversation", async () => {
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        await saved(user);
        await user.type(screen.getByLabelText("Votre message"), "Et maintenant ?{Enter}");
        expect(await within(conversation()).findByText("Commencez par vos offres à traiter : je vous aide à choisir lesquelles suivre.")).toBeTruthy();
        expect(coachSent).toEqual([expect.objectContaining({ subject: { kind: "profile", id: "p1" }, message: "Et maintenant ?", focus: { kind: "profile", id: "p1" } })]);
        // No scripted line any more: neither back to a review nor on to the Profile.
        expect(screen.queryByText(/Ici, je vous aide seulement à créer ce profil/)).toBeNull();
        expect(screen.queryByText(/cliquez sur « Continuer vers mon profil » pour l'ouvrir/)).toBeNull();
        // The onboarding's thread stays above it, its welcome panel not shown a second time.
        expect(within(thread()).getByRole("group", { name: "Et maintenant ?" })).toBeTruthy();
        expect(within(conversation()).getAllByText(/^Je suis un coach IA, pas une personne/)).toHaveLength(1);
      });
    });

    it("tells in the thread that the offered Job Search started, in one line, and starts it again once when the target role changes (#1000)", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await answerUpToReview(user, ["Directrice financière", "Lyon", "Marie Dupont"]);

      const line = await within(thread()).findByText(/je lance dès maintenant une première recherche d'offres, offerte/);
      // Text only, no card of its own: its progress is in Activity (#1001).
      expect(line.closest(".chat-coach")).toBeTruthy();
      expect(within(thread()).queryByRole("link", { name: "Ouvrir la recherche" })).toBeNull();
      expect(thread().querySelector(".ds-stats, .ds-stepper")).toBeNull();

      // Started over, another target role: its Search Criteria changed, the search started again, offered too.
      await user.click(screen.getByRole("button", { name: "Recommencer" }));
      await answerUpToReview(user, ["Contrôleuse de gestion", "Lyon", "Marie Dupont"]);
      expect(await within(thread()).findByText(/je relance la recherche, offerte elle aussi/)).toBeTruthy();

      // A third change asks for nothing more: the restart is spent.
      await user.click(screen.getByRole("button", { name: "Recommencer" }));
      await answerUpToReview(user, ["Comptable", "Lyon", "Marie Dupont"]);
      await waitFor(() => expect(calls.filter((call) => call.url === "/api/profiles/p1" && call.method === "PATCH")).toHaveLength(2));
      expect(calls.filter((call) => call.url === "/api/profiles/p1/onboarding-search")).toHaveLength(2);
    });

    it("shows the offered Job Search « ici » in Activity's « En ce moment », with its run's measures and the Job Offers matching its criteria (#1001)", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
      for (const said of ["Directrice financière", "Lyon", "Marie Dupont"]) await user.type((await screen.findByLabelText("Votre réponse")), `${said}{Enter}`);

      // Asked at once, the page unchanged; then the Job Offers found, once the run says it analysed some.
      const entry = await within(now()).findByRole("article", { name: "Recherche d'offres · Directrice financière" });
      expect(polled[0]).toBe("/api/job-searches/notifications");
      await waitFor(() => expect(polled).toContain("/api/job-searches/s1/live"));
      expect(within(now()).queryByText("Rien ne tourne sur cette page.")).toBeNull();

      const stats = entry.querySelector<HTMLElement>(".ds-stats[aria-label='Ce que la recherche a mesuré']")!;
      const figure = (label: string) => within(stats).getByText(label).parentElement!.querySelector(".ds-stat__value")!.textContent;
      expect(figure("sources consultées")).toBe("2 sur 2");
      expect(figure("pages lues")).toBe("3");
      expect(figure("offres analysées")).toBe("2");
      // Counted by the page, by Match Score against the Search Criteria of the moment: the CDD one too, no contract asked yet.
      await waitFor(() => expect(figure("offres qui vous correspondent")).toBe("2"));
      const sources = within(entry).getByRole("list", { name: "Sources de la recherche" });
      expect(within(sources).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["France Travail · consultée", "Recherche web · en cours…"]);
      expect(sources.querySelector(".ds-status[data-tone='success']")).toBeTruthy();
      expect(within(entry).getByRole("list", { name: "Étapes de la recherche" })).toBeTruthy();
      expect(within(entry).getByText(/Affinée avec :/).textContent).toBe("Affinée avec : Directrice financière · Lyon");
      // Still searching (#1006): its best Job Offers so far, added as they are found; the Candidate may go on, notified.
      expect(within(entry).getByText("Vos meilleures offres jusqu'ici :")).toBeTruthy();
      expect(within(entry).getAllByRole("link", { name: "DAF" }).map((link) => link.getAttribute("href"))).toEqual(["/recherches/s1/offres/o1", "/recherches/s1/offres/o2"]);
      expect(within(entry).getByText(/Les offres s'ajoutent à mesure qu'elles sont trouvées/).textContent).toMatch(/une notification vous préviendra/);

    });

    describe("the first welcome on a phone (#1051)", () => {
      const card = () => within(thread()).queryByRole("region", { name: "Vos premières offres" });
      const answerRoleAndPlace = async (user: ReturnType<typeof userEvent.setup>) => {
        await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
        for (const said of ["Directrice financière", "Lyon", "Marie Dupont"]) await user.type(await screen.findByLabelText("Votre réponse"), `${said}{Enter}`);
      };

      it("tells Activité the Profile in construction as the Candidate answers, until the offered Job Search takes its place", async () => {
        searches = 2;
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage firstWelcome />);
        const building = () => within(activity()).getByRole("region", { name: "Profil en construction" });
        const value = (term: string) => within(building()).getByText(term).nextElementSibling?.textContent;
        expect(value("Poste visé")).toBe("Pas encore dans votre profil");
        await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
        await user.type(await screen.findByLabelText("Votre réponse"), "Directrice financière{Enter}");
        await waitFor(() => expect(value("Poste visé")).toBe("Directrice financière"));
        expect(value("Lecture du CV")).toBe("Sans CV : vos réponses le remplacent");
        expect(value("Lieux")).toBe("Pas encore dans votre profil");
        await user.type(await screen.findByLabelText("Votre réponse"), "Lyon{Enter}");
        await waitFor(() => expect(value("Lieux")).toBe("Lyon"));
      });

      it("shows a card of the first offers in the thread once the offered Job Search found some at the Match Score threshold", async () => {
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage firstWelcome />);
        await answerRoleAndPlace(user);
        const shown = await waitFor(() => {
          const region = card();
          if (!region) throw new Error("no card yet");
          return region;
        });
        const offers = within(shown).getAllByRole("listitem");
        expect(offers).toHaveLength(2);
        // Title, employer, place and Match Score, in words: nothing by colour alone.
        expect(within(offers[0]!).getByRole("link", { name: "DAF" }).getAttribute("href")).toBe("/recherches/s1/offres/o1");
        expect(offers[0]!.textContent).toMatch(/^DAFGroupe Ferlac · Lyon · Match Score \d+\/100$/);
        // The employer's logo beside its name, small (ADR-0126, #1265).
        const logo = offers[0]!.querySelector<HTMLElement>(".first-offers-meta .ds-entity-logo")!;
        expect(logo.dataset.size).toBe("sm");
        expect(logo.querySelector("img")!.getAttribute("src")).toBe("/logos/d/ferlac.test.png?s=64");
        expect(offers[1]!.querySelector(".ds-entity-logo")).toBeNull();
        expect(offers[1]!.textContent).toMatch(/^DAFLyon · Match Score \d+\/100$/);
        expect(within(shown).getByRole("link", { name: "Voir toutes les offres" }).getAttribute("href")).toBe("/recherches/s1");
        // Said once, by the page, and not again by the thread as it changes.
        expect(shown.closest("li")!.getAttribute("aria-live")).toBe("off");
        expect(screen.getByText("Vos premières offres sont arrivées dans la conversation.").getAttribute("aria-live")).toBe("polite");
      });

      it("lists 3 offers at most, the best first", async () => {
        found = [1, 2, 3, 4].map((n) => ({ id: `o${n}`, title: `DAF ${n}`, content: "Directrice financière à Lyon.", skills: ["Directrice financière"], location: "Lyon", contractType: "cdi" }));
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage firstWelcome />);
        await answerRoleAndPlace(user);
        await waitFor(() => expect(card()).not.toBeNull());
        expect(within(card()!).getAllByRole("listitem")).toHaveLength(3);
      });

      it("shows no card when no offer reaches the threshold: the coach's line on the search stays", async () => {
        found = [{ id: "o1", title: "Boulanger", content: "Boulangerie à Brest.", location: "Brest", contractType: "interim", requiredExperienceYears: 0 }];
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage firstWelcome />);
        await answerRoleAndPlace(user);
        await waitFor(() => expect(polled).toContain("/api/job-searches/s1/live"));
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(card()).toBeNull();
        expect(within(thread()).getByText(/je lance dès maintenant une première recherche d'offres/)).toBeTruthy();
      });

      it("shows no card for « Ajouter un profil », a finished Profile already there", async () => {
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        await answerRoleAndPlace(user);
        await waitFor(() => expect(polled).toContain("/api/job-searches/s1/live"));
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(card()).toBeNull();
        expect(screen.queryByText("Vos premières offres sont arrivées dans la conversation.")).toBeNull();
      });
    });

    it("closes the review without leaving the page: no new load of it, which would meet the Plan Quota the Profile born counts in", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await answerUpToReview(user, ["Directrice financière", "Lyon", "Marie Dupont"]);
      await user.click(within(summary()).getByRole("button", { name: "Voir le détail" }));
      await user.click(within(reviewPane()).getByRole("button", { name: "Fermer" }));
      await waitFor(() => expect(screen.queryByRole("complementary", { name: "Vérifiez votre CV et vos critères de recherche" })).toBeNull());
      expect(push).not.toHaveBeenCalled();
      // The thread is still there, with the coach's line on the search.
      expect(within(thread()).getByText(/je lance dès maintenant une première recherche d'offres/)).toBeTruthy();
      // No card above the summary any more (#1001).
      expect(within(thread()).queryByRole("list", { name: "Étapes de la recherche" })).toBeNull();
    });

    it("says nothing of first offers after « Cela semble correct » when no offered Job Search started (#1006)", async () => {
      searches = 2;
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await answerUpToReview(user, ["Directrice financière", "Lyon", "Marie Dupont"]);
      await user.click(within(summary()).getByRole("button", { name: "Cela semble correct" }));
      expect(await within(thread()).findByRole("link", { name: "Continuer vers mon profil" })).toBeTruthy();
      expect(within(thread()).queryByText(/Vos premières offres/)).toBeNull();
    });

    it("goes on without a word when the offered Job Search cannot start (#1000)", async () => {
      searches = 2;
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
      for (const said of ["Directrice financière", "Lyon", "Marie Dupont"]) await user.type((await screen.findByLabelText("Votre réponse")), `${said}{Enter}`);
      await waitFor(() => expect(calls.map((call) => call.url)).toEqual(["/api/profiles", "/api/profiles/p1/onboarding-search"]));
      expect(within(thread()).queryByRole("link", { name: "Voir la recherche" })).toBeNull();
      expect(screen.getByLabelText("Votre réponse")).toBeTruthy();
    });

    it("saves what was changed in « Voir le détail », and the form's own « Enregistrer mon profil » still saves it", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await answerUpToReview(user, ["Directrice financière", "Lyon", "Marie Dupont"]);
      await user.click(within(summary()).getByRole("button", { name: "Voir le détail" }));
      await user.click(within(reviewPane()).getByRole("checkbox", { name: "CDI" }));
      expect(summary().querySelector(".onb-summary")!.textContent).toBe("Vous recherchez un poste de Directrice financière en CDI ; lieu : Lyon.");

      await user.click(within(reviewPane()).getByRole("button", { name: "Enregistrer mon profil" }));
      await waitFor(() => expect(push).toHaveBeenCalledWith("/profils/p1"));
      expect(calls.find((call) => call.method === "PATCH")!.body).toMatchObject({ searchCriteria: { contractTypes: ["cdi"] } });
    });

    it("says in the summary's card which fields to correct when the save refuses them", async () => {
      vi.stubGlobal("fetch", async (url: string) => {
        if (url === "/api/reference-data") return new Response(null, { status: 404 });
        if (url === "/api/onboarding/interview") return interviewReply([DONE]);
        return Response.json({ errors: [{ field: "searchCriteria.targetRole", code: "required" }] }, { status: 400 });
      });
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await toEmptySummary(user);
      await user.click(within(summary()).getByRole("button", { name: "Cela semble correct" }));
      expect((await within(summary()).findByRole("alert")).textContent).toBe(
        "Certains champs sont à compléter ou à corriger : Poste recherché. Corrigez-les dans « Voir le détail ».",
      );
      expect(within(summary()).getByRole("button", { name: "Cela semble correct" })).toBeTruthy();
    });

    it("shows the Upgrade prompt in the thread when the Plan Quota refuses it, and creates nothing behind it", async () => {
      created = 409;
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
      for (const said of ["Directrice financière", "Lyon", "Marie Dupont"]) await user.type((await screen.findByLabelText("Votre réponse")), `${said}{Enter}`);
      expect(await within(thread()).findByText(/Vous avez atteint le nombre de profils/)).toBeTruthy();
      expect(calls).toHaveLength(1);
    });

    describe("the AI Coach leads the interview (#1002)", () => {
      beforeEach(() => {
        interviewCalls.length = 0;
      });

      it("asks one question at a time in the thread, challenges a vague answer, and the Profile is born at its target role and place", async () => {
        turns = [ROLE, { ...ROLE, challenge: "« Finance » est trop vague : quel intitulé de poste ?" }, PLACE, DONE];
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        await user.type(screen.getByLabelText("Votre message"), "Je n'ai pas de CV{Enter}");

        expect(await within(thread()).findByText("Quel poste recherchez-vous ?")).toBeTruthy();
        expect(interviewCalls[0]).toMatchObject({ language: "fr", exchange: [], opener: "Je n'ai pas de CV" });
        // Not optional: no « Passer », and an empty answer is refused.
        expect(screen.queryByRole("button", { name: "Passer cette question" })).toBeNull();
        await user.click(screen.getByRole("button", { name: "Envoyer au coach" }));
        expect(screen.getByRole("alert").textContent).toMatch(/nécessaire/);

        await user.type(await screen.findByLabelText("Votre réponse"), "Finance{Enter}");
        expect(await within(thread()).findByText(/« Finance » est trop vague/)).toBeTruthy();
        expect(interviewCalls[1]).toMatchObject({ exchange: [{ ask: { field: "targetRole" }, reply: { kind: "answer", text: "Finance" } }] });
        await user.type(await screen.findByLabelText("Votre réponse"), "Directrice financière{Enter}");
        await within(thread()).findByText("Dans quelle ville souhaitez-vous travailler ?");
        expect(calls.filter((call) => call.url.startsWith("/api/profiles"))).toEqual([]);

        await user.type(await screen.findByLabelText("Votre réponse"), "Lyon{Enter}");
        await waitFor(() => expect(calls.filter((call) => call.url === "/api/profiles")).toHaveLength(1));
        expect(calls.find((call) => call.url === "/api/profiles")).toMatchObject({
          method: "POST",
          body: { onboarding: "in_progress", searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"], contractTypes: [] }, masterCv: { headline: "Directrice financière" } },
        });
        expect(await within(thread()).findByRole("region", { name: "Votre recherche d'offres" })).toBeTruthy();
      });

      it("never offers « Passer » on the target role or the place, even asked again after a vague answer and said optional by the AI", async () => {
        const optionally = (turn: { ask: object }) => ({ ...turn, ask: { ...turn.ask, optional: true } });
        turns = [optionally(ROLE), { ...optionally(ROLE), challenge: "« Finance » est trop vague : quel intitulé de poste ?" }, optionally(PLACE), DONE];
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));

        await within(thread()).findByText("Quel poste recherchez-vous ?");
        expect(screen.queryByRole("button", { name: "Passer cette question" })).toBeNull();
        await user.type(await screen.findByLabelText("Votre réponse"), "Finance{Enter}");
        expect(await within(thread()).findByText(/« Finance » est trop vague/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Passer cette question" })).toBeNull();
        // An empty answer is refused, not taken as skipped.
        await user.click(screen.getByRole("button", { name: "Envoyer au coach" }));
        expect(screen.getByRole("alert").textContent).toMatch(/nécessaire/);
        expect(interviewCalls).toHaveLength(2);

        await user.type(await screen.findByLabelText("Votre réponse"), "Directrice financière{Enter}");
        await within(thread()).findByText("Dans quelle ville souhaitez-vous travailler ?");
        expect(screen.queryByRole("button", { name: "Passer cette question" })).toBeNull();
      });

      it("proposes a deduction as suggestions: « Oui, … » puts it in the Profile, and a choice by its options", async () => {
        turns = [PLACE, CONTRACT, ask("remoteWorkOptions", "Quel rythme de télétravail vous convient ?", { kind: "choice", choices: ["on_site", "hybrid", "full_remote"] }), DONE];
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
        await user.type(await screen.findByLabelText("Votre réponse"), "Lyon{Enter}");

        expect(await within(thread()).findByText("Je propose : CDI. Un poste de direction est le plus souvent en CDI.")).toBeTruthy();
        const suggestions = within(conversation()).getByRole("group", { name: "Suggestions" });
        expect(within(suggestions).getAllByRole("button").map((button) => button.textContent)).toEqual(["Oui, CDI", "Non, plutôt…", "CDI", "CDD", "Indépendant (freelance)", "Intérim", "Passer cette question"]);
        await waitFor(() => expect(document.activeElement).toBe(within(suggestions).getByRole("button", { name: "Oui, CDI" })));
        await user.click(within(suggestions).getByRole("button", { name: "Oui, CDI" }));
        expect(await within(thread()).findByText("Oui, CDI")).toBeTruthy();

        await user.click(await screen.findByRole("button", { name: "Hybride" }));
        await within(thread()).findByRole("region", { name: "Votre recherche d'offres" });
        expect(interviewCalls.at(-1)).toMatchObject({ draft: { searchCriteria: { contractTypes: ["cdi"], remoteWorkOptions: ["hybrid"] } } });
        // The review shows what was validated, the Profile born when target role and place are known.
        await user.click(within(summary()).getByRole("button", { name: "Voir le détail" }));
        expect((within(reviewPane()).getByRole("checkbox", { name: "CDI" }) as HTMLInputElement).checked).toBe(true);
        expect((within(reviewPane()).getByRole("checkbox", { name: "Hybride" }) as HTMLInputElement).checked).toBe(true);
      });

      it("never puts a proposal refused or ignored in the Profile: « Non, plutôt… » hands over to the box", async () => {
        turns = [{ ...ROLE, proposal: { field: "targetRole", value: "Directrice financière", because: "Votre dernier poste.", shown: "Directrice financière" } }, CONTRACT, PLACE, DONE];
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));

        await user.click(await screen.findByRole("button", { name: "Non, plutôt…" }));
        expect(document.activeElement).toBe(screen.getByLabelText("Votre réponse"));
        expect(screen.queryByRole("button", { name: "Oui, Directrice financière" })).toBeNull();
        await user.type(screen.getByLabelText("Votre réponse"), "Contrôleuse de gestion{Enter}");
        expect(await within(thread()).findByText("Contrôleuse de gestion")).toBeTruthy();

        // The CDI proposed, then ignored: the Candidate skips the question.
        await user.click(await screen.findByRole("button", { name: "Passer cette question" }));
        await user.type(await screen.findByLabelText("Votre réponse"), "Lyon{Enter}");
        await within(thread()).findByRole("region", { name: "Votre recherche d'offres" });

        await waitFor(() => expect(calls.filter((call) => call.url === "/api/profiles")).toHaveLength(1));
        const born = calls.find((call) => call.url === "/api/profiles")!;
        expect(born.body).toMatchObject({ searchCriteria: { targetRole: "Contrôleuse de gestion", contractTypes: [] } });
        expect(JSON.stringify(calls)).not.toContain("Directrice financière");
        expect(JSON.stringify(calls)).not.toContain('"cdi"');
        expect(interviewCalls.at(-1)).toMatchObject({
          exchange: [
            { reply: { kind: "answer", text: "Contrôleuse de gestion", declined: true } },
            { proposal: { value: ["cdi"] }, reply: { kind: "skipped" } },
            { reply: { kind: "answer", text: "Lyon" } },
          ],
        });
      });

      it("saves a criterion validated after the Profile is born on it, through its Search Criteria", async () => {
        turns = [ROLE, PLACE, CONTRACT, DONE];
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
        await user.type(await screen.findByLabelText("Votre réponse"), "Directrice financière{Enter}");
        await user.type(await screen.findByLabelText("Votre réponse"), "Lyon{Enter}");
        // The search in « En ce moment » counts the CDI proposed, « (supposé) » until it is validated (#1001).
        const card = await within(now()).findByRole("article", { name: "Recherche d'offres · Directrice financière" });
        await waitFor(() => expect(within(card).getByText(/Affinée avec :/).textContent).toBe("Affinée avec : Directrice financière · Lyon · CDI (supposé)"));
        await user.click(await screen.findByRole("button", { name: "Oui, CDI" }));
        await waitFor(() =>
          expect(calls.map(({ url, method }) => `${method} ${url}`)).toEqual(["POST /api/profiles", "POST /api/profiles/p1/onboarding-search", "PATCH /api/profiles/p1"]),
        );
        expect(calls[2]!.body).toMatchObject({ searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"], contractTypes: ["cdi"] } });
        // Validated, it narrows the search: in « Affinée avec », no longer supposed; the search is not started again.
        await waitFor(() => expect(within(card).getByText(/Affinée avec :/).textContent).toBe("Affinée avec : Directrice financière · Lyon · CDI"));
      });

      it("hands over to the scripted questions at the next question when the AI fails, not asking again what it knows", async () => {
        turns = [ROLE, PLACE, "down"];
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
        await user.type(await screen.findByLabelText("Votre réponse"), "Directrice financière{Enter}");
        await user.type(await screen.findByLabelText("Votre réponse"), "Lyon{Enter}");

        expect(await within(thread()).findByText(/Je continue avec mes questions habituelles, sans l'IA/)).toBeTruthy();
        expect(within(thread()).getByText("Quels sont vos prénom et nom ?")).toBeTruthy();
        await user.type(await screen.findByLabelText("Votre réponse"), "Marie Dupont{Enter}");
        expect(await within(thread()).findByText("À quelle adresse e-mail les recruteurs peuvent-ils vous écrire ?")).toBeTruthy();
      });

      it("shows the interview in Activity: « Entretien d'accueil » with its model and tokens, no longer « Sans IA »", async () => {
        turns = [ROLE, PLACE];
        const user = userEvent.setup();
        renderInFrench(<NewProfilePage />);
        await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
        await user.type(await screen.findByLabelText("Votre réponse"), "Directrice financière{Enter}");
        await within(thread()).findByText("Dans quelle ville souhaitez-vous travailler ?");

        const activity = screen.getByRole("complementary", { name: "Activité" });
        const row = within(activity).getByRole("button", { name: /Création du profil/ });
        expect(row.textContent).not.toMatch(/Sans IA/);
        await user.click(row);
        const detail = document.getElementById(row.getAttribute("aria-controls")!)!;
        expect(detail.textContent).toMatch(/Entretien d'accueil/);
        expect(detail.textContent).toMatch(/1 réponse/);
        expect(detail.textContent).toMatch(/Mistral/);
        expect(detail.textContent).not.toMatch(/Questionnaire d'accueil/);
      });
    });

    describe("from a CV (#1003): « Profil en construction », then the interview from what it read", () => {
      const READ_CV = {
        masterCv: {
          fullName: "Marie Dupont",
          headline: "Directrice financière",
          email: "marie.dupont@example.fr",
          phone: "",
          location: "Lyon",
          summary: "",
          experience: [{ title: "DAF", employer: "Groupe Seb", location: "Lyon", period: "2015 – 2024", description: "" }],
          education: [],
          skills: ["Consolidation", "IFRS", "Trésorerie", "Contrôle de gestion", "SAP", "Management", "Fiscalité"],
          languages: [],
        },
        searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"] },
        provenance: { v: 1, steps: [{ kind: "ai", activity: "read", task: "cv_parsing", provider: "mistral", endpoint: "api.eu.mistral.ai", model: "mistral-medium-2508", ms: 900, at: new Date().toISOString(), outcome: "ok", count: 1 }], sites: [], startedAt: new Date().toISOString(), wallMs: 900 },
      };
      let readCv: (draft: object) => void;
      /** Whether the device lets things move (prefers-reduced-motion: no-preference). */
      let motion: boolean;
      const now = () => within(screen.getByRole("complementary", { name: "Activité" })).getByRole("region", { name: "En ce moment" });
      /** « Création du profil » in Activité's history, unfolded: its part « Lecture du CV ». */
      async function readingPart(user: ReturnType<typeof userEvent.setup>) {
        const row = await within(screen.getByRole("complementary", { name: "Activité" })).findByRole("button", { name: /Création du profil/ });
        if (row.getAttribute("aria-expanded") !== "true") await user.click(row);
        return document.getElementById(row.getAttribute("aria-controls")!)!.querySelector<HTMLElement>('[data-kind="cv_reading"]')!;
      }
      beforeEach(() => {
        interviewCalls.length = 0;
        motion = true;
        // Activité's glyphs measure their strokes, which jsdom cannot.
        Object.assign(SVGElement.prototype, { getTotalLength: () => 10, getPointAtLength: () => ({ x: 12, y: 12 }) });
        vi.stubGlobal("matchMedia", (query: string) => ({ matches: motion && query.includes("no-preference"), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
        const inner = globalThis.fetch;
        vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
          url === "/api/cv/draft" ? new Promise<Response>((resolve) => (readCv = (draft) => resolve(new Response(`${JSON.stringify({ type: "done", ...draft })}\n`, { headers: { "content-type": "application/x-ndjson" } })))) : inner(url, init),
        );
        vi.useFakeTimers({ shouldAdvanceTime: true });
      });
      afterEach(() => {
        vi.useRealTimers();
      });

      async function uploadCv(user: ReturnType<typeof userEvent.setup>) {
        await user.upload(screen.getByLabelText("Votre CV"), new File(["%PDF"], "cv.pdf", { type: "application/pdf" }));
        await user.click(screen.getByRole("button", { name: "Lire mon CV" }));
      }

      it("shows the reading in Activité, not in the thread: « Lecture de votre profil » under way, then the fields read one by one, an absent one said absent", async () => {
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        turns = [{ ...ROLE, proposal: { field: "targetRole", value: "Directrice financière", because: "C'est ce que j'ai lu dans votre CV.", shown: "Directrice financière" } }];
        renderInFrench(<NewProfilePage />);
        await uploadCv(user);

        // While it is read: « En ce moment », its step under way; the thread says it in one line, no card.
        const step = (await within(now()).findByRole("list", { name: "Profil en construction" })).querySelector("li")!;
        expect(step.getAttribute("aria-current")).toBe("step");
        expect(step.textContent).toMatch(/Lecture de votre profil \(en cours\)/);
        expect(within(thread()).getByText(/^Je lis votre CV\. Suivez la lecture dans « Activité »/)).toBeTruthy();
        expect(within(thread()).queryByRole("list", { name: "Profil en construction" })).toBeNull();
        expect(within(thread()).queryByRole("region", { name: "Profil en construction" })).toBeNull();

        // Read: « Création du profil »'s part, its fields appearing one by one.
        readCv(READ_CV);
        expect(await within(thread()).findByText("Je propose : Directrice financière. C'est ce que j'ai lu dans votre CV.")).toBeTruthy();
        const part = await readingPart(user);
        expect(within(part).queryAllByRole("term").length).toBeLessThan(6);
        await vi.advanceTimersByTimeAsync(350 * 6);
        await waitFor(() => expect(within(part).getAllByRole("term")).toHaveLength(6));
        expect(within(part).getAllByRole("term").map((term) => term.textContent)).toEqual(["Poste visé", "Expérience en années", "Basé à", "Compétences", "Types de contrat", "Salaire souhaité"]);
        expect(within(part).getAllByRole("definition").map((value) => value.textContent)).toEqual([
          "Directrice financière",
          "9 ans",
          "Lyon",
          "Consolidation, IFRS, Trésorerie, Contrôle de gestion, SAP et 2 autres",
          "Pas encore dans votre profil",
          "Pas encore dans votre profil",
        ]);
        expect(within(part).getAllByText("Pas encore dans votre profil")[0]!.tagName).toBe("EM");
        expect(within(part).getByRole("list", { name: "Profil en construction" }).querySelector("li")!.getAttribute("data-status")).toBe("done");
        expect(within(thread()).queryByRole("term")).toBeNull();
      });

      it("shows the fields all at once under prefers-reduced-motion", async () => {
        motion = false;
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        renderInFrench(<NewProfilePage />);
        await uploadCv(user);
        await within(now()).findByRole("list", { name: "Profil en construction" });
        readCv(READ_CV);
        await within(thread()).findByText(/J'ai lu votre CV/);
        expect(within(await readingPart(user)).getAllByRole("term")).toHaveLength(6);
      });

      it("starts the interview from the CV's draft: the role and place to confirm, the Profile born at them with what read it, then only what a CV does not say", async () => {
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        const because = "C'est ce que j'ai lu dans votre CV.";
        turns = [
          { ...ROLE, proposal: { field: "targetRole", value: "Directrice financière", because, shown: "Directrice financière" } },
          { ...PLACE, proposal: { field: "locations", value: ["Lyon"], because, shown: "Lyon" } },
          CONTRACT,
          DONE,
        ];
        renderInFrench(<NewProfilePage />);
        await uploadCv(user);
        readCv(READ_CV);

        await screen.findByRole("button", { name: "Oui, Directrice financière" });
        expect(interviewCalls[0]).toMatchObject({
          exchange: [],
          cv: { targetRole: "Directrice financière", locations: ["Lyon"] },
          draft: { masterCv: { skills: READ_CV.masterCv.skills, experience: READ_CV.masterCv.experience }, searchCriteria: { targetRole: "", locations: [] } },
        });
        expect(interviewCalls[0]).not.toHaveProperty("opener");
        // No candidate's opening line: the coach says it read the CV.
        expect(within(thread()).getByText(/J'ai lu votre CV/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Passer cette question" })).toBeNull();
        await user.click(screen.getByRole("button", { name: "Oui, Directrice financière" }));
        await user.click(await screen.findByRole("button", { name: "Oui, Lyon" }));

        await waitFor(() => expect(calls.filter((call) => call.url === "/api/profiles")).toHaveLength(1));
        expect(calls.find((call) => call.url === "/api/profiles")).toMatchObject({
          body: { onboarding: "in_progress", searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"] }, masterCv: { fullName: "Marie Dupont", skills: READ_CV.masterCv.skills }, provenance: { steps: [{ task: "cv_parsing" }] } },
        });
        await user.click(await screen.findByRole("button", { name: "Passer cette question" }));
        await within(thread()).findByRole("region", { name: "Votre recherche d'offres" });
        // The coach's line on the reading and the exchange stay in the thread at the summary.
        expect(within(thread()).getByText(/^Je lis votre CV/)).toBeTruthy();
        expect(within(thread()).getByText("Oui, Lyon")).toBeTruthy();
      });
    });

    it("creates the Profile at the review's save when the interview gave no target role and location, its onboarding done", async () => {
      turns = [DONE];
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await toEmptySummary(user);
      await user.click(within(summary()).getByRole("button", { name: "Voir le détail" }));
      await user.type(within(reviewPane()).getByLabelText("Nom et prénom"), "Marie Dupont");
      await user.click(within(summary()).getByRole("button", { name: "Cela semble correct" }));
      await waitFor(() => expect(calls).toHaveLength(1));
      expect(calls[0]).toMatchObject({ url: "/api/profiles", method: "POST", body: { onboarding: "done", masterCv: { fullName: "Marie Dupont" } } });
      // Saved, the review form closes.
      await waitFor(() => expect(screen.queryByRole("complementary", { name: "Vérifiez votre CV et vos critères de recherche" })).toBeNull());
    });

    it("resumes a Profile not finished at its review, filled with what is saved, and finishes it", async () => {
      const user = userEvent.setup();
      const resumed = {
        id: "p1",
        version: 1,
        masterCv: { fullName: "Marie Dupont", headline: "Directrice financière", email: "", phone: "", location: "Lyon", summary: "", experience: [], education: [], skills: [], languages: [] },
        searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"], contractTypes: ["cdi" as const], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] },
      };
      renderInFrench(
        <AiActivityLiveProvider>
          <WorkPaneProvider version="1.2.3">
            <ProfileOnboarding resumed={resumed} euAiConsentGiven />
            <WorkPane />
          </WorkPaneProvider>
        </AiActivityLiveProvider>,
      );
      expect(within(thread()).getByText(/Reprenons la création de votre profil/)).toBeTruthy();
      expect(summary().querySelector(".onb-summary")!.textContent).toBe("Vous recherchez un poste de Directrice financière en CDI ; lieu : Lyon.");
      await user.click(within(summary()).getByRole("button", { name: "Voir le détail" }));
      expect((within(reviewPane()).getByLabelText("Nom et prénom") as HTMLInputElement).value).toBe("Marie Dupont");
      expect((within(reviewPane()).getByRole("checkbox", { name: "CDI" }) as HTMLInputElement).checked).toBe(true);

      await user.click(within(summary()).getByRole("button", { name: "Cela semble correct" }));
      expect(await within(thread()).findByRole("link", { name: "Continuer vers mon profil" })).toBeTruthy();
      expect(calls.map(({ url, method }) => `${method} ${url}`)).toEqual(["PATCH /api/profiles/p1", "POST /api/profiles/p1/onboarding"]);
      expect(calls[0]!.body).toMatchObject({ searchCriteria: { contractTypes: ["cdi"] } });
    });
  });

  describe("without a CV, the rest in 4 blocks, to continue later (#1046)", () => {
    type Call = { url: string; method: string; body: Record<string, unknown> };
    let calls: Call[];
    let asked: Record<string, unknown>[];
    let turns: (object | "down")[];
    const REMOTE = ask("remoteWorkOptions", "Quel rythme de télétravail vous convient ?", { kind: "choice", choices: ["on_site", "hybrid", "full_remote"] });
    const JOB = ask("experience.title", "Quel est votre dernier poste ?");
    const EMPLOYER = ask("experience.employer", "Chez quel employeur ?");
    const SKILLS = ask("skills", "Quelles sont vos compétences clés ?");
    const blockMarks = () => [...thread().querySelectorAll(".chat-block-mark")].map((mark) => mark.textContent);

    beforeEach(() => {
      calls = [];
      asked = [];
      turns = [];
      push.mockClear();
      vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
        if (url === "/api/onboarding/interview") {
          asked.push(JSON.parse(String(init.body)));
          return interviewReply(turns);
        }
        if (url.startsWith("/api/job-searches") || url === "/api/reference-data") return new Response(null, { status: 404 });
        calls.push({ url, method: init.method ?? "GET", body: JSON.parse(String(init.body ?? "{}")) });
        if (url === "/api/profiles") return Response.json({ id: "p1" }, { status: 201 });
        if (url === "/api/profiles/p1/onboarding") return Response.json({ id: "p1", version: 2 });
        if (url === "/api/profiles/p1/onboarding-search") return Response.json({ error: "used_up" }, { status: 409 });
        return Response.json({ id: "p1" });
      });
    });

    async function toBorn(user: ReturnType<typeof userEvent.setup>) {
      turns = [ROLE, PLACE, CONTRACT, REMOTE, JOB, EMPLOYER, SKILLS, DONE];
      renderInFrench(<NewProfilePage />);
      await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
      await user.type(await screen.findByLabelText("Votre réponse"), "Directrice financière{Enter}");
      // Not born yet: nothing to continue later.
      await within(thread()).findByText(PLACE.ask.question);
      expect(screen.queryByRole("button", { name: "Continuer plus tard" })).toBeNull();
      await user.type(await screen.findByLabelText("Votre réponse"), "Lyon{Enter}");
      await within(thread()).findByText(CONTRACT.ask.question);
    }

    it("announces the rest in 4 blocks once the target role and place are answered, and marks each block once, in words", async () => {
      const user = userEvent.setup();
      await toBorn(user);
      expect(within(thread()).getByText("Il reste quatre blocs : vos critères, votre parcours, vos compétences et votre présentation.")).toBeTruthy();
      // A heading in the thread, said once where the block starts, never before the Profile is born.
      expect(blockMarks()).toEqual(["Bloc un sur quatre : vos critères"]);
      expect(within(thread()).getByRole("heading", { name: "Bloc un sur quatre : vos critères" })).toBeTruthy();
      // « Passer cette question » on each optional question of a block.
      expect(screen.getByRole("button", { name: "Passer cette question" })).toBeTruthy();

      await user.click(screen.getByRole("button", { name: "Oui, CDI" }));
      await within(thread()).findByText(REMOTE.ask.question);
      expect(blockMarks()).toEqual(["Bloc un sur quatre : vos critères"]);
      await user.click(screen.getByRole("button", { name: "Passer cette question" }));
      await within(thread()).findByText(JOB.ask.question);
      expect(blockMarks()).toEqual(["Bloc un sur quatre : vos critères", "Bloc deux sur quatre : votre parcours"]);
      await user.type(await screen.findByLabelText("Votre réponse"), "DAF{Enter}");
      await within(thread()).findByText(EMPLOYER.ask.question);
      expect(blockMarks()).toHaveLength(2);
      // Nothing resumed here.
      expect(asked.at(-1)).not.toHaveProperty("resumedAt");
    });

    it("« Continuer plus tard », once the Profile is born, saves the answers given and the block reached, and leaves for the Profile", async () => {
      const user = userEvent.setup();
      await toBorn(user);
      await user.click(screen.getByRole("button", { name: "Oui, CDI" }));
      await user.click(await screen.findByRole("button", { name: "Passer cette question" }));
      await user.type(await screen.findByLabelText("Votre réponse"), "DAF{Enter}");
      await within(thread()).findByText(EMPLOYER.ask.question);

      await user.click(within(conversation()).getByRole("button", { name: "Continuer plus tard" }));
      await waitFor(() => expect(push).toHaveBeenCalledWith("/profils/p1"));
      const saved = calls.find((call) => call.method === "PUT")!;
      expect(saved).toMatchObject({
        url: "/api/profiles/p1/onboarding",
        body: { basedOnVersion: 1, block: "career", turns: 5, masterCv: { headline: "Directrice financière", location: "Lyon", experience: [{ title: "DAF" }] } },
      });
      // The criteria answered were saved as they were given, before it.
      expect(calls.findIndex((call) => call.method === "PATCH")).toBeLessThan(calls.indexOf(saved));
    });

    it("« Reprendre la création » reopens the interview at the block reached, not at the start", async () => {
      const user = userEvent.setup();
      turns = [EMPLOYER];
      const resumed = {
        id: "p1",
        version: 2,
        masterCv: { fullName: "", headline: "Directrice financière", email: "", phone: "", location: "Lyon", summary: "", experience: [{ title: "DAF", employer: "", location: "", period: "", description: "" }], education: [], skills: [], languages: [] },
        searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"], contractTypes: ["cdi" as const], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] },
        resumesAt: { block: "career" as const, turns: 5 },
      };
      renderInFrench(
        <AiActivityLiveProvider>
          <WorkPaneProvider version="1.2.3">
            <ProfileOnboarding resumed={resumed} euAiConsentGiven />
            <WorkPane />
          </WorkPaneProvider>
        </AiActivityLiveProvider>,
      );
      expect(await within(thread()).findByText(EMPLOYER.ask.question)).toBeTruthy();
      expect(within(thread()).getByText(/Reprenons la création de votre profil là où vous l'aviez laissée : vos réponses sont enregistrées/)).toBeTruthy();
      expect(blockMarks()).toEqual(["Bloc deux sur quatre : votre parcours"]);
      expect(within(thread()).queryByText(ROLE.ask.question)).toBeNull();
      expect(within(thread()).queryByRole("region", { name: "Votre recherche d'offres" })).toBeNull();
      expect(asked[0]).toMatchObject({ resumedAt: { block: "career", turns: 5 }, exchange: [], draft: { searchCriteria: { contractTypes: ["cdi"] }, masterCv: { experience: [{ title: "DAF" }] } } });

      // Continued later again: from the version it resumed, the turns before counted.
      await user.click(within(conversation()).getByRole("button", { name: "Continuer plus tard" }));
      await waitFor(() => expect(push).toHaveBeenCalledWith("/profils/p1"));
      expect(calls.find((call) => call.method === "PUT")).toMatchObject({ body: { basedOnVersion: 2, block: "career", turns: 5 } });
    });
  });

  describe("« Modifier »: the summary rewritten in the Candidate's words, translated by the AI into changes to validate (#1005)", () => {
    type Call = { url: string; method: string; body: Record<string, unknown> };
    let calls: Call[];
    /** What the AI route answers: its status and body. */
    let understood: { status: number; body: Record<string, unknown> };
    const provenance = {
      v: 1,
      steps: [
        {
          kind: "ai",
          activity: "think_write",
          ms: 900,
          at: "2026-11-12T10:00:00.000Z",
          outcome: "success",
          count: 1,
          task: "coaching",
          provider: "mistral",
          endpoint: "api.eu.mistral.ai",
          model: "mistral-medium-3-5",
          tokens: { input: 300, output: 40 },
        },
      ],
      sites: [{ kind: "candidate", links: [] }],
      startedAt: "2026-11-12T10:00:00.000Z",
      wallMs: 900,
    };

    beforeEach(() => {
      calls = [];
      understood = {
        status: 200,
        body: {
          searchCriteria: { targetRole: "Directrice financière", locations: ["Paris (75)"], contractTypes: ["cdd"], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] },
          changed: ["locations", "contractTypes"],
          other: false,
          provenance,
        },
      };
      vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
        if (url === "/api/reference-data") return new Response(null, { status: 404 });
        calls.push({ url, method: init.method ?? "GET", body: JSON.parse(String(init.body ?? "{}")) });
        if (url === "/api/onboarding/summary-changes") return Response.json(understood.body, { status: understood.status });
        if (url === "/api/profiles") return Response.json({ id: "p1" }, { status: 201 });
        if (url === "/api/profiles/p1/onboarding") return Response.json({ id: "p1", version: 2 });
        return Response.json({ id: "p1" });
      });
    });

    /** Up to the summary, by the Questionnaire: « Vous recherchez un poste de Directrice financière ; lieu : Lyon. » */
    async function toSummary(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
      for (const said of ["Directrice financière", "Lyon", "Marie Dupont"]) await user.type(screen.getByLabelText("Votre réponse"), `${said}{Enter}`);
      while (!within(thread()).queryByRole("region", { name: "Votre recherche d'offres" })) {
        await user.click(screen.getByRole("button", { name: "Passer cette question" }));
      }
    }
    const textBox = () => within(summary()).getByRole("textbox", { name: "Votre recherche d'offres, avec vos mots" }) as HTMLTextAreaElement;
    const asked = () => calls.filter((call) => call.url === "/api/onboarding/summary-changes");

    it("puts the card in « Modification », the summary as plain text; « Annuler » changes nothing and asks no AI", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await toSummary(user);
      await user.click(within(summary()).getByRole("button", { name: "Modifier" }));

      expect(within(summary()).getByText("Modification")).toBeTruthy();
      expect(within(summary()).getByText("Écrivez-le comme vous l'expliqueriez à un recruteur.")).toBeTruthy();
      expect(textBox().value).toBe("Vous recherchez un poste de Directrice financière ; lieu : Lyon.");
      expect(document.activeElement).toBe(textBox());
      // The detail form does not open.
      expect(screen.queryByRole("complementary", { name: "Vérifiez votre CV et vos critères de recherche" })).toBeNull();

      await user.type(textBox(), " Et en CDD.");
      await user.click(within(summary()).getByRole("button", { name: "Annuler" }));
      expect(summary().querySelector(".onb-summary")!.textContent).toBe("Vous recherchez un poste de Directrice financière ; lieu : Lyon.");
      expect(within(summary()).queryByRole("textbox")).toBeNull();
      expect(document.activeElement).toBe(within(summary()).getByRole("button", { name: "Modifier" }));
      expect(asked()).toEqual([]);
    });

    it("« Terminé » shows the changes understood, made once validated: the summary composed again and asked again, then saved", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await toSummary(user);
      await user.click(within(summary()).getByRole("button", { name: "Modifier" }));
      await user.clear(textBox());
      await user.type(textBox(), "Je cherche un poste de Directrice financière en CDD, à Paris plutôt qu'à Lyon.");
      await user.click(within(summary()).getByRole("button", { name: "Terminé" }));

      expect(await within(summary()).findByText("J'ai compris : + CDD, − Lyon, + Paris (75)")).toBeTruthy();
      expect(asked()).toEqual([
        {
          url: "/api/onboarding/summary-changes",
          method: "POST",
          body: {
            criteria: { targetRole: "Directrice financière", locations: ["Lyon"], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] },
            summaryText: "Vous recherchez un poste de Directrice financière ; lieu : Lyon.",
            rewritten: "Je cherche un poste de Directrice financière en CDD, à Paris plutôt qu'à Lyon.",
          },
        },
      ]);
      // Nothing changed before it is validated.
      expect(summary().querySelector(".onb-summary")!.textContent).toBe("Vous recherchez un poste de Directrice financière ; lieu : Lyon.");

      await user.click(within(summary()).getByRole("button", { name: "Valider ces changements" }));
      expect(summary().querySelector(".onb-summary")!.textContent).toBe("Vous recherchez un poste de Directrice financière en CDD ; lieu : Paris (75).");
      expect(within(summary()).getByText("C'est noté : voici votre résumé mis à jour. Ai-je bien compris ?")).toBeTruthy();

      await user.click(within(summary()).getByRole("button", { name: "Cela semble correct" }));
      expect(await within(thread()).findByRole("link", { name: "Continuer vers mon profil" })).toBeTruthy();
      const patch = calls.find((call) => call.method === "PATCH" && call.url === "/api/profiles/p1");
      expect(patch?.body).toMatchObject({ searchCriteria: { locations: ["Paris (75)"], contractTypes: ["cdd"] } });
    });

    it("« Annuler » on the changes understood leaves the summary as it was", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await toSummary(user);
      await user.click(within(summary()).getByRole("button", { name: "Modifier" }));
      await user.type(textBox(), " En CDD, à Paris.");
      await user.click(within(summary()).getByRole("button", { name: "Terminé" }));
      await within(summary()).findByText(/J'ai compris/);
      await user.click(within(summary()).getByRole("button", { name: "Annuler" }));
      expect(summary().querySelector(".onb-summary")!.textContent).toBe("Vous recherchez un poste de Directrice financière ; lieu : Lyon.");
      expect(within(summary()).queryByText(/J'ai compris/)).toBeNull();
    });

    it("says so, and keeps the summary, when the AI's answer is unusable; sends to « Voir le détail » what is not a Search Criterion", async () => {
      const user = userEvent.setup();
      understood = { status: 422, body: { error: "unusable", provenance: null } };
      renderInFrench(<NewProfilePage />);
      await toSummary(user);
      await user.click(within(summary()).getByRole("button", { name: "Modifier" }));
      await user.type(textBox(), " En CDD.");
      await user.click(within(summary()).getByRole("button", { name: "Terminé" }));
      expect(await within(summary()).findByText(/Je n'ai pas réussi à traduire votre texte en changements de critères : votre résumé reste tel quel/)).toBeTruthy();
      expect(summary().querySelector(".onb-summary")!.textContent).toBe("Vous recherchez un poste de Directrice financière ; lieu : Lyon.");

      understood = {
        status: 200,
        body: { searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"], contractTypes: [], remoteWorkOptions: [], sectors: [], subsectors: [], domains: [] }, changed: [], other: true, provenance },
      };
      await user.click(within(summary()).getByRole("button", { name: "Modifier" }));
      await user.type(textBox(), " Je maîtrise SAP.");
      await user.click(within(summary()).getByRole("button", { name: "Terminé" }));
      expect(await within(summary()).findByText(/ne se change pas ici : utilisez « Voir le détail »/)).toBeTruthy();
    });

    it("asks no AI for the summary sent back as it was", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await toSummary(user);
      await user.click(within(summary()).getByRole("button", { name: "Modifier" }));
      await user.click(within(summary()).getByRole("button", { name: "Terminé" }));
      expect(within(summary()).getByText(/Je ne vois aucun changement de vos critères de recherche/)).toBeTruthy();
      expect(asked()).toEqual([]);
    });

    it("shows the step in « Création du profil », with its model and tokens", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await toSummary(user);
      await user.click(within(summary()).getByRole("button", { name: "Modifier" }));
      await user.type(textBox(), " En CDD, à Paris.");
      await user.click(within(summary()).getByRole("button", { name: "Terminé" }));
      await within(summary()).findByText(/J'ai compris/);

      const activity = screen.getByRole("complementary", { name: "Activité" });
      const row = within(activity).getByRole("button", { name: /Création du profil/ });
      await user.click(row);
      const detail = document.getElementById(row.getAttribute("aria-controls")!)!;
      expect(detail.textContent).toMatch(/Modification du résumé/);
      expect(detail.textContent).toMatch(/Mistral Medium 3\.5/);
      expect(detail.textContent).toMatch(/Modification du résumé340 jetons/);
    });
  });

  describe("its Activity (#810): one entry « Création du profil », as the Candidate goes", () => {
    const activity = () => screen.getByRole("complementary", { name: "Activité" });
    const creation = async (user: ReturnType<typeof userEvent.setup>) => {
      const row = within(activity()).getByRole("button", { name: /Création du profil/ });
      if (row.getAttribute("aria-expanded") === "false") await user.click(row);
      return document.getElementById(row.getAttribute("aria-controls")!)!;
    };

    it("is empty before anything is done", () => {
      renderInFrench(<NewProfilePage />);
      expect(activity().textContent).toContain("Rien encore sur cette page.");
    });

    it("counts the questionnaire's answers, the questions written by Jobbbox, without AI", async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await user.click(screen.getByRole("button", { name: "Répondre aux questions de mon coach" }));
      await user.type((await screen.findByLabelText("Votre réponse")), "Directrice financière{Enter}");
      await user.type((await screen.findByLabelText("Votre réponse")), "Lyon{Enter}");

      const detail = await creation(user);
      expect(detail.textContent).toMatch(/Questionnaire d'accueilQuestions écrites par Jobbbox · 2 réponses · Sans IA/);
      expect(within(activity()).getByRole("button", { name: /Création du profil/ }).textContent).toMatch(/En cours · Sans IA/);
    });

    it("adds the review once opened, and forgets it all when the Candidate starts over", async () => {
      interviewDoneAtOnce();
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage />);
      await toEmptySummary(user);
      expect((await creation(user)).textContent).toMatch(/RelecturePar vous · Sans IA/);

      await user.click(within(screen.getByRole("group", { name: "Suggestions" })).getByRole("button", { name: "Recommencer" }));
      await waitFor(() => expect(activity().textContent).toContain("Rien encore sur cette page."));
    });
  });
});

describe("the EU AI Consent proposed before the CV is read (#1052)", () => {
  type Call = { url: string; method: string };
  let calls: Call[];
  /** How `/api/account/eu-ai-consent` answers a PUT: the consent dated, or a failure. */
  let consentStatus: number;
  /** How `/api/cv/draft` answers: the CV read, or refused as empty. */
  let cvStatus: number;
  const GIVEN_AT = "2026-11-18T09:30:00.000Z";
  /** The sentence Mon compte › IA européenne's validated text starts with, word for word. */
  const OFFER =
    "Avec votre accord, chaque demande à l'IA qui contient vos données d'identité (nom, adresse, téléphone, e-mail ou texte de votre CV) est traitée par Mistral AI, un fournisseur d'IA européen.";
  const read = () => calls.filter((call) => call.url === "/api/cv/draft");
  const consents = () => calls.filter((call) => call.url === "/api/account/eu-ai-consent");
  const suggestions = () => within(conversation()).getByRole("group", { name: "Suggestions" });

  beforeEach(() => {
    calls = [];
    consentStatus = 200;
    cvStatus = 400;
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? "GET" });
      if (url === "/api/account/eu-ai-consent") return consentStatus === 200 ? Response.json({ givenAt: GIVEN_AT }) : Response.json({ error: "failed" }, { status: consentStatus });
      // The reading refused: the page stays where the CV is chosen, so that a second file can be chosen.
      if (url === "/api/cv/draft") return Response.json({ error: "empty" }, { status: cvStatus });
      return new Response(null, { status: 404 });
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  async function chooseAndRead(user: ReturnType<typeof userEvent.setup>, name = "cv.pdf") {
    await user.upload(screen.getByLabelText("Votre CV"), new File(["%PDF"], name, { type: "application/pdf" }));
    await user.click(screen.getByRole("button", { name: "Lire mon CV" }));
  }

  it("asks in the thread, in one sentence of Mon compte's validated text, before the CV leaves for the AI: two choices of the same weight, none selected", async () => {
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage euAiConsentGiven={false} />);
    await chooseAndRead(user);

    const line = await within(thread()).findByText((_, element) => element?.tagName === "P" && element.textContent === OFFER);
    expect(line.closest("li")!.classList.contains("chat-coach")).toBe(true);
    expect(resources.fr.translation.euAiConsent.explanation.startsWith(OFFER)).toBe(true);
    // Nothing sent to the AI while the Candidate has not answered.
    expect(read()).toHaveLength(0);
    expect(consents()).toHaveLength(0);

    const accept = within(suggestions()).getByRole("button", { name: "Donner mon accord" });
    const notNow = within(suggestions()).getByRole("button", { name: "Pas maintenant" });
    expect(accept.className).toBe(notNow.className);
    expect(within(suggestions()).getAllByRole("button")).toHaveLength(2);
    // Nothing pre-selected: no choice pressed, checked or focused for the Candidate.
    for (const choice of [accept, notNow]) {
      expect(choice.getAttribute("aria-pressed")).toBeNull();
      expect(document.activeElement).not.toBe(choice);
    }
    // The CV's « Lire mon CV » waits for the answer.
    expect(screen.queryByRole("button", { name: "Lire mon CV" })).toBeNull();
  });

  it("« Pas maintenant » reads the CV as today, with Redaction: no consent recorded", async () => {
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage euAiConsentGiven={false} />);
    await chooseAndRead(user);
    await user.click(await within(suggestions()).findByRole("button", { name: "Pas maintenant" }));

    await waitFor(() => expect(read()).toHaveLength(1));
    expect(consents()).toHaveLength(0);
    // The Candidate's choice stays in the thread, the question gone from the suggestions.
    expect(within(thread()).getByText("Pas maintenant")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pas maintenant" })).toBeNull();
  });

  it("« Donner mon accord » records the same dated consent as Mon compte › IA européenne, then reads the CV", async () => {
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage euAiConsentGiven={false} />);
    await chooseAndRead(user);
    await user.click(await within(suggestions()).findByRole("button", { name: "Donner mon accord" }));

    await waitFor(() => expect(read()).toHaveLength(1));
    expect(consents()).toEqual([{ url: "/api/account/eu-ai-consent", method: "PUT" }]);
    // Recorded before the CV leaves: its reading already goes the EU AI Consent's way.
    expect(calls.findIndex((call) => call.url === "/api/account/eu-ai-consent")).toBeLessThan(calls.findIndex((call) => call.url === "/api/cv/draft"));
    expect(within(thread()).getByText("Donner mon accord")).toBeTruthy();
  });

  it("says so when the consent cannot be recorded, reads nothing, and keeps both choices", async () => {
    consentStatus = 500;
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage euAiConsentGiven={false} />);
    await chooseAndRead(user);
    await user.click(await within(suggestions()).findByRole("button", { name: "Donner mon accord" }));

    expect((await within(thread()).findByRole("alert")).textContent).toBe("Une erreur est survenue. Réessayez.");
    expect(read()).toHaveLength(0);
    await user.click(within(suggestions()).getByRole("button", { name: "Pas maintenant" }));
    await waitFor(() => expect(read()).toHaveLength(1));
  });

  it("does not ask a Candidate who has already consented", async () => {
    const user = userEvent.setup();
    renderInFrench(<NewProfilePage euAiConsentGiven />);
    await chooseAndRead(user);

    await waitFor(() => expect(read()).toHaveLength(1));
    expect(screen.queryByRole("button", { name: "Pas maintenant" })).toBeNull();
    expect(within(thread()).queryByText(OFFER)).toBeNull();
  });

  for (const answer of ["Pas maintenant", "Donner mon accord"]) {
    it(`does not ask again during this onboarding once answered « ${answer} », for another CV`, async () => {
      const user = userEvent.setup();
      renderInFrench(<NewProfilePage euAiConsentGiven={false} />);
      await chooseAndRead(user);
      await user.click(await within(suggestions()).findByRole("button", { name: answer }));
      await waitFor(() => expect(read()).toHaveLength(1));
      // The reading refused that file: the Candidate chooses another.
      await screen.findByText(/Nous n'avons trouvé aucun texte dans ce fichier/);

      await chooseAndRead(user, "autre-cv.pdf");
      await waitFor(() => expect(read()).toHaveLength(2));
      expect(screen.queryByRole("button", { name: "Pas maintenant" })).toBeNull();
      expect(consents().length).toBeLessThanOrEqual(1);
    });
  }
});
