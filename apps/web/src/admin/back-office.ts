/**
 * The Back Office's writes, each recorded in the Back Office Audit (CONTEXT.md, #203).
 *
 * One deep module. `createBackOffice(database, deps)` answers:
 *  - change what the Jobbbox team runs     `createPlan`, `updatePlan`, `movePlan`, `setPlanQuotas`, `cancelQuotaReduction`,
 *                                          `createCoupon`, `deactivateCoupon`,
 *                                          `addHumanCoach`, `retireHumanCoach`
 *  - record any other Back Office write    `record`, the one seam every write goes through
 *  - record an attempt that failed         `recordFailure`, or `record` when its write is refused
 *  - record a section opened outside       `recordDenied`, at most once per Administrator, section and minute
 *    the Administrator's Back Office Roles
 *  - read the record                       `journal`, newest first, by section and by Outcome
 * and `purgeExpiredBackOfficeAudit(database, now)` (the worker, daily) and
 * `migrateBackOfficeAudit(database)`.
 *
 * A change and its entry are kept together or not at all: both go in one
 * transaction. An entry names its Administrator by Candidate id and by the email
 * they had then, so it outlives their account (the id becomes null). Secret
 * values are never recorded, only that they were replaced. An attempt that failed or was refused
 * (#263, ADR-0030) is recorded on its own, outside the write it undoes: what was tried, on which
 * target, the field at fault and its Failure Reason, never the values entered. Entries are Jobbbox's
 * operations record, not the Administrator's personal data export; they are kept
 * RETENTION_YEARS.
 */
import { cleanTechnicalMessage, FREE_PLAN, PLAN_FEATURES, type FailureReason, type CoachContextLimits, type Plan, type PlanFeature, type PlanLimits, type PlanQuotas, type TechnicalReason } from "@jobhub/shared";
import type { Pool } from "pg";
import type {
  Billing,
  Coupon,
  CouponResult,
  PlanDefinition,
  PlanResult,
} from "../billing";
import type { Queryable } from "../database/pool";
import type { AddHumanCoachResult, HumanCoaches } from "../human-coaches";
import type { QuotaReduction, QuotaReductions, ReductionError, ReductionNotice } from "../quota-reductions";
import { routes } from "../routes";
import type { BackOfficeResource, Permission } from "./access";
import { BACK_OFFICE_PAGES } from "./back-office-nav";
import { utcBefore } from "../database/before";

/** How long a Back Office Audit entry is kept. */
export const RETENTION_YEARS = 3;

/** What part of the Back Office a change was made in. */
export const BACK_OFFICE_SECTIONS = [
  "roles",
  "plans",
  "plan_quotas",
  "coupons",
  "human_coaches",
  "provider_secrets",
  "platform_settings",
  "sign_in_providers",
  "job_discovery_sources",
  "job_discovery_sites",
  "job_sites",
  // The platform's Recognised senders, on the Email intake sheet (#448).
  "recognised_senders",
  "ai_messages",
  // A Job Search opened from Activité › Recherches (#404), named by its run; and an Administrator denied the Recherches.
  "discovery_runs",
  // An Administrator denied Activité › Emails reçus (#449).
  "received_emails",
  // An Administrator denied Activité › Extension (#925).
  "extension_events",
  "coaching_playbooks",
  "eval_cases",
  "guardrails",
  "unanswered_questions",
  "signalements",
  // An Agent Key created or revoked (#1139), by its name, never its value.
  "agent_keys",
  // A recipient outside the EU switched on in Paramètres that the privacy policy in effect does not name (#548), by its Tool's id.
  "recipients_outside_eu",
  // A failed refund of a Withdrawal tried again (#511).
  "withdrawals",
  // A company's Official domain corrected, set to « Aucun logo », or its logo fetched again (#1264), by its company key.
  "company_logos",
  // A demo account signed in with the store review's sign-in code, or a wrong code typed for it (#981), by its email.
  "review_sign_in",
  // Sections only an Administrator denied entry is in (#264): the pages that change nothing.
  "eval_runs",
  "coach_message_cost",
  "ai_usage",
  "search_sites",
  "tool_pages",
  "delivery_status",
  "journal",
] as const;
export type BackOfficeSection = (typeof BACK_OFFICE_SECTIONS)[number];

export const isBackOfficeSection = (
  value: unknown,
): value is BackOfficeSection =>
  BACK_OFFICE_SECTIONS.includes(value as BackOfficeSection);

/**
 * What can be done to a secret (a Provider Secret): replaced, replaced although its
 * connection test failed ("save anyway"), or cleared (back to env). Its value is never
 * recorded, before or after.
 */
export const SECRET_ACTIONS = [
  "replaced",
  "replaced_despite_failed_test",
  "cleared",
] as const;
export type SecretAction = (typeof SECRET_ACTIONS)[number];

