/**
 * Invented LinkedIn pages for the tests (#1164): their structure follows LinkedIn's (its class names, the hidden text of a
 * screen reader, the « Membre LinkedIn » of a member out of the network, the profile links and photos), never its content.
 * Every name, company and address here is fictional; LinkedIn itself is never fetched: the e2e suite serves these pages.
 */

/** One person's card on a company's « Personnes » page, as LinkedIn draws it: their profile link, photo, name, headline, place. */
const personCard = (slug: string, name: string, headline: string) => `
  <li class="grid org-people-profile-card__profile-card-spacing">
    <section class="artdeco-card org-people-profile-card">
      <a href="https://www.linkedin.com/in/${slug}/"><img class="evi-image" src="https://media.licdn.example/${slug}.jpg" alt="Photo de ${name}"></a>
      <div class="artdeco-entity-lockup">
        <div class="artdeco-entity-lockup__title"><a href="https://www.linkedin.com/in/${slug}/"><span aria-hidden="true">${name}</span><span class="visually-hidden">Voir le profil de ${name}</span></a></div>
        <div class="artdeco-entity-lockup__badge"><span class="visually-hidden">Relation de 2e niveau</span><span aria-hidden="true">· 2e</span></div>
        <div class="artdeco-entity-lockup__subtitle"><div class="lt-line-clamp">${headline}</div></div>
        <div class="artdeco-entity-lockup__caption">Lyon, Auvergne-Rhône-Alpes</div>
      </div>
      <button class="artdeco-button">Se connecter</button>
    </section>
  </li>`;

/** The people of a company, filtered by its « Achats » department, as LinkedIn's « Personnes » tab lists them. */
export const PEOPLE_PAGE_URL = "https://www.linkedin.com/company/exemple-industrie-fictive/people/?facetCurrentFunction=8";
export const PEOPLE_PAGE_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>(2) Exemple Industrie Fictive : Personnes | LinkedIn</title></head><body>
  <header class="global-nav"><nav><a href="/feed/">Accueil</a><a href="/in/me/">Vous</a></nav></header>
  <main id="main" class="scaffold-layout__main">
    <section class="org-top-card">
      <img class="org-top-card-primary-content__logo" src="https://media.licdn.example/logo.png" alt="Logo">
      <h1 class="org-top-card-summary__title" title="Exemple Industrie Fictive">Exemple Industrie Fictive</h1>
      <div class="org-top-card-summary-info-list">Industrie · Lyon · 1 200 abonnés</div>
    </section>
    <section class="org-people__insights-container">
      <h2>Où ils travaillent</h2>
      <button class="org-people-bar-graph-element org-people-bar-graph-element--is-selected" aria-pressed="true">
        <strong>12</strong><span class="org-people-bar-graph-element__category">Achats</span>
      </button>
      <button class="org-people-bar-graph-element" aria-pressed="false"><strong>40</strong><span class="org-people-bar-graph-element__category">Ingénierie</span></button>
    </section>
    <div class="scaffold-finite-scroll__content"><ul>
      ${personCard("camille-fictive-0a1b2c", "Camille Fictive", "Responsable achats chez Exemple Industrie Fictive")}
      ${personCard("lou-invente-3d4e5f", "Lou Inventé", "Acheteur projets | Métallurgie")}
      <li class="grid"><section class="artdeco-card org-people-profile-card">
        <div class="artdeco-entity-lockup"><div class="artdeco-entity-lockup__title"><span aria-hidden="true">Membre LinkedIn</span></div>
        <div class="artdeco-entity-lockup__subtitle">Acheteuse</div></div></section></li>
      ${personCard("sacha-exemple-6f7a8b", "Sacha Exemple", "Directrice des achats")}
    </ul></div>
  </main>
  <aside class="scaffold-layout__aside"><h2>Autres pages consultées</h2><a href="/company/autre-fictive/">Autre Fictive</a></aside>
</body></html>`;

/** A posting, invented, with the « Rencontrez l'équipe de recrutement » card that names who posted it. */
export const JOB_PAGE_URL = "https://www.linkedin.com/jobs/view/4100000099/?refId=abc&trackingId=def";
export const JOB_PAGE_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Acheteur industriel H/F | Exemple Industrie Fictive | LinkedIn</title></head><body>
  <header class="global-nav"><nav><a href="/feed/">Accueil</a></nav></header>
  <main id="main" class="scaffold-layout__main">
    <div class="job-details-jobs-unified-top-card__container--two-pane">
      <div class="job-details-jobs-unified-top-card__company-name"><a href="https://www.linkedin.com/company/exemple-industrie-fictive/life/">Exemple Industrie Fictive</a></div>
      <div class="job-details-jobs-unified-top-card__job-title"><h1>Acheteur industriel H/F</h1></div>
      <div>Lyon · il y a 3 jours</div>
    </div>
    <div class="job-details-people-who-can-help__section--two-pane">
      <h2>Rencontrez l'équipe de recrutement</h2>
      <div class="hirer-card__hirer-information">
        <a href="https://www.linkedin.com/in/dominique-fictif-9c8d7e/"><strong><span class="jobs-poster__name">Dominique Fictif</span></strong></a>
        <div class="hirer-card__hirer-job-title">Talent Acquisition chez Exemple Industrie Fictive</div>
        <div class="hirer-card__job-poster">Auteur de l'offre d'emploi</div>
      </div>
    </div>
    <div id="job-details"><h2>À propos de l'offre d'emploi</h2><p>Vous négociez avec nos fournisseurs de pièces usinées.</p></div>
  </main>
</body></html>`;

