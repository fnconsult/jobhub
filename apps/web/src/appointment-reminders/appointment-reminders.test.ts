import { migrateCoachingTimeZones } from "../coaching-time";
import type { MasterCvContent } from "@jobhub/shared";
import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApplications, migrateApplications, type Applications } from "../applications";
import type { MailMessage } from "../auth";
import { connectionString, signInWithMagicLink, startTestAuth, type TestAuth } from "../auth/test-support";
import { migrateCompanyDossiers } from "../company-dossiers";
import { createOfficialDomains } from "../company-dossiers/official-domains";
import { createHumanCoaches, migrateHumanCoaches, type HumanCoaches } from "../human-coaches";
import { createJobOffers, migrateJobOffers, type JobOffers } from "../job-offers";
import { createProfiles, migrateProfiles, type Profiles } from "../profiles";
import { createPushNotifications, migratePushNotifications, type PushNotification } from "../push-notifications";
import { createAppointmentReminders, migrateAppointmentReminders, type AppointmentReminders } from "./index";

const masterCv: MasterCvContent = {
  fullName: "Marie Dupont",
  headline: "Directrice financière",
  email: "marie.dupont@example.fr",
  phone: "",
  location: "Lyon",
  summary: "",
  experience: [],
  education: [],
  skills: ["IFRS"],
  languages: [],
};

/** Tuesday 20 October 2026, French time is UTC+2. */
const MORNING = "2026-10-20T08:00:00.000Z"; // 10:00 in Paris
const REMINDER_TIME = "2026-10-20T16:00:00.000Z"; // 18:00 in Paris
const EVENING = "2026-10-20T17:00:00.000Z"; // 19:00 in Paris

