import type { TFunction } from "i18next";
import Link from "next/link";
import type { ReceivedOffer, ReceivedOffersOverview } from "@/email-intake/received-offers";
import { JobOfferResults } from "@/components/JobOfferResults";
import { MicroAnimation } from "@/design/MicroAnimation";
import { ExternalLink } from "@/components/ExternalLink";
import { routes } from "@/routes";

/** The ids of a « Reçues par email » list's titles: apart from the Job Search results of the same Profile. */
const ID_SCOPE = "received-by-email";

const dayFormat = (locale: string) => new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "Europe/Paris" });

/**
 * One Profile's « Reçues par email » (#447): the Job Offers Email intake gave it, newest first, with how many arrived
 * this week (« nouvelles »), each row as a Job Search result (Match Score, save, « Pourquoi N ? »).
 */
export function ReceivedByEmail({
  profile,
  group,
  t,
  locale,
  headingLevel,
}: {
  profile: { id: string; name: string };
  group: { offers: ReceivedOffer[]; fresh: number } | undefined;
  t: TFunction;
  locale: string;
  headingLevel: 2 | 4;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h4";
  const titleId = `received-by-email-${headingLevel}-${profile.id}`;
  const offers = group?.offers ?? [];
  return (
    <section className="section received-by-email" aria-labelledby={titleId}>
      <div className="section-head">
        <Heading id={titleId}>{t("receivedByEmail.title")}</Heading>
        {group?.fresh ? (
          <span className="pill" data-tone="accent">
            {t("receivedByEmail.fresh", { count: group.fresh })}
          </span>
        ) : null}
      </div>
      {offers.length > 0 ? (
        <>
          <p>{t("receivedByEmail.intro", { count: offers.length })}</p>
          <JobOfferResults
            results={offers}
            profileId={profile.id}
            t={t}
            locale={locale}
            headingLevel={headingLevel === 2 ? 3 : 5}
            label={t("receivedByEmail.listLabel", { profile: profile.name })}
            idScope={ID_SCOPE}
          />
        </>
      ) : (
        <>
          <p className="notice">{t("receivedByEmail.none")}</p>
          <MicroAnimation id="forward-email" />
        </>
      )}
    </section>
  );
}

/**
 * What Email intake gave the Candidate outside any Profile (#447): the links « À capturer » and the « Non classées » Job
 * Offers. The emails ignored this week and « Filtre trop large » are on Mon compte › Réception par email (ADR-0124).
 */
export function EmailIntakeUnsorted({
  overview,
  t,
  locale,
  headingLevel,
}: {
  overview: ReceivedOffersOverview;
  t: TFunction;
  locale: string;
  headingLevel: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const RowHeading = headingLevel === 2 ? "h3" : "h4";
  const day = dayFormat(locale);
  const { unclassified, toCapture } = overview;
  return (
    <>
      {toCapture.length > 0 ? (
        <section className="section received-by-email" aria-labelledby="received-by-email-to-capture">
          <div className="section-head">
            <Heading id="received-by-email-to-capture">{t("receivedByEmail.toCapture.title")}</Heading>
          </div>
          <p className="hint">{t("receivedByEmail.toCapture.intro")}</p>
          <ol className="rows" aria-label={t("receivedByEmail.toCapture.listLabel")}>
            {toCapture.map((offer) => (
              <li className="row" key={offer.link}>
                <div className="row-main">
                  <RowHeading className="row-title"><ExternalLink href={offer.link}>{offer.title}</ExternalLink></RowHeading>
                  <p className="row-meta">{t("receivedByEmail.receivedFrom", { date: day.format(offer.receivedAt), domain: offer.senderDomain })}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <section className="section received-by-email" aria-labelledby="received-by-email-unclassified">
        <div className="section-head">
          <Heading id="received-by-email-unclassified">{t("receivedByEmail.unclassified.title")}</Heading>
          {unclassified.fresh ? (
            <span className="pill" data-tone="accent">
              {t("receivedByEmail.fresh", { count: unclassified.fresh })}
            </span>
          ) : null}
        </div>
        {unclassified.offers.length > 0 ? (
          <>
            <p className="hint">{t("receivedByEmail.unclassified.intro")}</p>
            <ol className="rows" aria-label={t("receivedByEmail.unclassified.listLabel")}>
              {unclassified.offers.map(({ jobOffer, matchScore, applicationId, receivedAt, senderDomain }) => {
                const titleId = `${ID_SCOPE}-unclassified-${jobOffer.id}`;
                return (
                  <li className="row" key={jobOffer.id}>
                    <div className="row-main">
                      <RowHeading className="row-title" id={titleId}>
                        <Link href={applicationId ? routes.application(applicationId) : routes.jobOffer(jobOffer.id)}>{jobOffer.title}</Link>
                      </RowHeading>
                      <p className="row-meta">
                        {jobOffer.employer ? <span>{jobOffer.employer}</span> : null}
                        {jobOffer.location ? <span>{jobOffer.location}</span> : null}
                        <span>{t("receivedByEmail.receivedFrom", { date: day.format(receivedAt), domain: senderDomain })}</span>
                        <span>{t("receivedByEmail.unclassified.bestScore", { score: matchScore })}</span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        ) : (
          <p className="notice">{t("receivedByEmail.unclassified.none")}</p>
        )}
      </section>
    </>
  );
}
