import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ActivityTabId } from "@/admin/activity";
import { getCompanyLogosBackOffice, requireBackOffice } from "@/admin/server";
import { BackOfficeForm } from "@/components/BackOfficeForm";
import { BackOfficeLayout } from "@/components/BackOfficeLayout";
import { buttonClass } from "@/design/button-class";
import { Card } from "@/design/Card";
import { EntityLogo } from "@/design/EntityLogo";
import { Field, TextInput } from "@/design/Field";
import { Note } from "@/design/Note";
import { Properties, Property } from "@/design/Properties";
import { getRequestLocale, getServerT } from "@/i18n/server";
import { routes } from "@/routes";
import { ActivityTabs } from "../../ActivityTabs";
import "../../activite.css";
import "../../../section.css";

/** This tab of Activité (#1264). */
const TAB: ActivityTabId = "companies";

type Params = { params: Promise<{ key: string }>; searchParams: Promise<{ fait?: string; erreur?: string }> };

/** What the page says after a change: done, or why not. */
const DONE = ["saved", "noLogoSaved", "refetchQueued", "refetchNotDue"] as const;
const ERRORS = ["invalid", "noDomainToFetch"] as const;
type Done = (typeof DONE)[number];
type Refused = (typeof ERRORS)[number];
const isDone = (value: unknown): value is Done => DONE.includes(value as Done);
const isRefused = (value: unknown): value is Refused => ERRORS.includes(value as Refused);

export async function generateMetadata(): Promise<Metadata> {
  await requireBackOffice("companyLogos");
  const t = await getServerT();
  return { title: `${t("admin.activity.tabs.companies")} · ${t("admin.activity.title")} · ${t("admin.title")}`, robots: { index: false } };
}

/** A company key from the address: its name's letters may come percent-encoded. */
function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

const back = (key: string, outcome: { fait: Done } | { erreur: Refused }) => `${routes.adminCompany(key)}?${new URLSearchParams(outcome).toString()}`;

/** « Modifier le domaine »: super-admins and Support, in the Back Office Audit; its logo's fetch queued again. */
async function correctDomain(form: FormData) {
  "use server";
  const { administrator } = await requireBackOffice("companyLogos", "write");
  const key = String(form.get("key"));
  const corrected = await getCompanyLogosBackOffice().correctDomain(administrator, key, form.get("domain"));
  if (!corrected.ok && corrected.error === "not_found") notFound();
  redirect(back(key, corrected.ok ? { fait: "saved" } : { erreur: "invalid" }));
}

/** « Récupérer à nouveau »: its logo fetched again, however recent the last fetch. */
async function refetch(form: FormData) {
  "use server";
  const { administrator } = await requireBackOffice("companyLogos", "write");
  const key = String(form.get("key"));
  const asked = await getCompanyLogosBackOffice().refetch(administrator, key);
  if (!asked.ok && asked.error === "not_found") notFound();
  redirect(back(key, !asked.ok ? { erreur: "noDomainToFetch" } : asked.outcome === "queued" ? { fait: "refetchQueued" } : { fait: "refetchNotDue" }));
}

/** « Aucun logo »: no domain, its Monogram shown wherever it is named. */
async function noLogo(form: FormData) {
  "use server";
  const { administrator } = await requireBackOffice("companyLogos", "write");
  const key = String(form.get("key"));
  const set = await getCompanyLogosBackOffice().noLogo(administrator, key);
  if (!set.ok) notFound();
  redirect(back(key, { fait: "noLogoSaved" }));
}

/**
 * A company's sheet, in Activité › Entreprises (#1264, ADR-0126 point 4): its Official domain, its source, its logo as
 * Jobbbox serves it (EntityLogo `lg`, or its Monogram), and what its last fetch gave. Super-admins and Support
 * « Modifier le domaine », « Récupérer à nouveau » or choose « Aucun logo »; each is written to the Back Office Audit
 * (« Logos des entreprises »).
 */
