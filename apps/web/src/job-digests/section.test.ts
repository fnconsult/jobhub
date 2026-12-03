import { describe, expect, it } from "vitest";
import type { ListedJobDigest } from "./index";
import { jobDigestsSection } from "./section";

const DAF = { id: "p1", name: "DAF", archived: false };
const CONTROLE = { id: "p2", name: "Contrôle de gestion", archived: false };
const ARCHIVED = { id: "p3", name: "Ancien Profil", archived: true };

/** A Job Digest sent on 2026-10-`day`. */
const digest = (id: string, profile: { id: string; name: string }, day: number, count = 4): ListedJobDigest => ({
  id,
  profile: { id: profile.id, name: profile.name },
  sentAt: new Date(Date.UTC(2026, 9, day, 5)),
  count,
});

describe("Mon compte's « Job Digests » Section (ADR-0124, #1235)", () => {
  it("groups the Job Digests by active Profile, in the Profiles' order, newest first in each", () => {
    const groups = jobDigestsSection({
      profiles: [DAF, CONTROLE],
      digests: [digest("d4", CONTROLE, 26), digest("d3", DAF, 19), digest("d2", CONTROLE, 19), digest("d1", DAF, 12)],
    });

    expect(groups.map((group) => [group.profile.name, group.digests.map((each) => each.id)])).toEqual([
      ["DAF", ["d3", "d1"]],
      ["Contrôle de gestion", ["d4", "d2"]],
    ]);
  });

  it("holds every active Profile, even one with no Job Digest sent yet", () => {
    expect(jobDigestsSection({ profiles: [DAF, CONTROLE], digests: [] })).toEqual([
      { profile: { id: "p1", name: "DAF" }, digests: [] },
      { profile: { id: "p2", name: "Contrôle de gestion" }, digests: [] },
    ]);
  });

  it("leaves an Archived Profile out, with its Job Digests", () => {
    const groups = jobDigestsSection({ profiles: [ARCHIVED, DAF], digests: [digest("d2", ARCHIVED, 25), digest("d1", DAF, 19)] });

    expect(groups.map((group) => group.profile.id)).toEqual(["p1"]);
    expect(groups.flatMap((group) => group.digests.map((each) => each.id))).toEqual(["d1"]);
  });
});
