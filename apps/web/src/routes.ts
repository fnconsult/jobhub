import type { LegalTextId } from "@jobhub/help";
import { offerBoxSourceOf, type ArrivalSource } from "@jobhub/shared";
import type { CalendarView } from "./agenda/calendar";

/** The Sections of a Profile's page, in order (ADR-0024). */
export const PROFILE_SECTIONS = ["propositions", "cv-de-reference", "ats-score", "entreprises-cibles", "telecharger", "gerer"] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

/** The Sections of an Application's page, in order (ADR-0024). */
export const APPLICATION_SECTIONS = ["propositions", "documents", "correspondance", "echanges", "entretiens", "avis", "dossier", "contacts", "offre"] as const;
export type ApplicationSection = (typeof APPLICATION_SECTIONS)[number];

/**
 * An Application's Results (#603, ADR-0070), each at its own address in its « documents » Section, by its Tailored
 * Document: the Tailored CV, the Cover Letter, the Outreach Message.
 */
export const APPLICATION_RESULTS = { tailored_cv: "cv-adapte", cover_letter: "lettre", outreach_message: "message" } as const;
export type ApplicationResult = keyof typeof APPLICATION_RESULTS;
/** The query parameter naming the Result the « documents » Section shows alone. */
export const RESULT_PARAMETER = "resultat";

/** The Result an address's `resultat` names, or null. */
export function applicationResultOf(value: string | string[] | undefined): ApplicationResult | null {
  const found = Object.entries(APPLICATION_RESULTS).find(([, slug]) => slug === value);
  return found ? (found[0] as ApplicationResult) : null;
}

/** The Sections of a Job Search's page under « Conversation au centre » (#605): the Job Offers it found. */
export const JOB_SEARCH_SECTIONS = ["offres"] as const;
export type JobSearchSection = (typeof JOB_SEARCH_SECTIONS)[number];

/** The Sections of a Job Digest's page under « Conversation au centre » (#605): its Job Offers, and its Profile's Job Digest settings. */
export const JOB_DIGEST_SECTIONS = ["offres", "reglages"] as const;
export type JobDigestSection = (typeof JOB_DIGEST_SECTIONS)[number];

/** The Order pages (#512), and what their address carries: the Plan or the Human Coach, a shared link's code, an error. */
export const PLAN_ORDER = "/abonnement/commande";
export const COACHING_ORDER = "/coachs/commande";
export const ORDER_PARAMS = { plan: "offre", coach: "coach", code: "code", error: "erreur" } as const;
/** Where each Order page's « Passer au paiement » posts. */
export const ORDER_ACTIONS = { plan: "/api/billing/checkout", coachingSession: "/api/coaching/checkout" } as const;
/** The error an Order page is sent back with when the CGV box was not ticked. */
export const ORDER_CGV_ERROR = "cgv";

