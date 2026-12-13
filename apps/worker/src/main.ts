import {coachingTaxes} from "@jobhub/web/coaching-tax";
import {taxLegalReady} from "@jobhub/web/coaching-tax/legal";
import {fiscalCopyEmail} from "@jobhub/web/coaching-tax/email";
import {coachingContentReports} from "@jobhub/web/coaching-content-reports";
import {contentReportEmail} from "@jobhub/web/coaching-content-reports/email";
import {coachingNotifications} from "@jobhub/web/coaching-notifications";
import {coachingNoticeEmail,coachingNoticePush} from "@jobhub/web/coaching-notifications/messages";
import {coachingNoticesEnabled} from "@jobhub/web/coaching-notifications/legal";
import { coachingCancellations, recordProviderCancellation } from "@jobhub/web/coaching-cancellations";
import { cancellationLegalReady } from "@jobhub/web/coaching-cancellations/legal";
import { cancellationNotice } from "@jobhub/web/coaching-cancellations/notice";
import {coachingRefunds} from "@jobhub/web/coaching-refunds";
import {coachingRefundStripe} from "@jobhub/web/coaching-refunds/stripe";
import {recordingFetch} from "@jobhub/shared";
import {coachingBooking} from "@jobhub/web/coaching-booking";
import {calTeam} from "@jobhub/web/coaching-booking/cal";
import {calLegalReady} from "@jobhub/web/coaching-booking/legal";
import {bookingChanged} from "@jobhub/web/coaching-booking/notice";
import {coachingConnect} from "@jobhub/web/coaching-connect";
import {stripeConnect} from "@jobhub/web/coaching-connect/stripe";
import {connectLegalReady,connectLegalRegistry} from "@jobhub/web/coaching-connect/legal";
import {payoutRecipient,payoutInformationEmail} from "@jobhub/web/coaching-connect/email";
import { coachPages } from "@jobhub/web/coach-pages";
import { coachPageDecisionEmail } from "@jobhub/web/coach-pages/email";
import {coachAssociations,associationInvitationEmail} from "@jobhub/web/coach-associations";
import {coachContracts,coachContractNoticeEmail} from "@jobhub/web/coach-contracts";
import {coachEnrolments,coachEnrolmentDecisionEmail} from "@jobhub/web/coach-enrolments";
import { allUsageLogs, createConsoleUsageLog, onProvenanceSite } from "@jobhub/ai";
import { createPostgresExternalApiLog, knownSecrets } from "@jobhub/web/ai-usage";
import { createApplications, withApplicationTitles } from "@jobhub/web/applications";
import { createAppointmentReminders } from "@jobhub/web/appointment-reminders";
import { createDeliveryStatusEmails, DEFAULT_DELIVERY_REPOSITORY } from "@jobhub/web/delivery-status";
import { createSignalements } from "@jobhub/web/signalements";
import { gitHubIssues } from "@jobhub/web/signalements/github-issues";
import { createReadyToClose } from "@jobhub/web/signalements/ready-to-close";
import { signalementsDigest } from "@jobhub/web/signalements/digest";
import { createAgentKeys } from "@jobhub/web/agent-keys";
import { candidateIdentityOf } from "@jobhub/web/candidate-identity";
import { createDiscoveryRuns } from "@jobhub/web/discovery-runs";
import { createBilling } from "@jobhub/web/billing";
import { billingConfigFromEnv } from "@jobhub/web/billing/config";
import { createQuotaReductions } from "@jobhub/web/quota-reductions";
import { createEmailReadings } from "@jobhub/web/email-intake/reading";
import { createReceivedOffers } from "@jobhub/web/email-intake/received-offers";
import { createExchanges } from "@jobhub/web/exchanges";
import { checkExchange } from "@jobhub/web/exchanges/check";
import { workerGuardrails } from "@jobhub/web/guardrails/checks";
import { createEuAiConsents } from "@jobhub/web/eu-ai-consent";
import { followUpsFromEnv } from "@jobhub/web/follow-ups/env";
import { createJobDigests, jobDigestsConfigFromEnv } from "@jobhub/web/job-digests";
import { createJobOffers } from "@jobhub/web/job-offers";
import { readQueuedText } from "@jobhub/web/job-offers/text-reading";
import { createJobSearchReports } from "@jobhub/web/job-searches";
import { createLegalTextNotices, sendsLegalTextNotices } from "@jobhub/web/legal-text-notices";
import { mailerFromEnv } from "@jobhub/web/mailers";
import { createNouveautesEmails } from "@jobhub/web/nouveautes-email";
import { builtVersion, currentRelease } from "@jobhub/web/release";
import { maintenanceOf } from "@jobhub/web/maintenance";
import { secretsWithSettings, watchPlatformSettings } from "@jobhub/web/platform-settings";
import { createProfiles } from "@jobhub/web/profiles";
import { offersToHandle } from "@jobhub/web/offer-box";
import { coachSpaceV2InEnv, createPushNotifications } from "@jobhub/web/push-notifications";
import { pushSendersFromEnv } from "@jobhub/web/push-notifications/worker";
import { administratorRecipients, permanentSuperAdminsFromEnv, superAdminEmails } from "@jobhub/web/administrators";
import { secretCipherFromEnv, watchProviderSecrets } from "@jobhub/web/provider-secrets";
import { createReferenceData } from "@jobhub/web/reference-data";
import { createSearchSites } from "@jobhub/web/search-sites";
import { appleFailureEmail, signInProvidersWorker } from "@jobhub/web/sign-in-providers";
import { createTargetCompanies, createTargetCompanySearches } from "@jobhub/web/target-companies";
import { servedTaskRun, taskPlaybooksReader, taskRun } from "@jobhub/web/task-playbooks";
import { createWebSearchAlert, postgresWebSearchAlertStore, webSearchAlertThresholdFromEnv } from "@jobhub/web/web-search-alert";
import { createToolQuotaAlert, postgresToolQuotaAlertStore } from "@jobhub/web/tool-quota-alert";
import { toolQuotaStates } from "@jobhub/web/tool-quotas";
import { Pool } from "pg";
import { jobDiscoveryBudgetFromEnv, targetCompanySettingsFromEnv, webSearchSettingsFromEnv } from "./job-discovery";
import { startJobRunner, type JobRunner } from "./job-runner";
import { createEmailReading } from "./email-intake";
import { createEmployerLookup, knownCompanies } from "./email-intake/employer-lookup";
import { createEmployerLookups } from "@jobhub/web/email-intake/employer-lookups";
import { emailIntakeLimits } from "@jobhub/web/email-intake/domain";
import { createEmailSourceReader } from "./email-intake/source-reading";
import { createJobs, LEGAL_TEXT_NOTICES, NOUVEAUTES_EMAILS, PROVIDER_SECRETS_REENCRYPT, SIGNALEMENTS_READY_TO_CLOSE } from "./jobs";
import { workerClients } from "./provider-secrets";
import { createTargetCompanySearch } from "./target-company-search";
import { createEntityLogoFetch, createLogoDev } from "./entity-logo-fetch";
import { createEntityLogos, enqueueToolLogos, logoQueue } from "@jobhub/web/entity-logos";
import { queueSettingsSiteLogos } from "@jobhub/web/entity-logos/settings-sites";
import { createRecognisedSenderList } from "@jobhub/web/email-intake/recognised-sender-list";
import { createOfficialDomains } from "@jobhub/web/official-domains";
import { withEmployerDomains } from "@jobhub/web/employer-domains";
import { workerPostgresUsageLog } from "./ai-usage-log";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("[worker] DATABASE_URL is not set (see .env.example)");
  process.exit(1);
}

