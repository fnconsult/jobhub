import type { JobOffer } from "@jobhub/shared";
import type { ReactNode } from "react";
import { FoundAtEmployer } from "@/components/FoundAtEmployer";
import { OfferSourceLink } from "@/components/OfferSourceLink";
import { SkillTags } from "@/components/SkillTags";
import type { getServerT } from "@/i18n/server";
import { jobOfferSalary, jobOfferSite } from "@/job-offers/at-a-glance";
import { contentBlocks } from "@/job-offers/content-blocks";
import { EntityName } from "@/design/EntityLogo";
import { Note } from "@/design/Note";

type T = Awaited<ReturnType<typeof getServerT>>;

export { jobOfferSalary, jobOfferSite };

/**
 * A Job Offer's Posting date as the app shows it (#1358): its day in Paris, « 19 octobre 2026 », or « date inconnue »
 * when its source did not state it.
 */
export function jobOfferPostedOn(jobOffer: JobOffer, t: T, locale: string): string {
  if (!jobOffer.postedAt) return t("jobOffer.dateUnknown");
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "Europe/Paris" }).format(new Date(jobOffer.postedAt));
}

/**
 * What a Job Offer says at a glance, one framed tile per fact (salary first when it
 * states one), every tile the same width and height, then the skills as tags on a
 * tile of their own across the row: the Application page's header shows them
 * (ADR-0024). Its Posting date is always there, « date inconnue » when unknown, as in the app (#1358).
 */
