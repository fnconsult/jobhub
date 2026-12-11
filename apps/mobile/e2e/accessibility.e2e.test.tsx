// The key screens at the system's largest text size (#705, ADR-0009), through the app's real entry: on a phone and on a
// tablet, every control named for VoiceOver and TalkBack, no text cut, and a tablet's columns opened full page. The
// automatic part of the app's accessibility floor; the Maestro flows look at the same screens on simulators
// (apps/mobile/maestro/flows/2-ecrans-cles.yaml), where their captures are checked.
import { screen, userEvent, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import { Dimensions } from "react-native";
import { fakeCoachWeb, withCoach, type FakeCoachWeb } from "../src/coach/testing";
import type { AppSession } from "../src/session/app-session";
import type { fakeWebApp } from "../src/session/testing";
import { cutTexts, entityLogos, unnamedControls } from "../src/testing-accessibility";
import { WEB_APP_URL } from "../src/web-app-url";

jest.setTimeout(60_000);

jest.mock("expo-localization", () => ({ getLocales: () => [{ languageCode: "fr" }] }));
jest.mock("expo-font", () => ({ ...jest.requireActual("expo-font"), useFonts: () => [true, null] }));
jest.mock("expo-network", () => ({
  getNetworkStateAsync: async () => ({ isConnected: true }),
  addNetworkStateListener: () => ({ remove: () => {} }),
}));
const mockWeb = {} as { app: ReturnType<typeof fakeWebApp>; session: AppSession };
jest.mock("../src/session/instance", () => {
  const { fakeWebApp, memoryStorage, memoryWebViewCookies, TEST_BASE_URL } = jest.requireActual("../src/session/testing");
  const { createAppSession } = jest.requireActual("../src/session/app-session");
  mockWeb.app = fakeWebApp();
  mockWeb.session = createAppSession({ baseURL: TEST_BASE_URL, storage: memoryStorage(), fetch: mockWeb.app.fetch, webViewCookies: memoryWebViewCookies() });
  return { appSession: mockWeb.session };
});
// Not hoisted: it replaces Expo Router's own mock, whose scheme is not the app's (as in app.e2e.test.tsx).
jest.doMock("expo-linking", () => ({ ...jest.requireActual("expo-linking"), useLinkingURL: () => null }));

const EMAIL = "marie.dupont@example.fr";
const jobOffer = {
  id: "o1",
  title: "Responsable qualité et amélioration continue des sites",
  employer: "Aéroline Industries",
  employerDomain: "aeroline-industries.fr",
  location: "Toulouse",
  url: "https://www.indeed.fr/viewjob?jk=1",
  postedAt: null,
  expiredAt: null,
};
/** The web app's reads behind the key screens: long names, which a phone at the largest text size must wrap, not cut. */
const coachWeb = (): FakeCoachWeb =>
  fakeCoachWeb({
    conversations: [{ id: "c1", title: "Préparer la négociation du salaire avec la directrice des ressources humaines" }],
    reads: {
      "/api/applications": {
        applications: [
          { id: "a1", title: jobOffer.title, employer: jobOffer.employer, employerDomain: jobOffer.employerDomain, status: "interview", matchScore: 82, toHandle: "follow_up", nextDeadline: null, expired: false, reportedByYou: false, archived: false },
        ],
        toHandle: 1,
        archivedHidden: 0,
      },
      "/api/applications/a1": {
        id: "a1",
        status: "interview",
        statusChangedAt: "2026-11-02T09:00:00.000Z",
        createdAt: "2026-10-28T09:00:00.000Z",
        jobOffer,
        profile: { id: "p1", name: "Qualité aéronautique" },
        matchScore: 82,
        reportedUnavailableAt: null,
        interviews: [],
      },
      "/api/applications/a1/documents": { documentLanguage: "fr", documents: [] },
      "/api/agenda": {
        toSchedule: [],
        days: [
          {
            day: "2031-03-12",
            items: [
              {
                kind: "interview",
                id: "i1",
                applicationId: "a1",
                jobTitle: jobOffer.title,
                employer: jobOffer.employer,
                scheduledAt: "2031-03-12T13:30:00.000Z",
                durationMinutes: 45,
                format: "video",
                place: "Teams : https://teams.microsoft.com/l/meetup-join/exemple",
                note: null,
                cancelledAt: null,
                reschedules: [],
              },
            ],
          },
        ],
      },
      "/api/job-searches": { profiles: [{ profile: { id: "p1", name: "Qualité aéronautique" }, searches: [] }], unseen: 0 },
      // Recherches d'offres' Offer box: one Job Offer à traiter, its tags long (« arrivée le … », its source, its Profile).
      "/api/offer-box": {
        today: "2026-11-05",
        toHandle: 1,
        entries: [
          {
            id: "e1",
            jobOffer: { ...jobOffer, contractType: "cdi" },
            profile: { id: "p1", name: "Qualité aéronautique" },
            scoredWith: { id: "p1", name: "Qualité aéronautique" },
            matchScore: 82,
            firstArrivalAt: "2026-10-28T09:00:00.000Z",
            arrivalDay: "2026-10-28",
            sources: [{ source: "job_search", at: "2026-10-28T09:00:00.000Z" }],
            state: "to_handle",
            applicationId: null,
            followedAt: null,
            dismissalReason: null,
            dismissedAt: null,
            laterUntil: null,
          },
        ],
      },
    },
  });

/** The system's largest text size, as React Native reads it: iOS's AX5, Android's 200 % (apps/mobile/maestro/devices.ts). */
const LARGEST = { ios: 3.571, android: 2 };
const window = (width: number, height: number, fontScale: number) => {
  const size = { width, height, scale: 2, fontScale };
  Dimensions.set({ window: size, screen: size });
};
const PHONE = [375, 667] as const;
const TABLET = [1376, 1032] as const;
/**
 * Half of an iPad's landscape screen in Split View, less the divider. Maestro cannot drive Split View (#904): its window
 * is checked here, and on the device by hand (docs/ops/mobile.md).
 */
const SPLIT_HALF = [683, 1032] as const;

async function launch(path: string) {
  if ((await mockWeb.session.current()).kind !== "signedIn") {
    await mockWeb.session.askLink(EMAIL);
    await mockWeb.session.openLink(mockWeb.app.linkFor(EMAIL));
  }
  jest.spyOn(globalThis, "fetch").mockImplementation(withCoach(coachWeb(), (input, init) => mockWeb.app.fetch(input, init)));
  await renderRouter("./src/app", { initialUrl: path });
  await waitFor(() => expect(screen.queryByLabelText("Ouverture de votre compte…")).toBeNull());
}

beforeEach(() => jest.requireMock("../src/session/instance"));
afterEach(() => jest.restoreAllMocks());

/** Each key screen (apps/mobile/maestro/seed.ts, KEY_SCREENS), as the person reaches it, and what shows it is there. */
const KEY_SCREENS: [string, string, () => Promise<unknown>][] = [
  ["accueil", "/", () => screen.findByLabelText("Votre message")],
  ["candidatures", "/candidatures", () => screen.findByText("1 candidature")],
  ["fiche", "/candidatures/a1", async () => (await screen.findByLabelText("Votre message"), await openFiche())],
  // Recherches d'offres opens on its Offer box (ADR-0090), its menu's conversation below it.
  ["recherches", "/recherches", async () => (await screen.findByRole("button", { name: `Suivre : ${jobOffer.title}` }), await screen.findByText("Vos recherches par profil"))],
  ["agenda", "/agenda", () => screen.findByText(jobOffer.title)],
  ["conversation", "/conversations/c1", () => screen.findByLabelText("Votre message")],
];

/** The key screens that name an employer, each with its Entity Logo or its Monogram (ADR-0126, #1267). */
const WITH_LOGOS = new Set(["candidatures", "fiche", "recherches", "agenda"]);
/** An Entity Logo grows with the text up to twice its largest size, 40 pt (src/ui/EntityLogo.tsx). */
const LARGEST_LOGO = 2 * 40;

/** The Fiche, full page behind « Fiche » when the panes are not columns. */
async function openFiche() {
  if (screen.queryByText("Statut")) return;
  await userEvent.setup().press(screen.getByRole("button", { name: "Fiche" }));
  await screen.findByText("Statut");
}

describe.each([
  ["a small phone, iOS's largest text", PHONE, LARGEST.ios],
  ["a small phone, Android's largest text", PHONE, LARGEST.android],
  ["a tablet in landscape, iOS's largest text", TABLET, LARGEST.ios],
  ["half of an iPad in Split View, iOS's largest text", SPLIT_HALF, LARGEST.ios],
])("The key screens on %s (#705)", (_name, [width, height], fontScale) => {
  beforeEach(() => window(width, height, fontScale));

  it.each(KEY_SCREENS)("%s names every control for VoiceOver and TalkBack, and cuts no text", async (_screen, path, shown) => {
    await launch(path);
    await shown();
    expect(unnamedControls()).toEqual([]);
    expect(cutTexts()).toEqual([]);
    // Its employers' and sites' logos: no larger than twice their size beside their names, and read from Jobbbox alone.
    const logos = entityLogos();
    if (WITH_LOGOS.has(_screen)) expect(logos.length).toBeGreaterThan(0);
    for (const logo of logos) {
      expect(logo.side).toBeLessThanOrEqual(LARGEST_LOGO);
      if (logo.uri) expect(new URL(logo.uri).origin).toBe(new URL(WEB_APP_URL).origin);
    }
  });
});

describe("Half of an iPad in Split View (#705, #904)", () => {
  it("lays the app out full page, the Sidebar in a drawer behind « Menu », the Fiche behind « Fiche »", async () => {
    window(...SPLIT_HALF, 1);
    await launch("/candidatures/a1");
    await screen.findByLabelText("Votre message");
    expect(screen.getByRole("button", { name: "Menu" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Masquer le menu" })).toBeNull();
    await openFiche();
    expect(screen.getByRole("button", { name: "Vers le coach" })).toBeOnTheScreen();
  });
});

describe("A tablet's columns at the largest text size (#705)", () => {
  it("opens the Fiche beside the conversation at the default text size", async () => {
    window(...TABLET, 1);
    await launch("/candidatures/a1");
    expect(await screen.findByText("Statut")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Masquer le menu" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Fermer" })).toBeNull();
  });

  it("opens it full page, with « Vers le coach », the Sidebar in a drawer, at the largest", async () => {
    window(...TABLET, LARGEST.ios);
    await launch("/candidatures/a1");
    await screen.findByLabelText("Votre message");
    expect(screen.getByRole("button", { name: "Menu" })).toBeOnTheScreen();
    await openFiche();
    expect(screen.getByRole("button", { name: "Vers le coach" })).toBeOnTheScreen();
  });
});
