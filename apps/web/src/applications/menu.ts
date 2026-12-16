import { applicationsFilterShows, applicationsFilterView, comparedWhenIncomplete, NO_APPLICATIONS_FILTER, shownScore, type ApplicationsFilter, type ApplicationsFilterView, type ApplicationStatus, type MatchScore } from "@jobhub/shared";
import type { FollowUpNotice } from "../follow-ups";
import { routes } from "../routes";
import { unfoldMenu, type UnfoldedMenu } from "../sidebar-menus";
import type { ApplicationSummary } from "./index";
import { jobOfferSite } from "../job-offers/at-a-glance";
import { filteredApplication, isArchivedApplication, nextInterview, viewApplications, type ApplicationListView } from "./list-view";

/**
 * One Application on Mes candidatures' card: its Job Offer, its status, its Match Score (null when it is not
 * computable or incomplete, #1376) and what waits for the Candidate there (à traiter: a Follow-up or an « Abandonnée » suggestion), if anything.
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
  /** How many criteria an incomplete Match Score compared (#1376); null otherwise. */
  matchScoreCompared: number | null;
  toHandle: FollowUpNotice["kind"] | null;
  expired: boolean;
  reportedByYou: boolean;
  /** Its card's dates (#1325, `applicationDates`): its Job Offer's Posting date (null: unknown), when it was saved, its next Interview not cancelled (null: none). */
  postedAt: string | null;
  savedAt: string;
  nextInterviewAt: string | null;
  /** Its Profile's name, a chip on its card. */
  profileName: string;
  /** « Voir l'offre sur <site> » (#1295): the Job Offer's own address and its site's name; null without an address. */
  url: string | null;
  site: string | null;
}

/** How the card orders its Applications: the address's `tri=` and `ordre=` (list-view), the latest saved first without one. */
export type ApplicationsSorting = Pick<ApplicationListView, "sort" | "order">;

/** Mes candidatures (ADR-0070, #604): its card in the menu's conversation, and what it unfolds into in the Sidebar. */
export interface ApplicationsMenu {
  /** Those the filter shows (#1314), Archived Applications only when asked for; latest saved first, or as `sorting` orders them (#1325). */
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
 * default every Application not archived; `sorting`: in what order (#1325), titles and Profiles compared in `locale`,
 * Interviews to come from `now`.
 */
export function applicationsMenu({
  applications,
  notices,
  matchScores,
  filter = NO_APPLICATIONS_FILTER,
  sorting = { sort: null, order: "asc" },
  locale = "fr",
  now = new Date(),
}: {
  applications: readonly ApplicationSummary[];
  notices: readonly FollowUpNotice[];
  matchScores: ReadonlyMap<string, MatchScore>;
  filter?: ApplicationsFilter;
  sorting?: ApplicationsSorting;
  locale?: string;
  now?: Date;
}): ApplicationsMenu {
  const waiting = new Map(notices.map((notice) => [notice.applicationId, notice.kind]));
  const current = applications.filter((application) => !isArchivedApplication(application));
  const listed = viewApplications(applications, { ...filter, ...sorting }, locale, now);
  const withArchived = applications.filter((application) => applicationsFilterShows(filteredApplication(application), { ...filter, showArchived: true }));
  const rows = listed.map((application): ApplicationsMenuRow => {
    const matchScore = matchScores.get(application.id);
    const interviewAt = nextInterview(application, now);
    return {
      id: application.id,
      title: application.jobOffer.title,
      employer: application.jobOffer.employer ?? null,
      employerDomain: application.jobOffer.employerDomain ?? null,
      status: application.status,
      matchScore: matchScore ? shownScore(matchScore) : null,
      matchScoreCompared: matchScore ? comparedWhenIncomplete(matchScore) : null,
      toHandle: waiting.get(application.id) ?? null,
      expired: Boolean(application.jobOffer.expiredAt || application.reportedUnavailableAt),
      reportedByYou: Boolean(application.reportedUnavailableAt),
      postedAt: application.jobOffer.postedAt?.toISOString() ?? null,
      savedAt: application.createdAt.toISOString(),
      nextInterviewAt: interviewAt === null ? null : new Date(interviewAt).toISOString(),
      profileName: application.profile.name,
      url: application.jobOffer.source.url ?? null,
      site: application.jobOffer.source.url ? jobOfferSite(application.jobOffer) : null,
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
