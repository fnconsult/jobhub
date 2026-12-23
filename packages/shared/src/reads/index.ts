import {publicCoachPageSchema} from "../coaching-profiles";
import {coachingSellerSchema} from "../coaching-offers";
/**
 * The reads of the Jobbbox app (ADR-0076, #684): what each GET of the web app's `/api/*` routes answers a signed-in
 * Candidate, the menus' cards and the objects they lead to, as the pages read them in React Server Components. The
 * routes build their answers to these types and the app reads them with the same schemas, so the two cannot drift
 * apart: a contract test parses every answer with its schema.
 *
 * Every answer is JSON: an instant is an ISO 8601 date and time in UTC (`2026-11-12T13:30:00.000Z`), a day an ISO
 * date in French time (`2026-11-12`, ADR-0028). An absent value is null, never left out. A Match Score is its figure,
 * null when it is not computable (never 0 / 100) or incomplete (#1376, with `matchScoreCompared`). Nothing here names another Candidate.
 */
import * as z from "zod";
import { APPLICATION_STATUSES, CONTRACT_TYPES, EMPLOYER_LOOKUP_FINDERS, INTERVIEW_FORMATS, JOB_DIGEST_FREQUENCIES, REMOTE_WORK_OPTIONS, type MasterCvContent, type SearchCriteria,
} from "../domain";
import type { MatchScore } from "../match-score";
import { DOCUMENT_LANGUAGES } from "../document-language";
import { provenanceSchema } from "../provenance";

const instant = z.iso.datetime();
const day = z.iso.date();
/** A Match Score's figure, 0–100; null when it is not computable or incomplete (#1376: no figure under `RELIABLE_KNOWN_WEIGHT`). */
const matchScore = z.number().int().min(0).max(100).nullable();
/**
 * How many of the 5 criteria were compared when the Match Score is incomplete (#1376), for « Score incomplet : 1 critère
 * sur 5 comparé »; null otherwise. Added without a new API Version: null from a server built before.
 */
const matchScoreCompared = z.number().int().min(1).max(5).nullable().default(null);
const named = z.object({ id: z.string(), name: z.string() });

/** One entry of an Agenda Item's Reschedule history; `newAt` null for a Coaching Session's cancellation. */
export const rescheduleSchema = z.object({ previousAt: instant, newAt: instant.nullable(), by: z.enum(["candidate", "coach", "cal_com"]), at: instant });
export type RescheduleRead = z.infer<typeof rescheduleSchema>;

// --- Mes candidatures --------------------------------------------------------------------------------------------

/** What waits for the Candidate on an Application (à traiter): a Follow-up, or an « Abandonnée » suggestion. */
export const TO_HANDLE_KINDS = ["follow_up", "abandon_suggestion"] as const;

/**
 * One Application on Mes candidatures' card: its Job Offer, its status, its Match Score, what waits for the Candidate
 * there, and its next deadline (`nextDeadline`: the next Interview not cancelled, from now on; null when none).
 * `expired`: its Job Offer expired or the Candidate reported it unavailable (`reportedByYou`). `archived`: its Profile is
 * archived (an Archived Application, listed only when asked for), `profileId` and `profileName` naming it.
 */
export const applicationRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  employer: z.string().nullable(),
  /** Its employer's Official domain, for its Entity Logo (ADR-0126, #1263); added without a new API Version: none from a web app built before. */
  employerDomain: z.string().nullable().default(null),
  status: z.enum(APPLICATION_STATUSES),
  matchScore,
  matchScoreCompared,
  toHandle: z.enum(TO_HANDLE_KINDS).nullable(),
  nextDeadline: instant.nullable(),
  expired: z.boolean(),
  reportedByYou: z.boolean(),
  archived: z.boolean(),
  /** Its Profile, for Mes candidatures' filter (#1314); added without a new API Version: none from a web app built before. */
  profileId: z.string().nullable().default(null),
  profileName: z.string().nullable().default(null),
  /**
   * Its card's dates and its offer's address (#1325): its Job Offer's Posting date (null: unknown), when it was saved, the
   * Job Offer's own address and its site's name (« Voir l'offre sur <site> »). Added without a new API Version: none from
   * a web app built before.
   */
  postedAt: instant.nullable().default(null),
  savedAt: instant.nullable().default(null),
  url: z.string().nullable().default(null),
  site: z.string().nullable().default(null),
});
export type ApplicationRow = z.infer<typeof applicationRowSchema>;

/**
 * `GET /api/applications` (`?archivees=1`: the Archived Applications too): Mes candidatures' card, latest saved first,
 * how many are à traiter and how many Archived Applications are left out.
 */
export const applicationsResponseSchema = z.object({
  applications: z.array(applicationRowSchema),
  toHandle: z.number().int().min(0),
  archivedHidden: z.number().int().min(0),
});
export type ApplicationsResponse = z.infer<typeof applicationsResponseSchema>;

/** One Interview of an Application, a Cancelled one included (struck through, with its date of cancellation). */
export const interviewSchema = z.object({
  id: z.string(),
  scheduledAt: instant,
  durationMinutes: z.number().int().positive().nullable(),
  format: z.enum(INTERVIEW_FORMATS).nullable(),
  place: z.string(),
  note: z.string(),
  cancelledAt: instant.nullable(),
  reschedules: z.array(rescheduleSchema),
});
export type InterviewRead = z.infer<typeof interviewSchema>;

