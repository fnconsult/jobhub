import type { ApplicationsFilter, ApplicationStatus } from "@jobhub/shared";
import Link from "next/link";
import type { ApplicationSummary } from "@/applications";
import { applicationsMenu, type ApplicationsMenuRow } from "@/applications/menu";
import { getApplications } from "@/applications/server";
import { ApplicationsFilterHeader } from "@/components/ApplicationsFilter";
import { getCoachConversations } from "@/coach-conversations/server";
import { ApplicationsMenuSuggestions } from "@/components/ApplicationsMenuSuggestions";
import { CoachConversationPage } from "@/components/CoachConversationPage";
import { Card } from "@/design/Card";
import { EntityName } from "@/design/EntityLogo";
import { MicroAnimation } from "@/design/MicroAnimation";
import { Pill, type Tone } from "@/design/Pill";
import { Table, type Column } from "@/design/Table";
import { getFollowUps } from "@/follow-ups/server";
import { getServerT } from "@/i18n/server";
import { routes } from "@/routes";
import "./MenuCards.css";

type T = Awaited<ReturnType<typeof getServerT>>;

/** Mes candidatures' Subject: the menu's one conversation per Candidate (ADR-0070). */
const SUBJECT = { kind: "menu", id: "applications" } as const;
/** The card's title, which names it. */
const CARD_TITLE_ID = "applications-menu-title";

/** An Application Status's tint; its words carry the meaning. */
const STATUS_TONES: Record<ApplicationStatus, Tone> = {
  to_apply: "neutral",
  applied: "accent",
  followed_up: "accent",
  interview: "accent",
  offer_received: "success",
  accepted: "success",
  rejected: "neutral",
  abandoned: "neutral",
};

/**
 * Mes candidatures under « Conversation au centre » (#604, ADR-0070): the menu's conversation, one per Candidate, as the
 * page. Its Introduction says what the page is for; the list of Applications (status, Match Score, à traiter) is a card in
 * the thread, each line to its Application, those the filter shows (#1314): its header leads the page (`lead`), and
 * Archived Applications are left out until asked for. The suggestions above the box: the Applications à traiter,
 * « Ajouter une candidature », « Chercher des offres ». `applications`: the Candidate's, latest saved first.
 */
export async function ApplicationsMenuPage({ candidateId, applications, filter }: { candidateId: string; applications: readonly ApplicationSummary[]; filter: ApplicationsFilter }) {
  const [t, notices, matchScores, subject] = await Promise.all([
    getServerT(),
    getFollowUps().notices(candidateId),
    getApplications().matchScores(candidateId),
    getCoachConversations().ofSubject(candidateId, SUBJECT),
  ]);
  const menu = applicationsMenu({ applications, notices, matchScores, filter });
  const conversationId = subject.ok ? (subject.conversation?.id ?? null) : null;
  const toHandle = menu.rows.flatMap((row) => (row.toHandle ? [{ applicationId: row.id, title: row.title, kind: row.toHandle }] : []));
  return (
    <CoachConversationPage
      key={conversationId ?? "new"}
      conversationId={conversationId}
      subject={SUBJECT}
      introduction={<p>{t("applicationsMenu.introduction")}</p>}
      lead={<ApplicationsFilterHeader view={menu.filter} filter={filter} />}
      card={<ApplicationsCard rows={menu.rows} toHandle={menu.toHandle} archivedHidden={menu.archivedHidden} hasAny={applications.length > 0} t={t} />}
      suggestions={<ApplicationsMenuSuggestions toHandle={toHandle} />}
    />
  );
}

/**
 * The list of Applications, a card in the menu's thread: those the filter shows. Empty, it says why: no Application yet
 * (`hasAny` false), or none the filter shows; then how many Archived Applications « Archivées » would add.
 */
function ApplicationsCard({ rows, toHandle, archivedHidden, hasAny, t }: { rows: ApplicationsMenuRow[]; toHandle: number; archivedHidden: number; hasAny: boolean; t: T }) {
  const columns: Column<ApplicationsMenuRow>[] = [
    {
      key: "offer",
      header: t("applications.jobOffer"),
      rowHeader: true,
      cell: (row) => (
        <>
          {/* The employer's logo before the line that names it (ADR-0126, #1265); none when the Job Offer names no employer. */}
          {row.employer ? (
            <EntityName entity={{ name: row.employer, domain: row.employerDomain }} size="sm">
              <Link href={routes.application(row.id)}>{[row.title, row.employer].join(" · ")}</Link>
            </EntityName>
          ) : (
            <Link href={routes.application(row.id)}>{row.title}</Link>
          )}
          {/* An Expired Job Offer, or one reported unavailable, flagged in words; its status left as the Candidate set it. */}
          {row.expired ? (
            <span className="applications-flags">
              <Pill tone="danger">{t("applications.expired")}</Pill>
              {row.reportedByYou ? <Pill>{t("applications.reportedByYou")}</Pill> : null}
            </span>
          ) : null}
        </>
      ),
    },
    { key: "status", header: t("applications.status"), cell: (row) => <Pill tone={STATUS_TONES[row.status]}>{t(`applicationStatuses.${row.status}`)}</Pill> },
    {
      key: "matchScore",
      header: t("applicationsMenu.matchScore"),
      numeric: true,
      cell: (row) =>
        row.matchScore === null ? (
          <>
            <span aria-hidden="true">—</span>
            <span className="visually-hidden">{t("applicationsMenu.noMatchScore")}</span>
          </>
        ) : (
          row.matchScore
        ),
    },
    {
      key: "toHandle",
      header: t("applicationsMenu.toHandleColumn"),
      cell: (row) => (row.toHandle ? <Pill tone="warn">{t(row.toHandle === "follow_up" ? "applicationsMenu.followUpReady" : "applicationsMenu.noAnswer")}</Pill> : null),
    },
  ];
  return (
    <Card
      title={t("applicationsMenu.count", { count: rows.length })}
      headingId={CARD_TITLE_ID}
      actions={toHandle > 0 ? <Pill tone="warn">{t("applicationsMenu.toHandle", { count: toHandle })}</Pill> : undefined}
    >
      {rows.length > 0 ? (
        <Table label={t("applications.title")} columns={columns} rows={rows} rowKey={(row) => row.id} data-row-links="" />
      ) : hasAny ? (
        <p>{t("applicationsFilter.none")}</p>
      ) : (
        <>
          <p>{t("applications.none")}</p>
          <MicroAnimation id="extension-side-panel" />
        </>
      )}
      {/* The Archived Applications « Archivées » would add, in the filter's header (#1314). */}
      {archivedHidden > 0 ? <p className="applications-menu-card__archived">{t("applications.archivedHidden", { count: archivedHidden })}</p> : null}
    </Card>
  );
}
