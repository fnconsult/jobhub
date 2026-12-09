import {
  applicationsFilterOf,
  applicationsFilterShows,
  applicationsFilterView,
  type ApplicationsFilter,
  type ApplicationsFilterParams,
  type ApplicationsFilterView,
  type FilteredApplication,
} from "@jobhub/shared";
import { applicationsResponseSchema, type ApplicationRow } from "@jobhub/shared/reads";
import { useFocusEffect } from "expo-router";
import { Funnel } from "lucide-react-native";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { useRead } from "../api/reads";
import { useCompactTopBar, useFocusTopBarPrimary, useTopBarPrimary } from "../shell/top-bar";
import { space } from "../theme/theme";
import { FilterChipRow, FilterCountLine, FilterPanel, useHeaderFold } from "../ui/FilterHeader";

/**
 * Mes candidatures' filter (#1314), as the web's: its header (« N en cours · M terminées », the bar the share terminées,
 * the status chips, the Profiles when the Applications are on several, « Archivées ») leads the screen with columns,
 * folded by the wide bar's filter icon; on a phone it is behind the compact Top Bar's filter icon, which opens it as a
 * panel, as the Boîte de réception's (#899). The filter is read from the address when the screen opens (`statut=`,
 * `profil=`, `archivees=1`, a shared link), and the Applications filtered here, from one read of all of them.
 */

/** The read of all the Candidate's Applications, the archived too: the filter shows them or not, and counts them. */
const ALL_READ = "archivees";

/** `GET /api/applications?archivees=1`: every Application, for the filter to show and count. */
export function useAllApplications() {
  return useRead("applications", "/api/applications?archivees=1", applicationsResponseSchema, [ALL_READ]);
}

/** What the filter needs of an Application's row: none from a web app built before #1314 names its Profile. */
const filtered = (row: ApplicationRow): FilteredApplication => ({ status: row.status, profileId: row.profileId, profileName: row.profileName, profileArchived: row.archived });

/** The rows `filter` shows, in their order. */
export const applicationsShown = (rows: readonly ApplicationRow[], filter: ApplicationsFilter) => rows.filter((row) => applicationsFilterShows(filtered(row), filter));

/** The header's counts and chips for `rows`. */
export const applicationsHeaderView = (rows: readonly ApplicationRow[], filter: ApplicationsFilter) => applicationsFilterView(rows.map(filtered), filter);

type FilterState = {
  filter: ApplicationsFilter;
  choose: (changes: Partial<ApplicationsFilter>) => void;
  open: boolean;
  setOpen: (open: boolean | ((was: boolean) => boolean)) => void;
  folded: boolean;
  toggleFolded: () => void;
};

/** The panel's and its scrim's test ids. */
const PANEL_TEST_ID = "applications-filter-panel";
const SCRIM_TEST_ID = "applications-filter-scrim";

const FilterContext = createContext<FilterState | null>(null);

/**
 * Mes candidatures' filter, and where its header is: `inTopBar`, behind the compact Top Bar's icon (a phone); `folded`,
 * with columns, folded to its count line.
 */
export function useApplicationsFilter(): { filter: ApplicationsFilter; choose: (changes: Partial<ApplicationsFilter>) => void; inTopBar: boolean; folded: boolean } {
  const state = useContext(FilterContext)!;
  const compact = useCompactTopBar();
  return { filter: state.filter, choose: state.choose, inTopBar: compact, folded: !compact && state.folded };
}

/**
 * Mes candidatures' screen around its conversation (`children`): holds its filter for the header and the Top Bar's icon.
 * `params`: the address's, which choose the filter when the screen opens, or when a link brings it there already open.
 */
export function ApplicationsFilterArea({ params, children }: { params: { [K in keyof ApplicationsFilterParams]?: string | readonly string[] }; children: ReactNode }) {
  const asked = applicationsFilterOf(params);
  const key = `${asked.status}|${asked.profileId}|${asked.showArchived}`;
  const [filter, setFilter] = useState(asked);
  const [read, setRead] = useState(key);
  if (key !== read) {
    setRead(key);
    setFilter(asked);
  }
  const [open, setOpen] = useState(false);
  const [folded, toggleFolded] = useHeaderFold("applications");
  const choose = (changes: Partial<ApplicationsFilter>) => setFilter((was) => ({ ...was, ...changes }));
  return (
    <FilterContext.Provider value={{ filter, choose, open, setOpen, folded, toggleFolded }}>
      <View style={{ flex: 1 }}>
        {children}
        <ApplicationsFilterPanel />
      </View>
    </FilterContext.Provider>
  );
}

/**
 * The Top Bar's filter icon, named by the count en cours and what the filter shows (« Filtrer les candidatures : 5 en
 * cours, toutes les candidatures »), a dot while a filter is on. On a phone it opens the header as a panel under the bar,
 * the screen reader's focus on the chip chosen; a choice closes it, as Échap and Android's back do, the focus back on the
 * icon. With columns it folds the header and unfolds it.
 */
