import { createI18n, type Locale } from "@jobhub/shared/i18n";
import { renderEmail, type RenderedEmail } from "../emails";
import { DIGEST_TIME_ZONE } from "./schedule";

/** One Job Offer as the Job Digest email shows it: a card linking to its page. */
export interface JobDigestEmailOffer {
  title: string;
  employer?: string | null;
  /** Its employer's Official domain (ADR-0126): its Entity Logo's address, and its Monogram's colour. */
  employerDomain?: string | null;
  /** Whether a logo is stored for `employerDomain` when the email is rendered: only then is it drawn, else the Monogram. */
  employerLogo?: boolean;
  location?: string | null;
  /** Its Posting date; « date unknown » when null. */
  postedAt?: Date | null;
  score: number;
  /** Set when the Match Score is incomplete: how many criteria were compared. No figure is shown then (#1376). */
  incomplete?: number;
  url: string;
}

/**
 * The Job Digest email: its Job Offers as cards, best Match Score first; the button to the Job Digest, which holds
 * all `count` of them; then, while the Candidate's Offer box has some, « Il vous reste N offres à traiter » (`toHandle`,
 * #818, ADR-0090) leading to Recherches d'offres (`offerBoxUrl`); the unsubscribe link in the footer (the
 * List-Unsubscribe header is the mailer call's). Left of each title, in the HTML only, its employer's Entity Logo when
 * one is stored, else its Monogram (ADR-0126, #1276).
 */
export function jobDigestEmail(
  digest: { profileName: string; count: number; offers: JobDigestEmailOffer[]; digestUrl: string; toHandle: number; offerBoxUrl: string; unsubscribeUrl: string; preferredName?: string | null },
  language: Locale,
): RenderedEmail {
  const i18n = createI18n(language);
  const { t } = i18n;
  const { profileName: profile, count } = digest;
  const day = new Intl.DateTimeFormat(i18n.language, { dateStyle: "long", timeZone: DIGEST_TIME_ZONE });
  return renderEmail({
    language,
    greetingName: digest.preferredName,
    subject: t("jobDigest.email.subject", { count, profile }),
    title: t("jobDigest.email.title", { count, profile }),
    body: [
      t("jobDigest.email.intro", { count, profile }),
      ...digest.offers.map(({ title, employer, employerDomain, employerLogo, location, postedAt, score, incomplete, url }) => ({
        card: {
          title,
          ...(employer ? { logo: { name: employer, domain: employerDomain, stored: employerLogo } } : {}),
          subtitle: [employer, location].filter(Boolean).join(", ") || undefined,
          details: [
            incomplete ? t("jobDigest.email.matchScoreIncomplete", { count: incomplete }) : t("jobDigest.email.matchScore", { score }),
            postedAt ? t("jobDigest.email.postedAt", { date: day.format(postedAt) }) : t("jobDigest.email.dateUnknown"),
          ],
          url,
        },
      })),
      { action: { label: t("jobDigest.email.seeDigest", { count }), url: digest.digestUrl } },
      ...(digest.toHandle > 0 ? [{ link: { label: t("jobDigest.offersToHandle", { count: digest.toHandle }), url: digest.offerBoxUrl } }] : []),
    ],
    footer: { reason: t("jobDigest.email.reason", { profile }), link: { label: t("jobDigest.email.unsubscribe"), url: digest.unsubscribeUrl } },
  });
}
