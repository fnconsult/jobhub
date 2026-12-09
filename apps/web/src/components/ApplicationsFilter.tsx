"use client";

import { applicationsFilterParams, type ApplicationsFilter, type ApplicationsFilterView } from "@jobhub/shared";
import { useRouter } from "next/navigation";
import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { closeFilterPanel, FilterChips, FilterCount, FilterHeader, FilterTopBarTitle, useFilterHeaderState, type FilterHeaderState } from "@/components/FilterHeader";
import { HEADER_FOLD_KEYS } from "@/components/header-fold";
import { routes } from "@/routes";
import "./ApplicationsFilter.css";

/**
 * Mes candidatures' filter (#1314), on the Boîte de réception's model (FilterHeader): a header at the top of the page, its
 * count line (« N en cours · M terminées », the bar the share terminées), its status chips (« Toutes », then each
 * Application Status, the end states last, which show their Archived Applications), its Profile chips when the
 * Applications are on several, and « Archivées », a toggle. Each choice is written into the address (`statut=`,
 * `profil=`, `archivees=1`), which stays the truth: the server lists the Applications it shows. The Top Bar's filter icon
 * folds the header wider and opens it as a panel on a phone, as the Boîte de réception's does.
 */

/** The header's state and what the icon says, shared by the header and the Top Bar's icon around the layout. */
type ApplicationsFilterState = { header: FilterHeaderState; on: boolean; name: string };

const ApplicationsFilterContext = createContext<ApplicationsFilterState | null>(null);

/**
 * Holds Mes candidatures' filter header for both its Top Bar and its page, around the layout. `candidateId`: whose fold
 * this device keeps (`jobbbox.applicationsHeader.<candidateId>`); `on`: a filter is on (a dot on the icon); `name`: the
 * icon's name, what the header shows (« Filtrer les candidatures : 4 en cours, étape Postulée »).
 */
export function ApplicationsFilterProvider({ candidateId, on, name, children }: { candidateId: string; on: boolean; name: string; children: ReactNode }) {
  const header = useFilterHeaderState(HEADER_FOLD_KEYS.applications(candidateId));
  return <ApplicationsFilterContext.Provider value={{ header, on, name }}>{children}</ApplicationsFilterContext.Provider>;
}

/** Mes candidatures' title in the Top Bar, then its filter icon (FilterTopBarTitle). */
export function ApplicationsTopBarTitle({ title }: { title: string }) {
  const { t } = useTranslation();
  const state = useContext(ApplicationsFilterContext);
  return <FilterTopBarTitle title={title} header={state?.header ?? null} id="applications-filter" label={t("applicationsFilter.filter")} name={state?.name ?? t("applicationsFilter.filter")} on={state?.on ?? false} />;
}

/** The address of `filter`: Mes candidatures with its search parameters, defaults left out. */
function hrefOf(filter: ApplicationsFilter): string {
  const query = new URLSearchParams(applicationsFilterParams(filter)).toString();
  return query ? `${routes.applications}?${query}` : routes.applications;
}

/** The status chips' and Profile chips' key for « Toutes » and « Tous les profils »; « Archivées »'s. */
const ALL = "all";
const ARCHIVED = "archived";

/**
 * The header, the page's own view before its conversation: `view` its counts, `filter` what the address chose. A choice
 * is pressed at once, and the address replaced, without a new history entry nor a scroll; the server's page follows.
 */
export function ApplicationsFilterHeader({ view, filter }: { view: ApplicationsFilterView; filter: ApplicationsFilter }) {
  const { t } = useTranslation();
  const router = useRouter();
  const shared = useContext(ApplicationsFilterContext);
  const own = useFilterHeaderState(null);
  const header = shared?.header ?? own;
  const titleId = useId();
  // The choice made, pressed until the address's comes back with it; a new address (a link, Précédent) wins.
  const [chosen, setChosen] = useState(filter);
  const [read, setRead] = useState(filter);
  if (read !== filter) {
    setRead(filter);
    setChosen(filter);
  }

  function choose(changes: Partial<ApplicationsFilter>) {
    const next = { ...chosen, ...changes };
    setChosen(next);
    router.replace(hrefOf(next), { scroll: false });
    if (header.open) closeFilterPanel(header);
  }

  const total = view.inProgress + view.ended;
  return (
    <section className="applications-filter" aria-labelledby={titleId}>
      <FilterHeader state={header}>
        <FilterCount
          title={t("applicationsFilter.title")}
          titleId={titleId}
          counts={
            <>
              <b>{view.inProgress}</b> {t("applicationsFilter.inProgress")}
              <span>{t("applicationsFilter.ended", { count: view.ended })}</span>
            </>
          }
          progress={{ value: view.ended, max: total, label: t("applicationsFilter.progress", { ended: view.ended, total }) }}
        />
        <FilterChips
          label={t("applicationsFilter.statuses")}
          chips={view.statuses.map(({ status, count }) => {
            const label = status === null ? t("applicationsFilter.allStatuses") : t(`applicationStatuses.${status}`);
            return { key: status ?? ALL, label, count, name: t("applicationsFilter.statusCount", { status: label, count }), pressed: chosen.status === status };
          })}
          onChoose={(key) => choose({ status: key === ALL ? null : view.statuses.find((chip) => chip.status === key)!.status })}
        />
        <div className="applications-filter-more">
          {view.profiles.length > 0 ? (
            <FilterChips
              label={t("applicationsFilter.profiles")}
              chips={view.profiles.map(({ id, name, count }) => {
                const label = id === null ? t("applicationsFilter.allProfiles") : (name ?? "");
                return { key: id ?? ALL, label, count, name: t("applicationsFilter.profileCount", { profile: label, count }), pressed: chosen.profileId === id };
              })}
              onChoose={(key) => choose({ profileId: key === ALL ? null : key })}
            />
          ) : null}
          <FilterChips
            className="applications-filter-archived"
            label={t("applicationsFilter.archivedGroup")}
            chips={[{ key: ARCHIVED, label: t("applicationsFilter.archived"), count: view.archived, name: t("applicationsFilter.archivedCount", { count: view.archived }), pressed: chosen.showArchived }]}
            onChoose={() => choose({ showArchived: !chosen.showArchived })}
          />
        </div>
      </FilterHeader>
    </section>
  );
}