export default async function CompanyPage({ params, searchParams }: Params) {
  const { access, canWrite } = await requireBackOffice("companyLogos");
  const t = await getServerT();
  const locale = await getRequestLocale();
  const { key } = await params;
  const company = await getCompanyLogosBackOffice().company(decoded(key));
  if (!company) notFound();
  const { fait, erreur } = await searchParams;
  const at = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" });
  const when = (date: Date) => <time dateTime={date.toISOString()}>{at.format(date)}</time>;
  const name = company.name ?? t("admin.companies.unnamed");
  const logo = company.logo;
  const logoState = !company.domain
    ? company.source === "admin"
      ? t("admin.companies.noLogoChosen")
      : t("admin.companies.noDomain")
    : t(`admin.companies.logoStatuses.${logo?.status ?? "never"}`);

  return (
    <BackOfficeLayout access={access} title={t("admin.activity.title")}>
      <div className="activite">
        <ActivityTabs access={access} shown={TAB} />
        <p>
          <Link href={routes.adminCompanies()}>{t("admin.companies.back")}</Link>
        </p>
        <h2 className="company-sheet-title">
          <EntityLogo name={name} domain={company.domain} size="lg" /> {name}
        </h2>
        {canWrite ? null : <p>{t("admin.readOnly")}</p>}
        {isDone(fait) ? (
          <Note tone="success" role="status">
            {t(`admin.companies.${fait}`)}
          </Note>
        ) : null}
        {isRefused(erreur) ? (
          <Note tone="danger" role="alert">
            {t(`admin.companies.${erreur}`)}
          </Note>
        ) : null}

        <Card>
          <Properties>
            <Property term={t("admin.companies.domain")}>{company.domain ? <code data-testid="company-domain">{company.domain}</code> : t("admin.companies.noDomain")}</Property>
            <Property term={t("admin.companies.source")}>
              <span data-testid="company-source">{company.source ? t(`admin.companies.sources.${company.source}`) : t("admin.extensionEvents.noValue")}</span>
            </Property>
            <Property
              term={t("admin.companies.currentLogo")}
              meta={
                logo ? (
                  <>
                    {logo.source === "logo_dev" ? (
                      <span data-testid="company-logo-source">{t("admin.companies.logoFromLogoDev")}</span>
                    ) : logo.sourceUrl ? (
                      <span data-testid="company-logo-source">
                        {t("admin.companies.logoSource")} <code>{logo.sourceUrl}</code>
                      </span>
                    ) : null}
                    {logo.fetchedAt ? (
                      <>
                        {" · "}
                        {t("admin.companies.fetchedAt")} {when(logo.fetchedAt)}
                      </>
                    ) : null}
                    {logo.failedAt ? (
                      <>
                        {" · "}
                        {t("admin.companies.failedAt")} {when(logo.failedAt)}
                      </>
                    ) : null}
                  </>
                ) : undefined
              }
            >
              <span className="company-sheet-logo" data-testid="company-logo">
                <EntityLogo name={name} domain={company.domain} size="lg" /> {logoState}
              </span>
            </Property>
            {company.siren ? <Property term={t("admin.companies.siren")}>{company.siren}</Property> : null}
            <Property term={t("admin.companies.key")}>
              <code>{company.key}</code>
            </Property>
          </Properties>
        </Card>

        <Card>
          <h3>{t("admin.companies.edit")}</h3>
          <BackOfficeForm canWrite={canWrite} action={correctDomain} className="activity-filter">
            <input type="hidden" name="key" value={company.key} />
            <Field label={t("admin.companies.domain")} hint={t("admin.companies.editHint")}>
              <TextInput name="domain" defaultValue={company.domain ?? ""} required disabled={!canWrite} autoComplete="off" spellCheck={false} />
            </Field>
            <div className="activity-filter-actions">
              <button type="submit" className={buttonClass({ variant: "primary" })} disabled={!canWrite}>
                {t("admin.companies.save")}
              </button>
            </div>
          </BackOfficeForm>
        </Card>

        <div className="section-actions">
          <BackOfficeForm canWrite={canWrite} action={refetch}>
            <input type="hidden" name="key" value={company.key} />
            <button type="submit" className={buttonClass()} disabled={!canWrite || !company.domain}>
              {t("admin.companies.refetch")}
            </button>
          </BackOfficeForm>
          <BackOfficeForm canWrite={canWrite} action={noLogo}>
            <input type="hidden" name="key" value={company.key} />
            <button type="submit" className={buttonClass({ variant: "danger" })} disabled={!canWrite || (!company.domain && company.source === "admin")} aria-describedby="no-logo-hint">
              {t("admin.companies.noLogo")}
            </button>
          </BackOfficeForm>
        </div>
        <p id="no-logo-hint" className="activity-meta">
          {t("admin.companies.noLogoHint")}
        </p>
      </div>
    </BackOfficeLayout>
  );
}
