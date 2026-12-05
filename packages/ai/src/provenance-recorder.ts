/**
 * The ProvenanceRecorder (ADR-0034, #319 §3–4): the steps of one AI action, as they run and as they are stored
 * in its result's Provenance. It wraps the AI layer, the way Job discovery's `costing` wrapper does, and times
 * the Tools and rules the action calls.
 *
 *   const recorder = createProvenanceRecorder(ai, { onEvent, signal });   // the action starts; its Stop stops every AI call
 *   await recorder.ai.generate({ task: "writing", ... });          // an AI step, its task's Activity
 *   await recorder.aiFor("read_job_page").generate({ ... });       // a feature step's own Activity
 *   await recorder.step({ tool: "france-travail" }, () => ...);    // a Tool call, timed
 *   await recorder.step({ tool: "applications", proposes: true }, () => ...);   // a Coach Action that proposes (#713)
 *   await recorder.step({ rule: "match_score" }, () => ...);       // rules, timed
 *   recorder.site(offer.sourceUrl);                                 // a Provenance site, through the link filter
 *   onProvenanceSite((link) => queueLogo(link));                   // each web site an action records, once (#1269)
 *   row.provenance = recorder.provenance();                        // what is stored, with the wall-clock time
 *   const offer = recorder.part();                                  // one part (a Job Offer's reading): its own
 *                                                                    // Provenance, its steps the action's too
 *
 * Each call emits `step_started` and `step_ended` to `onEvent`, unfolded; the stored Provenance folds repeated
 * calls per Activity, AI task, Tool or rule, provider, endpoint, model and Outcome into one step with a count,
 * their tokens and durations summed, so a Job Search stays a few dozen steps. A step that fails or is stopped is
 * recorded so, and its error rethrown. A sink that throws never stops the action.
 */
import {
  failureOf,
  MAX_SEEN,
  provenanceLink,
  siteDomainOf,
  storableProvenance,
  type Activity,
  type Provenance,
  type ProvenanceEvent,
  type ProvenanceRule,
  type ProvenanceSite,
  type ProvenanceStep,
  seenStored,
  type SeenName,
  type StartedStep,
  type StepOutcome,
} from "@jobhub/shared";
import { activityOf, FEATURE_STEPS, type FeatureStep, type StepTool } from "./activity";
import type { AiLayer, GenerateResult, SearchResult } from "./ai-layer";
import type { TextTask } from "./types";

export interface ProvenanceRecorderOptions {
  /** Where each step's start and end go, as they happen: the action's response stream, or its run row. */
  onEvent?: (event: ProvenanceEvent) => void;
  /** Default: the system clock. The action starts when the recorder is made. */
  now?: () => Date;
  /**
   * Stops the action (#328): every AI call through the recorder is sent with it, besides the call's own, so once it
   * aborts each call rejects and is recorded stopped (Failure Reason `stopped` in AI Usage).
   */
  signal?: AbortSignal;
}

export interface ProvenanceRecorder {
  /** The AI layer, each of its calls a step with its AI task's Activity. */
  readonly ai: AiLayer;
  /** The AI layer, each of its calls a step with this feature step's Activity. */
  aiFor(featureStep: FeatureStep): AiLayer;
  /**
   * Runs a Tool call or rules as one step, timed; returns what `run` returns, or rethrows. `proposes`: a Coach Action
   * that proposes a change (ADR-0077), its step said so and folded apart from its group's reads.
   */
  step<T>(
    subject: { tool: StepTool; proposes?: true; action?: string } | { rule: ProvenanceRule },
    run: () => T | Promise<T>,
    /** A Coach Action's: what it read or proposed on, from what `run` returned, kept on its ended step (#788). */
    seen?: (value: T) => readonly SeenName[] | undefined,
  ): Promise<T>;
  /** Adds a page the result was built from to its Provenance sites; a link the link filter refuses is left out. */
  site(link: string): void;
  /** The Provenance so far, as it may be stored: steps folded, the wall-clock time until now. */
  provenance(): Provenance;
  /**
   * A recorder for one part of the action from now on (a Job Offer's search and reading, within a Job Search):
   * its own Provenance, starting now, while each of its steps and sites is also the action's, its events emitted
   * with the action's ids to the action's sink.
   */
  part(): ProvenanceRecorder;
}

type Subject = { kind: "ai"; task: TextTask | "web_search" } | { kind: "tool"; tool: StepTool; proposes?: true; action?: string } | { kind: "rules"; rule: ProvenanceRule };

/** What an AI call that worked says of itself. */
type CallFacts = Pick<GenerateResult | SearchResult, "provider" | "endpoint" | "model" | "usage" | "durationMs" | "outcome"> & Pick<GenerateResult, "euAiConsent">;

/**
 * Who hears of each web site an action's Provenance records: one set per process, kept on `globalThis` so that a
 * server whose bundles each hold their own copy of this module (Next.js' instrumentation and its routes) shares it.
 */
const siteListeners: Set<(link: string) => void> = ((globalThis as Record<symbol, unknown>)[Symbol.for("jobhub.provenance-site-listeners")] ??= new Set()) as Set<
  (link: string) => void