/**
 * A Job Offer as a card names it: the full one is `GET /api/job-offers/:id`. `employerDomain`: its employer's Official
 * domain, for its Entity Logo beside its name (ADR-0126, #1263); added without a new API Version: none from a web app built before.
 */
export const jobOfferLineSchema = z.object({
  id: z.string(),
  title: z.string(),
  employer: z.string().nullable(),
  employerDomain: z.string().nullable().default(null),
  location: z.string().nullable(),
  url: z.string().nullable(),
  postedAt: instant.nullable(),
  expiredAt: instant.nullable(),
});
export type JobOfferLine = z.infer<typeof jobOfferLineSchema>;

/** `GET /api/applications/:id`: one of the Candidate's Applications with its Interviews, oldest first. 404 for anyone else's. */
export const applicationResponseSchema = z.object({
  id: z.string(),
  status: z.enum(APPLICATION_STATUSES),
  statusChangedAt: instant,
  createdAt: instant,
  jobOffer: jobOfferLineSchema,
  profile: named,
  matchScore,
  matchScoreCompared,
  reportedUnavailableAt: instant.nullable(),
  interviews: z.array(interviewSchema),
});
export type ApplicationResponse = z.infer<typeof applicationResponseSchema>;

// --- Recherches d'offres -----------------------------------------------------------------------------------------

export const JOB_SEARCH_STATUSES = ["searching", "done", "failed", "stopped"] as const;
export const JOB_SEARCH_FAILURES = ["timeout", "queue_unavailable", "profile_unavailable", "unavailable", "discovery_failed", "other"] as const;

/** One Job Search on Recherches d'offres' card: how many Job Offers it shows, and whether its outcome is unseen (à traiter). */
export const jobSearchLineSchema = z.object({
  id: z.string(),
  status: z.enum(JOB_SEARCH_STATUSES),
  startedAt: instant,
  found: z.number().int().min(0),
  unseen: z.boolean(),
});
export type JobSearchLine = z.infer<typeof jobSearchLineSchema>;

/** `GET /api/job-searches`: each active Profile (an Archived Profile left out), in their order, with its Job Searches, most recent first. */
export const jobSearchesResponseSchema = z.object({
  profiles: z.array(z.object({ profile: named, searches: z.array(jobSearchLineSchema) })),
  unseen: z.number().int().min(0),
});
export type JobSearchesResponse = z.infer<typeof jobSearchesResponseSchema>;

/**
 * Where the Candidate stands with a Job Offer found for a Profile: « Suivie » (`kept`: saved as an Application, with any
 * Profile), « Écartée » (`dismissed`: écartée from their Offer box, #816), or null while they have not decided.
 */
export const JOB_OFFER_DECISIONS = ["kept", "dismissed"] as const;

const criterionStatus = z.enum(["match", "partial", "mismatch", "unknown"]);

/**
 * Why a Job Offer has its Match Score (« Pourquoi 86 ? »), criterion by criterion: what the Job Offer says and what is
 * wanted, null where unknown. `matchScoreOfDetail` gives it back as a MatchScore, for `matchScoreReasons` to word it.
 */
export const matchScoreDetailSchema = z.object({
  skills: z.object({ status: criterionStatus, covered: z.array(z.string()), missing: z.array(z.string()) }),
  seniority: z.object({ status: criterionStatus, cvYears: z.number().nullable(), requiredYears: z.number().nullable() }),
  location: z.object({ status: criterionStatus, offer: z.string().nullable(), wanted: z.array(z.string()) }),
  salary: z.object({ status: criterionStatus, offerMin: z.number().nullable(), offerMax: z.number().nullable(), wanted: z.number().nullable() }),
  contractType: z.object({ status: criterionStatus, offer: z.enum(CONTRACT_TYPES).nullable(), wanted: z.array(z.enum(CONTRACT_TYPES)) }),
});
export type MatchScoreDetail = z.infer<typeof matchScoreDetailSchema>;

const asList = <T>(wanted: T[] | T | undefined): T[] => (wanted === undefined ? [] : Array.isArray(wanted) ? wanted : [wanted]);
const defined = <T>(value: T | null): T | undefined => value ?? undefined;

/** A Match Score's breakdown as a read gives it. */
export function matchScoreDetail({ breakdown }: Pick<MatchScore, "breakdown">): MatchScoreDetail {
  const { skills, seniority, location, salary, contractType } = breakdown;
  return {
    skills: { status: skills.status, covered: skills.covered, missing: skills.missing },
    seniority: { status: seniority.status, cvYears: seniority.cvYears ?? null, requiredYears: seniority.requiredYears ?? null },
    location: { status: location.status, offer: location.offer ?? null, wanted: asList(location.wanted) },
    salary: { status: salary.status, offerMin: salary.offer?.min ?? null, offerMax: salary.offer?.max ?? null, wanted: salary.wanted ?? null },
    contractType: { status: contractType.status, offer: contractType.offer ?? null, wanted: asList(contractType.wanted) },
  };
}

/** A read's Match Score (its figure, null when not computable, and its detail) as a MatchScore, to word it. */
export function matchScoreOfDetail(figure: number | null, detail: MatchScoreDetail): MatchScore {
  const { skills, seniority, location, salary, contractType } = detail;
  const offer = salary.offerMin === null && salary.offerMax === null ? undefined : { min: defined(salary.offerMin), max: defined(salary.offerMax) };
  return {
    score: figure ?? 0,
    breakdown: {
      skills,
      seniority: { status: seniority.status, cvYears: defined(seniority.cvYears), requiredYears: defined(seniority.requiredYears) },
      location: { status: location.status, offer: defined(location.offer), wanted: location.wanted },
      salary: { status: salary.status, offer, wanted: defined(salary.wanted) },
      contractType: { status: contractType.status, offer: defined(contractType.offer), wanted: contractType.wanted },
    },
  };
}

