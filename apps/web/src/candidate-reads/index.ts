import type {PublicCoachPage} from "@jobhub/shared/coaching-profiles";
import type {CoachingSale} from "@jobhub/shared/coaching-offers";
import type { Meeting } from "@jobhub/shared/coaching-meeting";
/**
 * The Candidate's reads over HTTP (ADR-0076, #684): what the GETs of the `/api/*` routes answer the Jobbbox app, the
 * menus' cards and the objects they lead to, each in its type from `@jobhub/shared/reads`.
 *
 * One deep module in front of the modules the pages already read: `createCandidateReads(deps)` gives one read per
 * GET, each calling the same module functions, and the same pure menus and Sections (applicationsMenu, jobSearchesMenu,
 * jobDigestsSection), as the page it mirrors, then writing the answer as JSON: instants as ISO strings, absent values as
 * null. No query of its own: a rule a page applies (an Archived Profile left out of a card, the Match Score shown only
 * when computable) is the module's or the menu's, so the page and the app cannot disagree.
 *
 * Every read is scoped to the Candidate, as the modules are: one that names another Candidate's object gives null,
 * which the route answers 404. A session pending its second step never reaches it: the proxy answers it 401
 * `second_step_required` (ADR-0075), and getCurrentCandidate gives no Candidate for it.
 */
import { comparedWhenIncomplete, NO_APPLICATIONS_FILTER, shownScore, takesMessages, type JobOffer, type MatchScore } from "@jobhub/shared";
import type {
  AgendaItemRead,
  AgendaResponse,
  ApplicationResponse,
  ApplicationsResponse,
  CoachConversationRead,
  CoachConversationResponse,
  CoachConversationsResponse,
  CoachingOrderResponse,
  CoachingResponse,
  FoundJobOffer,
  InterviewRead,
  JobDigestResponse,
  JobDigestsResponse,
  JobOfferLine,
  JobSearchesResponse,
  JobSearchResponse,
  OfferBoxEntryRead,
  OfferBoxOfferResponse,
  OfferBoxResponse,
  OfferBoxToCaptureRead,
  OffersToHandleResponse,
  ProfileResponse,
  ProfilesResponse,
  RescheduleRead,
  TailoredDocumentsResponse,
} from "@jobhub/shared/reads";
import { matchScoreDetail } from "@jobhub/shared/reads";
import { CV_TEMPLATES, EXPORT_FORMATS, type ExportFormat } from "../export/kinds";
import { jobOfferSite } from "../job-offers/at-a-glance";
import type { Agenda, AgendaItem } from "../agenda";
import type { Applications, Interview } from "../applications";
import type { ApplicationExportKind } from "../application-exports/kinds";
import type { AtsScoring } from "../ats-score";
import type { Billing } from "../billing";
import type { CoachConversation, CoachConversations, CoachConversationSummary } from "../coach-conversations";
import { applicationsMenu } from "../applications/menu";
import type { FollowUps } from "../follow-ups";
import type { HumanCoaches } from "../human-coaches";
import type { JobDigests } from "../job-digests";
import { jobDigestsSection } from "../job-digests/section";
import type { JobSearches } from "../job-searches";
import type { Orders } from "../orders";
import type { Withdrawals } from "../withdrawals";
import { jobSearchesMenu } from "../job-searches/menu";
import type { OfferBox, OfferBoxContents, OfferBoxEntry, ToCaptureEntry } from "../offer-box";
import type { Profiles } from "../profiles";
import type { Reschedule } from "../reschedules";
import type { TailoredCvs } from "../tailored-cv";
import type { TailoredDocuments } from "../tailored-documents";

