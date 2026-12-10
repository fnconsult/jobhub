import { NO_APPLICATIONS_FILTER, type MatchScore } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import type { FollowUpNotice } from "../follow-ups";
import type { ApplicationSummary } from "./index";
import { applicationsMenu } from "./menu";

const DAY = 86_400_000;
let saved = 0;

/** An Application saved `daysAgo`, newest first in the list as the Applications module gives it. */
function application(id: string, overrides: Partial<ApplicationSummary> & { title?: string; employer?: string; daysAgo?: number } = {}): ApplicationSummary {
  const { title = `Poste ${id}`, employer, daysAgo = (saved += 1), ...rest } = overrides;
  const at = new Date(Date.UTC(2026, 9, 31) - daysAgo * DAY);
  return {
    id,
    status: "to_apply",
    statusChangedAt: at,
    createdAt: at,
    jobOffer: { id: `offer-${id}`, title, source: {}, ...(employer ? { employer } : {}) },
    profile: { id: "p1", name: "DAF", archived: false },
    interviews: [],
    ...rest,
  };
}

function score(value: number, known = true): MatchScore {
  const unknown = { status: "unknown" } as const;
  return {
    score: value,
    breakdown: {
      skills: known ? { status: "match", covered: ["IFRS"], missing: [] } : unknown,
      seniority: known ? { status: "match", cvYears: 19, requiredYears: 15 } : unknown,
      location: known ? { status: "match", offer: "Lyon", wanted: ["Lyon"] } : unknown,
      salary: unknown,
      contractType: known ? { status: "match", offer: "cdi", wanted: ["cdi"] } : unknown,
    },
  } as MatchScore;
}

const followUp = (applicationId: string): FollowUpNotice => ({ applicationId, jobTitle: "", kind: "follow_up" });
const abandon = (applicationId: string): FollowUpNotice => ({ applicationId, jobTitle: "", kind: "abandon_suggestion" });