/**
 * One Job Offer a Job Search or a Job Digest found, with its Match Score and the Candidate's decision. Its Job Offer
 * comes with what the Work Pane shows (#692): its contract type, its Job Offer Summary and its full text (`content`),
 * so it opens with no network; its Match Score with why (`matchScoreDetail`).
 */
export const foundJobOfferSchema = z.object({
  jobOffer: jobOfferLineSchema.extend({ contractType: z.enum(CONTRACT_TYPES).nullable(), summary: z.string().nullable(), content: z.string() }),
  matchScore,
  matchScoreDetail: matchScoreDetailSchema,
  decision: z.enum(JOB_OFFER_DECISIONS).nullable(),
  /** The Candidate's Application for it, when they kept it. */
  applicationId: z.string().nullable(),
});
export type FoundJobOffer = z.infer<typeof foundJobOfferSchema>;

/** `GET /api/job-searches/:id`: one of the Candidate's Job Searches and its Job Offers, best Match Score first (Expired ones left out). */
export const jobSearchResponseSchema = z.object({
  id: z.string(),
  profile: named,
  status: z.enum(JOB_SEARCH_STATUSES),
  failure: z.enum(JOB_SEARCH_FAILURES).nullable(),
  startedAt: instant,
  jobOffers: z.array(foundJobOfferSchema),
});
export type JobSearchResponse = z.infer<typeof jobSearchResponseSchema>;

// --- Offres à traiter (the Offer box, ADR-0090) ------------------------------------------------------------------

/**
 * Where an Arrival came from, its chip: « Recherche » (a Job Search), « Job Digest », « Email » (Email intake), « Lien du
 * coach » (a Job Offer link), « Extension » (a Capture followed from the Side Panel) and « Partage » (a Share capture,
 * once followed). The last two bring a Job Offer only once followed: its entry is made already « Suivie » (#819).
 */
export const ARRIVAL_SOURCES = ["job_search", "job_digest", "email", "job_offer_link", "extension", "share"] as const;
export type ArrivalSource = (typeof ARRIVAL_SOURCES)[number];

/**
 * Where an Offer box entry stands: à traiter, « Plus tard » (#817: out of sight until its Monday, still à traiter and
 * counted), « Suivie » (its Application exists, whichever page made it), « Écartée » (#816, with its Dismissal reason, if
 * given) or « Expirée sans décision » (#817: still undecided when its Posting date, or its first Arrival when that is
 * unknown, passed 30 days; out of the count, « Écarter » still possible).
 */
export const OFFER_BOX_ENTRY_STATES = ["to_handle", "later", "followed", "dismissed", "expired"] as const;
export type OfferBoxEntryState = (typeof OFFER_BOX_ENTRY_STATES)[number];

/** The Dismissal reasons « Écarter » offers (#816): « Pas pour moi », « Salaire », « Lieu », « Contrat », « Déjà postulé ailleurs ». */
export const DISMISSAL_REASONS = ["not_for_me", "salary", "location", "contract", "applied_elsewhere"] as const;
export type DismissalReason = (typeof DISMISSAL_REASONS)[number];

/**
 * One Offer box entry: its Job Offer, its Profile (null: « Non classée »), the Profile its Match Score is against and
 * « Suivre » saves it with (`scoredWith`: the entry's, or for a « Non classée » one the active Profile it matches best;
 * null when the Candidate has no active Profile), its first Arrival (`arrivalDay`, in French time) and every Arrival
 * source with the date it first came by, oldest first; where it stands, its Application once « Suivie », and its
 * Dismissal reason (null: « Écarter sans motif ») and when, once « Écartée ». `laterUntil`: the Monday 00:00 Paris time
 * « Plus tard » put it out of sight until, while it is « Plus tard » and once it came back à traiter (null otherwise).
 */
export const offerBoxEntrySchema = z.object({
  id: z.string(),
  // `site`: the site its address is on, as the Job Offer's page names it in « Voir l'offre sur <site> » (#1295): the name
  // its page gave, else its address's host; null with no address of its own (a Private Job Offer, a pasted text).
  // `jobBoardAlias`: found by an Employer lookup (ADR-0136, #1316), the job board's link of the alert it came from, and
  // whether it was found at its employer's or the recruiter's; null otherwise, and from a web app built before.
  jobOffer: jobOfferLineSchema.extend({
    contractType: z.enum(CONTRACT_TYPES).nullable(),
    site: z.string().nullable().default(null),
    jobBoardAlias: z.object({ url: z.string(), foundBy: z.enum(EMPLOYER_LOOKUP_FINDERS) }).nullable().default(null),
  }),
  // The other Job Offers « même poste » on the card (#1385), published on other sites, the first arrived first: each one's
  // address and site, for its « Voir l'offre sur <site> » (those without an address of their own left out). Its
  // `matchScore` is its best copy's. None from a web app built before.
  copies: z.array(z.object({ id: z.string(), url: z.string(), site: z.string() })).default([]),
  profile: named.nullable(),
  scoredWith: named.nullable(),
  matchScore,
  matchScoreCompared,
  firstArrivalAt: instant,
  arrivalDay: day,
  sources: z.array(z.object({ source: z.enum(ARRIVAL_SOURCES), at: instant })),
  state: z.enum(OFFER_BOX_ENTRY_STATES),
  applicationId: z.string().nullable(),
  followedAt: instant.nullable(),
  dismissalReason: z.enum(DISMISSAL_REASONS).nullable(),
  dismissedAt: instant.nullable(),
  laterUntil: instant.nullable(),
});
export type OfferBoxEntryRead = z.infer<typeof offerBoxEntrySchema>;

