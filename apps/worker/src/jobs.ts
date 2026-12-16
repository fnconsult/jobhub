import { purgeExpiredSharedReading } from "@jobhub/web/shared-reading";
import { createLatestWrite, createRunProgress, FUNNEL_MATCH_SCORE, noDiscoveryMetrics, scoreMatch, shownScore, type CvContent, type DiscoveryMetrics, type ExternalApiLog, type LiveDiscoveryMetrics, type SearchCriteria,
} from "@jobhub/shared";
import type { Pool } from "pg";
import type { FollowUps } from "@jobhub/web/follow-ups";

import { REMINDER_HOUR, REMINDER_TIME_ZONE, type AppointmentReminders } from "@jobhub/web/appointment-reminders";
import { DELIVERY_STATUS_EMAIL_HOUR, DELIVERY_STATUS_EMAIL_TIME_ZONE, type DeliveryStatusEmails } from "@jobhub/web/delivery-status";
import type { LegalTextNotices } from "@jobhub/web/legal-text-notices";
import type { NouveautesEmails } from "@jobhub/web/nouveautes-email";
import type { QuotaReductions } from "@jobhub/web/quota-reductions";
import { MESSAGE_LOG_RETENTION_DAYS, purgeExpiredAiUsage, RETENTION_MONTHS as AI_USAGE_RETENTION_MONTHS } from "@jobhub/web/ai-usage";
import { CGU_RETENTION_YEARS, CGV_RETENTION_YEARS, purgeExpiredAcceptances } from "@jobhub/web/acceptances";
import { purgeExpiredBackOfficeAudit, RETENTION_YEARS as BACK_OFFICE_AUDIT_RETENTION_YEARS } from "@jobhub/web/back-office";
import { purgeStaleAssistantConversations, RETENTION_MONTHS as ASSISTANT_RETENTION_MONTHS } from "@jobhub/web/back-office-assistant";
import { purgeStaleCoachConversations, RETENTION_MONTHS } from "@jobhub/web/coach-conversations";
import {
  ACTIVITY_RETENTION_MONTHS as EMAIL_INTAKE_ACTIVITY_RETENTION_MONTHS,
  EMAIL_INTAKE_READ_QUEUE,
  EXCHANGE_CHECK_QUEUE,
  purgeEmailIntakeActivity,
  purgeReceivedOfferEmails,
  RETENTION_MONTHS as RECEIVED_EMAIL_RETENTION_MONTHS,
  TEXT_RETENTION_HOURS,
} from "@jobhub/web/email-intake";
import { purgeExpiredGuardrailTriggers, TRIGGER_RETENTION_MONTHS as GUARDRAIL_TRIGGER_RETENTION_MONTHS } from "@jobhub/web/guardrails";
import { purgeUnansweredQuestions } from "@jobhub/web/unanswered-questions";
import { createExchanges, OFFERED_RETENTION_DAYS } from "@jobhub/web/exchanges";
import { purgeSignalements, RETENTION_MONTHS as SIGNALEMENT_RETENTION_MONTHS } from "@jobhub/web/signalements";
import type { ReadyToCloseOutcome } from "@jobhub/web/signalements/ready-to-close";
import { GUEST_RETENTION_DAYS as EXTENSION_EVENT_GUEST_RETENTION_DAYS, purgeExtensionEvents, RETENTION_MONTHS as EXTENSION_EVENT_RETENTION_MONTHS,
} from "@jobhub/web/extension-events";
import { purgeExpiredConsumption, RETENTION_MONTHS as CONSUMPTION_RETENTION_MONTHS } from "@jobhub/web/consumption";
import { FAILURE_RETENTION_DAYS as PUSH_FAILURE_RETENTION_DAYS, PUSH_NOTIFICATIONS_QUEUE, PUSH_PLATFORMS, purgeExpiredPushFailures, pushNotificationOf, type PushNotifications, type PushPlatform,
} from "@jobhub/web/push-notifications";
import { DIGEST_HOUR, DIGEST_TIME_ZONE, type JobDigests } from "@jobhub/web/job-digests";
import { createSourceChecks, forgetExpiredGuestCaptures } from "@jobhub/web/job-offers";
import { JOB_DISCOVERY_QUEUE, type JobSearchReports } from "@jobhub/web/job-searches";
import { OFFER_BOX_RETENTION_MONTHS, purgeExpiredOfferBoxEntries } from "@jobhub/web/offer-box";
import { CONTACT_RETENTION_DAYS, purgeExpiredEnrichedContacts } from "@jobhub/web/enriched-contacts";
import {
  purgeExpiredDiscoveryRuns,
  QUERY_RETENTION_DAYS as DISCOVERY_QUERY_RETENTION_DAYS,
  RETENTION_MONTHS as DISCOVERY_RUN_RETENTION_MONTHS,
  type DiscoveryRunRecord,
  type DiscoveryRuns,
} from "@jobhub/web/discovery-runs";
import type { EmailReading } from "./email-intake";
import { JobDiscoveryError, type DiscoveryReport, type JobDiscovery } from "./job-discovery";
import { createSourceRecheck } from "./source-recheck";
import type { JobDefinition } from "./job-runner";
import type { ReferenceData } from "@jobhub/web/reference-data";
import { TARGET_COMPANY_SEARCH_QUEUE } from "@jobhub/web/target-companies";
import { ENTITY_LOGO_FETCH_QUEUE, logoDomain } from "@jobhub/web/entity-logos";
import { JOB_OFFER_TEXT_READ_QUEUE } from "@jobhub/web/job-offers/text-reading";
import type { EntityLogoFetch } from "./entity-logo-fetch";
import type { TargetCompanySearch } from "./target-company-search";

/**
 * Queue name: search the web for Job Offers matching one Profile.
 * Data: { candidateId, profileId, jobSearchId? }; with a `jobSearchId` (a Job
 * Search the Candidate started), the outcome is reported to that Job Search, with
 * the run's Provenance (its Match Scores included), and each step of the run is
 * written on it as it starts and ends, for the page polling it (#330). While it runs,
 * the worker asks every STOP_CHECK_MS whether the Candidate stopped it (#331): the run
 * then stops and the Job Search is recorded stopped, with the Job Offers found until then.
 */
export const JOB_DISCOVERY = JOB_DISCOVERY_QUEUE;

/** How often a running Job Search is asked whether its Candidate stopped it. */
export const STOP_CHECK_MS = 1000;

/**
 * Queue name: the Candidate's « Rechercher des entreprises » on a Profile (#1214, ./target-company-search). Data:
 * { candidateId, profileId }, queued by the web app. Not tried again: its outcome is written to the Profile's search,
 * which the web app says failed when the worker never answers, and the Candidate may search again an hour later.
 */
export const TARGET_COMPANY_SEARCH = TARGET_COMPANY_SEARCH_QUEUE;

/**
 * Queue name: fetch a domain's Entity Logo from its own site into the logo store (ADR-0126). Data: { domain }, in its
 * kept form; queued by the web app when an entity gets a domain, at most one at a time per domain.
 */
export const ENTITY_LOGO_FETCH = ENTITY_LOGO_FETCH_QUEUE;

/**
 * Queue name: read a stored Job Offer's text for the fields it lacks, once (#1382). Data: { jobOfferId, candidateId },
 * queued by the web app the first time it shows a Job Offer never read; in AI Usage under that Candidate.
 */
export const JOB_OFFER_TEXT_READ = JOB_OFFER_TEXT_READ_QUEUE;

/** Queue name: fail the Job Searches the worker never answered, giving their Plan Quota use back. */
export const JOB_SEARCH_TIMEOUTS = "job-searches.expire";

/** Queue name: propose the Follow-ups (and "Abandonnée" suggestions) now due, and tell each Candidate. */
export const FOLLOW_UPS = "follow-ups.propose";

/**
 * Queue name, run every day at 07:00 Europe/Paris: queues a JOB_DIGEST_RUN for
 * each Profile whose Job Digest is due (daily ones every day, weekly ones on Monday).
 */
export const JOB_DIGEST_SCHEDULE = "job-digest.schedule";

/**
 * Queue name: make one Profile's Job Digest. Data: { candidateId, profileId }.
 * The Job Digests module selects its Job Offers from those already stored, and
 * runs Job discovery on the Profile's current Search Criteria only when they
 * are too few, handing it the run's Provenance to keep (#336). A failed Job
 * discovery is not retried before the next Job Digest.
 */
