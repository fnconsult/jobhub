import { APPLICATION_STATUSES, FINAL_APPLICATION_STATUSES, type ApplicationStatus } from "./domain";

/**
 * Mes candidatures' filter (#1314), as its address carries it (`statut=`, `profil=`, `archivees=1`) on the web and in the
 * app: one Application Status or all of them, one Profile or all of them, and whether the Archived Applications are shown.
 */
export interface ApplicationsFilter {
  status: ApplicationStatus | null;
  profileId: string | null;
  showArchived: boolean;
}

/** No filter: every Application not archived, on every Profile. */
export const NO_APPLICATIONS_FILTER: ApplicationsFilter = Object.freeze({ status: null, profileId: null, showArchived: false });

/** What the filter needs of an Application. `profileId` is null from a web app built before #1314 (the app's reads). */
export interface FilteredApplication {
  status: ApplicationStatus;
  profileId: string | null;
  profileName: string | null;
  profileArchived: boolean;
}

const FINAL: readonly ApplicationStatus[] = FINAL_APPLICATION_STATUSES;
const isFinal = (status: ApplicationStatus) => FINAL.includes(status);

/** An Archived Application: at an end state (Acceptée, Refusée, Abandonnée), or on an archived Profile. */
export function isArchivedApplication(application: Pick<FilteredApplication, "status" | "profileArchived">): boolean {
  return isFinal(application.status) || application.profileArchived;
}

/**
 * Whether the filter shows the Application: on its Profile, at its status, and not archived unless the archived are shown
 * or an end state is chosen (that is what was asked for).
 */
export function applicationsFilterShows(application: FilteredApplication, filter: ApplicationsFilter): boolean {
  return (
    (filter.profileId === null || application.profileId === filter.profileId) &&
    (filter.status === null || application.status === filter.status) &&
    (filter.showArchived || (filter.status !== null && isFinal(filter.status)) || !isArchivedApplication(application))
  );
}

/** A chip: what choosing it filters by (null: « Toutes », « Tous les Profils »), and how many Applications it would show. */
export interface StatusChip {
  status: ApplicationStatus | null;
  count: number;
}
export interface ProfileChip {
  id: string | null;
  name: string | null;
  count: number;
}

/** The filter's header: its count line, its chips, each with how many Applications choosing it shows. */
export interface ApplicationsFilterView {
  /** Within the Profile chosen: not at an end state (en cours), at one (terminées), whatever else is chosen. */
  inProgress: number;
  ended: number;
  /** « Toutes », then each Application Status in the pipeline's order, the end states last. */
  statuses: StatusChip[];
  /** « Tous les Profils » then each Profile by name; none while the Applications are on one Profile only. */
  profiles: ProfileChip[];
  /** The Archived Applications the Profile and status chosen leave in: shown or hidden by « Archivées ». */
  archived: number;
  /** A filter is on: a status, a Profile, or the archived shown. */
  active: boolean;
}

/** Mes candidatures' filter header from the Candidate's `applications` and the `filter` chosen. */
export function applicationsFilterView(applications: readonly FilteredApplication[], filter: ApplicationsFilter): ApplicationsFilterView {
  const count = (changes: Partial<ApplicationsFilter>) => applications.filter((application) => applicationsFilterShows(application, { ...filter, ...changes })).length;
  const onProfile = applications.filter((application) => filter.profileId === null || application.profileId === filter.profileId);
  const ended = onProfile.filter((application) => isFinal(application.status)).length;

  const named = new Map<string, { name: string; archived: boolean }>();
  for (const { profileId, profileName, profileArchived } of applications) {
    if (profileId !== null && !named.has(profileId)) named.set(profileId, { name: profileName ?? "", archived: profileArchived });
  }
  const offered = [...named].filter(([id, profile]) => !profile.archived || filter.showArchived || id === filter.profileId).sort(([, a], [, b]) => a.name.localeCompare(b.name));

  return {
    inProgress: onProfile.length - ended,
    ended,
    statuses: [null, ...APPLICATION_STATUSES].map((status) => ({ status, count: count({ status }) })),
    profiles: offered.length < 2 ? [] : [{ id: null, name: null, count: count({ profileId: null }) }, ...offered.map(([id, { name }]) => ({ id, name, count: count({ profileId: id }) }))],
    archived: applications.filter((application) => isArchivedApplication(application) && applicationsFilterShows(application, { ...filter, showArchived: true })).length,
    active: filter.status !== null || filter.profileId !== null || filter.showArchived,
  };
}

/** The address's search parameters: French, like the interface's default language. */
export type ApplicationsFilterParams = { statut?: string; profil?: string; archivees?: string };

const one = (value: string | readonly string[] | undefined) => (typeof value === "string" ? value : value?.[0]);

/** Reads the filter from the address; anything it does not know is left at its default. */
export function applicationsFilterOf(params: { [K in keyof ApplicationsFilterParams]?: string | readonly string[] }): ApplicationsFilter {
  const status = one(params.statut);
  return {
    status: APPLICATION_STATUSES.includes(status as ApplicationStatus) ? (status as ApplicationStatus) : null,
    profileId: one(params.profil) || null,
    showArchived: one(params.archivees) === "1",
  };
}

/** The filter as the address's search parameters, its defaults left out. */
export function applicationsFilterParams(filter: ApplicationsFilter): ApplicationsFilterParams {
  return {
    ...(filter.status ? { statut: filter.status } : {}),
    ...(filter.profileId ? { profil: filter.profileId } : {}),
    ...(filter.showArchived ? { archivees: "1" } : {}),
  };
}