/**
 * One « À capturer » entry (ADR-0124, #1232): a link of one of the Candidate's Received offer emails that made no Job
 * Offer (a Forbidden site, or a public source that could not be read). Its link's title, the link « Ouvrir pour
 * capturer » opens (through the Exit Page on the web), the sender's domain, the company its email named for the offer
 * (`employer`: its employer, else who publishes it; null when it named none, #1257) and when its email was read (its first
 * Arrival, `arrivalDay` in French time), its source « Email »; no Profile (« Non classée »), no Match Score (« Peu
 * adaptées »). À traiter, « Plus tard », « Écartée » or « Expirée sans décision » (30 days after its email was read); never
 * « Suivie »: once the Job Offer of its link is followed, the entry is that Job Offer's, in `entries`.
 */
export const offerBoxToCaptureSchema = z.object({
  id: z.string(),
  kind: z.literal("to_capture"),
  title: z.string(),
  link: z.string(),
  senderDomain: z.string(),
  /** Added by #1257 without a new API Version: none from a web app built before. */
  employer: z.string().nullable().default(null),
  firstArrivalAt: instant,
  arrivalDay: day,
  sources: z.array(z.object({ source: z.enum(ARRIVAL_SOURCES), at: instant })),
  state: z.enum(["to_handle", "later", "dismissed", "expired"]),
  dismissalReason: z.enum(DISMISSAL_REASONS).nullable(),
  dismissedAt: instant.nullable(),
  laterUntil: instant.nullable(),
});
export type OfferBoxToCaptureRead = z.infer<typeof offerBoxToCaptureSchema>;

/**
 * `GET /api/offer-box`: the Candidate's Offer box (« Boîte de réception »), the most recent first Arrival first (those
 * écartées more than 30 days ago left out): the Job Offers' entries, then the « À capturer » links' (ADR-0124), with how
 * many entries are à traiter (« Plus tard » and « À capturer » included, « Expirées sans décision » not) and today's day
 * in French time, which
 * « Aujourd'hui » and the posting ages are read against. `offerBoxView` (`@jobhub/shared`) lays it out as the web and the app show it.
 */
export const offerBoxResponseSchema = z.object({
  today: day,
  toHandle: z.number().int().min(0),
  entries: z.array(offerBoxEntrySchema),
  /** The « À capturer » entries (#1232), apart so that an app built before reads `entries` as it did; none from a web app before. */
  toCapture: z.array(offerBoxToCaptureSchema).default([]),
});
export type OfferBoxResponse = z.infer<typeof offerBoxResponseSchema>;

/**
 * `GET /api/offer-box/job-offers/:jobOfferId`: the Candidate's Offer box entry of one Job Offer, as the Offer box gives
 * its entries, however long ago it was écartée (#895): what the Work Pane of a Job Offer a Job Search or a Job Digest
 * found says was decided, with « Revenir sur ce choix ». 404 when the Candidate has no entry of it.
 */
export const offerBoxEntryOfResponseSchema = offerBoxEntrySchema;
export type OfferBoxEntryOfResponse = OfferBoxEntryRead;

/**
 * `GET /api/offer-box/count`: how many of the Candidate's Offer box entries are à traiter now (#818), « Plus tard »
 * included, « Expirées sans décision » not: the « N » of the app's « Recherches d'offres » and its icon's badge, read
 * without the entries.
 */
export const offersToHandleResponseSchema = z.object({ toHandle: z.number().int().min(0) });
export type OffersToHandleResponse = z.infer<typeof offersToHandleResponseSchema>;

/**
 * `GET /api/offer-box/:id`: one Offer box entry's Job Offer as its Work Pane shows it in the app (#692), as a Job
 * Search's: its full text, its Job Offer Summary and why it has its Match Score, against the Profile « Suivre » saves it
 * with (the entry's `scoredWith`). Read when the entry opens, so the Offer box's own read stays light.
 * 404 when the entry is not the Candidate's, or when it has no Profile to be scored against (no active Profile).
 */
export const offerBoxOfferResponseSchema = z.object({ profile: named, found: foundJobOfferSchema });
export type OfferBoxOfferResponse = z.infer<typeof offerBoxOfferResponseSchema>;

// --- Job Digests -------------------------------------------------------------------------------------------------

/**
 * `GET /api/job-digests`: each active Profile, in their order, how often its Job Digest is sent (`frequency`: "none"
 * when it is not; `chosenFrequency`: what the Candidate picked, null while not opted in; `planFrequency`: the most their
 * Plan allows), then every Job Digest sent for it, newest first, with how many Job Offers it lists.
 */
export const jobDigestsResponseSchema = z.object({
  profiles: z.array(
    z.object({
      profile: named,
      frequency: z.enum(JOB_DIGEST_FREQUENCIES),
      chosenFrequency: z.enum(JOB_DIGEST_FREQUENCIES).nullable(),
      planFrequency: z.enum(JOB_DIGEST_FREQUENCIES),
      digests: z.array(z.object({ id: z.string(), sentAt: instant, count: z.number().int().min(0) })),
    }),
  ),
});
export type JobDigestsResponse = z.infer<typeof jobDigestsResponseSchema>;

