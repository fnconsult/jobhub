import type { AiTask } from "@jobhub/ai";
import { AI_CALL_FAILURE_REASONS, aiProviderEntity, OUTCOMES, type Outcome } from "@jobhub/shared";
import type { Metadata } from "next";
import Link from "next/link";
import { requireBackOffice } from "@/admin/server";
import { MESSAGE_LOG_RETENTION_DAYS, SURFACE_FILTERS } from "@/ai-usage";
import { AI_TASKS, aiMessageLogFilter, LIST_LIMIT, type ContextMeasure } from "@/ai-usage/message-log";
import { getAiMessageLogs } from "@/ai-usage/server";
import { BackOfficeLayout } from "@/components/BackOfficeLayout";
import { buttonClass } from "@/design/button-class";
import { EntityName } from "@/design/EntityLogo";
import { Field, Select, TextInput } from "@/design/Field";
import { Note } from "@/design/Note";
import { Status, type StatusTone } from "@/design/Pill";
import { Table } from "@/design/Table";
import { PageIntro } from "@/components/PageIntro";
import type { ActivityTabId } from "@/admin/activity";
import { ActivityTabs } from "../ActivityTabs";
import { getRequestLocale, getServerT } from "@/i18n/server";
import { routes } from "@/routes";
import "../activite.css";

type Task = AiTask;

/** How a call ended, as its status dot says it beside its words (#465). */
const OUTCOME_TONE: Record<Outcome, StatusTone> = { ok: "success", warning: "warn", failed: "danger" };

/** An AI Coach reply's estimate against the provider's count, and the gap, signed and as a share of the estimate: « 4 100 / 4 520 (+420, +10 %) ». */
function contextFigures({ estimate, measure, gap }: ContextMeasure, locale: string): { estimate: string; measure: string; gap: string } {
  const count = new Intl.NumberFormat(locale);
  const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero" });
  const share = new Intl.NumberFormat(locale, { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 0 });
  return { estimate: count.format(estimate), measure: count.format(measure), gap: estimate > 0 ? `${signed.format(gap)}, ${share.format(gap / estimate)}` : signed.format(gap) };
}

/**
 * The whole AI Coach reply a call served (#790): its calls, their input in all against the estimate (signed gap and share),
 * the share read from the prompt cache, its Tool rounds and Tools; and which Turn this call is. Null before #790.
 */
function replyFigures({ estimate, turn, reply }: ContextMeasure, locale: string) {
  if (!reply) return null;
  const count = new Intl.NumberFormat(locale);
  const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero" });
  const share = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  return {
    calls: reply.calls,
    total: count.format(reply.total),
    gap: estimate > 0 ? `${signed.format(reply.gap)}, ×${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(reply.total / estimate)}` : signed.format(reply.gap),
    cached: reply.total > 0 ? share.format(reply.cached / reply.total) : share.format(0),
    rounds: reply.rounds,
    tools: reply.tools.join(", "),
    turn: turn ?? null,
  };
}

/** This tab of Activité (#404). */
const TAB: ActivityTabId = "aiMessages";
/** The filter fields of a run's calls (#404), kept as the other filters change. */
const RUN_FIELDS = ["candidate", "from", "to"] as const;

export async function generateMetadata(): Promise<Metadata> {
  // Metadata renders apart from the page: without this, the 404 shown to
  // non-Administrators would still carry the back office's title.
  await requireBackOffice("aiMessages");
  const t = await getServerT();
  return { title: `${t("admin.activity.tabs.aiMessages")} · ${t("admin.activity.title")} · ${t("admin.title")}`, robots: { index: false } };
}

/**
 * Activité › Appels IA (formerly Journaux IA, #404): super-admins find an AI Message Log (#218): newest first, filtered by task, model, Candidate
 * email, day, Outcome and Failure Reason (#259), a warning's code too (#260), and the Surface each call was asked from
 * (« Origine », #919: « Inconnue » for the calls recorded with none). The list shows no text, only how each
 * call ended and why; opening a log writes the view to the Back Office Audit. A call that wrote an AI Coach reply shows the
 * reply's estimate of its context against the provider's count of its first Turn, with the gap (ADR-0078, #731), to correct
 * the estimate by provider and model; and, on each of the reply's calls, the whole reply: its calls' input in all against the
 * estimate, the gap, the cached share, its Tool rounds and Tools (#790). Its provider shows its Entity Logo (#1268).
 */
