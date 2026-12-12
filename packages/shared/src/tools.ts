/**
 * The Tools (#233): every functional external tool Jobbbox calls at runtime, from the web app and
 * the worker, in one catalog. The Back Office's Outils section lists them with their state and
 * their calls; a guard test fails when a call is recorded for a provider not registered here.
 *
 *   toolsByCategory()                     the Tools, grouped, in the Back Office's order
 *   toolById("france-travail")            one Tool, by its id (its Outils page)
 *   toolOfUsage({ table, provider, ... }) the Tool a recorded call was made to
 *
 * A Tool's calls are recorded in one place: `ai_usage` (AI models and web search, by AI provider
 * id and, for Claude, endpoint) or `external_api_usage` (any other API, by provider id). An AI
 * Tool's other calls (its key's connection test, #234) go to `external_api_usage` under its own id.
 * Data residency (ADR-0007) is said only where it was established: "unknown" otherwise.
 * A Tool also names the Platform Settings it depends on (ADR-0033, #304): Paramètres stays the
 * only place they are changed; the Outils section shows them and accounts for them in its state.
 *
 * The « Routes locales » Tools (`local_routes`, ADR-0077, #713) are no external service: each is a group of Coach
 * Actions, our own code the AI Coach calls to read or propose on an object of the Candidate. In the EU, no key, not a
 * recipient; each call recorded in `external_api_usage` under its group's id, the Coach Action's name as operation.
 */