/** `GET /api/job-digests/:id`: one of the Candidate's Job Digests sent and its Job Offers, best Match Score first. 404 for anyone else's. */
export const jobDigestResponseSchema = z.object({
  id: z.string(),
  profile: named,
  sentAt: instant,
  jobOffers: z.array(foundJobOfferSchema),
});
export type JobDigestResponse = z.infer<typeof jobDigestResponseSchema>;

export const coachingMeetingSchema = z.union([
  z.object({ kind:z.literal("video"),target:z.string(),confirmed:z.boolean() }),
  z.object({ kind:z.literal("phone"),target:z.string(),direction:z.enum(["candidate_calls","coach_calls"]) }),
]);
// --- Agenda ------------------------------------------------------------------------------------------------------

/** An Interview as the Agenda shows it: it leads to its Application's Interviews Section. */
export const interviewAgendaItemSchema = z.object({
  kind: z.literal("interview"),
  id: z.string(),
  applicationId: z.string(),
  jobTitle: z.string(),
  employer: z.string().nullable(),
  /** Its employer's Official domain, for its Entity Logo (ADR-0126, #1265); added without a new API Version: none from a web app built before. */
  employerDomain: z.string().nullable().default(null),
  scheduledAt: instant,
  durationMinutes: z.number().int().positive().nullable(),
  format: z.enum(INTERVIEW_FORMATS).nullable(),
  place: z.string(),
  note: z.string().nullable(),
  cancelledAt: instant.nullable(),
  reschedules: z.array(rescheduleSchema),
});
export type InterviewAgendaItemRead = z.infer<typeof interviewAgendaItemSchema>;

/** A dated Coaching Session as the Agenda shows it: it leads to its Human Coach. `changedBy` "coach": « modifié par le coach ». */
export const coachingSessionAgendaItemSchema = z.object({
  meeting: coachingMeetingSchema.nullable().optional(),
  timeZone: z.string().optional(),
  kind: z.literal("coachingSession"),
  id: z.string(),
  coach: named,
  scheduledAt: instant,
  durationMinutes: z.number().int().positive().nullable(),
  videoLink: z.string().nullable(),
  note: z.string().nullable(),
  changedBy: z.enum(["candidate", "coach", "cal_com"]),
  reschedules: z.array(rescheduleSchema),
});
export type CoachingSessionAgendaItemRead = z.infer<typeof coachingSessionAgendaItemSchema>;

export const agendaItemSchema = z.discriminatedUnion("kind", [interviewAgendaItemSchema, coachingSessionAgendaItemSchema]);
export type AgendaItemRead = z.infer<typeof agendaItemSchema>;

/** A paid Coaching Session with no date yet, with its Human Coach's booking link. */
export const unscheduledCoachingSessionSchema = z.object({
  id: z.string(),
  coach: named.extend({ bookingUrl: z.string() }),
  paidAt: instant,
  reschedules: z.array(rescheduleSchema),
});
export type UnscheduledCoachingSessionRead = z.infer<typeof unscheduledCoachingSessionSchema>;

/**
 * `GET /api/agenda` (`?periode=passes`: the past ones instead): « À planifier » first (the Unscheduled Coaching
 * Sessions, oldest paid first), then the Agenda Items by day in French time: upcoming from the start of today, oldest
 * first; past, newest first.
 */
export const agendaResponseSchema = z.object({
  toSchedule: z.array(unscheduledCoachingSessionSchema),
  days: z.array(z.object({ day, items: z.array(agendaItemSchema) })),
});
export type AgendaResponse = z.infer<typeof agendaResponseSchema>;

// --- Mes coachs humains ------------------------------------------------------------------------------------------

/**
 * `GET /api/coaching`: the Human Coaches to book (`accessGranted`: the Candidate granted them Coach Access), the
 * Candidate's Coaching Sessions (`scheduledAt` null: to schedule on the Human Coach's booking page; `withdrawable`: still
 * in its Withdrawal period and not held under the Immediate Performance Request, so « Renoncer au contrat ici » leads to
 * its Withdrawal form), and the price of a Coaching Session for them, in the currency's smallest unit (`amount` below
 * `regularAmount` with their Plan's discount; null when it cannot be read). Never a Human Coach's email.
 */
export const coachingResponseSchema = z.object({
  cancellationPath: z.literal("/coachs/annulations").optional(),
  timeZone: z.string().optional(),
  coaches: z.array(named.extend({ bio: z.string(), accessGranted: z.boolean(),association:named.optional(),profile:publicCoachPageSchema.optional(), seller:coachingSellerSchema.optional(), offer:z.object({durationMinutes:z.number(),amount:z.number(),currency:z.string()}).nullable().optional(),
    }),
  ),
  sessions: z.array(
    z.object({
      id: z.string(),
      coach: named.extend({ bookingUrl: z.string() }),
      meeting: coachingMeetingSchema.nullable().optional(),
      bookingPath:z.string().regex(/^\/coachs\/seances\/[0-9a-f-]+\/reserver$/i).optional(),
      paidAt: instant,
      scheduledAt: instant.nullable(),
      durationMinutes: z.number().int().positive().nullable(),
      videoLink: z.string().nullable(),
      note: z.string().nullable(),
      changedBy: z.enum(["candidate", "coach", "cal_com"]).nullable(),
      reschedules: z.array(rescheduleSchema),
      withdrawable: z.boolean(),
    }),
  ),
  price: z.object({ amount: z.number().int().min(0), regularAmount: z.number().int().min(0), currency: z.string() }).nullable(),
});
export type CoachingResponse = z.infer<typeof coachingResponseSchema>;