export const JOB_DIGEST_RUN = "job-digest.run";

/**
 * Queue name, run every day at 18:00 Europe/Paris: email each Candidate an Appointment Reminder of
 * their Agenda Items of the next day. Safe to run again: one reminder per item and per date.
 */
export const APPOINTMENT_REMINDERS = "appointment-reminders.send";
/** Livraison's daily email, at 18:00 French time, to DELIVERY_STATUS_EMAIL_TO. */
export const DELIVERY_STATUS_EMAIL = "delivery-status.email";

/**
 * Queue name: email each Candidate the notice of every substantial Legal Text Version not in effect yet (#547), once
 * each, only in Production. Run when the worker starts, so a Production deployment carrying a new version sends its
 * notices at once, then daily for the Candidates who signed up since. A run where some emails failed is tried again
 * (LEGAL_TEXT_NOTICES_RETRY), and only those are sent.
 */
export const LEGAL_TEXT_NOTICES = "legal-text-notices.send";

/**
 * Queue name: email each subscribed Candidate the announced Release Note due to them (#566): at most one per Candidate in
 * any 7 days, once per Version, only in Production. Run when the worker starts, so a Production deployment carrying an
 * announced Version sends at once, then daily: a second note of the same week goes out a week after the first.
 */
export const NOUVEAUTES_EMAILS = "nouveautes-emails.send";

/** How a run of LEGAL_TEXT_NOTICES with emails that failed is tried again: 5 more times, from 15 minutes apart, doubling. */
const LEGAL_TEXT_NOTICES_RETRY = { limit: 5, delaySeconds: 900, backoff: true };

/**
 * Queue name, every 5 minutes: apply the Quota Reductions whose effective date came (#514), e-mail each subscriber the
 * notice of a Quota Reduction not sent yet (once), and ask Stripe again for the prorata refunds it did not answer about.
 */
export const QUOTA_REDUCTIONS = "quota-reductions.run";

/** Queue name: re-check the sources of the Job Offers due (those Candidates are applying to), to find Expired Job Offers. Runs daily. */
export const SOURCE_RECHECK = "job-offers.recheck-sources";

/** Queue name: delete the Coach Conversations whose last message is RETENTION_MONTHS old. Runs nightly. */
export const COACH_CONVERSATIONS_PURGE = "coach-conversations.purge";

/**
 * Queue name: delete the Unanswered Questions last asked 12 months ago (RETENTION_MONTHS), and those a Help editor
 * marked written or dismissed 30 days ago (MARKED_RETENTION_DAYS, #344). Runs nightly.
 */
export const UNANSWERED_QUESTIONS_PURGE = "unanswered-questions.purge";

/**
 * Queue name: send one Push notification to a person's devices (#698, ADR-0076). Data: { personId, notification, platform? },
 * `notification` being its event and the id of the object it opens; queued where the event happens (and by the Back
 * Office's test, for one platform). Not retried: a notification late is no use, and each failure is kept with its reason.
 */
export const PUSH_NOTIFICATIONS_SEND = PUSH_NOTIFICATIONS_QUEUE;

/** Queue name: delete the Push notifications' failures PUSH_FAILURE_RETENTION_DAYS old. Runs nightly. */
export const PUSH_FAILURES_PURGE = "push-notifications.purge";

/** Queue name: delete the Signalements marked `traite` SIGNALEMENT_RETENTION_MONTHS ago or more (#374, #283). Runs nightly. */
export const SIGNALEMENTS_PURGE = "signalements.purge";

/**
 * Queue name: « Prêt à clore » (#1141, ADR-0118): the issues linked to the Signalements, checked against the commit this
 * deployment serves. Run when the worker starts (each deploy starts it), then hourly for the issues linked since.
 */
export const SIGNALEMENTS_READY_TO_CLOSE = "signalements.ready-to-close";

/**
 * Queue name: delete the Extension Events EXTENSION_EVENT_RETENTION_MONTHS old, and a Guest's (no Candidate)
 * EXTENSION_EVENT_GUEST_RETENTION_DAYS old (#924). Runs nightly.
 */
export const EXTENSION_EVENTS_PURGE = "extension-events.purge";

/** Queue name: delete the days of Consumption more than CONSUMPTION_RETENTION_MONTHS old, French time (#799). Runs nightly. */
export const CONSUMPTION_PURGE = "consumption.purge";

/**
 * Queue name: delete the Job discovery runs' query texts, criteria and Job Search links DISCOVERY_QUERY_RETENTION_DAYS
 * old, keeping their figures, and the runs DISCOVERY_RUN_RETENTION_MONTHS old (#404). Runs nightly.
 */
export const DISCOVERY_RUNS_PURGE = "discovery-runs.purge";

/** Queue name: delete the Offer box entries OFFER_BOX_RETENTION_MONTHS after their first Arrival (ADR-0090). Runs nightly. */
export const OFFER_BOX_PURGE = "offer-box.purge";

/**
 * Queue name: delete the Enriched Contacts CONTACT_RETENTION_DAYS after their last Reveal or « Afficher » (a person only
 * found: after the search), with every Candidate's link and note to them (ADR-0122, #1219). Runs nightly.
 */
export const ENRICHED_CONTACTS_PURGE = "enriched-contacts.purge";

/**
 * Queue name: delete the Received offer emails' texts TEXT_RETENTION_HOURS after they arrived, read or not, and the
 * Received offer emails RECEIVED_EMAIL_RETENTION_MONTHS after (#442, ADR-0051); the Back Office's Emails reçus rows and
 * Linked mailbox events EMAIL_INTAKE_ACTIVITY_RETENTION_MONTHS after (#449). Runs hourly: a text never stays much past
 * its 72 hours.
 */
export const EMAIL_INTAKE_PURGE = "email-intake.purge";

/**
 * Queue name: read one Received offer email into Job Offers (#445, email-intake/index.ts). Data: { receivedOfferEmailId },
 * queued by the inbound route. A try that fails is tried again 10 minutes later, then about 20 to 40 minutes after
 * (MAX_READING_TRIES in all, well within the text's 72 hours); the reading itself records the last one « échec ».
 */
export const EMAIL_INTAKE_READ = EMAIL_INTAKE_READ_QUEUE;

/**
 * Queue name: check one Exchange with the « Contenu piégé dans un email » Guardrail before it is kept (#1099,
 * exchanges/check.ts). Data: { exchangeId }, queued by the inbound route while APPLICATION_EXCHANGES_ENABLED is on. A
 * try that fails is tried again; one never checked is forgotten after CHECK_RETENTION_HOURS (EXCHANGES_PURGE).
 */
export const EXCHANGE_CHECK = EXCHANGE_CHECK_QUEUE;
/** Queue name: forget the emails offered to tie (« Rattacher à … ? ») past OFFERED_RETENTION_DAYS and those never checked (#1099). Runs hourly. */
export const EXCHANGES_PURGE = "exchanges.purge";

/** Queue name: delete the Back Office Audit entries made BACK_OFFICE_AUDIT_RETENTION_YEARS ago or more. Runs nightly. */
export const BACK_OFFICE_AUDIT_PURGE = "back-office-audit.purge";
/**
 * Queue name: delete the Acceptances of deleted accounts (#510): the CGU ones CGU_RETENTION_YEARS after the Account
 * deletion, the CGV ones CGV_RETENTION_YEARS after. A living Candidate's are never purged. Runs nightly.
 */
export const ACCEPTANCES_PURGE = "acceptances.purge";
/**
 * Queue name: delete the AI Message Log MESSAGE_LOG_RETENTION_DAYS old, and the AI Usage and
 * external API calls AI_USAGE_RETENTION_MONTHS old. Runs nightly.
 */
export const AI_USAGE_PURGE = "ai-usage.purge";
/** Queue name: delete the Guardrail Triggers GUARDRAIL_TRIGGER_RETENTION_MONTHS old (#228). Runs nightly. */
export const GUARDRAIL_TRIGGERS_PURGE = "guardrail-triggers.purge";
/** Queue name: delete the Back Office Assistant conversations whose last message is 12 months old. Runs nightly. */
export const BACK_OFFICE_ASSISTANT_PURGE = "back-office-assistant.purge";

