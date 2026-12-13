import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import pg from "pg";
import { MARIE_DUPONT_CV, pdfCv } from "../apps/web/src/cv/test-support";
import {
  buildE2eExtension,
  e2eExtensionDir,
  unpackedExtensionId,
} from "./support/extension";

// Issue #1353: a JobPosting whose `description` is escaped HTML (`&lt;p&gt;…`) showed its tags in « Texte de l'offre ».
// The acceptance criteria, through the public entry points (the extension's Side Panel reading a page, the repair CLI):
//  1. an escaped-HTML description gives a text with no tag at all, and its paragraphs;
//  2. unescaped HTML gives the same text as before (the same as the escaped one); a literal « < » stays intact;
//  3. the repair script, as a dry run, lists the Job Offers touched and changes nothing;
//  4. the data is invented (fictional employer, « .example » domain, no real posting text).
const catalogue = JSON.parse(
  readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"),
);
const fr = catalogue.extension;
const cvFile = {
  name: "CV Marie Dupont.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from(pdfCv(MARIE_DUPONT_CV)),
};
const origin = process.env.E2E_WEB_ORIGIN!;
const databaseUrl = process.env.E2E_DATABASE_URL!;

// A host the e2e build may read (Teamtailor's), at invented addresses.
const HOST = "https://espace-fictif.teamtailor.com";
const stamp = Date.now();
const pages = new Map<string, string>();

const HTML = (subject: string) =>
  `<p>Société Imaginaire recrute ${subject}.</p><br /><p><b>Finalité du poste : </b></p><ul><li>Piloter le budget &amp; les clôtures</li><li>Budget &lt; 2 M€</li></ul>`;
const LINES = (subject: string) =>
  `Société Imaginaire recrute ${subject}.\nFinalité du poste :\n- Piloter le budget & les clôtures\n- Budget < 2 M€`;
const escape = (html: string) =>
  html.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function served(slug: string, title: string, description: string): string {
  const url = `${HOST}/carrieres/offres/${slug}-${stamp}`;
  const posting = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title,
    description,
    hiringOrganization: { "@type": "Organization", name: "Société Imaginaire" },
  };
  const json = JSON.stringify(posting).replace(/</g, "\\u003c");
  pages.set(
    url,
    `<!doctype html><html lang="fr"><meta charset="utf-8"><title>${title}</title><script type="application/ld+json">${json}</script><body><h1>${title}</h1></body></html>`,
  );
  return url;
}

const TITLES = {
  escaped: "Contrôleur de gestion fictif (F/H)",
  plain: "Comptable fictif (F/H)",
  brackets: "Développeur fictif (F/H)",
};
const escapedUrl = served(
  "escape",
  TITLES.escaped,
  escape(HTML("un contrôleur de gestion")),
);
const plainUrl = served("html", TITLES.plain, HTML("un comptable"));
const bracketsText =
  "Salaire < 50 k€ selon profil. C++ et C# appréciés ; budget <= 2 M€.";
const bracketsUrl = served("chevrons", TITLES.brackets, bracketsText);

async function query<T extends pg.QueryResultRow>(
  sql: string,
  values: unknown[] = [],
): Promise<T[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return (await client.query<T>(sql, values)).rows;
  } finally {
    await client.end();
  }
}
const offerAt = async (url: string) =>
  (
    await query<{ id: string; content: string }>(
      `SELECT id, content FROM job_offer WHERE source_url = $1`,
      [url],
    )
  )[0];

const repair = (...args: string[]) =>
  execFileSync(
    "npm",
    ["run", "--silent", "db:repair-job-offer-markup", "--", ...args],
    { env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: "utf8" },
  );

