/**
 * Employers' Careers sites for the Employer lookup's tests (ADR-0136), all invented: « Société Exemple Industrie »
 * (its board on Greenhouse), « Exemple Mécanique » (its careers page on its own domain, its postings in JSON-LD),
 * « Cabinet Fictif Conseil » (a recruiting firm with its own board) and « Exemple Robotique » (its careers page on its
 * own domain, which only a web search shows, #1317), beside a job board of no company (`annonces-fictives.test`);
 * and Fantastic.jobs' `active-ats` answers (#1318), with an ATS of no company (`ats-fictif.test`).
 * No real company, posting or email.
 */

const DAY = 86_400_000;

/** A Greenhouse board API job, as `boards-api.greenhouse.io` answers it. */
export const greenhouseJob = (board: string, id: number, title: string, location: string, publishedAt: Date) => ({
  id,
  title,
  absolute_url: `https://job-boards.greenhouse.io/${board}/jobs/${id}`,
  company_name: "Société Exemple Industrie",
  location: { name: location },
  first_published: publishedAt.toISOString(),
  content: `&lt;p&gt;${title} à ${location}. Société Exemple Industrie conçoit des machines spéciales.&lt;/p&gt;`,
});

/** A posting page carrying its JobPosting in JSON-LD. */
export function jsonLdPostingPage(posting: { title: string; locality: string; postalCode?: string; datePosted: string; employer: string }): string {
  const data = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: posting.title,
    description: `<p>${posting.title} chez ${posting.employer}. Vous rejoignez une équipe de 20 personnes.</p>`,
    datePosted: posting.datePosted,
    employmentType: "FULL_TIME",
    hiringOrganization: { "@type": "Organization", name: posting.employer },
    jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: posting.locality, ...(posting.postalCode ? { postalCode: posting.postalCode } : {}), addressCountry: "FR" } },
  };
  return `<!doctype html><html><head><title>${posting.title}</title><script type="application/ld+json">${JSON.stringify(data)}</script></head><body><h1>${posting.title}</h1></body></html>`;
}

/** A careers page listing postings by their links (a listing page). */
export function careersListingPage(links: { href: string; title: string }[]): string {
  return `<!doctype html><html><head><title>Nos offres</title></head><body><h1>Nos offres</h1><ul>${links.map((link) => `<li><a href="${link.href}">${link.title}</a></li>`).join("")}</ul></body></html>`;
}

const json = (data: unknown) => ({ body: JSON.stringify(data), headers: { "content-type": "application/json" } });
const html = (body: string) => ({ body, headers: { "content-type": "text/html; charset=utf-8" } });

/** Pages by URL, as `fakeWeb` serves them; `status` (default 200), e.g. a redirect with its `location` header. */
export type FakePages = Record<string, { body: string; status?: number; headers?: Record<string, string> } | "down">;