export interface CandidateReads {
  /** Mes candidatures' card, latest saved first; the Archived Applications only when `showArchived`. */
  applications(candidateId: string, options?: { showArchived?: boolean }): Promise<ApplicationsResponse>;
  /** One of the Candidate's Applications with its Interviews; null when it is not theirs. */
  application(candidateId: string, applicationId: string): Promise<ApplicationResponse | null>;
  /** Recherches d'offres' card: each active Profile, in their order, with its Job Searches, most recent first. */
  jobSearches(candidateId: string): Promise<JobSearchesResponse>;
  /** The Offer box (« Offres à traiter », ADR-0090): every entry, the most recent first Arrival first, and how many are à traiter. */
  offerBox(candidateId: string): Promise<OfferBoxResponse>;
  /** How many of the Offer box's entries are à traiter, without reading them (#818): the app's menu and icon badge. */
  offersToHandle(candidateId: string): Promise<OffersToHandleResponse>;
  /**
   * One Offer box entry's Job Offer as its Work Pane shows it (#692), against the Profile « Suivre » saves it with; null
   * when it is not theirs, or has no Profile to be scored against.
   */
  offerBoxOffer(candidateId: string, entryId: string): Promise<OfferBoxOfferResponse | null>;
  /**
   * The Candidate's Offer box entry of one Job Offer, however long ago it was écartée (#895): where they stand with a
   * Job Offer a Job Search or a Job Digest found, in its Work Pane; null when they have none.
   */
  offerBoxEntryOf(candidateId: string, jobOfferId: string): Promise<OfferBoxEntryRead | null>;
  /** One of the Candidate's Job Searches and its Job Offers, best Match Score first; null when it is not theirs. */
  jobSearch(candidateId: string, jobSearchId: string): Promise<JobSearchResponse | null>;
  /** Mon compte's « Job Digests » Section (ADR-0124): each active Profile, its Job Digest's frequency and those sent, newest first. */
  jobDigests(candidateId: string): Promise<JobDigestsResponse>;
  /** One of the Candidate's Job Digests sent and its Job Offers, best Match Score first; null when it is not theirs. */
  jobDigest(candidateId: string, jobDigestId: string): Promise<JobDigestResponse | null>;
  /** The Agenda as a list: « À planifier », then the Agenda Items by day, upcoming (or the past ones, when `past`). */
  agenda(candidateId: string, options?: { past?: boolean }): Promise<AgendaResponse>;
  /** Mes coachs humains: the Human Coaches, the Candidate's Coaching Sessions and what one costs them. */
  coaching(candidateId: string): Promise<CoachingResponse>;
  /** The Order page of a Coaching Session with `coachId`, as the app shows it before Checkout (#694); null when they cannot be booked. */
  coachingOrder(candidateId: string, coachId: string): Promise<CoachingOrderResponse | null>;
  /** The Candidate's active Profiles, oldest first: an Archived Profile left out. */
  profiles(candidateId: string): Promise<ProfilesResponse>;
  /** One of the Candidate's Profiles to read, an archived one included; null when it is not theirs. */
  profile(candidateId: string, profileId: string): Promise<ProfileResponse | null>;
  /** The Tailored Documents of one of the Candidate's Applications, with their download links; null when it is not theirs. */
  tailoredDocuments(candidateId: string, applicationId: string): Promise<TailoredDocumentsResponse | null>;
  /** The Candidate's Coach Conversations, most recently active first; when `free`, the drawer's: the Free conversations and a retired menu's (ADR-0124). */
  coachConversations(candidateId: string, options?: { free?: boolean }): Promise<CoachConversationsResponse>;
  /**
   * The conversation of a Subject (`subject`: untrusted, { kind, id }) with its messages, null until its first message;
   * `invalid` for a Subject that names nothing, `not_found` for an object that is not the Candidate's.
   */
  coachConversationOfSubject(candidateId: string, subject: unknown): Promise<CoachConversationResponse | { error: "invalid" | "not_found" }>;
  /** One of the Candidate's Coach Conversations with its messages; null when it is not theirs. */
  coachConversation(candidateId: string, conversationId: string): Promise<CoachConversationResponse | null>;
}