/**
 * What was done to the target. `retired` keeps its history (a Human Coach), `removed`
 * deletes it (a search site). `viewed`: an AI Message Log was read (#218), the only read the
 * Back Office Audit records. `validated`, `archived` and `restored`: a Playbook Version was
 * Human-validated, a Coaching Playbook archived or restored (#225). `reset`: the week's Plan Quota
 * usage of every Candidate was forgotten (ADR-0032). `scheduled`, `cancelled` and `applied`: a Quota Reduction
 * was scheduled, cancelled before its effective date, or applied on it by the worker (#514). `restored_to_default`: a Platform Setting's Back Office value was cleared
 * (« Rétablir »), env's or the code's default in use again (#299). `refused`: an attempt refused or failed (#263); `denied`: an
 * Administrator opened a section outside their Back Office Roles (#264). `switched_on`: a recipient outside the EU the privacy
 * policy in effect does not name was switched on in Paramètres (#548). `signed_in`: a demo account signed in with the store
 * review's sign-in code (#981), its actor the demo account itself. `revoked`: an Agent Key revoked (#1139). `fetched_again`:
 * a company's logo fetched again at an Administrator's word (« Récupérer à nouveau », #1264).
 */
export type BackOfficeAction =
  | "added"
  | "updated"
  | "retired"
  | "removed"
  | "tested"
  | "viewed"
  | "validated"
  | "archived"
  | "restored"
  | "restored_to_default"
  | "reset"
  | "scheduled"
  | "cancelled"
  | "applied"
  | "refused"
  | "denied"
  | "switched_on"
  | "signed_in"
  | "revoked"
  | "fetched_again"
  | SecretAction;

/** How a Back Office attempt ended (the Outcome, CONTEXT.md): the Back Office Audit only uses these two. */
export const BACK_OFFICE_OUTCOMES = ["succeeded", "failed"] as const;
export type BackOfficeOutcome = (typeof BACK_OFFICE_OUTCOMES)[number];

export const isBackOfficeOutcome = (value: unknown): value is BackOfficeOutcome => BACK_OFFICE_OUTCOMES.includes(value as BackOfficeOutcome);

export const isSecretAction = (
  action: BackOfficeAction,
): action is SecretAction => SECRET_ACTIONS.includes(action as SecretAction);

/** A value as recorded: what JSON can hold. */
export type Recorded =
  string | number | boolean | null | Recorded[] | { [key: string]: Recorded };

/** One change to record. */
export type BackOfficeChange = {
  section: BackOfficeSection;
  /** What was changed: a Plan, a Human Coach's email, an Administrator's email... */
  target: string;
} & (
  | {
      action: Exclude<BackOfficeAction, SecretAction>;
      before: Recorded;
      after: Recorded;
    }
  /** A secret was replaced or cleared: no value is recorded, before or after. */
  | { action: SecretAction }
);

/**
 * The fields an attempt in each section can fail on (#263): the only ones a BackOfficeFailure may name,
 * so the Journal has a label for every one (journal-fields.ts).
 */
export const FAILURE_FIELDS = {
  roles: ["email", "roles"],
  plans: ["stripeProductId"],
  coupons: ["code"],
  provider_secrets: ["value"],
  platform_settings: ["value"],
  sign_in_providers: ["enabled", "privateKey"],
  coaching_playbooks: ["version"],
  guardrails: ["setting"],
  signalements: ["status", "reply"],
} as const satisfies Partial<Record<BackOfficeSection, readonly string[]>>;

/** The fields an attempt in `S` can fail on. */
export type FailureField<S extends BackOfficeSection> = S extends keyof typeof FAILURE_FIELDS ? (typeof FAILURE_FIELDS)[S][number] : never;

/**
 * An attempt that failed or was refused (#263): what was `tried` on `target`, the `field` at fault, and
 * why. Never the values entered. A failed test is recorded as `tested`; anything else as `refused`.
 */
export type BackOfficeFailure = {
  [S in BackOfficeSection]: {
    section: S;
    target: string;
    tried: Exclude<BackOfficeAction, "refused" | "denied">;
    reason: FailureReason;
    field?: FailureField<S>;
    /** Its message is scrubbed of keys and cut at 500 characters before it is kept. */
    technical?: TechnicalReason;
  };
}[BackOfficeSection];

/** What `record` keeps of a write: a change, a refusal, or nothing (null). */
export type BackOfficeAttempt = BackOfficeChange | BackOfficeFailure;

const isFailure = (attempt: BackOfficeAttempt): attempt is BackOfficeFailure => "reason" in attempt;

/** The Administrator making a change, as signed in. */
export interface BackOfficeActor {
  /** Their Candidate id. */
  id: string;
  email: string;
}

