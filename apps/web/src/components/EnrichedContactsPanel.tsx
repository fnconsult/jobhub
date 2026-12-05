"use client";

import type { EnrichedContactsResponse } from "@jobhub/shared/reads";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { entityOfTool, toolById } from "@jobhub/shared";
import type { UpgradePrompt as Prompt } from "@/billing/upgrade-prompt";
import { EntityLogo } from "@/design/EntityLogo";
import { UpgradePrompt, upgradePromptIn } from "./UpgradePrompt";

/** The Enriched Contacts as their routes answer them (`@jobhub/shared/reads`): dates as strings. */
export type EnrichedContactsData = EnrichedContactsResponse;

type Failure = "unavailable" | "noDetails" | "searchUnsupported" | "needsDossier" | "error";

/** How often a search running for the company is asked about, and for how long at most (a search holds it 5 minutes). */
const EVERY_MS = 3_000;
const AT_MOST_MS = 5 * 60_000;

async function send(url: string, init: RequestInit = { method: "POST" }): Promise<{ state?: EnrichedContactsData; failure?: Failure; prompt?: Prompt }> {
  try {
    const response = await fetch(url, init);
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return { state: body as EnrichedContactsData };
    if (response.status === 402) {
      const prompt = upgradePromptIn(body);
      return prompt ? { prompt } : { failure: "error" };
    }
    const error = (body as { error?: string } | null)?.error;
    if (response.status === 503) return { failure: "unavailable" };
    if (error === "no_details") return { failure: "noDetails" };
    if (error === "search_unsupported") return { failure: "searchUnsupported" };
    if (error === "no_dossier") return { failure: "needsDossier" };
    return { failure: "error" };
  } catch {
    return { failure: "error" };
  }
}

/**
 * The Enriched Contacts at a company (Premium), kept by company (ADR-0122, #1219): an Application's employer's, or a
 * Target Company's in the Profile's Work Pane, `url` being their route. People found by the Company Dossier's Suggested
 * Contact Roles, whose contact details the Candidate asks for one by one, each counted against the Plan Quota; one
 * another Candidate revealed recently, while contacts are shared, shown for free with « Afficher ». While a search runs
 * for the company, « Recherche en cours », asked again until it ends. Each contact shows where and when its details were
 * obtained, « Mettre à jour » past 180 days, and the Candidate's private note.
 */