export interface CandidateReadsDeps {
  /**
   * « Espace coach v2 » (ADR-0107), read per call: off (or absent), the reads answer as before the Human Coach epic, none
   * of the deps below is asked, and no message names its Human Coach.
   */
  coachSpaceV2?: () => boolean;
  coachPages?(ids:string[]):Promise<{coachId:string;page:PublicCoachPage}[]>;
  coachAssociations?(ids:string[]):Promise<{coachId:string;id:string;name:string}[]>;
  coachingOffer?(candidateId:string,coachId:string):Promise<CoachingSale|null>;
  applications: Pick<Applications, "list" | "get" | "matchScores">;
  followUps: Pick<FollowUps, "notices">;
  profiles: Pick<Profiles, "list" | "get">;
  jobSearches: Pick<JobSearches, "list" | "get">;
  jobDigests: Pick<JobDigests, "list" | "settings" | "get">;
  agenda: Pick<Agenda, "days" | "unscheduled">;
  humanCoaches: Pick<HumanCoaches, "list" | "accessGranted" | "sessions">;
  billing: Pick<Billing, "coachingSessionPrice">;
  /** Which Coaching Sessions « Renoncer au contrat ici » still leads from (#511). */
  withdrawals: Pick<Withdrawals, "contracts">;
  orders: Pick<Orders, "terms">;
  atsScoring: Pick<AtsScoring, "latest">;
  tailoredCvs: Pick<TailoredCvs, "get">;
  tailoredDocuments: Pick<TailoredDocuments, "get">;
  coachConversations: Pick<CoachConversations, "list" | "ofSubject" | "open">;
  offerBox: OfferBox;
  /** The clock « from now on » is read by (an Application's next deadline, the Agenda's today). Defaults to the real time. */
  now?: () => Date;
  coachingCancellations?: () => Promise<boolean>;
  coachingBookings?:(candidateId:string)=>Promise<Record<string,string>>;
  coachingMeetings?: (candidateId: string) => Promise<Record<string, Meeting | null> | null>;
  coachingTimeZone?: (candidateId: string) => Promise<string | null>;
}

const iso = (date: Date): string => date.toISOString();
const isoOrNull = (date: Date | null | undefined): string | null => (date ? date.toISOString() : null);

/** A Match Score's figure as the cards show it: null when it is not computable or incomplete (#1376). */
const figure = (score: MatchScore | undefined | null): number | null => (score ? shownScore(score) : null);
/** How many criteria an incomplete Match Score compared, for « Score incomplet : 1 critère sur 5 comparé » (#1376); null otherwise. */
const compared = (score: MatchScore | undefined | null): number | null => (score ? comparedWhenIncomplete(score) : null);

const reschedule = ({ previousAt, newAt, by, at }: Reschedule): RescheduleRead => ({ previousAt: iso(previousAt), newAt: isoOrNull(newAt), by, at: iso(at) });

const interview = (held: Interview): InterviewRead => ({
  id: held.id,
  scheduledAt: iso(held.scheduledAt),
  durationMinutes: held.durationMinutes,
  format: held.format,
  place: held.place,
  note: held.note,
  cancelledAt: isoOrNull(held.cancelledAt),
  reschedules: held.reschedules.map(reschedule),
});

/** The next Interview of an Application not cancelled, from `now` on: its next deadline. */
function nextDeadline(interviews: readonly Interview[], now: Date): string | null {
  const next = interviews.filter((held) => !held.cancelledAt && held.scheduledAt.getTime() >= now.getTime()).sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())[0];
  return next ? iso(next.scheduledAt) : null;
}

const agendaItem = (item: AgendaItem): AgendaItemRead =>
  item.kind === "interview"
    ? {
        kind: "interview",
        id: item.id,
        applicationId: item.applicationId,
        jobTitle: item.jobTitle,
        employer: item.employer ?? null,
        employerDomain: item.employerDomain ?? null,
        scheduledAt: iso(item.scheduledAt),
        durationMinutes: item.durationMinutes,
        format: item.format,
        place: item.place,
        note: item.note ?? null,
        cancelledAt: isoOrNull(item.cancelledAt),
        reschedules: item.reschedules.map(reschedule),
      }
    : {
        kind: "coachingSession",
        id: item.id,
        coach: { id: item.coach.id, name: item.coach.name },
        scheduledAt: iso(item.scheduledAt),
        durationMinutes: item.durationMinutes ?? null,
        videoLink: item.videoLink ?? null,
        note: item.note ?? null,
        changedBy: item.changedBy,
        reschedules: item.reschedules.map(reschedule),
      };