/**
 * Queue name: re-encrypt the Provider Secrets not under the newest master key of
 * SECRETS_MASTER_KEYS (ADR-0020, docs/ops/provider-secrets.md). Runs nightly, and
 * once when the worker starts, so a new master key is in use soon after it is deployed.
 */
export const PROVIDER_SECRETS_REENCRYPT = "provider-secrets.reencrypt";

/**
 * Queue name: sign Apple's client secret again, from its .p8 key, once a month (#209).
 * Runs daily: it signs only those signed a month ago or more, so a missed day costs nothing.
 * A failure is emailed to the super-admins once per failure streak: Apple sign-in stops when the one in use expires.
 */
export const APPLE_CLIENT_SECRETS = "sign-in-providers.apple-client-secret";

/**
 * Queue name: ask INSEE and France Travail again for the Sectors', Subsectors' and Domains' labels
 * (#236, the reference data). Monthly; a source that fails keeps the labels it had.
 */
export const REFERENCE_DATA_REFRESH = "reference-data.refresh";

/**
 * Queue name: compare the month's web search spend with its alert threshold (WEB_SEARCH_MONTHLY_ALERT_EUR, #403) and
 * email every super-admin once a month when it is reached. Runs every 10 minutes; nothing is ever cut.
 */
export const WEB_SEARCH_ALERT = "web-search.monthly-alert";

/**
 * Queue name: read each Tool's quota state and, once one is « limite atteinte » or « quota épuisé », email every
 * Administrator, at most once a day, Paris time (#1117). Runs every 10 minutes; no email when a quota is available again.
 */
export const TOOL_QUOTA_ALERT = "tool-quotas.daily-alert";

/** An Apple client secret that could not be signed again; `firstFailure`: the streak starts, the super-admins are not told yet. */
type AppleFailure = { id: string; reason: "missing_secret" | "invalid_apple_key" | "no_master_key"; firstFailure: boolean };

/** Postgres error code for a table that does not exist yet (the web app's migrations have not run). */
const UNDEFINED_TABLE = "42P01";

/** Job discovery when the worker cannot run it (e.g. no AI keys in local development): why. */
export interface DiscoveryUnavailable {
  unavailable: string;
}

export interface JobsDeps {
  /**
   * Whether « Espace coach v2 » is on (ADR-0107), asked at each run: a change applies without a restart. Off (or none),
   * the Human Coach epic's jobs that send, sync or pay anything do nothing; its purges of its own tables still run.
   */
  coachSpaceV2?: () => boolean;
  coachingTaxes?:{deliverCopies():Promise<void>;purge():Promise<void>;reencrypt():Promise<number>};
  coachingContentReports?:{deliverNotices():Promise<void>;purge():Promise<void>};
  coachingNotifications?:{sendDue():Promise<void>;purge():Promise<number>};
  coachingCancellations?: { expireChoices(): Promise<void>; retiredCoaches(): Promise<void>; deliverNotices(): Promise<void> };
  coachingRefunds?:{runPending():Promise<void>;purge():Promise<number>};
  coachingBooking?:{replayPending():Promise<void>;deliverCancellations():Promise<void>;deliverNotices():Promise<void>;purge():Promise<void>;observeLegal():Promise<boolean>;
  };
  coachingConnect?:{runMonthly():Promise<unknown>;purge():Promise<number>};
  coachPages?:{deliverNotices():Promise<number>;purge():Promise<number>};
  coachAssociations?:{deliverInvitations():Promise<number>;purge():Promise<number>};
  coachContracts?: {sendNotices():Promise<{sent:number;failed:number}>;purge():Promise<number>};
  coachEnrolments?: {deliverNotices():Promise<number>;purge():Promise<number>};
  database: Pick<Pool, "query">;
  now?: () => Date;
  /** Job discovery, or why it is unavailable; a getter is asked on each job (the worker's follows its Provider Secrets, #208). */
  discovery: JobDiscovery | DiscoveryUnavailable | (() => JobDiscovery | DiscoveryUnavailable);
  /** Reads a Profile, scoped to its Candidate. Satisfied by the web app's Profiles module. */
  profiles: {
    get(candidateId: string, profileId: string): Promise<DiscoveryProfile | null>;
  };
  /**
   * Where a Job Search started by the Candidate gets its outcome, and where the ones
   * never answered time out. Satisfied by the web app's Job Searches module.
   */
  jobSearches: JobSearchReports;
  /** How often a running Job Search is asked whether its Candidate stopped it. Default: STOP_CHECK_MS. */
  stopCheckMs?: number;
  /** Satisfied by the web app's Follow-ups module. */
  followUps: Pick<FollowUps, "proposeDue">;
  /**
   * Where each run of Job discovery is recorded once it ends, for Activité › Recherches (#404). Satisfied by the web
   * app's Job discovery runs module. Without it, nothing is recorded; a recording that fails never fails the run.
   */
  discoveryRuns?: Pick<DiscoveryRuns, "record">;
  /** The worker's side of Job Digests. Satisfied by the web app's Job Digests module. */
  jobDigests: Pick<JobDigests, "claimDue" | "deliver">;
  /** The Provider Secrets, to move to the newest master key. Without them, nothing to re-encrypt. */
  providerSecrets?: { reencrypt(): Promise<number> };
  /** An Application's Exchanges (#1099), sealed under the same master keys, moved with the Provider Secrets. Without them, none moves. */
  exchanges?: { reencrypt(): Promise<number> };
  /** The Sign-in Providers, whose Apple client secret is signed again monthly. Without them, nothing to sign. */
  signInProviders?: { regenerateAppleClientSecrets(): Promise<{ regenerated: string[]; failed: AppleFailure[] }> };
  /** The Appointment Reminders, sent daily. Satisfied by the web app's Appointment Reminders module. Without them, nothing to send. */
  appointmentReminders?: Pick<AppointmentReminders, "sendDue">;
  /** Push notifications (#698), sent through APNs and FCM. Satisfied by the web app's Push notifications module. Without them, nothing is sent. */
  pushNotifications?: Pick<PushNotifications, "send">;
  /** « Prêt à clore » at each deploy (#1141), for the commit this deployment serves. Without it, nothing is checked. */
  signalementsReadyToClose?: { afterDeploy(): Promise<ReadyToCloseOutcome> };
  /** Livraison's daily email. Satisfied by the web app's delivery status module. Without it, nothing is sent. */
  deliveryStatusEmails?: Pick<DeliveryStatusEmails, "send">;
  /** The Legal Text notices (#547), sent from Production only. Satisfied by the web app's Legal Text notices module. Without them, nothing to send. */
  legalTextNotices?: Pick<LegalTextNotices, "sendDue">;
  /** The Nouveautés email (#566), sent from Production only. Satisfied by the web app's Nouveautés email module. Without it, nothing to send. */
  nouveautesEmails?: Pick<NouveautesEmails, "sendDue">;
  /** Quota Reductions (#514). Without them, none is applied nor announced. */
  quotaReductions?: Pick<QuotaReductions, "run">;
  /** The reference data, refreshed monthly. Satisfied by the web app's reference data module. Without it, nothing to refresh. */
  referenceData?: Pick<ReferenceData, "refresh">;
  /** The monthly web search alert (#403). Without it, nothing is checked. */
  webSearchAlert?: { check(): Promise<{ month: string; spendEur: number; thresholdEur: number; outcome: "off" | "below" | "sent" | "already_sent" }> };
  /** The daily « Quota atteint » email (#1117). Without it, nothing is checked. */
  toolQuotaAlert?: { check(): Promise<{ day: string; tools: string[]; outcome: "none" | "sent" | "already_sent" }> };
  /** Emails the super-admins that an Apple client secret could not be signed again. */
  alertAppleFailure?: (failed: AppleFailure[]) => Promise<void>;
  /** Email intake's reading of a Received offer email (#445). Without it, nothing is read: the emails wait. */
  emailReading?: Pick<EmailReading, "read">;
  /** An Exchange's check by the email Guardrail (#1099). Without it, none is checked: the Exchanges wait, then are forgotten. */
  exchangeCheck?: (exchangeId: string) => Promise<"kept" | "offered" | "dropped" | null>;
  /** The Candidate's search for Target Companies (#1214). Without it, none is run: the web app says it failed. */
  targetCompanySearch?: Pick<TargetCompanySearch, "run">;
  /** The fetch of an Entity Logo (ADR-0126). Without it, none is fetched: the domain stays pending, queued again an hour later. */
  entityLogoFetch?: Pick<EntityLogoFetch, "run">;
  /**
   * Reads a stored Job Offer's text once, for the fields it lacks, in the name of `candidateId` (#1382); false when there
   * is no such Job Offer. Without it, none is read: the Job Offer keeps what it has.
   */
  jobOfferTextRead?: (jobOfferId: string, candidateId: string | null) => Promise<boolean>;
  /** Queues another job of this worker. */
  enqueue: (name: string, data: object) => Promise<void>;
  log?: (line: string) => void;
  /** How the worker reaches job sites. Default: the global fetch. */
  fetch?: typeof globalThis.fetch;
  /** Where the source re-check's page reads are recorded (AI Usage's external APIs). Default: nowhere. */
  externalApis?: ExternalApiLog;
}

