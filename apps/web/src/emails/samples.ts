/**
 * The nine emails, each built by its own module from fixed sample data: what the both-languages test
 * (seven-emails.test.ts) and the screenshot baselines (e2e/email-html.spec.ts) render.
 */
import { toolById, type Tool } from "@jobhub/shared";
import type { Locale } from "@jobhub/shared/i18n";
import { backOfficeAccess } from "../admin/access";
import { appointmentReminderEmail } from "../appointment-reminders/email";
import { signInEmail } from "../auth/sign-in-email";
import { appleFailureEmail } from "../sign-in-providers/alerts";
import { webSearchAlertEmail } from "../web-search-alert";
import { quotaBannerLines } from "../quota-banner";
import { toolQuotaAlertEmail } from "../tool-quota-alert";
import { followUpEmail } from "../follow-ups/email";
import { jobDigestEmail } from "../job-digests/email";
import { quotaReductionEmail } from "../quota-reductions/email";
import type { RenderedEmail } from "./index";

export const EMAIL_NAMES = ["signIn", "jobDigest", "followUp", "abandonedFollowUp", "appointmentReminder", "appleFailureAlert", "webSearchSpendAlert", "toolQuotaAlert", "quotaReduction"] as const;
export type EmailName = (typeof EMAIL_NAMES)[number];

const APP_URL = "https://app.jobbbox.fr";
const application = { jobTitle: "DAF H/F", applicationUrl: `${APP_URL}/candidatures/application-1`, settingsUrl: `${APP_URL}/compte/relances` };

/** Each of the nine emails in `language`, from sample data. */
export function sampleEmails(language: Locale): Record<EmailName, RenderedEmail> {
  return {
    signIn: signInEmail({ url: `${APP_URL}/api/auth/magic-link/verify?token=abc`, code: "428193", minutes: 15 }, language),
    jobDigest: jobDigestEmail(
      {
        profileName: "Directrice administrative et financière",
        count: 12,
        offers: [
          // Its employer's logo is stored: drawn left of its title (#1276).
          { title: "DAF H/F", employer: "Acme Industrie", employerDomain: "acme-industrie.example", employerLogo: true, location: "Lyon", postedAt: new Date("2026-10-20T08:00:00Z"), score: 92, partial: false, url: `${APP_URL}/offres/offer-1?profil=profile-1` },
          // Its employer has a domain but no logo stored: its Monogram.
          { title: "Responsable financier", employer: "Cabinet Lumière", employerDomain: "cabinet-lumiere.example", employerLogo: false, location: null, postedAt: null, score: 64, partial: true, url: `${APP_URL}/offres/offer-2?profil=profile-1` },
        ],
        digestUrl: `${APP_URL}/job-digests/digest-1`,
        toHandle: 5,
        offerBoxUrl: `${APP_URL}/recherches`,
        unsubscribeUrl: `${APP_URL}/desabonnement?token=t0k3n&lang=${language}`,
      },
      language,
    ),
    followUp: followUpEmail("followUp", application, language),
    abandonedFollowUp: followUpEmail("abandoned", application, language),
    appointmentReminder: appointmentReminderEmail(
      {
        items: [
          // Its employer's logo is stored: drawn left of its title (#1276).
          { table: "interview", scheduledAt: new Date("2026-10-21T07:00:00Z"), durationMinutes: 60, note: null, title: "DAF H/F", employer: "Acme Industrie", employerDomain: "acme-industrie.example", employerLogo: true, format: "on_site", place: "12 rue de la République, Lyon" },
          { table: "coaching_session", scheduledAt: new Date("2026-10-21T12:30:00Z"), durationMinutes: 45, note: "Préparer les questions", coach: "Sophie Martin", videoLink: "https://meet.example/abc" },
        ],
        agendaUrl: `${APP_URL}/agenda?vue=liste`,
        settingsUrl: `${APP_URL}/compte/rappels`,
      },
      language,
    ),
    appleFailureAlert: appleFailureEmail([{ id: "apple", reason: "invalid_apple_key" }], APP_URL, language),
    webSearchSpendAlert: webSearchAlertEmail({ month: "2026-10", spendEur: 2.4, thresholdEur: 2 }, APP_URL, language),
    toolQuotaAlert: toolQuotaAlertEmail(
      quotaBannerLines(
        [
          { tool: toolById("openai") as Tool, state: "quota_exhausted", since: new Date("2026-11-25T08:42:00Z"), renewsAt: null },
          { tool: toolById("tavily") as Tool, state: "rate_limited", since: new Date("2026-11-25T13:05:00Z"), renewsAt: null },
        ],
        backOfficeAccess(["super-admin"]),
        // The catalog's billing pages.
        { setting: () => undefined },
      ),
      APP_URL,
      language,
    ),
    quotaReduction: quotaReductionEmail(
      {
        planName: "Standard",
        quotas: { jobSearches: { before: 7, after: 3 }, profiles: { before: null, after: 3 } },
        removedFeatures: ["coachingSessionDiscount"],
        reason: "Les recherches d'offres coûtent plus cher à nos fournisseurs.",
        effectiveOn: "2026-11-14",
        resolvableUntil: "2026-12-14",
        resolveUrl: `${APP_URL}/abonnement/baisse`,
      },
      language,
    ),
  };
}