const conversationSummary = (conversation: CoachConversationSummary): CoachConversationsResponse["conversations"][number] => ({
  id: conversation.id,
  title: conversation.title,
  subject: conversation.subject && { kind: conversation.subject.kind, id: conversation.subject.id, name: conversation.subject.name },
  profile: conversation.profile && { id: conversation.profile.id, name: conversation.profile.name },
  lastMessageAt: iso(conversation.lastMessageAt),
});

const conversationRead = (conversation: CoachConversation, coachSpaceV2: boolean): CoachConversationRead => ({
  ...conversationSummary(conversation),
  aiDisclosure: conversation.aiDisclosure,
  messages: conversation.messages.map((message) => ({
    from: message.from,
    text: message.text,
    ...(coachSpaceV2 && message.humanCoach ? { humanCoach: message.humanCoach } : {}),
    ...(message.provenance !== undefined && { provenance: message.provenance }),
    ...(message.at !== undefined && { at: message.at }),
    ...(message.sent !== undefined && { sent: message.sent }),
    ...(message.blocked && { blocked: message.blocked }),
    ...(message.jobOffer && { jobOffer: message.jobOffer }),
    ...(message.cards && { cards: message.cards }),
    ...(message.seenNames && { seenNames: message.seenNames }),
    ...(message.redirect && { redirect: message.redirect }),
  })),
  context: {
    messages: conversation.context.messages,
    tokens: conversation.context.tokens,
    ...(conversation.context.limits !== undefined && { limits: conversation.context.limits }),
    ...(conversation.context.split !== undefined && { split: conversation.context.split }),
    ...(conversation.context.upgrade !== undefined && { upgrade: conversation.context.upgrade }),
    ...(conversation.context.reply !== undefined && { reply: conversation.context.reply }),
  },
});

/** Where a Tailored Document is downloaded, as its Section offers it: with the first CV Template. */
const EXPORT_PATHS: Record<ApplicationExportKind, string> = { tailored_cv: "tailored-cv", cover_letter: "cover-letter" };
const downloads = (applicationId: string, document: ApplicationExportKind): Record<ExportFormat, string> => {
  const path = `/api/applications/${encodeURIComponent(applicationId)}/${EXPORT_PATHS[document]}/export`;
  const at = (format: ExportFormat) => `${path}?${new URLSearchParams({ format, template: CV_TEMPLATES[0] })}`;
  return Object.fromEntries(EXPORT_FORMATS.map((format) => [format, at(format)])) as Record<ExportFormat, string>;
};

type JobOfferFacts = { id: string; title: string; employer?: string; employerDomain?: string | null; location?: string; source?: { url?: string }; postedAt?: Date; expiredAt?: Date };

const jobOfferLine = (offer: JobOfferFacts): JobOfferLine => ({
  id: offer.id,
  title: offer.title,
  employer: offer.employer ?? null,
  employerDomain: offer.employerDomain ?? null,
  location: offer.location ?? null,
  url: offer.source?.url ?? null,
  postedAt: isoOrNull(offer.postedAt),
  expiredAt: isoOrNull(offer.expiredAt),
});

/** A Job Offer a Job Search found or a Job Digest brought, with what its Work Pane shows in the app (#692). */
const foundJobOffer = (result: { jobOffer: JobOffer; matchScore: MatchScore; applicationId: string | null; dismissed?: boolean }): FoundJobOffer => ({
  jobOffer: {
    ...jobOfferLine(result.jobOffer),
    contractType: result.jobOffer.contractType ?? null,
    summary: result.jobOffer.summary ?? null,
    content: result.jobOffer.content,
  },
  matchScore: figure(result.matchScore),
  matchScoreDetail: matchScoreDetail(result.matchScore),
  // « Suivie »: saved as an Application; « Écartée »: from the Offer box (#816).
  decision: result.applicationId ? ("kept" as const) : result.dismissed ? ("dismissed" as const) : null,
  applicationId: result.applicationId,
});

