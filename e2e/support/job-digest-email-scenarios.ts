/**
 * Prints the Job Digest email's HTML and text (#1276) for the scenarios e2e/job-digest-email-logos.spec.ts checks, as JSON,
 * rendered through the email's public entry point (jobDigestEmail) with the sender's address a mailer writes in. Run with
 * tsx: Playwright's loader cannot import the translation catalogues the emails are built with.
 */
import { withSenderAddress } from "../../apps/web/src/emails";
import { jobDigestEmail, type JobDigestEmailOffer } from "../../apps/web/src/job-digests/email";

const APP_URL = "https://app.jobbbox.fr";
const offer = (over: Partial<JobDigestEmailOffer>): JobDigestEmailOffer => ({ title: "DAF H/F", employer: "Acme Industrie", location: "Lyon", postedAt: null, score: 92, partial: false, url: `${APP_URL}/offres/o1?profil=p1`, ...over });
const digest = (offers: JobDigestEmailOffer[], recipient: string) => ({
  profileName: "DAF",
  count: offers.length,
  offers,
  digestUrl: `${APP_URL}/job-digests/${recipient}`,
  toHandle: 0,
  offerBoxUrl: `${APP_URL}/recherches`,
  unsubscribeUrl: `${APP_URL}/desabonnement?token=${recipient}&lang=fr`,
  preferredName: recipient,
});
const render = (offers: JobDigestEmailOffer[], recipient: string) => {
  const { html, text } = jobDigestEmail(digest(offers, recipient), "fr");
  return { html: withSenderAddress(html, "Jobbbox <hello@jobbbox.ai>"), text };
};

const stored = offer({ title: "Offre avec logo", employerDomain: "acme.example", employerLogo: true });
const noDomain = offer({ title: "Offre sans domaine", employer: "Société Sans Domaine", employerDomain: null, employerLogo: true });
const noLogo = offer({ title: "Offre sans logo stocké", employer: "Cabinet Lumière", employerDomain: "cabinet-lumiere.example", employerLogo: false });
const all = [stored, noDomain, noLogo];

process.stdout.write(
  JSON.stringify({
    // The same Job Digest for two Candidates: only their own links and name differ.
    mixedAlice: render(all, "alice"),
    mixedBob: render(all, "bob"),
    storedOnly: render([stored], "alice"),
    noDomainOnly: render([noDomain], "alice"),
    noLogoOnly: render([noLogo], "alice"),
    // Same offers with every logo flag off: what the text part must equal.
    noneStored: render(all.map((o) => ({ ...o, employerLogo: false, employerDomain: null })), "alice"),
  }),
);