export function JobOfferTiles({ jobOffer, t, locale }: { jobOffer: JobOffer; t: T; locale: string }) {
  const salaryText = jobOfferSalary(jobOffer, t, locale);
  const tiles: [string, ReactNode][] = [];
  if (salaryText) tiles.push([t("jobOffer.salary"), salaryText]);
  // The employer with its Entity Logo, large: the head of the Job Offer (ADR-0126, #1265).
  if (jobOffer.employer?.trim()) tiles.push([t("jobOffer.employer"), <EntityName entity={{ name: jobOffer.employer.trim(), domain: jobOffer.employerDomain ?? null }} size="lg" />]);
  if (jobOffer.sector) tiles.push([t("jobOffer.sector"), [jobOffer.sector, jobOffer.subsector].filter(Boolean).join(" · ")]);
  if (jobOffer.location) tiles.push([t("jobOffer.location"), jobOffer.location]);
  if (jobOffer.contractType) tiles.push([t("jobOffer.contractType"), t(`cvReview.contractTypes.${jobOffer.contractType}`)]);
  if (jobOffer.remoteWork) tiles.push([t("jobOffer.remoteWork"), t(`cvReview.remoteWorkOptions.${jobOffer.remoteWork}`)]);
  if (jobOffer.requiredExperienceYears !== undefined) tiles.push([t("jobOffer.experience"), t("jobOffer.experienceYears", { years: jobOffer.requiredExperienceYears })]);
  tiles.push([t("jobOffer.postedAt"), jobOfferPostedOn(jobOffer, t, locale)]);
  const skills = jobOffer.skills?.length ? jobOffer.skills : null;
  return (
    <>
      <dl className="tiles tiles-even job-offer-tiles" aria-label={t("jobOffer.details")}>
        {tiles.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {skills ? (
        <dl className="tiles job-offer-tiles" aria-label={t("jobOffer.skills")}>
          <div className="tile-wide">
            <dt>{t("jobOffer.skills")}</dt>
            <dd>
              <SkillTags skills={skills} />
            </dd>
          </div>
        </dl>
      ) : null}
    </>
  );
}

/**
 * A Job Offer, read-only: what it says at a glance, then its full text laid out for reading.
 * `details={false}`: the full text only, where the page shows the facts elsewhere (JobOfferTiles).
 */
export function JobOfferView({ jobOffer, t, locale, details = true }: { jobOffer: JobOffer; t: T; locale: string; details?: boolean }) {
  const salaryText = jobOfferSalary(jobOffer, t, locale);
  const site = jobOfferSite(jobOffer);
  return (
    <>
      {details ? (
        <section aria-labelledby="job-offer-details">
          <h2 id="job-offer-details">{t("jobOffer.details")}</h2>
          <dl className="job-offer-details">
            {jobOffer.employer?.trim() ? (
              <Detail term={t("jobOffer.employer")}>
                <EntityName entity={{ name: jobOffer.employer.trim(), domain: jobOffer.employerDomain ?? null }} size="sm" />
              </Detail>
            ) : null}
            {jobOffer.location ? <Detail term={t("jobOffer.location")}>{jobOffer.location}</Detail> : null}
            {jobOffer.contractType ? <Detail term={t("jobOffer.contractType")}>{t(`cvReview.contractTypes.${jobOffer.contractType}`)}</Detail> : null}
            {jobOffer.remoteWork ? <Detail term={t("jobOffer.remoteWork")}>{t(`cvReview.remoteWorkOptions.${jobOffer.remoteWork}`)}</Detail> : null}
            {salaryText ? <Detail term={t("jobOffer.salary")}>{salaryText}</Detail> : null}
            {jobOffer.requiredExperienceYears !== undefined ? (
              <Detail term={t("jobOffer.experience")}>{t("jobOffer.experienceYears", { years: jobOffer.requiredExperienceYears })}</Detail>
            ) : null}
            <Detail term={t("jobOffer.postedAt")}>{jobOfferPostedOn(jobOffer, t, locale)}</Detail>
            {jobOffer.skills?.length ? (
              <Detail term={t("jobOffer.skills")}>
                <SkillTags skills={jobOffer.skills} />
              </Detail>
            ) : null}
            {site ? (
              <Detail term={t("jobOffer.source")}>
                {/* A job board's API: its vendor's Entity Logo (#1271). Any other site: its logo beside « Voir l'offre sur
                    <site> », out of the link, its name staying the words (#1269). */}
                {jobOffer.source.url ? (
                  <OfferSourceLink url={jobOffer.source.url} site={site}>
                    {t("jobOffer.sourceLink", { site })}
                  </OfferSourceLink>
                ) : (
                  site
                )}
                {/* Found by an Employer lookup (ADR-0136): where, and the posting the alert gave, through the Exit Page. */}
                <FoundAtEmployer alias={jobOffer.jobBoardAlias} />
              </Detail>
            ) : null}
          </dl>
        </section>
      ) : null}

      <section className="job-offer-content" aria-labelledby="job-offer-content">
        <h2 id="job-offer-content">{t("jobOffer.contentTitle")}</h2>
        {contentBlocks(jobOffer.content).map((block, index) =>
          block.kind === "heading" ? (
            <h3 key={index}>{block.text}</h3>
          ) : block.kind === "list" ? (
            <ul key={index}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{item}</li>
              ))}
            </ul>
          ) : (
            <p key={index}>
              {block.lines.map((line, lineIndex) => (
                <span key={lineIndex}>
                  {lineIndex > 0 ? <br /> : null}
                  {line}
                </span>
              ))}
            </p>
          ),
        )}
      </section>
    </>
  );
}

/**
 * Says the Job Offer is an Expired Job Offer, and since when; nothing when it is
 * still published. `children` adds what it means for the page it is on.
 */
export function ExpiredJobOfferNotice({ jobOffer, t, locale, children }: { jobOffer: JobOffer; t: T; locale: string; children?: React.ReactNode }) {
  if (!jobOffer.expiredAt) return null;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "Europe/Paris" }).format(jobOffer.expiredAt);
  return (
    <Note tone="warn" role="status">
      <p>{t("jobOffer.expired", { date })}</p>
      {children ? <p>{children}</p> : null}
    </Note>
  );
}

/**
 * Invites the Candidate to capture the Job Offer again from its site when its text is to be captured again; nothing
 * otherwise. Two things mark it so, told apart by its text: a text that held more than the posting (#1303) is still
 * there, while the purge of #1224 emptied the text it could not clean. That Capture replaces its text, and its summary
 * is read again.
 */
export function RecaptureNotice({ jobOffer, t }: { jobOffer: JobOffer; t: T }) {
  if (!jobOffer.recaptureNeeded) return null;
  return (
    <Note tone="warn" role="status">
      <p>{t(jobOffer.content.trim() === "" ? "jobOffer.recaptureTextRemoved" : "jobOffer.recaptureNeeded")}</p>
    </Note>
  );
}

function Detail({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </>
  );
}