/** What Job discovery needs of a Profile: its Search Criteria to search, its Master CV to score what it found. */
interface DiscoveryProfile {
  archived: boolean;
  searchCriteria: SearchCriteria;
  masterCv: { content: CvContent };
}

/**
 * What a Job discovery run measured, as a Job Search or Job Digest keeps it: its
 * funnel down to the Job Offers the Profile matches (Match Score of
 * FUNNEL_MATCH_SCORE or more against its current Master CV, never an incomplete one), skipped pages by reason, cost (and per item),
 * the job APIs' parts (France Travail's, Fantastic.jobs') and why it stopped.
 */
function metricsOf(report: DiscoveryReport, profile: DiscoveryProfile): DiscoveryMetrics {
  const metrics = noDiscoveryMetrics();
  // An incomplete Match Score has no figure (#1376): never one the Profile matches.
  const matched = report.jobOffers.filter((jobOffer) => {
    const shown = shownScore(scoreMatch({ cv: profile.masterCv.content, searchCriteria: profile.searchCriteria, jobOffer }));
    return shown !== null && shown >= FUNNEL_MATCH_SCORE;
  });
  metrics.funnel = { ...report.funnel, afterDedup: report.jobOffers.length, matched: matched.length };
  for (const { reason } of report.skipped) metrics.skipped[reason]++;
  metrics.costEur = report.costEur;
  metrics.franceTravail = { ...report.franceTravail };
  metrics.fantasticJobs = { ...report.fantasticJobs };
  metrics.searchFallback = report.searchFallback ? { ...report.searchFallback } : null;
  metrics.targetCompanies = { ...report.targetCompanies };
  // Where its cost went, for the Back Office Dashboard (#408); why it ended is the Discovery run's own (#404).
  metrics.costByItem = { ...report.costByItem };
  return metrics;
}

/**
 * The live metrics of a run once Job discovery is over (#1001): its `analysis` step, with what its report counted and the
 * Job Offers the Profile matches; a source still `searching` when it ended (the run stopped, failed or out of budget
 * mid-search) is left as it stood. Without any earlier measure (no source active), its sources are none.
 */
function analysed(before: LiveDiscoveryMetrics | null, report: DiscoveryReport, metrics: DiscoveryMetrics): LiveDiscoveryMetrics {
  return {
    step: "analysis",
    sources: before?.sources ?? [],
    pagesRead: report.funnel.fetched,
    offersAnalysed: report.jobOffers.length,
    matched: metrics.funnel.matched,
    jobOfferIds: report.jobOffers.map((jobOffer) => jobOffer.id),
  };
}

/**
 * Asks `requested` every `everyMs` until it says yes, then aborts `signal`; `end` stops asking.
 * A question that fails is asked again next time.
 */
function watchStop(requested: () => Promise<boolean>, everyMs: number): { signal: AbortSignal; end(): void } {
  const controller = new AbortController();
  let asking = false;
  const timer = setInterval(() => {
    if (asking) return;
    asking = true;
    requested()
      .then((yes) => {
        if (yes) {
          clearInterval(timer);
          controller.abort(new DOMException("The Candidate stopped the Job Search", "AbortError"));
        }
      })
      .catch(() => undefined)
      .finally(() => (asking = false));
  }, everyMs);
  return { signal: controller.signal, end: () => clearInterval(timer) };
}

function discoveryTarget(data: unknown): { candidateId: string; profileId: string; jobSearchId?: string } | null {
  if (typeof data !== "object" || data === null) return null;
  const { candidateId, profileId, jobSearchId } = data as Record<string, unknown>;
  if (typeof candidateId !== "string" || typeof profileId !== "string") return null;
  return typeof jobSearchId === "string" ? { candidateId, profileId, jobSearchId } : { candidateId, profileId };
}

