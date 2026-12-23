/**
 * Email intake's reading of a Received offer email in the worker (#445, ADR-0049, ADR-0052): its kind and offers, each
 * offer a Job Offer for the Candidate unless it is already there for them.
 *
 *   const reading = createEmailReading({ readings, jobOffers, profiles, ai, guardrails, taskPlaybooks });
 *   await reading.read(receivedOfferEmailId); // { outcome: "offers_found" | "other" | "failed" | "guardrail" | "not_awaiting" }, or throws to be tried again
 *
 * One try, as AI Activity shows its live steps and each Job Offer's Provenance keeps them:
 *  1. the email's text, taken with the Email intake Tool (`email-intake`, read);
 *  2. one `offer_email_reading` call on the served version of « Lire un email d'offres d'emploi » (readOfferEmail):
 *     its kind (alert, recruiter, other) and offers; while no version is served, the try fails without a call. It is
 *     guarded (#446, ADR-0052): first the « Contenu piégé dans un email » Guardrail (fixed rules, then one `guardrail`
 *     model check, both in its Provenance), which may block the email before any AI reads it; then the fixed output
 *     rules, always on. Either sets the email aside by a Guardrail: no Job Offer, its text deleted;
 *  3. each offer's link through its sender's module (offer-links.ts); one linking to a Forbidden site makes no Job
 *     Offer: it is kept « À capturer », as is an inaccessible public source. Public postings are read before scoring;
 *     one published more than 30 days ago (its stated posting date, never reception) makes no Job Offer. An alert's
 *     offer « À capturer » is first looked for at the company the email names (the Employer lookup, ADR-0136, while its
 *     source is on; employer-lookup.ts: its known Careers site, else one web search « title + company », #1317): the
 *     one posting found there is the offer, at the employer's address, the job
 *     board's link its Job board alias; a transient failure tries the email again like an unread source, the last try
 *     leaving the offer « À capturer »;
 *  4. the Match Score rules: each offer against each of the Candidate's active Profiles, counted against no Plan
 *     Quota; it goes to the highest, or to « Non classées » under 60;
 *  5. deduplication, before the Candidate sees anything: an offer already there for them (a Job Search, a Job Digest,
 *     an earlier email, an Application) is « déjà vue »; any other is stored, shared from an alert, private to the
 *     Candidate from a recruiter's message (ADR-0049), with its Provenance: steps 1–5 and the sender's domain as a site
 *     (never for an email the Candidate forwarded by hand: that domain is theirs, or one their forward writes).
 * A try that fails leaves the email awaiting, its text kept, and throws, for the job runner to try again; the
 * MAX_READING_TRIES-th, or one past the text's 72 hours, records it « échec ». Each AI call is in AI Usage under its task.
 */
import { readOfferEmail, createProvenanceRecorder, type AiLayer, type EmailOffer, type ProvenanceRecorder } from "@jobhub/ai";
import {
  believablePostingDate,
  createRunProgress,
  FORBIDDEN_SITES,
  isForbiddenSite,
  isPostingTooOld,
  joinProvenance,
  scoreMatch,
  WORKDAY_SITES,
  type ContractType,
  type CvContent,
  type EmployerLookupFinder,
  type EmployerLookupVia,
  type JobOfferDetails,
  type SearchCriteria,
} from "@jobhub/shared";
import { TEXT_RETENTION_HOURS } from "@jobhub/web/email-intake";
import type { EmailReadings, ReadEmailOffer } from "@jobhub/web/email-intake/reading";
import type { Guardrails } from "@jobhub/web/guardrails/checks";
import type { JobOffers } from "@jobhub/web/job-offers";
import { servedTaskRun, type TaskPlaybookReader } from "@jobhub/web/task-playbooks";
import type { EmployerLookupOutcome } from "@jobhub/web/email-intake/employer-lookups";
import { EmployerLookupUnavailable, type EmailEmployerLookup, type EmployerLookup } from "./employer-lookup";
import { emailOfferLink } from "./offer-links";
import { createEmailSourceReader, isRetryableSourceFailure } from "./source-reading";
import { pageReadTool } from "@jobhub/shared/page-reading";