/** A company's own page, invented: no one named on it. */
export const COMPANY_PAGE_URL = "https://www.linkedin.com/company/exemple-industrie-fictive/";
export const COMPANY_PAGE_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Exemple Industrie Fictive | LinkedIn</title></head><body>
  <main id="main"><section class="org-top-card"><h1 class="org-top-card-summary__title">Exemple Industrie Fictive</h1>
  <p>Pièces usinées pour l'aéronautique, à Lyon.</p></section></main>
</body></html>`;

/** A person's profile, invented: never read. */
export const PROFILE_PAGE_URL = "https://www.linkedin.com/in/camille-fictive-0a1b2c/";
export const PROFILE_PAGE_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Camille Fictive | LinkedIn</title></head><body>
  <main id="main"><h1>Camille Fictive</h1><div>Responsable achats chez Exemple Industrie Fictive</div><section><h2>Expérience</h2><p>Acheteuse, 2015-2020</p></section></main>
</body></html>`;

/**
 * A posting open in LinkedIn's search view (#1210), invented: the list of results, then the detail pane with its top card,
 * its description (requirements in sentences, no number of years), and what LinkedIn shows below it: insights
 * « Généré par Bing » that give the employer's « more than 30 years of experience », « À propos de l'entreprise », and
 * « Contenu populaire des employés » with fictional employees' posts.
 */
export const SEARCH_VIEW_POSTING_URL = "https://www.linkedin.com/jobs/search-results/?currentJobId=4100000077&keywords=directeur%20programme";
export const SEARCH_VIEW_POSTING_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>(4) Directeurs de Programme IT (H/F) | ESN Fictive | LinkedIn</title></head><body>
  <header class="global-nav"><nav><a href="/feed/">Accueil</a></nav></header>
  <main id="main" class="scaffold-layout__main">
    <div class="scaffold-layout__list"><ul>
      ${[1, 2, 3, 4, 5].map((i) => `<li><a class="job-card-list__title" href="/jobs/view/41000000${70 + i}/">Chef de projet fictif ${i}</a><span>Entreprise fictive ${i}</span></li>`).join("")}
    </ul></div>
    <div class="scaffold-layout__detail jobs-search__job-details"><div class="jobs-search__job-details--container">
      <div class="job-details-jobs-unified-top-card__container--two-pane">
        <div class="job-details-jobs-unified-top-card__company-name"><a href="https://www.linkedin.com/company/esn-fictive/life/">ESN Fictive</a></div>
        <div class="job-details-jobs-unified-top-card__job-title"><h1><a href="/jobs/view/4100000077/">Directeurs de Programme IT (H/F)</a></h1></div>
        <div class="job-details-jobs-unified-top-card__primary-description-container">Île-de-France · il y a 2 jours · Plus de 100 candidats</div>
        <div class="job-details-fit-level-preferences"><button>Sur site</button><button>Temps plein</button></div>
        <button class="jobs-apply-button">Postuler</button>
      </div>
      <div class="job-details-people-who-can-help__section--two-pane">
        <h2>Rencontrez l'équipe de recrutement</h2>
        <div class="hirer-card__hirer-information">
          <a href="https://www.linkedin.com/in/morgan-fictif-1a2b3c/"><strong><span class="jobs-poster__name">Morgan Fictif</span></strong></a>
          <div class="hirer-card__hirer-job-title">Talent Acquisition chez ESN Fictive</div>
        </div>
      </div>
      <div class="jobs-box--fadein jobs-description__container"><div class="jobs-description__content"><div id="job-details">
        <h2>À propos de l'offre d'emploi</h2>
        <p>ESN Fictive recherche des Directeurs de Programme IT (H/F) pour ses clients grands comptes en Île-de-France.</p>
        <p>Vos missions : piloter des programmes de transformation numérique, assurer leur gouvernance, le suivi budgétaire et la gestion des risques, coordonner les parties prenantes, les prestataires et les intégrateurs.</p>
        <p><strong>Profil recherché :</strong></p>
        <ul>
          <li>Expérience confirmée en direction de programmes IT complexes.</li>
          <li>Maîtrise de la gouvernance, des budgets, des risques et du pilotage des équipes.</li>
          <li>Expérience dans la coordination de parties prenantes et de prestataires / intégrateurs.</li>
          <li>Leadership, vision stratégique et sens du résultat.</li>
          <li>Une expérience dans le secteur pharmaceutique est un plus, mais pas indispensable.</li>
        </ul>
      </div></div></div>
      <section class="jobs-premium-applicant-insights"><h2>Infos exclusives sur les candidats</h2><p>12 % ont un niveau Senior</p></section>
      <section class="jobs-premium-company-insights"><h2>Infos exclusives sur l'entreprise</h2><span>Généré par Bing</span>
        <p>ESN Fictive is a digital services company with more than 30 years of experience, hiring for its consulting practice.</p></section>
      <section class="jobs-company"><h2>À propos de l'entreprise</h2><p>ESN Fictive · 2 000 abonnés · Services et conseil en informatique</p></section>
      <section class="jobs-company-posts"><h2>Contenu populaire des employés</h2>
        <article><a href="https://www.linkedin.com/in/dominique-invente-4d5e6f/">Dominique Inventé</a><p>Directrice de projet chez ESN Fictive</p><p>Fière de notre nouveau programme !</p></article>
        <article><a href="https://www.linkedin.com/in/sacha-fictif-7a8b9c/">Sacha Fictif</a><span>Consultant chez ESN Fictive</span><p>Retour sur notre séminaire.</p></article>
      </section>
    </div></div>
  </main>
</body></html>`;