const database = new Pool({ connectionString });
const euAiConsents = createEuAiConsents(database);

// Provider Secrets (ADR-0020): the keys entered in the Back Office over env's, read
// before anything is built, kept current by NOTIFY and a 60 s refresh. The clients
// holding a key are rebuilt when it changes, without a restart.
const providerSecrets = watchProviderSecrets({ database, env: process.env });
await providerSecrets.ready;
const secrets = providerSecrets.resolver;

// Platform Settings (ADR-0033): the values super-admins set on Paramètres over env's, over the
// code's defaults, kept current the same way. The Job Digest and Job discovery read theirs at each
// run, so a change applies to the next one without a restart (#299), and the mailer is rebuilt when
// MAIL_FROM changes (#300). A value env holds that the code refuses still stops the worker here, at start-up.
const platformSettings = watchPlatformSettings({ database, env: process.env });
await platformSettings.ready;
const settingsEnv = () => platformSettings.resolver.current().env;
jobDiscoveryBudgetFromEnv(settingsEnv());
webSearchSettingsFromEnv(settingsEnv());
jobDigestsConfigFromEnv(settingsEnv());
webSearchAlertThresholdFromEnv(settingsEnv());

const profiles = createProfiles(database);
// The task Playbooks at the version this environment serves (JOBHUB_TARGET): Job discovery's, and Email intake's reading.
const taskPlaybooks = taskPlaybooksReader(database, process.env);
// The Job Digest schedule queues jobs on the runner, which starts once the jobs exist.
const started: { runner?: JobRunner } = {};
/** The runner's queue, once it has started: the Job Digest schedule's, the Push notifications' events, the logos' fetches. */
const workerQueue = {
  send: async (name: string, data: object) => {
    if (!started.runner) throw new Error("the job runner has not started yet");
    await started.runner.enqueue(name, data);
  },
};
// Entity Logos (ADR-0126): each domain's icon, read from its own site under robots.txt, kept in the logo store. The worker
// queues the logos of the sites it gives a domain (#1269): a Job Offer found or read from an email, a Provenance site,
// and a company's Official domain given by Job discovery (#1263).
const entityLogos = createEntityLogos(database, { queue: workerQueue });
const queueLogo = logoQueue(entityLogos);
onProvenanceSite((link) => void queueLogo(link));
// The companies' Official domains (#1263): a feed's company URL, a Careers site found; each new one has its logo queued.
const officialDomains = createOfficialDomains(database, { enqueue: (domain) => entityLogos.enqueue(domain) });
// Each Job Offer read with its employer's Official domain; a feed's company URL kept as its company's.
const jobOffers = withEmployerDomains(createJobOffers(database, { queueLogo }), database, officialDomains);
const searchSites = createSearchSites(database);
// The Sectors', Subsectors' and Domains' labels (#236): refreshed monthly, read by each Job discovery run.
const referenceData = createReferenceData(database, { externalApis: createPostgresExternalApiLog(database) });

