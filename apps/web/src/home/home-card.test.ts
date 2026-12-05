import type { AgendaResponse, ApplicationsResponse, CoachConversationsResponse } from "@jobhub/shared/reads";
import { describe, expect, it } from "vitest";
import { readHomeCard, type HomeCardReads } from "./index";

const NOW = new Date("2026-11-12T09:00:00.000Z");
const CANDIDATE = "11111111-1111-4111-8111-111111111111";

const PROFILE = { id: "p-1", name: "Responsable qualité" };
const AGENDA: AgendaResponse = {
  toSchedule: [],
  days: [
    {
      day: "2026-11-12",
      items: [
        {
          kind: "interview",
          id: "i-1",
          applicationId: "a-1",
          jobTitle: "Responsable qualité",
          employer: "Aéroline",
          employerDomain: "aeroline.test",
          scheduledAt: "2026-11-12T14:00:00.000Z",
          durationMinutes: 45,
          format: null,
          place: "",
          note: null,
          cancelledAt: null,
          reschedules: [],
        },
      ],
    },
  ],
};
const APPLICATIONS: ApplicationsResponse = { applications: [], toHandle: 0, archivedHidden: 0 };
const CONVERSATIONS: CoachConversationsResponse = {
  conversations: [{ id: "c-1", title: "Préparer mon pitch", subject: null, profile: null, lastMessageAt: "2026-11-11T10:00:00.000Z" }],
};

/** The Candidate's reads, as getCandidateReads answers them; each may be replaced, or made to fail. */
function reads(overrides: Partial<HomeCardReads> = {}): HomeCardReads {
  return {
    profiles: async () => [PROFILE],
    offersToHandle: async () => ({ toHandle: 3 }),
    agenda: async () => AGENDA,
    applications: async () => APPLICATIONS,
    coachConversations: async () => CONVERSATIONS,
    ...overrides,
  };
}

const failing = async (): Promise<never> => {
  throw new Error("database down");
};

describe("the web home page's card (#983), as the app's (#979)", () => {
  it("is « Votre point du jour » for a Candidate with a Profile: the app's lines, in its order", async () => {
    const card = await readHomeCard(reads(), CANDIDATE, NOW);
    expect(card).toEqual({
      kind: "today",
      lines: [
        { kind: "offersToHandle", count: 3 },
        { kind: "interview", scheduledAt: "2026-11-12T14:00:00.000Z", applicationId: "a-1", jobTitle: "Responsable qualité", employer: "Aéroline", employerDomain: "aeroline.test" },
        { kind: "resume", conversationId: "c-1", title: "Préparer mon pitch", lastMessageAt: "2026-11-11T10:00:00.000Z" },
      ],
    });
  });

  it("reads the Candidate's own data, the Free conversations only (the app's drawer), the upcoming Agenda", async () => {
    const asked: string[] = [];
    await readHomeCard(
      reads({
        agenda: async (candidateId, options) => (asked.push(`agenda ${candidateId} ${JSON.stringify(options ?? {})}`), AGENDA),
        coachConversations: async (candidateId, options) => (asked.push(`conversations ${candidateId} ${JSON.stringify(options)}`), CONVERSATIONS),
      }),
      CANDIDATE,
      NOW,
    );
    expect(asked.sort()).toEqual([`agenda ${CANDIDATE} {}`, `conversations ${CANDIDATE} {"free":true}`]);
  });

  it("is « Pour commencer » for a Candidate without a Profile, whatever else there is", async () => {
    expect(await readHomeCard(reads({ profiles: async () => [] }), CANDIDATE, NOW)).toEqual({ kind: "start" });
  });

  it("is none when nothing calls for the Candidate's action", async () => {
    const empty = reads({ offersToHandle: async () => ({ toHandle: 0 }), agenda: async () => ({ toSchedule: [], days: [] }), coachConversations: async () => ({ conversations: [] }) });
    expect(await readHomeCard(empty, CANDIDATE, NOW)).toBeNull();
  });

  it("is none when the Profiles could not be read: not the wrong card", async () => {
    expect(await readHomeCard(reads({ profiles: failing }), CANDIDATE, NOW)).toBeNull();
  });

  it("leaves out the line of a read that failed, and keeps the others", async () => {
    const card = await readHomeCard(reads({ offersToHandle: failing, agenda: failing }), CANDIDATE, NOW);
    expect(card).toEqual({ kind: "today", lines: [{ kind: "resume", conversationId: "c-1", title: "Préparer mon pitch", lastMessageAt: "2026-11-11T10:00:00.000Z" }] });
  });
});
