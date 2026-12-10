import { parisDay, type ApplicationsFilter } from "@jobhub/shared";
import type { ApplicationSummary } from "@/applications";
import { applicationsMenu, type ApplicationsMenuRow, type ApplicationsSorting } from "@/applications/menu";
import { getApplications } from "@/applications/server";
import { ApplicationEntries } from "@/components/ApplicationEntries";
import { ApplicationsFilterHeader } from "@/components/ApplicationsFilter";
import { getCoachConversations } from "@/coach-conversations/server";
import { ApplicationsMenuSuggestions } from "@/components/ApplicationsMenuSuggestions";
import { CoachConversationPage } from "@/components/CoachConversationPage";
import { Card } from "@/design/Card";
import { MicroAnimation } from "@/design/MicroAnimation";
import { Pill } from "@/design/Pill";
import { getFollowUps } from "@/follow-ups/server";
import { getRequestLocale, getServerT } from "@/i18n/server";
import "./MenuCards.css";

type T = Awaited<ReturnType<typeof getServerT>>;

/** Mes candidatures' Subject: the menu's one conversation per Candidate (ADR-0070). */
const SUBJECT = { kind: "menu", id: "applications" } as const;
/** The card's title, which names it. */
const CARD_TITLE_ID = "applications-menu-title";

/**
 * Mes candidatures under « Conversation au centre » (#604, ADR-0070): the menu's conversation, one per Candidate, as the
 * page. Its Introduction says what the page is for; the Applications are a card in the thread, each a card of its own as
 * the Boîte de réception draws an entry (#1325, ApplicationEntries), opening its Application, those the filter shows
 * (#1314): its header leads the page (`lead`), and Archived Applications are left out until asked for; in the order the
 * header's « Trier » chose (`sorting`, the address's `tri=` and `ordre=`), the latest saved first by default. The
 * suggestions above the box: the Applications à traiter, « Ajouter une candidature », « Chercher des offres ».
 * `applications`: the Candidate's, latest saved first.
 */
export async function ApplicationsMenuPage({
  candidateId,
  applications,
  filter,
  sorting,
}: {
  candidateId: string;
  applications: readonly ApplicationSummary[];
  filter: ApplicationsFilter;
  sorting: ApplicationsSorting;
}) {
  const [t, locale, notices, matchScores, subject] = await Promise.all([
    getServerT(),
    getRequestLocale(),
    getFollowUps().notices(candidateId),
    getApplications().matchScores(candidateId),
    getCoachConversations().ofSubject(candidateId, SUBJECT),
  ]);
  const now = new Date();
  const menu = applicationsMenu({ applications, notices, matchScores, filter, sorting, locale, now });
  const conversationId = subject.ok ? (subject.conversation?.id ?? null) : null;
  const toHandle = menu.rows.flatMap((row) => (row.toHandle ? [{ applicationId: row.id, title: row.title, kind: row.toHandle }] : []));
  return (
    <CoachConversationPage
      key={conversationId ?? "new"}
      conversationId={conversationId}
      subject={SUBJECT}
      introduction={<p>{t("applicationsMenu.introduction")}</p>}
      lead={<ApplicationsFilterHeader view={menu.filter} filter={filter} sorting={sorting} />}
      card={<ApplicationsCard rows={menu.rows} toHandle={menu.toHandle} archivedHidden={menu.archivedHidden} hasAny={applications.length > 0} today={parisDay(now)} t={t} />}
      suggestions={<ApplicationsMenuSuggestions toHandle={toHandle} />}
    />
  );
}

/**
 * The list of Applications, a card in the menu's thread: those the filter shows, each a card (#1325). Empty, it says why:
 * no Application yet (`hasAny` false), or none the filter shows; then how many Archived Applications « Archivées » would add.
 */
function ApplicationsCard({ rows, toHandle, archivedHidden, hasAny, today, t }: { rows: ApplicationsMenuRow[]; toHandle: number; archivedHidden: number; hasAny: boolean; today: string; t: T }) {
  return (
    <Card
      title={t("applicationsMenu.count", { count: rows.length })}
      headingId={CARD_TITLE_ID}
      actions={toHandle > 0 ? <Pill tone="warn">{t("applicationsMenu.toHandle", { count: toHandle })}</Pill> : undefined}
    >
      {rows.length > 0 ? (
        <ApplicationEntries rows={rows} today={today} label={t("applications.title")} />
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
