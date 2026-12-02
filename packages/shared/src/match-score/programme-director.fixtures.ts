/**
 * An invented Head of BU's CV and an invented « Directeur de Programme IT » posting (#1210): their structure follows what
 * the Beta read on LinkedIn's search view (2026-12-02), never its content. Every name, company and figure is fictional.
 */
import type { CvContent, JobOfferDetails, SearchCriteria } from "../domain";

/** A Head of BU / Professional Services with 19 years of dated experience (2007 – today, in 2026). */
export const HEAD_OF_BU_CV: CvContent = {
  fullName: "Alex Exemple",
  headline: "Head of BU / Professional Services",
  email: "alex@example.org",
  phone: "",
  location: "Paris",
  summary: "Services IT : direction de business units et de programmes de transformation pour des grands comptes.",
  experience: [
    {
      title: "Head of BU Professional Services",
      employer: "Conseil Fictif",
      location: "Paris",
      period: "2018 – aujourd'hui",
      description:
        "Direction d'une BU de 150 consultants et pilotage des équipes delivery, responsable du P&L (30 M€) et du budget, gouvernance des programmes clients, animation des comités avec les stakeholders, relation avec les fournisseurs et les partenaires intégrateurs, feuille de route stratégique de la BU.",
    },
    {
      title: "Directeur de programmes",
      employer: "Services Fictifs",
      location: "Paris",
      period: "2011 – 2018",
      description: "Programmes ERP et cloud, digitalisation des processus : pilotage budgétaire, maîtrise des risques projet, encadrement de 8 chefs de projet.",
    },
    { title: "Chef de projet IT", employer: "Intégrateur Fictif", location: "Nanterre", period: "2007 – 2011", description: "Déploiements applicatifs, coordination des équipes de développement." },
  ],
  education: [],
  skills: ["Delivery", "Gouvernance de programmes", "P&L", "Avant-vente"],
  languages: [{ name: "Anglais", level: "courant" }],
};

/** The posting's own text: its requirements in sentences, without a number of years, a salary or a contract. */
export const PROGRAMME_DIRECTOR_DESCRIPTION = `À propos de l'offre d'emploi
ESN Fictive recherche des Directeurs de Programme IT (H/F) pour ses clients grands comptes en Île-de-France.
Vos missions : piloter des programmes de transformation numérique, assurer leur gouvernance, le suivi budgétaire et la gestion des risques, coordonner les parties prenantes, les prestataires et les intégrateurs.
Profil recherché :
Expérience confirmée en direction de programmes IT complexes.
Maîtrise de la gouvernance, des budgets, des risques et du pilotage des équipes.
Expérience dans la coordination de parties prenantes et de prestataires / intégrateurs.
Leadership, vision stratégique et sens du résultat.
Une expérience dans le secteur pharmaceutique est un plus, mais pas indispensable.`;

/** What LinkedIn shows under it, which the extension read with it until #1210: insights, the company, its employees' posts. */
export const LINKEDIN_SURROUNDINGS = `Infos exclusives sur les candidats
Plus de 100 candidats · 12 % ont un niveau Senior
Infos exclusives sur l'entreprise · Généré par Bing
ESN Fictive is a digital services company with more than 30 years of experience, hiring for its consulting practice.
À propos de l'entreprise
ESN Fictive · 2 000 abonnés · Services et conseil en informatique
Contenu populaire des employés
Dominique Inventé · Directrice de projet chez ESN Fictive · Fière de notre nouveau programme !
Sacha Fictif · Consultant chez ESN Fictive · Retour sur notre séminaire.`;

/** The skills an AI reads in the description, as the Beta kept them: the plus with its « (un plus) ». */
export const PROGRAMME_DIRECTOR_SKILLS = [
  "Direction de programmes IT",
  "Gouvernance",
  "Gestion des budgets",
  "Gestion des risques",
  "Pilotage des équipes",
  "Coordination de parties prenantes",
  "Coordination de prestataires / intégrateurs",
  "Leadership",
  "Vision stratégique",
  "Transformation numérique",
  "Secteur pharmaceutique (un plus)",
];

/** The posting as the Beta stored it: the whole LinkedIn pane as its text, and the employer's 30 years read as asked. */
export const PROGRAMME_DIRECTOR_AS_CAPTURED: JobOfferDetails = {
  title: "Directeurs de Programme IT (H/F)",
  content: `${PROGRAMME_DIRECTOR_DESCRIPTION}\n${LINKEDIN_SURROUNDINGS}`,
  employer: "ESN Fictive",
  location: "Île-de-France",
  skills: PROGRAMME_DIRECTOR_SKILLS,
  requiredExperienceYears: 30,
};

/** The posting as read since #1210: its description only, and no years where it gives none. */
export const PROGRAMME_DIRECTOR: JobOfferDetails = {
  title: "Directeurs de Programme IT (H/F)",
  content: PROGRAMME_DIRECTOR_DESCRIPTION,
  employer: "ESN Fictive",
  location: "Île-de-France",
  skills: PROGRAMME_DIRECTOR_SKILLS,
};

export const PROGRAMME_DIRECTOR_SEARCH: SearchCriteria = {
  targetRole: "Directeur de programme",
  locations: ["Île-de-France"],
  contractTypes: ["cdi"],
  remoteWorkOptions: [],
  sectors: [],
  subsectors: [],
  domains: [],
};
