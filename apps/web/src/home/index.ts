import { todayLines, type TodayLine } from "@jobhub/shared/today";
import type { CandidateReads } from "../candidate-reads";

/**
 * The home page's card on the web (#983), in its Introduction, the app's own (#979), one model of the home page for both
 * (ADR-0070, ADR-0076): « Votre point du jour » for a Candidate with a Profile, its lines only what calls for their
 * action; « Pour commencer » for one without.
 */
export type HomeCard = { kind: "today"; lines: TodayLine[] } | { kind: "start" };

/** What the card reads: the app's GETs (#684), from the same module, so the web and the app cannot disagree. */
export type HomeCardReads = Pick<CandidateReads, "profiles" | "offersToHandle" | "agenda" | "applications" | "coachConversations">;

/** A read that failed, as the app has it: its line is left out, the others are shown. */
async function orNothing<T>(read: Promise<T>, what: string): Promise<T | undefined> {
  try {
    return await read;
  } catch (error) {
    console.error(`[home] could not read ${what}`, error);
    return undefined;
  }
}

/**
 * The Candidate's card at `now`, as the app reads it: the Profiles first, and none when they could not be read (not the
 * wrong card); then « Pour commencer » without any, or « Votre point du jour » from the Offer box's offers à traiter, the
 * upcoming Agenda, Mes candidatures and the Free conversations (the app's drawer), none when it has no line. Never fails
 * the page.
 */
export async function readHomeCard(reads: HomeCardReads, candidateId: string, now: Date): Promise<HomeCard | null> {
  const profiles = await orNothing(reads.profiles(candidateId), "the Profiles");
  if (!profiles) return null;
  if (profiles.length === 0) return { kind: "start" };
  const [offers, agenda, applications, conversations] = await Promise.all([
    orNothing(reads.offersToHandle(candidateId), "the offers à traiter"),
    orNothing(reads.agenda(candidateId), "the Agenda"),
    orNothing(reads.applications(candidateId), "the Applications"),
    orNothing(reads.coachConversations(candidateId, { free: true }), "the Free conversations"),
  ]);
  const lines = todayLines({ offersToHandle: offers?.toHandle, agenda, applications, conversations }, now);
  return lines.length ? { kind: "today", lines } : null;
}