/** One Offer box entry as the reads give it. */
function offerBoxEntryRead(entry: OfferBoxEntry): OfferBoxEntryRead {
  return {
    id: entry.id,
    // Its site as « Voir l'offre sur <site> » names it on the Job Offer's page (#1295).
    // Found at its employer (ADR-0136): « Trouvée sur le site de l'employeur », with the job board's link it was received at.
    jobOffer: { ...jobOfferLine(entry.jobOffer), contractType: entry.jobOffer.contractType ?? null, site: jobOfferSite(entry.jobOffer), jobBoardAlias: entry.jobOffer.jobBoardAlias ?? null },
    // Each other copy's « Voir l'offre sur <site> » (#1385).
    copies: entry.copies.flatMap((copy) => {
      const site = jobOfferSite(copy);
      return copy.source.url && site ? [{ id: copy.id, url: copy.source.url, site }] : [];
    }),
    profile: entry.profile,
    scoredWith: entry.scoredWith,
    matchScore: figure(entry.matchScore),
    matchScoreCompared: compared(entry.matchScore),
    firstArrivalAt: iso(entry.firstArrivalAt),
    arrivalDay: entry.arrivalDay,
    sources: entry.sources.map(({ source, at }) => ({ source, at: iso(at) })),
    state: entry.state,
    applicationId: entry.applicationId,
    followedAt: isoOrNull(entry.followedAt),
    dismissalReason: entry.dismissalReason,
    dismissedAt: isoOrNull(entry.dismissedAt),
    laterUntil: isoOrNull(entry.laterUntil),
  };
}

/** One « À capturer » entry as the reads give it (ADR-0124). */
const toCaptureRead = (entry: ToCaptureEntry): OfferBoxToCaptureRead => ({
  id: entry.id,
  kind: "to_capture",
  title: entry.title,
  link: entry.link,
  senderDomain: entry.senderDomain,
  employer: entry.employer,
  firstArrivalAt: iso(entry.firstArrivalAt),
  arrivalDay: entry.arrivalDay,
  sources: entry.sources.map(({ source, at }) => ({ source, at: iso(at) })),
  state: entry.state,
  dismissalReason: entry.dismissalReason,
  dismissedAt: isoOrNull(entry.dismissedAt),
  laterUntil: isoOrNull(entry.laterUntil),
});

/** The Offer box as `GET /api/offer-box` answers it, and as the web page reads it too (ADR-0090): the two cannot drift apart. */
export function offerBoxResponse(box: OfferBoxContents): OfferBoxResponse {
  return { today: box.today, toHandle: box.toHandle, entries: box.entries.map(offerBoxEntryRead), toCapture: box.toCapture.map(toCaptureRead) };
}

/** The menus' cards name no day: the app writes it in the Candidate's language from the instant. */
const NO_DAY_LABEL = () => "";

