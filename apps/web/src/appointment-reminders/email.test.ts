import { describe, expect, it } from "vitest";
import { appointmentReminderEmail, type ReminderEmailItem } from "./email";

const items: ReminderEmailItem[] = [
  { table: "interview", scheduledAt: new Date("2026-10-21T07:00:00Z"), durationMinutes: 60, note: null, title: "DAF H/F", employer: "Acme Industrie", format: "on_site", place: "Lyon" },
  { table: "coaching_session", scheduledAt: new Date("2026-10-21T12:30:00Z"), durationMinutes: 45, note: null, coach: "Sophie Martin", videoLink: null },
];
const links = { agendaUrl: "https://app.jobbbox.fr/agenda?vue=liste", settingsUrl: "https://app.jobbbox.fr/compte/rappels" };

describe("the Appointment Reminder's Coaching Session time (« Espace coach v2 », ADR-0107)", () => {
  it("off (or not given): French time, like an Interview's, as before the Human Coach epic, whatever time zone it is given", () => {
    const before = appointmentReminderEmail({ items, ...links }, "fr");
    expect(before.text).toContain("14:30 · Séance de coaching avec Sophie Martin");
    expect(before.text).not.toContain("Europe/Paris");
    expect(appointmentReminderEmail({ items, ...links, coachSpaceV2: false, timeZone: "America/Montreal" }, "fr")).toEqual(before);
    expect(appointmentReminderEmail({ items, ...links }, "en").text).toContain("2:30 PM · Coaching session with Sophie Martin");
  });

  it("on: the Candidate's time zone, with Paris alongside (ADR-0096); an Interview's still in French time", () => {
    const text = appointmentReminderEmail({ items, ...links, coachSpaceV2: true, timeZone: "America/Montreal" }, "fr").text;
    expect(text).toContain("(America/Montreal)");
    expect(text).toContain("08:30");
    expect(text).toContain("14:30 (Europe/Paris) · Séance de coaching avec Sophie Martin");
    expect(text).toContain("09:00 · Entretien");
    expect(appointmentReminderEmail({ items, ...links, coachSpaceV2: true }, "fr").text).toContain("14:30 (Europe/Paris) · Séance de coaching");
  });
});

describe("the Appointment Reminder's employer logos (ADR-0126, #1276)", () => {
  const [interview, coachingSession] = items as [Extract<ReminderEmailItem, { table: "interview" }>, ReminderEmailItem];
  const logoImages = (html: string) => [...html.matchAll(/<img\b[^>]*\/logos\/d\/[^>]*>/g)].map(([image]) => image);
  const monograms = (html: string) => [...html.matchAll(/class="jb-monogram\d"[^>]*>([^<]*)<\/td>/g)].map(([, initials]) => initials);

  it("draws an Interview's employer's logo left of its card's title when one is stored, at an address naming no recipient", () => {
    const { html } = appointmentReminderEmail({ items: [{ ...interview, employerDomain: "acme.fr", employerLogo: true }, coachingSession], ...links }, "fr");
    const [logo, ...others] = logoImages(html);
    expect(others).toEqual([]);
    expect(logo).toContain('src="https://jobbbox.ai/logos/d/acme.fr.png?s=64"');
    expect(html.indexOf(logo!)).toBeLessThan(html.indexOf("Entretien"));
    expect(monograms(html)).toEqual([]);
    // The same in another Candidate's reminder.
    expect(logoImages(appointmentReminderEmail({ items: [{ ...interview, employerDomain: "acme.fr", employerLogo: true }], ...links, preferredName: "Jo" }, "en").html)).toEqual([logo]);
  });

  it("draws its employer's Monogram, no image, without a domain or without a logo stored", () => {
    for (const employer of [{}, { employerDomain: "acme.fr", employerLogo: false }, { employerDomain: null, employerLogo: true }]) {
      const { html } = appointmentReminderEmail({ items: [{ ...interview, ...employer }, coachingSession], ...links }, "fr");
      expect(logoImages(html)).toEqual([]);
      expect(monograms(html)).toEqual(["AI"]);
    }
  });

  it("draws no tile for an Interview with no employer, nor for a Coaching Session (its Human Coach is no company)", () => {
    const { html } = appointmentReminderEmail({ items: [{ ...interview, employer: null, employerDomain: "acme.fr", employerLogo: true }, coachingSession], ...links }, "fr");
    expect(logoImages(html)).toEqual([]);
    expect(monograms(html)).toEqual([]);
  });

  it("leaves the text part as it was", () => {
    expect(appointmentReminderEmail({ items: [{ ...interview, employerDomain: "acme.fr", employerLogo: true }, coachingSession], ...links }, "fr").text).toBe(appointmentReminderEmail({ items, ...links }, "fr").text);
  });
});
