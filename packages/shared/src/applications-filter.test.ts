import { describe, expect, it } from "vitest";
import {
  applicationsFilterOf,
  applicationsFilterParams,
  applicationsFilterShows,
  applicationsFilterView,
  isArchivedApplication,
  NO_APPLICATIONS_FILTER,
  type ApplicationsFilter,
  type FilteredApplication,
} from "./applications-filter";
import { applicationsResponseSchema } from "./reads";

const DAF = { profileId: "p-daf", profileName: "DAF", profileArchived: false };
const CONSULTANTE = { profileId: "p-cons", profileName: "Consultante", profileArchived: false };
const ANCIEN = { profileId: "p-old", profileName: "Ancien", profileArchived: true };

const at = (status: FilteredApplication["status"], profile = DAF): FilteredApplication => ({ status, ...profile });
const filter = (changes: Partial<ApplicationsFilter> = {}): ApplicationsFilter => ({ ...NO_APPLICATIONS_FILTER, ...changes });

/** Two Profiles; on DAF: 2 À postuler, 1 Postulée, 1 Entretien, 1 Refusée, 1 Acceptée; on Consultante: 1 Postulée, 1 Abandonnée; one on an archived Profile. */
const APPLICATIONS = [
  at("to_apply"),
  at("to_apply"),
  at("applied"),
  at("interview"),
  at("rejected"),
  at("accepted"),
  at("applied", CONSULTANTE),
  at("abandoned", CONSULTANTE),
  at("applied", ANCIEN),
];

const counts = (view: ReturnType<typeof applicationsFilterView>) => Object.fromEntries(view.statuses.map(({ status, count }) => [status ?? "all", count]));
const profileCounts = (view: ReturnType<typeof applicationsFilterView>) => view.profiles.map(({ id, name, count }) => [id, name, count]);