/** One entry of the Back Office Audit, as the Journal lists it. */
export interface BackOfficeAuditEntry {
  id: string;
  at: Date;
  /** Who made the change: their Candidate id (null once their account is deleted) and the email they had then. */
  actor: { candidateId: string | null; email: string };
  section: BackOfficeSection;
  target: string;
  action: BackOfficeAction;
  /** Null when there was nothing before (added), and for a secret. */
  before: Recorded;
  /** Null when there is nothing after (retired, removed), for a secret, and for a failed attempt. */
  after: Recorded;
  outcome: BackOfficeOutcome;
  /** Why a failed attempt failed; null when it succeeded. */
  failure: { reason: FailureReason; tried: BackOfficeAction; field: string | null; technical: TechnicalReason | null } | null;
}

/** The section an Administrator denied a resource is recorded in (#264), one for each resource. */
const DENIED_SECTIONS = {
  roles: "roles",
  audit: "journal",
  discoveryRuns: "discovery_runs",
  jobSearches: "discovery_runs",
  receivedEmails: "received_emails",
  extensionEvents: "extension_events",
  planQuotas: "plan_quotas",
  plans: "plans",
  coupons: "coupons",
  humanCoaches: "human_coaches",
  coachMessageCost: "coach_message_cost",
  providerSecrets: "provider_secrets",
  platformSettings: "platform_settings",
  ssoProviders: "sign_in_providers",
  searchSites: "search_sites",
  aiUsage: "ai_usage",
  aiMessages: "ai_messages",
  coachingPlaybooks: "coaching_playbooks",
  guardrails: "guardrails",
  tools: "tool_pages",
  evalRuns: "eval_runs",
  unansweredQuestions: "unanswered_questions",
  signalements: "signalements",
  withdrawals: "withdrawals",
  deliveryStatus: "delivery_status",
  agentKeys: "agent_keys",
  companyLogos: "company_logos",
} as const satisfies Record<BackOfficeResource, BackOfficeSection>;

/** The page an Administrator was denied `resource` on: the Back Office page it covers; Eval Runs are played from the Coaching Playbooks. */
const deniedPage = (resource: BackOfficeResource): string =>
  Object.values(BACK_OFFICE_PAGES).find((page) => page.resource === resource)?.href ?? routes.adminCoachingPlaybooks;

export interface BackOfficeDeps {
  billing: Pick<
    Billing,
    | "setPlanQuotas"
    | "resetWeeklyUsage"
    | "createPlan"
    | "updatePlan"
    | "movePlan"
    | "checkStripeProduct"
    | "plans"
    | "createCoupon"
    | "deactivateCoupon"
    | "reactivateCoupon"
  >;
  humanCoaches: Pick<HumanCoaches, "add" | "retire">;
  /**
   * Quota Reductions (#514): with them, lowering a paid Plan's quotas or Plan Features while Candidates pay for it is
   * scheduled with a notice; without, every change applies at once.
   */
  quotaReductions?: Pick<QuotaReductions, "changeQuotas" | "removeFeatures" | "cancel" | "settleRefund">;
  /** The time an Administrator denied entry is recorded at (its minute keeps one entry); the database's clock otherwise. */
  now?: () => Date;
}