describe("Mes candidatures as its menu conversation's card and its Sidebar objects (#604)", () => {
  it("lists each Application with its status, its Match Score and whether it is à traiter, latest saved first", () => {
    const menu = applicationsMenu({
      applications: [
        application("a1", { title: "DAF H/F", employer: "Acme", status: "applied", jobOffer: { id: "offer-a1", title: "DAF H/F", employer: "Acme", employerDomain: "acme.test", source: {} } }),
        application("a2", { title: "Contrôleur de gestion" }),
      ],
      notices: [followUp("a1")],
      matchScores: new Map([["a1", score(85)], ["a2", score(0, false)]]),
    });

    // Each with its employer's Official domain, for its logo beside its name (ADR-0126, #1265).
    expect(menu.rows).toEqual([
      expect.objectContaining({ id: "a1", title: "DAF H/F", employer: "Acme", employerDomain: "acme.test", status: "applied", matchScore: 85, toHandle: "follow_up", expired: false, reportedByYou: false }),
      expect.objectContaining({ id: "a2", title: "Contrôleur de gestion", employer: null, employerDomain: null, status: "to_apply", matchScore: null, toHandle: null, expired: false, reportedByYou: false }),
    ]);
    expect(menu.toHandle).toBe(1);
  });

  it("gives each card its Job Offer's Posting date, the day it was saved, its next Interview, its Profile and its offer's address (#1325)", () => {
    const interview = (id: string, scheduledAt: string, cancelledAt: string | null = null) => ({
      id,
      scheduledAt: new Date(scheduledAt),
      note: "",
      durationMinutes: null,
      format: null,
      place: "",
      cancelledAt: cancelledAt === null ? null : new Date(cancelledAt),
      reschedules: [],
    });
    const menu = applicationsMenu({
      applications: [
        application("a1", {
          status: "interview",
          createdAt: new Date("2026-11-20T10:00:00Z"),
          jobOffer: { id: "o1", title: "DAF H/F", postedAt: new Date("2026-11-18T08:00:00Z"), source: { url: "https://emplois.example.org/offre/1", name: "Emplois Exemple" } },
          interviews: [interview("past", "2026-11-25T09:00:00Z"), interview("cancelled", "2026-12-01T09:00:00Z", "2026-11-27T09:00:00Z"), interview("next", "2026-12-03T13:30:00Z"), interview("later", "2026-12-09T09:00:00Z")],
        }),
        application("a2", { createdAt: new Date("2026-11-19T10:00:00Z"), jobOffer: { id: "o2", title: "Contrôleur de gestion", source: { url: "https://www.apec.example.fr/offre/2" } } }),
        application("a3", { createdAt: new Date("2026-11-18T10:00:00Z") }),
      ],
      notices: [],
      matchScores: new Map(),
      now: new Date("2026-11-28T12:00:00Z"),
    });

    expect(menu.rows.map(({ id, postedAt, savedAt, nextInterviewAt, profileName, url, site }) => ({ id, postedAt, savedAt, nextInterviewAt, profileName, url, site }))).toEqual([
      { id: "a1", postedAt: "2026-11-18T08:00:00.000Z", savedAt: "2026-11-20T10:00:00.000Z", nextInterviewAt: "2026-12-03T13:30:00.000Z", profileName: "DAF", url: "https://emplois.example.org/offre/1", site: "Emplois Exemple" },
      // No site's name: its address's host, as the Job Offer's page names it (#1295).
      { id: "a2", postedAt: null, savedAt: "2026-11-19T10:00:00.000Z", nextInterviewAt: null, profileName: "DAF", url: "https://www.apec.example.fr/offre/2", site: "www.apec.example.fr" },
      { id: "a3", postedAt: null, savedAt: "2026-11-18T10:00:00.000Z", nextInterviewAt: null, profileName: "DAF", url: null, site: null },
    ]);
  });

  it("orders the cards as the address sorts them (tri=, ordre=), the latest saved first without one (#1325)", () => {
    const applications = [
      application("a1", { title: "Contrôleur de gestion", status: "applied", daysAgo: 1 }),
      application("a2", { title: "Acheteuse", status: "interview", daysAgo: 2 }),
      application("a3", { title: "Directrice financière", status: "to_apply", daysAgo: 3 }),
    ];
    const ids = (sorting?: { sort: "offre" | "statut" | null; order: "asc" | "desc" }) =>
      applicationsMenu({ applications: [...applications].reverse(), notices: [], matchScores: new Map(), ...(sorting ? { sorting } : {}) }).rows.map((row) => row.id);

    expect(ids()).toEqual(["a1", "a2", "a3"]);
    expect(ids({ sort: "offre", order: "asc" })).toEqual(["a2", "a1", "a3"]);
    expect(ids({ sort: "offre", order: "desc" })).toEqual(["a3", "a1", "a2"]);
    expect(ids({ sort: "statut", order: "asc" })).toEqual(["a3", "a1", "a2"]);
  });

  it("flags an Application on an Expired Job Offer, or one the Candidate reported unavailable, its status as they left it", () => {
    const menu = applicationsMenu({
      applications: [
        application("a1", { status: "interview", jobOffer: { id: "o1", title: "DAF H/F", expiredAt: new Date(Date.UTC(2026, 9, 20)), source: {} } }),
        application("a2", { status: "applied", reportedUnavailableAt: new Date(Date.UTC(2026, 9, 25)) }),
        application("a3"),
      ],
      notices: [],
      matchScores: new Map(),
    });

    expect(menu.rows.map(({ id, status, expired, reportedByYou }) => ({ id, status, expired, reportedByYou }))).toEqual([
      { id: "a1", status: "interview", expired: true, reportedByYou: false },
      { id: "a2", status: "applied", expired: true, reportedByYou: true },
      { id: "a3", status: "to_apply", expired: false, reportedByYou: false },
    ]);
  });

  it("leaves out Archived Applications, counting them, until the Candidate asks for them", () => {
    const applications = [
      application("a1"),
      application("a2", { status: "rejected" }),
      application("a3", { profile: { id: "p2", name: "Ancien", archived: true } }),
    ];

    const hidden = applicationsMenu({ applications, notices: [], matchScores: new Map() });
    expect(hidden.rows.map((row) => row.id)).toEqual(["a1"]);
    expect(hidden.archivedHidden).toBe(2);

    const shown = applicationsMenu({ applications, notices: [], matchScores: new Map(), filter: { ...NO_APPLICATIONS_FILTER, showArchived: true } });
    expect(shown.rows.map((row) => row.id)).toEqual(["a1", "a2", "a3"]);
    expect(shown.archivedHidden).toBe(0);
  });

  it("lists only what the filter chosen shows, an end state showing its Archived Applications, and counts its chips (#1314)", () => {
    const consultante = { id: "p2", name: "Consultante", archived: false };
    const applications = [
      application("a1", { status: "applied" }),
      application("a2", { status: "rejected" }),
      application("a3", { status: "applied", profile: consultante }),
      application("a4", { status: "interview" }),
    ];
    const menu = (filter: Partial<typeof NO_APPLICATIONS_FILTER>) => applicationsMenu({ applications, notices: [], matchScores: new Map(), filter: { ...NO_APPLICATIONS_FILTER, ...filter } });

    expect(menu({ status: "applied" }).rows.map((row) => row.id)).toEqual(["a1", "a3"]);
    expect(menu({ status: "rejected" }).rows.map((row) => row.id)).toEqual(["a2"]);
    expect(menu({ status: "rejected" }).archivedHidden).toBe(0);
    expect(menu({ profileId: "p2" }).rows.map((row) => row.id)).toEqual(["a3"]);
    expect(menu({}).archivedHidden).toBe(1);

    const header = menu({ status: "applied" }).filter;
    expect(header).toMatchObject({ inProgress: 3, ended: 1, archived: 0, active: true });
    expect(header.statuses.find((chip) => chip.status === "applied")?.count).toBe(2);
    expect(header.profiles.map(({ id, count }) => [id, count])).toEqual([[null, 2], ["p2", 1], ["p1", 1]]);
  });

  it("keeps the Sidebar's objects whatever the filter: the Applications not archived", () => {
    const applications = [application("a1", { status: "applied" }), application("a2", { status: "rejected" })];
    const menu = applicationsMenu({ applications, notices: [], matchScores: new Map(), filter: { ...NO_APPLICATIONS_FILTER, status: "rejected" } });
    expect(menu.sidebar.shown.map((each) => each.id)).toEqual(["a1"]);
  });

  it("gives the Sidebar the Applications it lists, each to its page, named by employer and title, à traiter when a Follow-up or an « Abandonnée » suggestion waits", () => {
    const menu = applicationsMenu({
      applications: [application("a1", { title: "DAF H/F", employer: "Acme" }), application("a2", { title: "Contrôleur de gestion" }), application("a3", { status: "accepted" })],
      notices: [abandon("a2")],
      matchScores: new Map(),
    });

    expect(menu.sidebar).toEqual({
      shown: [
        // `title`: the Application's own, which its « … » renames (#1130).
        { id: "a1", label: "Acme · DAF H/F", title: "DAF H/F", href: "/candidatures/a1", toHandle: false },
        { id: "a2", label: "Contrôleur de gestion", title: "Contrôleur de gestion", href: "/candidatures/a2", toHandle: true },
      ],
      total: 2,
    });
  });
});