/** The invented employers' sites, as of `now`. */
export function employerSites(now: Date): FakePages {
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY);
  return {
    // Société Exemple Industrie: its board on Greenhouse.
    "https://boards-api.greenhouse.io/v1/boards/exemple-industrie/jobs?content=true": json({
      jobs: [
        greenhouseJob("exemple-industrie", 7001, "Contrôleur de gestion industriel (H/F)", "Lyon", daysAgo(4)),
        greenhouseJob("exemple-industrie", 7002, "Comptable fournisseurs", "Lyon", daysAgo(2)),
        greenhouseJob("exemple-industrie", 7003, "Responsable consolidation", "Paris", daysAgo(6)),
        greenhouseJob("exemple-industrie", 7004, "Responsable consolidation", "Paris 8e", daysAgo(1)),
      ],
    }),
    // Exemple Mécanique: its home page on its own domain links to its careers page, each posting in JSON-LD.
    "https://www.exemple-mecanique.test/": html(
      `<!doctype html><html><body><nav><a href="/societe">La société</a> <a href="/carrieres">Nous rejoindre</a></nav><h1>Exemple Mécanique</h1></body></html>`,
    ),
    "https://www.exemple-mecanique.test/carrieres": html(
      careersListingPage([
        { href: "/carrieres/offres/101-controleur-de-gestion-industriel", title: "Contrôleur de gestion industriel" },
        { href: "/carrieres/offres/102-technicien-de-maintenance", title: "Technicien de maintenance" },
        { href: "/carrieres/offres/103-acheteur-industriel", title: "Acheteur industriel" },
      ]),
    ),
    "https://www.exemple-mecanique.test/carrieres/offres/101-controleur-de-gestion-industriel": html(
      jsonLdPostingPage({ title: "Contrôleur de gestion industriel F/H", locality: "Lyon", postalCode: "69007", datePosted: daysAgo(3).toISOString().slice(0, 10), employer: "Exemple Mécanique" }),
    ),
    "https://www.exemple-mecanique.test/carrieres/offres/102-technicien-de-maintenance": html(
      jsonLdPostingPage({ title: "Technicien de maintenance", locality: "Vénissieux", postalCode: "69200", datePosted: daysAgo(5).toISOString().slice(0, 10), employer: "Exemple Mécanique" }),
    ),
    "https://www.exemple-mecanique.test/carrieres/offres/103-acheteur-industriel": html(
      jsonLdPostingPage({ title: "Acheteur industriel", locality: "Lyon", datePosted: daysAgo(8).toISOString().slice(0, 10), employer: "Exemple Mécanique" }),
    ),
    // Exemple Robotique: its careers page on its own domain, no careers site known for it until a web search shows it.
    "https://www.exemple-robotique.test/carrieres": html(
      careersListingPage([
        { href: "/carrieres/offres/201-ingenieur-automaticien", title: "Ingénieur automaticien" },
        { href: "/carrieres/offres/202-technicien-robotique", title: "Technicien robotique" },
        { href: "/carrieres/offres/203-responsable-bureau-d-etudes", title: "Responsable bureau d'études" },
      ]),
    ),
    "https://www.exemple-robotique.test/carrieres/offres/201-ingenieur-automaticien": html(
      jsonLdPostingPage({ title: "Ingénieur automaticien (H/F)", locality: "Lyon", postalCode: "69003", datePosted: daysAgo(2).toISOString().slice(0, 10), employer: "Exemple Robotique" }),
    ),
    "https://www.exemple-robotique.test/carrieres/offres/202-technicien-robotique": html(
      jsonLdPostingPage({ title: "Technicien robotique", locality: "Villeurbanne", postalCode: "69100", datePosted: daysAgo(3).toISOString().slice(0, 10), employer: "Exemple Robotique" }),
    ),
    "https://www.exemple-robotique.test/carrieres/offres/203-responsable-bureau-d-etudes": html(
      jsonLdPostingPage({ title: "Responsable bureau d'études", locality: "Lyon", datePosted: daysAgo(9).toISOString().slice(0, 10), employer: "Exemple Robotique" }),
    ),
    // A job board of no company, which a web search may give too: never read by the Employer lookup.
    "https://www.annonces-fictives.test/emplois/9001-ingenieur-automaticien": html(
      jsonLdPostingPage({ title: "Ingénieur automaticien", locality: "Lyon", datePosted: daysAgo(2).toISOString().slice(0, 10), employer: "Exemple Robotique" }),
    ),
  };
}

/**
 * Invented Workday addresses for the Employer lookup's tests (ADR-0143, #1322): an employer's board on Workday, a posting
 * on it and its « cxs » JSON. Never requested: the tests prove no request leaves for them.
 */
export const workdayBoard = (tenant: string) => `https://${tenant}.wd3.myworkdayjobs.com/careers`;
export const workdayPosting = (tenant: string, path: string) => `${workdayBoard(tenant)}/job/Lyon/${path}`;
export const workdayCxs = (tenant: string) => `https://${tenant}.wd3.myworkdayjobs.com/wday/cxs/${tenant}/careers/jobs`;