// Job discovery needs the AI layer; the other jobs do not (Follow-ups fall back to
// a template). Without AI configuration (e.g. the local docker-compose stack with no
// repo-root .env, or one without keys) the worker still runs, and discovery jobs are
// skipped with the reason, until a key is entered in the Back Office. Production fails
// loudly instead. A Candidate's identity-bearing calls go to Mistral once they gave EU
// AI consent, and every call is redacted of their identity before it leaves (ADR-0007).
// Every AI call goes to stdout and to AI Usage with its AI Message Log (every key in use
// scrubbed); every France Travail call to AI Usage's external APIs. Neither waits on the insert.
const externalApis = createPostgresExternalApiLog(database);
const worker = workerClients({
  resolver: secrets,
  // The AI routing set on Paramètres (#301): the AI layer is rebuilt when it changes, within seconds.
  platformSettings: platformSettings.resolver,
  // Each call asked from the `worker` Surface (#919).
  usage: allUsageLogs([createConsoleUsageLog(), workerPostgresUsageLog(database, { secrets: () => knownSecrets(secrets.current().env) })]),
  externalApis,
  production: process.env.NODE_ENV === "production",
  jobOffers,
  budget: () => jobDiscoveryBudgetFromEnv(settingsEnv()),
  // The web search's settings on Paramètres' Recherche web tab (#402): country, age, results per query, job titles, languages.
  search: () => webSearchSettingsFromEnv(settingsEnv()),
  // The Job discovery sources and sites Administrators set in the Back Office, read at the start of each run.
  settings: () => searchSites.jobDiscoverySettings(),
  // The web searches name the Sectors wanted by their labels.
  industries: () => referenceData.read(),
  // Each Profile's Target Companies (#406): La Bonne Boite's and the Candidate's own, how many a run visits and how often.
  targetCompanies: createTargetCompanies(database, { officialDomains }),
  targetCompanySettings: () => targetCompanySettingsFromEnv(settingsEnv()),
  // The task Playbooks at the version this environment serves (JOBHUB_TARGET), as the web app reads them.
  taskPlaybooks,
  euAiConsent: (candidateId) => euAiConsents.has(candidateId),
  identityOf: candidateIdentityOf(database),
  log: (line) => console.warn(line),
});
worker.discovery();

