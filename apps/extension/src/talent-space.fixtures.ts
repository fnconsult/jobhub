/**
 * Invented pages for #1303, never a real posting's text: a signed-in talent space (a single-page app) whose feed of
 * recommendations lists postings, the selected one shown in a panel or a modal over the list and named by a query
 * parameter (`?jobId=…&recommendationId=…`), between the site's header, menu, cookie banner and footer.
 */

/** The selected posting's address in the talent space: the posting is named by its query, not by its own path. */
export const TALENT_SPACE_URL = "https://espace.talents-fictifs.example/talent/recommandations?jobId=J-2048&recommendationId=R-77";

export const POSTING = {
  title: "Chargée de mission transition énergétique (F/H)",
  employer: "Société Imaginaire des Énergies",
  place: "Nantes (44) · CDI · Hybride",
  description: "Vous coordonnez le plan de sobriété énergétique des sites de la Société Imaginaire et suivez ses indicateurs.",
  profile: "Diplômé d'un master en énergie, vous avez trois ans d'expérience en conduite de projets de transition.",
  perks: "Douze jours de RTT, mutuelle prise en charge à 80 %, forfait mobilités durables.",
} as const;

const COOKIES = `<div id="cookie-consent" class="cookie-banner" role="region" aria-label="Cookies">
  <p>Talents Fictifs utilise des cookies pour mesurer l'audience de l'espace talent.</p><button>Tout accepter</button><button>Paramétrer</button></div>`;

const HEADER = `<header class="topbar"><a href="/talent" class="brand">Talents Fictifs</a>
  <nav aria-label="Principal"><a href="/talent/recommandations">Recommandations</a><a href="/talent/candidatures">Mes candidatures</a><a href="/talent/messages">Messagerie</a><a href="/talent/profil">Mon profil</a></nav></header>`;

const MENU = `<aside class="sidebar"><ul class="menu"><li><a href="/talent/alertes">Mes alertes</a></li><li><a href="/talent/favoris">Mes favoris</a></li><li><a href="/talent/parametres">Paramètres du compte</a></li></ul></aside>`;

const FOOTER = `<footer class="site-footer"><a href="/mentions-legales">Mentions légales</a><a href="/confidentialite">Politique de confidentialité</a><p>© 2026 Talents Fictifs, plateforme inventée</p></footer>`;

/** The feed's cards: other recommended postings, each linking to itself by its query. */
const CARDS = Array.from(
  { length: 6 },
  (_, i) => `<li class="reco-card${i === 2 ? " is-selected" : ""}">
    <a href="/talent/recommandations?jobId=J-${2040 + i}&recommendationId=R-${70 + i}"><h3>Poste recommandé fictif n°${i + 1}</h3></a>
    <p>Entreprise inventée ${i + 1} · Ville fictive ${i + 1}</p><a class="button" href="/talent/recommandations?jobId=J-${2040 + i}&recommendationId=R-${70 + i}">Voir l'offre</a></li>`,
).join("");

const FEED = `<section class="feed"><h2>Recommandé pour vous</h2><p>6 offres correspondent à votre profil.</p><ul class="reco-list">${CARDS}</ul></section>`;

/** The selected posting, as the panel shows it: heading, employer, place, then its description, profile and perks. */
const postingBody = (heading: "h1" | "h2") => `
  <${heading} id="job-title">${POSTING.title}</${heading}>
  <p class="company">${POSTING.employer}</p><p class="meta">${POSTING.place}</p>
  <h3>Description du poste</h3><p>${POSTING.description}</p>
  <h3>Profil recherché</h3><p>${POSTING.profile}</p>
  <h3>Avantages</h3><p>${POSTING.perks}</p>
  <a class="button" href="/talent/candidater?jobId=J-2048">Postuler</a>`;

const page = (title: string, app: string) =>
  `<head><title>${title}</title></head><body>${COOKIES}${HEADER}<div id="app">${app}</div>${FOOTER}</body>`;

/** The posting open in a modal over the feed: role=dialog, its title an <h2>, no <main> anywhere. */
export const MODAL_OVER_FEED = page(
  "Recommandations · Espace talent | Talents Fictifs",
  `${MENU}${FEED}<div class="job-modal" role="dialog" aria-modal="true" aria-labelledby="job-title"><button aria-label="Fermer">×</button>${postingBody("h2")}</div>`,
);

/** The posting open in a pane beside the feed, both in <main>: its title the page's only <h1>. */
export const PANE_BESIDE_FEED = page(
  "Recommandations · Espace talent | Talents Fictifs",
  `${MENU}<main class="layout">${FEED}<div class="job-pane">${postingBody("h1")}</div></main>`,
);

/** The feed with no posting open: nothing to isolate. */
export const FEED_ONLY = page("Recommandations · Espace talent | Talents Fictifs", `${MENU}<main class="layout"><h1>Mes recommandations</h1>${FEED}</main>`);

/** A careers site's posting page, its similar offers below the posting inside <main>. */
export const POSTING_WITH_SIMILAR_OFFERS = page(
  `${POSTING.title} | Société Imaginaire Carrières`,
  `<main><h1>${POSTING.title}</h1><p>${POSTING.employer}</p><p>${POSTING.place}</p>
    <h2>Description du poste</h2><p>${POSTING.description}</p><h2>Profil recherché</h2><p>${POSTING.profile}</p><h2>Avantages</h2><p>${POSTING.perks}</p>
    <section class="similar"><h2>Offres similaires</h2><ul>${Array.from({ length: 4 }, (_, i) => `<li><a href="/carrieres/offres/poste-similaire-${i}">Poste similaire fictif ${i}</a></li>`).join("")}</ul></section></main>`,
);

/** What the site shows around a posting: never in its Job Offer. */
export const SURROUNDINGS = [
  "Talents Fictifs utilise des cookies",
  "Tout accepter",
  "Mes candidatures",
  "Messagerie",
  "Mes alertes",
  "Paramètres du compte",
  "Recommandé pour vous",
  "Poste recommandé fictif",
  "Entreprise inventée",
  "Mentions légales",
  "plateforme inventée",
] as const;
