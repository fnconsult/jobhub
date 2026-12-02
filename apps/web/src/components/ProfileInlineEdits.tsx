"use client";

import type { SearchCriteria } from "@jobhub/shared";
import { useRouter } from "next/navigation";
import { Fragment, useId, useRef, useState, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import type { ProfileFieldError } from "@/profiles";
import { PROFILE_NAME_MAX_LENGTH } from "@/profiles/limits";
import { INDUSTRY_FIELDS } from "./industry-choices";
import { IndustryInput, useIndustryLabels, useIndustryReference, type IndustryValue } from "./IndustryInputs";
import { GrowingTextarea, InlineNotice, useInlineEdit, type InlineSaveResult } from "./InlineEdit";
import {
  ContractTypeChoices,
  criteriaFieldsOf,
  LocationsInput,
  RemoteWorkChoices,
  searchCriteriaInput,
  type ChoicesProps,
  type CriteriaFields,
} from "./SearchCriteriaFields";

type Problem = ProfileFieldError | "archived" | "failed";

/** Sends one change of the Profile: null when saved, otherwise the problem with `field`. */
async function patchProfile(profileId: string, body: object, field: string): Promise<Problem | null> {
  try {
    const response = await fetch(`/api/profiles/${profileId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) return null;
    const result = await response.json().catch(() => ({}));
    const errors: ProfileFieldError[] = Array.isArray(result.errors) ? result.errors : [];
    return errors.find((each) => each.field === field) ?? errors[0] ?? (result.error === "archived" ? "archived" : "failed");
  } catch {
    return "failed";
  }
}

/** What to tell the Candidate about a refused change. */
function useProblemMessage() {
  const { t } = useTranslation();
  return (problem: Problem, maxLength?: number): string => {
    if (problem === "archived") return t("searchCriteriaEditor.archived");
    if (problem === "failed") return t("profileActions.error");
    if (problem.code === "too_long") return t("cvReview.tooLong", { max: maxLength });
    return problem.code === "required" ? t("cvReview.required") : t("cvReview.invalidValue");
  };
}

/**
 * The Profile's name as the page title, edited in place: it saves when the
 * Candidate leaves it (or presses Enter), and the sidebar follows.
 */
export function ProfileTitle({ profileId, name }: { profileId: string; name: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const id = useId();
  const messageOf = useProblemMessage();
  const edit = useInlineEdit({
    saved: name,
    required: true,
    save: async (value) => {
      const problem = await patchProfile(profileId, { name: value }, "name");
      if (problem) return { ok: false, message: messageOf(problem, PROFILE_NAME_MAX_LENGTH) };
      router.refresh();
      return { ok: true };
    },
  });
  return (
    <div className="title-field">
      <label className="visually-hidden" htmlFor={id}>
        {t("profileActions.name")}
      </label>
      <h1 tabIndex={-1}>
        <GrowingTextarea
          id={id}
          {...edit.field}
          className="inline-edit title-edit"
          fitWidth
          rows={1}
          maxLength={PROFILE_NAME_MAX_LENGTH}
          aria-describedby={edit.notice?.kind === "error" ? `${id}-error` : undefined}
          onKeyDown={edit.onKeyDown}
        />
      </h1>
      <InlineNotice notice={edit.notice} savedLabel={t("profilePage.nameSaved")} id={`${id}-error`} />
    </div>
  );
}

/**
 * An active Profile's Search Criteria as a property list, each value edited in
 * place and saved on change: a text when the Candidate leaves it, a place as
 * soon as it is added or removed, a contract type or remote-work option as
 * soon as it is ticked or unticked, a Sector, Subsector or Domain as soon as it is
 * chosen or removed (#236). Changing them does not rename the Profile.
 */
export function SearchCriteriaProperties({ profileId, searchCriteria }: { profileId: string; searchCriteria: SearchCriteria }) {
  const { t } = useTranslation();
  const router = useRouter();
  const initial = criteriaFieldsOf(searchCriteria);
  // The criteria as last saved: each field saves them all with its own value changed.
  const saved = useRef<CriteriaFields>(initial);
  const messageOf = useProblemMessage();
  // One save at a time, in the order the changes were made: each builds on the one before.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const saveCriteria = (changes: Partial<CriteriaFields>, field: keyof CriteriaFields, maxLength?: number): Promise<InlineSaveResult> => {
    const saving = queue.current.then(async (): Promise<InlineSaveResult> => {
      const next = { ...saved.current, ...changes };
      const problem = await patchProfile(profileId, { searchCriteria: searchCriteriaInput(next) }, `searchCriteria.${field}`);
      if (problem) return { ok: false, message: messageOf(problem, maxLength) };
      saved.current = next;
      router.refresh();
      return { ok: true };
    });
    queue.current = saving;
    return saving;
  };
  const saves = {
    targetRole: (targetRole: string) => saveCriteria({ targetRole }, "targetRole", PROFILE_NAME_MAX_LENGTH),
    locations: (locations: string[]) => saveCriteria({ locations }, "locations"),
    minSalary: (minSalary: string) => saveCriteria({ minSalary }, "minSalary"),
    contractTypes: (contractTypes: CriteriaFields["contractTypes"]) => saveCriteria({ contractTypes }, "contractTypes"),
    remoteWorkOptions: (remoteWorkOptions: CriteriaFields["remoteWorkOptions"]) => saveCriteria({ remoteWorkOptions }, "remoteWorkOptions"),
    industry: (industry: IndustryValue, field: keyof IndustryValue) => saveCriteria(industry, field),
  };
  return (
    <div role="group" aria-label={t("cvReview.searchCriteria")}>
      <dl className="props">
        <Property label={t("cvReview.targetRole")} required maxLength={PROFILE_NAME_MAX_LENGTH} saved={initial.targetRole} save={saves.targetRole} />
        <LocationsProperty saved={searchCriteria.locations} save={saves.locations} />
        <Property label={t("cvReview.minSalary")} numeric saved={initial.minSalary} save={saves.minSalary} />
        <ChoicesProperty
          label={t("cvReview.contractType")}
          Choices={ContractTypeChoices}
          saved={initial.contractTypes}
          save={saves.contractTypes}
        />
        <ChoicesProperty
          label={t("cvReview.remoteWork")}
          Choices={RemoteWorkChoices}
          saved={initial.remoteWorkOptions}
          save={saves.remoteWorkOptions}
          hint={t("searchCriteriaEditor.hint")}
        />
        <IndustryProperties saved={{ sectors: initial.sectors, subsectors: initial.subsectors, domains: initial.domains }} save={saves.industry} />
      </dl>
    </div>
  );
}

type Notice = { kind: "saved" } | { kind: "error"; message: string } | null;

/**
 * The Search Criteria's places, up to five, as chips on a property row (#235): each place added
 * or removed saves at once; a refused change puts the saved places back. The last place stays
 * (Locations is required).
 */
function LocationsProperty({ saved: initial, save }: { saved: string[]; save: (locations: string[]) => Promise<InlineSaveResult> }) {
  const { t } = useTranslation();
  const [locations, setLocations] = useState(initial);
  const saved = useRef(initial);
  const [notice, setNotice] = useState<Notice>(null);
  async function change(next: string[]) {
    setLocations(next);
    setNotice(null);
    const result = await save(next);
    if (result.ok) {
      saved.current = next;
      setNotice({ kind: "saved" });
    } else {
      setLocations(saved.current);
      setNotice({ kind: "error", message: result.message });
    }
  }
  return (
    <>
      <dt>{t("cvReview.locations")}</dt>
      <dd>
        <LocationsInput inline keepOne value={locations} onChange={(next) => void change(next)} />
        <InlineNotice notice={notice} savedLabel={t("profilePage.criteriaSaved")} />
      </dd>
    </>
  );
}

/**
 * The Sectors, Subsectors and Domains (#236) on three property rows, each a combobox with chips: a
 * choice made or removed saves at once (a Sector removed takes its Subsectors with it); a refused
 * one puts the saved choices back. The Subsectors offered are those of the Sectors chosen.
 */
function IndustryProperties({ saved: initial, save }: { saved: IndustryValue; save: (value: IndustryValue, field: keyof IndustryValue) => Promise<InlineSaveResult> }) {
  const { t } = useTranslation();
  const reference = useIndustryReference();
  const labels = useIndustryLabels();
  const [value, setValue] = useState(initial);
  const saved = useRef(initial);
  const [notice, setNotice] = useState<{ field: keyof IndustryValue; notice: Notice } | null>(null);
  async function change(next: IndustryValue, field: keyof IndustryValue) {
    setValue(next);
    setNotice(null);
    const result = await save(next, field);
    if (result.ok) {
      saved.current = next;
      setNotice({ field, notice: { kind: "saved" } });
    } else {
      setValue(saved.current);
      setNotice({ field, notice: { kind: "error", message: result.message } });
    }
  }
  return (
    <>
      {INDUSTRY_FIELDS.map((field) => (
        <Fragment key={field}>
          <dt>{labels[field]}</dt>
          <dd>
            <IndustryInput inline field={field} value={value} reference={reference} onChange={(next) => void change(next, field)} />
            <InlineNotice notice={notice?.field === field ? notice.notice : null} savedLabel={t("profilePage.criteriaSaved")} />
          </dd>
        </Fragment>
      ))}
    </>
  );
}

/**
 * Contract types or remote-work options on a property row, as checkboxes: each tick or untick
 * saves at once; a refused one puts the saved choice back.
 */
function ChoicesProperty<T extends string>(props: {
  label: string;
  Choices: ComponentType<ChoicesProps<T>>;
  saved: T[];
  save: (value: T[]) => Promise<InlineSaveResult>;
  hint?: string;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState<T[]>(props.saved);
  const saved = useRef(props.saved);
  const [notice, setNotice] = useState<Notice>(null);
  const { Choices, save } = props;
  const change = async (next: T[]) => {
    setValue(next);
    setNotice(null);
    const result = await save(next);
    if (result.ok) {
      saved.current = next;
      setNotice({ kind: "saved" });
    } else {
      setValue(saved.current);
      setNotice({ kind: "error", message: result.message });
    }
  };
  return (
    <>
      <dt>{props.label}</dt>
      <dd>
        <Choices inline value={value} onChange={(next) => void change(next)} />
        <InlineNotice notice={notice} savedLabel={t("profilePage.criteriaSaved")} />
        {props.hint ? <span className="hint">{props.hint}</span> : null}
      </dd>
    </>
  );
}

type PropertyProps = {
  label: string;
  saved: string;
  save: (value: string) => Promise<InlineSaveResult>;
  required?: boolean;
  numeric?: boolean;
  maxLength?: number;
  hint?: string;
};

function Property(props: PropertyProps) {
  const { t } = useTranslation();
  const id = useId();
  const edit = useInlineEdit({ saved: props.saved, required: props.required ?? false, save: props.save });
  const described = [props.hint ? `${id}-hint` : "", edit.notice?.kind === "error" ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <>
      <dt>
        <label htmlFor={id}>{props.label}</label>
      </dt>
      <dd>
        <input
          id={id}
          type="text"
          {...edit.field}
          required={props.required}
          maxLength={props.maxLength}
          inputMode={props.numeric ? "numeric" : undefined}
          aria-describedby={described}
          onKeyDown={edit.onKeyDown}
        />
        <InlineNotice notice={edit.notice} savedLabel={t("profilePage.criteriaSaved")} id={`${id}-error`} />
        {props.hint ? (
          <span className="hint" id={`${id}-hint`}>
            {props.hint}
          </span>
        ) : null}
      </dd>
    </>
  );
}