const baseURL = process.env.APP_URL || (process.env.NODE_ENV === "production" ? undefined : "http://localhost:3000");
if (!baseURL) {
  console.error("[worker] APP_URL is not set (see .env.example): Job Digest emails link to the web app");
  process.exit(1);
}

// France Travail is searched only with its client credentials (access is on request): without them, Job discovery goes without it.
if (!worker.franceTravail()) console.info("[worker] France Travail is off: FRANCE_TRAVAIL_CLIENT_ID and FRANCE_TRAVAIL_CLIENT_SECRET are not both set");
// Fantastic.jobs is searched only with its key (Back Office → Clés, else env): without it, Job discovery goes without it.
if (!worker.fantasticJobs()) console.info("[worker] Fantastic.jobs is off: FANTASTIC_JOBS_API_KEY is not set");
// Fails at start-up, as before, where the mailer cannot be built (production without BREVO_API_KEY or SMTP_URL,
// or without MAIL_FROM in env or on Paramètres).
mailerFromEnv(secretsWithSettings(secrets, platformSettings.resolver).current().env);
const mailer = worker.mailer;

const billing = createBilling({ database, baseURL });
/** Billing with Stripe, for what only Stripe does (a Quota Reduction's prorata refund, #514); without its keys, the one above. */
const stripeBilling = () => {
  try {
    return createBilling({ ...billingConfigFromEnv(secrets.current().env), database, baseURL, externalApis });
  } catch (error) {
    console.warn("[worker] billing without Stripe: refunds wait until its keys are set", error instanceof Error ? error.message : error);
    return billing;
  }
};
// SECRETS_MASTER_KEYS: Apple's client secret is sealed under it, and so are the Received offer emails' texts and the Exchanges.
const secretCipher = secretCipherFromEnv(process.env);
const exchanges = createExchanges(database, { cipher: () => secretCipher });
const digestApplications = createApplications(database, { jobOffers, profiles });
// Push notifications (#698, ADR-0076): sent directly to APNs and FCM with their Provider Secrets as they stand at each
// send (the .p8 and the service account, Back Office over env), each call recorded under its Tool. The worker's own
// events (results, Job Digests, Appointment Reminders, Follow-ups due) queue theirs on its runner (#699). Each one
// carries the app icon's badge, the person's offers à traiter at sending (#818).
// « Espace coach v2 » (ADR-0107), read from the Platform Settings at each use: switching it needs no restart.
const coachSpaceV2 = () => coachSpaceV2InEnv(settingsEnv());
const pushNotifications = createPushNotifications(database, {
  coachSpaceV2,
  eligibleNotification:(id,notice)=>notices().pushStillCurrent(id,notice),
  senders: pushSendersFromEnv({ env: () => secrets.current().env, externalApis }),
  log: (line) => console.warn(line),
  queue: workerQueue,
  // Each notification sets the app icon's badge to the person's offers à traiter (#818, ADR-0090): no push of its own.
  badge: (personId) => offersToHandle(database, personId, new Date()),
});
const connect=()=>{
 const env=secrets.current().env;
 const stripe=env.STRIPE_SECRET_KEY&&env.STRIPE_CONNECT_WEBHOOK_SECRET?stripeConnect({secretKey:env.STRIPE_SECRET_KEY,webhookSecret:env.STRIPE_CONNECT_WEBHOOK_SECRET,apiUrl:env.STRIPE_API_URL,externalApis}):undefined;
 return coachingConnect(database,{stripe,baseURL,permitted:async()=>connectLegalReady(),sendPayoutNotice:async (notice) =>{const recipient=await payoutRecipient(database,notice.sellerId);if(recipient)await mailer.send({to:recipient.email,...payoutInformationEmail(recipient,notice,baseURL)});},
  });
};
const booking=()=>{const env=secrets.current().env;return coachingBooking(database,{secret:env.AUTH_SECRET??"",webhookSecret:env.CAL_COM_WEBHOOK_SECRET??"",...(env.CAL_COM_API_KEY?{cal:calTeam({apiKey:env.CAL_COM_API_KEY,fetch:recordingFetch(fetch,externalApis,{provider:"cal_com",operation:()=>"booking.cancel"})}),
        }
      : {}),
    cancelled: async (within, id, key, at, reason) => {
      if (cancellationLegalReady()) await recordProviderCancellation(within, id, key, at, reason);
    },changed:(id,key)=>bookingChanged(database,pushNotifications,id,key,{coach:!coachingDeliveryOn()}),
  });};
