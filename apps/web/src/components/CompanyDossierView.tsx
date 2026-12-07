import type { CompanyDossierState } from "@/company-dossiers";
import { ExternalLink } from "@/components/ExternalLink";
import { SiteGlyph, SiteName } from "@/components/SiteName";
import { EntityName } from "@/design/EntityLogo";
import type { getServerT } from "@/i18n/server";
import { BuildCompanyDossierButton, ConfirmEmployerForm } from "./CompanyDossierControls";
import { DossierBuildingNotice } from "./DossierBuildingNotice";

type T = Awaited<ReturnType<typeof getServerT>>;

/** Whose Company Dossier is shown: an Application's (its employer's), or a Profile's Target Company's, without any Application (ADR-0122). */
export type DossierOf = { kind: "application"; id: string } | { kind: "target_company"; profileId: string; id: string };

/** Where the dossier is built (again), and read (its GET) while being built. */
const buildUrlOf = (of: DossierOf) =>
  of.kind === "application"
    ? `/api/applications/${encodeURIComponent(of.id)}/company-dossier`
    : `/api/profiles/${encodeURIComponent(of.profileId)}/target-companies/${encodeURIComponent(of.id)}/company-dossier`;

/**
 * A Company Dossier, shared by every Candidate who looks at the company (ADR-0122, #1218): how reliable it is, the
 * company's identity, address and financials, the Suggested Contact Roles and its Company News. No person is named.
 * Older than 90 days, it says its date and offers « Mettre à jour »; while it is being built (for another Candidate, say),
 * « Recherche en cours ». Before it is built: a button, or, for an Application, the form to name or confirm the employer.
 * Each company it names shows its Entity Logo beside its name (ADR-0126, #1266): the company, large, heading the dossier
 * and small beside its name in its facts; a recruiting agency and its Presumed Employer, each from its own Official
 * domain when known; else its Monogram. The website stays a text link.
 */
export function CompanyDossierView(props: { of: DossierOf; state: CompanyDossierState | null; t: T; locale: string }) {
  const { of, t, locale } = props;
  const state = props.state ?? { status: "not_built" };
  const buildUrl = buildUrlOf(of);
  const nameEmployer = (applicationId: string, presumedEmployer?: string) => (
    <ConfirmEmployerForm
      applicationId={applicationId}
      presumedEmployer={presumedEmployer}
      label={t("companyDossier.employerLabel")}
      hint={t("companyDossier.employerHint")}
      submit={t(presumedEmployer ? "companyDossier.confirmEmployer" : "companyDossier.nameEmployer")}
    />
  );
  const applicationId = of.kind === "application" ? of.id : null;
  return (
    <section className="stack company-dossier" aria-labelledby="company-dossier-title">
      <h2 id="company-dossier-title">{t("companyDossier.title")}</h2>
      {state.status === "not_built" ? (
        <>
          <p>{t(of.kind === "application" ? "companyDossier.intro" : "companyDossier.targetIntro")}</p>
          <BuildCompanyDossierButton url={buildUrl} label={t("companyDossier.build")} />
        </>
      ) : state.status === "building" ? (
        // Shown once built, with no reload (#1221 review).
        <DossierBuildingNotice url={buildUrl} since={null} text={t("companyDossier.building")} />
      ) : state.status === "employer_unknown" && applicationId ? (
        <>
          <p>{t("companyDossier.employerUnknown")}</p>
          {nameEmployer(applicationId)}
        </>
      ) : state.status === "awaiting_confirmation" && applicationId ? (
        <>
          {/* The agency, then the Presumed Employer, each on its line with its own logo. */}
          <div className="notice company-dossier-named">
            <p>
              <EntityName entity={state.agency ? { name: state.agency, domain: state.agencyDomain ?? null } : null}>
                {state.agency ? t("companyDossier.postedByAgency", { agency: state.agency }) : t("companyDossier.postedByAgencyUnnamed")}
              </EntityName>
            </p>
            <p>
              <EntityName entity={state.presumedEmployer ? { name: state.presumedEmployer, domain: state.presumedEmployerDomain ?? null } : null}>
                {state.presumedEmployer
                  ? t("companyDossier.presumedEmployer", { employer: state.presumedEmployer })
                  : state.presumedEmployerDescription
                    ? t("companyDossier.presumedEmployerDescribed", { description: state.presumedEmployerDescription })
                    : t("companyDossier.noPresumedEmployer")}
              </EntityName>
            </p>
          </div>
          <p>{t("companyDossier.confirmBeforeLookup")}</p>
          {/* Only a name is prefilled: a description is a hint above, never the field's value. */}
          {nameEmployer(applicationId, state.presumedEmployer ?? undefined)}
        </>
      ) : state.status === "built" ? (
        <Dossier applicationId={applicationId} buildUrl={buildUrl} state={state} t={t} locale={locale} />
      ) : null}
    </section>
  );
}