describe("Mes candidatures' filter (#1314)", () => {
  it("calls an Application archived at an end state or on an archived Profile", () => {
    expect(isArchivedApplication(at("applied"))).toBe(false);
    for (const status of ["accepted", "rejected", "abandoned"] as const) expect(isArchivedApplication(at(status))).toBe(true);
    expect(isArchivedApplication(at("applied", ANCIEN))).toBe(true);
  });

  it("counts the Applications en cours and terminées, an end state being terminée, whatever the status chosen or the archived shown", () => {
    for (const each of [filter(), filter({ status: "interview" }), filter({ showArchived: true })]) {
      expect(applicationsFilterView(APPLICATIONS, each)).toMatchObject({ inProgress: 6, ended: 3 });
    }
  });

  it("counts within the Profile chosen", () => {
    expect(applicationsFilterView(APPLICATIONS, filter({ profileId: "p-cons" }))).toMatchObject({ inProgress: 1, ended: 1 });
  });

  it("counts each status as choosing it would show: the archived left out, except at an end state, which shows them", () => {
    expect(counts(applicationsFilterView(APPLICATIONS, filter()))).toEqual({
      all: 5,
      to_apply: 2,
      applied: 2,
      followed_up: 0,
      interview: 1,
      offer_received: 0,
      accepted: 1,
      rejected: 1,
      abandoned: 1,
    });
  });

  it("lists « Toutes » first, then the statuses in the pipeline's order, the end states last", () => {
    expect(applicationsFilterView([], filter()).statuses.map(({ status }) => status)).toEqual([
      null,
      "to_apply",
      "applied",
      "followed_up",
      "interview",
      "offer_received",
      "accepted",
      "rejected",
      "abandoned",
    ]);
  });

  it("counts the archived too once they are shown", () => {
    expect(counts(applicationsFilterView(APPLICATIONS, filter({ showArchived: true })))).toMatchObject({ all: 9, applied: 3 });
  });

  it("counts each status within the Profile chosen", () => {
    expect(counts(applicationsFilterView(APPLICATIONS, filter({ profileId: "p-cons" })))).toMatchObject({ all: 1, applied: 1, abandoned: 1, to_apply: 0 });
  });

  it("offers the Profiles only when the Applications are on several, by name, each counted within the status chosen", () => {
    expect(profileCounts(applicationsFilterView(APPLICATIONS, filter()))).toEqual([
      [null, null, 5],
      ["p-cons", "Consultante", 1],
      ["p-daf", "DAF", 4],
    ]);
    expect(profileCounts(applicationsFilterView(APPLICATIONS, filter({ status: "applied" })))).toEqual([
      [null, null, 2],
      ["p-cons", "Consultante", 1],
      ["p-daf", "DAF", 1],
    ]);
    expect(applicationsFilterView([at("applied"), at("to_apply")], filter()).profiles).toEqual([]);
  });

  it("offers an archived Profile once the archived are shown, or when it is the one chosen", () => {
    expect(profileCounts(applicationsFilterView(APPLICATIONS, filter({ showArchived: true })))).toEqual([
      [null, null, 9],
      ["p-old", "Ancien", 1],
      ["p-cons", "Consultante", 2],
      ["p-daf", "DAF", 6],
    ]);
    expect(applicationsFilterView(APPLICATIONS, filter({ profileId: "p-old" })).profiles.map(({ id }) => id)).toContain("p-old");
  });

  it("counts the Archived Applications the other choices leave in", () => {
    expect(applicationsFilterView(APPLICATIONS, filter()).archived).toBe(4);
    expect(applicationsFilterView(APPLICATIONS, filter({ profileId: "p-cons" })).archived).toBe(1);
    expect(applicationsFilterView(APPLICATIONS, filter({ status: "applied" })).archived).toBe(1);
  });

  it("says whether a filter is on", () => {
    expect(applicationsFilterView(APPLICATIONS, filter()).active).toBe(false);
    expect(applicationsFilterView(APPLICATIONS, filter({ status: "applied" })).active).toBe(true);
    expect(applicationsFilterView(APPLICATIONS, filter({ profileId: "p-daf" })).active).toBe(true);
    expect(applicationsFilterView(APPLICATIONS, filter({ showArchived: true })).active).toBe(true);
  });

  it("shows an Application by its Profile, its status and whether it is archived", () => {
    expect(applicationsFilterShows(at("applied"), filter())).toBe(true);
    expect(applicationsFilterShows(at("rejected"), filter())).toBe(false);
    expect(applicationsFilterShows(at("rejected"), filter({ status: "rejected" }))).toBe(true);
    expect(applicationsFilterShows(at("rejected"), filter({ showArchived: true }))).toBe(true);
    expect(applicationsFilterShows(at("applied", ANCIEN), filter({ status: "applied" }))).toBe(false);
    expect(applicationsFilterShows(at("applied", CONSULTANTE), filter({ profileId: "p-daf" }))).toBe(false);
  });

  it("reads the filter from the address, ignoring what it does not know", () => {
    expect(applicationsFilterOf({})).toEqual(NO_APPLICATIONS_FILTER);
    expect(applicationsFilterOf({ statut: "interview", profil: "p-daf", archivees: "1" })).toEqual({ status: "interview", profileId: "p-daf", showArchived: true });
    expect(applicationsFilterOf({ statut: ["rejected", "applied"], profil: [""], archivees: "oui" })).toEqual({ status: "rejected", profileId: null, showArchived: false });
    expect(applicationsFilterOf({ statut: "nope" }).status).toBeNull();
  });

  it("writes the filter into the address, its defaults left out, and reads it back the same", () => {
    expect(applicationsFilterParams(NO_APPLICATIONS_FILTER)).toEqual({});
    const chosen = { status: "abandoned", profileId: "p-cons", showArchived: true } as const;
    expect(applicationsFilterParams(chosen)).toEqual({ statut: "abandoned", profil: "p-cons", archivees: "1" });
    expect(applicationsFilterOf(applicationsFilterParams(chosen))).toEqual(chosen);
  });

  it("reads an Application's row from a web app built before it with no Profile, which the app's filter offers none for", () => {
    const row = { id: "a", title: "DAF", employer: null, status: "applied", matchScore: null, toHandle: null, nextDeadline: null, expired: false, reportedByYou: false, archived: false };
    expect(applicationsResponseSchema.parse({ applications: [row], toHandle: 0, archivedHidden: 0 }).applications[0]).toMatchObject({ profileId: null, profileName: null });
  });
});