const coachingDeliveryOn=()=>coachSpaceV2()&&coachingNoticesEnabled(settingsEnv().CAL_COM_REMINDERS_DISABLED==='true');
const notices=()=>coachingNotifications(database,{permitted:async()=>coachingDeliveryOn(),eligibleCoach:(person,id)=>coachContracts(database,{registry:connectLegalRegistry}).mayEnter(person,id),email:async(person,notice)=>{await mailer.send({to:person.email,...coachingNoticeEmail(person,notice,baseURL)});},push:async(person,notice)=>{await pushNotifications.notify(person.id,coachingNoticePush(person,notice),{once:notice.key});}});
const contractualRefunds=()=>{const env=secrets.current().env;return coachingRefunds(database,{...(env.STRIPE_SECRET_KEY?{stripe:coachingRefundStripe({secretKey:env.STRIPE_SECRET_KEY,apiUrl:env.STRIPE_API_URL,externalApis})}:{}),
  });
};
const cancellations = () =>
  coachingCancellations(database, {
    refunds: contractualRefunds(),
    permitted: async () => cancellationLegalReady(),
    sendNotice: (record, kind) =>
      cancellationNotice(database, record, kind, baseURL, (email, message) => mailer.send({ to: email, ...message }), pushNotifications),
  });
// « Rechercher des entreprises » (#1214): La Bonne Boite for the Domains, the company register for the Sectors, both free.
const targetCompanySearch = createTargetCompanySearch({
  profiles,
  store: createTargetCompanies(database, { officialDomains }),
  // Only `finish` is used here: the web app queues the searches.
  searches: createTargetCompanySearches(database, { profiles, queue: { send: async () => {} } }),
  laBonneBoite: worker.laBonneBoite,
  register: worker.register,
  places: worker.places,
  domainJobs: (domains) => referenceData.domainJobs(domains),
  industries: () => referenceData.read(),
});
// Each logo fetched is recorded in the logo store (ADR-0126). Logo.dev is asked when a site gives none (#1277), while its
// Tool is on (LOGO_DEV_ENABLED) and has its key (LOGO_DEV_SECRET_KEY), both read on each fetch.
const entityLogoFetch = createEntityLogoFetch({
  store: entityLogos,
  externalApis,
  fallback: createLogoDev({ env: () => secretsWithSettings(secrets, platformSettings.resolver).current().env, externalApis }),
});
const jobs = createJobs({
  targetCompanySearch,
  entityLogoFetch,
  // A Job Offer shown never read (#1382): its title and text read once, in the name of the Candidate it was shown to,
  // its summary and sector too while the "job-offer-reading" task Playbook is served.
  jobOfferTextRead: async (jobOfferId, candidateId) => {
    const reading = await servedTaskRun(taskPlaybooks, "job-offer-reading", worker.ai);
    return readQueuedText(jobOffers, worker.ai, { jobOfferId, candidateId, reading: reading?.instructions() ?? null });
  },
  coachSpaceV2,
  coachingTaxes:coachingTaxes(database,{cipher:secretCipherFromEnv(secrets.current().env),permitted:async()=>taxLegalReady(),sendCopy:async notice=>{await mailer.send({to:notice.to,...fiscalCopyEmail(notice,baseURL)})}}),
  coachingContentReports:coachingContentReports(database,{platformEmail:()=>{const from=settingsEnv().MAIL_FROM??'';return /<([^<>]+)>$/.exec(from)?.[1]??(from.includes('@')?from:undefined)},send:async notice=>{await mailer.send({to:notice.to,...contentReportEmail(notice,baseURL)})}}),
  coachingNotifications:{sendDue:()=>notices().sendDue(),purge:()=>notices().purge()},
  coachingCancellations: {
    expireChoices: () => cancellations().expireChoices(),
    retiredCoaches: () => cancellations().retiredCoaches(),
    deliverNotices: () => cancellations().deliverNotices(),
  },
  coachingRefunds:{runPending:()=>contractualRefunds().runPending(),purge:()=>contractualRefunds().purge()},
  coachingBooking:{replayPending:()=>booking().replayPending(),deliverCancellations:()=>booking().deliverCancellations(),deliverNotices:()=>booking().deliverNotices(),purge:()=>booking().purge(),observeLegal:()=>calLegalReady(database),
  },
  coachingConnect:{runMonthly:()=>connect().runMonthly(),purge:()=>connect().purge()},
  coachPages:coachPages(database,{sendDecision:async (record) =>{await mailer.send({to:record.email,...coachPageDecisionEmail(record,baseURL)});},
  }),
  coachAssociations:coachAssociations(database,{secret:process.env.AUTH_SECRET??"",mayManage:async(person,id)=>(await coachContracts(database,{}).state(person,"association",id))?.accepted===true,sendInvitation:async(record,token)=>{await mailer.send({to:record.email,...associationInvitationEmail(record,token,baseURL)});},
  }),
  coachContracts:coachContracts(database,{production:sendsLegalTextNotices(process.env),sendNotice:async(recipient,version)=>{await mailer.send({to:recipient.email,...coachContractNoticeEmail(version,recipient.locale,baseURL)});},
  }),
  coachEnrolments:coachEnrolments(database,{sendDecision:async (record) =>{await mailer.send({to:record.email,...coachEnrolmentDecisionEmail(record,baseURL)});},
  }),
  database,
  discovery: worker.discovery,
  profiles,
  // A failed Job Search gives its Plan Quota use back. Releasing needs no Stripe, only the quota table.
  jobSearches: createJobSearchReports(database, { quotas: billing, push: pushNotifications }),
  discoveryRuns: createDiscoveryRuns(database),
  // Without an AI key the AI call fails and the Follow-up falls back to its template.
  followUps: followUpsFromEnv(database, process.env, worker.ai, mailer, pushNotifications),
  jobDigests: createJobDigests(database, {
    profiles,
    // Each Job Offer under the title the Candidate gave their Application on it, if they did (ADR-0117).
    jobOffers: withApplicationTitles(jobOffers, database),
    applications: digestApplications,
    billing,
    // The Job Offers Email intake gave each Profile join its Job Digest (#447).
    receivedOffers: createReceivedOffers(database),
    mailer,
    // The employers' logos stored when the email is sent, drawn left of their offers (ADR-0126, #1276).
    logos: entityLogos,
    push: pushNotifications,
    baseURL,
    config: () => jobDigestsConfigFromEnv(settingsEnv()),
  }),
  // The email the day before each Agenda Item, in the Candidate's Interface Language; links to the web app.
  // Its Push notification too, under its own switch.
  // The employers' logos stored when the email is sent, drawn left of their Interviews (ADR-0126, #1276).
  appointmentReminders: createAppointmentReminders(database, { mailer, baseURL, push: pushNotifications, coachSpaceV2, logos: entityLogos }),
  pushNotifications,
  // « Prêt à clore » (#1141): the Signalements' issues, read with GITHUB_STATUS_TOKEN, against the commit this deployment serves.
  signalementsReadyToClose: {
    afterDeploy: () => {
      const release = currentRelease(process.env);
      const env = () => secretsWithSettings(secrets, platformSettings.resolver).current().env;
      return createReadyToClose({
        signalements: createSignalements(database, { version: release.commit?.slice(0, 7) ?? "dev" }),
        github: gitHubIssues({
          writeToken: () => undefined,
          readToken: () => env().GITHUB_STATUS_TOKEN,
          repository: process.env.GITHUB_STATUS_REPOSITORY?.trim() || DEFAULT_DELIVERY_REPOSITORY,
          apiUrl: process.env.GITHUB_API_URL || undefined,
          fetch: recordingFetch(globalThis.fetch, externalApis, {
            provider: "github",
            costEur: () => 0,
            operation: (method, url) => `${method} ${url.pathname.replace(/\/compare\/.*$/, "/compare").replace(/\/\d+(?=\/|$)/g, "/:id").replace(/^\/repos\/[^/]+\/[^/]+/, "/repos/:repo")}`,
          }),
        }),
        environment: release.environment,
      }).afterDeploy({ environment: release.environment, commit: release.commit });
    },
  },
  // Livraison's daily email (18:00 Paris) to DELIVERY_STATUS_EMAIL_TO, read with GITHUB_STATUS_TOKEN (Provider Secrets over env).
  // Its « Signalements » section (#1141): Jobbbox's own figures, counts and issue links only.
  deliveryStatusEmails: createDeliveryStatusEmails({ mailer, baseURL, externalApis, env: () => ({ ...process.env, ...secretsWithSettings(secrets, platformSettings.resolver).current().env }),
    signalements: () =>
      signalementsDigest({
        signalements: createSignalements(database, { version: currentRelease(process.env).commit?.slice(0, 7) ?? "dev" }),
        agentKeys: createAgentKeys(database),
        environment: currentRelease(process.env).environment,
        issueUrl: (number) => `https://github.com/${process.env.GITHUB_STATUS_REPOSITORY?.trim() || DEFAULT_DELIVERY_REPOSITORY}/issues/${number}`,
      }),
  }),
  // The notice email of each substantial Legal Text Version this build carries, from Production only (#547).
  legalTextNotices: createLegalTextNotices(database, { mailer, baseURL, production: sendsLegalTextNotices(process.env) }),
  // The Nouveautés email of each announced Release Note up to the Version this build serves, from Production only (#566).
  nouveautesEmails: createNouveautesEmails(database, { mailer, baseURL, production: !currentRelease(process.env).beta, version: builtVersion }),
  // A Quota Reduction (#514) applies on its effective date; each subscriber gets its notice, in their Interface Language.
  // Stripe asked again for prorata refunds it did not answer about: its keys as the web app has them (Provider Secrets over env).
  quotaReductions: { run: () => createQuotaReductions(database, { billing: stripeBilling(), mailer, baseURL }).run() },
  providerSecrets: providerSecrets.reader,
  referenceData,
  signInProviders: signInProvidersWorker(database, { cipher: secretCipher, env: process.env }),
  // Every super-admin hears of it once a month: the month's web search spend reached WEB_SEARCH_MONTHLY_ALERT_EUR (#403).
  webSearchAlert: createWebSearchAlert({
    store: postgresWebSearchAlertStore(database),
    thresholdEur: () => webSearchAlertThresholdFromEnv(settingsEnv()),
    superAdmins: () => superAdminEmails(database, permanentSuperAdminsFromEnv(process.env)),
    mailer,
    appUrl: baseURL,
  }),
  // Every Administrator hears of it at most once a day: a Tool reached its quota at its provider (#1117).
  toolQuotaAlert: createToolQuotaAlert({
    store: postgresToolQuotaAlertStore(database),
    states: (now) => toolQuotaStates(database, now),
    // Each Tool's billing page as Paramètres sets it (#1123).
    settings: () => platformSettings.resolver.current(),
    administrators: () => administratorRecipients(database, permanentSuperAdminsFromEnv(process.env)),
    mailer,
    appUrl: baseURL,
  }),
  // Every super-admin hears of it: Apple sign-in stops once the client secret in use expires.
  alertAppleFailure: async (failed) => {
    const email = appleFailureEmail(failed, baseURL);
    for (const to of await superAdminEmails(database, permanentSuperAdminsFromEnv(process.env))) await mailer.send({ to, ...email });
  },
  // The source re-check's page reads, as Job discovery's: a page_read of each site's domain.
  externalApis,
  // Email intake (#445): each Received offer email the inbound route queued, read on the served version of its Task
  // Playbook (only on an EU endpoint, ADR-0052), its text opened under SECRETS_MASTER_KEYS as the web app sealed it,
  // guarded by the « Contenu piégé dans un email » Guardrail and the fixed output rules (#446).
  emailReading: createEmailReading({
    readings: createEmailReadings(database, { cipher: () => secretCipher }),
    readSource: createEmailSourceReader({ externalApis }),
    jobOffers,
    profiles,
    ai: worker.ai,
    guardrails: workerGuardrails(database, worker.ai),
    taskPlaybooks,
    // The Employer lookup (ADR-0136): while its source is on (off by default), an alert's offer « À capturer » is first
    // looked for at its employer: the company register, then its known Careers site or Official domain, else one web
    // search « title + company » as a Target Company's visit makes it (#1317: the « Recherche web » source on, the
    // « job-search-queries » task Playbook's route, Paramètres › Recherche web's settings), read politely, each site and
    // API call recorded. Its memory is shared; its caps are Platform Settings, read at each lookup. Its last resort (#1318):
    // one Fantastic.jobs search on Job discovery's client (its quota guard, ADR-0031; each call and its credits in External
    // API usage under fantastic_jobs), asking for no more jobs than EMAIL_INTAKE_EMPLOYER_LOOKUP_FANTASTIC_MAX.
    employerLookup: createEmployerLookup({
      sources: () => searchSites.jobDiscoverySources(),
      memory: createEmployerLookups(database),
      caps: () => emailIntakeLimits(platformSettings.resolver.current()).employerLookups,
      companies: knownCompanies(createTargetCompanies(database, { officialDomains, register: worker.register }), officialDomains),
      webSearch: async () => {
        const wording = await taskRun(taskPlaybooks, "job-search-queries", worker.ai);
        return { ...(wording.searchRoute ? { route: wording.searchRoute } : {}), warnings: wording.warnings, settings: webSearchSettingsFromEnv(settingsEnv()) };
      },
      fantasticJobs: { client: worker.fantasticJobs, max: () => emailIntakeLimits(platformSettings.resolver.current()).employerLookups.fantasticJobsMax },
      externalApis,
    }),
  }),
  // An Application's Exchanges (#1099, ADR-0115): each email the inbound route tied or offered, checked by the same
  // « Contenu piégé dans un email » Guardrail before it is kept. Queued only while APPLICATION_EXCHANGES_ENABLED is on.
  exchangeCheck: (exchangeId) => checkExchange({ exchanges, guardrails: workerGuardrails(database, worker.ai) }, exchangeId),
  // Their sender, subject and text are sealed under SECRETS_MASTER_KEYS: moved to its newest key with the Provider Secrets.
  exchanges,
  enqueue: workerQueue.send,
});