function Dossier(props: { applicationId: string | null; buildUrl: string; state: Extract<CompanyDossierState, { status: "built" }>; t: T; locale: string }) {
  const { applicationId, buildUrl, state, t, locale } = props;
  const { dossier } = state;
  /** The dossier's company, its logo from its Official domain. */
  const named = (name: string) => <EntityName key="name" entity={{ name, domain: state.domain ?? null }} size="sm" />;
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", notation: "compact", maximumFractionDigits: 1 });
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "Europe/Paris" });
  // An article's date is a calendar day, kept as such.
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" });
  const facts: [string, React.ReactNode][] = [];
  if (dossier.source === "french_register") {
    facts.push([t("companyDossier.facts.name"), named(dossier.name)], [t("companyDossier.facts.siren"), dossier.siren]);
    if (dossier.legalForm) facts.push([t("companyDossier.facts.legalForm"), dossier.legalForm]);
    if (dossier.activity) facts.push([t("companyDossier.facts.activity"), dossier.activity]);
    if (dossier.address) facts.push([t("companyDossier.facts.address"), dossier.address]);
    if (dossier.headcount) {
      const { min, max } = dossier.headcount;
      facts.push([
        t("companyDossier.facts.headcount"),
        max === undefined ? t("companyDossier.headcountFrom", { min: number.format(min) }) : t("companyDossier.headcountRange", { min: number.format(min), max: number.format(max) }),
      ]);
    }
  } else {
    facts.push([t("companyDossier.facts.name"), named(dossier.employer)]);
    if (dossier.country) facts.push([t("companyDossier.facts.country"), dossier.country]);
    if (dossier.address) facts.push([t("companyDossier.facts.address"), dossier.address]);
    if (dossier.industry) facts.push([t("companyDossier.facts.industry"), dossier.industry]);
    if (dossier.headcount) facts.push([t("companyDossier.facts.headcount"), dossier.headcount]);
    if (dossier.revenue) facts.push([t("companyDossier.facts.revenue"), dossier.revenue]);
    if (dossier.website)
      facts.push([
        t("companyDossier.facts.website"),
        <ExternalLink key="website" href={dossier.website}>
          {dossier.website}
        </ExternalLink>,
      ]);
  }
  return (
    <>
      <p className="company-dossier-head">
        <EntityName entity={{ name: dossier.employer, domain: state.domain ?? null }} size="lg" />
      </p>
      <p className={`notice reliability reliability-${dossier.reliability}`}>
        <strong>{t(`companyDossier.reliability.${dossier.reliability}`)}</strong> {t(`companyDossier.reliabilityDetail.${dossier.reliability}`)}
      </p>
      <dl className="dossier-facts">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      {dossier.source === "french_register" ? (
        <>
          <h3>{t("companyDossier.financialsTitle")}</h3>
          {dossier.financials.length > 0 ? (
            <div className="table-scroll">
              <table className="application-table">
                <thead>
                  <tr>
                    <th scope="col">{t("companyDossier.year")}</th>
                    <th scope="col">{t("companyDossier.revenue")}</th>
                    <th scope="col">{t("companyDossier.netIncome")}</th>
                  </tr>
                </thead>
                <tbody>
                  {dossier.financials.map((year) => (
                    <tr key={year.year}>
                      <th scope="row">{year.year}</th>
                      <td>{year.revenue !== undefined ? money.format(year.revenue) : "—"}</td>
                      <td>{year.netIncome !== undefined ? money.format(year.netIncome) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>{t("companyDossier.noFinancials")}</p>
          )}
          {dossier.executiveRoles.length > 0 ? (
            <>
              <h3>{t("companyDossier.executivesTitle")}</h3>
              <p className="hint">{t("companyDossier.executivesHint")}</p>
              <ul>
                {dossier.executiveRoles.map((role) => (
                  <li key={role}>{role}</li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}

      <h3>{t("companyDossier.contactRolesTitle")}</h3>
      <p className="hint">{t("companyDossier.contactRolesHint")}</p>
      <ul>
        {dossier.suggestedContactRoles.map((role) => (
          <li key={role}>{t(`companyDossier.contactRoles.${role}`)}</li>
        ))}
      </ul>

      {/* Company News: each article's title, outlet and date, linking to it; never its text. */}
      <h3>{t("companyDossier.newsTitle")}</h3>
      {!dossier.newsSearched ? (
        // Built before Company News: updating the dossier searches them.
        <p>{t("companyDossier.newsNotSearched")}</p>
      ) : dossier.news.length > 0 ? (
        <ul className="dossier-news">
          {dossier.news.map((article) => (
            <li key={article.url}>
              <ExternalLink href={article.url}>
                {article.title}
              </ExternalLink>
              <span className="hint">{t("companyDossier.newsMeta", { outlet: article.outlet, date: day.format(new Date(`${article.publishedAt}T00:00:00Z`)) })}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("companyDossier.noNews")}</p>
      )}
      {dossier.newsSearched ? <p className="hint">{t("companyDossier.newsSearchedOn", { date: date.format(dossier.builtAt) })}</p> : null}

      {dossier.source === "web" && dossier.sources.length > 0 ? (
        <>
          <h3>{t("companyDossier.sourcesTitle")}</h3>
          <ul className="dossier-sources">
            {dossier.sources.map((source) => (
              <li key={source}>
                {/* The site's logo, else its 🌐, as a Provenance site's (#1269). */}
                <SiteName site={source} fallback={<SiteGlyph />}>
                  <ExternalLink href={source}>{source}</ExternalLink>
                </SiteName>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {dossier.source === "web" && applicationId ? <p className="hint">{t("companyDossier.notInRegister")}</p> : null}
      <p className="hint">{t("companyDossier.builtOn", { date: date.format(dossier.builtAt), employer: dossier.employer })}</p>
      <p className="hint">{t("companyDossier.shared")}</p>
      {state.building ? (
        // Being built again (for another Candidate, say): nothing to launch meanwhile; the newer one shown once built.
        <DossierBuildingNotice url={buildUrl} since={dossier.builtAt.toISOString()} text={t("companyDossier.building")} />
      ) : state.outdated ? (
        <>
          <p className="notice">{t("companyDossier.outdated", { date: date.format(dossier.builtAt) })}</p>
          <BuildCompanyDossierButton url={buildUrl} label={t("companyDossier.rebuild")} />
        </>
      ) : null}
      {applicationId ? (
        <details>
          <summary>{t("companyDossier.wrongEmployer")}</summary>
          <ConfirmEmployerForm
            applicationId={applicationId}
            label={t("companyDossier.employerLabel")}
            hint={t("companyDossier.employerHint")}
            submit={t("companyDossier.nameEmployer")}
          />
        </details>
      ) : null}
    </>
  );
}
