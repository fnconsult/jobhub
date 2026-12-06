"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { entityOfTool, toolById } from "@jobhub/shared";
import { routes, type ApplicationSection } from "@/routes";
import { HelpText } from "@/components/HelpTerm";
import { EntityName } from "@/design/EntityLogo";
import { Pill } from "@/design/Pill";
import type { IndustryValue } from "./IndustryInputs";
import { TargetCompanySearch, type TargetCompanySearchView } from "./TargetCompanySearch";

/** One of the Profile's Target Companies, as its Section shows it (#409). */
export interface TargetCompanyItem {
  id: string;
  name: string;
  /** Its company's Official domain, for its Entity Logo beside its name (ADR-0126, #1266); null: its Monogram. */
  domain: string | null;
  /** The Candidate added it (else La Bonne Boite gave it, or their search found it). */
  own: boolean;
  /** Their search found it (#1214), from La Bonne Boite or the company register; null otherwise. */
  foundBy: "la_bonne_boite" | "register" | null;
  city: string | null;
  activity: string | null;
  headcount: { min: number; max: number | null } | null;
  /** La Bonne Boite's hiring potential, 0 to 100; null for one the Candidate added. */
  hiringScore: number | null;
  /** The Job Offers the Profile's Job Searches found there. */
  jobOffers: { id: string; title: string }[];
  /** The Candidate's Spontaneous Application to it, once prepared. */
  spontaneousApplicationId: string | null;
  /** The people of it the extension read on LinkedIn (ADR-0119, #1164): name, role and company only; `readAt` ISO. */
  linkedInContacts: { id: string; name: string; role: string; company: string; readAt: string }[];
}

type AddError = "invalid" | "exists" | "not_a_company";

/** What the Section's « Rechercher des entreprises » needs (#1214): the Profile's Sectors, Subsectors and Domains, their version, its latest search. */
export interface TargetCompanySearchProps {
  industries: IndustryValue;
  criteriaVersion: string;
  latest: TargetCompanySearchView | null;
}

/**
 * « Entreprises cibles » (#409): the Profile's Target Companies, La Bonne Boite's credited to France Travail (its
 * terms ask for its logo), each with what the Candidate can do there: open its Company Dossier (the company's, shared
 * by every Candidate, in the Profile's Work Pane: no Application is created, #1218), look for Enriched Contacts or
 * prepare a Spontaneous Application (both in that Application), or set it aside for good; and, first, above the list, a
 * search for companies by the Profile's Search Criteria (#1214), those it found marked « Trouvée par votre recherche »
 * with their source, then a company added by name, resolved in the company register, which then shows on top of the
 * list. The people of it the extension read on LinkedIn are on its card, marked « LinkedIn » (#1164). Each is named with
 * its Entity Logo (ADR-0126, #1266): its Official domain's, else its Monogram until its Company Dossier gives it one.
 */
