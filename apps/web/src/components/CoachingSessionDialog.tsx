"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toolEntity } from "@jobhub/shared";
import { buttonClass } from "@/design/button-class";
import { EntityName } from "@/design/EntityLogo";
import { Drawer } from "@/design/Drawer";
import { Field, Textarea, TextInput } from "@/design/Field";
import { Note } from "@/design/Note";
import type { SessionEditor } from "@/human-coaches";
import type { FieldError } from "@/validation";

/** Cal.com, where a label names it, with its Entity Logo (ADR-0126 point 5, #1271). */
const CAL_COM = toolEntity("cal-com");

/** A Coaching Session's date and where it takes place, as its form starts from. */
export interface CoachingSessionFields {
  id: string;
  /** Its date and time as typed in French time ("2026-11-12T14:30"); empty while unscheduled. */
  scheduledAt: string;
  durationMinutes: number | null;
  videoLink: string | null;
  note: string | null;
}

/** Where each editor saves (ADR-0027): the Candidate on their own sessions, the Human Coach on theirs, from the Coach space. */
const ENDPOINT: Record<SessionEditor, (id: string) => string> = {
  candidate: (id) => `/api/coaching/sessions/${id}`,
  coach: (id) => `/api/coach-space/sessions/${id}`,
};

/** What the button reads while the session is unscheduled, per editor. */
const ENTER_DATE = {
  candidate: {
    text: "coachingSession.enterDate",
    label: "coachingSession.enterDateFor",
  },
  coach: {
    text: "coachingSession.coachEnterDate",
    label: "coachingSession.coachEnterDateFor",
  },
} as const;

/**
 * Enters or edits a Coaching Session's date, booked on the Human Coach's Cal.com page (ADR-0027): a
 * button opening a Drawer (#462) with its date and time in French time, duration and
 * video link, and, for the Candidate, their note. `editor` says who: the Candidate (the default) or
 * the Human Coach, from the Coach space, who never sees or changes the note. Unscheduled, the button
 * reads « J'ai réservé : saisir la date » (the coach's: « Saisir la date »); dated, « Modifier la
 * date ». Its accessible name starts with that text and names `withName` (the Human Coach for the
 * Candidate, the Candidate for the coach), so that several sessions' buttons are told apart. Saved, it
 * closes and the page refreshes.
 */
export function CoachingSessionDialog({
  session,
  withName,
  editor = "candidate",
  withVideoLink = true,
  coachSpaceV2 = false,
  className = buttonClass(),
}: {
  session: CoachingSessionFields;
  withName: string;
  editor?: SessionEditor;
  withVideoLink?: boolean;
  /**
   * « Espace coach v2 » (ADR-0107): on, only the fields edited are sent, and a booking linked to Cal.com leads there;
   * off, every field is sent, as before the Human Coach epic.
   */
  coachSpaceV2?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const unscheduled = session.scheduledAt === "";
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button className={className} type="button" aria-label={t(unscheduled ? ENTER_DATE[editor].label : "coachingSession.editFor", { name: withName })}>
          {t(unscheduled ? ENTER_DATE[editor].text : "coachingSession.edit")}
        </button>
      }
      title={t("coachingSession.title", { name: withName })}
    >
      {/* Mounted on each opening, from the session as the page last read it. */}
      <CoachingSessionForm
        session={session}
        editor={editor}
        withVideoLink={withVideoLink}
        coachSpaceV2={coachSpaceV2}
        onSaved={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
    </Drawer>
  );
}

/** What to say under each field the app refused. */
const ERROR_MESSAGES = {
  scheduledAt: "coachingSession.invalidDate",
  durationMinutes: "coachingSession.invalidDuration",
  videoLink: "coachingSession.invalidVideoLink",
  note: "coachingSession.invalidNote",
} as const;
type SessionField = keyof typeof ERROR_MESSAGES;

