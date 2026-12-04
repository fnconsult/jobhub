import { NextResponse } from "next/server";
import { stepLabel } from "@jobhub/shared";
import { getCurrentCandidate, isFromTrustedOrigin } from "@/auth/server";
import { getCoachConversations } from "@/coach-conversations/server";
import type { CoachProposalsDisplay } from "@/coach-proposals-display";
import { getCoachProposalsDisplays } from "@/coach-proposals-display/server";
import type { CoachEvent, SendResult } from "@/coach-conversations";
import { guardrailLanguage } from "@/guardrails";
import { localeOf } from "@/i18n/server";
import { ndjsonResponse } from "@/ndjson";

/** 499: the Candidate stopped the reply (#328), as proxies log a request its client closed. */
const STATUS = { invalid: 400, not_found: 404, unavailable: 503, stopped: 499 } as const;

/**
 * The Candidate's next message in a Coach Conversation, and the AI Coach's reply, both saved.
 * Body: { conversationId?, subject?: { kind, id }, message, focus?: { kind: "profile" | "application" | "job_offer" | "job_search" | "job_digest" | "agenda", id, profileId? }, helpArticle?: { id, title }, route? };
 * `subject` (ADR-0070, #600), never with `conversationId`: the message goes to that Subject's conversation (an object of the Candidate's,
 * `{ kind: "application" | "profile" | "job_search" | "job_digest", id }`, or a Sidebar menu, `{ kind: "menu", id: "applications" | "jobSearches" |
 * "agenda" | "humanCoaches" }`), which this first message starts if it has none; 404 when the object is not the Candidate's. A retired menu
 * (`RETIRED_MENUS`: « jobDigests », ADR-0124) starts none and takes no message: 400.
 * `route`: the address of the page in view (#344); a question the help missed is kept with its route pattern alone, never linked to the Candidate.
 * `helpArticle`: the Help Article the Candidate read just before asking (#342); the AI Coach is told its title alone, and it is never saved.
 * With neither, a new Free conversation starts, attached to the Profile in view (or `profileId`, the one the page shows).
 * A Guardrail message answers in the Candidate's Interface Language; `blocked` says whether the message and the reply are Blocked messages (#228).
 * A link in the message is read as a Job Offer: `jobOffer` is then the reply's Job Offer card { id, title, employer?, followed }.
 * `provenance` says what served the reply (#327) and `at` when it was saved, for the line under it; `sent`, what it sent in all its
 * AI calls (#805) { calls, turns, rounds, inputTokens, cachedInputTokens, outputTokens }, tokens only, or null when none was kept.
 * `couldNotAnswer`: the AI Coach could not answer the question (#345): the Coach Panel offers « Poser la question à l'équipe » at once.
 * `context`: the conversation's Context bar's figures once the message is saved (#607): { messages, tokens, limits, split, upgrade, reply }:
 * `limits`, the Coach context limits of the Candidate's Plan (ADR-0078, #731) { coachContextMessages, coachContextTokens }, null
 * being unlimited; `split`, the latest reply's estimate by category { messages, instructions, profile, advice, sources }, or null;
 * `upgrade`, once nearly full, the next offered Plan whose limits allow more { plan, name: { fr, en } }, or null (#732);
 * `reply`, what the latest reply sent in all its AI calls (#790), as `sent` is, or null.
 * `cards`: the Action Cards of the Coach proposals the reply makes (#715), under it (CoachProposalCard); absent when none.
 * `proposalsDisplay`, with `cards`: the Candidate's « Propositions du coach » (#717), "card" or "form" (the first card's
 * form opens by itself in the Work Pane).
 * `redirect`: the Typed redirect the reply gives (ADR-0114) { page, section, object, href }, built by the server, shown under
 * it as a link; absent when it gives none.
 * 200 { conversation, reply, blocked: { message, reply }, jobOffer?, provenance, at, sent, couldNotAnswer, context, cards?, proposalsDisplay?, redirect? } · 400 { error: "invalid" } · 401 · 403 · 404 { error: "not_found" }
 * · 503 { error: "unavailable", reason } (its Failure Reason, never the technical message) · 499 { error: "stopped", conversation, context }.
 *
 * Live (#328), with `Accept: application/x-ndjson`: 200, one JSON event per line as the reply runs:
 *   { type: "conversation", conversation }      the conversation the message goes to (a new one is named already)
 *   { type: "step_started", id, step, label }   a step starts: its Activity (`step.activity`) and what it is called (`label`, see stepLabel)
 *   { type: "step_ended", id, step }            it ends: its tokens, time and Outcome
 * then one of { type: "reply", ...the 200 body } · { type: "failed", error, reason? } · { type: "stopped", conversation }.
 * Aborting the request is the Stop: every AI call of the reply is aborted, and only the Candidate's message is saved.
 */
export async function POST(request: Request) {
  if (!isFromTrustedOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body: unknown = await request.json().catch(() => undefined);
  const send = (signal: AbortSignal, onEvent?: (event: CoachEvent) => void) =>
    getCoachConversations().send(candidate.id, body, { language: guardrailLanguage(localeOf(candidate)), signal, ...(onEvent ? { onEvent } : {}) });

  if (request.headers.get("accept")?.includes("application/x-ndjson")) {
    return ndjsonResponse(request.signal, async (write, signal) => {
      const result = await send(signal, (event) => write(event.type === "step_started" ? { ...event, label: stepLabel(event.step) } : event));
      write(finalEvent(result, await displayOf(candidate.id, result)));
    });
  }
  const result = await send(request.signal);
  if (result.ok) return NextResponse.json(replyOf(result, await displayOf(candidate.id, result)));
  return NextResponse.json(failureOf(result), { status: STATUS[result.error] });
}

/** The Candidate's « Propositions du coach » (#717), read only when the reply proposes something; unread, the cards alone show. */
async function displayOf(candidateId: string, result: SendResult): Promise<CoachProposalsDisplay | null> {
  if (!result.ok || !result.cards?.length) return null;
  return getCoachProposalsDisplays()
    .of(candidateId)
    .catch(() => null);
}

function replyOf({ conversation, reply, blocked, jobOffer, provenance, at, sent, couldNotAnswer, context, cards, redirect }: Extract<SendResult, { ok: true }>, proposalsDisplay: CoachProposalsDisplay | null) {
  return {
    conversation,
    reply,
    blocked,
    ...(jobOffer ? { jobOffer } : {}),
    provenance,
    at,
    sent,
    couldNotAnswer,
    context,
    ...(cards ? { cards } : {}),
    ...(cards && proposalsDisplay ? { proposalsDisplay } : {}),
    ...(redirect ? { redirect } : {}),
  };
}

function failureOf(result: Extract<SendResult, { ok: false }>) {
  if (result.error === "stopped") return { error: result.error, conversation: result.conversation, context: result.context };
  if (result.error === "unavailable") return { error: result.error, reason: result.reason };
  return { error: result.error };
}

/** The stream's last event: the reply, its failure, or the Stop. */
function finalEvent(result: SendResult, proposalsDisplay: CoachProposalsDisplay | null) {
  if (result.ok) return { type: "reply", ...replyOf(result, proposalsDisplay) };
  return { type: result.error === "stopped" ? "stopped" : "failed", ...failureOf(result) };
}
