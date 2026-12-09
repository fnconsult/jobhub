import { applicationsFilterShows, applicationsFilterView, matchScoreReliability, NO_APPLICATIONS_FILTER, type ApplicationsFilter, type ApplicationsFilterView, type ApplicationStatus, type MatchScore } from "@jobhub/shared";
import type { FollowUpNotice } from "../follow-ups";
import { routes } from "../routes";
import { unfoldMenu, type UnfoldedMenu } from "../sidebar-menus";
import type { ApplicationSummary } from "./index";
import { filteredApplication, isArchivedApplication } from "./list-view";

/**
 * One Application on Mes candidatures' card: its Job Offer, its status, its Match Score (null when it is not
 * computable) and what waits for the Candidate there (à traiter: a Follow-up or an « Abandonnée » suggestion), if anything.
 * `expired`: its Job Offer expired, or the Candidate reported it unavailable (`reportedByYou`); its status stays theirs.
 */
export interface ApplicationsMenuRow {
  id: string;
  title: string;
  employer: string | null;
  /** Its employer's Official domain, for its Entity Logo beside its name (ADR-0126, #1265); null when none. */
  employerDomain: string | null;
  status: ApplicationStatus;
  matchScore: number | null;
  toHandle: FollowUpNotice["kind"] | null;
  expired: boolean;
  reportedByYou: boolean;
}

/** Mes candidatures (ADR-0070, #604): its card in the menu's conversation, and what it unfolds into in the Sidebar. */
export interface ApplicationsMenu {
  /** Latest saved first; those the filter shows (#1314), Archived Applications only when asked for. */
  rows: ApplicationsMenuRow[];
  /** How many of the rows are à traiter. */
  toHandle: number;
  /** Archived Applications the filter would show with « Archivées », left out of the rows. */
  archivedHidden: number;
  /** The filter's header: its count line and its chips with their counts (#1314). */
  filter: ApplicationsFilterView;
  /** The Sidebar's objects: never the Archived Applications. */
  sidebar: UnfoldedMenu;
}

/**
 * Mes candidatures from the Candidate's `applications` (latest saved first, as the Applications module lists them), the
 * Follow-up `notices` waiting for them, and each Application's Match Score. `filter`: what the card lists (#1314), by
 * default every Application not archived.
 */
export function applicationsMenu({
  applications,
  notices,
  matchScores,
  filter = NO_APPLICATIONS_FILTER,
}: {
  applications: readonly ApplicationSummary[];
  notices: readonly FollowUpNotice[];
  matchScores: ReadonlyMap<string, MatchScore>;
  filter?: ApplicationsFilter;
}): ApplicationsMenu {
  const waiting = new Map(notices.map((notice) => [notice.applicationId, notice.kind]));
  const current = applications.filter((application) => !isArchivedApplication(application));
  const listed = applications.filter((application) => applicationsFilterShows(filteredApplication(application), filter));
  const withArchived = applications.filter((application) => applicationsFilterShows(filteredApplication(application), { ...filter, showArchived: true }));
  const rows = listed.map((application): ApplicationsMenuRow => {
    const matchScore = matchScores.get(application.id);
    return {
      id: application.id,
      title: application.jobOffer.title,
      employer: application.jobOffer.employer ?? null,
      employerDomain: application.jobOffer.employerDomain ?? null,
      status: application.status,
      matchScore: matchScore && matchScoreReliability(matchScore) !== "not_computable" ? matchScore.score : null,
      toHandle: waiting.get(application.id) ?? null,
      expired: Boolean(application.jobOffer.expiredAt || application.reportedUnavailableAt),
      reportedByYou: Boolean(application.reportedUnavailableAt),
    };
  });
  return {
    rows,
    toHandle: rows.filter((row) => row.toHandle !== null).length,
    archivedHidden: withArchived.length - listed.length,
    filter: applicationsFilterView(applications.map(filteredApplication), filter),
    sidebar: unfoldMenu(
      current.map((application) => ({
        id: application.id,
        label: [application.jobOffer.employer, application.jobOffer.title].filter(Boolean).join(" · "),
        title: application.jobOffer.title,
        href: routes.application(application.id),
        toHandle: waiting.has(application.id),
      })),
    ),
  };
}
