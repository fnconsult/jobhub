"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { inlineCommit } from "./inline-edit";

/** What saving one inline-edit value came to: saved, or the message to show. */
export type InlineSaveResult = { ok: true } | { ok: false; message: string };

type Notice = { kind: "saved" } | { kind: "error"; message: string } | null;

/**
 * One value edited in place that saves on change (blur, Enter, or a new choice
 * in a select), the way the approved prototype (#132) edits a Profile's name and
 * Search Criteria. A required value left blank goes back to the saved one;
 * Escape puts the saved value back too. `save` gets the trimmed value and
 * never throws: a failure is a result with its message.
 */
export function useInlineEdit({ saved: initial, required, save }: { saved: string; required: boolean; save: (value: string) => Promise<InlineSaveResult> }) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);

  async function commit(next: string = value) {
    switch (inlineCommit({ saved, value: next, required })) {
      case "unchanged":
        return;
      case "revert":
        setValue(saved);
        return;
      case "save": {
        setSaving(true);
        setNotice(null);
        const result = await save(next.trim());
        setSaving(false);
        if (result.ok) {
          setSaved(next.trim());
          setValue(next.trim());
          setNotice({ kind: "saved" });
        } else {
          setNotice({ kind: "error", message: result.message });
        }
      }
    }
  }

  return {
    value,
    saving,
    notice,
    /** Props for the input, textarea or select. */
    field: {
      value,
      className: "inline-edit",
      "aria-invalid": notice?.kind === "error" ? true : undefined,
      onChange: (event: { target: { value: string } }) => setValue(event.target.value),
      onFocus: () => setNotice(null),
      onBlur: () => void commit(),
    },
    /** For a single-line field: Enter saves, Escape puts the saved value back. */
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        (event.currentTarget as HTMLElement).blur();
      } else if (event.key === "Escape") {
        setValue(saved);
        setNotice(null);
      }
    },
    /** Props for a select, which saves as soon as the Candidate picks another option. */
    select: {
      value,
      className: "inline-edit",
      "aria-invalid": notice?.kind === "error" ? true : undefined,
      onFocus: () => setNotice(null),
      onChange: (event: { target: { value: string } }) => {
        setValue(event.target.value);
        void commit(event.target.value);
      },
    },
  };
}

/** The "… enregistré" flag after a save, or the problem with the value. */
export function InlineNotice({ notice, savedLabel, id }: { notice: Notice; savedLabel: string; id?: string }): ReactNode {
  return (
    <>
      <span className="saved-flag" role="status">
        {notice?.kind === "saved" ? savedLabel : ""}
      </span>
      {notice?.kind === "error" ? (
        <span className="field-error" role="alert" id={id}>
          {notice.message}
        </span>
      ) : null}
    </>
  );
}

/**
 * A textarea that grows with its text. `field-sizing: content` (app.css) does
 * it where supported; elsewhere (Firefox, older Safari) its height follows its
 * text, refitted on each change, once the fonts are in and when its width
 * changes (the lines wrap differently), as the approved prototype (#132) does.
 * `fitWidth`: as wide as its text on one line, measured in every browser and given
 * as `--fit-width`, which app.css makes its width up to its `max-width` (a page's
 * title). Neither `field-sizing` (its width taken a little short, the last word
 * wrapping half way across the Top Bar) nor a textarea's 20 default columns, where
 * it is missing, gave it the room its words take.
 */
export function GrowingTextarea({ fitWidth = false, ...props }: ComponentProps<"textarea"> & { fitWidth?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    if (fitWidth) fitWidthToText(ref.current);
    if (!growsByItself()) fitToText(ref.current);
  }, [props.value, fitWidth]);
  useEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    void document.fonts?.ready.then(() => {
      if (!textarea.isConnected) return;
      if (fitWidth) fitWidthToText(textarea);
      if (!growsByItself()) fitToText(textarea);
    });
    if (growsByItself() || typeof ResizeObserver === "undefined") return;
    let width = textarea.clientWidth;
    const observer = new ResizeObserver(() => {
      if (textarea.clientWidth === width) return;
      width = textarea.clientWidth;
      fitToText(textarea);
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [fitWidth]);
  return <textarea ref={ref} {...props} />;
}

function growsByItself(): boolean {
  return typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");
}

function fitToText(textarea: HTMLTextAreaElement) {
  textarea.style.height = "auto";
  // border-box: the height takes in the borders, which scrollHeight leaves out.
  textarea.style.height = `${textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight}px`;
}

/** Its text on one line, in its own font, measured off screen; with its padding, borders and a pixel for rounding. */
function fitWidthToText(textarea: HTMLTextAreaElement) {
  const style = getComputedStyle(textarea);
  const probe = document.createElement("span");
  probe.style.cssText = "position: absolute; visibility: hidden; white-space: pre; left: -10000px; top: 0;";
  probe.style.font = style.font;
  probe.style.letterSpacing = style.letterSpacing;
  probe.style.textTransform = style.textTransform;
  probe.textContent = textarea.value || textarea.placeholder || " ";
  document.body.append(probe);
  const text = probe.getBoundingClientRect().width;
  probe.remove();
  const frame = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((sum, side) => sum + (parseFloat(style[side as "paddingLeft"]) || 0), 0);
  // On its title field too, whose flex basis it is: sized by the textarea's own idea of its width, the field kept it short.
  const width = `${Math.ceil(text + frame) + 1}px`;
  textarea.style.setProperty("--fit-width", width);
  (textarea.closest<HTMLElement>(".title-field") ?? textarea).style.setProperty("--fit-width", width);
}