export function EnrichedContactsPanel({ url, initial, hasDossier, locale }: { url: string; initial: EnrichedContactsData; hasDossier: boolean; locale: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const id = useId();
  const [state, setState] = useState(initial);
  const [working, setWorking] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "Europe/Paris" });

  // A search running (another Candidate's, say): asked again until it ends, then shown; never once gone from the page.
  useEffect(() => {
    if (!state.searching) return;
    const controller = new AbortController();
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      try {
        const response = await fetch(url, { signal: controller.signal, headers: { accept: "application/json" } });
        const read = response.ok ? ((await response.json()) as EnrichedContactsData) : null;
        if (read && !read.searching) {
          setState(read);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      if (!controller.signal.aborted && Date.now() - started < AT_MOST_MS) timer = setTimeout(ask, EVERY_MS);
    };
    timer = setTimeout(ask, EVERY_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [state.searching, url]);

  async function run(key: string, target: string, init?: RequestInit) {
    setWorking(key);
    setFailure(null);
    setPrompt(null);
    setSaved(null);
    const result = await send(target, init);
    setWorking(null);
    if (result.state) {
      setState(result.state);
      // The Outreach Message's recipients follow the Enriched Contacts.
      if (key !== "find") router.refresh();
    }
    setFailure(result.failure ?? null);
    setPrompt(result.prompt ?? null);
    return !!result.state;
  }

  async function saveNote(contactId: string, form: HTMLFormElement) {
    const note = String(new FormData(form).get("note") ?? "");
    const ok = await run(`note-${contactId}`, `${url}/${contactId}/note`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ note }) });
    if (ok) setSaved(contactId);
  }

  const busy = working !== null;
  return (
    <section className="stack enriched-contacts" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t("enrichedContacts.title")}</h2>
      <p>{t("enrichedContacts.intro")}</p>
      {!state.enabled ? (
        <p className="notice">{t("enrichedContacts.off")}</p>
      ) : state.searching ? (
        <p className="notice" role="status">
          {t("enrichedContacts.searching")}
        </p>
      ) : !state.searchable ? (
        <p className="notice">{t("enrichedContacts.searchUnsupported")}</p>
      ) : !hasDossier ? (
        <p className="notice">{t("enrichedContacts.needsDossier")}</p>
      ) : (
        <button className="button button-primary" type="button" onClick={() => run("find", url)} disabled={busy}>
          {working === "find" ? t("enrichedContacts.working") : t(state.found.length || state.contacts.length ? "enrichedContacts.findAgain" : "enrichedContacts.find")}
        </button>
      )}
      {prompt ? <UpgradePrompt prompt={prompt} /> : null}
      {failure ? (
        <p className="field-error" role="alert">
          {t(`enrichedContacts.${failure}`)}
        </p>
      ) : null}

      {state.found.length > 0 ? (
        <div className="stack" role="group" aria-labelledby={`${id}-found`}>
          <h3 id={`${id}-found`}>{t("enrichedContacts.foundTitle")}</h3>
          <p id={`${id}-reveal-hint`} className="hint">
            {t("enrichedContacts.revealHint")}
          </p>
          {state.found.some((person) => person.showable) ? (
            <p id={`${id}-show-hint`} className="hint">
              {t("enrichedContacts.showHint")}
            </p>
          ) : null}
          <ul className="contact-list">
            {state.found.map((person) => (
              <li key={person.id} className="contact">
                <p>
                  <strong>{person.name}</strong>
                  {person.jobTitle ? ` · ${person.jobTitle}` : null}
                </p>
                {person.showable ? (
                  <button
                    className="button"
                    type="button"
                    onClick={() => run(person.id, `${url}/${person.id}/show`)}
                    disabled={busy}
                    aria-label={t("enrichedContacts.showFor", { name: person.name })}
                    aria-describedby={`${id}-show-hint`}
                  >
                    {working === person.id ? t("enrichedContacts.showing") : t("enrichedContacts.show")}
                  </button>
                ) : (
                  <button
                    className="button"
                    type="button"
                    onClick={() => run(person.id, `${url}/${person.id}`)}
                    disabled={busy}
                    aria-label={t("enrichedContacts.revealFor", { name: person.name })}
                    aria-describedby={`${id}-reveal-hint`}
                  >
                    {working === person.id ? t("enrichedContacts.revealing") : t("enrichedContacts.reveal")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {state.contacts.length > 0 ? (
        <div className="stack" role="group" aria-labelledby={`${id}-contacts`}>
          <h3 id={`${id}-contacts`}>{t("enrichedContacts.contactsTitle")}</h3>
          <p className="hint">{t("enrichedContacts.personalData")}</p>
          <ul className="contact-list">
            {state.contacts.map((contact) => {
              const noteId = `${id}-note-${contact.id}`;
              return (
                <li key={contact.id} className="contact">
                  <p>
                    <strong>{contact.name}</strong>
                    {contact.jobTitle ? ` · ${contact.jobTitle}` : null}
                  </p>
                  <dl>
                    {contact.emails.map((email) => (
                      <div key={email}>
                        <dt>{t("enrichedContacts.email")}</dt>
                        <dd>
                          <a href={`mailto:${email}`}>{email}</a>
                        </dd>
                      </div>
                    ))}
                    {contact.phones.map((phone) => (
                      <div key={phone}>
                        <dt>{t("enrichedContacts.phone")}</dt>
                        <dd>
                          <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a>
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="hint">
                    {/* The provider's Entity Logo, before the sentence that names it (ADR-0126 point 5, #1271). */}
                    <ProviderLogo provider={contact.source.provider} />{" "}
                    {t("enrichedContacts.source", {
                      provider: t(`enrichedContacts.providers.${contact.source.provider}`),
                      date: date.format(new Date(contact.source.retrievedAt)),
                    })}{" "}
                    {t("enrichedContacts.reachedOn", { date: date.format(new Date(contact.reachedAt)) })}
                  </p>
                  {contact.outdated ? (
                    <>
                      <p className="notice" id={`${id}-outdated-${contact.id}`}>
                        {t("enrichedContacts.outdated")} {t("enrichedContacts.refreshHint")}
                      </p>
                      <button
                        className="button"
                        type="button"
                        onClick={() => run(contact.id, `${url}/${contact.id}`)}
                        disabled={busy}
                        aria-label={t("enrichedContacts.refreshFor", { name: contact.name })}
                        aria-describedby={`${id}-outdated-${contact.id}`}
                      >
                        {working === contact.id ? t("enrichedContacts.revealing") : t("enrichedContacts.refresh")}
                      </button>
                    </>
                  ) : null}
                  <form
                    className="stack"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void saveNote(contact.id, event.currentTarget);
                    }}
                  >
                    <label htmlFor={noteId}>{t("enrichedContacts.noteLabel", { name: contact.name })}</label>
                    <p className="hint" id={`${noteId}-hint`}>
                      {t("enrichedContacts.noteHint")}
                    </p>
                    <textarea id={noteId} name="note" rows={2} maxLength={2000} defaultValue={contact.note ?? ""} aria-describedby={`${noteId}-hint`} />
                    <div>
                      <button className="button" type="submit" disabled={busy}>
                        {t("enrichedContacts.saveNote")}
                      </button>
                    </div>
                    {saved === contact.id ? (
                      <p className="hint" role="status">
                        {t("enrichedContacts.noteSaved")}
                      </p>
                    ) : null}
                  </form>
                </li>
              );
            })}
          </ul>
          <p className="hint">{t("enrichedContacts.useInOutreach")}</p>
        </div>
      ) : state.found.length === 0 && !state.searching ? (
        <p>{t("enrichedContacts.foundNone")}</p>
      ) : null}
    </section>
  );
}

/** The Entity Logo of the provider an Enriched Contact's details came from (a Tool of the catalogue: Lusha, Kaspr, Apollo). */
function ProviderLogo({ provider }: { provider: string }) {
  const entity = entityOfTool(toolById(provider));
  return entity ? <EntityLogo name={entity.name} domain={entity.domain} size="xs" /> : null;
}
