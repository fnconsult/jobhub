import { describe, expect, it } from "vitest";
import { jobDigestEmail } from "./email";

const digest = (toHandle: number) => ({
  profileName: "DAF",
  count: 1,
  offers: [{ title: "DAF H/F", employer: "Acme Industrie", location: "Lyon", postedAt: null, score: 92, partial: false, url: "https://app.jobbbox.fr/offres/1?profil=p" }],
  digestUrl: "https://app.jobbbox.fr/job-digests/9",
  toHandle,
  offerBoxUrl: "https://app.jobbbox.fr/recherches",
  unsubscribeUrl: "https://app.jobbbox.fr/desabonnement?token=t",
});

describe("the Job Digest email's line of offers à traiter (#818, ADR-0090)", () => {
  it("says « Il vous reste N offres à traiter », leading to Recherches d'offres, after the button", () => {
    const { text, html } = jobDigestEmail(digest(4), "fr");
    expect(text).toContain("Voir l'offre :\nhttps://app.jobbbox.fr/job-digests/9\n\nIl vous reste 4 offres à traiter :\nhttps://app.jobbbox.fr/recherches");
    expect(html).toMatch(/<a [^>]*href="https:\/\/app\.jobbbox\.fr\/recherches"[^>]*>Il vous reste 4 offres à traiter<\/a>/);
  });

  it("in the singular for one, in English too", () => {
    expect(jobDigestEmail(digest(1), "fr").text).toContain("Il vous reste 1 offre à traiter :\nhttps://app.jobbbox.fr/recherches");
    expect(jobDigestEmail(digest(1), "en").text).toContain("You have 1 job offer left to handle:\nhttps://app.jobbbox.fr/recherches");
  });

  it("says nothing more at zero: the email is as it was", () => {
    const { text, html } = jobDigestEmail(digest(0), "fr");
    expect(text).not.toContain("à traiter");
    expect(text).not.toContain("/recherches");
    expect(html).not.toContain("/recherches");
  });
});

describe("the Job Digest email's employer logos (ADR-0126, #1276)", () => {
  const offer = { title: "DAF H/F", employer: "Acme Industrie", location: "Lyon", postedAt: null, score: 92, partial: false, url: "https://app.jobbbox.fr/offres/1?profil=p" };
  const withOffers = (...offers: object[]) => ({ ...digest(0), count: offers.length, offers: offers as ReturnType<typeof digest>["offers"] });
  const logoImages = (html: string) => [...html.matchAll(/<img\b[^>]*\/logos\/d\/[^>]*>/g)].map(([image]) => image);

  it("draws the employer's logo left of each offer's title when one is stored, at an address naming no recipient", () => {
    const { html } = jobDigestEmail(withOffers({ ...offer, employerDomain: "acme.fr", employerLogo: true }), "fr");
    const [logo, ...others] = logoImages(html);
    expect(others).toEqual([]);
    expect(logo).toContain('src="https://jobbbox.ai/logos/d/acme.fr.png?s=64"');
    expect(html.indexOf(logo!)).toBeLessThan(html.indexOf(">DAF H/F</a>"));
    // The same for another Candidate's Job Digest.
    expect(logoImages(jobDigestEmail({ ...withOffers({ ...offer, employerDomain: "acme.fr", employerLogo: true }), unsubscribeUrl: "https://app.jobbbox.fr/desabonnement?token=other", preferredName: "Jo" }, "en").html)).toEqual([logo]);
  });

  it("draws the employer's Monogram, no image, without a domain or without a logo stored", () => {
    for (const employer of [{}, { employerDomain: "acme.fr", employerLogo: false }, { employerDomain: null, employerLogo: true }]) {
      const { html } = jobDigestEmail(withOffers({ ...offer, ...employer }), "fr");
      expect(logoImages(html)).toEqual([]);
      expect(html).toMatch(/class="jb-monogram\d"[^>]*>AI<\/td>/);
    }
  });

  it("draws no tile for an offer with no employer", () => {
    const { html } = jobDigestEmail(withOffers({ ...offer, employer: null, employerDomain: "acme.fr", employerLogo: true }), "fr");
    expect(logoImages(html)).toEqual([]);
    expect(html).not.toMatch(/class="jb-monogram\d"/);
  });

  it("leaves the text part as it was", () => {
    expect(jobDigestEmail(withOffers({ ...offer, employerDomain: "acme.fr", employerLogo: true }), "fr").text).toBe(jobDigestEmail(withOffers(offer), "fr").text);
  });
});
