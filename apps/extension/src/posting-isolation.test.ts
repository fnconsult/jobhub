// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://espace.talents-fictifs.example/talent/recommandations?jobId=J-2048&recommendationId=R-77"}
import { describe, expect, it } from "vitest";
import { choosePage, noPostingIsolated } from "./frame-choice";
import { readJobPage } from "./job-page";
import { snapshotPage } from "./page-snapshot";
import { FEED_ONLY, MODAL_OVER_FEED, PANE_BESIDE_FEED, POSTING, POSTING_WITH_SIMILAR_OFFERS, SURROUNDINGS, TALENT_SPACE_URL } from "./talent-space.fixtures";

// jsdom lays nothing out, so it has no innerText: the text as it stands is enough here.
if (!("innerText" in HTMLElement.prototype)) Object.defineProperty(HTMLElement.prototype, "innerText", { get(this: HTMLElement) { return this.textContent; } });

const open = (html: string) => {
  document.documentElement.innerHTML = html;
  return document;
};

const expectThePostingAlone = (content: string) => {
  for (const kept of Object.values(POSTING)) expect(content).toContain(kept);
  for (const left of SURROUNDINGS) expect(content).not.toContain(left);
};

describe("a Capture keeps the posting's block, never the whole page (#1303)", () => {
  it("in a talent space, takes the posting open in a modal over the feed of recommendations", () => {
    const { jobOffer } = readJobPage(snapshotPage(open(MODAL_OVER_FEED)));
    expect(jobOffer?.title).toBe(POSTING.title);
    expect(jobOffer?.source.url).toBe(TALENT_SPACE_URL);
    expectThePostingAlone(jobOffer?.content ?? "");
  });

  it("takes the posting open in a pane beside the feed, both in <main>", () => {
    const { jobOffer } = readJobPage(snapshotPage(open(PANE_BESIDE_FEED)));
    expect(jobOffer?.title).toBe(POSTING.title);
    expectThePostingAlone(jobOffer?.content ?? "");
  });

  it("leaves out the similar offers below a posting, the cookie banner, the menu and the footer", () => {
    const { jobOffer } = readJobPage(snapshotPage(open(POSTING_WITH_SIMILAR_OFFERS)));
    expect(jobOffer?.title).toBe(POSTING.title);
    expectThePostingAlone(jobOffer?.content ?? "");
    expect(jobOffer?.content).not.toContain("Offres similaires");
    expect(jobOffer?.content).not.toContain("Poste similaire fictif");
  });

  it("captures nothing from a feed with no posting open, and says it is a Listing page", () => {
    const snapshot = snapshotPage(open(FEED_ONLY));
    expect(snapshot.listingPage).toBe(true);
    const read = readJobPage(snapshot);
    expect(read.jobOffer).toBeNull();
    expect(read.noPostingIsolated).toBe(true);
    // The Side Panel then says no posting could be told apart, rather than « cette page ne peut pas être capturée ».
    const frames = [{ frameId: 0, page: read }];
    expect(choosePage(frames)).toBeNull();
    expect(noPostingIsolated(frames)).toBe(true);
  });
});

describe("a page that lists no other postings", () => {
  const plainPosting = (banner: string) =>
    `<head><title>${POSTING.title} | Société Imaginaire</title></head><body>${banner}
      <header class="site"><nav><a href="/">Accueil</a><a href="/equipe">L'équipe</a></nav></header>
      <div class="content"><h1>${POSTING.title}</h1><p>${POSTING.employer}</p><p>${POSTING.place}</p>
        <p>${POSTING.description}</p><p>${POSTING.profile}</p><p>${POSTING.perks}</p></div>
      <footer><a href="/mentions-legales">Mentions légales</a></footer></body>`;

  it("reads its body without the site's header, menus, footer and cookie banner", () => {
    const cookies = `<div class="cookie-banner"><p>Talents Fictifs utilise des cookies</p><button>Tout accepter</button></div>`;
    const { jobOffer } = readJobPage(snapshotPage(open(plainPosting(cookies))));
    expect(jobOffer?.title).toBe(POSTING.title);
    for (const kept of Object.values(POSTING)) expect(jobOffer?.content).toContain(kept);
    for (const left of ["Accueil", "L'équipe", "Mentions légales", "Talents Fictifs utilise des cookies", "Tout accepter"]) expect(jobOffer?.content).not.toContain(left);
  });

  it("never takes a cookie consent dialog for a posting open in a modal", () => {
    const consent = `<div role="dialog" aria-modal="true" id="consent-dialog"><h2>Vos choix en matière de cookies</h2><p>${"Talents Fictifs utilise des cookies pour mesurer l'audience. ".repeat(6)}</p><button>Tout accepter</button></div>`;
    const { jobOffer } = readJobPage(snapshotPage(open(plainPosting(consent))));
    expect(jobOffer?.title).toBe(POSTING.title);
    expect(jobOffer?.content).toContain(POSTING.description);
    expect(jobOffer?.content).not.toContain("cookies");
  });
});

describe("the guard on what a Capture sends (#1303)", () => {
  const snapshot = (text: string) => ({ url: TALENT_SPACE_URL, title: "Espace talent", heading: POSTING.title, structuredData: [], text });
  const posting = Object.values(POSTING).join("\n");

  it("sends one posting's text", () => {
    expect(readJobPage(snapshot(posting)).jobOffer?.content).toBe(posting);
  });

  it("sends nothing that reads as several postings, nor an abnormally long text, and says no posting was told apart", () => {
    for (const text of [`${posting}\nOffres similaires\nPoste similaire fictif`, `${posting}\n${"Une ligne de plus. ".repeat(2000)}`]) {
      const read = readJobPage(snapshot(text));
      expect(read.jobOffer).toBeNull();
      expect(read.noPostingIsolated).toBe(true);
    }
  });
});

describe("a posting page whose footer links to other postings", () => {
  it("still reads its <main> when the posting has no <h1>", () => {
    const footer = `<footer>${Array.from({ length: 4 }, (_, i) => `<a href="/carrieres/offres/autre-poste-${i}">Autre poste ${i}</a>`).join("")}</footer>`;
    const html = `<head><title>${POSTING.title} | Société Imaginaire</title></head><body><header><nav><a href="/">Accueil</a></nav></header>
      <main><h2>${POSTING.title}</h2><p>${POSTING.employer}</p><p>${POSTING.place}</p><p>${POSTING.description}</p><p>${POSTING.profile}</p><p>${POSTING.perks}</p></main>${footer}</body>`;
    const { jobOffer } = readJobPage(snapshotPage(open(html)));
    for (const kept of Object.values(POSTING)) expect(jobOffer?.content).toContain(kept);
    expect(jobOffer?.content).not.toContain("Autre poste");
  });
});