export interface BackOffice {
  /** Creates a Plan, hidden; `input` is untrusted (see Billing.createPlan); a product Stripe refuses is recorded as a failed attempt, nothing else refused is. */
  createPlan(
    actor: BackOfficeActor,
    input: unknown,
  ): Promise<PlanResult<{ plan: PlanDefinition }>>;
  /**
   * Changes a Plan's names, status, Stripe product or Plan Features (see Billing.updatePlan); nothing is recorded when
   * refused. Plan Features taken off a Plan Candidates pay for stay until `notice`'s effective date (a Quota Reduction).
   */
  updatePlan(
    actor: BackOfficeActor,
    plan: Plan,
    input: unknown,
    notice?: ReductionNotice | null,
  ): Promise<PlanResult<{ scheduled: QuotaReduction | null }> | { ok: false; error: ReductionError }>;
  /** Moves a Plan one rank up or down (see Billing.movePlan); nothing is recorded when refused. */
  movePlan(
    actor: BackOfficeActor,
    plan: Plan,
    direction: "up" | "down",
  ): Promise<PlanResult<{ before: number; after: number }>>;
  /**
   * Replaces one Plan's quotas, and its Coach context limits when `quotas` names them (ADR-0078); nothing is recorded for an
   * unknown Plan. Quotas and limits lowered on a Plan Candidates pay for wait for `notice`'s effective date (a Quota Reduction,
   * #514), recorded as `scheduled`; the rest applies at once.
   */
  setPlanQuotas(
    actor: BackOfficeActor,
    plan: Plan,
    quotas: PlanQuotas & Partial<CoachContextLimits>,
    notice?: ReductionNotice | null,
  ): Promise<{ ok: true; scheduled: QuotaReduction | null } | { ok: false; error: ReductionError }>;
  /** Cancels a Quota Reduction before its effective date, recorded as `cancelled`; false when none waits by that id. */
  cancelQuotaReduction(actor: BackOfficeActor, id: string): Promise<boolean>;
  /**
   * Marks a prorata refund Stripe refused as made by Support in Stripe (see QuotaReductions.settleRefund), recorded with
   * its Stripe subscription; false when there is no such refund to settle.
   */
  settleQuotaReductionRefund(actor: BackOfficeActor, reductionId: string, subscriptionId: string): Promise<boolean>;
  /**
   * Forgets this week's Plan Quota usage of every Candidate (see Billing.resetWeeklyUsage),
   * recorded with the Administrator's reason; refused, and nothing reset, without one.
   */
  resetWeeklyUsage(
    actor: BackOfficeActor,
    reason: string,
  ): Promise<{ ok: true; candidates: number } | { ok: false; error: "reason_required" }>;
  /**
   * Creates a Coupon in Stripe; `input` is untrusted (see Billing.createCoupon). Stripe is called before the
   * audit transaction; if the entry cannot be recorded, the code is deactivated again. When Stripe refuses it, or does
   * not answer, that is recorded as a failed attempt; nothing is recorded for any other refusal.
   */
  createCoupon(
    actor: BackOfficeActor,
    input: unknown,
  ): Promise<CouponResult<{ coupon: Coupon }>>;
  /**
   * Deactivates a Coupon in Stripe (see Billing.deactivateCoupon), before the audit transaction; reactivated
   * if the entry cannot be recorded. Stripe's refusal is recorded as a failed attempt; nothing else is when refused, nor
   * when it was inactive already.
   */
  deactivateCoupon(
    actor: BackOfficeActor,
    id: string,
  ): Promise<CouponResult<object>>;
  /** Adds a Human Coach. `input` is untrusted (see HumanCoaches.add); nothing is recorded when refused. */
  addHumanCoach(
    actor: BackOfficeActor,
    input: unknown,
  ): Promise<AddHumanCoachResult>;
  /** Retires a Human Coach; nothing is recorded for an unknown or already retired one. */
  retireHumanCoach(actor: BackOfficeActor, coachId: string): Promise<void>;
  /**
   * Runs one Back Office write and records it, in one transaction: `write` runs on the
   * transaction it is given, then `changeOf` says what it changed (null: nothing to record).
   * If the write, or recording it, fails, neither is kept and the error is thrown.
   * When `changeOf` says the write was refused (a BackOfficeFailure), the write is undone and
   * the refusal recorded on its own. A write that makes several changes at once (an AI task's
   * provider and model, #402) has them all recorded, in order, in the same transaction.
   */
  record<T>(
    actor: BackOfficeActor,
    write: (within: Queryable) => Promise<T>,
    changeOf: (result: T) => BackOfficeAttempt | readonly BackOfficeChange[] | null,
  ): Promise<T>;
  /** Records an attempt that failed or was refused, outside any write (#263). */
  recordFailure(actor: BackOfficeActor, failure: BackOfficeFailure): Promise<void>;
  /**
   * Records an Administrator denied `permission` on `resource` by their Back Office Roles (#264): a failed `denied` entry in
   * the resource's section, on its page, Failure Reason `role_missing`. At most one per Administrator, section and minute:
   * a reload, or two requests at once, add nothing.
   */
  recordDenied(actor: BackOfficeActor, resource: BackOfficeResource, permission: Permission): Promise<void>;
  /** The Back Office Audit, newest first: everything, or one section, one Outcome, or both. At most `limit` entries (default 200). */
  journal(filter?: {
    section?: BackOfficeSection;
    outcome?: BackOfficeOutcome;
    limit?: number;
  }): Promise<BackOfficeAuditEntry[]>;
}

interface EntryRow {
  id: string;
  created_at: Date;
  candidate_id: string | null;
  actor_email: string;
  section: BackOfficeSection;
  target: string;
  action: BackOfficeAction;
  before: Recorded;
  after: Recorded;
  outcome: BackOfficeOutcome;
  reason: FailureReason | null;
  tried: BackOfficeAction | null;
  field: string | null;
  technical_reason: TechnicalReason | null;
}

const entryFrom = (row: EntryRow): BackOfficeAuditEntry => ({
  id: row.id,
  at: row.created_at,
  actor: { candidateId: row.candidate_id, email: row.actor_email },
  section: row.section,
  target: row.target,
  action: row.action,
  before: row.before,
  after: row.after,
  outcome: row.outcome,
  failure:
    row.outcome === "failed"
      ? { reason: row.reason ?? "other", tried: row.tried ?? row.action, field: row.field, technical: row.technical_reason }
      : null,
});