export function createCandidateReads(deps: CandidateReadsDeps): CandidateReads {
  const now = deps.now ?? (() => new Date());
  const coachSpaceV2 = (): boolean => deps.coachSpaceV2?.() ?? false;

  /** The Candidate's active Profiles, in their order: the cards leave an Archived Profile out. */
  async function activeProfiles(candidateId: string) {
    return (await deps.profiles.list(candidateId)).filter((profile) => !profile.archived).map(({ id, name }) => ({ id, name }));
  }

  return {
    async applications(candidateId, { showArchived = false } = {}) {
      const [listed, notices, matchScores] = await Promise.all([
        deps.applications.list(candidateId),
        deps.followUps.notices(candidateId),
        deps.applications.matchScores(candidateId),
      ]);
      const menu = applicationsMenu({ applications: listed, notices, matchScores, filter: { ...NO_APPLICATIONS_FILTER, showArchived } });
      const byId = new Map(listed.map((application) => [application.id, application]));
      const today = now();
      return {
        applications: menu.rows.map((row) => {
          const application = byId.get(row.id)!;
          return {
            id: row.id,
            title: row.title,
            employer: row.employer,
            employerDomain: application.jobOffer.employerDomain ?? null,
            status: row.status,
            matchScore: row.matchScore,
            matchScoreCompared: row.matchScoreCompared,
            toHandle: row.toHandle,
            nextDeadline: nextDeadline(application.interviews, today),
            expired: row.expired,
            reportedByYou: row.reportedByYou,
            archived: application.profile.archived,
            profileId: application.profile.id,
            profileName: application.profile.name,
            postedAt: row.postedAt,
            savedAt: row.savedAt,
            url: row.url,
            site: row.site,
          };
        }),
        toHandle: menu.toHandle,
        archivedHidden: menu.archivedHidden,
      };
    },

    async application(candidateId, applicationId) {
      const application = await deps.applications.get(candidateId, applicationId);
      if (!application) return null;
      return {
        id: application.id,
        status: application.status,
        statusChangedAt: iso(application.statusChangedAt),
        createdAt: iso(application.createdAt),
        jobOffer: jobOfferLine(application.jobOffer),
        profile: { id: application.profile.id, name: application.profile.name },
        matchScore: figure(application.matchScore),
        matchScoreCompared: compared(application.matchScore),
        reportedUnavailableAt: isoOrNull(application.reportedUnavailableAt),
        interviews: application.interviews.map(interview),
      };
    },

    async jobSearches(candidateId) {
      const [profiles, searches] = await Promise.all([activeProfiles(candidateId), deps.jobSearches.list(candidateId)]);
      const menu = jobSearchesMenu({ profiles, searches, dateLabel: NO_DAY_LABEL });
      return {
        profiles: menu.groups.map(({ profile, searches: ofProfile }) => ({
          profile,
          searches: ofProfile.map((search) => ({
            id: search.id,
            status: search.status,
            startedAt: iso(search.startedAt),
            found: search.found,
            unseen: search.unseen,
          })),
        })),
        unseen: menu.unseen,
      };
    },

    async offerBox(candidateId) {
      return offerBoxResponse(await deps.offerBox.read(candidateId));
    },

    offersToHandle: async (candidateId) => ({ toHandle: await deps.offerBox.toHandle(candidateId) }),

    async offerBoxOffer(candidateId, entryId) {
      const entry = (await deps.offerBox.read(candidateId)).entries.find((one) => one.id === entryId);
      if (!entry?.scoredWith || !entry.matchScore) return null;
      const { jobOffer, matchScore, applicationId, state } = entry;
      return { profile: entry.scoredWith, found: foundJobOffer({ jobOffer, matchScore, applicationId, dismissed: state === "dismissed" }) };
    },

    async offerBoxEntryOf(candidateId, jobOfferId) {
      const entry = await deps.offerBox.entryOf(candidateId, jobOfferId);
      return entry ? offerBoxEntryRead(entry) : null;
    },

    async jobSearch(candidateId, jobSearchId) {
      const search = await deps.jobSearches.get(candidateId, jobSearchId);
      if (!search) return null;
      return {
        id: search.id,
        profile: { id: search.profile.id, name: search.profile.name },
        status: search.status,
        failure: search.failure,
        startedAt: iso(search.startedAt),
        jobOffers: search.results.map(foundJobOffer),
      };
    },

    async jobDigests(candidateId) {
      const [profiles, digests] = await Promise.all([activeProfiles(candidateId), deps.jobDigests.list(candidateId)]);
      const settings = new Map(
        await Promise.all(profiles.map(async (profile) => [profile.id, await deps.jobDigests.settings(candidateId, profile.id)] as const)),
      );
      return {
        profiles: jobDigestsSection({ profiles, digests }).map(({ profile, digests: sent }) => {
          const jobDigest = settings.get(profile.id);
          return {
            profile,
            frequency: jobDigest?.frequency ?? "none",
            chosenFrequency: jobDigest?.chosenFrequency ?? null,
            planFrequency: jobDigest?.planFrequency ?? "none",
            digests: sent.map((digest) => ({ id: digest.id, sentAt: iso(digest.sentAt), count: digest.count })),
          };
        }),
      };
    },

    async jobDigest(candidateId, jobDigestId) {
      const digest = await deps.jobDigests.get(candidateId, jobDigestId);
      if (!digest) return null;
      return {
        id: digest.id,
        profile: { id: digest.profile.id, name: digest.profile.name },
        sentAt: iso(digest.sentAt),
        jobOffers: digest.results.map(foundJobOffer),
      };
    },

    async agenda(candidateId, { past = false } = {}) {
      const v2 = coachSpaceV2();
      const timeZone = v2 ? ((await deps.coachingTimeZone?.(candidateId)) ?? undefined) : undefined;
      const meetings = v2 ? ((await deps.coachingMeetings?.(candidateId)) ?? null) : null;
      const [unscheduled, days] = await Promise.all([
        deps.agenda.unscheduled(candidateId),
        deps.agenda.days(candidateId, { period: past ? "past" : "upcoming", now: now(), ...(v2 ? { timeZone } : {}) }),
      ]);
      return {
        toSchedule: unscheduled.map((session) => ({
          id: session.id,
          coach: { id: session.coach.id, name: session.coach.name, bookingUrl: session.coach.bookingUrl },
          paidAt: iso(session.paidAt),
          reschedules: session.reschedules.map(reschedule),
        })),
        days: days.map(({ day, items }) => ({
          day,
          items: items.map((item) => ({
            ...agendaItem(item),
            ...(item.kind === "coachingSession" && timeZone ? { timeZone } : {}),
            ...(item.kind === "coachingSession" && meetings ? { meeting: meetings[item.id] ?? null } : {}),
          })),
        })),
      };
    },

    async coaching(candidateId) {
      const v2 = coachSpaceV2();
      const bookingPaths = v2 ? await deps.coachingBookings?.(candidateId) : undefined;
      const timeZone = v2 ? ((await deps.coachingTimeZone?.(candidateId)) ?? undefined) : undefined;
      const meetings = v2 ? ((await deps.coachingMeetings?.(candidateId)) ?? null) : null;
      const [coaches, granted, sessions, contracts, price] = await Promise.all([
        deps.humanCoaches.list(),
        deps.humanCoaches.accessGranted(candidateId),
        deps.humanCoaches.sessions(candidateId),
        deps.withdrawals.contracts(candidateId),
        deps.billing.coachingSessionPrice(candidateId).catch((cause: unknown) => {
          // As the page: a price that cannot be read (Stripe unreachable) books nothing, the rest is still shown.
          console.error("[coaching] Coaching Session Price unavailable", cause);
          return null;
        }),
      ]);
      const pages = new Map(((v2 ? await deps.coachPages?.(coaches.map((c) => c.id)) : undefined) ?? []).map((p) => [p.coachId, p.page]));
      const associations = new Map(
        ((v2 ? await deps.coachAssociations?.(coaches.map((c) => c.id)) : undefined) ?? []).map((a) => [a.coachId, { id: a.id, name: a.name }]),
      );
      const offers = v2 && deps.coachingOffer
        ? new Map(await Promise.all(coaches.map(async (coach) => [coach.id, await deps.coachingOffer!(candidateId, coach.id)] as const)))
        : null;
      // As the Agenda: the sessions still in their Withdrawal period, and not held under the Immediate Performance Request.
      const withdrawable = new Set(contracts.flatMap((contract) => (contract.kind === "coachingSession" ? [contract.sessionId] : [])));
      return {
        ...(timeZone ? { timeZone } : {}),
        ...(v2 && (await deps.coachingCancellations?.()) ? { cancellationPath: "/coachs/annulations" } : {}),
        // A Human Coach's email is theirs to sign in with: never shown to a Candidate.
        coaches: coaches.map((coach) => ({
          id: coach.id,
          name: coach.name,
          bio: coach.bio,
          accessGranted: granted.includes(coach.id),
          ...(pages.has(coach.id) ? { profile: pages.get(coach.id) } : {}),
          ...(associations.has(coach.id) ? { association: associations.get(coach.id) } : {}),
          ...(offers
            ? {
                seller: offers.get(coach.id)?.seller,
                offer: offers.get(coach.id)
                  ? { durationMinutes: offers.get(coach.id)!.durationMinutes, amount: offers.get(coach.id)!.amount, currency: offers.get(coach.id)!.currency }
                  : null,
              }
            : {}),
        })),
        sessions: sessions.map((session) => ({
          id: session.id,
          coach: { id: session.coach.id, name: session.coach.name, bookingUrl: session.coach.bookingUrl },
          paidAt: iso(session.paidAt),
          scheduledAt: isoOrNull(session.scheduledAt),
          durationMinutes: session.durationMinutes,
          videoLink: session.videoLink,
          note: session.note,
          changedBy: session.changedBy,
          reschedules: session.reschedules.map(reschedule),
          withdrawable: withdrawable.has(session.id),
          ...(meetings ? { meeting: meetings[session.id] ?? null } : {}),
          ...(bookingPaths?.[session.id] ? { bookingPath: bookingPaths[session.id] } : {}),
        })),
        price: price && { amount: price.amount, regularAmount: price.regularAmount, currency: price.currency },
      };
    },

    async coachingOrder(candidateId, coachId) {
      const terms = await deps.orders.terms(candidateId, { kind: "coachingSession", coachId });
      if (!terms) return null;
      const { summary, cgv } = terms;
      return {
        coach: { id: coachId, name: summary.subject.fr },
        ...(coachSpaceV2() && summary.sale ? { seller: summary.sale.seller, durationMinutes: summary.sale.durationMinutes } : {}),
        price: summary.price && { amount: summary.price.amount, currency: summary.price.currency },
        cgv: cgv && { version: cgv.version, url: cgv.url },
      };
    },

    async profiles(candidateId) {
      return activeProfiles(candidateId);
    },

    async profile(candidateId, profileId) {
      const profile = await deps.profiles.get(candidateId, profileId);
      if (!profile) return null;
      const atsScore = await deps.atsScoring.latest(candidateId, profile.id);
      return {
        id: profile.id,
        name: profile.name,
        archived: profile.archived,
        searchCriteria: profile.searchCriteria,
        masterCv: { version: profile.masterCv.version, content: profile.masterCv.content },
        atsScore: atsScore?.score.score ?? null,
      };
    },

    async tailoredDocuments(candidateId, applicationId) {
      const [tailoredCv, drafts] = await Promise.all([
        deps.tailoredCvs.get(candidateId, applicationId),
        deps.tailoredDocuments.get(candidateId, applicationId),
      ]);
      if (!tailoredCv || !drafts) return null;
      const { saved } = tailoredCv;
      const { coverLetter, outreachMessage } = drafts;
      return {
        documentLanguage: drafts.documentLanguage,
        // Only what the Candidate has: the saved Tailored CV (never a proposal under review), the drafts written.
        documents: [
          ...(saved
            ? [
                {
                  kind: "tailored_cv" as const,
                  language: saved.language,
                  updatedAt: iso(saved.savedAt),
                  downloads: downloads(applicationId, "tailored_cv"),
                  message: null,
                },
              ]
            : []),
          ...(coverLetter
            ? [
                {
                  kind: "cover_letter" as const,
                  language: coverLetter.language,
                  updatedAt: iso(coverLetter.updatedAt),
                  downloads: downloads(applicationId, "cover_letter"),
                  message: null,
                },
              ]
            : []),
          ...(outreachMessage
            ? [
                {
                  kind: "outreach_message" as const,
                  language: outreachMessage.language,
                  updatedAt: iso(outreachMessage.updatedAt),
                  downloads: null,
                  message: { subject: outreachMessage.subject, text: outreachMessage.text },
                },
              ]
            : []),
        ],
      };
    },

    async coachConversations(candidateId, { free = false } = {}) {
      const listed = await deps.coachConversations.list(candidateId);
      // The drawer's list: the Free conversations, and a retired menu's (ADR-0124), readable there alone.
      return { conversations: listed.filter(({ subject }) => !free || subject === null || !takesMessages(subject)).map(conversationSummary) };
    },

    async coachConversationOfSubject(candidateId, subject) {
      const result = await deps.coachConversations.ofSubject(candidateId, subject);
      if (!result.ok) return { error: result.error };
      return { conversation: result.conversation && conversationRead(result.conversation, coachSpaceV2()) };
    },

    async coachConversation(candidateId, conversationId) {
      const conversation = await deps.coachConversations.open(candidateId, conversationId);
      return conversation && { conversation: conversationRead(conversation, coachSpaceV2()) };
    },
  };
}
