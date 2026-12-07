import type { Metadata } from "next";
import Link from "next/link";
import type { ActivityTabId } from "@/admin/activity";
import { LIST_LIMIT, type ListedCompany } from "@/admin/company-logos-back-office";
import { getCompanyLogosBackOffice, requireBackOffice } from "@/admin/server";
import { BackOfficeLayout } from "@/components/BackOfficeLayout";
import { PageIntro } from "@/components/PageIntro";
import { buttonClass } from "@/design/button-class";
import { EntityName } from "@/design/EntityLogo";
import { Field, TextInput } from "@/design/Field";
import { Table } from "@/design/Table";
import { getServerT } from "@/i18n/server";
import { routes } from "@/routes";
import { ActivityTabs } from "../ActivityTabs";
import "../activite.css";

/** This tab of Activité (#1264). */
const TAB: ActivityTabId = "companies";
/** The table's hook for the tests. */
const TEST_ID = "companies";

export async function generateMetadata(): Promise<Metadata> {
  // Metadata renders apart from the page: without this, the 404 shown to those whose roles do not cover it would carry its title.
  await requireBackOffice("companyLogos");
  const t = await getServerT();
  return { title: `${t("admin.activity.tabs.companies")} · ${t("admin.activity.title")} · ${t("admin.title")}`, robots: { index: false } };
}

/**
 * Activité › Entreprises (#1264, ADR-0126 point 4): every company Jobbbox knows, by name, with its Official domain, its
 * source and its logo (EntityLogo, or its Monogram); searched by name, SIREN or domain; LIST_LIMIT at most. Each opens
 * its sheet, where super-admins and Support correct its domain. No Candidate is named: a company is no one's.
 */
export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ nom?: string | string[] }> }) {
  const { access } = await requireBackOffice("companyLogos");
  const t = await getServerT();
  const { nom } = await searchParams;
  const name = typeof nom === "string" ? nom.trim() : "";
  const rows = await getCompanyLogosBackOffice().list(name ? { name } : {});
  const none = (text: string) => <span className="activity-meta">{text}</span>;
  const logoOf = (row: ListedCompany) => {
    if (!row.domain) return row.source === "admin" ? t("admin.companies.noLogoChosen") : none(t("admin.companies.noDomain"));
    return t(`admin.companies.logoStatuses.${row.logo ?? "never"}`);
  };

  return (
    <BackOfficeLayout access={access} title={t("admin.activity.title")}>
      <div className="activite">
        <ActivityTabs access={access} shown={TAB} />
        <PageIntro t={t} page={TAB} subject={t("admin.activity.tabs.companies")} />

        <form method="get" action={routes.adminCompanies()} className="activity-filter" aria-label={t("admin.companies.filter")}>
          <Field label={t("admin.companies.name")}>
            <TextInput name="nom" type="search" defaultValue={name} />
          </Field>
          <div className="activity-filter-actions">
            <button type="submit" className={buttonClass()}>
              {t("admin.companies.apply")}
            </button>{" "}
            <Link href={routes.adminCompanies()}>{t("admin.companies.reset")}</Link>
          </div>
        </form>

        {rows.length === 0 ? (
          <p>{t("admin.companies.none")}</p>
        ) : (
          <>
            <p>{t("admin.companies.count", { count: rows.length })}</p>
            {rows.length >= LIST_LIMIT ? <p>{t("admin.companies.limit", { count: String(LIST_LIMIT) })}</p> : null}
            <Table
              label={t("admin.companies.caption")}
              data-testid={TEST_ID}
              columns={[
                {
                  header: t("admin.companies.company"),
                  rowHeader: true,
                  cell: (row) => (
                    <EntityName entity={{ name: row.name ?? row.key, domain: row.domain }} size="sm">
                      <Link href={routes.adminCompany(row.key)} prefetch={false}>
                        {row.name ?? t("admin.companies.unnamed")}
                      </Link>
                      {row.siren ? <div className="activity-meta">{row.siren}</div> : null}
                    </EntityName>
                  ),
                },
                { header: t("admin.companies.domain"), cell: (row) => (row.domain ? <code>{row.domain}</code> : none(t("admin.companies.noDomain"))) },
                { header: t("admin.companies.source"), cell: (row) => (row.source ? t(`admin.companies.sources.${row.source}`) : none(t("admin.extensionEvents.noValue"))) },
                { header: t("admin.companies.logo"), cell: logoOf },
              ]}
              rows={rows}
              rowKey={(row) => row.key}
              rowAttributes={(row) => ({ "data-company": row.key })}
            />
          </>
        )}
      </div>
    </BackOfficeLayout>
  );
}