/**
 * `GET /api/coaching/order?coach=<id>`: the Order page of a Coaching Session as the app shows it before Stripe Checkout
 * (#694, ADR-0074): the Human Coach, the Candidate's Coaching Session Price all taxes included (null when Stripe cannot
 * tell it), and the CGV version to accept, with its permanent address on the web app (null while none is in effect).
 * 404 when the Human Coach cannot be booked. `POST /api/coaching/order` places it.
 */
export const coachingOrderResponseSchema = z.object({
  seller:coachingSellerSchema.optional(),
  durationMinutes:z.number().optional(),
  coach: named,
  price: z.object({ amount: z.number().int().min(0), currency: z.string() }).nullable(),
  cgv: z.object({ version: day, url: z.string() }).nullable(),
});
export type CoachingOrderResponse = z.infer<typeof coachingOrderResponseSchema>;

// --- Profiles ----------------------------------------------------------------------------------------------------

/** `GET /api/profiles`: the Candidate's active Profiles (an Archived Profile left out), oldest first. */
export const profilesResponseSchema = z.array(named);
export type ProfilesResponse = z.infer<typeof profilesResponseSchema>;

const searchCriteriaSchema = z.object({
  targetRole: z.string(),
  locations: z.array(z.string()),
  minSalary: z.number().optional(),
  contractTypes: z.array(z.enum(CONTRACT_TYPES)),
  remoteWorkOptions: z.array(z.enum(REMOTE_WORK_OPTIONS)),
  sectors: z.array(z.string()),
  subsectors: z.array(z.string()),
  domains: z.array(z.string()),
}) satisfies z.ZodType<SearchCriteria>;

const masterCvContentSchema = z.object({
  fullName: z.string(),
  headline: z.string(),
  email: z.string(),
  phone: z.string(),
  location: z.string(),
  summary: z.string(),
  experience: z.array(z.object({ title: z.string(), employer: z.string(), location: z.string(), period: z.string(), description: z.string() })),
  education: z.array(z.object({ degree: z.string(), institution: z.string(), year: z.string() })),
  skills: z.array(z.string()),
  languages: z.array(z.object({ name: z.string(), level: z.string() })),
  photo: z.boolean().optional(),
}) satisfies z.ZodType<MasterCvContent>;

/**
 * `GET /api/profiles/:id`: one of the Candidate's Profiles to read, an archived one included (it says so): its Search
 * Criteria, its current Master CV (its headline is its positioning) and its ATS Score's figure (null before the first).
 */
export const profileResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  archived: z.boolean(),
  searchCriteria: searchCriteriaSchema,
  masterCv: z.object({ version: z.number().int().positive(), content: masterCvContentSchema }),
  atsScore: z.number().int().min(0).max(100).nullable(),
});
export type ProfileResponse = z.infer<typeof profileResponseSchema>;

// --- Tailored Documents ------------------------------------------------------------------------------------------

export const TAILORED_DOCUMENT_KINDS = ["tailored_cv", "cover_letter", "outreach_message"] as const;

/**
 * `GET /api/applications/:id/documents`: the Application's Tailored Documents the Candidate has (the saved Tailored CV,
 * the Cover Letter, the Outreach Message), each in its language, with when it last changed and the addresses to download
 * it (`downloads`: as a PDF, the form a phone shows, and as Word; null for one that is not a file, the Outreach Message).
 * `message`: the words of the one that is not a file, the Outreach Message, its subject (empty when it has none) and its
 * text, for the app to show and share as they are; null for a file.
 */
export const tailoredDocumentsResponseSchema = z.object({
  documentLanguage: z.enum(DOCUMENT_LANGUAGES),
  documents: z.array(
    z.object({
      kind: z.enum(TAILORED_DOCUMENT_KINDS),
      language: z.enum(DOCUMENT_LANGUAGES),
      updatedAt: instant,
      downloads: z.object({ pdf: z.string(), docx: z.string() }).nullable(),
      message: z.object({ subject: z.string(), text: z.string() }).nullable(),
    }),
  ),
});
export type TailoredDocumentsResponse = z.infer<typeof tailoredDocumentsResponseSchema>;

// --- Company Dossier and Enriched Contacts -----------------------------------------------------------------------

/** Job titles to look for at an employer, never a person: the Company Dossier's Suggested Contact Roles. */
export const SUGGESTED_CONTACT_ROLES = ["hiring_manager", "talent_acquisition", "hr_director", "hr_manager", "chief_executive"] as const;
export type SuggestedContactRole = (typeof SUGGESTED_CONTACT_ROLES)[number];

/** The contact-data providers an Enriched Contact can come from (ADR-0015). */
export const CONTACT_PROVIDERS = ["lusha", "kaspr", "apollo"] as const;
export type ContactProviderId = (typeof CONTACT_PROVIDERS)[number];

/** One of the employer's Company News: its title, outlet, day of publication and link, never its text. */
const companyNewsSchema = z.object({ title: z.string(), outlet: z.string(), publishedAt: day, url: z.string() });

const dossierBase = {
  /** The employer's name the dossier was built for. */
  employer: z.string(),
  builtAt: instant,
  suggestedContactRoles: z.array(z.enum(SUGGESTED_CONTACT_ROLES)),
  /** Newest first; `newsSearched` false for a dossier built before Company News. */
  news: z.array(companyNewsSchema),
  newsSearched: z.boolean(),
};