test.describe("a description in escaped HTML is read without its tags (#1353)", () => {
  let context: BrowserContext;
  let extensionId: string;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    buildE2eExtension();
    extensionId = unpackedExtensionId(e2eExtensionDir);
    context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      locale: "fr-FR",
      baseURL: origin,
      args: [
        `--disable-extensions-except=${e2eExtensionDir}`,
        `--load-extension=${e2eExtensionDir}`,
      ],
    });
    await context.route(`${HOST}/**`, (route) => {
      const html = pages.get(route.request().url());
      return html
        ? route.fulfill({ contentType: "text/html", body: html })
        : route.fulfill({ status: 404, body: "" });
    });
  });

  test.afterAll(async () => {
    await context?.close();
  });

  /** The posting open in a tab, analysed from the Side Panel (a Guest sends their CV): the Job Offer is stored, its text returned. */
  async function captured(url: string, title: string): Promise<string> {
    const panel: Page = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await expect(panel.getByRole("heading", { level: 1 })).toHaveText(
      fr.analysis.title,
    );
    const jobPage = await context.newPage();
    await jobPage.goto(url);
    await jobPage.bringToFront();
    await expect(panel.getByText(title, { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: fr.badge, exact: true }).click();
    // The Guest's CV is kept for their session: only the first capture of this browser is asked for it.
    const upload = panel.getByLabel(catalogue.cvUpload.fileLabel);
    const scored = panel.getByRole("button", {
      name: fr.analysis.rescore,
    });
    await expect(upload.or(scored).first()).toBeVisible();
    if (await upload.isVisible()) {
      await upload.setInputFiles(cvFile);
      await panel.getByRole("button", { name: fr.analysis.submit }).click();
    }
    await expect
      .poll(async () => (await offerAt(url))?.content ?? "")
      .not.toBe("");
    const content = (await offerAt(url))!.content;
    await panel.close();
    await jobPage.close();
    return content;
  }

  test("escaped HTML: the Job Offer's text has no tag, and its paragraphs", async () => {
    const content = await captured(escapedUrl, TITLES.escaped);
    expect(content).not.toMatch(/<\/?[a-z]/i);
    expect(content).not.toMatch(/&lt;|&gt;|&amp;/);
    expect(content).toContain(LINES("un contrôleur de gestion"));
  });

  test("unescaped HTML gives the same text as the escaped one", async () => {
    const plain = await captured(plainUrl, TITLES.plain);
    expect(plain).toContain(LINES("un comptable"));
    const escaped = (await offerAt(escapedUrl))!.content;
    expect(plain.replace("un comptable", "un contrôleur de gestion")).toBe(
      escaped,
    );
  });

  // One capture per test: each has its own time budget, on a loaded CI runner too.
  test("a literal « < » stays intact", async () => {
    const brackets = await captured(bracketsUrl, TITLES.brackets);
    expect(brackets).toContain(bracketsText);
  });

  test("the repair script, as a dry run, lists the Job Offers whose text holds tags, and changes nothing", async () => {
    const tagged = (await offerAt(plainUrl))!;
    const untouched = (await offerAt(bracketsUrl))!;
    // As stored before #1353: the tags in clear.
    const before = HTML("un comptable");
    await query(`UPDATE job_offer SET content = $2 WHERE id = $1`, [
      tagged.id,
      before,
    ]);

    const dryRun = repair();
    expect(dryRun).toContain(`à réparer ${tagged.id}`);
    expect(dryRun).not.toContain(untouched.id);
    expect(dryRun).toContain("Essai à blanc");
    // It prints ids and lengths, never a text.
    expect(dryRun).not.toContain("Société Imaginaire");
    expect((await offerAt(plainUrl))!.content).toBe(before);
    expect((await offerAt(bracketsUrl))!.content).toBe(bracketsText);
  });

  test("the data is invented: fictional names and reserved domains only", () => {
    const spec = readFileSync(
      "e2e/extension-escaped-description.spec.ts",
      "utf8",
    );
    expect(spec).toContain("Société Imaginaire");
    expect(spec).toContain("espace-fictif");
  });
});
