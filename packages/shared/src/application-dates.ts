/**
 * The dates an Application's card shows on Mes candidatures (#1325), web and app: its Job Offer's Posting date,
 * « publiée le 3 déc. », or, when its source stated none, the day the Candidate saved it, « enregistrée le 5 déc. »; and
 * the day of its next Interview, « Entretien le 17 déc. », null when none is to come. Each a day in French time, as the
 * Boîte de réception writes it: its day and month, no year.
 *
 *   const { dated, interview } = applicationDates(row, i18n.language);
 *   t(dated.kind === "posted" ? "applicationsMenu.postedOn" : "applicationsMenu.savedOn", { date: dated.day });
 */
export interface ApplicationDates {
  dated: { kind: "posted" | "saved"; day: string };
  interview: string | null;
}

type Instant = string | Date;

/**
 * `postedAt`: the Job Offer's Posting date, null when unknown; `savedAt`: when the Candidate saved it; `nextInterviewAt`:
 * its next Interview not cancelled, null when none. Written in `language`.
 */
export function applicationDates({ postedAt, savedAt, nextInterviewAt }: { postedAt: Instant | null; savedAt: Instant; nextInterviewAt: Instant | null }, language: string): ApplicationDates {
  const format = new Intl.DateTimeFormat(language, { day: "numeric", month: "short", timeZone: "Europe/Paris" });
  const day = (instant: Instant) => format.format(new Date(instant));
  return {
    dated: postedAt === null ? { kind: "saved", day: day(savedAt) } : { kind: "posted", day: day(postedAt) },
    interview: nextInterviewAt === null ? null : day(nextInterviewAt),
  };
}
