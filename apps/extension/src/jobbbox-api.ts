/**
 * The web app's API as the extension uses it for a Capture, a Match Score and
 * saving the captured Job Offer as an Application. Every request carries the browser's session cookie (the extension's
 * host permission on the web app), so a signed-in Candidate is recognised and a
 * Guest is not. Problems come back as results, never exceptions.
 * Every request states the API Version this build speaks (#564); one the web app no longer serves (426) is told to
 * `update` (src/extension-update.ts) and comes back "unreachable": the Side Panel then asks for the update instead.
 * Any other call that fails (4xx, 5xx, the network) is told to `failed`, which reports it to Jobbbox (#924).
 */
import { distinctLocations, type CvContent, type JobOffer, type LinkedInReading, type MatchScore } from "@jobhub/shared";
import { API_VERSION_HEADERS, updateRequiredBy, type ExtensionUpdate } from "./extension-update";
import type { SearchCriteriaDraft } from "./guest-session";
import type { CguVersion } from "./guest-terms";
import type { CapturedJobOffer } from "./job-page";

/** Why a CV file could not be read (the web app's CV file error codes), or the web app could not be reached. */
export type ReadCvError = "unsupported_format" | "too_large" | "unreadable" | "empty" | "unreachable";

/**
 * What read a CV, as the web app tells it (its Provenance, #335), when the AI did: a signed-in Candidate's CV, never a Guest's
 * (read by rules, ADR-0003). Opaque here: passed back as is with the Profile made from that CV, which keeps it and counts it as
 * a CV read in the Candidate's Consumption (#926).
 */
export type CvReadingProvenance = Readonly<Record<string, unknown>>;

export type Result<T, E extends string> = ({ ok: true } & T) | { ok: false; error: E };

/** What the web app tells a Candidate whose Plan Quota is used up: the message, and the link to a Plan that allows more (no action when none does). */
export interface UpgradePrompt {
  message: string;
  action: string | null;
  /** Path on the web app (the subscription page). */
  href: string;
}

export interface JobbboxApi {
  /**
   * Stores the captured Job Offer, or returns the one already stored for this posting (at a job board's address that
   * is its Job board alias, the one found at its employer's, ADR-0136). `inOfferBox`: it is already in the signed-in
   * Candidate's Boîte de réception (#1319). "refused": the web app does not
   * recognise this installation (403: its chrome-extension:// origin is not in EXTENSION_ORIGINS, as for a zip loaded
   * unpacked from a folder whose id it does not list), whatever the page; "invalid": the posting itself was refused.
   */
  capture(jobOffer: CapturedJobOffer): Promise<Result<{ jobOffer: JobOffer; inOfferBox?: true }, "invalid" | "refused" | "unreachable">>;
  /** Reads a CV file (PDF or .docx), and the Search Criteria it suggests, with the reading's Provenance when the AI read it. The web app keeps nothing. */
  readCv(file: File): Promise<Result<{ cv: CvContent; searchCriteria: SearchCriteriaDraft; provenance?: CvReadingProvenance }, ReadCvError>>;
  /**
   * The Match Score of a Job Offer against one of the signed-in Candidate's Profiles (its Master CV and
   * Search Criteria), or against a CV and the Search Criteria read from it.
   * "job_offer_gone" (a CV): the Job Offer has been forgotten since. "not_found" (a Profile): the Job Offer
   * or the Profile is gone. "signed_out" (a Profile): nobody is signed in any more.
   * "quota_exceeded": the signed-in Candidate's Plan allows no more Match Scores this week.
   */
  score(
    jobOfferId: string,
    against: ScoreAgainst,
  ): Promise<
    | Result<{ matchScore: MatchScore }, "job_offer_gone" | "not_found" | "signed_out" | "failed" | "unreachable">
    | { ok: false; error: "quota_exceeded"; prompt: UpgradePrompt }
  >;
  /** The signed-in Candidate's active Profiles, oldest first. "signed_out": nobody is signed in on the web app. */
  profiles(): Promise<Result<{ profiles: ProfileOption[] }, "signed_out" | "unreachable">>;
  /**
   * Saves a CV and its Search Criteria as a new Profile of the signed-in Candidate; with the Provenance of the CV's reading,
   * when the AI read it, the web app counts a CV read in their Consumption (#926).
   * "invalid": the Search Criteria lack a target role or a location.
   * "plan_quota_reached": their Plan allows no more Profiles (with the Upgrade Prompt, if a Plan allows more).
   */
  createProfile(
    cv: CvContent,
    searchCriteria: SearchCriteriaDraft,
    provenance?: CvReadingProvenance,
  ): Promise<
    | Result<{ profileId: string }, "invalid" | "signed_out" | "failed" | "unreachable">
    | { ok: false; error: "plan_quota_reached"; prompt: UpgradePrompt | null }
  >;
  /**
   * Saves a Job Offer as an Application ("À postuler") with one of the Candidate's Profiles,
   * or returns the one they already have for it. "not_found": the Job Offer or the Profile is gone.
   */
  saveApplication(jobOfferId: string, profileId: string): Promise<Result<{ applicationId: string }, "not_found" | "signed_out" | "failed" | "unreachable">>;
  /**
   * The CGU version in effect, which the Guest's box names (#550), or null while none is. A plain read, the same for
   * everyone: nothing of the Guest's Acceptance is sent.
   */
  cguInEffect(): Promise<Result<{ cgu: CguVersion | null }, "unreachable">>;
  /**
   * Whether the signed-in Candidate may read a LinkedIn page from here (ADR-0119, #1164): LINKEDIN_READING_ENABLED, never
   * in Production before #1160. False for anyone signed out, and whenever the web app does not say yes.
   */
  linkedInReading(): Promise<boolean>;
  /**
   * Sends what was read of a LinkedIn page on the Candidate's click (src/linkedin-page.ts): Jobbbox keeps each person's
   * name, role and company as contacts of the Application or Target Company of that company, and says where.
   * "disabled": the reading is switched off; "refused": not from this installation; "invalid": not a Reading.
   */
  keepLinkedInReading(reading: LinkedInReading): Promise<Result<LinkedInReadingKept, "disabled" | "signed_out" | "refused" | "invalid" | "unreachable">>;
}