function ApplicationsFilterPanel() {
  const { t } = useTranslation();
  const state = useContext(FilterContext)!;
  const compact = useCompactTopBar();
  const focusPrimary = useFocusTopBarPrimary();
  const all = useAllApplications();
  const view = all.data ? applicationsHeaderView(all.data.applications, state.filter) : null;
  const shown = compact && view !== null;
  const chosen = useRef<ComponentRef<typeof View>>(null);

  const profile = view?.profiles.find(({ id }) => id !== null && id === state.filter.profileId)?.name;
  const parts = [
    state.filter.status ? t("applicationsFilter.filterStatus", { status: t(`applicationStatuses.${state.filter.status}`) }) : null,
    profile ? t("applicationsFilter.filterProfile", { profile }) : null,
    state.filter.showArchived ? t("applicationsFilter.filterArchived") : null,
  ].filter(Boolean);
  const named = view
    ? { label: t("applicationsFilter.filter"), accessibleName: t("applicationsFilter.filterName", { count: view.inProgress, filter: parts.length > 0 ? parts.join(", ") : t("applicationsFilter.filterNone") }), badge: view.active, icon: Funnel }
    : null;
  // Under an Application's page opened from the list (a Stack's), the screen stays mounted: its icon is taken back, the
  // page's « Fiche » in its place (useTopBarPrimary).
  const focused = useFocused();
  useTopBarPrimary(named && focused ? (compact ? { ...named, expanded: state.open, run: () => state.setOpen((was) => !was) } : { ...named, iconOnly: true, expanded: !state.folded, run: state.toggleFolded }) : null);

  const close = () => {
    state.setOpen(false);
    focusPrimary();
  };
  const choose = (changes: Partial<ApplicationsFilter>) => {
    state.choose(changes);
    close();
  };
  // Back to a wider window, or the read gone: closed, so it does not open again by itself.
  const { setOpen } = state;
  useEffect(() => {
    if (!shown) setOpen(false);
  }, [shown, setOpen]);

  return (
    <FilterPanel open={shown && state.open} onClose={close} chosen={chosen} testID={PANEL_TEST_ID} scrimTestID={SCRIM_TEST_ID}>
      {view ? <ApplicationsHeader view={view} filter={state.filter} onChoose={choose} chosenRef={chosen} /> : null}
    </FilterPanel>
  );
}

/** Whether the screen is the one shown: false while another is pushed over it in its Stack. */
function useFocused() {
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return focused;
}

const ALL = "all";
const ARCHIVED = "archived";

/**
 * Mes candidatures' header: « Vos candidatures », « N en cours · M terminées », the bar, then the status chips (« Toutes »
 * first, the end states last), the Profiles when the Applications are on several, and « Archivées », each with its count.
 * With columns before the conversation, in the filter's panel on a phone. `chosenRef`: the status chip chosen, for the
 * focus. `folded` (with columns): without its chips.
 */
export function ApplicationsHeader({
  view,
  filter,
  onChoose,
  chosenRef,
  folded = false,
}: {
  view: ApplicationsFilterView;
  filter: ApplicationsFilter;
  onChoose: (changes: Partial<ApplicationsFilter>) => void;
  chosenRef?: Ref<ComponentRef<typeof View>>;
  folded?: boolean;
}) {
  const { t } = useTranslation();
  const statusLabel = (status: ApplicationsFilter["status"]) => (status === null ? t("applicationsFilter.allStatuses") : t(`applicationStatuses.${status}`));
  const profileLabel = (id: string | null, name: string | null) => (id === null ? t("applicationsFilter.allProfiles") : (name ?? ""));
  return (
    <View style={{ gap: space[2] }}>
      <FilterCountLine
        title={t("applicationsFilter.title")}
        line={`${view.inProgress} ${t("applicationsFilter.inProgress")} · ${t("applicationsFilter.ended", { count: view.ended })}`}
        value={view.ended}
        max={view.inProgress + view.ended}
      />
      {folded ? null : (
        <>
          <FilterChipRow
            label={t("applicationsFilter.statuses")}
            chips={view.statuses.map(({ status, count }) => ({
              key: status ?? ALL,
              label: `${statusLabel(status)} ${count}`,
              name: t("applicationsFilter.statusCount", { status: statusLabel(status), count }),
              selected: filter.status === status,
            }))}
            onChoose={(key) => onChoose({ status: view.statuses.find((chip) => (chip.status ?? ALL) === key)!.status })}
            chosenRef={chosenRef}
          />
          {view.profiles.length > 0 ? (
            <FilterChipRow
              label={t("applicationsFilter.profiles")}
              chips={view.profiles.map(({ id, name, count }) => ({
                key: id ?? ALL,
                label: `${profileLabel(id, name)} ${count}`,
                name: t("applicationsFilter.profileCount", { profile: profileLabel(id, name), count }),
                selected: filter.profileId === id,
              }))}
              onChoose={(key) => onChoose({ profileId: key === ALL ? null : key })}
            />
          ) : null}
          <FilterChipRow
            label={t("applicationsFilter.archivedGroup")}
            chips={[{ key: ARCHIVED, label: `${t("applicationsFilter.archived")} ${view.archived}`, name: t("applicationsFilter.archivedCount", { count: view.archived }), selected: filter.showArchived }]}
            onChoose={() => onChoose({ showArchived: !filter.showArchived })}
          />
        </>
      )}
    </View>
  );
}
