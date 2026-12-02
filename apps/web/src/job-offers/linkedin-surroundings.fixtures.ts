/**
 * Job Offer texts as the extension stored them from LinkedIn up to Extension Version 0.2.4 (#1210, #1224), invented:
 * their structure follows the pane's (one line per paragraph), never a real posting's content. Every name is fictional.
 */

/** The posting's own lines: its top card, then its description. */
export const TOP_CARD = ["ESN Fictive", "Directeurs de Programme IT (H/F)", "Île-de-France · il y a 2 jours · Plus de 100 candidats", "Sur site", "Temps plein", "Postuler"];
export const DESCRIPTION = [
  "À propos de l'offre d'emploi",
  "ESN Fictive recherche des Directeurs de Programme IT (H/F) pour ses clients grands comptes en Île-de-France.",
  "Maîtrise de la gouvernance, des budgets, des risques et du pilotage des équipes.",
  "Une expérience dans le secteur pharmaceutique est un plus, mais pas indispensable.",
];

const HIRING_TEAM = ["Rencontrez l'équipe de recrutement", "Morgan Fictif", "Talent Acquisition chez ESN Fictive", "Auteur de l'offre d'emploi", "Envoyer un message"];
const BELOW = [
  "Infos exclusives sur les candidats",
  "12 % ont un niveau Senior",
  "Infos exclusives sur l'entreprise · Généré par Bing",
  "ESN Fictive is a digital services company with more than 30 years of experience.",
  "À propos de l'entreprise",
  "ESN Fictive",
  "2 000 abonnés",
  "Contenu populaire des employés",
  "Dominique Inventé",
  "Directrice de projet chez ESN Fictive",
  "Fière de notre nouveau programme !",
];

/** LinkedIn's search view: the posting, then everything LinkedIn shows below it. */
export const SEARCH_VIEW_TEXT = [...TOP_CARD, ...DESCRIPTION, ...BELOW].join("\n");

/** A posting's own page: its hiring team between its top card and its description, then the blocks below. */
export const JOB_VIEW_TEXT = [...TOP_CARD, ...HIRING_TEAM, ...DESCRIPTION, ...BELOW].join("\n");

/** A pane read before its description had loaded: only LinkedIn's blocks around a top card. */
export const NO_DESCRIPTION_TEXT = [...TOP_CARD, ...HIRING_TEAM, ...BELOW].join("\n");

/** A clean posting whose employer wrote « À propos de l'entreprise » in its own description: never touched. */
export const EMPLOYER_HEADING_TEXT = [
  ...TOP_CARD,
  ...DESCRIPTION,
  "À propos de l'entreprise",
  "ESN Fictive accompagne ses clients dans leurs programmes de transformation depuis Paris.",
].join("\n");
