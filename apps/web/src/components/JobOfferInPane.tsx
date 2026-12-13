import type { TFunction } from "i18next";
import type { JobOfferResult } from "@/components/JobOfferResults";
import { JobOfferActionDock } from "@/components/JobOfferActionDock";
import { ExpiredJobOfferNotice, JobOfferTiles, JobOfferView, RecaptureNotice } from "@/components/JobOfferView";
import { ProfileMatchScore } from "@/components/MatchScoreWhy";
import { matchScoreFigure, matchScoreReasons } from "@/components/job-search-words";
import { routes } from "@/routes";

/**
 * One Job Offer a Job Search found or a Job Digest brought, in the Work Pane beside its conversation (#605): its facts,
 * whether it is expired, its Match Score against the Profile with why, saving it as an Application with that Profile in
 * one click (once saved, the way to it), then its full text, the action staying within reach while it is read (#1377).
 */
export function JobOfferInPane({ result, profile, t, locale }: { result: JobOfferResult; profile: { id: string; name: string }; t: TFunction; locale: string }) {
  const { jobOffer, matchScore, applicationId } = result;
  return (
    <div className="job-offer-in-pane">
      <JobOfferTiles jobOffer={jobOffer} t={t} locale={locale} />
      <ExpiredJobOfferNotice jobOffer={jobOffer} t={t} locale={locale} />
      <RecaptureNotice jobOffer={jobOffer} t={t} />
      <ProfileMatchScore profileName={profile.name} figure={matchScoreFigure(matchScore)} reasons={matchScoreReasons(matchScore, t, locale)} t={t} />
      <JobOfferActionDock jobOfferId={jobOffer.id} profileId={profile.id} applicationHref={applicationId ? routes.application(applicationId) : null}>
        <JobOfferView jobOffer={jobOffer} t={t} locale={locale} details={false} />
      </JobOfferActionDock>
    </div>
  );
}
