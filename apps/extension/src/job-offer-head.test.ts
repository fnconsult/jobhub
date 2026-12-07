// @vitest-environment jsdom
import type { JobOffer } from "@jobhub/shared";
import { describe, expect, it } from "vitest";
import { readJobPage } from "./job-page";
import { jobOfferHead, postingWhere } from "./job-offer-head";
import { snapshotPage } from "./page-snapshot";

const JOBBBOX = "https://jobbbox.test";
const PAGE = "https://careers.atelier-exemple.test/postes/daf-lyon";

/**
 * The fixture: an employer's career page, as the Side Panel reads it in the person's browser. It offers every image a
 * logo could be taken from (its favicon, its `og:image`, its JobPosting's `hiringOrganization.logo`): none may be used.
 */
const careerPage = `<!doctype html><html lang="fr"><head>
  <title>Directrice administrative et financière H/F – Atelier Exemple</title>
  <link rel="icon" href="https://careers.atelier-exemple.test/favicon.ico">
  <meta property="og:image" content="https://careers.atelier-exemple.test/og.png">
  <script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org/",
    "@type": "JobPosting",
    title: "Directrice administrative et financière H/F",
    description: "<p>Vous pilotez la finance de l'atelier.</p>",
    hiringOrganization: { "@type": "Organization", name: "Atelier Exemple", logo: "https://careers.atelier-exemple.test/logo.png", sameAs: "https://atelier-exemple.test" },
    jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Lyon" } },
  })}</script>
</head><body><main><h1>Directrice administrative et financière H/F</h1><p>Vous pilotez la finance de l'atelier.</p></main></body></html>`;

/** The posting in view, read from the fixture page: what the Side Panel shows before the Job Offer is saved. */
function postingInView() {
  const parsed = new DOMParser().parseFromString(careerPage, "text/html");
  document.head.replaceChildren(...[...parsed.head.childNodes].map((node) => document.importNode(node, true)));
  document.body.replaceChildren(...[...parsed.body.childNodes].map((node) => document.importNode(node, true)));
  const { jobOffer } = readJobPage({ ...snapshotPage(document), url: PAGE });
  return jobOffer!;
}

/** Every address an image in `node` would be loaded from. */
function imageAddresses(node: Element): string[] {
  return [...node.querySelectorAll("img")].flatMap((img) => [img.getAttribute("src")!, ...(img.getAttribute("srcset") ?? "").split(",").map((entry) => entry.trim().split(" ")[0]!)]).filter(Boolean);
}

describe("the employer's logo in the Side Panel's Job Offer (#1270, ADR-0126)", () => {
  it("before the Job Offer is saved (no domain known): the posting in view names its employer with the Monogram, and no image", () => {
    const posting = postingInView();
    expect(posting.employer).toBe("Atelier Exemple");
    const line = postingWhere(document, posting, JOBBBOX)!;
    const employer = line.querySelector(".ds-entity-name")!;
    expect(employer.querySelector(".ds-entity-name__text")!.textContent).toBe("Atelier Exemple");
    expect(employer.querySelector(".ds-entity-logo")!.getAttribute("data-monogram")).toMatch(/^monogram[1-8]$/);
    expect(employer.querySelector("svg")!.textContent).toBe("AE");
    expect(imageAddresses(line)).toEqual([]);
    expect(line.textContent).toBe("AEAtelier Exemple · Lyon");
  });

  it("the posting in view keeps the Monogram whatever domain it carries: no domain of the page is ever trusted", () => {
    for (const posting of [{ ...postingInView(), employerDomain: "careers.atelier-exemple.test" }, { ...postingInView(), id: undefined, employerDomain: "atelier-exemple.test" }]) {
      const line = postingWhere(document, posting, JOBBBOX)!;
      expect(line.querySelector(".ds-entity-logo[data-monogram]")).not.toBeNull();
      expect(imageAddresses(line)).toEqual([]);
    }
  });

  it("once saved, by the domain Jobbbox's API gives (`employerDomain`): its logo, from Jobbbox's origin", () => {
    const saved: JobOffer = { ...postingInView(), id: "offer-1", employerDomain: "atelier-exemple.test" };
    const head = jobOfferHead(document, saved, JOBBBOX).node;
    const logo = head.querySelector(".ds-entity-name .ds-entity-logo img")!;
    expect(logo.getAttribute("src")).toBe("https://jobbbox.test/logos/d/atelier-exemple.test.png?s=64");
    expect(logo.getAttribute("alt")).toBe("");
    expect(head.querySelector(".ds-entity-name__text")!.textContent).toBe("Atelier Exemple");
  });

  it("never asks the page's host for an image: not its favicon, its og:image nor its JobPosting's logo", () => {
    const posting = postingInView();
    const saved: JobOffer = { ...posting, id: "offer-1", employerDomain: "atelier-exemple.test" };
    for (const shown of [postingWhere(document, posting, JOBBBOX)!, jobOfferHead(document, saved, JOBBBOX).node]) {
      const addresses = imageAddresses(shown);
      for (const address of addresses) expect(new URL(address).origin).toBe(JOBBBOX);
      expect(addresses.join(" ")).not.toContain("careers.atelier-exemple.test");
    }
  });

  it("a Job Offer whose employer Jobbbox knows no domain for (null) keeps the Monogram", () => {
    const head = jobOfferHead(document, { ...postingInView(), id: "offer-1", employerDomain: null }, JOBBBOX).node;
    expect(head.querySelector(".ds-entity-logo[data-monogram]")).not.toBeNull();
    expect(head.querySelector("img")).toBeNull();
  });

  it("with no employer named, no logo: it is never alone", () => {
    const head = jobOfferHead(document, { ...postingInView(), employer: undefined, id: "offer-1", employerDomain: "atelier-exemple.test" }, JOBBBOX).node;
    expect(head.querySelector(".ds-entity-logo")).toBeNull();
    expect(head.querySelector(".meta")!.textContent).toBe("Lyon");
  });

  it("draws the Match Score's ring beside the Job Offer once there is one", () => {
    const head = jobOfferHead(document, { ...postingInView(), id: "offer-1" }, JOBBBOX);
    head.show({ score: "Match Score : 72 / 100", ring: 72 } as Parameters<typeof head.show>[0]);
    expect(head.node.querySelector(".score")!.textContent).toBe("Match Score : 72 / 100");
    expect(head.node.querySelector(".ds-ring")!.getAttribute("aria-hidden")).toBe("true");
  });
});