/**
 * A Company Dossier as built: from the French company register (official: the registered identity, its executives by
 * role only, its financials newest year first), or from web sources (less reliable, with the pages its facts come
 * from). No person is named.
 */
export const companyDossierSchema = z.discriminatedUnion("source", [
  z.object({
    ...dossierBase,
    source: z.literal("french_register"),
    reliability: z.literal("official"),
    siren: z.string(),
    name: z.string(),
    legalForm: z.string().nullable(),
    activity: z.string().nullable(),
    address: z.string().nullable(),
    headcount: z.object({ min: z.number(), max: z.number().nullable() }).nullable(),
    financials: z.array(z.object({ year: z.number().int(), revenue: z.number().nullable(), netIncome: z.number().nullable() })),
    executiveRoles: z.array(z.string()),
  }),
  z.object({
    ...dossierBase,
    source: z.literal("web"),
    reliability: z.literal("less_reliable"),
    country: z.string().nullable(),
    address: z.string().nullable(),
    industry: z.string().nullable(),
    headcount: z.string().nullable(),
    revenue: z.string().nullable(),
    website: z.string().nullable(),
    sources: z.array(z.string()),
  }),
]);
export type CompanyDossierRead = z.infer<typeof companyDossierSchema>;

/**
 * `GET /api/applications/:id/company-dossier`: the Application's Company Dossier as last built; before it is built,
 * whether it is being built (`building`), its employer is still to be named (`employer_unknown`) or a Presumed
 * Employer confirmed (`awaiting_confirmation`, a recruiting agency's posting).
 */
export const companyDossierResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("not_built") }),
  /** Its company's dossier is being built (for another Candidate, say): « Recherche en cours », nothing to build (ADR-0122). */
  z.object({ status: z.literal("building") }),
  z.object({ status: z.literal("employer_unknown") }),
  z.object({ status: z.literal("awaiting_confirmation"), presumedEmployer: z.string().nullable(), presumedEmployerDescription: z.string().nullable(), agency: z.string().nullable(),
  }),
  /** `domain`: its company's Official domain, for its Entity Logo (ADR-0126, #1263); added without a new API Version: none from a web app built before. */
  z.object({ status: z.literal("built"), dossier: companyDossierSchema, domain: z.string().nullable().default(null) }),
]);
export type CompanyDossierResponse = z.infer<typeof companyDossierResponseSchema>;

/**
 * `GET /api/applications/:id/enriched-contacts`: whether a contact-data provider is on (`enabled`) and can find people
 * by job title (`searchable`), the people found at the employer (not revealed: a name and a position), and the
 * Enriched Contacts the Candidate reached, with their work emails and phones and where and when those were obtained.
 * Kept by company (ADR-0122): the same at every Application to that employer, and at its Target Company.
 */
export const enrichedContactsResponseSchema = z.object({
  enabled: z.boolean(),
  searchable: z.boolean(),
  /** Contacts are shared between Candidates (SHARED_ENRICHED_CONTACTS, ADR-0122). */
  shared: z.boolean(),
  /** A search of the company's contacts runs (« Recherche en cours »). */
  searching: z.boolean(),
  /** `showable`: revealed by another Candidate and fresh, « Afficher » shows them for free (contacts shared). */
  found: z.array(z.object({ id: z.string(), name: z.string(), jobTitle: z.string().nullable(), showable: z.boolean() })),
  contacts: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      jobTitle: z.string().nullable(),
      emails: z.array(z.string()),
      phones: z.array(z.string()),
      /** When the Candidate revealed or showed them; `outdated`, obtained more than 180 days ago (« Mettre à jour »). */
      reachedAt: instant,
      outdated: z.boolean(),
      /** The Candidate's own private note on them, or null: never another Candidate's. */
      note: z.string().nullable(),
      source: z.object({ provider: z.enum(CONTACT_PROVIDERS), retrievedAt: instant }),
    }),
  ),
});
export type EnrichedContactsResponse = z.infer<typeof enrichedContactsResponseSchema>;

// --- Coach Conversations -----------------------------------------------------------------------------------------

/** What a Coach Conversation is about (ADR-0070): one of the Candidate's objects, or a Sidebar menu; null for a Free conversation. */
const subjectSchema = z.object({ kind: z.enum(["application", "profile", "job_search", "job_digest", "coaching_session", "menu"]), id: z.string(), name: z.string(),
});

export const coachConversationSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  subject: subjectSchema.nullable(),
  profile: named.nullable(),
  lastMessageAt: instant,
});

/** `GET /api/coach/conversations` (`?free=1`: the drawer's list, the Free conversations and a retired menu's, ADR-0124): most recently active first. */
export const coachConversationsResponseSchema = z.object({ conversations: z.array(coachConversationSummarySchema) });
export type CoachConversationsResponse = z.infer<typeof coachConversationsResponseSchema>;