/** Every background job the worker runs, by queue name. */
export function createJobs(deps: JobsDeps): Record<string, JobDefinition> {
  const log = deps.log ?? ((line) => console.info(line));
  const now = deps.now ?? (() => new Date());
  const discoveryNow = () => (typeof deps.discovery === "function" ? deps.discovery() : deps.discovery);
  /**
   * Records a run for Activité › Recherches (#404), with what it measured and its report's searches, new Job Offers and
   * stop reason. Never throws: the Job Search or Job Digest it ran for goes on.
   */
  const recordRun = async (run: Omit<DiscoveryRunRecord, "stopReason" | "newJobOffers" | "searches"> & { report: DiscoveryReport }) => {
    if (!deps.discoveryRuns) return;
    const { report, ...recorded } = run;
    try {
      await deps.discoveryRuns.record({ ...recorded, stopReason: report.stopReason, newJobOffers: report.newJobOffers, searches: report.searches });
    } catch (error) {
      log(`[discovery-runs] profile ${run.profileId}: the run could not be recorded (${error instanceof Error ? error.message : String(error)})`);
    }
  };
  /** Runs a job that reads the web app's tables: before its migrations have run, there is nothing to do. */
  const onceTablesExist = async (work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      if ((error as { code?: string }).code !== UNDEFINED_TABLE) throw error;
    }
  };
  /** A job of the Human Coach epic (#867) that reaches a Candidate, a Coach or a provider: nothing while « Espace coach v2 » is off. */
  const onceCoachSpaceV2 = (work: () => Promise<void>) => (deps.coachSpaceV2?.() ? onceTablesExist(work) : Promise.resolve());
  return {
    // Proves the runner is alive end to end.
    "system.heartbeat": {
      cron: "*/5 * * * *",
      handler: async () => {
        log(`[worker] heartbeat ${new Date().toISOString()}`);
      },
    },

    [JOB_DISCOVERY]: {
      handler: async (data) => {
        const target = discoveryTarget(data);
        if (!target) return log(`[job-discovery] ignored a malformed job`);
        const { jobSearchId } = target;
        const fail = async (reason: string) => {
          if (jobSearchId) await deps.jobSearches.record(jobSearchId, { failed: reason });
        };
        const profile = await deps.profiles.get(target.candidateId, target.profileId);
        if (!profile || profile.archived) {
          await fail("profile_unavailable");
          return log(`[job-discovery] profile ${target.profileId}: gone or archived, skipped`);
        }

        const discovery = discoveryNow();
        if ("unavailable" in discovery) {
          await fail("unavailable");
          return log(`[job-discovery] profile ${target.profileId}: skipped, Job discovery is unavailable (${discovery.unavailable})`);
        }
        // Stopped before the worker began it: nothing to run.
        if (jobSearchId && (await deps.jobSearches.stopRequested(jobSearchId))) {
          await deps.jobSearches.record(jobSearchId, { stopped: true, jobOfferIds: [] });
          return log(`[job-discovery] profile ${target.profileId}: stopped by the Candidate before it began`);
        }
        // The Candidate is waiting for this Job Search: each step of the run is written on it as it starts and ends.
        const progress = jobSearchId ? createRunProgress((steps) => deps.jobSearches.progress(jobSearchId, steps)) : null;
        // And what it has measured so far, per source and step (#1001): AI Activity shows it on the onboarding's page.
        const live = jobSearchId ? createLatestWrite<LiveDiscoveryMetrics>((metrics) => deps.jobSearches.live(jobSearchId, metrics)) : null;
        const startedAt = now();
        /**
         * What the run measured, its Match Scores recorded as a step of it, and its Provenance; the live steps written first.
         * The run is recorded for Activité › Recherches with it.
         */
        const measured = async (found: DiscoveryReport) => {
          const metrics = await found.run.step({ rule: "match_score" }, () => metricsOf(found, profile));
          live?.set(analysed(live.latest(), found, metrics));
          await Promise.all([progress?.flush(), live?.flush()]);
          await recordRun({
            trigger: "job_search",
            candidateId: target.candidateId,
            profileId: target.profileId,
            jobSearchId: jobSearchId ?? null,
            criteria: profile.searchCriteria,
            metrics,
            startedAt,
            durationMs: now().getTime() - startedAt.getTime(),
            report: found,
          });
          return { metrics, provenance: found.run.provenance() };
        };
        const idsOf = (found: DiscoveryReport) => found.jobOffers.map((jobOffer) => jobOffer.id);
        // The Candidate can stop this Job Search: asked again and again while it runs.
        const stop = jobSearchId ? watchStop(() => deps.jobSearches.stopRequested(jobSearchId), deps.stopCheckMs ?? STOP_CHECK_MS) : null;
        let report;
        try {
          report = await discovery.discover({
            candidateId: target.candidateId,
            profileId: target.profileId,
            criteria: profile.searchCriteria,
            onEvent: progress?.onEvent,
            onMetrics: live?.set,
            signal: stop?.signal,
          });
        } catch (error) {
          stop?.end();
          // The Candidate is waiting for this Job Search: say it failed rather than retry it later.
          if (!jobSearchId) throw error;
          if (error instanceof JobDiscoveryError) {
            const partial = { jobOfferIds: idsOf(error.partial), ...(await measured(error.partial)) };
            // Stopping it broke what was on its way: it is stopped, not failed.
            if (stop?.signal.aborted) {
              await deps.jobSearches.record(jobSearchId, { stopped: true, ...partial });
              return log(`[job-discovery] profile ${target.profileId}: stopped by the Candidate, ${partial.jobOfferIds.length} Job Offer(s) kept`);
            }
            await deps.jobSearches.record(jobSearchId, { failed: "discovery_failed", ...partial });
          } else {
            await Promise.all([progress?.flush(), live?.flush()]);
            await fail("discovery_failed");
          }
          return log(`[job-discovery] profile ${target.profileId}: failed (${error instanceof Error ? error.message : String(error)})`);
        }
        stop?.end();
        const { metrics, provenance } = await measured(report);
        if (jobSearchId && stop?.signal.aborted) {
          await deps.jobSearches.record(jobSearchId, { stopped: true, jobOfferIds: idsOf(report), metrics, provenance });
          return log(`[job-discovery] profile ${target.profileId}: stopped by the Candidate, ${report.jobOffers.length} Job Offer(s) kept`);
        }
        if (jobSearchId) await deps.jobSearches.record(jobSearchId, { jobOfferIds: idsOf(report), metrics, provenance });
        const detail = Object.entries(metrics.skipped)
          .filter(([, count]) => count > 0)
          .map(([reason, count]) => `${reason}: ${count}`)
          .join(", ");
        const { franceTravail, fantasticJobs, searchFallback, targetCompanies } = report;
        log(
          `[job-discovery] profile ${target.profileId}: ${report.jobOffers.length} Job Offer(s), ` +
            `${report.skipped.length} page(s) skipped${detail ? ` (${detail})` : ""}` +
            (franceTravail.status === "off"
              ? ""
              : `, France Travail ${franceTravail.status} (${franceTravail.offers} Job Offer(s), ${franceTravail.calls} call(s))`) +
            (fantasticJobs.status === "off"
              ? ""
              : `, Fantastic.jobs ${fantasticJobs.status} (${fantasticJobs.offers} Job Offer(s), ${fantasticJobs.calls} call(s), €${fantasticJobs.costEur})`) +
            (searchFallback ? `, web search fell back from ${searchFallback.from} to ${searchFallback.to} (${searchFallback.reason})` : "") +
            (targetCompanies.visited > 0 || targetCompanies.laBonneBoite !== "off"
              ? `, Target Companies: ${targetCompanies.visited} visited (${targetCompanies.offers} Job Offer(s)), La Bonne Boite ${targetCompanies.laBonneBoite} (${targetCompanies.calls} call(s))`
              : ""),
        );
      },
    },

    // A Job Search whose discovery job was lost (worker down, job dropped) must not keep its use
    // until the Candidate happens to look at it again. Safe to run again.
    [JOB_SEARCH_TIMEOUTS]: {
      cron: "*/5 * * * *",
      handler: async () => {
        try {
          const expired = await deps.jobSearches.expireTimedOut();
          if (expired) log(`[job-searches] ${expired} Job Search(es) timed out, their use given back`);
        } catch (error) {
          if ((error as { code?: string }).code !== UNDEFINED_TABLE) throw error;
        }
      },
    },

    // Working mornings, 6:00 UTC (7:00 or 8:00 in France): the notice emails arrive with the day. Safe to run again.
    [FOLLOW_UPS]: {
      cron: "0 6 * * 1-5",
      handler: async () => {
        try {
          await deps.followUps.proposeDue((deps.now ?? (() => new Date()))());
        } catch (error) {
          if ((error as { code?: string }).code !== UNDEFINED_TABLE) throw error;
        }
      },
    },

    // Safe to run again: a Job Digest is claimed once per 07:00.
    [JOB_DIGEST_SCHEDULE]: {
      cron: `0 ${DIGEST_HOUR} * * *`,
      tz: DIGEST_TIME_ZONE,
      handler: async () => {
        try {
          for (const due of await deps.jobDigests.claimDue()) await deps.enqueue(JOB_DIGEST_RUN, due);
        } catch (error) {
          if ((error as { code?: string }).code !== UNDEFINED_TABLE) throw error;
        }
      },
    },

    // The day before, at 18:00 French time (the hour never falls in a change of time). Safe to run again.
    [APPOINTMENT_REMINDERS]: {
      cron: `0 ${REMINDER_HOUR} * * *`,
      tz: REMINDER_TIME_ZONE,
      handler: () =>
        onceTablesExist(async () => {
          const sent = await deps.appointmentReminders?.sendDue();
          if (!sent) return;
          log(
            `[appointment-reminders] ${sent.emails} Appointment Reminder(s) sent, for ${sent.items} Agenda Item(s)` +
              (sent.failed ? `; ${sent.failed} could not be sent, left to the next run` : "") +
              (sent.notified ? `; ${sent.notified} Push notification(s) queued` : ""),
          );
        }),
    },

    // Livraison's daily email, at 18:00 French time: GitHub read once, one email per address of DELIVERY_STATUS_EMAIL_TO
    // (empty: none). Not retried: a failed day is followed by the next one, and the page is always there.
    [DELIVERY_STATUS_EMAIL]: {
      cron: `0 ${DELIVERY_STATUS_EMAIL_HOUR} * * *`,
      tz: DELIVERY_STATUS_EMAIL_TIME_ZONE,
      handler: async () => {
        const outcome = await deps.deliveryStatusEmails?.send();
        if (!outcome) return;
        if ("skipped" in outcome) {
          if (outcome.skipped === "missingToken") log("[delivery-status] DELIVERY_STATUS_EMAIL_TO is set but GITHUB_STATUS_TOKEN is not: no email sent");
          return;
        }
        log(`[delivery-status] ${outcome.sent} email(s) sent` + (outcome.failed ? `; ${outcome.failed} could not be sent` : ""));
      },
    },

    // Every morning, and when the worker starts. Safe to run again: one notice per Candidate and per version.
    [LEGAL_TEXT_NOTICES]: {
      cron: "17 9 * * *",
      tz: "Europe/Paris",
      retry: LEGAL_TEXT_NOTICES_RETRY,
      handler: () =>
        onceTablesExist(async () => {
          const sent = await deps.legalTextNotices?.sendDue();
          if (!sent || (!sent.emails && !sent.failed)) return;
          log(`[legal-text-notices] ${sent.emails} notice email(s) sent` + (sent.failed ? `; ${sent.failed} could not be sent, left to the next try` : ""));
          // Thrown for the runner to try again: the notices sent are not sent twice.
          if (sent.failed) throw new Error(`${sent.failed} Legal Text notice(s) could not be sent`);
        }),
    },

    // Every morning, and when the worker starts. Safe to run again: one email per Candidate and per Version, one a week.
    [NOUVEAUTES_EMAILS]: {
      cron: "37 10 * * *",
      tz: "Europe/Paris",
      handler: () =>
        onceTablesExist(async () => {
          const sent = await deps.nouveautesEmails?.sendDue();
          if (!sent || (!sent.emails && !sent.failed)) return;
          log(`[nouveautes-emails] ${sent.emails} Nouveautés email(s) sent` + (sent.failed ? `; ${sent.failed} could not be sent, left to the next run` : ""));
        }),
    },

    // Every 5 minutes: a Quota Reduction applies within minutes of its effective date (midnight in Paris). Safe to run again.
    [QUOTA_REDUCTIONS]: {
      cron: "*/5 * * * *",
      handler: () =>
        onceTablesExist(async () => {
          const done = await deps.quotaReductions?.run();
          if (!done || done.applied + done.sent + done.failed + done.refunds === 0) return;
          log(
            `[quota-reductions] ${done.applied} Quota Reduction(s) applied, ${done.sent} notice(s) sent, ${done.refunds} refund(s) made` +
              (done.failed ? `; ${done.failed} notice(s) could not be sent, left to the next run` : ""),
          );
        }),
    },

    [JOB_DIGEST_RUN]: {
      handler: async (data) => {
        const target = discoveryTarget(data);
        if (!target) return log(`[job-digest] ignored a malformed job`);
        const profile = await deps.profiles.get(target.candidateId, target.profileId);
        if (!profile || profile.archived) return log(`[job-digest] profile ${target.profileId}: gone or archived, skipped`);
        const startedAt = now();
        const discovery = discoveryNow();
        let metrics = noDiscoveryMetrics();
        /** The top-up run's report, when Job discovery ran (or broke part-way), recorded for Activité › Recherches (#404). */
        let ran: DiscoveryReport | null = null;
        const discover = async () => {
          if ("unavailable" in discovery) throw new Error(`Job discovery is unavailable (${discovery.unavailable})`);
          try {
            const report = await discovery.discover({ candidateId: target.candidateId, criteria: profile.searchCriteria });
            // The run's Provenance, kept with the Job Digest (#336); the Job Digest scores what it keeps itself.
            const provenance = report.run.provenance();
            metrics = metricsOf(report, profile);
            ran = report;
            return { jobOfferIds: report.jobOffers.map((jobOffer) => jobOffer.id), provenance };
          } catch (error) {
            if (error instanceof JobDiscoveryError) {
              metrics = metricsOf(error.partial, profile);
              ran = error.partial;
            }
            throw error;
          }
        };
        const delivery = await deps.jobDigests.deliver(target.candidateId, target.profileId, discover);
        const durationMs = now().getTime() - startedAt.getTime();
        if (ran) {
          await recordRun({
            trigger: "job_digest",
            candidateId: target.candidateId,
            profileId: target.profileId,
            jobSearchId: null,
            criteria: profile.searchCriteria,
            metrics,
            startedAt,
            durationMs,
            report: ran,
          });
        }
        const outcome = delivery.digest ? `Job Digest sent (${delivery.digest.results.length} Job Offer(s))` : "nothing to send";
        const discovered = { not_run: "Job discovery not needed", ran: "Job discovery ran", failed: "Job discovery failed" }[delivery.discovery];
        log(`[job-digest] profile ${target.profileId}: ${outcome}, ${discovered}`);
        // Job Digests keep no record of a run that sent nothing: each run's metrics go to the log.
        log(
          JSON.stringify({
            event: "job_digest_run",
            profileId: target.profileId,
            discovery: delivery.discovery,
            sent: delivery.digest?.results.length ?? 0,
            metrics: { ...metrics, durationMs },
          }),
        );
      },
    },

    // Guest data is deleted within 24 hours (ADR-0003); GUEST_RETENTION_HOURS leaves room for this interval.
    "guests.forget": {
      cron: "*/15 * * * *",
      handler: () =>
        onceTablesExist(async () => {
          const forgotten = await forgetExpiredGuestCaptures(deps.database, now());
          if (forgotten) log(`[worker] forgot ${forgotten} Job Offer(s) captured by Guests`);
        }),
    },

    "coaching-tax.copies":{cron:"* * * * *",handler:()=>onceCoachSpaceV2(async()=>{await deps.coachingTaxes?.deliverCopies();})},
    "coaching-tax.retention":{cron:"0 2 * * *",handler:()=>onceTablesExist(async()=>{await deps.coachingTaxes?.reencrypt();await deps.coachingTaxes?.purge();})},
    "coaching-content-reports.send":{cron:"* * * * *",handler:()=>onceCoachSpaceV2(async()=>{await deps.coachingContentReports?.deliverNotices();})},
    "coaching-content-reports.purge":{cron:"0 2 * * *",handler:()=>onceTablesExist(async()=>{await deps.coachingContentReports?.purge();})},
    "coaching-notifications.send":{cron:"* * * * *",handler:()=>onceCoachSpaceV2(async()=>{await deps.coachingNotifications?.sendDue();})},
    "coaching-notifications.purge":{cron:"0 2 * * *",handler:()=>onceTablesExist(async()=>{await deps.coachingNotifications?.purge();})},
    "coaching-cancellations.reconcile": {
      cron: "* * * * *",
      handler: () =>
        onceCoachSpaceV2(async () => {
          await deps.coachingCancellations?.retiredCoaches();
          await deps.coachingCancellations?.expireChoices();
          await deps.coachingCancellations?.deliverNotices();
        }),
    },
    "coaching-refunds.reconcile": {
      cron: "* * * * *",
      handler: () =>
        onceCoachSpaceV2(async () => {
          await deps.coachingRefunds?.runPending();
        }),
    },
    "coaching-refunds.purge": {
      cron: "0 2 * * *",
      handler: () =>
        onceTablesExist(async () => {
          await deps.coachingRefunds?.purge();
        }),
    },
    "coaching-booking.sync": {
      cron: "* * * * *",
      handler: () =>
        onceCoachSpaceV2(async () => {
          await deps.coachingBooking?.replayPending();
          await deps.coachingBooking?.deliverCancellations();
          await deps.coachingBooking?.deliverNotices();
          await deps.coachingBooking?.observeLegal();
        }),
    },
    "coaching-booking.purge": {
      cron: "0 2 * * *",
      handler: () =>
        onceTablesExist(async () => {
          await deps.coachingBooking?.purge();
        }),
    },
    "coaching-connect.payouts": {
      cron: "*/10 * * * *",
      handler: () =>
        onceCoachSpaceV2(async () => {
          await deps.coachingConnect?.runMonthly();
        }),
    },
    "coaching-connect.purge": {
      cron: "0 2 * * *",
      handler: () =>
        onceTablesExist(async () => {
          await deps.coachingConnect?.purge();
        }),
    },
    "coach-pages.notices": {
      cron: "* * * * *",
      handler: () =>
        onceCoachSpaceV2(async () => {
          await deps.coachPages?.deliverNotices();
        }),
    },
    "coach-pages.purge": {
      cron: "0 2 * * *",
      handler: () =>
        onceTablesExist(async () => {
          await deps.coachPages?.purge();
        }),
    },
    "coach-associations.invitations": {
      cron: "* * * * *",
      handler: () =>
        onceCoachSpaceV2(async () => {
          await deps.coachAssociations?.deliverInvitations();
        }),
    },
    "coach-associations.purge": {
      cron: "0 2 * * *",
      handler: () =>
        onceTablesExist(async () => {
          await deps.coachAssociations?.purge();
        }),
    },
    "coach-contracts.notices": {
      cron: "0 6 * * *",
      retry: LEGAL_TEXT_NOTICES_RETRY,
      handler: () =>
        onceCoachSpaceV2(async () => {
          const result = await deps.coachContracts?.sendNotices();
          if (result?.failed) throw new Error("Coach agreement notices require retry");
        }),
    },
    "coach-contracts.purge": {
      cron: "0 2 * * *",
      handler: () =>
        onceTablesExist(async () => {
          await deps.coachContracts?.purge();
        }),
    },
    "coach-enrolments.notices": {
      cron: "* * * * *",
      handler: () =>
        onceCoachSpaceV2(async () => {
          await deps.coachEnrolments?.deliverNotices();
        }),
    },
    "coach-enrolments.purge": {
      cron: "0 2 * * *",
      handler: () =>
        onceTablesExist(async () => {
          await deps.coachEnrolments?.purge();
        }),
    },
    "shared-reading.purge": {
      cron: "* * * * *",
      handler: () =>
        onceTablesExist(async () => {
          await purgeExpiredSharedReading(deps.database, now());
        }),
    },

    // Coach Conversations are kept 12 months after their last message. Safe to run again.
    [COACH_CONVERSATIONS_PURGE]: {
      cron: "30 3 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeStaleCoachConversations(deps.database, now());
          if (purged) log(`[coach-conversations] ${purged} Coach Conversation(s) purged, ${RETENTION_MONTHS} months after their last message`);
        }),
    },

    // Nightly, and once at start (main.ts): every row under the newest master key, the Provider Secrets' and the
    // Exchanges' (#1099), so that an older key can be removed (docs/ops/provider-secrets.md). Safe to run again.
    [PROVIDER_SECRETS_REENCRYPT]: {
      cron: "15 4 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const moved = (await deps.providerSecrets?.reencrypt()) ?? 0;
          if (moved) log(`[provider-secrets] ${moved} Provider Secret(s) re-encrypted under the newest master key`);
          const exchanges = (await deps.exchanges?.reencrypt()) ?? 0;
          if (exchanges) log(`[exchanges] ${exchanges} Exchange(s) re-encrypted under the newest master key`);
        }),
    },

    // Daily; signs again only what is a month old. Safe to run again.
    [APPLE_CLIENT_SECRETS]: {
      cron: "30 4 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const result = await deps.signInProviders?.regenerateAppleClientSecrets();
          if (!result) return;
          if (result.regenerated.length > 0) log(`[sign-in-providers] Apple client secret signed again for ${result.regenerated.join(", ")}`);
          if (result.failed.length === 0) return;
          // Alerted once per failure streak; said in the log every day it lasts.
          const starting = result.failed.filter((failure) => failure.firstFailure);
          log(
            `[sign-in-providers] Apple client secret NOT signed again: ${result.failed.map(({ id, reason }) => `${id} (${reason})`).join(", ")}; ${starting.length > 0 ? "super-admins alerted" : "super-admins already alerted"}`,
          );
          if (starting.length > 0) await deps.alertAppleFailure?.(starting);
        }),
    },

    // Every 10 minutes: one email a month to the super-admins once the month's web search spend reaches its threshold.
    [WEB_SEARCH_ALERT]: {
      cron: "*/10 * * * *",
      handler: () =>
        onceTablesExist(async () => {
          const checked = await deps.webSearchAlert?.check();
          if (checked?.outcome !== "sent") return;
          const eur = (value: number) => `€${value.toFixed(2)}`;
          log(
            `[web-search-alert] ${checked.month}: web search spend ${eur(checked.spendEur)} reached its alert threshold of ${eur(checked.thresholdEur)}, super-admins emailed; nothing is cut`,
          );
        }),
    },

    // Every 10 minutes: one email a day to every Administrator once a Tool's quota is reached at its provider.
    [TOOL_QUOTA_ALERT]: {
      cron: "*/10 * * * *",
      handler: () =>
        onceTablesExist(async () => {
          const checked = await deps.toolQuotaAlert?.check();
          if (checked?.outcome !== "sent") return;
          log(`[tool-quota-alert] ${checked.day}: quota reached for ${checked.tools.join(", ")}; every Administrator emailed, no other email today`);
        }),
    },

    // The 2nd of each month (the ROME is published twice a year, NAF changes in January 2027). Safe to run again.
    [REFERENCE_DATA_REFRESH]: {
      cron: "0 5 2 * *",
      handler: () =>
        onceTablesExist(async () => {
          const report = await deps.referenceData?.refresh();
          if (!report) return;
          log(
            `[reference-data] ${Object.entries(report)
              .map(([source, outcome]) => (outcome === "refreshed" ? `${source}: refreshed` : `${source}: failed (${outcome.failed}), its labels kept`))
              .join(", ")}`,
          );
        }),
    },

    // Back Office Assistant conversations are kept 12 months after their last message. Safe to run again.
    [BACK_OFFICE_ASSISTANT_PURGE]: {
      cron: "35 3 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeStaleAssistantConversations(deps.database, now());
          if (purged) log(`[back-office-assistant] ${purged} Back Office Assistant conversation(s) purged, ${ASSISTANT_RETENTION_MONTHS} months after their last message`,
            );
        }),
    },

    // The AI Message Log is kept 30 days, AI Usage 24 months. Safe to run again.
    [AI_USAGE_PURGE]: {
      cron: "50 3 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExpiredAiUsage(deps.database, now());
          if (purged.messageLogs || purged.usage || purged.externalApis) {
            log(
              `[ai-usage] ${purged.messageLogs} AI Message Log(s) purged after ${MESSAGE_LOG_RETENTION_DAYS} days, ${purged.usage} AI call(s) and ${purged.externalApis} external API call(s) after ${AI_USAGE_RETENTION_MONTHS} months`,
            );
          }
        }),
    },

    // Guardrail Triggers are kept 24 months, like AI Usage. Safe to run again.
    [GUARDRAIL_TRIGGERS_PURGE]: {
      cron: "55 3 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExpiredGuardrailTriggers(deps.database, now());
          if (purged) log(`[guardrails] ${purged} Guardrail Trigger(s) purged, ${GUARDRAIL_TRIGGER_RETENTION_MONTHS} months after they were recorded`);
        }),
    },

    // Unanswered Questions are kept 12 months after they were last asked, 30 days once marked (#344). Safe to run again.
    [UNANSWERED_QUESTIONS_PURGE]: {
      cron: "50 3 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeUnansweredQuestions(deps.database, now());
          if (purged) log(`[unanswered-questions] ${purged} Unanswered Question(s) purged`);
        }),
    },

    // A Signalement is kept until 12 months after it was marked « traité »; one not yet handled, until it is. Safe to run again.
    [PUSH_NOTIFICATIONS_SEND]: {
      retry: { limit: 0, delaySeconds: 0 },
      handler: (data) =>
        onceTablesExist(async () => {
          const { personId, platform } = (data ?? {}) as { personId?: unknown; platform?: unknown };
          const notification = pushNotificationOf((data as { notification?: unknown } | null)?.notification);
          if (typeof personId !== "string" || !notification || (platform !== undefined && !PUSH_PLATFORMS.includes(platform as PushPlatform))) {
            log("[push-notifications] a job with no person, an unknown event or platform: dropped");
            return;
          }
          if (!deps.pushNotifications) return;
          const sent = await deps.pushNotifications.send(personId, notification, platform === undefined ? {} : { platform: platform as PushPlatform });
          log(
            `[push-notifications] ${notification.event}: ${sent.sent} sent, ${sent.failed} failed` + (sent.removed ? ` (${sent.removed} device removed)` : ""),
          );
        }),
    },

    [PUSH_FAILURES_PURGE]: {
      cron: "50 3 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExpiredPushFailures(deps.database, now());
          if (purged) log(`[push-notifications] ${purged} failure(s) purged, ${PUSH_FAILURE_RETENTION_DAYS} days after`);
        }),
    },

    // When the worker starts and hourly: each issue is read once per deployed commit, so a run between two deploys only
    // reads the issues linked since, and those GitHub could not answer.
    [SIGNALEMENTS_READY_TO_CLOSE]: {
      cron: "23 * * * *",
      handler: () =>
        onceTablesExist(async () => {
          const outcome = await deps.signalementsReadyToClose?.afterDeploy();
          if (!outcome) return;
          if ("skipped" in outcome) {
            if (outcome.skipped === "missing_token") log("[signalements] GITHUB_STATUS_TOKEN is not set: « Prêt à clore » not checked");
            return;
          }
          if (outcome.checked + outcome.failed === 0) return;
          log(
            `[signalements] ${outcome.checked} issue(s) checked against the deployed commit; ${outcome.ready.length} Signalement(s) « Prêt à clore »` +
              (outcome.failed ? `; ${outcome.failed} could not be read, left to the next run` : ""),
          );
        }),
    },

    [SIGNALEMENTS_PURGE]: {
      cron: "40 3 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeSignalements(deps.database, now());
          if (purged) log(`[signalements] ${purged} Signalement(s) purged, ${SIGNALEMENT_RETENTION_MONTHS} months after they were marked traité`);
        }),
    },

    // An Extension Event is kept 12 months, a Guest's 30 days (#924); the account's deletion takes a Candidate's at once.
    [EXTENSION_EVENTS_PURGE]: {
      cron: "20 4 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExtensionEvents(deps.database, now());
          if (purged)
            log(
              `[extension-events] ${purged} Extension Event(s) purged, ${EXTENSION_EVENT_RETENTION_MONTHS} months old, or ${EXTENSION_EVENT_GUEST_RETENTION_DAYS} days for a Guest's`,
            );
        }),
    },

    // A day of Consumption is kept 12 months, French time (#799); the account's deletion takes it at once. Safe to run again.
    [CONSUMPTION_PURGE]: {
      cron: "25 4 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExpiredConsumption(deps.database, now());
          if (purged) log(`[consumption] ${purged} day(s) of Consumption purged, ${CONSUMPTION_RETENTION_MONTHS} months old`);
        }),
    },

    // A Job discovery run's query texts are kept 30 days, its figures 24 months (#404). Safe to run again.
    [DISCOVERY_RUNS_PURGE]: {
      cron: "5 4 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExpiredDiscoveryRuns(deps.database, now());
          if (purged.queries || purged.runs) {
            log(
              `[discovery-runs] ${purged.queries} run(s)' query texts purged after ${DISCOVERY_QUERY_RETENTION_DAYS} days, ${purged.runs} run(s) after ${DISCOVERY_RUN_RETENTION_MONTHS} months`,
            );
          }
        }),
    },

    // An Offer box entry is kept 12 months from its first Arrival (ADR-0090). Safe to run again.
    [OFFER_BOX_PURGE]: {
      cron: "25 4 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExpiredOfferBoxEntries(deps.database, now());
          if (purged) log(`[offer-box] ${purged} Offer box entry(ies) purged, ${OFFER_BOX_RETENTION_MONTHS} months after their first Arrival`);
        }),
    },

    // An Enriched Contact is kept 180 days after it was last reached (ADR-0122). Safe to run again.
    [ENRICHED_CONTACTS_PURGE]: {
      cron: "35 4 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExpiredEnrichedContacts(deps.database, now());
          if (purged) log(`[enriched-contacts] ${purged} Enriched Contact(s) purged, ${CONTACT_RETENTION_DAYS} days after they were last reached`);
        }),
    },

    // Throws what a failed try throws, for the runner to try again; the reading records the last try « échec ».
    [EMAIL_INTAKE_READ]: {
      retry: { limit: 2, delaySeconds: 600, backoff: true },
      handler: async (data) => {
        const id = typeof data === "object" && data !== null ? (data as { receivedOfferEmailId?: unknown }).receivedOfferEmailId : undefined;
        if (typeof id !== "string") return log(`[email-intake] ignored a malformed job`);
        if (!deps.emailReading) return log(`[email-intake] Received offer email ${id} not read: no reading in this worker`);
        const { outcome } = await deps.emailReading.read(id);
        log(`[email-intake] Received offer email ${id} read: ${outcome}`);
      },
    },

    [TARGET_COMPANY_SEARCH]: {
      handler: async (data) => {
        const target = discoveryTarget(data);
        if (!target) return log(`[target-company-search] ignored a malformed job`);
        if (!deps.targetCompanySearch) return log(`[target-company-search] profile ${target.profileId} not searched: no search in this worker`);
        await deps.targetCompanySearch.run({ candidateId: target.candidateId, profileId: target.profileId });
      },
    },

    [ENTITY_LOGO_FETCH]: {
      handler: async (data) => {
        const domain = typeof data === "object" && data !== null ? (data as { domain?: unknown }).domain : undefined;
        if (typeof domain !== "string" || logoDomain(domain) !== domain) return log(`[entity-logos] ignored a malformed job`);
        if (!deps.entityLogoFetch) return log(`[entity-logos] ${domain} not fetched: no fetch in this worker`);
        const report = await deps.entityLogoFetch.run(domain);
        log(`[entity-logos] ${domain}: ${report.outcome === "ok" ? `ok (${report.source === "logo_dev" ? "Logo.dev" : report.sourceUrl})` : `none (${report.reasons.join(", ")})`}`);
      },
    },

    [JOB_OFFER_TEXT_READ]: {
      retry: { limit: 1, delaySeconds: 600 },
      handler: async (data) => {
        const { jobOfferId, candidateId } = (typeof data === "object" && data !== null ? data : {}) as { jobOfferId?: unknown; candidateId?: unknown };
        if (typeof jobOfferId !== "string" || (candidateId !== null && typeof candidateId !== "string")) return log(`[job-offers] ignored a malformed text reading`);
        if (!deps.jobOfferTextRead) return log(`[job-offers] Job Offer ${jobOfferId} not read: no reading in this worker`);
        log(`[job-offers] Job Offer ${jobOfferId} text ${(await deps.jobOfferTextRead(jobOfferId, candidateId)) ? "read (or read already)" : "not found"}`);
      },
    },

    [EXCHANGE_CHECK]: {
      retry: { limit: 2, delaySeconds: 600, backoff: true },
      handler: async (data) => {
        const id = typeof data === "object" && data !== null ? (data as { exchangeId?: unknown }).exchangeId : undefined;
        if (typeof id !== "string") return log(`[exchanges] ignored a malformed job`);
        if (!deps.exchangeCheck) return log(`[exchanges] Exchange ${id} not checked: no check in this worker`);
        log(`[exchanges] Exchange ${id} checked: ${(await deps.exchangeCheck(id)) ?? "not waiting"}`);
      },
    },

    [EXCHANGES_PURGE]: {
      cron: "25 * * * *",
      handler: () =>
        onceTablesExist(async () => {
          // Forgetting opens nothing: no cipher.
          const purged = await createExchanges(deps.database, { cipher: () => null }).purge(now());
          if (purged) log(`[exchanges] ${purged} email(s) offered past ${OFFERED_RETENTION_DAYS} days, or never checked, forgotten`);
        }),
    },

    [EMAIL_INTAKE_PURGE]: {
      cron: "20 * * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeReceivedOfferEmails(deps.database, now());
          if (purged.texts || purged.emails) {
            log(
              `[email-intake] ${purged.texts} Received offer email text(s) purged after ${TEXT_RETENTION_HOURS} hours, ${purged.emails} Received offer email(s) after ${RECEIVED_EMAIL_RETENTION_MONTHS} months`,
            );
          }
          // The Back Office's rows, naming no Candidate (#449): kept longer than the emails, whatever became of the account.
          const back = await purgeEmailIntakeActivity(deps.database, now());
          if (back.receivedEmails || back.linkedMailboxEvents) {
            log(
              `[email-intake] ${back.receivedEmails} Emails reçus row(s) and ${back.linkedMailboxEvents} Linked mailbox event(s) purged after ${EMAIL_INTAKE_ACTIVITY_RETENTION_MONTHS} months`,
            );
          }
        }),
    },

    // The Back Office Audit is kept 3 years. Safe to run again.
    [BACK_OFFICE_AUDIT_PURGE]: {
      cron: "45 3 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExpiredBackOfficeAudit(deps.database, now());
          if (purged) log(`[back-office-audit] ${purged} Back Office Audit entry(ies) purged, ${BACK_OFFICE_AUDIT_RETENTION_YEARS} years after they were made`);
        }),
    },

    // The Acceptances of a deleted account are kept 5 years (CGU) or 10 years (CGV) after the deletion. Safe to run again.
    [ACCEPTANCES_PURGE]: {
      cron: "10 4 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const purged = await purgeExpiredAcceptances(deps.database, now());
          if (purged)
            log(
              `[acceptances] ${purged} Acceptance(s) of deleted accounts purged (CGU ${CGU_RETENTION_YEARS} years, CGV ${CGV_RETENTION_YEARS} years after the deletion)`,
            );
        }),
    },

    // Daily, for the Job Offers an ongoing Application follows whose source was last read
    // RECHECK_INTERVAL_DAYS ago or more (ADR-0002 rules); two gone checks in a row expire one.
    [SOURCE_RECHECK]: {
      cron: "0 4 * * *",
      handler: () =>
        onceTablesExist(async () => {
          const recheck = createSourceRecheck({ store: createSourceChecks(deps.database), fetch: deps.fetch, externalApis: deps.externalApis });
          const report = await recheck.run(now());
          log(
            `[source-recheck] ${report.checked} Job Offer(s) re-checked, ${report.gone.length} gone, ${report.expired.length} expired, ${report.unknown.length} unread`,
          );
        }),
    },
  };
}
