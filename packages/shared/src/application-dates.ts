import { parisDay } from "./offer-box";

/**
 * The dates an Application's card shows on Mes candidatures (#1325), web and app: its Job Offer's Posting date,
 * « publiée le 3 déc. », or, when its source stated none, the day the Candidate saved it, « enregistrée le 5 déc. »; and
 * the day of its next Interview, « Entretien le 17 déc. », null when none is to come. Each a day in French time, as the
 * Boîte de réception writes it, its year only when it is not this year's.
 *
 *   const { dated, interview } = applicationDates(row, { language: i18n.language, today: parisDay(new Date()) });
 *   t(dated.kind === "posted" ? "applicationsMenu.postedOn" : "applicationsMenu.savedOn", { date: dated.day });
 */
export interface ApplicationDates {
  dated: { kind: "posted" | "saved"; day: string };
  interview: string | null;
}

type Instant = string | Date;

/**
 * `postedAt`: the Job Offer's Posting date, null when unknown; `savedAt`: when the Candidate saved it; `nextInterviewAt`:
 * its next Interview not cancelled, null when none. `today`: the day it is in Paris ("2026-12-10"), for the year.
 */
export function applicationDates(
  { postedAt, savedAt, nextInterviewAt }: { postedAt: Instant | null; savedAt: Instant; nextInterviewAt: Instant | null },
  { language, today }: { language: string; today: string },
): ApplicationDates {
  const day = (instant: Instant) => {
    const sameYear = parisDay(instant).slice(0, 4) === today.slice(0, 4);
    return new Intl.DateTimeFormat(language, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "Europe/Paris" }).format(new Date(instant));
  };
  return {
    dated: postedAt === null ? { kind: "saved", day: day(savedAt) } : { kind: "posted", day: day(postedAt) },
    interview: nextInterviewAt === null ? null : day(nextInterviewAt),
  };
}