/** A Coach proposal's Action Card under a reply (#715): what changes on which object, and how it was decided. */
export const coachProposalCardSchema = z.object({
  id: z.string(),
  status: z.enum(["pending", "accepted", "dismissed", "undone"]),
  change: z.object({
    // The Coach Memory (#719) has no page: its `href` is empty.
    // `employer`: an Application's or a Job Offer's employer with its Official domain, for its Entity Logo (ADR-0126, #1265).
    target: z.object({ kind: z.enum(["profile", "application", "job_offer", "job_search", "job_digest", "agenda", "coach_memory"]), id: z.string(), name: z.string(), href: z.string(),
      employer: z.object({ name: z.string(), domain: z.string().nullable() }).optional(),
    }),
    what: z.string(),
    before: z.string(),
    after: z.string(),
    /** What else applying it changes on the same object (#718: an Interview added moves its Application to « Entretien »). */
    also: z.array(z.object({ what: z.string(), before: z.string(), after: z.string() })).optional(),
    value: z.record(z.string(), z.string()),
    fields: z.array(
      z.object({
        name: z.string(),
        label: z.string(),
        type: z.enum(["select", "text", "textarea", "datetime", "number"]),
        options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
      }),
    ),
    quota: z.object({ label: z.string(), prompt: z.any().optional() }).optional(),
    /** A Master CV change (#719, ADR-0006): its changes, reviewed one by one, and the edits they come from. */
    review: z
      .object({
        changes: z.array(
          z.object({
            id: z.string(),
            section: z.enum(["headline", "summary", "experience", "education", "skills", "languages"]),
            kind: z.enum(["rephrased", "reordered", "cut", "added"]),
            item: z.string().optional(),
            master: z.string().optional(),
            tailored: z.string().optional(),
            fromOffer: z.array(z.string()).optional(),
          }),
        ),
        edits: z.array(z.record(z.string(), z.unknown())),
      })
      .optional(),
  }),
  edited: z.record(z.string(), z.string()).optional(),
  /** A reviewed proposal's accepted changes (#719). */
  accepted: z.array(z.string()).optional(),
  decidedAt: instant.optional(),
  undoneAt: instant.optional(),
  undoable: z.boolean(),
});

/** What an AI Coach reply sent in all its AI calls (ReplyCost, #790, #805): tokens only, never euros nor the Tools' names. */
export const replyCostSchema = z.object({
  calls: z.number().int().min(0),
  turns: z.number().int().min(0),
  rounds: z.number().int().min(0),
  inputTokens: z.number().int().min(0),
  cachedInputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
});

/**
 * A Typed redirect (ADR-0114): where the Candidate does themselves what no Coach Action does, shown under the AI Coach's
 * reply as a link « page › section › object ». Built by the server from its routes, never by the AI model.
 */
export const typedRedirectSchema = z.object({
  page: z.string().min(1).max(200),
  /** The page's Section, when the object is in one. */
  section: z.string().max(200).nullable(),
  object: z.string().min(1).max(200),
  // One of Jobbbox's own pages: a path, never another site (not « //… »).
  href: z.string().regex(/^\/(?![/\\])/).max(500),
});
export type TypedRedirect = z.infer<typeof typedRedirectSchema>;

/** One message of a Coach Conversation, as the web shows it. */
export const coachMessageSchema = z.object({
  humanCoach: z.object({ id:z.string(),name:z.string(),photoUrl:z.string().nullable() }).optional(),
  from: z.enum(["candidate", "coach", "cal_com"]),
  text: z.string(),
  provenance: provenanceSchema.nullable().optional(),
  at: instant.optional(),
  blocked: z.literal(true).optional(),
  /** `employerDomain`: its employer's Official domain, for its Entity Logo (ADR-0126, #1265); absent from a web app built before. */
  jobOffer: z.object({ id: z.string(), title: z.string(), employer: z.string().optional(), employerDomain: z.string().nullable().optional(), followed: z.boolean() }).optional(),
  cards: z.array(coachProposalCardSchema).optional(),
  /** What its Coach Actions saw, named by page as the objects are now (#788): « Le coach a consulté… ». */
  seenNames: z.record(z.string(), z.string().max(80)).optional(),
  /** On an AI Coach reply: what it sent in all its AI calls (#805), null for one saved before #791. */
  sent: replyCostSchema.nullable().optional(),
  /** On an AI Coach reply: its Typed redirect (ADR-0114), shown under it as a link, as it came and once reopened. */
  redirect: typedRedirectSchema.optional(),
});

/** A Coach Conversation with its messages and its Context bar's figures. */
export const coachConversationSchema = coachConversationSummarySchema.extend({
  aiDisclosure: z.boolean(),
  messages: z.array(coachMessageSchema),
  context: z.object({
    messages: z.number().int().min(0),
    tokens: z.number().int().min(0),
    /** The Coach context limits of the Candidate's Plan (ADR-0078); null is unlimited. */
    limits: z.object({ coachContextMessages: z.number().int().min(0).nullable(), coachContextTokens: z.number().int().min(0).nullable() }).optional(),
    /** The latest reply's estimate by category, null when none was kept. */
    split: z.object({ messages: z.number().int().min(0), instructions: z.number().int().min(0), profile: z.number().int().min(0), advice: z.number().int().min(0), sources: z.number().int().min(0),
      }).nullable().optional(),
    /** Once nearly full, the next offered Plan whose Coach context limits allow more (#732); null when none does or below 80 %. */
    upgrade: z.object({ plan: z.string(), name: z.object({ fr: z.string(), en: z.string() }) }).nullable().optional(),
    /** What the latest reply sent in all its AI calls (#790), never the bar's figure; null for a reply saved before. */
    reply: replyCostSchema.nullable().optional(),
  }),
});
export type CoachConversationRead = z.infer<typeof coachConversationSchema>;

/**
 * `GET /api/coach/conversations?kind=…&id=…`: the conversation of a Subject with its messages, or null until its first
 * message; `GET /api/coach/conversations/:id`: one conversation.
 */
export const coachConversationResponseSchema = z.object({ conversation: coachConversationSchema.nullable() });
export type CoachConversationResponse = z.infer<typeof coachConversationResponseSchema>;

export * from "./legal-steps";
export * from "./coach-space";
export * from "./getting-started";
