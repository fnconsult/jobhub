/**
 * A Guest session: the captured Job Offer and the Guest's CV, kept in the
 * browser's session storage only (in memory, gone when the browser closes) and
 * forgotten GUEST_RETENTION_HOURS after the session began, however often it
 * is used, so a Guest's data never lasts more than 24 hours (ADR-0003).
 * The CV never leaves the browser except to be read and scored, and the server
 * keeps neither (ADR-0003); this session is the only place it is kept.
 * So is the Guest's Acceptance of the CGU for guests (#550): sent to no one, forgotten with the rest.
 */
import { GUEST_RETENTION_HOURS, type CvContent, type JobOffer, type MatchScore } from "@jobhub/shared";
import type { GuestTermsAcceptance } from "./guest-terms";
import type { CvReadingProvenance } from "./jobbbox-api";

/** The part of chrome.storage.session this module uses. */
export interface SessionStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

/**
 * The Search Criteria read from a CV with it: the Profile the CV becomes if the Guest signs up starts from them.
 * `locations`: the one place the CV gives, or none (a Profile may have up to five, ADR-0025).
 */
export interface SearchCriteriaDraft {
  targetRole: string;
  locations: string[];
}

/** Where the work went once saved in the Candidate's account: the Application, and the Profile made from the CV, if one was. */
export interface SavedWork {
  applicationId: string;
  jobOffer: JobOffer;
  newProfile: { id: string; name: string } | null;
}

/**
 * The last Match Score, with the Job Offer and the Profile or CV it was computed for: shown again
 * rather than computed again.
 */
export type KeptMatchScore = { jobOfferId: string; matchScore: MatchScore } & ({ profileId: string } | { cv: CvContent });

export interface GuestSessionContent {
  jobOffer?: JobOffer;
  /** The Job Offer is already in the signed-in Candidate's Boîte de réception (#1319): the panel offers to open it there or follow it. */
  inOfferBox?: true;
  cv?: CvContent;
  searchCriteria?: SearchCriteriaDraft;
  /** What read the CV, when the AI did (a signed-in Candidate's): sent with the Profile made from it, to count a CV read (#926). */
  cvProvenance?: CvReadingProvenance;
  matchScore?: KeptMatchScore;
  /** The signed-in Candidate's Profile last chosen to score with: chosen first again for the next Job Offers. */
  profileId?: string;
  /** Set once the work is saved in an account (it is then all that is left), until another Job Offer is captured. */
  saved?: SavedWork;
  /**
   * The CGU version the Guest accepted before sending their first CV, and when (#550): kept here only, never sent,
   * and not carried into an account, where the Candidate accepts the CGU on their own screen (#510).
   */
  guestTerms?: GuestTermsAcceptance;
  /** When everything here is forgotten (ms since the epoch). */
  expiresAt?: number;
}

export interface GuestSession {
  /** What the session holds; empty once it has expired. */
  read(): Promise<GuestSessionContent>;
  /** Keeps the Job Offer captured; `inOfferBox`: it is already in the Candidate's Boîte de réception (#1319). */
  keepJobOffer(jobOffer: JobOffer, options?: { inOfferBox?: boolean }): Promise<void>;
  /** Keeps the CV, with the Search Criteria read from it and the reading's Provenance when the AI read it (replacing any earlier CV's). */
  keepCv(cv: CvContent, searchCriteria?: SearchCriteriaDraft, provenance?: CvReadingProvenance): Promise<void>;
  /** Keeps the Match Score, only if the session still holds the Job Offer (and, for a CV's, the CV) it was computed for. */
  keepMatchScore(kept: KeptMatchScore): Promise<void>;
  /** Remembers the Profile the signed-in Candidate chose to score with. */
  chooseProfile(profileId: string): Promise<void>;
  /** The work is saved in the Candidate's account: forgets the CV and the Job Offer, keeping only where they went (and the Profile chosen). */
  keepSaved(saved: SavedWork): Promise<void>;
  /** The Guest accepted the CGU `version` (#550), now. */
  acceptGuestTerms(version: string): Promise<void>;
  /** Forgets everything now. */
  forget(): Promise<void>;
}

const KEY = "guestSession";
const RETENTION_MS = GUEST_RETENTION_HOURS * 3_600_000;

export function createGuestSession(storage: SessionStorage, now: () => number = Date.now): GuestSession {
  async function read(): Promise<GuestSessionContent> {
    const stored = (await storage.get(KEY))[KEY] as GuestSessionContent | undefined;
    if (!stored) return {};
    if (typeof stored.expiresAt !== "number" || stored.expiresAt <= now()) {
      await storage.remove(KEY);
      return {};
    }
    return stored;
  }

  async function keep(change: Omit<GuestSessionContent, "expiresAt">, { replace = false } = {}) {
    const current = await read();
    const kept = replace ? {} : current;
    await storage.set({ [KEY]: { ...kept, ...change, expiresAt: current.expiresAt ?? now() + RETENTION_MS } });
  }

  return {
    read,
    // A kept Match Score goes with the Job Offer, and the CV or Profile, it was computed for.
    async keepJobOffer(jobOffer, { inOfferBox = false } = {}) {
      const { matchScore } = await read();
      await keep({ jobOffer, inOfferBox: inOfferBox ? true : undefined, saved: undefined, ...(matchScore?.jobOfferId === jobOffer.id ? {} : { matchScore: undefined }) });
    },
    async keepCv(cv, searchCriteria, provenance) {
      const { matchScore } = await read();
      await keep({ cv, searchCriteria, cvProvenance: provenance, ...(matchScore && "profileId" in matchScore ? {} : { matchScore: undefined }) });
    },
    // Kept only while the session still holds the Job Offer and CV it was computed for: a score
    // that comes back after the session was forgotten, expired or moved on never brings it back.
    async keepMatchScore(matchScore) {
      const { jobOffer, cv } = await read();
      if (jobOffer?.id !== matchScore.jobOfferId) return;
      if ("cv" in matchScore && (!cv || !sameCv(cv, matchScore.cv))) return;
      await keep({ matchScore });
    },
    chooseProfile: (profileId) => keep({ profileId }),
    acceptGuestTerms: (version) => keep({ guestTerms: { version, acceptedAt: now() } }),
    async keepSaved(saved) {
      const { profileId } = await read();
      await keep({ saved, profileId }, { replace: true });
    },
    forget: () => storage.remove(KEY),
  };
}

/** The CV is kept as read; any change to it (another CV, or the same one read again differently) is another CV. */
export function sameCv(a: CvContent, b: CvContent): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