export default async function AiMessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { access } = await requireBackOffice("aiMessages");
  const locale = await getRequestLocale();
  const t = await getServerT(locale);
  const filter = aiMessageLogFilter(await searchParams);
  const logs = await getAiMessageLogs().list(filter);
  const at = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Paris" });

  return (
    <BackOfficeLayout access={access} title={t("admin.activity.title")}>
      <div className="activite">
        <ActivityTabs access={access} shown={TAB} />
        <PageIntro t={t} page={TAB} subject={t("admin.activity.tabs.aiMessages")} values={{ days: String(MESSAGE_LOG_RETENTION_DAYS) }} />

        {filter.candidate ? (
          <Note role="status">
            <p>{t("admin.aiMessages.ofRun")}</p>
          </Note>
        ) : null}
        <form method="get" action={routes.adminAiMessages()} className="activity-filter" aria-label={t("admin.aiMessages.filter")}>
          {/* A run's calls (#404): its Candidate and time window stay while the other filters change. */}
          {RUN_FIELDS.map((name) => (filter[name] ? <input key={name} type="hidden" name={name} value={filter[name]} /> : null))}
          <Field label={t("admin.aiMessages.task")}>
            <Select name="task" defaultValue={filter.task ?? ""}>
              <option value="">{t("admin.aiMessages.anyTask")}</option>
              {AI_TASKS.map((task) => (
                <option key={task} value={task}>
                  {t(`admin.aiUsage.tasks.${task as Task}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("admin.aiMessages.model")}>
            <TextInput name="model" defaultValue={filter.model ?? ""} />
          </Field>
          <Field label={t("admin.aiMessages.email")}>
            <TextInput name="email" type="email" defaultValue={filter.email ?? ""} />
          </Field>
          <Field label={t("admin.aiMessages.day")}>
            <TextInput name="day" type="date" defaultValue={filter.day ?? ""} />
          </Field>
          <Field label={t("admin.aiMessages.result")}>
            <Select name="outcome" defaultValue={filter.outcome ?? ""}>
              <option value="">{t("admin.aiMessages.anyOutcome")}</option>
              {OUTCOMES.map((outcome) => (
                <option key={outcome} value={outcome}>
                  {t(`admin.aiMessages.outcomes.${outcome}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("admin.aiMessages.reason")}>
            <Select name="reason" defaultValue={filter.reason ?? ""}>
              <option value="">{t("admin.aiMessages.anyReason")}</option>
              {AI_CALL_FAILURE_REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {t(`failureReasons.${reason}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("admin.aiUsage.surface")}>
            <Select name="surface" defaultValue={filter.surface ?? ""}>
              <option value="">{t("admin.aiUsage.anySurface")}</option>
              {SURFACE_FILTERS.map((surface) => (
                <option key={surface} value={surface}>
                  {t(`admin.aiUsage.surfaces.${surface}`)}
                </option>
              ))}
            </Select>
          </Field>
          <div className="activity-filter-actions">
            <button type="submit" className={buttonClass()}>
              {t("admin.aiMessages.apply")}
            </button>{" "}
            <Link href={routes.adminAiMessages()}>{t("admin.aiMessages.reset")}</Link>
          </div>
        </form>

        {logs.length === 0 ? (
          <p>{t("admin.aiMessages.none")}</p>
        ) : (
          <>
            {logs.length >= LIST_LIMIT ? <p>{t("admin.aiMessages.limit", { count: String(LIST_LIMIT) })}</p> : null}
            <Table
              label={t("admin.aiMessages.caption")}
              columns={[
                { header: t("admin.aiMessages.at"), rowHeader: true, cell: (log) => <time dateTime={log.at.toISOString()}>{at.format(log.at)}</time> },
                { header: t("admin.aiMessages.task"), cell: (log) => (AI_TASKS.includes(log.task) ? t(`admin.aiUsage.tasks.${log.task as Task}`) : log.task) },
                { header: t("admin.aiMessages.provider"), cell: (log) => (log.provider ? <EntityName entity={aiProviderEntity(log.provider)}>{`${log.provider} ${log.model ?? ""}`}</EntityName> : t("admin.aiMessages.noProvider")) },
                // For no Candidate: a Guest's call, or a test's (an Eval Run's, a route's test call, #926).
                { header: t("admin.aiMessages.candidate"), cell: (log) => log.candidate?.email ?? t(log.test ? "admin.aiMessages.test" : "admin.aiMessages.guest") },
                { header: t("admin.aiUsage.surface"), cell: (log) => t(`admin.aiUsage.surfaces.${log.surface ?? "unknown"}`) },
                {
                  header: t("admin.aiMessages.context"),
                  cell: (log) => (log.context ? t("admin.aiMessages.contextValue", contextFigures(log.context, locale)) : t("admin.aiMessages.noContext")),
                },
                {
                  header: t("admin.aiMessages.reply"),
                  cell: (log) => {
                    const figures = log.context ? replyFigures(log.context, locale) : null;
                    if (!figures) return t("admin.aiMessages.noContext");
                    const { turn, tools, ...rest } = figures;
                    return (
                      <>
                        {t("admin.aiMessages.replyValue", { ...rest, count: rest.calls })}
                        {tools ? ` · ${tools}` : null}
                        {turn ? ` · ${t("admin.aiMessages.replyTurn", { turn })}` : null}
                      </>
                    );
                  },
                },
                {
                  header: t("admin.aiMessages.result"),
                  cell: (log) => (
                    <>
                      <Status tone={OUTCOME_TONE[log.outcome]}>{t(`admin.aiMessages.outcomes.${log.outcome}`)}</Status>
                      {[log.reason, ...log.warnings.filter((warning) => warning !== log.reason)].flatMap((reason) => (reason ? [` · ${t(`failureReasons.${reason}`)}`] : []))}
                      {log.sent ? null : ` · ${t("admin.aiMessages.notSent")}`}
                    </>
                  ),
                },
                {
                  header: <span className="visually-hidden">{t("admin.aiMessages.open")}</span>,
                  cell: (log) => (
                    <Link href={routes.adminAiMessage(log.id)} prefetch={false} aria-label={t("admin.aiMessages.openLabel", { at: at.format(log.at) })}>
                      {t("admin.aiMessages.open")}
                    </Link>
                  ),
                },
              ]}
              rows={logs}
              rowKey={(log) => log.id}
            />
          </>
        )}
      </div>
    </BackOfficeLayout>
  );
}