/** How many times an email is tried before it is « échec ». */
export const MAX_READING_TRIES = 3;

/** Under this Match Score, an offer goes to « Non classées » rather than a Profile. */
export const EMAIL_OFFER_MIN_MATCH_SCORE = 60;

/** Its Task Playbook: the version served is the one each email is read with. */
const PLAYBOOK = "job-offer-email-reading";

/** What a Profile is to the reading: its Search Criteria and Master CV, to score an offer. */
interface ProfileToScore {
  id: string;
  searchCriteria: SearchCriteria;
  masterCv: CvContent;
}

export interface EmailReadingOptions {
  /** The Received offer emails' store. */
  readings: EmailReadings;
  jobOffers: Pick<JobOffers, "capture" | "findBySourceUrl" | "get" | "keepJobBoardAlias">;
  /** Satisfied by the web app's Profiles module. */
  profiles: {
    list(candidateId: string): Promise<{ id: string; archived: boolean }[]>;
    get(candidateId: string, profileId: string): Promise<{ id: string; archived: boolean; searchCriteria: SearchCriteria; masterCv: { content: CvContent } } | null>;
  };
  ai: AiLayer;
  /** The Guardrails as the Back Office tunes them: the email Guardrail and the reading's output rules. */
  guardrails: Pick<Guardrails, "guardEmail">;
  /** The task Playbooks at the version this environment serves. Without it, no version is served: no email is read. */
  taskPlaybooks?: TaskPlaybookReader;
  /**
   * Default: FORBIDDEN_SITES. Workday's sites (WORKDAY_SITES) are always added: an offer's link there is never read
   * (ADR-0143), but looked for at its employer as a Forbidden site's is, else left « À capturer ».
   */
  forbiddenSites?: readonly string[];
  now?: () => Date;
  /** Public postings only; never receives email text or recruiter correspondence. */
  readSource?: ReturnType<typeof createEmailSourceReader>;
  /** The Employer lookup (ADR-0136): an alert's offer « À capturer » looked for at its employer first. Default: none. */
  employerLookup?: EmployerLookup;
  /** The worker's log: why a try failed (#1201), in the code's words, never the email's. Default console.warn. */
  log?: (line: string) => void;
}

/** Why a try failed, for the log: the error's own message, which the code writes, on one line, capped. */
const whyFailed = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).replace(/\s+/g, " ").slice(0, 300);

export type EmailReadOutcome = { outcome: "offers_found" | "other" | "failed" | "guardrail" | "not_awaiting" };

export interface EmailReading {
  /** Reads one Received offer email (see above). Throws when a try failed and another is left. */
  read(receivedOfferEmailId: string): Promise<EmailReadOutcome>;
}

const HOUR_MS = 3_600_000;

/** The contract an offer's words name, when one of ours. */
function contractTypeOf(words: string | undefined): ContractType | undefined {
  if (!words) return undefined;
  if (/\bCDI\b|ind[ée]termin[ée]e/i.test(words)) return "cdi";
  if (/\bCDD\b|d[ée]termin[ée]e/i.test(words)) return "cdd";
  if (/int[ée]rim/i.test(words)) return "interim";
  if (/freelance|ind[ée]pendant|portage/i.test(words)) return "freelance";
  return undefined;
}

/** The company the email names for an offer: its employer, else the firm recruiting for a client it does not name; null for none. */
const companyOf = (offer: EmailOffer): string | null => offer.employer ?? offer.intermediary ?? null;