>;

/**
 * Tells `listener` of each web site any action records in its Provenance, once per action, by the first link read
 * there: the logo store queues its logo (ADR-0126, #1269). Never the Candidate's own pages. A listener that throws
 * never stops the action. Returns what stops it listening.
 */
export function onProvenanceSite(listener: (link: string) => void): () => void {
  siteListeners.add(listener);
  return () => void siteListeners.delete(listener);
}

function tellSite(link: string) {
  for (const listener of siteListeners) {
    try {
      listener(link);
    } catch {
      // A logo is a convenience: the action goes on without it.
    }
  }
}

export function createProvenanceRecorder(ai: AiLayer, options: ProvenanceRecorderOptions = {}): ProvenanceRecorder {
  const now = options.now ?? (() => new Date());
  let lastId = 0;
  const action: Action = {
    now,
    signal: options.signal,
    nextId: () => ++lastId,
    emit(event) {
      try {
        options.onEvent?.(event);
      } catch {
        // The live view is a convenience: the action goes on without it.
      }
    },
  };
  return recorderOf(ai, action, []);
}

/** What the recorders of one action share: its clock, its Stop, its event ids and its sink. */
interface Action {
  now: () => Date;
  /** The action's Stop: every AI call of every recorder of the action (its parts too) is sent with it. */
  signal?: AbortSignal;
  nextId: () => number;
  emit: (event: ProvenanceEvent) => void;
}

/** What one recorder keeps: its steps (unfolded) and its sites. */
interface Kept {
  steps: ProvenanceStep[];
  sites: ProvenanceSite[];
}

/** A recorder from now on, keeping its steps and sites, and those of `wider` (the action's, when it is a part). */
function recorderOf(ai: AiLayer, action: Action, wider: readonly Kept[]): ProvenanceRecorder {
  const { now, emit } = action;
  const startedAt = now();
  const own: Kept = { steps: [], sites: [] };
  const all = [own, ...wider];

  /** Runs one step: its start and end emitted, the ended step kept. `ended` builds it from what `run` returned. */
  async function record<T>(
    subject: Subject,
    activity: Activity,
    run: () => T | Promise<T>,
    ended: (value: T) => Partial<ProvenanceStep> & { names?: readonly (string | null)[] },
    signal?: AbortSignal,
  ): Promise<T> {
    const id = action.nextId();
    const start = now();
    const started = { ...subject, activity, at: start.toISOString() } as StartedStep;
    emit({ type: "step_started", id, step: started });
    const end = (outcome: StepOutcome, { names, ...facts }: Partial<ProvenanceStep> & { names?: readonly (string | null)[] } = {}) => {
      const step = { ...started, ms: Math.max(0, now().getTime() - start.getTime()), outcome, count: 1, ...facts } as ProvenanceStep;
      for (const kept of all) kept.steps.push(step);
      // The names a Coach Action saw go with the live event only, never into the kept step (ADR-0034).
      emit({ type: "step_ended", id, step, ...(names ? { names } : {}) });
    };
    let value: T;
    try {
      value = await run();
    } catch (error) {
      end(signal?.aborted || failureOf(error).reason === "stopped" ? "stopped" : "failed");
      throw error;
    }
    end("ok", ended(value));
    return value;
  }

  /** An AI call's facts, as its step keeps them: input counts the cached input. */
  const callStep = (call: CallFacts): Partial<ProvenanceStep> => ({
    provider: call.provider,
    endpoint: call.endpoint,
    model: call.model,
    tokens: { input: call.usage.inputTokens + (call.usage.cachedInputTokens ?? 0), output: call.usage.outputTokens },
    ms: Math.round(call.durationMs),
    outcome: call.outcome,
    ...(call.euAiConsent ? { euAiConsent: true as const } : {}),
  });
  /** A call that returns a call that may have failed (null) instead of throwing. */
  const maybeCall = (call: CallFacts | null): Partial<ProvenanceStep> => (call ? callStep(call) : { outcome: "failed" });

  /** The request with the action's signal besides its own. */
  function stoppable<R extends { signal?: AbortSignal }>(request: R): R {
    const stop = action.signal;
    if (!stop) return request;
    return { ...request, signal: request.signal ? AbortSignal.any([request.signal, stop]) : stop };
  }

  function layer(activity?: Activity): AiLayer {
    const as = (task: TextTask | "web_search") => activity ?? activityOf({ kind: "ai", task });
    const searched = (request: { signal?: AbortSignal }, send: () => Promise<SearchResult>) => record({ kind: "ai", task: "web_search" }, as("web_search"), send, callStep, request.signal);
    return {
      generate: (request) => {
        const sent = stoppable(request);
        return record({ kind: "ai", task: request.task }, as(request.task), () => ai.generate(sent), callStep, sent.signal);
      },
      planJobSearch: (request) => record({ kind: "ai", task: "job_titles" }, as("job_titles"), () => ai.planJobSearch(request), (plan) => maybeCall(plan.call)),
      searchWeb: (request) => {
        const sent = stoppable(request);
        return searched(sent, () => ai.searchWeb(sent));
      },
      searchCompany: (request) => {
        const sent = stoppable(request);
        return searched(sent, () => ai.searchCompany(sent));
      },
      lookUpWeb: (request) => {
        const sent = stoppable(request);
        return record({ kind: "ai", task: "web_search" }, as("web_search"), () => ai.lookUpWeb(sent), (found) => callStep(found.call), sent.signal);
      },
      searchCompanyNews: async (request) => (await recordedNews(request)).articles,
      searchCompanyNewsWithCall: (request) => recordedNews(request),
      agentModels: (task) => ai.agentModels(task),
      searchModels: () => ai.searchModels(),
      webSearchAvailable: (route) => ai.webSearchAvailable(route),
      // An Eval Run's calls are no Candidate's content: nothing to keep.
      forEval: () => ai.forEval(),
    };
    function recordedNews(request: Parameters<AiLayer["searchCompanyNewsWithCall"]>[0]) {
      const sent = stoppable(request);
      return record({ kind: "ai", task: "web_search" }, as("web_search"), () => ai.searchCompanyNewsWithCall(sent), (news) => maybeCall(news.call), sent.signal);
    }
  }

  return {
    ai: layer(),
    aiFor: (featureStep) => layer(FEATURE_STEPS[featureStep]),
    step(subject, run, seen) {
      const kind: Subject =
        "tool" in subject
          ? { kind: "tool", tool: subject.tool, ...(subject.proposes ? { proposes: true as const } : {}), ...(subject.action ? { action: subject.action } : {}) }
          : { kind: "rules", rule: subject.rule };
      return record(kind, activityOf(kind), run, (value) => {
        const objects = seen?.(value)?.slice(0, MAX_SEEN);
        if (!objects || objects.length === 0) return {};
        return { seen: objects.map(seenStored), names: objects.map((object) => ("name" in object && object.name ? object.name : null)) } as Partial<ProvenanceStep> & {
          names: (string | null)[];
        };
      });
    },
    site(link) {
      const kept = provenanceLink(link);
      if (!kept) return;
      // The action's own sites (the widest recorder's): a web site new to them is told to whoever listens.
      const actionSites = all.at(-1)!.sites;
      const known = actionSites.length;
      for (const { sites } of all) {
        const site: ProvenanceSite = kept.startsWith("/") ? siteOf(sites, { kind: "candidate", links: [] }) : siteOf(sites, { kind: "web", domain: siteDomainOf(kept), links: [] });
        if (!site.links.includes(kept)) site.links.push(kept);
      }
      if (actionSites.length > known && actionSites.at(-1)!.kind === "web") tellSite(kept);
    },
    provenance: () =>
      storableProvenance({
        v: 1,
        steps: folded(own.steps),
        sites: structuredClone(own.sites),
        startedAt: startedAt.toISOString(),
        wallMs: Math.max(0, now().getTime() - startedAt.getTime()),
      }),
    part: () => recorderOf(ai, action, all),
  };
}