/** A technical reason as kept: its message scrubbed of keys and cut. */
const keptTechnical = (technical: TechnicalReason): TechnicalReason => ({
  class: technical.class,
  ...(technical.provider === undefined ? {} : { provider: technical.provider }),
  ...(technical.status === undefined ? {} : { status: technical.status }),
  message: cleanTechnicalMessage(technical.message),
});

/** A recorded value as a jsonb parameter; nothing is SQL NULL. */
const json = (value: Recorded): string | null =>
  value === null ? null : JSON.stringify(value);

/** The Stripe product named in an untrusted Plan form, trimmed; "" when none. */
const productOf = (input: unknown): string => {
  const product =
    typeof input === "object" && input !== null
      ? (input as { stripeProductId?: unknown }).stripeProductId
      : undefined;
  return typeof product === "string" ? product.trim() : "";
};

/** The Plan key named in an untrusted Plan form, trimmed; "" when none. */
const keyOf = (input: unknown): string => {
  const key = typeof input === "object" && input !== null ? (input as { key?: unknown }).key : undefined;
  return typeof key === "string" ? key.trim() : "";
};

/** The Coupon code named in an untrusted Coupon form, trimmed and in capitals; "" when none. */
const codeOf = (input: unknown): string => {
  const code = typeof input === "object" && input !== null ? (input as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code.trim().toUpperCase() : "";
};

/** A Plan's quotas, and its Coach context limits, as recorded. */
const recordedQuotas = (quotas: PlanQuotas & Partial<CoachContextLimits>): Recorded => ({ ...quotas });

/** A Coupon's terms as recorded; its code is the entry's target too. */
const recordedCoupon = (coupon: Coupon): { [key: string]: Recorded } => ({
  code: coupon.code,
  discount: { ...coupon.discount },
  duration:
    typeof coupon.duration === "string"
      ? coupon.duration
      : { ...coupon.duration },
  plans: coupon.plans ? [...coupon.plans] : null,
  expiresAt: coupon.expiresAt ? coupon.expiresAt.toISOString() : null,
  maxRedemptions: coupon.maxRedemptions,
  firstPaymentOnly: coupon.firstPaymentOnly,
});

/** What an Administrator sets on a Plan, as recorded; its key is the entry's target, its rank changes on its own. */
const recordedPlan = ({
  name,
  status,
  stripeProductId,
  features,
}: PlanDefinition): { [key: string]: Recorded } => ({
  name: { ...name },
  status,
  stripeProductId,
  features: [...features],
});

/**
 * Writes one Back Office Audit entry in `within`'s transaction. `record` goes through it; so does a change the worker
 * makes on an Administrator's behalf (a Quota Reduction applied on its effective date, #514), named after them.
 */
export async function insertAuditEntry(within: Queryable, actor: { id: string | null; email: string }, change: BackOfficeChange): Promise<void> {
  const secret = isSecretAction(change.action);
  await within.query(
    `INSERT INTO back_office_audit (candidate_id, actor_email, section, target, action, before, after)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
    [
      actor.id,
      actor.email.trim().toLowerCase(),
      change.section,
      change.target,
      change.action,
      secret || !("before" in change) ? null : json(change.before),
      secret || !("after" in change) ? null : json(change.after),
    ],
  );
}

/** The Plan Features ticked in an untrusted Plan form; none when it names none. */
const featuresOf = (input: unknown): PlanFeature[] => {
  const features = typeof input === "object" && input !== null ? (input as { features?: unknown }).features : undefined;
  return Array.isArray(features) ? features.filter((feature): feature is PlanFeature => PLAN_FEATURES.includes(feature as PlanFeature)) : [];
};

/** A Quota Reduction as recorded: what it lowers (each quota's before and after), the Plan Features it takes off, why, from when, how many subscribers were told. */
const recordedReduction = (reduction: QuotaReduction): { [key: string]: Recorded } => ({
  quotas: JSON.parse(JSON.stringify(reduction.quotas)) as Recorded,
  removedFeatures: [...reduction.removedFeatures],
  reason: reduction.reason,
  effectiveOn: reduction.effectiveOn,
  subscribers: reduction.subscribers,
});

/** A Quota Reduction scheduled, as recorded: what it lowers, why, from when, and how many subscribers were told. */
const scheduledChange = (section: "plans" | "plan_quotas", reduction: QuotaReduction): BackOfficeChange => ({
  section,
  target: reduction.plan,
  action: "scheduled",
  before: null,
  after: { ...recordedReduction(reduction), reduction: reduction.id },
});

export function createBackOffice(
  database: Pool,
  deps: BackOfficeDeps,
): BackOffice {
  async function recordFailure(actor: BackOfficeActor, failure: BackOfficeFailure): Promise<void> {
    await database.query(
      `INSERT INTO back_office_audit (candidate_id, actor_email, section, target, action, outcome, reason, tried, field, technical_reason)
       VALUES ($1, $2, $3, $4, $5, 'failed', $6, $7, $8, $9::jsonb)`,
      [
        actor.id,
        actor.email.trim().toLowerCase(),
        failure.section,
        failure.target,
        failure.tried === "tested" ? "tested" : "refused",
        failure.reason,
        failure.tried,
        failure.field ?? null,
        failure.technical ? JSON.stringify(keptTechnical(failure.technical)) : null,
      ],
    );
  }

  async function recordDenied(actor: BackOfficeActor, resource: BackOfficeResource, permission: Permission): Promise<void> {
    // The unique index on the Administrator, section and minute of a denied entry keeps the first one.
    await database.query(
      `INSERT INTO back_office_audit (candidate_id, actor_email, section, target, action, outcome, reason, tried, created_at)
       VALUES ($1, $2, $3, $4, 'denied', 'failed', 'role_missing', $5, COALESCE($6::timestamptz, clock_timestamp()))
       ON CONFLICT DO NOTHING`,
      [actor.id, actor.email.trim().toLowerCase(), DENIED_SECTIONS[resource], deniedPage(resource), permission === "write" ? "updated" : "viewed", deps.now?.() ?? null],
    );
  }

  async function record<T>(
    actor: BackOfficeActor,
    write: (within: Queryable) => Promise<T>,
    changeOf: (result: T) => BackOfficeAttempt | readonly BackOfficeChange[] | null,
  ): Promise<T> {
    const client = await database.connect();
    let refused: BackOfficeFailure | null = null;
    let result: T;
    try {
      await client.query("BEGIN");
      result = await write(client);
      const attempt = changeOf(result);
      if (attempt && !Array.isArray(attempt) && isFailure(attempt as BackOfficeAttempt)) {
        // Refused: whatever the write did is undone; the refusal is recorded on its own, below.
        refused = attempt as BackOfficeFailure;
        await client.query("ROLLBACK");
        return result;
      }
      const changes: readonly BackOfficeChange[] = attempt === null ? [] : Array.isArray(attempt) ? attempt : [attempt as BackOfficeChange];
      for (const change of changes) await insertAuditEntry(client, actor, change);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
      if (refused) await recordFailure(actor, refused);
    }
  }

  return {
    record,
    recordFailure,
    recordDenied,

    async createPlan(actor, input) {
      // Stripe is asked before the transaction opens, so none waits on it.
      const problem = await deps.billing.checkStripeProduct(productOf(input));
      if (problem) {
        if (problem.failure) await recordFailure(actor, { section: "plans", target: keyOf(input), tried: "added", field: "stripeProductId", ...problem.failure });
        return { ok: false, error: problem.error };
      }
      const created = await record(
        actor,
        (within) =>
          deps.billing.createPlan(input, within, { productChecked: true }),
        (result) =>
          result.ok
            ? {
                section: "plans",
                target: result.plan.key,
                action: "added",
                before: null,
                after: {
                  ...recordedPlan(result.plan),
                  rank: result.plan.rank,
                  quotas: recordedQuotas(result.quotas),
                },
              }
            : null,
      );
      return created.ok ? { ok: true, plan: created.plan } : created;
    },

    async updatePlan(actor, plan, input, notice = null) {
      // A product given to a Plan with none yet is asked of Stripe before the transaction opens.
      const current = (await deps.billing.plans()).find(
        (each) => each.key === plan,
      );
      const product = productOf(input);
      let productChecked = false;
      if (
        current &&
        !current.stripeProductId &&
        product &&
        current.key !== FREE_PLAN
      ) {
        const problem = await deps.billing.checkStripeProduct(product);
        if (problem) {
          if (problem.failure) await recordFailure(actor, { section: "plans", target: plan, tried: "updated", field: "stripeProductId", ...problem.failure });
          return { ok: false, error: problem.error };
        }
        productChecked = true;
      }
      const updated = await record(
        actor,
        async (within) => {
          // Plan Features taken off a Plan Candidates pay for stay until the Quota Reduction's effective date.
          const removed = current ? current.features.filter((feature) => !featuresOf(input).includes(feature)) : [];
          const reduction = deps.quotaReductions && removed.length > 0 ? await deps.quotaReductions.removeFeatures(plan, removed, notice ?? null, within, actor) : { ok: true as const, scheduled: null };
          if (!reduction.ok) return reduction;
          const kept = reduction.scheduled ? { ...(input as object), features: [...featuresOf(input), ...removed] } : input;
          const result = await deps.billing.updatePlan(plan, kept, within, { productChecked });
          return result.ok ? { ...result, scheduled: reduction.scheduled } : result;
        },
        (result) =>
          result.ok
            ? [
                ...(JSON.stringify(recordedPlan(result.before)) === JSON.stringify(recordedPlan(result.after))
                  ? []
                  : [{ section: "plans", target: plan, action: "updated", before: recordedPlan(result.before), after: recordedPlan(result.after) } as const]),
                ...(result.scheduled ? [scheduledChange("plans", result.scheduled)] : []),
              ]
            : null,
      );
      return updated.ok ? { ok: true, scheduled: updated.scheduled } : updated;
    },

    movePlan(actor, plan, direction) {
      return record(
        actor,
        (within) => deps.billing.movePlan(plan, direction, within),
        (result) =>
          result.ok
            ? {
                section: "plans",
                target: plan,
                action: "updated",
                before: { rank: result.before },
                after: { rank: result.after },
              }
            : null,
      );
    },

    async setPlanQuotas(actor, plan, quotas, notice = null) {
      const changed = await record(
        actor,
        async (within): Promise<{ ok: true; before: PlanLimits; applied: PlanQuotas & Partial<CoachContextLimits>; scheduled: QuotaReduction | null } | { ok: false; error: ReductionError }> => {
          if (deps.quotaReductions) return deps.quotaReductions.changeQuotas(plan, quotas, notice, within, actor);
          const before = await deps.billing.setPlanQuotas(plan, quotas, within);
          return before ? { ok: true, before, applied: quotas, scheduled: null } : { ok: false, error: "unknown_plan" };
        },
        (result) =>
          result.ok
            ? [
                ...((Object.keys(result.applied) as (keyof PlanLimits)[]).every((key) => result.applied[key] === result.before[key]) && result.scheduled
                  ? []
                  : [{ section: "plan_quotas", target: plan, action: "updated", before: recordedQuotas(result.before), after: recordedQuotas({ ...result.before, ...result.applied }) } as const]),
                ...(result.scheduled ? [scheduledChange("plan_quotas", result.scheduled)] : []),
              ]
            : null,
      );
      return changed.ok ? { ok: true, scheduled: changed.scheduled } : changed;
    },

    async settleQuotaReductionRefund(actor, reductionId, subscriptionId) {
      if (!deps.quotaReductions) return false;
      const reductions = deps.quotaReductions;
      const settled = await record(
        actor,
        (within) => reductions.settleRefund(reductionId, subscriptionId, within),
        (refund) =>
          refund
            ? {
                section: "plans",
                target: refund.plan,
                action: "updated",
                before: { refund: { subscription: refund.subscriptionId, failure: refund.failure }, reduction: refund.reductionId },
                after: { refund: { subscription: refund.subscriptionId, settled: "stripe" }, reduction: refund.reductionId },
              }
            : null,
      );
      return settled !== null;
    },

    async cancelQuotaReduction(actor, id) {
      if (!deps.quotaReductions) return false;
      const reductions = deps.quotaReductions;
      const cancelled = await record(
        actor,
        (within) => reductions.cancel(id, within),
        (reduction) =>
          reduction
            ? {
                section: reduction.removedFeatures.length > 0 && Object.keys(reduction.quotas).length === 0 ? "plans" : "plan_quotas",
                target: reduction.plan,
                action: "cancelled",
                before: { ...recordedReduction(reduction), reduction: reduction.id },
                after: null,
              }
            : null,
      );
      return cancelled !== null;
    },

    async resetWeeklyUsage(actor, reason) {
      const why = reason.trim();
      if (!why) return { ok: false, error: "reason_required" };
      const { candidates } = await record(
        actor,
        (within) => deps.billing.resetWeeklyUsage(within),
        (reset) => ({ section: "plan_quotas", target: reset.week, action: "reset", before: null, after: { reason: why, candidates: reset.candidates } }),
      );
      return { ok: true, candidates };
    },

    async createCoupon(actor, input) {
      // Stripe is the Coupon's only home, written before the transaction opens, so none waits on it.
      const created = await deps.billing.createCoupon(input);
      if (!created.ok) {
        if (created.failure) await recordFailure(actor, { section: "coupons", target: codeOf(input), tried: "added", ...(created.error === "code_taken" ? { field: "code" } : {}), ...created.failure });
        return { ok: false, error: created.error };
      }
      try {
        await record(
          actor,
          async () => created.coupon,
          (coupon) => ({
            section: "coupons",
            target: coupon.code,
            action: "added",
            before: null,
            after: recordedCoupon(coupon),
          }),
        );
      } catch (error) {
        // Unrecorded, the code must not be redeemable.
        await deps.billing
          .deactivateCoupon(created.coupon.id)
          .catch(() => undefined);
        throw error;
      }
      return created;
    },

    async deactivateCoupon(actor, id) {
      // As for createCoupon: Stripe first, outside the transaction; undone there if the entry cannot be recorded.
      const deactivated = await deps.billing.deactivateCoupon(id);
      if (!deactivated.ok) {
        if (deactivated.failure) await recordFailure(actor, { section: "coupons", target: id, tried: "updated", ...deactivated.failure });
        return { ok: false, error: deactivated.error };
      }
      if (!deactivated.changed) return { ok: true };
      try {
        await record(
          actor,
          async () => deactivated,
          ({ after }) => ({
            section: "coupons",
            target: after.code,
            action: "updated",
            before: { active: true },
            after: { active: false },
          }),
        );
      } catch (error) {
        await deps.billing.reactivateCoupon(id).catch(() => undefined);
        throw error;
      }
      return { ok: true };
    },

    addHumanCoach(actor, input) {
      return record(
        actor,
        (within) => deps.humanCoaches.add(input, within),
        (added) =>
          added.ok
            ? {
                section: "human_coaches",
                target: added.coach.email,
                action: "added",
                before: null,
                after: { ...added.coach },
              }
            : null,
      );
    },

    async retireHumanCoach(actor, coachId) {
      await record(
        actor,
        (within) => deps.humanCoaches.retire(coachId, within),
        (retired) =>
          retired
            ? {
                section: "human_coaches",
                target: retired.email,
                action: "retired",
                before: { ...retired },
                after: null,
              }
            : null,
      );
    },

    async journal({ section, outcome, limit = 200 } = {}) {
      // Ordered by the table's id, a number: a bare "id" would be the text column selected (10 before 9).
      const { rows } = await database.query<EntryRow>(
        `SELECT id::text, created_at, candidate_id, actor_email, section, target, action, before, after, outcome, reason, tried, field, technical_reason
         FROM back_office_audit WHERE ($1::text IS NULL OR section = $1) AND ($3::text IS NULL OR outcome = $3)
         ORDER BY back_office_audit.id DESC LIMIT $2`,
        [section ?? null, limit, outcome ?? null],
      );
      return rows.map(entryFrom);
    },
  };
}

/**
 * Deletes the Back Office Audit entries RETENTION_YEARS old or more at `now`;
 * returns how many. Safe to run again.
 */
export async function purgeExpiredBackOfficeAudit(
  database: Queryable,
  now: Date,
): Promise<number> {
  const { rowCount } = await database.query(
    `DELETE FROM back_office_audit WHERE created_at <= ${utcBefore("$1", "make_interval(years => $2)")}`,
    [now, RETENTION_YEARS],
  );
  return rowCount ?? 0;
}

/** Creates or upgrades the Back Office Audit table. Run after the Candidate accounts' migration. Safe to run repeatedly. */
export async function migrateBackOfficeAudit(database: Pool): Promise<void> {
  await database.query(`
    CREATE TABLE IF NOT EXISTS back_office_audit (
      id bigserial PRIMARY KEY,
      candidate_id text REFERENCES candidate (id) ON DELETE SET NULL,
      actor_email text NOT NULL,
      section text NOT NULL,
      target text NOT NULL,
      action text NOT NULL,
      before jsonb,
      after jsonb,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    -- An attempt that failed or was refused (#263): its Outcome, Failure Reason code, what was tried,
    -- the field at fault and the technical reason (scrubbed and cut). Never the values entered.
    ALTER TABLE back_office_audit ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'succeeded';
    ALTER TABLE back_office_audit ADD COLUMN IF NOT EXISTS reason text;
    ALTER TABLE back_office_audit ADD COLUMN IF NOT EXISTS tried text;
    ALTER TABLE back_office_audit ADD COLUMN IF NOT EXISTS field text;
    ALTER TABLE back_office_audit ADD COLUMN IF NOT EXISTS technical_reason jsonb;
    -- An Administrator opening a section outside their Back Office Roles (#264): one entry per Administrator, section and minute.
    CREATE UNIQUE INDEX IF NOT EXISTS back_office_audit_denied_minute_idx
      ON back_office_audit (candidate_id, section, date_trunc('minute', created_at, 'UTC')) WHERE action = 'denied';
    CREATE INDEX IF NOT EXISTS back_office_audit_outcome_idx ON back_office_audit (outcome, id DESC);
    CREATE INDEX IF NOT EXISTS back_office_audit_section_idx ON back_office_audit (section, id DESC);
    CREATE INDEX IF NOT EXISTS back_office_audit_created_at_idx ON back_office_audit (created_at);
    CREATE INDEX IF NOT EXISTS back_office_audit_candidate_id_idx ON back_office_audit (candidate_id);
  `);
}