export function TargetCompanies({ profileId, companies, search }: { profileId: string; companies: TargetCompanyItem[]; search: TargetCompanySearchProps }) {
  const { t, i18n } = useTranslation();
  const readOn = new Intl.DateTimeFormat(i18n.language, { dateStyle: "long", timeZone: "Europe/Paris" });
  const router = useRouter();
  const inputId = useId();
  const [name, setName] = useState("");
  const [addError, setAddError] = useState<AddError | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [said, setSaid] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);

  const base = `/api/profiles/${encodeURIComponent(profileId)}/target-companies`;

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking("add");
    setAddError(null);
    setFailed(false);
    setSaid("");
    try {
      const response = await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        setName("");
        setSaid(t("targetCompanies.added", { name: result.company?.name ?? name }));
        router.refresh();
      } else if (Array.isArray(result.errors) && result.errors[0]?.code) setAddError(result.errors[0].code);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setWorking(null);
    }
  }

  async function setAside(company: TargetCompanyItem) {
    setWorking(company.id);
    setFailed(false);
    setSaid("");
    try {
      const response = await fetch(`${base}/${encodeURIComponent(company.id)}/set-aside`, { method: "POST" });
      if (!response.ok) throw new Error(String(response.status));
      setConfirming(null);
      setSaid(t("targetCompanies.setAsideDone", { name: company.name }));
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setWorking(null);
    }
  }

  /** Goes to the company's Spontaneous Application (`section` of it), prepared first when it is not yet. */
  async function openApplication(company: TargetCompanyItem, section?: ApplicationSection) {
    setWorking(company.id);
    setFailed(false);
    try {
      const response = await fetch(`${base}/${encodeURIComponent(company.id)}/spontaneous-application`, { method: "POST" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.applicationId !== "string") throw new Error(String(response.status));
      router.push(section ? routes.applicationSection(result.applicationId, section) : routes.application(result.applicationId));
    } catch {
      setFailed(true);
      setWorking(null);
    }
  }

  const headcountOf = ({ min, max }: { min: number; max: number | null }) =>
    max === null ? t("companyDossier.headcountFrom", { min }) : t("companyDossier.headcountRange", { min, max });

  return (
    <section className="section target-companies" aria-labelledby="target-companies">
      <div className="section-head">
        <h2 id="target-companies">{t("targetCompanies.title")}</h2>
      </div>
      <p className="hint">{t("targetCompanies.intro")}</p>
      <p className="target-companies-source">
        {t("targetCompanies.source")} <FranceTravailMark />
      </p>

      {/* First, above the list: the search by the Profile's Search Criteria, then the form; the company added shows on top
          of the list (the Candidate's own first, the latest on top). */}
      <TargetCompanySearch profileId={profileId} industries={search.industries} criteriaVersion={search.criteriaVersion} latest={search.latest} />

      <form className="stack" onSubmit={add} noValidate aria-labelledby="target-companies-add">
        <h3 id="target-companies-add">{t("targetCompanies.addTitle")}</h3>
        <div className="field">
          <label htmlFor={inputId}>{t("targetCompanies.addLabel")}</label>
          <p id={`${inputId}-hint`} className="hint">
            {t("targetCompanies.addHint")}
          </p>
          <input
            id={inputId}
            className="input"
            value={name}
            maxLength={200}
            autoComplete="organization"
            aria-invalid={addError ? true : undefined}
            aria-describedby={addError ? `${inputId}-hint ${inputId}-error` : `${inputId}-hint`}
            onChange={(event) => setName(event.target.value)}
          />
          {addError ? (
            <p id={`${inputId}-error`} className="field-error">
              {t(`targetCompanies.errors.${addError}`)}
            </p>
          ) : null}
        </div>
        <button className="button" type="submit" disabled={working !== null}>
          {working === "add" ? t("targetCompanies.adding") : t("targetCompanies.add")}
        </button>
      </form>
      <p role="status" className="visually-hidden">
        {said}
      </p>
      {failed ? (
        <p className="notice notice-failed" role="alert">
          {t("targetCompanies.failed")}
        </p>
      ) : null}

      {companies.length === 0 ? (
        <p className="notice">
          <HelpText terms={{ targetCompany: t("helpTerms.words.targetCompany") }}>{t("targetCompanies.empty")}</HelpText>
        </p>
      ) : (
        <ul className="rows" aria-label={t("targetCompanies.listLabel")}>
          {companies.map((company) => {
            const titleId = `target-company-${company.id}`;
            const facts = [
              company.own ? t("targetCompanies.yours") : null,
              company.foundBy ? t("targetCompanies.found") : null,
              company.foundBy ? t(`targetCompanies.foundSource.${company.foundBy}`) : null,
              company.city,
              company.activity,
              company.headcount ? headcountOf(company.headcount) : null,
              company.hiringScore === null ? null : t("targetCompanies.hiringScore", { score: Math.round(company.hiringScore) }),
            ].filter((fact): fact is string => !!fact);
            const busy = working !== null;
            const application = company.spontaneousApplicationId;
            /** A link to the prepared Spontaneous Application's `section`, else a button that prepares it and goes there. */
            const toApplication = (label: string, section?: ApplicationSection, primary = false) =>
              application ? (
                <Link className={primary ? "button button-primary" : "button"} href={section ? routes.applicationSection(application, section) : routes.application(application)} aria-describedby={titleId}>
                  {label}
                </Link>
              ) : (
                <button className={primary ? "button button-primary" : "button"} type="button" disabled={busy} aria-describedby={titleId} onClick={() => openApplication(company, section)}>
                  {working === company.id ? t("targetCompanies.working") : label}
                </button>
              );
            return (
              <li key={company.id} className="row">
                <div className="row-main">
                  <h3 className="row-title" id={titleId}>
                    <EntityName entity={company} size="sm" />
                  </h3>
                  <p className="row-meta">
                    {facts.map((fact) => (
                      <span key={fact}>{fact}</span>
                    ))}
                  </p>
                  {company.jobOffers.length === 0 ? (
                    <p className="hint">{t("targetCompanies.noOffers")}</p>
                  ) : (
                    <div className="target-company-offers">
                      <p className="hint">{t("targetCompanies.offersFound", { count: company.jobOffers.length })}</p>
                      <ul aria-label={t("targetCompanies.offersLabel", { name: company.name })}>
                        {company.jobOffers.map((offer) => (
                          <li key={offer.id}>
                            <Link href={routes.jobOffer(offer.id, profileId)}>{offer.title}</Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {company.linkedInContacts.length > 0 ? (
                    <div className="target-company-offers">
                      <p className="hint">{t("targetCompanies.linkedInFound", { count: company.linkedInContacts.length })}</p>
                      <ul aria-label={t("targetCompanies.linkedInLabel", { name: company.name })}>
                        {company.linkedInContacts.map((contact) => (
                          <li key={contact.id}>
                            <Pill>{t("linkedInContacts.source")}</Pill> <strong>{contact.name}</strong>
                            {contact.role ? ` — ${contact.role}` : ""} · {contact.company}{" "}
                            <span className="meta">{t("linkedInContacts.readOn", { date: readOn.format(new Date(contact.readAt)) })}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
                <div className="row-actions">
                  <Link className="button" href={routes.targetCompanyDossier(profileId, company.id)} aria-describedby={titleId}>
                    {t("targetCompanies.openDossier")}
                  </Link>
                  {/* The company's « Contacts enrichis », in the Profile's Work Pane: no Application (ADR-0122, #1219). */}
                  <Link className="button" href={routes.targetCompanyContacts(profileId, company.id)} aria-describedby={titleId}>
                    {t("targetCompanies.findContacts")}
                  </Link>
                  {toApplication(t(application ? "targetCompanies.seeApplication" : "targetCompanies.prepareApplication"), undefined, true)}
                  {confirming === company.id ? (
                    <span className="target-company-confirm" role="group" aria-label={t("targetCompanies.setAside")}>
                      <span>{t("targetCompanies.setAsideConfirm", { name: company.name })}</span>
                      <button className="button button-danger" type="button" disabled={busy} onClick={() => setAside(company)}>
                        {working === company.id ? t("targetCompanies.working") : t("targetCompanies.confirmSetAside")}
                      </button>
                      <button className="button button-quiet" type="button" disabled={busy} onClick={() => setConfirming(null)}>
                        {t("targetCompanies.cancel")}
                      </button>
                    </span>
                  ) : (
                    <button className="button button-quiet" type="button" disabled={busy} aria-describedby={titleId} onClick={() => setConfirming(company.id)}>
                      {t("targetCompanies.setAside")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {companies.length > 0 ? <p className="hint">{t("targetCompanies.spontaneousHint")}</p> : null}
    </section>
  );
}

/**
 * France Travail, credited where La Bonne Boite's companies are shown, as its terms ask: its name, with the Entity Logo
 * of its Official domain that Jobbbox serves (ADR-0126 point 7: no logo file of its own is committed any more).
 */
function FranceTravailMark() {
  const entity = entityOfTool(toolById("france-travail")) ?? { name: FRANCE_TRAVAIL, domain: null };
  return (
    <strong className="france-travail-mark">
      <EntityName entity={entity} size="lg" />
    </strong>
  );
}

/** A proper name, the same in every language. */
const FRANCE_TRAVAIL = "France Travail";