/** The site already listed that `site` is (the Candidate's, or the same domain), else `site`, added. */
function siteOf(sites: ProvenanceSite[], site: ProvenanceSite): ProvenanceSite {
  const listed = sites.find((other) => other.kind === site.kind && (other.kind === "candidate" || (site.kind === "web" && other.domain === site.domain)));
  if (listed) return listed;
  sites.push(site);
  return site;
}

/** What a step is, for folding: two calls alike in all of it are one step. */
function foldKey(step: ProvenanceStep): string {
  const what = step.kind === "ai" ? [step.task, step.provider, step.endpoint, step.model, step.euAiConsent === true] : step.kind === "tool" ? [step.tool, step.proposes === true, step.action ?? null] : [step.rule];
  return JSON.stringify([step.kind, step.activity, step.outcome, ...what]);
}

/** Repeated calls folded into one step each, in the order of their first: count, tokens and ms summed, the first start kept. */
function folded(steps: readonly ProvenanceStep[]): ProvenanceStep[] {
  const byKey = new Map<string, ProvenanceStep>();
  for (const step of steps) {
    const key = foldKey(step);
    const into = byKey.get(key);
    if (!into) {
      byKey.set(key, structuredClone(step));
      continue;
    }
    into.count += step.count;
    into.ms += step.ms;
    if (into.kind === "ai" && step.kind === "ai" && step.tokens) {
      into.tokens = { input: (into.tokens?.input ?? 0) + step.tokens.input, output: (into.tokens?.output ?? 0) + step.tokens.output };
    }
    // What each call of a Coach Action saw, in order, once each, up to MAX_SEEN (#788).
    if (into.kind === "tool" && step.kind === "tool" && step.seen) {
      const all = [...(into.seen ?? []), ...step.seen];
      const once = all.filter((object, index) => all.findIndex((other) => JSON.stringify(other) === JSON.stringify(object)) === index);
      into.seen = once.slice(0, MAX_SEEN);
    }
  }
  return [...byKey.values()];
}