/** What a Tool is for, in the Back Office's order. */
export const TOOL_CATEGORIES = [
  "ai_model",
  "web_search",
  "local_routes",
  "job_discovery",
  "company_data",
  "contact_enrichment",
  "billing",
  "scheduling",
  "mail",
  "push",
  "sign_in",
  "geolocation",
  "reference_data",
  "delivery",
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

/** Where a Tool processes the data it is sent: in the EU, outside it, or not established. */
export type ToolResidency = "eu" | "outside_eu" | "unknown";

/** A text in each language of the app. */
export interface Translated {
  fr: string;
  en: string;
}

/** Where a Tool's calls are recorded. */
export type ToolUsage =
  /**
   * An AI model or web search: `ai_usage.provider`, and the start of `ai_usage.endpoint` when one provider is several Tools (Claude).
   * `external`: the `external_api_usage.provider` its calls that are not AI calls are recorded under (its key's connection test).
   */
  | { table: "ai_usage"; provider: string; endpoint?: string; external?: string }
  /** Any other API, through `recordingFetch`: `external_api_usage.provider`. */
  | { table: "external_api_usage"; provider: string };

/**
 * A setting a Tool depends on: a Platform Setting, or a setting only env holds that Paramètres
 * shows (MAIL_TRANSPORT, the Stripe Prices). Its value is compared as the code reads it.
 */
export interface ToolSetting {
  name: string;
  /** The Tool cannot be called while it is empty: « paramètre manquant ». */
  required?: true;
  /** The Tool is off unless the setting holds one of these values: « désactivé ». */
  enabledWhen?: readonly string[];
  /** The Tool is off while the setting holds one of these values: « désactivé ». */
  disabledWhen?: readonly string[];
}

export interface Tool {
  /** Stable, used in its Outils page's address. */
  id: string;
  name: string;
  purpose: Translated;
  category: ToolCategory;
  /** The module that calls it. */
  module: string;
  runsIn: "web" | "worker" | "both";
  /** The environment variables it cannot be called without (Provider Secrets among them); none for a public API. */
  keys: readonly string[];
  /** Secrets for additional capabilities; their module enforces readiness without disabling this Tool’s base capability. */
  additionalKeys?: readonly string[];
  /** The settings it depends on, in the order its page lists them; none when absent. */
  settings?: readonly ToolSetting[];
  /** For a sign-in Tool, the type of Sign-in Provider it is: it is configured when one of that type is enabled. */
  signIn?: "google" | "apple" | "microsoft" | "oidc";
  /** Null while its calls are not recorded. */
  usage: ToolUsage | null;
  /**
   * For a Tool with a quota (`hasQuota`, #1114, #1115): its provider's page where the quota is paid for or renewed, which the
   * Back Office's « Quota atteint » banner opens in a new tab. None for any other Tool. The default of its Platform
   * Setting (`billingUrlSettingName`, #1123), which its settings list and its sheet changes: the page differs by account.
   */
  billingUrl?: `https://${string}`;
  residency: ToolResidency;
  /**
   * It receives personal data, or queries drawn from it (web search): a recipient, as the Recipient list names it
   * (ADR-0064). Outside the EU, or where its residency was not established, the privacy policy in effect must name it.
   */
  receivesPersonalData: boolean;
  /** What the residency depends on, when it does. */
  residencyNote?: Translated;
  /**
   * Its vendor's Official domain (ADR-0126 point 4, #1271): its logo is fetched from there by the worker, kept in the logo
   * store and served by Jobbbox (`/logos/d/<domain>.png`), never loaded from a third party. The Candidate's surfaces and
   * the Back Office show it beside the Tool's name, everywhere but on the sign-in buttons (ADR-0126 point 5, which amends
   * #318's « no logo without written permission »). `null`, with a comment saying why, for a Tool with no vendor of its
   * own: the State's services (never the Marianne or the State's block, #318 §7), Jobbbox's own code, a Tool of many
   * sites. It then shows its Monogram, or its glyph.
   */
  officialDomain: string | null;
  /**
   * What the Recipient list says of it (ADR-0064, #338), set for every Tool that receives personal data but one that
   * runs on Jobbbox's own servers (`hostedBy`).
   */
  recipient?: RecipientFacts;
  /** For a Tool that runs on Jobbbox's own servers, the Host it runs on: the Host is the recipient, not the Tool. */
  hostedBy?: HostId;
}

/**
 * What a recipient is sent, in the Recipient list's words (ADR-0064): after Redaction, queries only, identity under EU
 * AI Consent, and what the other recipients are sent (RECIPIENT_DATA_TEXT).
 */
export const RECIPIENT_DATA = [
  "redacted",
  "queries_only",
  "identity_under_eu_ai_consent",
  "forwarded_emails",
  "account",
  "payment",
  "coaching_booking",
  "emails_sent",
  "sign_in",
  "contact_search",
  "hosted",
  "video_viewing",
  "push_notifications",
] as const;
export type RecipientData = (typeof RECIPIENT_DATA)[number];

/**
 * What a transfer outside the EU rests on (GDPR art. 45 and 46), in the Recipient list's words: none needed (it stays in
 * the EU), an adequacy decision, the EU-U.S. Data Privacy Framework as the provider declares it, the Commission's
 * standard contractual clauses, or not established.
 */
export const TRANSFER_SAFEGUARDS = ["none_needed", "adequacy", "dpf", "scc", "not_established"] as const;
export type TransferSafeguard = (typeof TRANSFER_SAFEGUARDS)[number];

/**
 * A recipient's public facts (ADR-0064), from `docs/research/issue-522.md` (#522): its public name (the provider and the
 * model family, never a model version; its logo beside it is its Official domain's, ADR-0126), what it is for in plain words, what it is sent, the
 * entity Jobbbox contracts with, where it processes the data and what a transfer outside the EU rests on.
 */
export interface RecipientFacts {
  name: string;
  purpose: Translated;
  data: readonly RecipientData[];
  entity: string | Translated;
  place: Translated;
  safeguards: readonly TransferSafeguard[];
}

/** The Recipient list's words for what a recipient is sent. */
export const RECIPIENT_DATA_TEXT: Record<RecipientData, Translated> = {
  coaching_booking:{fr:"Identité et coordonnées du participant, créneau et métadonnée de séance ; agenda du coach connecté directement chez Cal.com.",en:"Participant identity and contact details, appointment time and session metadata; coach calendar connected directly at Cal.com."},
  redacted: {
    fr: "Vos textes (CV, candidatures, messages au coach), sans votre nom, votre adresse, votre e-mail ni votre téléphone. Le reste, comme vos employeurs, vos postes et vos dates, part tel quel : ce sont encore des données personnelles, dites pseudonymisées.",
    en: "Your texts (CV, applications, messages to the coach), without your name, address, email or phone number. The rest, such as your employers, positions and dates, goes as it is: it is still personal data, called pseudonymised.",
  },
  queries_only: {
    fr: "Des requêtes seulement : un métier, un lieu ou le nom d'un employeur, jamais votre identité.",
    en: "Queries only: a job, a place or an employer's name, never your identity.",
  },
  identity_under_eu_ai_consent: {
    fr: "Votre identité (nom, coordonnées), seulement si vous avez donné votre consentement IA UE.",
    en: "Your identity (name, contact details), only if you gave your EU AI Consent.",
  },
  forwarded_emails: {
    fr: "Le texte des e-mails d'offres que vous transférez à Jobbbox, qui peut nommer un recruteur.",
    en: "The text of the offer emails you forward to Jobbbox, which may name a recruiter.",
  },
  account: {
    fr: "Votre adresse e-mail et l'identifiant de votre compte Jobbbox.",
    en: "Your email address and your Jobbbox account's identifier.",
  },
  payment: {
    fr: "Vos achats et vos paiements. Vous saisissez votre carte directement chez Stripe : Jobbbox ne la voit pas.",
    en: "Your purchases and payments. You enter your card directly with Stripe: Jobbbox never sees it.",
  },
  emails_sent: {
    fr: "Votre adresse e-mail, votre prénom et le contenu des e-mails que Jobbbox vous envoie.",
    en: "Your email address, your first name and the content of the emails Jobbbox sends you.",
  },
  sign_in: {
    fr: "Votre connexion : ce service vous identifie, puis transmet à Jobbbox votre adresse e-mail et votre nom.",
    en: "Your sign-in: this service identifies you, then passes your email address and name to Jobbbox.",
  },
  contact_search: {
    fr: "Le nom d'un employeur et des intitulés de poste ; il renvoie les coordonnées professionnelles d'un contact chez cet employeur.",
    en: "An employer's name and job titles; it returns the work contact details of a person at that employer.",
  },
  hosted: {
    fr: "Toutes les données de Jobbbox, stockées sur son serveur.",
    en: "All of Jobbbox's data, stored on its server.",
  },
  push_notifications: {
    fr: "L'identifiant de notification de votre appareil et le texte des notifications de l'app Jobbbox, qui ne nomme jamais une entreprise, un poste ni une personne.",
    en: "Your device's notification identifier and the text of the Jobbbox app's notifications, which never names a company, a job or a person.",
  },
  video_viewing: {
    fr: "Votre adresse IP et les informations techniques de votre navigateur, quand vous affichez ou lancez une vidéo d'aide. Rien de votre compte.",
    en: "Your IP address and your browser's technical information, when you display or play a help video. Nothing from your account.",
  },
};

/** The Recipient list's words for what a transfer rests on. */
export const TRANSFER_SAFEGUARD_TEXT: Record<TransferSafeguard, Translated> = {
  none_needed: { fr: "Aucun transfert hors UE.", en: "No transfer outside the EU." },
  adequacy: { fr: "Décision d'adéquation de la Commission européenne.", en: "An adequacy decision of the European Commission." },
  dpf: {
    fr: "Data Privacy Framework UE–États-Unis, auquel le fournisseur déclare adhérer.",
    en: "The EU–U.S. Data Privacy Framework, which the provider declares it adheres to.",
  },
  scc: { fr: "Clauses contractuelles types de la Commission européenne.", en: "The European Commission's standard contractual clauses." },
  not_established: { fr: "Non établie à ce jour.", en: "Not established to date." },
};

/** Where Jobbbox itself runs: a recipient of everything it stores, listed whatever the Tools switched on. */
export interface Host {
  id: string;
  /** Its Official domain (ADR-0126): the Recipient list shows its logo. */
  officialDomain: string;
  residency: ToolResidency;
  recipient: RecipientFacts;
}

/** The Hosts of Jobbbox (`docs/ops/hosting.md`): its own server, and Scaleway, which serves the help videos (#568). */
export const HOSTS = [
  {
    id: "hostinger",
    officialDomain: "hostinger.com",
    residency: "eu",
    recipient: {
      name: "Hostinger",
      purpose: {
        fr: "Héberge Jobbbox : son serveur, sa base de données et la réception des e-mails que vous transférez.",
        en: "Hosts Jobbbox: its server, its database and the reception of the emails you forward.",
      },
      data: ["hosted"],
      entity: "Hostinger International Limited",
      place: { fr: "Dans l'UE : centre de données de Paris (Hostinger International Limited est établie à Chypre).", en: "In the EU: Paris data centre (Hostinger International Limited is based in Cyprus)." },
      safeguards: ["none_needed"],
    },
  },
  {
    // The Help Centre's Explainer Videos (ADR-0066, #568): a bucket in fr-par served at media.jobbbox.ai, which sees the
    // address of whoever displays a video's poster or plays it. An EU host: a minor change under ADR-0064.
    id: "scaleway",
    officialDomain: "scaleway.com",
    residency: "eu",
    recipient: {
      name: "Scaleway",
      purpose: {
        fr: "Héberge les vidéos d'aide du centre d'aide et vous les envoie quand vous les affichez ou les lancez.",
        en: "Hosts the Help Centre's help videos and sends them to you when you display or play them.",
      },
      data: ["video_viewing"],
      entity: "Scaleway SAS",
      place: { fr: "Dans l'UE : région de Paris (fr-par) ; Scaleway SAS est établie en France.", en: "In the EU: Paris region (fr-par); Scaleway SAS is based in France." },
      safeguards: ["none_needed"],
    },
  },
] as const satisfies readonly Host[];
export type HostId = (typeof HOSTS)[number]["id"];

const ANTHROPIC_MODULE = "packages/ai/src/providers/anthropic.ts";
const CHAT_COMPLETIONS_MODULE = "packages/ai/src/providers/chat-completions.ts";
const ATS_MODULE = "apps/worker/src/job-discovery/ats.ts";
const ENRICHMENT_MODULE = "apps/web/src/enriched-contacts/providers";
const MAILER_MODULE = "apps/web/src/auth/mailers.ts";
const SIGN_IN_MODULE = "apps/web/src/auth/index.ts";
const REFERENCE_DATA_MODULE = "apps/web/src/reference-data/sources.ts";

const WEB_SEARCH_PURPOSE: Translated = {
  fr: "Recherche web : offres d'emploi, dossiers entreprise et actualités. Ne reçoit que des requêtes bâties sur les critères de recherche ou le nom d'un employeur.",
  en: "Web search: job offers, company dossiers and company news. Receives only queries built from Search Criteria or an employer's name.",
};
const ATS_PURPOSE = (name: string): Translated => ({
  fr: `API publique des offres publiées sur ${name} : lit une offre trouvée par la recherche d'offres.`,
  en: `Public API of the postings on ${name}: reads an offer Job discovery found.`,
});
const ENRICHMENT_PURPOSE: Translated = {
  fr: "Enrichissement de contacts : coordonnées professionnelles d'un contact chez un employeur. Seul le fournisseur actif est appelé.",
  en: "Contact enrichment: a contact's work details at an employer. Only the active provider is called.",
};
/**
 * A Search provider's settings (ADR-0043): the active one and its fallback, then its own typed settings, and for
 * Perplexity and Tavily AI_WEB_SEARCH_MODEL, which their typed settings replace, read for one more release (#398),
 * then the filters Job discovery sends it (#402), and whether the AI Coach's Web lookup searches through it (#1159).
 */
const WEB_SEARCH_SETTINGS = (...own: string[]): readonly ToolSetting[] => [
  { name: "AI_WEB_SEARCH_PROVIDER" },
  { name: "AI_WEB_SEARCH_FALLBACK_PROVIDER" },
  ...own.map((name) => ({ name })),
  // What Job discovery asks of every Search provider (#402): the country favoured, the oldest posting, the results per query.
  { name: "JOB_DISCOVERY_COUNTRY" },
  { name: "JOB_DISCOVERY_MAX_POSTING_AGE_DAYS" },
  { name: "JOB_DISCOVERY_RESULTS_PER_QUERY" },
  // Whether the AI Coach's Web lookup sends it the queries it words (ADR-0119, #1159).
  { name: "COACH_WEB_LOOKUP_ENABLED" },
];
const JOB_DISCOVERY_BUDGET: readonly ToolSetting[] = [{ name: "JOB_DISCOVERY_BUDGET_JOB_OFFERS" }, { name: "JOB_DISCOVERY_BUDGET_EUR" }, { name: "JOB_DISCOVERY_BUDGET_SECONDS" }];
/** Only the chosen provider is called, and only once its data-processing agreement is signed (ADR-0015); then its billing page (#1123). */
const ENRICHMENT_SETTINGS = (provider: string): readonly ToolSetting[] => [
  { name: "CONTACT_ENRICHMENT_PROVIDER", enabledWhen: [provider] },
  { name: "CONTACT_ENRICHMENT_DPA_SIGNED", enabledWhen: ["true"] },
  { name: `${provider.toUpperCase()}_BILLING_URL` },
];
/**
 * MAIL_TRANSPORT=console writes the emails to the server's log: Brevo is not called. Then whether Jobbbox sends in a Candidate's name on their click, at most
 * COACH_SENDS_PER_DAY a day (ADR-0119, #1162).
 */
const MAIL_SETTINGS: readonly ToolSetting[] = [{ name: "MAIL_FROM" }, { name: "MAIL_TRANSPORT", disabledWhen: ["console"] }, { name: "COACH_SEND_ENABLED" }, { name: "COACH_SENDS_PER_DAY" }];
/**
 * The groups of Coach Actions (ADR-0077), in the Sidebar's order: each is a « Routes locales » Tool, its calls recorded
 * in `external_api_usage` under the group's id.
 */
export const LOCAL_ROUTE_GROUPS = ["applications", "agenda", "profile", "job_searches", "job_digests", "documents"] as const;
export type LocalRouteGroup = (typeof LOCAL_ROUTE_GROUPS)[number];
/** Off unless the Coach Actions are switched on; COACH_TOOL_ROUNDS_MAX bounds a reply's rounds of calls. */
const LOCAL_ROUTE_SETTINGS: readonly ToolSetting[] = [{ name: "COACH_ACTIONS_ENABLED", enabledWhen: ["true"] }, { name: "COACH_TOOL_ROUNDS_MAX" }];
const localRoute = <Id extends string, Group extends LocalRouteGroup>(id: Id, group: Group, name: string, what: Translated) =>
  ({
    id,
    name,
    // Jobbbox's own code (ADR-0077): no vendor; a Coach Action keeps its glyph, the toolbox.
    officialDomain: null,
    purpose: {
      fr: `Coach Actions ${what.fr} : le coach IA lit ou propose, par le code de Jobbbox (sans appel d'IA), pour le candidat de la session seulement ; chaque proposition attend que le candidat l'applique.`,
      en: `Coach Actions ${what.en}: the AI Coach reads or proposes, through Jobbbox's own code (no AI call), for the session's Candidate only; each proposal waits for the Candidate to apply it.`,
    },
    category: "local_routes",
    module: "apps/web/src/coach-actions",
    runsIn: "web",
    keys: [],
    settings: LOCAL_ROUTE_SETTINGS,
    usage: { table: "external_api_usage", provider: group },
    residency: "eu",
    receivesPersonalData: false,
  }) as const satisfies Tool;
const SIGN_IN_PURPOSE = (name: string): Translated => ({
  fr: `Connexion avec ${name}, pour les candidats et les administrateurs.`,
  en: `Sign-in with ${name}, for Candidates and Administrators.`,
});

const WEB_SEARCH_PUBLIC_PURPOSE: Translated = {
  fr: "Recherche sur le web : trouve des offres d'emploi et des informations sur les employeurs.",
  en: "Web search: finds job offers and information about employers.",
};
const JOB_DISCOVERY_PUBLIC_PURPOSE: Translated = {
  fr: "Offres d'emploi : trouve les offres qui correspondent à vos critères de recherche.",
  en: "Job offers: finds the offers that match your Search Criteria.",
};
const ENRICHMENT_PUBLIC_PURPOSE: Translated = {
  fr: "Trouve les coordonnées professionnelles d'un contact chez un employeur, quand vous le demandez (offre Premium).",
  en: "Finds a person's work contact details at an employer, when you ask for them (Premium).",
};
const BREVO_RECIPIENT: RecipientFacts = {
  name: "Brevo",
  purpose: {
    fr: "Envoi des e-mails de Jobbbox : liens de connexion, sélections d'offres, rappels et avis.",
    en: "Sends Jobbbox's emails: sign-in links, Job Digests, reminders and notices.",
  },
  data: ["emails_sent"],
  entity: "Brevo SAS",
  place: {
    fr: "Dans l'UE (France et Belgique) ; le support et la diffusion des e-mails peuvent passer hors UE.",
    en: "In the EU (France and Belgium); support and email delivery may go outside the EU.",
  },
  safeguards: ["dpf", "scc"],
};
const signInRecipient = (name: string, entity: string, safeguards: readonly TransferSafeguard[]): RecipientFacts => ({
  name,
  purpose: { fr: `Connexion à Jobbbox avec votre compte ${name}, si vous la choisissez.`, en: `Sign-in to Jobbbox with your ${name} account, if you choose it.` },
  data: ["sign_in"],
  entity,
  place: { fr: "Hors UE : États-Unis et d'autres pays.", en: "Outside the EU: United States and other countries." },
  safeguards,
});

export const TOOLS = [
  {
    id: "anthropic",
    name: "Claude (Anthropic API)",
    officialDomain: "anthropic.com",
    purpose: {
      fr: "Modèle d'IA par l'API directe d'Anthropic : tâches sans données personnelles d'abord, chaque appel expurgé.",
      en: "AI model through Anthropic's direct API: tasks without personal data first, every call redacted.",
    },
    category: "ai_model",
    module: ANTHROPIC_MODULE,
    runsIn: "both",
    keys: ["ANTHROPIC_API_KEY"],
    settings: [{ name: "ANTHROPIC_ENDPOINT" }, { name: "ANTHROPIC_BILLING_URL" }],
    usage: { table: "ai_usage", provider: "anthropic", endpoint: "api.anthropic.com", external: "anthropic" },
    billingUrl: "https://console.anthropic.com/settings/billing",
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: {
      name: "Claude (Anthropic)",
      purpose: {
        fr: "Modèle d'IA : lit votre CV, calcule vos scores, rédige vos documents adaptés et répond dans vos conversations avec le coach IA.",
        en: "AI model: reads your CV, works out your scores, writes your tailored documents and answers in your conversations with the AI Coach.",
      },
      data: ["redacted"],
      entity: "Anthropic Ireland, Limited",
      place: {
        fr: "Hors UE : aux États-Unis, ou dans tout autre pays où Anthropic fait tourner ses modèles. Données gardées 30 jours, ou jusqu'à 2 ans si un contrôle de sécurité les signale ; jamais utilisées pour entraîner ses modèles.",
        en: "Outside the EU: in the United States, or in any other country where Anthropic runs its models. Data kept 30 days, or up to 2 years if a safety check flags it; never used to train its models.",
      },
      safeguards: ["scc"],
    },
  },
  {
    id: "anthropic-bedrock",
    name: "Claude (AWS Bedrock)",
    officialDomain: "aws.amazon.com",
    purpose: {
      fr: "Modèle d'IA Claude hébergé par AWS Bedrock, préféré pour les tâches avec données personnelles.",
      en: "Claude AI model hosted on AWS Bedrock, preferred for tasks with personal data.",
    },
    category: "ai_model",
    module: ANTHROPIC_MODULE,
    runsIn: "both",
    keys: ["AWS_BEARER_TOKEN_BEDROCK"],
    settings: [{ name: "ANTHROPIC_ENDPOINT" }, { name: "BEDROCK_REGION" }, { name: "ANTHROPIC_BEDROCK_BILLING_URL" }],
    usage: { table: "ai_usage", provider: "anthropic", endpoint: "bedrock ", external: "anthropic_bedrock" },
    billingUrl: "https://console.aws.amazon.com/billing/home",
    residency: "eu",
    receivesPersonalData: true,
    recipient: {
      name: "Claude (AWS Bedrock)",
      purpose: {
        fr: "Modèle d'IA Claude, hébergé par Amazon Web Services : les mêmes tâches que Claude par l'API d'Anthropic.",
        en: "The Claude AI model, hosted by Amazon Web Services: the same tasks as Claude through Anthropic's API.",
      },
      data: ["redacted", "identity_under_eu_ai_consent"],
      entity: "Amazon Web Services EMEA SARL",
      place: { fr: "Dans l'UE : une région européenne d'AWS.", en: "In the EU: a European AWS region." },
      safeguards: ["none_needed"],
    },
    residencyNote: { fr: "Dans l'UE dans une région eu-* (eu-north-1 par défaut).", en: "In the EU in an eu-* region (eu-north-1 by default)." },
  },
  {
    id: "anthropic-vertex",
    name: "Claude (Google Vertex AI)",
    officialDomain: "cloud.google.com",
    purpose: {
      fr: "Modèle d'IA Claude hébergé par Google Vertex AI, quand ANTHROPIC_ENDPOINT=vertex.",
      en: "Claude AI model hosted on Google Vertex AI, when ANTHROPIC_ENDPOINT=vertex.",
    },
    category: "ai_model",
    module: ANTHROPIC_MODULE,
    runsIn: "both",
    keys: [],
    settings: [{ name: "ANTHROPIC_ENDPOINT", enabledWhen: ["vertex"] }, { name: "VERTEX_REGION" }, { name: "VERTEX_PROJECT_ID", required: true }, { name: "ANTHROPIC_VERTEX_BILLING_URL" }],
    usage: { table: "ai_usage", provider: "anthropic", endpoint: "vertex " },
    billingUrl: "https://console.cloud.google.com/billing",
    residency: "eu",
    receivesPersonalData: true,
    recipient: {
      name: "Claude (Google Vertex AI)",
      purpose: {
        fr: "Modèle d'IA Claude, hébergé par Google Cloud : les mêmes tâches que Claude par l'API d'Anthropic.",
        en: "The Claude AI model, hosted by Google Cloud: the same tasks as Claude through Anthropic's API.",
      },
      data: ["redacted", "identity_under_eu_ai_consent"],
      entity: "Google Cloud EMEA Limited",
      place: { fr: "Dans l'UE : une région européenne de Google Cloud.", en: "In the EU: a European Google Cloud region." },
      safeguards: ["none_needed"],
    },
    residencyNote: { fr: "Dans l'UE dans une région europe-* ou « eu » (europe-west1 par défaut).", en: "In the EU in a europe-* or \"eu\" region (europe-west1 by default)." },
  },
  {
    id: "mistral",
    name: "Mistral AI",
    officialDomain: "mistral.ai",
    purpose: {
      fr: "Modèle d'IA hébergé dans l'UE : route d'identité des candidats ayant donné leur consentement IA UE, et toute tâche qui lui est confiée.",
      en: "AI model hosted in the EU: the identity route of Candidates with EU AI consent, and any task routed to it.",
    },
    category: "ai_model",
    module: CHAT_COMPLETIONS_MODULE,
    runsIn: "both",
    keys: ["MISTRAL_API_KEY"],
    settings: [{ name: "AI_IDENTITY_MODEL" }, { name: "MISTRAL_BILLING_URL" }],
    usage: { table: "ai_usage", provider: "mistral", external: "mistral" },
    billingUrl: "https://console.mistral.ai/billing",
    residency: "eu",
    receivesPersonalData: true,
    recipient: {
      name: "Mistral AI",
      purpose: {
        fr: "Modèle d'IA hébergé dans l'UE : traite ce qui porte votre identité si vous avez donné votre consentement IA UE, et lit les e-mails d'offres que vous transférez.",
        en: "AI model hosted in the EU: handles what carries your identity if you gave your EU AI Consent, and reads the offer emails you forward.",
      },
      data: ["identity_under_eu_ai_consent", "forwarded_emails"],
      entity: "Mistral AI SAS",
      place: {
        fr: "Dans l'UE : centres de données de l'UE et de l'AELE (dont la Suisse, couverte par une décision d'adéquation), par le point d'accès européen de Mistral.",
        en: "In the EU: data centres in the EU and EFTA (including Switzerland, covered by an adequacy decision), through Mistral's European endpoint.",
      },
      safeguards: ["none_needed", "adequacy"],
    },
    residencyNote: { fr: "Dans l'UE (api.eu.mistral.ai, inférence régionale UE et AELE).", en: "In the EU (api.eu.mistral.ai, EU and EFTA regional inference)." },
  },
  {
    id: "openai",
    name: "OpenAI",
    officialDomain: "openai.com",
    purpose: {
      fr: "Modèle d'IA, pour les tâches qui lui sont confiées et les agents de playbook.",
      en: "AI model, for the tasks routed to it and Playbook Agents.",
    },
    category: "ai_model",
    module: CHAT_COMPLETIONS_MODULE,
    runsIn: "both",
    keys: ["OPENAI_API_KEY"],
    settings: [{ name: "OPENAI_DATA_RESIDENCY" }, { name: "OPENAI_BILLING_URL" }],
    usage: { table: "ai_usage", provider: "openai" },
    billingUrl: "https://platform.openai.com/settings/organization/billing/overview",
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: {
      name: "OpenAI",
      purpose: {
        fr: "Modèle d'IA, pour les tâches que Jobbbox lui confie.",
        en: "AI model, for the tasks Jobbbox gives it.",
      },
      data: ["redacted"],
      entity: "OpenAI Ireland Limited",
      place: {
        fr: "Hors UE, sauf avec un projet OpenAI en région UE.",
        en: "Outside the EU, unless with an OpenAI project in the EU region.",
      },
      safeguards: ["scc"],
    },
    residencyNote: { fr: "Dans l'UE seulement avec un projet OpenAI en région UE.", en: "In the EU only with an OpenAI project in the EU region." },
  },
  {
    id: "perplexity",
    name: "Perplexity",
    officialDomain: "perplexity.ai",
    purpose: WEB_SEARCH_PURPOSE,
    category: "web_search",
    module: "packages/ai/src/providers/perplexity.ts",
    runsIn: "both",
    keys: ["PERPLEXITY_API_KEY"],
    settings: WEB_SEARCH_SETTINGS("PERPLEXITY_SEARCH_TYPE", "PERPLEXITY_QUERIES_PER_CALL", "AI_WEB_SEARCH_MODEL", "PERPLEXITY_FAST_SEARCH_PRICE_USD", "PERPLEXITY_SEARCH_PRICE_USD", "PERPLEXITY_BILLING_URL"),
    usage: { table: "ai_usage", provider: "perplexity", external: "perplexity" },
    // The page Perplexity itself links to when it refuses a call for its credits spent (#1123).
    billingUrl: "https://console.perplexity.ai/project/billing",
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: {
      name: "Perplexity",
      purpose: WEB_SEARCH_PUBLIC_PURPOSE,
      data: ["queries_only"],
      entity: "Perplexity AI, Inc.",
      place: {
        fr: "Hors UE : États-Unis. Ses clauses contractuelles types ne couvrent peut-être pas son API de recherche.",
        en: "Outside the EU: United States. Its standard contractual clauses may not cover its search API.",
      },
      safeguards: ["not_established"],
    },
  },
  {
    id: "brave",
    name: "Brave Search",
    officialDomain: "brave.com",
    purpose: WEB_SEARCH_PURPOSE,
    category: "web_search",
    module: "packages/ai/src/providers/brave.ts",
    runsIn: "both",
    keys: ["BRAVE_SEARCH_API_KEY"],
    settings: WEB_SEARCH_SETTINGS("BRAVE_MAX_PAGES", "BRAVE_SEARCH_PRICE_USD", "BRAVE_BILLING_URL"),
    usage: { table: "ai_usage", provider: "brave", external: "brave" },
    billingUrl: "https://api-dashboard.search.brave.com/app/subscriptions",
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: {
      name: "Brave Search",
      purpose: WEB_SEARCH_PUBLIC_PURPOSE,
      data: ["queries_only"],
      entity: "Brave Software, Inc.",
      place: { fr: "Hors UE : États-Unis. Requêtes gardées 90 jours au plus.", en: "Outside the EU: United States. Queries kept 90 days at most." },
      safeguards: ["not_established"],
    },
  },
  {
    id: "tavily",
    name: "Tavily",
    officialDomain: "tavily.com",
    purpose: WEB_SEARCH_PURPOSE,
    category: "web_search",
    module: "packages/ai/src/providers/tavily.ts",
    runsIn: "both",
    keys: ["TAVILY_API_KEY"],
    settings: WEB_SEARCH_SETTINGS("TAVILY_SEARCH_DEPTH", "AI_WEB_SEARCH_MODEL", "TAVILY_CREDIT_PRICE_USD", "TAVILY_BILLING_URL"),
    usage: { table: "ai_usage", provider: "tavily", external: "tavily" },
    billingUrl: "https://app.tavily.com/billing",
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: {
      name: "Tavily",
      purpose: WEB_SEARCH_PUBLIC_PURPOSE,
      data: ["queries_only"],
      entity: "AlphaAI Technologies Inc. (Tavily)",
      place: {
        fr: "Hors UE : États-Unis. Tavily peut réutiliser les requêtes pour améliorer son service.",
        en: "Outside the EU: United States. Tavily may reuse the queries to improve its service.",
      },
      safeguards: ["not_established"],
    },
  },
  localRoute("applications", "applications", "Candidatures", { fr: "des candidatures", en: "of the Applications" }),
  localRoute("agenda", "agenda", "Agenda", { fr: "de l'agenda", en: "of the Agenda" }),
  localRoute("profile", "profile", "Profil", { fr: "du profil (CV de référence, critères de recherche)", en: "of the Profile (Master CV, Search Criteria)" }),
  localRoute("job-searches", "job_searches", "Recherches d'offres", { fr: "des recherches d'offres", en: "of the Job Searches" }),
  localRoute("job-digests", "job_digests", "Job Digests", { fr: "des Job Digests", en: "of the Job Digests" }),
  localRoute("documents", "documents", "Documents", { fr: "des documents (CV et lettres adaptés)", en: "of the documents (Tailored CVs and cover letters)" }),
  {
    id: "france-travail",
    name: "France Travail",
    officialDomain: "francetravail.fr",
    purpose: {
      fr: "API de France Travail pour la recherche d'offres : ses offres d'emploi, les entreprises cibles de La Bonne Boite et les codes ROME de ROMEO. Ne reçoit que le métier et le lieu des critères de recherche.",
      en: "France Travail's APIs for Job discovery: its job offers, La Bonne Boite's Target Companies and ROMEO's ROME codes. Receives only the Search Criteria's job and place.",
    },
    category: "job_discovery",
    module: "apps/worker/src/job-discovery/france-travail/api.ts",
    runsIn: "worker",
    keys: ["FRANCE_TRAVAIL_CLIENT_ID", "FRANCE_TRAVAIL_CLIENT_SECRET"],
    settings: JOB_DISCOVERY_BUDGET,
    usage: { table: "external_api_usage", provider: "france_travail" },
    residency: "eu",
    // Queries drawn from the Search Criteria, as web search's (ADR-0064): a recipient, in the EU.
    receivesPersonalData: true,
    recipient: {
      name: "France Travail",
      purpose: JOB_DISCOVERY_PUBLIC_PURPOSE,
      data: ["queries_only"],
      entity: { fr: "France Travail, opérateur public", en: "France Travail, public operator" },
      place: { fr: "Dans l'UE : France.", en: "In the EU: France." },
      safeguards: ["none_needed"],
    },
    residencyNote: { fr: "Service public français ; ne reçoit que le métier et le lieu des critères de recherche.", en: "French public service; receives only the Search Criteria's job and place." },
  },
  {
    id: "fantastic-jobs",
    name: "Fantastic.jobs",
    officialDomain: "fantastic.jobs",
    purpose: {
      fr: "API des offres publiées sur les ATS des employeurs (active-ats) : la recherche d'offres. Ne reçoit que les critères de recherche.",
      en: "API of the postings on employers' ATS (active-ats): Job discovery. Receives only Search Criteria.",
    },
    category: "job_discovery",
    module: "apps/worker/src/job-discovery/fantastic-jobs/api.ts",
    runsIn: "worker",
    keys: ["FANTASTIC_JOBS_API_KEY"],
    settings: [{ name: "FANTASTIC_JOBS_BILLING_URL" }],
    usage: { table: "external_api_usage", provider: "fantastic_jobs" },
    billingUrl: "https://fantastic.jobs/api",
    // A Dutch company, but where it processes the queries was not found (#522): not established.
    residency: "unknown",
    // Queries drawn from the Search Criteria, as web search's (ADR-0064): a recipient.
    receivesPersonalData: true,
    recipient: {
      name: "Fantastic.jobs",
      purpose: JOB_DISCOVERY_PUBLIC_PURPOSE,
      data: ["queries_only"],
      entity: "Fantastic.jobs",
      place: {
        fr: "Non établi : société établie à Amsterdam, dont le lieu de traitement n'est pas publié.",
        en: "Not established: a company based in Amsterdam, which does not publish where it processes data.",
      },
      safeguards: ["not_established"],
    },
    residencyNote: { fr: "Société néerlandaise ; lieu de traitement non publié. Ne reçoit que les critères de recherche.", en: "Dutch company; place of processing not published. Receives only Search Criteria." },
  },
  {
    id: "greenhouse",
    name: "Greenhouse",
    officialDomain: "greenhouse.com",
    purpose: ATS_PURPOSE("Greenhouse"),
    category: "job_discovery",
    module: ATS_MODULE,
    runsIn: "worker",
    keys: [],
    usage: { table: "external_api_usage", provider: "greenhouse" },
    residency: "outside_eu",
    receivesPersonalData: false,
  },
  {
    id: "lever",
    name: "Lever",
    officialDomain: "lever.co",
    purpose: ATS_PURPOSE("Lever"),
    category: "job_discovery",
    module: ATS_MODULE,
    runsIn: "worker",
    keys: [],
    usage: { table: "external_api_usage", provider: "lever" },
    residency: "outside_eu",
    receivesPersonalData: false,
  },
  {
    id: "ashby",
    name: "Ashby",
    officialDomain: "ashbyhq.com",
    purpose: ATS_PURPOSE("Ashby"),
    category: "job_discovery",
    module: ATS_MODULE,
    runsIn: "worker",
    keys: [],
    usage: { table: "external_api_usage", provider: "ashby" },
    residency: "outside_eu",
    receivesPersonalData: false,
  },
  /*
   * Teamtailor (#1321), checked on 2026-12-11 before it was read:
   * - Terms (https://www.teamtailor.com/en/terms-and-conditions/): they bind Teamtailor's Clients and their Users, not a
   *   careers site's visitors, and say nothing of crawling, robots or scraping; nothing forbids reading a public careers
   *   site. Each employer's own terms were not checked: the residual risk, for the « Légal : » issue to confirm.
   * - robots.txt (https://www.teamtailor.com/robots.txt, the marketing site's): `User-agent: *` with an empty `Disallow:`.
   *   A careers site's own robots.txt ({employer}.teamtailor.com/robots.txt) may differ: the polite fetcher reads it
   *   before every request, and gives up at an anti-bot check (ADR-0002).
   * - Public access: no documented open API (Teamtailor's API needs a Client's key). Its careers sites serve a public RSS
   *   feed, /jobs.rss, described by third parties only, never versioned by Teamtailor: read tolerantly, a feed that cannot
   *   be read sends its page to be read as any other. Only the employer's own feed is read, never a list of employers.
   */
  {
    id: "teamtailor",
    name: "Teamtailor",
    officialDomain: "teamtailor.com",
    purpose: {
      fr: "Flux RSS public du site carrières d'un employeur sur Teamtailor : lit une offre trouvée par la recherche d'offres, et les offres du site carrières d'une entreprise.",
      en: "Public RSS feed of an employer's careers site on Teamtailor: reads an offer Job discovery found, and the offers of a company's careers site.",
    },
    category: "job_discovery",
    module: ATS_MODULE,
    runsIn: "worker",
    keys: [],
    usage: { table: "external_api_usage", provider: "teamtailor" },
    // Teamtailor AB is Swedish, but where its careers sites are hosted was not established (#1321): not claimed in the EU.
    residency: "unknown",
    receivesPersonalData: false,
    residencyNote: {
      fr: "Société suédoise ; lieu d'hébergement des sites carrières non établi. Aucune donnée personnelle envoyée : seul le site carrières de l'employeur est lu.",
      en: "Swedish company; where its careers sites are hosted was not established. No personal data sent: only the employer's careers site is read.",
    },
  },
  {
    id: "apec",
    name: "APEC",
    officialDomain: "apec.fr",
    purpose: {
      fr: "Pages d'offres de l'APEC, lues quand la recherche d'offres en trouve une.",
      en: "APEC's offer pages, read when Job discovery finds one.",
    },
    category: "job_discovery",
    module: "packages/shared/src/page-reading/polite-fetch.ts",
    runsIn: "worker",
    keys: [],
    usage: { table: "external_api_usage", provider: "apec" },
    residency: "eu",
    receivesPersonalData: false,
    residencyNote: { fr: "Opérateur français ; aucune donnée personnelle envoyée.", en: "French operator; no personal data sent." },
  },
  {
    id: "job-site",
    name: "Sites d'emploi",
    // Many sites, each named by its own domain with its own logo (#1269): no one vendor's.
    officialDomain: null,
    purpose: {
      fr: "Pages des autres sites d'emploi et d'entreprise : lues par la recherche d'offres et par la vérification des offres suivies. Seul le domaine du site est enregistré, jamais l'adresse de la page. La réception par email et la Recherche chez l'employeur ne lisent jamais Workday (myworkdayjobs.com, workday.com), dont les conditions interdisent l'extraction automatisée (https://www.workday.com/en-us/legal/site-terms.html, mises à jour le 13/08/2026), ni l'API de SmartRecruiters, dont le robots.txt exclut tous les robots (https://api.smartrecruiters.com/robots.txt). Un site qui bloque la lecture n'est jamais contourné : l'offre est cherchée sur le site carrières propre de l'employeur.",
      en: "Pages of other job and company sites: read by Job discovery and by the source re-check. Only the site's domain is recorded, never the page's address. Email intake and the Employer lookup never read Workday (myworkdayjobs.com, workday.com), whose terms forbid automated extraction (https://www.workday.com/en-us/legal/site-terms.html, last updated 08/13/2026), nor the SmartRecruiters API, whose robots.txt keeps every robot out (https://api.smartrecruiters.com/robots.txt). A site that blocks the reading is never got round: the offer is looked for on the employer's own careers site.",
    },
    category: "job_discovery",
    module: "apps/worker/src/job-discovery/polite-fetch.ts",
    runsIn: "worker",
    keys: [],
    settings: JOB_DISCOVERY_BUDGET,
    usage: { table: "external_api_usage", provider: "job_site" },
    residency: "unknown",
    receivesPersonalData: false,
    residencyNote: { fr: "Selon le site ; aucune donnée personnelle envoyée.", en: "Depends on the site; no personal data sent." },
  },
  {
    id: "recherche-entreprises",
    name: "recherche-entreprises.api.gouv.fr",
    // The State's: never the Marianne or the State's block (#318 §7). Its Monogram.
    officialDomain: null,
    purpose: {
      fr: "Registre public des entreprises françaises : identité légale d'un employeur pour son dossier entreprise, et entreprises d'un secteur dans un département pour « Rechercher des entreprises ».",
      en: "Public register of French companies: an employer's legal identity for its Company Dossier, and the companies of a sector in a département for « Search for companies ».",
    },
    category: "company_data",
    module: "apps/web/src/company-dossiers/french-register.ts",
    runsIn: "web",
    keys: [],
    usage: { table: "external_api_usage", provider: "recherche_entreprises" },
    residency: "eu",
    receivesPersonalData: false,
    residencyNote: {
      fr: "Service public français ; ne reçoit que le nom d'un employeur, ou des codes d'activité et un département.",
      en: "French public service; receives only an employer's name, or activity codes and a département.",
    },
  },
  {
    id: "lusha",
    name: "Lusha",
    officialDomain: "lusha.com",
    purpose: ENRICHMENT_PURPOSE,
    category: "contact_enrichment",
    module: `${ENRICHMENT_MODULE}/lusha.ts`,
    runsIn: "web",
    keys: ["LUSHA_API_KEY"],
    settings: ENRICHMENT_SETTINGS("lusha"),
    usage: { table: "external_api_usage", provider: "lusha" },
    billingUrl: "https://dashboard.lusha.com/account/billing",
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: {
      name: "Lusha",
      purpose: ENRICHMENT_PUBLIC_PURPOSE,
      data: ["contact_search"],
      entity: "Lusha Systems, Inc.",
      place: { fr: "Hors UE : Israël, avec un hébergement en Irlande.", en: "Outside the EU: Israel, hosted in Ireland." },
      safeguards: ["adequacy", "scc"],
    },
  },
  {
    id: "kaspr",
    name: "Kaspr",
    officialDomain: "kaspr.io",
    purpose: ENRICHMENT_PURPOSE,
    category: "contact_enrichment",
    module: `${ENRICHMENT_MODULE}/kaspr.ts`,
    runsIn: "web",
    keys: ["KASPR_API_KEY"],
    settings: ENRICHMENT_SETTINGS("kaspr"),
    usage: { table: "external_api_usage", provider: "kaspr" },
    billingUrl: "https://app.kaspr.io/plan",
    residency: "unknown",
    receivesPersonalData: true,
    recipient: {
      name: "Kaspr",
      purpose: ENRICHMENT_PUBLIC_PURPOSE,
      data: ["contact_search"],
      entity: "KASPR SAS",
      place: {
        fr: "Dans l'UE autant que possible, selon Kaspr ; le lieu n'est pas établi.",
        en: "In the EU as far as possible, according to Kaspr; the place is not established.",
      },
      safeguards: ["scc"],
    },
  },
  {
    id: "apollo",
    name: "Apollo",
    officialDomain: "apollo.io",
    purpose: ENRICHMENT_PURPOSE,
    category: "contact_enrichment",
    module: `${ENRICHMENT_MODULE}/apollo.ts`,
    runsIn: "web",
    keys: ["APOLLO_API_KEY"],
    settings: ENRICHMENT_SETTINGS("apollo"),
    usage: { table: "external_api_usage", provider: "apollo" },
    billingUrl: "https://app.apollo.io/#/settings/plans",
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: {
      name: "Apollo",
      purpose: ENRICHMENT_PUBLIC_PURPOSE,
      data: ["contact_search"],
      entity: "ZenLeads Inc. (Apollo.io)",
      place: { fr: "Hors UE : États-Unis.", en: "Outside the EU: United States." },
      safeguards: ["dpf", "scc"],
    },
  },
  {
    id:"cal-com",name:"Cal.com",
    officialDomain: "cal.com",purpose:{fr:"Disponibilités et réservation des séances payées dans l’équipe Jobbbox.",en:"Availability and booking of paid sessions within the Jobbbox team."},category:"scheduling",module:"apps/web/src/coaching-booking",runsIn:"web",keys:["CAL_COM_API_KEY","CAL_COM_WEBHOOK_SECRET"],settings:[{name:"CAL_COM_TEAM_ID",required:true},{name:"CAL_COM_REMINDERS_DISABLED",enabledWhen:["true"]}],usage:{table:"external_api_usage",provider:"cal_com"},residency:"outside_eu",receivesPersonalData:true,
    recipient:{name:"Cal.com",purpose:{fr:"Réserve votre séance payée et synchronise l’agenda du coach connecté chez Cal.com.",en:"Books your paid session and synchronizes the coach’s calendar connected at Cal.com."},data:["coaching_booking"],entity:"Cal.com, Inc.",place:{fr:"Hors UE : États-Unis.",en:"Outside the EU: United States."},safeguards:["scc"]},
  },
  {
    id: "stripe",
    name: "Stripe",
    officialDomain: "stripe.com",
    purpose: {
      fr: "Paiements et abonnements : paiement, portail client, prix, codes promo et webhooks.",
      en: "Payments and subscriptions: checkout, customer portal, prices, coupons and webhooks.",
    },
    category: "billing",
    module: "apps/web/src/billing/index.ts",
    runsIn: "web",
    keys: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
    additionalKeys: ["STRIPE_CONNECT_WEBHOOK_SECRET"],
    settings: [{ name: "STRIPE_PRICE_STANDARD" }, { name: "STRIPE_PRICE_PREMIUM" }, { name: "STRIPE_PRICE_COACHING_SESSION" }, { name: "STRIPE_PRICE_COACHING_SESSION_PREMIUM" }],
    usage: { table: "external_api_usage", provider: "stripe" },
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: {
      name: "Stripe",
      purpose: {
        fr: "Paiement de vos abonnements et de vos séances de coaching. Stripe traite aussi ces données pour ses propres obligations, comme la lutte contre la fraude et le blanchiment.",
        en: "Payment of your subscriptions and coaching sessions. Stripe also processes this data for its own obligations, such as fighting fraud and money laundering.",
      },
      data: ["account", "payment"],
      entity: "Stripe Payments Europe, Limited",
      place: {
        fr: "Hors UE : Stripe, LLC aux États-Unis, et d'autres pays.",
        en: "Outside the EU: Stripe, LLC in the United States, and other countries.",
      },
      safeguards: ["dpf", "scc"],
    },
  },
  {
    id: "brevo-api",
    name: "Brevo (API)",
    officialDomain: "brevo.com",
    purpose: {
      fr: "Envoi des e-mails transactionnels par l'API de Brevo : liens de connexion, relances, Job Digests, alertes.",
      en: "Transactional emails through Brevo's API: sign-in links, Follow-ups, Job Digests, alerts.",
    },
    category: "mail",
    module: MAILER_MODULE,
    runsIn: "both",
    keys: ["BREVO_API_KEY"],
    settings: MAIL_SETTINGS,
    usage: { table: "external_api_usage", provider: "brevo" },
    residency: "unknown",
    receivesPersonalData: true,
    recipient: BREVO_RECIPIENT,
  },
  {
    id: "brevo-smtp",
    name: "Brevo (SMTP)",
    officialDomain: "brevo.com",
    purpose: {
      fr: "Envoi des e-mails transactionnels par le relais SMTP de Brevo, sans clé d'API.",
      en: "Transactional emails through Brevo's SMTP relay, without an API key.",
    },
    category: "mail",
    module: MAILER_MODULE,
    runsIn: "both",
    keys: ["SMTP_URL"],
    settings: MAIL_SETTINGS,
    usage: { table: "external_api_usage", provider: "brevo_smtp" },
    residency: "unknown",
    receivesPersonalData: true,
    recipient: BREVO_RECIPIENT,
  },
  {
    // Email intake (#442, #580): Jobbbox's own MTA (Haraka, apps/mta, on the VPS) receives each email sent to a
    // Candidate's Forwarding address and posts it to the app's door with the shared secret; it calls Jobbbox, never the
    // other way, so no call is recorded. The Tool of the Email intake Job discovery source: its sheet is on the Sources
    // tab of Paramètres (#448).
    id: "email-intake",
    name: "MTA Jobbbox (Haraka)",
    // Jobbbox's own inbound address: no vendor.
    officialDomain: null,
    purpose: {
      fr: "Réception par email : reçoit les mails d'offres que les candidats transfèrent à leur adresse de transfert ; seul leur texte est lu.",
      en: "Email intake: receives the offer emails Candidates forward to their Forwarding address; only their text is read.",
    },
    category: "job_discovery",
    module: "apps/web/src/email-intake/inbound.ts",
    runsIn: "web",
    keys: ["EMAIL_INTAKE_INBOUND_SECRET"],
    settings: [{ name: "EMAIL_INTAKE_DOMAIN" }, { name: "EMAIL_INTAKE_MTA_IP_RANGES" }, { name: "EMAIL_INTAKE_DAILY_CAP" }, { name: "EMAIL_INTAKE_BROAD_FILTER_THRESHOLD" }, { name: "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PER_DAY" }, { name: "EMAIL_INTAKE_EMPLOYER_LOOKUPS_PLATFORM_PER_DAY" }, { name: "EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX" }, { name: "APPLICATION_EXCHANGES_ENABLED" }],
    usage: null,
    residency: "eu",
    receivesPersonalData: true,
    hostedBy: "hostinger",
  },
  {
    id: "google",
    name: "Google",
    officialDomain: "google.com",
    purpose: SIGN_IN_PURPOSE("Google"),
    category: "sign_in",
    module: SIGN_IN_MODULE,
    runsIn: "web",
    keys: [],
    signIn: "google",
    usage: { table: "external_api_usage", provider: "google" },
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: signInRecipient("Google", "Google Ireland Limited", ["dpf", "scc"]),
  },
  {
    id: "apple",
    name: "Apple",
    officialDomain: "apple.com",
    purpose: SIGN_IN_PURPOSE("Apple"),
    category: "sign_in",
    module: SIGN_IN_MODULE,
    runsIn: "web",
    keys: [],
    signIn: "apple",
    usage: { table: "external_api_usage", provider: "apple" },
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: signInRecipient("Apple", "Apple Distribution International Limited", ["scc"]),
  },
  {
    id: "microsoft",
    name: "Microsoft",
    officialDomain: "microsoft.com",
    purpose: SIGN_IN_PURPOSE("Microsoft"),
    category: "sign_in",
    module: SIGN_IN_MODULE,
    runsIn: "web",
    keys: [],
    signIn: "microsoft",
    usage: { table: "external_api_usage", provider: "microsoft" },
    residency: "outside_eu",
    receivesPersonalData: true,
    recipient: signInRecipient("Microsoft", "Microsoft Ireland Operations Limited", ["dpf", "scc"]),
  },
  {
    id: "oidc",
    name: "OpenID Connect",
    // Any OpenID Connect provider an Administrator sets up: no one vendor's.
    officialDomain: null,
    purpose: {
      fr: "Connexion par un fournisseur OpenID Connect configuré dans Connexion (Okta, Entra ID…).",
      en: "Sign-in through an OpenID Connect provider configured in Connexion (Okta, Entra ID…).",
    },
    category: "sign_in",
    module: SIGN_IN_MODULE,
    runsIn: "web",
    keys: [],
    signIn: "oidc",
    usage: { table: "external_api_usage", provider: "oidc" },
    residency: "unknown",
    receivesPersonalData: true,
    recipient: {
      name: "OpenID Connect",
      purpose: {
        fr: "Connexion par le fournisseur d'identité de votre organisation.",
        en: "Sign-in through your organisation's identity provider.",
      },
      data: ["sign_in"],
      entity: { fr: "Le fournisseur d'identité configuré.", en: "The identity provider configured." },
      place: { fr: "Selon le fournisseur d'identité configuré ; non établi.", en: "Depends on the identity provider configured; not established." },
      safeguards: ["not_established"],
    },
    residencyNote: { fr: "Selon l'émetteur configuré.", en: "Depends on the configured issuer." },
  },
  {
    // Two-step verification (#663, ADR-0075): Jobbbox checks the code itself, nothing leaves it. Its calls are the
    // second steps tried, each with its outcome, so the failures are counted in Outils; never the code nor who tried.
    id: "two-step-verification",
    name: "Vérification en deux étapes",
    // Jobbbox's own code: no vendor.
    officialDomain: null,
    purpose: {
      fr: "Vérification en deux étapes : vérifie, dans Jobbbox, le code d'une application d'authentification ou un code de secours. Chaque essai est compté, jamais le code.",
      en: "Two-step verification: checks, within Jobbbox, an authenticator app's code or a backup code. Each attempt is counted, never the code.",
    },
    category: "sign_in",
    module: "apps/web/src/two-step-verification/index.ts",
    runsIn: "web",
    keys: [],
    usage: { table: "external_api_usage", provider: "two_step_verification" },
    residency: "eu",
    receivesPersonalData: false,
  },
  {
    id: "geo-api-gouv",
    name: "geo.api.gouv.fr",
    // The State's: never the Marianne or the State's block (#318 §7). Its Monogram.
    officialDomain: null,
    purpose: {
      fr: "Découpage administratif de l'État (communes, départements, régions) : suggère les lieux des critères de recherche pendant la saisie, et donne la commune autour de laquelle La Bonne Boite cherche les entreprises cibles, et son département pour le registre des entreprises.",
      en: "The French state's administrative divisions (communes, départements, régions): suggests the places of the Search Criteria while typing, and gives the commune La Bonne Boite looks for Target Companies around, and its département for the company register.",
    },
    category: "geolocation",
    module: "apps/web/src/places/geo-api.ts",
    runsIn: "both",
    keys: [],
    usage: { table: "external_api_usage", provider: "geo-api-gouv" },
    residency: "eu",
    receivesPersonalData: false,
    residencyNote: { fr: "Service public français ; ne reçoit qu'un nom de lieu ou un code postal.", en: "French public service; receives only a place name or postcode." },
  },
  {
    id: "insee-naf",
    name: "INSEE (rdf.insee.fr)",
    // The State's: never the Marianne or the State's block (#318 §7). Its Monogram.
    officialDomain: null,
    purpose: {
      fr: "Nomenclature NAF rév. 2 de l'INSEE : les libellés des secteurs et sous-secteurs des critères de recherche, mis en cache et rafraîchis chaque mois.",
      en: "INSEE's NAF rév. 2 nomenclature: the labels of the Search Criteria's Sectors and Subsectors, cached and refreshed monthly.",
    },
    category: "reference_data",
    module: REFERENCE_DATA_MODULE,
    runsIn: "both",
    keys: [],
    usage: { table: "external_api_usage", provider: "insee-naf" },
    residency: "eu",
    receivesPersonalData: false,
    residencyNote: { fr: "Service public français ; ne reçoit aucune donnée.", en: "French public service; receives no data." },
  },
  {
    // Push notifications (#698, ADR-0076): sent by the worker directly to Apple's service, never through Expo's.
    id: "apns",
    name: "Apple Push Notification service (APNs)",
    officialDomain: "developer.apple.com",
    purpose: {
      fr: "Envoi des notifications de l'app Jobbbox sur iPhone et iPad : le jeton de l'appareil et un texte qui ne nomme jamais une entreprise, un poste ni une personne.",
      en: "The Jobbbox app's notifications on iPhone and iPad: the device's token and a text that never names a company, a job or a person.",
    },
    category: "push",
    module: "apps/web/src/push-notifications/apns.ts",
    runsIn: "worker",
    keys: ["APNS_AUTH_KEY", "APNS_KEY_ID", "APPLE_TEAM_ID"],
    usage: { table: "external_api_usage", provider: "apns" },
    residency: "outside_eu",
    receivesPersonalData: true,
    residencyNote: { fr: "Service d'Apple aux États-Unis ; à confirmer dans le contrat du programme développeur.", en: "Apple's service in the United States; to be confirmed in the developer program's agreement." },
    recipient: {
      name: "Apple (APNs)",
      purpose: { fr: "Afficher les notifications de l'app Jobbbox sur votre iPhone ou votre iPad.", en: "Showing the Jobbbox app's notifications on your iPhone or iPad." },
      data: ["push_notifications"],
      entity: "Apple Inc.",
      place: { fr: "Hors UE : Apple Inc. aux États-Unis.", en: "Outside the EU: Apple Inc. in the United States." },
      safeguards: ["not_established"],
    },
  },
  {
    id: "fcm",
    name: "Firebase Cloud Messaging (FCM)",
    officialDomain: "firebase.google.com",
    purpose: {
      fr: "Envoi des notifications de l'app Jobbbox sur Android : le jeton de l'appareil et un texte qui ne nomme jamais une entreprise, un poste ni une personne.",
      en: "The Jobbbox app's notifications on Android: the device's token and a text that never names a company, a job or a person.",
    },
    category: "push",
    module: "apps/web/src/push-notifications/fcm.ts",
    runsIn: "worker",
    keys: ["FCM_SERVICE_ACCOUNT"],
    usage: { table: "external_api_usage", provider: "fcm" },
    residency: "outside_eu",
    receivesPersonalData: true,
    residencyNote: { fr: "Service de Google ; l'entité et le lieu de traitement sont à confirmer dans les conditions de Firebase.", en: "Google's service; the entity and place of processing are to be confirmed in Firebase's terms." },
    recipient: {
      name: "Google (Firebase Cloud Messaging)",
      purpose: { fr: "Afficher les notifications de l'app Jobbbox sur votre appareil Android.", en: "Showing the Jobbbox app's notifications on your Android device." },
      data: ["push_notifications"],
      entity: "Google LLC",
      place: { fr: "Hors UE : Google LLC aux États-Unis.", en: "Outside the EU: Google LLC in the United States." },
      safeguards: ["not_established"],
    },
  },
  {
    id: "rome-open-data",
    name: "ROME open data (France Travail)",
    // The State's: never the Marianne or the State's block (#318 §7). Its Monogram.
    officialDomain: null,
    purpose: {
      fr: "Données ouvertes du ROME 4.0 de France Travail : les libellés des domaines professionnels des critères de recherche, mis en cache et rafraîchis chaque mois.",
      en: "France Travail's ROME 4.0 open data: the labels of the Search Criteria's professional Domains, cached and refreshed monthly.",
    },
    category: "reference_data",
    module: REFERENCE_DATA_MODULE,
    runsIn: "both",
    keys: [],
    usage: { table: "external_api_usage", provider: "rome-open-data" },
    residency: "eu",
    receivesPersonalData: false,
    residencyNote: { fr: "Service public français ; ne reçoit aucune donnée.", en: "French public service; receives no data." },
  },
  {
    // ADR-0126: each external entity's logo, fetched by the worker from its own site, kept in the logo store, served by Jobbbox.
    id: "entity-logos",
    name: "Logos des sites",
    // Jobbbox's own worker: no vendor.
    officialDomain: null,
    purpose: {
      fr: "Icône du site d'une entreprise, d'un site d'emploi ou d'un fournisseur, lue sur ce site par le worker et gardée par Jobbbox, qui l'affiche à côté de son nom. Seul le domaine du site est enregistré, jamais l'adresse de l'icône.",
      en: "The icon of a company's, a job site's or a vendor's site, read on that site by the worker and kept by Jobbbox, which shows it beside its name. Only the site's domain is recorded, never the icon's address.",
    },
    category: "reference_data",
    module: "apps/worker/src/entity-logo-fetch/index.ts",
    runsIn: "worker",
    keys: [],
    usage: { table: "external_api_usage", provider: "entity-logos" },
    residency: "eu",
    receivesPersonalData: false,
    residencyNote: {
      fr: "Lues par notre worker, dans l'UE ; le site ne reçoit aucune donnée personnelle, seulement la demande de sa page d'accueil et de ses icônes.",
      en: "Read by our worker, in the EU; the site receives no personal data, only the request for its home page and its icons.",
    },
  },
  {
    // ADR-0126 point 3 (Q2, #1277): the fallback of « Logos des sites », asked by the worker only when a domain's own site
    // gave no usable icon. Server-side, by domain only (never by name), its logo stored and served by Jobbbox like any
    // other: never asked by a browser, the app or the extension, never when a page is viewed. Off by default.
    id: "logo-dev",
    name: "Logo.dev",
    officialDomain: "logo.dev",
    purpose: {
      fr: "Secours des logos : quand le site d'une entreprise ou d'un site d'emploi ne donne aucune icône, le worker demande son logo à l'API de Logo.dev, par son domaine seulement, et Jobbbox le garde et l'affiche comme les autres. Seul le domaine est envoyé et enregistré.",
      en: "The logos' fallback: when a company's or a job site's own site gives no icon, the worker asks Logo.dev's API for its logo, by its domain only, and Jobbbox keeps and shows it like the others. Only the domain is sent and recorded.",
    },
    category: "reference_data",
    module: "apps/worker/src/entity-logo-fetch/logo-dev.ts",
    runsIn: "worker",
    keys: ["LOGO_DEV_SECRET_KEY"],
    settings: [{ name: "LOGO_DEV_ENABLED", enabledWhen: ["true"] }],
    usage: { table: "external_api_usage", provider: "logo_dev" },
    // #1277's Research: Logodev, Inc. (Delaware), based in the United States, its API hosted by Vercel in the United States.
    residency: "outside_eu",
    receivesPersonalData: false,
    residencyNote: {
      fr: "Aux États-Unis (Logodev, Inc.) ; ne reçoit que des domaines d'entreprise ou de site, jamais une donnée personnelle.",
      en: "In the United States (Logodev, Inc.); receives company and site domains only, never personal data.",
    },
  },
  {
    id: "github",
    name: "GitHub",
    officialDomain: "github.com",
    purpose: {
      fr: "API de GitHub, lue avec un jeton en lecture seule : la page Livraison et son e-mail quotidien (tickets, pull requests et déploiements de Jobbbox), et « Prêt à clore » des signalements. Un second jeton, qui ne peut qu'écrire des issues, publie l'issue ou le commentaire que propose le tri des signalements, après l'anonymisation et un garde-fou : jamais un texte de candidat.",
      en: "GitHub's API, read with a read-only token: the Livraison page and its daily email (Jobbbox's tickets, pull requests and deployments), and Signalements' « Prêt à clore ». A second token, which may only write issues, publishes the issue or comment Signalement triage proposes, after redaction and a guardrail: never a Candidate's text.",
    },
    category: "delivery",
    module: "apps/web/src/delivery-status",
    runsIn: "both",
    keys: ["GITHUB_STATUS_TOKEN", "GITHUB_ISSUES_TOKEN"],
    // Who gets Livraison's daily email; empty, nobody.
    settings: [{ name: "DELIVERY_STATUS_EMAIL_TO" }],
    usage: { table: "external_api_usage", provider: "github" },
    residency: "outside_eu",
    receivesPersonalData: false,
    residencyNote: { fr: "Société américaine ; aucune donnée personnelle envoyée : une issue publiée ne porte que l'identifiant du signalement.", en: "US company; no personal data sent: a published issue carries only the Signalement's id." },
  },
] as const satisfies readonly Tool[];

export type ToolId = (typeof TOOLS)[number]["id"];

type Usages = (typeof TOOLS)[number]["usage"];

/** The providers recorded in `external_api_usage`: what `recordingFetch` and `recordingClient` may be given. */
/**
 * The Platform Setting holding a Tool's billing page (#1123), named after its id: PERPLEXITY_BILLING_URL,
 * FANTASTIC_JOBS_BILLING_URL. Every Tool with a `billingUrl` has one, its default, among its settings.
 */
export const billingUrlSettingName = (tool: Pick<Tool, "id">): string => `${tool.id.toUpperCase().replace(/-/g, "_")}_BILLING_URL`;

/** The billing pages' Platform Settings (#1123), in the catalog's order: each Tool with a quota's, its `billingUrl` as default. */
export const BILLING_URL_SETTINGS: readonly { name: string; tool: string; default: string }[] = (TOOLS as readonly Tool[]).flatMap((tool) =>
  tool.billingUrl ? [{ name: billingUrlSettingName(tool), tool: tool.id, default: tool.billingUrl }] : [],
);

export type ExternalApiProvider = Extract<Usages, { table: "external_api_usage" }>["provider"] | Extract<Usages, { external: string }>["external"];

/** The `external_api_usage.provider` ids `tool`'s calls are recorded under: none for an AI Tool without a connection test. */
export function externalApiProvidersOf(tool: Tool): string[] {
  const usage = tool.usage;
  if (!usage) return [];
  if (usage.table === "external_api_usage") return [usage.provider];
  return usage.external ? [usage.external] : [];
}

/** The providers recorded in `ai_usage`: every AI provider id must be one. */
export type AiUsageProvider = Extract<(typeof TOOLS)[number]["usage"], { table: "ai_usage" }>["provider"];

/**
 * Whether `tool` is a recipient outside the EU (ADR-0064): it receives personal data, or queries drawn from it, outside
 * the EU or where that was not established, which counts as outside. The privacy policy in effect must name it (#548).
 */
export function isRecipientOutsideEu(tool: Tool): boolean {
  return tool.receivesPersonalData && tool.residency !== "eu";
}

/** A recipient as the Recipient list shows it (ADR-0064): a Host or a Tool, where it processes the data, and its facts. */
export interface ListedRecipient {
  id: string;
  kind: "host" | "tool";
  /** Its Official domain, whose Entity Logo the list shows beside its name (ADR-0126 amends ADR-0064); none, its Monogram. */
  domain: string | null;
  /** `unknown` counts as outside the EU (ADR-0007, ADR-0064). */
  residency: ToolResidency;
  facts: RecipientFacts;
}

/**
 * The Recipient list (ADR-0064, #338): Jobbbox's Hosts, then each Tool `switchedOn` that receives personal data, or
 * queries drawn from it, in the catalog's order, each recipient once. A Tool that runs on Jobbbox's own servers is its
 * Host's.
 */
export function recipientList(switchedOn: (tool: Tool) => boolean): ListedRecipient[] {
  const hosts = (HOSTS as readonly Host[]).map((host): ListedRecipient => ({ id: host.id, kind: "host", domain: host.officialDomain, residency: host.residency, facts: host.recipient }));
  const tools = (TOOLS as readonly Tool[])
    .filter((tool) => tool.receivesPersonalData && tool.recipient && switchedOn(tool))
    .map((tool): ListedRecipient => ({ id: tool.id, kind: "tool", domain: tool.officialDomain, residency: tool.residency, facts: tool.recipient! }));
  // Two Tools of one recipient (Brevo's API and its SMTP relay) are listed once, as the first.
  const named = new Set<string>();
  return [...hosts, ...tools].filter((recipient) => !named.has(recipient.facts.name) && named.add(recipient.facts.name));
}

/** The « Routes locales » Tool of a group of Coach Actions. */
export function localRouteTool(group: LocalRouteGroup): Tool {
  return (TOOLS as readonly Tool[]).find((tool) => tool.category === "local_routes" && tool.usage?.provider === group)!;
}

/** The Tool with this id; none for any other. */
export function toolById(id: string): Tool | undefined {
  return (TOOLS as readonly Tool[]).find((tool) => tool.id === id);
}

/** The Tools, by category in TOOL_CATEGORIES' order; a category no Tool is in is left out. */
export function toolsByCategory(): { category: ToolCategory; tools: Tool[] }[] {
  return TOOL_CATEGORIES.map((category) => ({ category, tools: (TOOLS as readonly Tool[]).filter((tool) => tool.category === category) })).filter(
    (group) => group.tools.length > 0,
  );
}

/** A call as recorded: its table, its provider, and for `ai_usage` the endpoint that served it. */
export type RecordedCall = { table: "ai_usage"; provider: string; endpoint: string } | { table: "external_api_usage"; provider: string };

/** The Tool a recorded call was made to; none when its provider is not registered. */
export function toolOfUsage(call: RecordedCall): Tool | undefined {
  if (call.table === "external_api_usage") return (TOOLS as readonly Tool[]).find((tool) => externalApiProvidersOf(tool).includes(call.provider));
  return (TOOLS as readonly Tool[]).find((tool) => {
    const usage = tool.usage;
    if (!usage || usage.table !== "ai_usage" || usage.provider !== call.provider) return false;
    return usage.endpoint === undefined || call.endpoint.startsWith(usage.endpoint);
  });
}

/** An entity as its Entity Logo is shown beside its name (ADR-0126): its name, and its Official domain, none for its Monogram. */
export interface LogoEntity {
  name: string;
  domain: string | null;
}

/**
 * The entity a Tool shows the Entity Logo of, beside its name (ADR-0126 point 5): its name and its Official domain, its
 * Monogram where it has none. None for Jobbbox's own Coach Actions (`local_routes`), which keep their glyph, and for an
 * unknown Tool.
 */
export function entityOfTool(tool: Tool | undefined): LogoEntity | null {
  if (!tool || tool.category === "local_routes") return null;
  return { name: tool.name, domain: tool.officialDomain };
}

/**
 * The entity of the Tool `id` names, where a label names it (ADR-0126 point 5): « via Cal.com », « Reversement Stripe »,
 * an Enriched Contact's provider. None for an unknown Tool or Jobbbox's own code.
 *
 *   toolEntity("stripe")   { name: "Stripe", domain: "stripe.com" }
 */
export const toolEntity = (id: string): LogoEntity | null => entityOfTool(toolById(id));

/**
 * The entity of an AI provider as AI Usage records it (`anthropic`, `mistral`, `tavily`), where the Back Office names it
 * (#1268): its first AI Tool's. None for a provider the catalogue does not have.
 *
 *   aiProviderEntity("mistral")   { name: "Mistral AI", domain: "mistral.ai" }
 */
export const aiProviderEntity = (provider: string): LogoEntity | null =>
  entityOfTool((TOOLS as readonly Tool[]).find((tool) => tool.usage?.table === "ai_usage" && tool.usage.provider === provider));

/**
 * The entity of an external API as its calls are recorded (`france_travail`, `lusha`), where the Back Office names it
 * (#1268): its Tool's, its Monogram where the Tool has no Official domain. None for a provider not registered.
 *
 *   externalApiEntity("france_travail")   { name: "France Travail", domain: "francetravail.fr" }
 */
export const externalApiEntity = (provider: string): LogoEntity | null => entityOfTool(toolOfUsage({ table: "external_api_usage", provider }));

/**
 * The vendor of a Job Offer, by the address it was captured from (`source.url`): the Tool whose Official domain it is
 * on (France Travail, APEC, an ATS), wherever its source is shown, web and app (#1271). None for any other site.
 *
 *   jobOfferVendor("https://candidat.francetravail.fr/offres/1")   { name: "France Travail", domain: "francetravail.fr" }
 */
export const jobOfferVendor = (url: string | null | undefined): LogoEntity | null => (url ? entityOfTool(toolOfSite(url)) : null);

/**
 * The Tool whose Official domain `url`'s host is, or is under (`candidat.francetravail.fr` is France Travail's): the
 * source of a Job Offer it gave. None for any other site, or what is not an address.
 */
export function toolOfSite(url: string): Tool | undefined {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  return (TOOLS as readonly Tool[]).find((tool) => tool.officialDomain && (host === tool.officialDomain || host.endsWith(`.${tool.officialDomain}`)));
}

/**
 * Every Official domain of the catalogue, each once: the Tools' and the Hosts'. The worker queues their logos when it
 * starts, and `npm run logos:fetch -- --tools` fetches them now (ADR-0126 point 3: « a Tool in the catalogue »).
 */
export function toolLogoDomains(): string[] {
  const domains = [...(TOOLS as readonly Tool[]).map((tool) => tool.officialDomain), ...(HOSTS as readonly Host[]).map((host) => host.officialDomain)];
  return [...new Set(domains.filter((domain): domain is string => Boolean(domain)))];
}

/** All keys exposed by the Tool’s setup and inventory, including capability-specific secrets. */
export function toolKeys(tool: Tool): readonly string[] {
  return [...tool.keys, ...(tool.additionalKeys ?? [])];
}