function CoachingSessionForm({
  session,
  editor,
  withVideoLink,
  coachSpaceV2,
  onSaved,
  onCancel,
}: {
  session: CoachingSessionFields;
  editor: SessionEditor;
  withVideoLink: boolean;
  coachSpaceV2: boolean;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const id = useId();
  const [initial] = useState(session);
  const [scheduledAt, setScheduledAt] = useState(session.scheduledAt);
  const [durationMinutes, setDurationMinutes] = useState(session.durationMinutes === null ? "" : String(session.durationMinutes));
  const [videoLink, setVideoLink] = useState(session.videoLink ?? "");
  const [note, setNote] = useState(session.note ?? "");
  const [working, setWorking] = useState(false);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [failed, setFailed] = useState<boolean | "over">(false);
  const [useCal, setUseCal] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setFailed(false);
    let response: Response | null = null;
    try {
      // A datetime-local value ("2026-11-12T14:30") is French time: the app reads it so.
      const fields = coachSpaceV2
        ? {
            scheduledAt,
            ...(durationMinutes !== (initial.durationMinutes === null ? "" : String(initial.durationMinutes))
              ? {
                  durationMinutes: durationMinutes.trim() === "" ? null : Number(durationMinutes),
                }
              : {}),
            ...(withVideoLink && videoLink !== (initial.videoLink ?? "") ? { videoLink } : {}),
          }
        : {
            scheduledAt,
            durationMinutes: durationMinutes.trim() === "" ? null : Number(durationMinutes),
            videoLink,
          };
      response = await fetch(ENDPOINT[editor](session.id), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(editor === "candidate" && (!coachSpaceV2 || note !== (initial.note ?? "")) ? { ...fields, note } : fields),
      });
    } catch {
      response = null;
    }
    setWorking(false);
    if (response?.ok) {
      onSaved();
      router.refresh();
      return;
    }
    const result: { errors?: FieldError[]; error?: string } = response ? await response.json().catch(() => ({})) : {};
    if (coachSpaceV2 && result.error === "use_cal") {
      setUseCal(true);
      return;
    }
    if (Array.isArray(result.errors)) setErrors(result.errors);
    else setFailed(result.error === "too_late" ? "over" : true);
  }

  /** The error under `field`, if the app refused it. */
  function errorOf(field: SessionField) {
    const error = errors.find((candidate) => candidate.field === field);
    if (!error) return null;
    return {
      text: t(field === "scheduledAt" && error.code === "required" ? "coachingSession.requiredDate" : ERROR_MESSAGES[field]),
    };
  }

  const dateError = errorOf("scheduledAt");
  const durationError = errorOf("durationMinutes");
  const videoLinkError = errorOf("videoLink");
  const noteError = errorOf("note");
  return (
    <form className="stack" onSubmit={submit} noValidate>
      {useCal ? (
        <Note tone="warn" role="alert">
          <p>{t("coachingBooking.useCal")}</p>
          <a href={editor === "coach" ? "https://app.cal.com/bookings" : `/coachs/seances/${session.id}/reserver`}>{/* Cal.com, named by the label, with its Entity Logo (ADR-0126 point 5, #1271). */}
            <EntityName entity={CAL_COM}>{t("coachingBooking.manage")}</EntityName>
          </a>
        </Note>
      ) : null}
      <Field id={`${id}-date`} label={t("coachingSession.date")} error={dateError?.text}>
        <TextInput type="datetime-local" required value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} />
      </Field>
      <Field id={`${id}-duration`} label={t("coachingSession.duration")} error={durationError?.text}>
        <TextInput
          type="number"
          inputMode="numeric"
          min={5}
          max={600}
          step={5}
          value={durationMinutes}
          onChange={(event) => setDurationMinutes(event.target.value)}
        />
      </Field>
      {withVideoLink ? (
        <Field id={`${id}-video`} label={t("coachingSession.videoLink")} hint={t("coachingSession.videoLinkHint")} error={videoLinkError?.text}>
          <TextInput type="url" inputMode="url" maxLength={500} value={videoLink} onChange={(event) => setVideoLink(event.target.value)} />
        </Field>
      ) : null}
      {editor === "candidate" ? (
        <Field id={`${id}-note`} label={t("coachingSession.note")} error={noteError?.text}>
          <Textarea maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
      ) : null}
      <div className="actions">
        <button className={buttonClass({ variant: "primary" })} type="submit" disabled={working}>
          {working ? t("coachingSession.working") : t("coachingSession.save")}
        </button>
        <button className={buttonClass()} type="button" disabled={working} onClick={onCancel}>
          {t("coachingSession.cancel")}
        </button>
      </div>
      {failed ? (
        // « over »: the session ended while the page was open (#1022).
        <Note tone={failed === "over" ? "warn" : "danger"} role="alert">
          {t(failed === "over" ? "coachingSession.over" : "coachingSession.error")}
        </Note>
      ) : null}
    </form>
  );
}