/** Where the people of a LinkedIn Reading went: how many the page named, how many were kept, and with what. */
export interface LinkedInReadingKept {
  company: string;
  peopleRead: number;
  peopleKept: number;
  filedIn: { kind: "application" | "target_company"; id: string; name: string }[];
}

/** What a Job Offer is scored against: one of the signed-in Candidate's Profiles, or a CV (with the Search Criteria read from it). */
export type ScoreAgainst = { profileId: string } | { cv: CvContent; searchCriteria?: SearchCriteriaDraft };

/** One of the Candidate's Profiles, as offered to choose from. */
export interface ProfileOption {
  id: string;
  name: string;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const CV_ERRORS = new Set<string>(["unsupported_format", "too_large", "unreadable", "empty"]);

function upgradePromptIn(body: Record<string, unknown>): UpgradePrompt | null {
  const prompt = body.prompt as Record<string, unknown> | undefined;
  if (typeof prompt?.message !== "string" || typeof prompt.href !== "string") return null;
  return { message: prompt.message, action: typeof prompt.action === "string" ? prompt.action : null, href: prompt.href };
}

/** The web app requires both a target role and a location in Search Criteria: those read from a CV are sent only then. */
function scoreRequest(against: ScoreAgainst) {
  if ("profileId" in against) return { profileId: against.profileId };
  const { cv, searchCriteria } = against;
  return searchCriteria?.targetRole.trim() && distinctLocations(searchCriteria.locations).length > 0 ? { cv, searchCriteria } : { cv };
}

/** The places of a CV draft's Search Criteria; a web app from before ADR-0025 sends one `location`. */
function draftLocations(criteria: Record<string, unknown>): string[] {
  if (Array.isArray(criteria.locations)) return distinctLocations(criteria.locations.filter((place): place is string => typeof place === "string"));
  return distinctLocations([String(criteria.location ?? "")]);
}

/** A call to the web app that failed: its route and HTTP status, 0 when it was never answered (#924's error reports). */
export interface FailedCall {
  route: string;
  httpStatus: number;
}

export function createJobbboxApi(
  webOrigin: string,
  fetchImpl: Fetch = (url, init) => fetch(url, init),
  update?: Pick<ExtensionUpdate, "answered">,
  failed: (call: FailedCall) => void = () => {},
): JobbboxApi {
  /** The JSON reply and its status, or null when the web app cannot be reached, or no longer serves this build. */
  async function request(path: string, init: RequestInit): Promise<{ status: number; body: Record<string, unknown> } | null> {
    let reply: { status: number; body: Record<string, unknown> };
    try {
      const response = await fetchImpl(`${webOrigin}${path}`, { ...init, headers: { ...API_VERSION_HEADERS, ...(init.headers as Record<string, string>) }, credentials: "include" });
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      reply = { status: response.status, body };
    } catch {
      failed({ route: path, httpStatus: 0 });
      return null;
    }
    const asked = updateRequiredBy(reply.status, reply.body);
    await update?.answered(asked);
    // A 4xx or 5xx is reported; an update asked is not: the Side Panel says it, and every call would report it.
    if (!asked && reply.status >= 400) failed({ route: path, httpStatus: reply.status });
    return asked ? null : reply;
  }

  const postJson = (path: string, data: unknown) =>
    request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

  return {
    async capture(jobOffer) {
      const reply = await postJson("/api/job-offers", jobOffer);
      if (!reply) return { ok: false, error: "unreachable" };
      if (reply.status === 403) return { ok: false, error: "refused" };
      if (reply.status !== 200) return { ok: false, error: "invalid" };
      const { inOfferBox, ...stored } = reply.body;
      return { ok: true, jobOffer: stored as unknown as JobOffer, ...(inOfferBox === true ? { inOfferBox: true as const } : {}) };
    },

    async readCv(file) {
      const form = new FormData();
      form.append("cv", file, file.name);
      const reply = await request("/api/cv/draft", { method: "POST", body: form });
      if (!reply) return { ok: false, error: "unreachable" };
      if (reply.status !== 200) {
        const code = String(reply.body.error);
        return { ok: false, error: CV_ERRORS.has(code) ? (code as ReadCvError) : "unreadable" };
      }
      const criteria = (reply.body.searchCriteria ?? {}) as Record<string, unknown>;
      const searchCriteria: SearchCriteriaDraft = { targetRole: String(criteria.targetRole ?? ""), locations: draftLocations(criteria) };
      const { provenance } = reply.body;
      return {
        ok: true,
        cv: reply.body.masterCv as CvContent,
        searchCriteria,
        ...(typeof provenance === "object" && provenance !== null ? { provenance: provenance as CvReadingProvenance } : {}),
      };
    },

    async score(jobOfferId, against) {
      const reply = await postJson("/api/match-score", { jobOfferId, ...scoreRequest(against) });
      if (!reply) return { ok: false, error: "unreachable" };
      if (reply.status === 404) return { ok: false, error: "profileId" in against ? "not_found" : "job_offer_gone" };
      if (reply.status === 401) return { ok: false, error: "signed_out" };
      if (reply.status === 402) {
        const prompt = upgradePromptIn(reply.body);
        if (prompt) return { ok: false, error: "quota_exceeded", prompt };
      }
      if (reply.status !== 200) return { ok: false, error: "failed" };
      return { ok: true, matchScore: reply.body as unknown as MatchScore };
    },

    async profiles() {
      const reply = await request("/api/profiles", { method: "GET" });
      if (!reply) return { ok: false, error: "unreachable" };
      if (reply.status === 401) return { ok: false, error: "signed_out" };
      if (reply.status !== 200 || !Array.isArray(reply.body)) return { ok: false, error: "unreachable" };
      return { ok: true, profiles: (reply.body as ProfileOption[]).map(({ id, name }) => ({ id, name })) };
    },

    async createProfile(cv, searchCriteria, provenance) {
      const reply = await postJson("/api/profiles", { masterCv: cv, searchCriteria, ...(provenance ? { provenance } : {}) });
      if (!reply) return { ok: false, error: "unreachable" };
      if (reply.status === 201) return { ok: true, profileId: String(reply.body.id) };
      if (reply.status === 400) return { ok: false, error: "invalid" };
      if (reply.status === 401) return { ok: false, error: "signed_out" };
      if (reply.status === 409) return { ok: false, error: "plan_quota_reached", prompt: upgradePromptIn(reply.body) };
      return { ok: false, error: "failed" };
    },

    async saveApplication(jobOfferId, profileId) {
      const reply = await postJson("/api/applications", { jobOfferId, profileId });
      if (!reply) return { ok: false, error: "unreachable" };
      if (reply.status === 200 || reply.status === 201) return { ok: true, applicationId: String(reply.body.id) };
      if (reply.status === 401) return { ok: false, error: "signed_out" };
      if (reply.status === 404) return { ok: false, error: "not_found" };
      return { ok: false, error: "failed" };
    },

    async linkedInReading() {
      const reply = await request("/api/linkedin-readings", { method: "GET" });
      return reply?.status === 200 && reply.body.enabled === true;
    },

    async keepLinkedInReading(reading) {
      const reply = await postJson("/api/linkedin-readings", reading);
      if (!reply) return { ok: false, error: "unreachable" };
      if (reply.status === 201) {
        const { company, peopleRead, peopleKept, filedIn } = reply.body;
        return {
          ok: true,
          company: String(company ?? reading.company),
          peopleRead: Number(peopleRead ?? 0),
          peopleKept: Number(peopleKept ?? 0),
          filedIn: Array.isArray(filedIn) ? (filedIn as LinkedInReadingKept["filedIn"]) : [],
        };
      }
      if (reply.status === 404) return { ok: false, error: "disabled" };
      if (reply.status === 401) return { ok: false, error: "signed_out" };
      if (reply.status === 403) return { ok: false, error: "refused" };
      return { ok: false, error: "invalid" };
    },

    async cguInEffect() {
      const reply = await request("/api/legal/cgu/in-effect", { method: "GET" });
      if (!reply || reply.status !== 200) return { ok: false, error: "unreachable" };
      const { version, url } = reply.body;
      if (version === null) return { ok: true, cgu: null };
      if (typeof version !== "string" || typeof url !== "string") return { ok: false, error: "unreachable" };
      return { ok: true, cgu: { version, url } };
    },
  };
}