/** What a web search « title + company » gives for each invented company (#1317): its pages, and others'. */
/**
 * The companies the company register lists (their SIRENs invented): the web search « title + company » goes only under a
 * name it lists as a company (#1317, ADR-0007). Every other name is unknown to it.
 */
export const REGISTERED_COMPANIES: Record<string, string> = {
  "Exemple Robotique": "904123452",
  "Exemple Introuvable": "904678919",
};

/** The register's answer to `query`: the company it lists by that name, if any (a sole trader's is the caller's). */
export const registeredCompanies = (query: string) => {
  const siren = REGISTERED_COMPANIES[query];
  return siren ? [{ siren, name: query, active: true, financials: [], executiveRoles: [] }] : [];
};

export const WEB_SEARCH_RESULTS: Record<string, string[]> = {
  "Exemple Robotique": ["https://www.annonces-fictives.test/emplois/9001-ingenieur-automaticien", "https://www.exemple-robotique.test/carrieres/offres/201-ingenieur-automaticien"],
  // A company whose site no result shows.
  "Exemple Introuvable": ["https://www.annonces-fictives.test/emplois/9001-ingenieur-automaticien"],
};

/**
 * A pretend Internet answering `pages` by URL ("down": a network failure), robots.txt allowing everything unless `pages`
 * gives it, and the URLs asked: `fetched` without the robots.txt, `requested` every request that left, robots.txt included.
 */
export function fakeWeb(pages: FakePages) {
  const fetched: string[] = [];
  const requested: string[] = [];
  const fetch = async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    requested.push(url);
    const robots = pages[url];
    if (url.endsWith("/robots.txt")) return new Response(robots && robots !== "down" ? robots.body : "User-agent: *\nAllow: /\n", { headers: { "content-type": "text/plain" } });
    fetched.push(url);
    const page = pages[url];
    if (page === "down") throw new TypeError("fetch failed");
    return page ? new Response(page.body || null, { status: page.status ?? 200, headers: page.headers ?? { "content-type": "text/html" } }) : new Response("introuvable", { status: 404 });
  };
  return { fetch: fetch as typeof globalThis.fetch, fetched, requested };
}

/** A job as Fantastic.jobs' `active-ats` answers it (#1318): at its ATS page, its organisation's name and URL, its place in full. */
export const fantasticJob = (job: { id: number; title: string; organization: string; place: string; postedAt: Date; organizationUrl?: string }) => ({
  id: String(job.id),
  title: job.title,
  organization: job.organization,
  ...(job.organizationUrl ? { organization_url: job.organizationUrl } : {}),
  url: `https://jobs.ats-fictif.test/${job.organization.toLowerCase().replace(/[^a-z]+/g, "-")}/${job.id}`,
  date_posted: job.postedAt.toISOString().replace(/\.\d{3}Z$/, ""),
  locations_normalized: [job.place],
  description_text: `${job.title} chez ${job.organization}, à ${job.place}. Vous rejoignez une équipe de 12 personnes.`,
});

/**
 * A pretend Fantastic.jobs answering every `active-ats` search with `jobs()` (or a `status`), its quota headers stating
 * `jobsRemaining` when given; and the searches asked, as URLs.
 */
export function fakeFantasticJobs(answer: { jobs: () => unknown[]; status?: () => number; jobsRemaining?: () => number | undefined }) {
  const asked: URL[] = [];
  const fetch = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    asked.push(url);
    const status = answer.status?.() ?? 200;
    const jobs = status === 200 ? answer.jobs() : [];
    const remaining = answer.jobsRemaining?.();
    const headers: Record<string, string> = { "content-type": "application/json", "x-api-jobs-this-request": String(jobs.length) };
    if (remaining !== undefined) headers["x-api-jobs-remaining"] = String(remaining);
    return new Response(status === 200 ? JSON.stringify(jobs) : JSON.stringify({ message: "refused" }), { status, headers });
  };
  return { fetch: fetch as typeof globalThis.fetch, asked };
}
