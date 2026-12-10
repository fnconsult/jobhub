import { applicationsFilterOf, applicationsFilterView, type ApplicationsFilter, type ApplicationsFilterView } from "@jobhub/shared";
import type { Metadata } from "next";
import { applicationListView, filteredApplication, type ApplicationListParams } from "@/applications/list-view";
import { getApplications } from "@/applications/server";
import { getCurrentCandidate, signInRedirect } from "@/auth/server";
import { ApplicationsFilterProvider, ApplicationsTopBarTitle } from "@/components/ApplicationsFilter";
import { ApplicationsMenuPage } from "@/components/ApplicationsMenuPage";
import { CandidateLayout } from "@/components/CandidateLayout";
import { getServerT } from "@/i18n/server";
import "./candidatures.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT();
  return { title: `${t("applications.title")} · ${t("app.name")}` };
}

type T = Awaited<ReturnType<typeof getServerT>>;

/** The Top Bar's filter icon's name: the count en cours and what the filter shows (« étape Postulée, profil DAF »). */
function filterName(t: T, view: ApplicationsFilterView, filter: ApplicationsFilter): string {
  const profile = view.profiles.find(({ id }) => id !== null && id === filter.profileId)?.name;
  const parts = [
    filter.status ? t("applicationsFilter.filterStatus", { status: t(`applicationStatuses.${filter.status}`) }) : null,
    profile ? t("applicationsFilter.filterProfile", { profile }) : null,
    filter.showArchived ? t("applicationsFilter.filterArchived") : null,
  ].filter((part): part is string => part !== null);
  return t("applicationsFilter.filterName", { count: view.inProgress, filter: parts.length > 0 ? parts.join(", ") : t("applicationsFilter.filterNone") });
}

/**
 * Mes candidatures (#604, ADR-0070): the menu's conversation is the page, the Candidate's Applications a card in its
 * thread (see ApplicationsMenuPage), led by its filter header (#1314): the address's `statut=`, `profil=` and
 * `archivees=1` choose what the card lists, its `tri=` and `ordre=` in what order (#1325). Its filter icon is in the Top Bar: the header's state is held around the layout.
 */
export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<ApplicationListParams> }) {
  const candidate = await getCurrentCandidate();
  if (!candidate) return signInRedirect();
  const [t, params, applications] = await Promise.all([getServerT(), searchParams, getApplications().list(candidate.id)]);
  const filter = applicationsFilterOf(params);
  const { sort, order } = applicationListView(params);
  const view = applicationsFilterView(applications.map(filteredApplication), filter);
  return (
    <ApplicationsFilterProvider candidateId={candidate.id} on={view.active} name={filterName(t, view, filter)}>
      <CandidateLayout candidateId={candidate.id} title={<ApplicationsTopBarTitle title={t("applications.title")} />}>
        <ApplicationsMenuPage candidateId={candidate.id} applications={applications} filter={filter} sorting={{ sort, order }} />
      </CandidateLayout>
    </ApplicationsFilterProvider>
  );
}