/** A Job Offer's fields from what the email says of an offer: its text is those words, one per line. */
function detailsOf(offer: EmailOffer): JobOfferDetails {
  // Who publishes it.
  const by = companyOf(offer);
  const lines = [
    offer.title,
    [by, offer.location].filter(Boolean).join(" – "),
    [offer.contract, offer.salary].filter(Boolean).join(" – "),
    offer.excerpt,
  ].filter((line): line is string => Boolean(line));
  const contractType = contractTypeOf(offer.contract);
  return {
    title: offer.title,
    content: lines.join("\n"),
    ...(offer.employer ? { employer: offer.employer } : {}),
    ...(offer.location ? { location: offer.location } : {}),
    ...(contractType ? { contractType } : {}),
  };
}

const hostOf = (link: string): string | null => (URL.canParse(link) ? new URL(link).hostname : null);

export function createEmailReading(options: EmailReadingOptions): EmailReading {
  const now = options.now ?? (() => new Date());
  const forbiddenSites = [...(options.forbiddenSites ?? FORBIDDEN_SITES), ...WORKDAY_SITES];
  const { readings, jobOffers } = options;
  const readSource = options.readSource ?? createEmailSourceReader({ forbiddenSites });

  async function activeProfiles(candidateId: string): Promise<ProfileToScore[]> {
    const listed = (await options.profiles.list(candidateId)).filter((profile) => !profile.archived);
    const profiles = await Promise.all(listed.map((profile) => options.profiles.get(candidateId, profile.id)));
    return profiles.flatMap((profile) => (profile && !profile.archived ? [{ id: profile.id, searchCriteria: profile.searchCriteria, masterCv: profile.masterCv.content }] : []));
  }

  /** The Profile an offer goes to and its Match Score there: the highest, or « Non classées » (null) under the minimum. */
  function bestProfile(details: JobOfferDetails, profiles: readonly ProfileToScore[]): { profileId: string | null; matchScore: number } {
    let best: { profileId: string; matchScore: number } | null = null;
    for (const profile of profiles) {
      const { score } = scoreMatch({ cv: profile.masterCv, searchCriteria: profile.searchCriteria, jobOffer: details, today: now() });
      // At an equal score, the oldest Profile.
      if (!best || score > best.matchScore) best = { profileId: profile.id, matchScore: score };
    }
    if (!best) return { profileId: null, matchScore: 0 };
    return best.matchScore >= EMAIL_OFFER_MIN_MATCH_SCORE ? best : { profileId: null, matchScore: best.matchScore };
  }

  return {
    async read(id) {
      const progress = createRunProgress((events) => readings.progress(id, events));
      const run = createProvenanceRecorder(options.ai, { now, onEvent: progress.onEvent });
      const email = await run.step({ tool: "email-intake" }, () => readings.startTry(id));
      if (!email) return { outcome: "not_awaiting" };
      const log = options.log ?? ((line: string) => console.warn(line));
      const failed = async (why: string): Promise<EmailReadOutcome> => {
        log(`[email-intake] Received offer email ${id} « échec » after try ${email.try}: ${why}`);
        await progress.flush();
        await readings.failed(id);
        return { outcome: "failed" };
      };
      if (email.text === null) return failed("its text is gone (purged, or never kept)");
      if (now().getTime() - email.receivedAt.getTime() > TEXT_RETENTION_HOURS * HOUR_MS) return failed(`read more than ${TEXT_RETENTION_HOURS} hours after it arrived`);
      const text = email.text;

      try {
        const served = await servedTaskRun(options.taskPlaybooks, PLAYBOOK, options.ai);
        if (!served) throw new Error(`No version of the Task Playbook "${PLAYBOOK}" is served: no email is read`);
        const guarded = await options.guardrails.guardEmail({
          candidateId: email.candidateId,
          ai: run.ai,
          // Only an authenticated sender's email is queued for reading: a Recognised sender's, or the Candidate's own (inbound.ts).
          email: { text, authenticated: true },
          read: () => readOfferEmail(run.ai, { candidateId: email.candidateId, text, instructions: served.instructions() }),
        });
        if (guarded.outcome !== "read") {
          await progress.flush();
          await readings.setAside(id);
          return { outcome: "guardrail" };
        }
        const { kind, offers } = guarded.reading;
        if (!email.manualForward) run.site(`https://${email.senderDomain}/`);

        const howRead = run.provenance();

        // A public alert must be read at its source before it is scored. Recruiter correspondence stays private.
        const at = now();
        // The last try records what it can rather than fail the whole email (MAX_READING_TRIES, or past the text's hours).
        const lastTry = email.try >= MAX_READING_TRIES;
        type Planned =
          | {
              disposition: "candidate";
              offer: EmailOffer;
              link: string | null;
              postedAt: Date | undefined;
              details: JobOfferDetails;
              part: ProvenanceRecorder;
              /** Found by an Employer lookup: the job board's link to keep as its Job board alias (at whom, how), and the lookup's outcome. */
              alias?: { link: string; foundBy: EmployerLookupFinder; via?: EmployerLookupVia };
              employerLookup?: EmployerLookupOutcome;
              /** The organisation's URL the job feed it was found in states (Fantastic.jobs', #1318): its Official domain `feed`. */
              employerUrl?: string;
            }
          | { disposition: "to_capture"; title: string; link: string; employer: string | null; employerLookup?: EmployerLookupOutcome }
          | { disposition: "too_old" }
          | { disposition: "seen"; jobOfferId: string; employerLookup?: EmployerLookupOutcome };
        const planned: Planned[] = [];
        const seenHere = new Set<string>();
        let linkless = 0;
        /** An offer to score, unless published more than 30 days ago (its source's date, else the email's). */
        const toScore = (offer: EmailOffer, link: string | null, details: JobOfferDetails, part: ProvenanceRecorder, found: Pick<Extract<Planned, { disposition: "candidate" }>, "alias" | "employerLookup" | "employerUrl"> = {}): Planned => {
          const postedAt = believablePostingDate(details.postedAt, at) ?? believablePostingDate(offer.postedAt, at);
          if (isPostingTooOld(postedAt, at)) return { disposition: "too_old" };
          return { disposition: "candidate", offer, link, postedAt, details, part, ...found };
        };
        /** The Employer lookup for this email, read when its first offer needs it: an alert's only, null while its source is off. */
        let employerLookup: Promise<EmailEmployerLookup | null> | undefined;
        const lookupForEmail = () => (employerLookup ??= kind === "alert" && options.employerLookup ? options.employerLookup.forEmail() : Promise.resolve(null));
        /**
         * An alert's offer that makes no Job Offer from its link, looked for at its employer first (ADR-0136): the posting
         * found to score, a Job Offer an earlier lookup found, else « À capturer » with why.
         */
        const atEmployer = async (offer: EmailOffer, link: string): Promise<Planned> => {
          const toCapture = (employerLookup?: EmployerLookupOutcome): Planned => ({ disposition: "to_capture", title: offer.title, link, employer: companyOf(offer), ...(employerLookup ? { employerLookup } : {}) });
          const lookup = await lookupForEmail();
          if (!lookup) return toCapture();
          const part = run.part();
          let result;
          try {
            result = await lookup.lookUp({ link, offer, candidateId: email.candidateId, now: at }, part);
          } catch (error) {
            // Not answered: the email is tried again, as for an unread source; its last try leaves the offer « À capturer ».
            if (!(error instanceof EmployerLookupUnavailable) || !lastTry) throw error;
            return toCapture({ notFound: "unreachable" });
          }
          if ("notFound" in result) return toCapture({ notFound: result.notFound, ...(result.remembered ? { remembered: true as const } : {}) });
          if ("remembered" in result) {
            // Found by an earlier lookup (another try, another Candidate): its Job Offer, nothing read again; how, as then (#1348).
            const { jobOfferId, foundBy, via } = result.remembered;
            const stored = await jobOffers.get(jobOfferId);
            if (!stored?.source.url) return toCapture();
            const employerLookup: EmployerLookupOutcome = { found: { site: hostOf(stored.source.url)?.replace(/^www\./, "") ?? "", foundBy, ...(via ? { via } : {}) }, remembered: true };
            if (seenHere.has(stored.id) || (await readings.alreadyThere(email.candidateId, stored.id))) {
              seenHere.add(stored.id);
              return { disposition: "seen", jobOfferId: stored.id, employerLookup };
            }
            const { id: _id, source: _source, expiredAt: _expired, employerDomain: _domain, recaptureNeeded: _recapture, jobBoardAlias: _alias, ...details } = stored;
            void [_id, _source, _expired, _domain, _recapture, _alias];
            return toScore(offer, stored.source.url, details, part, { employerLookup });
          }
          // Its Provenance names the job board's domain beside the employer's (whose address the capture adds).
          part.site(link);
          return toScore(offer, result.found.url, result.found.details, part, {
            alias: { link, foundBy: result.foundBy, ...(result.via ? { via: result.via } : {}) },
            employerLookup: { found: { site: result.site, foundBy: result.foundBy, ...(result.via ? { via: result.via } : {}) } },
            ...(result.found.employerUrl ? { employerUrl: result.found.employerUrl } : {}),
          });
        };
        /**
         * An alert's offer the Candidate already has, by its link (its Job Offer's address, or its Job board alias, #1319):
         * « déjà vue » without reading its source again nor looking it up. Only a lookup: the deduplication step below,
         * after the reading, is the one the Provenance records.
         */
        const alreadySeen = async (link: string): Promise<Planned | null> => {
          const stored = await jobOffers.findBySourceUrl(link);
          if (!stored || !(seenHere.has(stored.id) || (await readings.alreadyThere(email.candidateId, stored.id)))) return null;
          seenHere.add(stored.id);
          return { disposition: "seen", jobOfferId: stored.id };
        };
        for (const offer of offers) {
          const link = emailOfferLink(offer, text);
          const host = link ? hostOf(link) : offer.link ? hostOf(offer.link) : null;
          if (host && isForbiddenSite(host, forbiddenSites)) {
            if (link && kind === "alert") planned.push((await alreadySeen(link)) ?? (await atEmployer(offer, link)));
            else if (link) planned.push({ disposition: "to_capture" as const, title: offer.title, link, employer: companyOf(offer) });
            continue;
          }
          const part = run.part();
          let details = detailsOf(offer);
          let sourceUrl = link;
          if (kind === "alert") {
            // Missing/ambiguous links use the bounded email retry, never an invented association. The last try leaves
            // out only that offer: no Job Offer reduced to its title, and the email's other offers are still recorded.
            if (!link) {
              if (!lastTry) throw new Error("Email alert has no unambiguous offer link");
              linkless += 1;
              continue;
            }
            const seen = await alreadySeen(link);
            if (seen) {
              planned.push(seen);
              continue;
            }
            try {
              const source = await part.step({ tool: pageReadTool(link) }, () => readSource(link, part.ai));
              details = source.details;
              sourceUrl = source.url;
              part.site(source.url);
            } catch (error) {
              // A site that did not answer may on the next try; a refusal, or the last try, is explicitly À capturer
              // (once looked for at its employer): no misleading score, no invented full posting.
              if (!lastTry && isRetryableSourceFailure(error)) throw error;
              planned.push(await atEmployer(offer, link));
              continue;
            }
          }
          planned.push(toScore(offer, sourceUrl, details, part));
        }
        // Every offer of an alert left without its link: nothing was read, the email fails rather than reads « autre ».
        if (linkless > 0 && planned.length === 0) throw new Error("Email alert has no unambiguous offer link");
        const profiles = await activeProfiles(email.candidateId);
        const matched = await Promise.all(planned.map((plan) => plan.disposition === "candidate" ? plan.part.step({ rule: "match_score" }, () => bestProfile(plan.details, profiles)) : null));

        const recorded: ReadEmailOffer[] = [];
        const inThisEmail = new Set<string>(seenHere);
        for (const [index, plan] of planned.entries()) {
          if (plan.disposition !== "candidate") {
            recorded.push(plan);
            continue;
          }
          const part = plan.part;
          if (plan.link) part.site(plan.link);
          const privateTo = kind === "recruiter" ? email.candidateId : undefined;
          // Deduplication, before the Candidate sees anything: the Job Offer stored for this link, and whether it is already there for them.
          const known = await part.step({ rule: "offer_dedup" }, async () => {
            const stored = plan.link && kind !== "recruiter" ? await jobOffers.findBySourceUrl(plan.link) : null;
            return stored && (inThisEmail.has(stored.id) || (await readings.alreadyThere(email.candidateId, stored.id))) ? stored.id : null;
          });
          /** What an Employer lookup that found it says, for Activité › Emails reçus. */
          const lookedUp = plan.employerLookup ? { employerLookup: plan.employerLookup } : {};
          if (known) {
            inThisEmail.add(known);
            if (plan.alias) await jobOffers.keepJobBoardAlias(known, plan.alias.link, plan.alias.foundBy, plan.alias.via);
            recorded.push({ disposition: "seen", jobOfferId: known, ...lookedUp });
            continue;
          }
          const { postedAt: _stated, summary, sector, subsector, ...details } = plan.details;
          void _stated;
          const captured = await jobOffers.capture(
            { source: plan.link ? { url: plan.link } : {}, ...details },
            "candidate",
            {
              postedAt: plan.postedAt,
              summary,
              sector,
              subsector,
              provenance: joinProvenance(howRead, part.provenance()) ?? undefined,
              ...(privateTo ? { privateTo } : {}),
              ...(plan.employerUrl ? { employerUrl: plan.employerUrl } : {}),
            },
          );
          if (!captured.ok) {
            // A source the Job Offers refuse (too long, malformed): the Candidate can still capture it themselves, from
            // the job board's link the email gave when it was found at its employer.
            const link = plan.alias?.link ?? plan.link;
            if (link) recorded.push({ disposition: "to_capture", title: plan.offer.title, link, employer: companyOf(plan.offer) });
            continue;
          }
          const jobOfferId = captured.jobOffer.id;
          // Found at its employer: the job board's link is its Job board alias, which the lookup memory reads (ADR-0136).
          if (plan.alias) await jobOffers.keepJobBoardAlias(jobOfferId, plan.alias.link, plan.alias.foundBy, plan.alias.via);
          // Stored just now, it may still be « même poste » as one the Candidate has, from another site (#1385).
          if (inThisEmail.has(jobOfferId) || (await readings.alreadyThere(email.candidateId, jobOfferId))) {
            inThisEmail.add(jobOfferId);
            recorded.push({ disposition: "seen", jobOfferId, ...lookedUp });
            continue;
          }
          inThisEmail.add(jobOfferId);
          // Stored earlier with the same text and an older Posting date: the 30-day rule applies to it too.
          if (!captured.created && isPostingTooOld(captured.jobOffer.postedAt, at)) {
            recorded.push({ disposition: "too_old" });
            continue;
          }
          recorded.push({ disposition: "new", jobOfferId, ...matched[index]!, ...lookedUp });
        }

        await progress.flush();
        await readings.read(id, { kind, offers: recorded });
        return { outcome: recorded.length > 0 ? "offers_found" : "other" };
      } catch (error) {
        if (email.try >= MAX_READING_TRIES) return failed(whyFailed(error));
        log(`[email-intake] Received offer email ${id} try ${email.try} of ${MAX_READING_TRIES} failed: ${whyFailed(error)}`);
        await progress.flush();
        await readings.tryFailed(id);
        throw error;
      }
    },
  };
}