/** Paths of the web app's pages. French, like the interface default. */
export const routes = {
  home: "/",
  /** A Free conversation (ADR-0070), under « Conversation au centre » (#601): the page is the conversation. */
  conversation: (id: string) => `/conversations/${encodeURIComponent(id)}`,
  signIn: "/connexion",
  /** The Back Office sign-in: the providers allowed for Administrators; where Require SSO sends an Administrator. */
  backOfficeSignIn: "/connexion/back-office",
  /** The second step after a magic link (ADR-0075): all a session pending it reaches, besides signing out. */
  secondStep: "/connexion/deuxieme-etape",
  account: "/compte",
  /** Mon compte's Sections (ADR-0024), Identité first (#918); `account` itself shows the Profiles, where a Candidate lands. */
  accountIdentity: "/compte/identite",
  accountProfiles: "/compte/profils",
  accountFollowUps: "/compte/relances",
  accountReminders: "/compte/rappels",
  /**
   * « Job Digests » (ADR-0124, #1235): each active Profile's Job Digest frequency and every Job Digest sent, each leading
   * to its page; where `/job-digests` leads.
   */
  accountJobDigests: "/compte/job-digests",
  accountEuAi: "/compte/ia-europeenne",
  /** « Réception par email » (#441): Email intake and the Candidate's Forwarding address. */
  accountEmailIntake: "/compte/reception-email",
  accountEmailIntakeWizard: "/compte/reception-email/assistant",
  accountSignIn: "/compte/connexion",
  /** « Sécurité » (#663): Two-step verification. */
  accountSecurity: "/compte/securite",
  accountPreferences: "/compte/preferences",
  accountTools: "/compte/outils",
  /** « Mes signalements » (#377): the Candidate's Signalements and the team's replies; where the Signalement notification leads. */
  accountSignalements: "/compte/signalements",
  accountData: "/compte/donnees",
  /** The Coach Memory, opened in the Work Pane beside the page's conversation (`?memoire`, ADR-0114's Typed redirect). */
  coachMemory: "/?memoire",
  newProfile: "/profils/nouveau",
  /**
   * « Reprendre la création » (#999): a Profile born during its onboarding and not finished, at its review on
   * `/profils/nouveau`, or in its interview at the block « Continuer plus tard » left it at (#1046).
   */
  resumeProfileCreation: (id: string) => `/profils/nouveau?profil=${encodeURIComponent(id)}`,
  profile: (id: string) => `/profils/${id}`,
  /** The Recherches d'offres page (ADR-0024); with `profileId`, for that Profile. */
  jobSearches: (profileId?: string) => (profileId ? `/recherches?profil=${encodeURIComponent(profileId)}` : "/recherches"),
  /** The Recherches d'offres page for all active Profiles at once, their results in tabs or, with `lanes`, in swimlanes. */
  allJobSearches: (lanes = false) => `/recherches?profil=tous${lanes ? "&vue=couloirs" : ""}`,
  /** The Boîte de réception on one source chip (#1231, ADR-0124): `offerBoxSource("email")`, its « Email » chip. */
  offerBoxSource: (source: ArrivalSource) => `/recherches?source=${offerBoxSourceOf(source)}`,
  /** « Recherches par Profil » (ADR-0090): the Job Searches by active Profile, in the Work Pane beside the Offer box. */
  jobSearchesByProfile: "/recherches?profils=1",
  /** An Offer box entry's Job Offer (« Lire l'offre », ADR-0090), in the Work Pane beside the Offer box. */
  offerBoxOffer: (jobOfferId: string) => `/recherches?offre=${encodeURIComponent(jobOfferId)}`,
  /** The former Job Digests page (ADR-0024): it leads to Mon compte's « Job Digests » Section now (ADR-0124, #1235). */
  jobDigests: "/job-digests",
  /** A Section of a Profile's page (ADR-0024); `profile` itself shows the first one there is. */
  profileSection: (id: string, section: ProfileSection) => `/profils/${id}/${section}`,
  /** A Target Company's Company Dossier, in the Profile's Work Pane: the company's own, no Application's (ADR-0122, #1218). */
  targetCompanyDossier: (profileId: string, companyId: string) => `/profils/${profileId}/entreprises-cibles/${encodeURIComponent(companyId)}`,
  /** « Contacts enrichis » of one of a Profile's Target Companies, in the Profile's Work Pane: no Application (ADR-0122, #1219). */
  targetCompanyContacts: (profileId: string, companyId: string) => `/profils/${profileId}/entreprises-cibles/${encodeURIComponent(companyId)}/contacts`,
  editMasterCv: (id: string) => `/profils/${id}/cv`,
  masterCvVersions: (id: string) => `/profils/${id}/versions`,
  applications: "/candidatures",
  /**
   * The Agenda (« Entretiens et rendez-vous »): in the view last picked in this browser (the list by default),
   * or, with `past`, the past Agenda Items as a list.
   */
  agenda: (past = false) => (past ? "/agenda?periode=passes" : "/agenda"),
  /** The Agenda as a list, whatever view was last picked: upcoming Agenda Items, with `past` the past ones. */
  agendaList: (past = false) => `/agenda?vue=liste${past ? "&periode=passes" : ""}`,
  /** The Agenda's week or month around `date` (a day in French time, "2026-10-20"), today's when left out (ADR-0028). */
  agendaCalendar: (view: CalendarView, date?: string) => `/agenda?vue=${view}${date ? `&date=${date}` : ""}`,
  /** The form adding an Interview, in the Work Pane beside the Agenda's menu conversation (#606). */
  agendaAddInterview: "/agenda?ajouter=entretien",
  applicationsBoard: "/candidatures?vue=tableau",
  application: (id: string) => `/candidatures/${id}`,
  /** A Section of an Application's page (ADR-0024); `application` itself shows the first one there is. */
  applicationSection: (id: string, section: ApplicationSection) => `/candidatures/${id}/${section}`,
  /** One of an Application's Results (#603), shown alone, in the Work Pane under « Conversation au centre ». */
  applicationResult: (id: string, result: ApplicationResult) => `/candidatures/${id}/documents?${RESULT_PARAMETER}=${APPLICATION_RESULTS[result]}`,
  /** A Job Offer's page; with `profileId`, its Match Score preselects that Profile (the one a Job Search or Job Digest is for). */
  jobOffer: (id: string, profileId?: string) => (profileId ? `/offres/${id}?profil=${encodeURIComponent(profileId)}` : `/offres/${id}`),
  jobSearch: (id: string) => `/recherches/${id}`,
  /** A Section of a Job Search's page (#605), in the Work Pane beside its conversation. */
  jobSearchSection: (id: string, section: JobSearchSection) => `/recherches/${id}/${section}`,
  /** A Job Offer a Job Search found (#605), one of its Results, in the Work Pane beside its conversation. */
  jobSearchOffer: (id: string, jobOfferId: string) => `/recherches/${id}/offres/${jobOfferId}`,
  /** One Job Digest: its Job Offers ranked by Match Score. */
  jobDigest: (id: string) => `/job-digests/${id}`,
  /** A Section of a Job Digest's page (#605), in the Work Pane beside its conversation. */
  jobDigestSection: (id: string, section: JobDigestSection) => `/job-digests/${id}/${section}`,
  /** A Job Offer a Job Digest brought (#605), one of its Results, in the Work Pane beside its conversation. */
  jobDigestOffer: (id: string, jobOfferId: string) => `/job-digests/${id}/offres/${jobOfferId}`,
  masterCvVersion: (id: string, version: number) => `/profils/${id}/versions/${version}`,
  subscription: "/abonnement",
  /**
   * « Renoncer au contrat ici » (#511): the Withdrawal form for one contract (`contract`: "plan", or
   * "coaching-session:<id>"), or, with `done`, the Withdrawal just recorded.
   */
  withdrawal: (contract: string) => `/abonnement/retractation?contrat=${encodeURIComponent(contract)}`,
  withdrawalDone: (id: string) => `/abonnement/retractation?faite=${encodeURIComponent(id)}`,
  /**
   * The Order page before Stripe Checkout for a paid Plan (#512): its summary, the CGV box and the Immediate Performance
   * Request. `code`: a shared link's, carried to Checkout; `error`: sent back over the CGV box.
   */
  planOrder: (plan: string, options: { code?: string | null | undefined; error?: typeof ORDER_CGV_ERROR } = {}) =>
    `${PLAN_ORDER}?${new URLSearchParams({ [ORDER_PARAMS.plan]: plan, ...(options.code ? { [ORDER_PARAMS.code]: options.code } : {}), ...(options.error ? { [ORDER_PARAMS.error]: options.error } : {}) })}`,
  /** The Order page before Stripe Checkout for a Coaching Session with a Human Coach (#512). */
  coachingOrder: (coachId: string, options: { error?: typeof ORDER_CGV_ERROR } = {}) =>
    `${COACHING_ORDER}?${new URLSearchParams({ [ORDER_PARAMS.coach]: coachId, ...(options.error ? { [ORDER_PARAMS.error]: options.error } : {}) })}`,
  /** « Résilier votre contrat » (#513): what cancelling the paid Plan does, and « Confirmer la résiliation ». */
  subscriptionCancellation: "/abonnement/resiliation",
  /** Cancelling a subscription, refunded prorata, over a Quota Reduction the Candidate was told of (#514). */
  subscriptionQuotaReduction: "/abonnement/baisse",
  /** The Candidate's Human Coaches: Coaching Sessions and Coach Access. */
  coaching: "/coachs",
  /** One of the Candidate's Coaching Sessions, on the Human Coaches page: where an Agenda Item for it leads. */
  coachingSession: (id: string) => `/coachs#seance-${id}`,
  /** A Human Coach's own pages: the Candidates who granted them Coach Access. */
  coachSpace: "/espace-coach",
  coachSpaceCandidate: (candidateId: string) => `/espace-coach/candidates/${encodeURIComponent(candidateId)}`,
  coachSpaceApplication: (candidateId: string, applicationId: string) => `/espace-coach/${encodeURIComponent(candidateId)}/candidatures/${applicationId}`,
  accountDeleted: "/compte/supprime",
  /** The Acceptance screen (ADR-0062, #510): the CGU version to accept after sign-in, before anything else. */
  acceptance: "/acceptation",
  /** Where a Job Digest email's unsubscribe link leads (no sign-in needed). */
  jobDigestUnsubscribe: "/desabonnement",
  /** Where a Nouveautés email's unsubscribe link leads (#566, no sign-in needed). */
  nouveautesEmailUnsubscribe: "/desabonnement/nouveautes",
  /** The Help Centre (#549, ADR-0065): its four topics and its search (`?q=`); public. */
  /** The Human Coaches' path on the public site (ADR-0105), behind HUMAN_COACH_PAGE_ENABLED. */
  humanCoachLanding: "/coachs-humains",
  help: "/aide",
  /** A topic of the Help Centre: its public articles, or « Bientôt des articles ici ». */
  helpTopic: (topic: string) => `/aide/${encodeURIComponent(topic)}`,
  /**
   * A public Help Article in the Help Centre (#549); with `locale` English, its English address under /en (#545),
   * whoever opens it.
   */
  helpArticle: (topic: string, id: string, locale?: "fr" | "en") => `${locale === "en" ? "/en" : ""}/aide/${encodeURIComponent(topic)}/${encodeURIComponent(id)}`,
  /** Nouveautés (#470, ADR-0063): the Release Notes, newest first; public. */
  nouveautes: "/nouveautes",
  /** One Version's Release Note on Nouveautés (#566), where the Nouveautés email leads; public. */
  nouveautesVersion: (version: string) => `/nouveautes/${encodeURIComponent(version)}`,
  /**
   * Légal (ADR-0062): a Legal Text (the CGU by default), the version in effect; or `version`, its permanent dated
   * address. Public.
   */
  legal: (text: LegalTextId = "cgu", version?: string) => `/legal/${text}${version ? `/${version}` : ""}`,
  /**
   * The Recipient list (ADR-0064, #338), « Destinataires des données »: generated from the Tool catalog at each request.
   * Linked from the privacy policy, never from the footer. Public.
   */
  recipients: "/legal/destinataires",
  /** « IA dans Jobbbox », the privacy policy's section (ADR-0064), where « En savoir plus » leads (#338). */
  aiInJobbbox: "/legal/confidentialite#ia",
  /** A Legal Text's version history: each version with its effective date, change and line. */
  legalVersions: (text: LegalTextId) => `/legal/${text}/versions`,
  /** A Legal Text Version as a PDF to download (« Télécharger en PDF »), in the page's language. */
  legalPdf: (text: LegalTextId, version: string, lang: string) =>
    `/api/legal/${text}/pdf?version=${encodeURIComponent(version)}&lang=${encodeURIComponent(lang)}`,
  admin: "/admin",
  /** The Plans (Offres): names, rank, offered or hidden, Stripe product, Plan Features. */
  adminPlans: "/admin/offres",
  adminPlanQuotas: "/admin/quotas",
  /** Coupons (Codes promo): Stripe promotion codes, Plans managers. */
  adminCoupons: "/admin/codes-promo",
  /** The Withdrawals (Rétractations, #511): every one and its refunds, a failed refund tried again; super-admins and Support. */
  adminWithdrawals: "/admin/retractations",
  adminHumanCoaches: "/admin/coachs",
  /** The AI Coach's cost per reply, per day: median and p90 against the target. */
  adminCoachCost: "/admin/cout-coach",
  /** The Coaching Playbooks, the Core Digest and the Sources list (#225); one of them, at a version (default: its latest). */
  adminCoachingPlaybooks: "/admin/playbooks",
  adminCoachingPlaybook: (id: string, version?: number) => `/admin/playbooks/${encodeURIComponent(id)}${version ? `?version=${version}` : ""}`,
  /** One Eval Run (#231): what it played, on what, and each case's result. */
  adminEvalRun: (id: string) => `/admin/evaluations/${encodeURIComponent(id)}`,
  /** The Guardrails (Garde-fous, #228): settings and Guardrail messages for super-admins, read by Support, with their Guardrail Triggers. */
  adminGuardrails: "/admin/garde-fous",
  /**
   * The Signalements (#376): « à traiter » by default, oldest first, or of one type (`type`) or status (`statut`: a
   * status, or « tous »); and one of them.
   */
  adminSignalements: (filter: { type?: string; status?: string } = {}) => {
    const query = new URLSearchParams({ ...(filter.type ? { type: filter.type } : {}), ...(filter.status ? { statut: filter.status } : {}) }).toString();
    return `/admin/signalements${query ? `?${query}` : ""}`;
  },
  adminSignalement: (id: string) => `/admin/signalements/${encodeURIComponent(id)}`,
  /**
   * « Questions sans réponse » (#344): the open Unanswered Questions, of one page (`route`, a route pattern), language or
   * audience (`public`, #551), or all.
   */
  adminUnansweredQuestions: (filter: { route?: string; language?: string; audience?: string } = {}) => {
    const query = new URLSearchParams({
      ...(filter.audience ? { public: filter.audience } : {}),
      ...(filter.route ? { page: filter.route } : {}),
      ...(filter.language ? { langue: filter.language } : {}),
    }).toString();
    return `/admin/questions-sans-reponse${query ? `?${query}` : ""}`;
  },
  /** The Back Office's help (#551, ADR-0065): its topics and its search (`?q=`); Administrators only, never indexed. */
  adminHelp: "/admin/aide",
  /** A topic of the Back Office's help: its Administrator articles. */
  adminHelpTopic: (topic: string) => `/admin/aide/${encodeURIComponent(topic)}`,
  /** An Administrator's Help Article in the Back Office's help. */
  adminHelpArticle: (topic: string, id: string) => `/admin/aide/${encodeURIComponent(topic)}/${encodeURIComponent(id)}`,
  /** « Demander un tutoriel » (#551): an Administrator's question the help missed, kept as an Unanswered Question without them. */
  adminTutorialRequest: "/api/admin/aide/demande",
  /** The Job discovery sources: Paramètres' Sources tab (#396); Job discovery sites are on Recherche web, Job Sites on Extension. */
  adminSearchSites: "/admin/parametres?tab=sources",
  /** The Tools (Outils, #233): every external tool the app calls, and one Tool's latest calls; super-admins and Support. */
  adminTools: "/admin/outils",
  /** Livraison: the delivery status, live from GitHub; super-admins, Technique and Support. */
  adminDeliveryStatus: "/admin/livraison",
  adminTool: (id: string) => `/admin/outils/${encodeURIComponent(id)}`,
  /**
   * The Platform Settings (Paramètres, #298), in tabs by kind of Tool (#396): super-admins and Support. A tab's address,
   * a setting's row and a provider's sheet are said by platform-settings/parametres.ts. The Provider Secrets are on each
   * provider's sheet there (formerly Clés).
   */
  adminPlatformSettings: "/admin/parametres",
  /** The Sign-in Providers and Require SSO for Administrators: Paramètres' Connexion tab (#396, formerly Connexion). */
  adminSignInProviders: "/admin/parametres?tab=connexion",
  /** The Agent Keys (#1139, ADR-0118): Paramètres' « Clés d'agent » tab, super-admins only. */
  adminAgentKeys: "/admin/parametres?tab=cles-agent",
  /** The AI consumption report (Consommation IA), over a period ("7d", "2026-09"...): super-admins and Support. */
  adminAiUsage: (period?: string) => (period ? `/admin/consommation-ia?periode=${encodeURIComponent(period)}` : "/admin/consommation-ia"),
  /**
   * Back Office Activity (« Activité », #404, ADR-0042): one page, a tab each for Recherches (the Job discovery runs),
   * Emails reçus (#449), Appels IA (the AI Message Log), Actions des administrateurs (the Back Office Audit), Extension (#925) and Entreprises (#1264). Its own address opens the
   * first tab the Administrator may read.
   */
  adminActivity: "/admin/activite",
  /** Recherches: every Job discovery run, filtered (`declencheur`, `periode`, `secours`), and one run's panel (`run`); super-admins, Technique and Support. */
  adminDiscoveryRuns: (filter: { trigger?: string; period?: string; fallback?: boolean; run?: string } = {}) => {
    const query = new URLSearchParams({
      ...(filter.trigger ? { declencheur: filter.trigger } : {}),
      ...(filter.period ? { periode: filter.period } : {}),
      ...(filter.fallback ? { secours: "1" } : {}),
      ...(filter.run ? { run: filter.run } : {}),
    }).toString();
    return `/admin/activite/recherches${query ? `?${query}` : ""}`;
  },
  /** Emails reçus (#449): every Received offer email of Email intake, filtered (`resultat`, `type`, `periode`); no Candidate named; super-admins, Technique and Support. */
  adminReceivedEmails: (filter: { outcome?: string; kind?: string; period?: string } = {}) => {
    const query = new URLSearchParams({
      ...(filter.outcome ? { resultat: filter.outcome } : {}),
      ...(filter.kind ? { type: filter.kind } : {}),
      ...(filter.period ? { periode: filter.period } : {}),
    }).toString();
    return `/admin/activite/emails-recus${query ? `?${query}` : ""}`;
  },
  /**
   * Extension (#925): every Extension Event, newest first, filtered (`type`, `qui`: `candidate` or `guest`, `candidat`: one
   * Candidate's id, `version`, `domaine`); super-admins, Technique and Support.
   */
  adminExtensionEvents: (filter: { kind?: string; who?: string; candidate?: string; version?: string; domain?: string } = {}) => {
    const query = new URLSearchParams({
      ...(filter.kind ? { type: filter.kind } : {}),
      ...(filter.who ? { qui: filter.who } : {}),
      ...(filter.candidate ? { candidat: filter.candidate } : {}),
      ...(filter.version ? { version: filter.version } : {}),
      ...(filter.domain ? { domaine: filter.domain } : {}),
    }).toString();
    return `/admin/activite/extension${query ? `?${query}` : ""}`;
  },
  /**
   * Entreprises (#1264, ADR-0126 point 4): the companies Jobbbox knows, by name (`nom`), each with its Official domain, its
   * source and its logo; super-admins and Support.
   */
  adminCompanies: (filter: { name?: string } = {}) => (filter.name ? `/admin/activite/entreprises?${new URLSearchParams({ nom: filter.name }).toString()}` : "/admin/activite/entreprises"),
  /** One company's sheet (#1264): its Official domain, its source and its logo, which super-admins and Support correct. */
  adminCompany: (companyKey: string) => `/admin/activite/entreprises/${encodeURIComponent(companyKey)}`,
  /** The Job Search behind a run: super-admins only, each opening written to the Back Office Audit. */
  adminDiscoveryRunJobSearch: (runId: string) => `/admin/activite/recherches/${encodeURIComponent(runId)}/recherche`,
  /** Appels IA (the AI Message Log, formerly Journaux IA): the list, filtered, or one call; super-admins only, every call opened is audited. */
  adminAiMessages: (filter?: Record<string, string>) => {
    const query = new URLSearchParams(Object.entries(filter ?? {}).filter(([, value]) => value)).toString();
    return query ? `/admin/activite/appels-ia?${query}` : "/admin/activite/appels-ia";
  },
  adminAiMessage: (id: string) => `/admin/activite/appels-ia/${encodeURIComponent(id)}`,
  /** Administrators and their Back Office Roles. */
  /** The Design System page (#463): every token and component, in either theme and Density; every Back Office Role reads it. */
  adminDesignSystem: "/admin/design-system",
  adminAdministrators: "/admin/administrateurs",
  /**
   * Actions des administrateurs (the Back Office Audit, formerly Journal), newest first; with a section, only its changes;
   * with an Outcome, only the succeeded or the failed.
   */
  adminAudit: (filter: { section?: string; outcome?: string } = {}) => {
    const query = new URLSearchParams(Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();
    return query ? `/admin/activite/actions?${query}` : "/admin/activite/actions";
  },
} as const;