// During maintenance (#542, set on Paramètres), a job taken waits until it ends.
const runner = await startJobRunner({ connectionString, jobs, paused: () => maintenanceOf(platformSettings.resolver.current()) !== null });
started.runner = runner;
await runner.enqueue("system.heartbeat");
// The logos of the sites Paramètres lists (#1269): the built-in ones were never added there. Each queued only when due,
// beside the start: a queue that fails is logged, never stops the worker.
void queueSettingsSiteLogos({ jobSites: () => searchSites.jobSites(), jobDiscoverySites: () => searchSites.jobDiscoverySites(), recognisedSenders: () => createRecognisedSenderList(database).list() }, queueLogo);
// A master key added to SECRETS_MASTER_KEYS is used for every row soon after the deployment that adds it.
await runner.enqueue(PROVIDER_SECRETS_REENCRYPT);
// The Production deployment carrying a substantial Legal Text Version starts the worker: its notices go out now (#547).
await runner.enqueue(LEGAL_TEXT_NOTICES);
await runner.enqueue("coach-contracts.notices");
// The Production deployment carrying an announced Release Note starts the worker: its Nouveautés emails go out now (#566).
await runner.enqueue(NOUVEAUTES_EMAILS);
// Each deploy starts the worker: the Signalements whose fix it carries become « Prêt à clore » now (#1141).
await runner.enqueue(SIGNALEMENTS_READY_TO_CLOSE);
// The Tools' logos (ADR-0126 point 3, #1271): each Official domain of the catalogue, queued when due (a restart queues
// only what is due), so a vendor's logo is in the logo store before a Candidate's page names it.
void enqueueToolLogos(entityLogos)
  .then((outcome) => console.info(`[worker] Tools' logos: ${outcome.queued} queued, ${outcome.not_due} not due, ${outcome.failed} failed`))
  .catch((error) => console.error("[worker] Tools' logos", error));
console.info(`[worker] running ${Object.keys(jobs).length} job(s)`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void runner
      .stop()
      .then(() => providerSecrets.stop())
      .then(() => platformSettings.stop())
      .then(() => database.end())
      .then(() => process.exit(0));
  });
}