describe.skipIf(!connectionString)("Appointment Reminders (needs Postgres: DATABASE_URL)", () => {
  let testAuth: TestAuth;
  let database: Pool;
  let profiles: Profiles;
  let jobOffers: JobOffers;
  let applications: Applications;
  let coaches: HumanCoaches;
  let reminders: AppointmentReminders;
  let outbox: MailMessage[];
  const clock = { now: new Date(MORNING) };
  const at = (iso: string) => (clock.now = new Date(iso));
  let marie: string;
  let paul: string;

  async function signIn(email: string) {
    const cookie = await signInWithMagicLink(testAuth, email);
    return (await (await testAuth.request("/api/auth/get-session", { cookie })).json()).user.id as string;
  }

  /** An Application at "Entretien" for `owner`, on a Job Offer `title` at `employer`. */
  async function applicationInInterview(owner: string, title: string, employer: string) {
    const profile = await profiles.create(owner, { masterCv, searchCriteria: { targetRole: "DAF", locations: ["Lyon"], contractTypes: ["cdi"] } });
    if (!profile.ok) throw new Error("fixture Profile refused");
    const captured = await jobOffers.capture({ source: { url: `https://www.apec.fr/offre/${encodeURIComponent(title)}-${owner}` }, title, content: `${title} chez ${employer}.`, employer });
    if (!captured.ok) throw new Error("fixture Job Offer refused");
    const saved = await applications.save(owner, { jobOfferId: captured.jobOffer.id, profileId: profile.profile.id });
    if (!saved.ok) throw new Error("fixture Application refused");
    await applications.change(owner, saved.application.id, { status: "interview" });
    return saved.application.id;
  }

  /** An Interview for `owner` at `scheduledAt` (French time), entered at the clock's time; its id. */
  async function interview(owner: string, scheduledAt: string, details: { title?: string; employer?: string; place?: string } = {}) {
    const applicationId = await applicationInInterview(owner, details.title ?? "DAF H/F", details.employer ?? "Acme Industrie");
    const added = await applications.addInterview(owner, applicationId, { scheduledAt, ...(details.place ? { place: details.place } : {}) });
    if (!added.ok) throw new Error("fixture Interview refused");
    return { applicationId, id: added.application.interviews.at(-1)!.id };
  }

  beforeEach(async () => {
    testAuth = await startTestAuth();
    database = testAuth.auth.options.database as Pool;
    await migrateProfiles(database);
    await migrateJobOffers(database);
    await migrateApplications(database);
    await migrateHumanCoaches(database);
    await migrateCompanyDossiers(database);
    await migrateCoachingTimeZones(database);
    await migrateAppointmentReminders(database);
    await migrateAppointmentReminders(database); // safe to run twice
    at(MORNING);
    outbox = [];
    profiles = createProfiles(database);
    jobOffers = createJobOffers(database);
    applications = createApplications(database, { jobOffers, profiles, now: () => clock.now });
    coaches = createHumanCoaches(database, { profiles, applications, tailoredDocuments: { get: async () => null }, tailoredCvs: { get: async () => null }, now: () => clock.now });
    reminders = createAppointmentReminders(database, { mailer: { send: async (message) => void outbox.push(message) }, baseURL: "https://app.jobbbox.fr", now: () => clock.now });
    marie = await signIn("marie.dupont@example.fr");
    paul = await signIn("paul.martin@example.fr");
  }, 60_000);
  afterEach(async () => {
    await testAuth.stop();
  }, 60_000);

  it("emails the Candidate at 18:00 the day before an Interview tomorrow at 09:00, once, with its time, place and a link to the Agenda", async () => {
    await interview(marie, "2026-10-21T09:00", { place: "12 rue de la République, Lyon" });

    at(REMINDER_TIME);
    await reminders.sendDue();

    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.to).toBe("marie.dupont@example.fr");
    expect(outbox[0]!.text).toContain("09:00");
    expect(outbox[0]!.text).toContain("DAF H/F");
    expect(outbox[0]!.text).toContain("12 rue de la République, Lyon");
    expect(outbox[0]!.text).toContain("https://app.jobbbox.fr/agenda");
  });

  it("sends nothing for a Cancelled Interview", async () => {
    const { applicationId, id } = await interview(marie, "2026-10-21T09:00");
    await applications.cancelInterview(marie, applicationId, id);

    at(REMINDER_TIME);
    await reminders.sendDue();

    expect(outbox).toEqual([]);
  });

  it("sends nothing for an Agenda Item entered after 18:00 for tomorrow, even when the job runs later that evening", async () => {
    at(EVENING);
    await interview(marie, "2026-10-21T09:00");

    await reminders.sendDue();

    expect(outbox).toEqual([]);
  });

  it("sends nothing twice when the job runs again, or on two workers at once", async () => {
    await interview(marie, "2026-10-21T09:00");

    at(REMINDER_TIME);
    await Promise.all([reminders.sendDue(), reminders.sendDue()]);
    at("2026-10-20T16:30:00.000Z");
    await reminders.sendDue();

    expect(outbox).toHaveLength(1);
  });

  it("still emails the other Candidates when one email fails, and sends the failed one on the next run", async () => {
    await interview(marie, "2026-10-21T09:00");
    await interview(paul, "2026-10-21T10:00");
    let down = true;
    const flaky = createAppointmentReminders(database, {
      mailer: {
        send: async (message) => {
          if (down && message.to === "marie.dupont@example.fr") throw new Error("mailbox unavailable");
          outbox.push(message);
        },
      },
      baseURL: "https://app.jobbbox.fr",
      now: () => clock.now,
    });

    at(REMINDER_TIME);
    expect(await flaky.sendDue()).toMatchObject({ emails: 1, items: 1, failed: 1 });
    expect(outbox.map((message) => message.to)).toEqual(["paul.martin@example.fr"]);

    down = false;
    at("2026-10-20T16:30:00.000Z");
    expect(await flaky.sendDue()).toMatchObject({ emails: 1, items: 1, failed: 0 });
    expect(outbox.map((message) => message.to)).toEqual(["paul.martin@example.fr", "marie.dupont@example.fr"]);
  });

  it("reminds a Rescheduled Interview again for its new date", async () => {
    const { applicationId, id } = await interview(marie, "2026-10-21T09:00");
    at(REMINDER_TIME);
    await reminders.sendDue();
    at("2026-10-21T05:00:00.000Z"); // 07:00 on the day: moved to the next day
    await applications.editInterview(marie, applicationId, id, { scheduledAt: "2026-10-22T11:00" });

    at("2026-10-21T16:00:00.000Z");
    await reminders.sendDue();

    expect(outbox).toHaveLength(2);
    expect(outbox[1]!.text).toContain("11:00");
  });

  describe("Coaching Sessions", () => {
    let paid = 0;
    /** A Human Coach named `name`. */
    async function addCoach(name: string) {
      const added = await coaches.add({ name, email: `${name.split(" ")[0]!.toLowerCase()}@rh-conseil.fr`, bookingUrl: `https://cal.com/${name.split(" ")[0]!.toLowerCase()}/seance` });
      if (!added.ok) throw new Error("fixture Human Coach refused");
      return added.coach;
    }
    /** A Coaching Session `owner` paid with `coachId`; its id. */
    async function paySession(owner: string, coachId: string) {
      paid += 1;
      await coaches.recordPaidSession({ checkoutSessionId: `cs_reminder_${paid}`, candidateId: owner, coachId, amount: 9000, currency: "eur" });
      return (await coaches.sessions(owner))[0]!.id;
    }

    it("lists a dated Coaching Session with its Human Coach and video link in the same email as an Interview; the Human Coach gets none", async () => {
      const sophie = await addCoach("Sophie Martin");
      const sessionId = await paySession(marie, sophie.id);
      await coaches.scheduleSession(marie, sessionId, { scheduledAt: "2026-10-21T14:00", videoLink: "https://meet.google.com/abc" });
      await interview(marie, "2026-10-21T09:00");

      at(REMINDER_TIME);
      await reminders.sendDue();

      expect(outbox.map((message) => message.to)).toEqual(["marie.dupont@example.fr"]);
      const text = outbox[0]!.text;
      expect(text).toContain("Sophie Martin");
      expect(text).toContain("https://meet.google.com/abc");
      expect(text.indexOf("09:00")).toBeLessThan(text.indexOf("14:00"));
    });

    it("sends nothing for a cancelled Coaching Session", async () => {
      const sophie = await addCoach("Sophie Martin");
      const sessionId = await paySession(marie, sophie.id);
      await coaches.scheduleSession(marie, sessionId, { scheduledAt: "2026-10-21T14:00" });
      await coaches.cancelSession(marie, sessionId);

      at(REMINDER_TIME);
      await reminders.sendDue();

      expect(outbox).toEqual([]);
    });
  });

  it("writes the email in the Candidate's Interface Language: French by default, English when they chose it; greeting them by their Preferred Name, or by no name (#921)", async () => {
    await database.query(`UPDATE candidate SET "interfaceLanguage" = 'en' WHERE id = $1`, [paul]);
    await database.query(`UPDATE candidate SET given_name = 'Marie', preferred_name = 'Mimi' WHERE id = $1`, [marie]);
    await database.query(`UPDATE candidate SET preferred_name = NULL WHERE id = $1`, [paul]);
    await interview(marie, "2026-10-21T09:00", { place: "Lyon" });
    await interview(paul, "2026-10-21T14:30", { place: "Paris" });

    at(REMINDER_TIME);
    await reminders.sendDue();

    const forMarie = outbox.find((message) => message.to === "marie.dupont@example.fr")!;
    const forPaul = outbox.find((message) => message.to === "paul.martin@example.fr")!;
    expect(forMarie.subject).toBe("Rappel : votre rendez-vous de demain, mercredi 21 octobre 2026");
    expect(forMarie.text.startsWith("Bonjour Mimi,\n\n")).toBe(true);
    expect(forPaul.text.startsWith("Hello,\n\n")).toBe(true);
    expect(forMarie.text).toContain("09:00 · Entretien : DAF H/F chez Acme Industrie");
    expect(forMarie.text).toContain("Lieu ou lien : Lyon");
    expect(forPaul.subject).toBe("Reminder: your appointment tomorrow, Wednesday, October 21, 2026");
    expect(forPaul.text).toContain("2:30 PM · Interview: DAF H/F at Acme Industrie");
    expect(forPaul.text).toContain("Place or link: Paris");
    expect(forPaul.text).toContain("https://app.jobbbox.fr/compte/rappels");
  });

  it("sends nothing to a Candidate who switched Appointment Reminders off, and again once switched back on", async () => {
    expect(await reminders.enabled(marie)).toBe(true);
    await reminders.setEnabled(marie, false);
    await interview(marie, "2026-10-21T09:00");
    await interview(paul, "2026-10-21T09:00");

    at(REMINDER_TIME);
    await reminders.sendDue();

    expect(await reminders.enabled(marie)).toBe(false);
    expect(outbox.map((message) => message.to)).toEqual(["paul.martin@example.fr"]);

    await reminders.setEnabled(marie, true);
    await interview(marie, "2026-10-22T09:00");
    at("2026-10-21T16:00:00.000Z");
    await reminders.sendDue();

    expect(outbox.map((message) => message.to)).toEqual(["paul.martin@example.fr", "marie.dupont@example.fr"]);
  });

  it("emails each Candidate only their own Agenda Items", async () => {
    await interview(marie, "2026-10-21T09:00", { title: "DAF H/F" });
    await interview(paul, "2026-10-21T10:00", { title: "Contrôleur de gestion" });

    at(REMINDER_TIME);
    await reminders.sendDue();

    const forPaul = outbox.find((message) => message.to === "paul.martin@example.fr")!;
    expect(outbox).toHaveLength(2);
    expect(forPaul.text).toContain("Contrôleur de gestion");
    expect(forPaul.text).not.toContain("DAF H/F");
  });

  describe("employer logos (ADR-0126, #1276)", () => {
    const logoImages = (html: string) => [...html.matchAll(/<img\b[^>]*\/logos\/d\/[^>]*>/g)].map(([image]) => image);
    const monograms = (html: string) => [...html.matchAll(/class="jb-monogram\d"[^>]*>([^<]*)<\/td>/g)].map(([, initials]) => initials);

    it("draws each Interview's employer's logo when one is stored when it is sent, else its Monogram; the text part unchanged", async () => {
      await createOfficialDomains(database, { enqueue: async () => {} }).keep("name:acme industrie", "https://acme-industrie.fr", "careers_site");
      await createOfficialDomains(database, { enqueue: async () => {} }).keep("name:cabinet lumiere", "https://lumiere.fr", "careers_site");
      await interview(marie, "2026-10-21T09:00", { title: "DAF H/F", employer: "Acme Industrie" });
      await interview(marie, "2026-10-21T14:00", { title: "Responsable financier", employer: "Cabinet Lumière" });
      await interview(marie, "2026-10-21T16:00", { title: "Contrôleur de gestion", employer: "Sans Domaine" });
      const asked: string[][] = [];
      const withLogos = createAppointmentReminders(database, {
        mailer: { send: async (message) => void outbox.push(message) },
        baseURL: "https://app.jobbbox.fr",
        now: () => clock.now,
        logos: { stored: async (domains) => (asked.push([...domains]), new Set(domains.filter((domain) => domain === "acme-industrie.fr"))) },
      });

      at(REMINDER_TIME);
      await withLogos.sendDue();

      expect(outbox).toHaveLength(1);
      expect(asked.map((domains) => [...domains].sort())).toEqual([["acme-industrie.fr", "lumiere.fr"]]);
      const html = outbox[0]!.html!;
      const images = logoImages(html);
      expect(images).toHaveLength(1);
      expect(images[0]).toContain('src="https://jobbbox.ai/logos/d/acme-industrie.fr.png?s=64"');
      expect(html.indexOf(images[0]!)).toBeLessThan(html.indexOf("DAF H/F"));
      expect(monograms(html)).toEqual(["CL", "SD"]);
      expect(html).not.toContain("lumiere.fr");
      expect(outbox[0]!.text).not.toContain("/logos/");
    });

    it("is still sent, with Monograms, when the logo store cannot be read, or without one", async () => {
      await createOfficialDomains(database, { enqueue: async () => {} }).keep("name:acme industrie", "https://acme-industrie.fr", "careers_site");
      await interview(marie, "2026-10-21T09:00");
      await interview(paul, "2026-10-21T09:00");
      const failing = createAppointmentReminders(database, {
        mailer: { send: async (message) => void outbox.push(message) },
        baseURL: "https://app.jobbbox.fr",
        now: () => clock.now,
        logos: { stored: async () => Promise.reject(new Error("down")) },
      });

      at(REMINDER_TIME);
      await failing.sendDue();
      await database.query("DELETE FROM appointment_reminder");
      await reminders.sendDue();

      expect(outbox).toHaveLength(4);
      for (const { html } of outbox) {
        expect(logoImages(html!)).toEqual([]);
        expect(monograms(html!)).toEqual(["AI"]);
      }
    });
  });

  describe("as a Push notification (#699)", () => {
    let queued: { personId: string; notification: PushNotification }[];
    let pushing: AppointmentReminders;

    beforeEach(async () => {
      await migratePushNotifications(database);
      queued = [];
      const push = createPushNotifications(database, {
        senders: () => ({}),
        now: () => clock.now,
        queue: { send: async (_name, data) => void queued.push(data as { personId: string; notification: PushNotification }) },
      });
      pushing = createAppointmentReminders(database, { mailer: { send: async (message) => void outbox.push(message) }, baseURL: "https://app.jobbbox.fr", now: () => clock.now, push });
    });

    it("notifies the Candidate at 18:00 the day before, once for the whole next day, opening the Agenda; once only when the job runs again", async () => {
      await interview(marie, "2026-10-21T09:00");
      await interview(marie, "2026-10-21T15:00");

      at(REMINDER_TIME);
      expect(await pushing.sendDue()).toEqual({ emails: 1, items: 2, failed: 0, notified: 1 });
      at("2026-10-20T16:30:00.000Z");
      await Promise.all([pushing.sendDue(), pushing.sendDue()]);

      expect(queued).toEqual([{ personId: marie, notification: { event: "appointment_reminder" } }]);
    });

    it("follows the email's rules: nothing for a cancelled item, one entered after 18:00, nor another day; a Rescheduled one again for its new day", async () => {
      const { applicationId, id } = await interview(marie, "2026-10-21T09:00");
      await applications.cancelInterview(marie, applicationId, id);
      await interview(marie, "2026-10-22T09:00");
      at(EVENING);
      await interview(paul, "2026-10-21T09:00");
      await pushing.sendDue();
      expect(queued).toEqual([]);

      const moved = await interview(paul, "2026-10-22T10:00");
      at("2026-10-21T16:00:00.000Z");
      await pushing.sendDue();
      at("2026-10-22T05:00:00.000Z");
      await applications.editInterview(paul, moved.applicationId, moved.id, { scheduledAt: "2026-10-23T11:00" });
      at("2026-10-22T16:00:00.000Z");
      await pushing.sendDue();

      expect(queued.map(({ personId }) => personId)).toEqual([marie, paul, paul]);
    });

    it("has its own switch: the email switched off, the notification still goes; the notification switched off, the email still goes", async () => {
      await pushing.setEnabled(marie, false);
      await createPushNotifications(database, { senders: () => ({}) }).setEnabled(paul, "appointment_reminder", false);
      await interview(marie, "2026-10-21T09:00");
      await interview(paul, "2026-10-21T09:00");

      at(REMINDER_TIME);
      await pushing.sendDue();

      expect(queued.map(({ personId }) => personId)).toEqual([marie]);
      expect(outbox.map((message) => message.to)).toEqual(["paul.martin@example.fr"]);
    });
  });

  it("sends nothing for the day after tomorrow, nor for later today", async () => {
    await interview(marie, "2026-10-22T09:00", { title: "Après-demain" });
    await interview(marie, "2026-10-20T20:00", { title: "Ce soir" });

    at(REMINDER_TIME);
    await reminders.sendDue();

    expect(outbox).toEqual([]);
  });
});
