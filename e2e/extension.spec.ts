import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import path from "node:path";
import { API_VERSION, API_VERSION_HEADER } from "@jobhub/shared";
import type { OfferBoxResponse } from "@jobhub/shared/reads";
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";
import { EXTENSION_VERSION, UPDATE_STORAGE_KEY } from "../apps/extension/src/extension-update";
import { MARIE_DUPONT_CV, pdfCv } from "../apps/web/src/cv/test-support";
import { catalogueStrings, renderedTexts } from "./support/accessibility";
import { signInWithMagicLink } from "./support/candidate";
import { buildE2eExtension, e2eExtensionDir, unpackedExtensionId as idOf, watchSidePanel } from "./support/extension";
import { newAddress } from "./support/mailbox";
import { subscribe } from "./support/plan";

const extensionDir = path.resolve("apps/extension/.output/chrome-mv3");
const frCatalogue = JSON.parse(readFileSync("packages/shared/src/i18n/locales/fr.json", "utf8"));

const unpackedExtensionId = (dir: string) => idOf(realpathSync(dir));

test.describe("browser extension", () => {
  let context: BrowserContext;

  test.beforeAll(async () => {
    test.skip(!existsSync(extensionDir), "Build the extension first: npm run build -w @jobhub/extension");
    context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      locale: "en-US",
      args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
    });
    // This is the public listing's build, tied to Production (#563): CI never calls jobbbox.ai, it finds it unreachable.
    await context.route("https://jobbbox.ai/**", (route) => route.abort());
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test("is a Chrome MV3 extension whose default locale is French", () => {
    const manifest = JSON.parse(readFileSync(path.join(extensionDir, "manifest.json"), "utf8"));
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.default_locale).toBe("fr");
    expect(manifest.name).toBe("__MSG_extName__");
    const fr = JSON.parse(readFileSync(path.join(extensionDir, "_locales/fr/messages.json"), "utf8"));
    expect(fr.extName.message).toBe("Jobbbox");
    expect(fr.extDescription.message).toMatch(/offre d'emploi/);
  });

  // `npm run build` makes the public listing's build (#563): tied to Production, with the Extension Version and its icon.
  test("is the public listing's build: tied to jobbbox.ai, at the Extension Version, with its icon", () => {
    const manifest = JSON.parse(readFileSync(path.join(extensionDir, "manifest.json"), "utf8"));
    const extensionVersion = JSON.parse(readFileSync("apps/extension/package.json", "utf8")).version;
    expect(manifest.version).toBe(extensionVersion);
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.host_permissions[0]).toBe("https://jobbbox.ai/*");
    expect(manifest.icons["128"]).toBe("icon/128.png");
    expect(existsSync(path.join(extensionDir, "icon/128.png"))).toBe(true);
  });

  test("loads in Chrome under its name and Extension Version", async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${unpackedExtensionId(extensionDir)}/sidepanel.html`);
    const manifest = await page.evaluate(() => (globalThis as unknown as { chrome: { runtime: { getManifest(): { name: string; version: string } } } }).chrome.runtime.getManifest());
    expect(manifest.version).toBe(JSON.parse(readFileSync("apps/extension/package.json", "utf8")).version);
    expect(await page.evaluate(() => (globalThis as unknown as { chrome: { i18n: { getMessage(name: string): string } } }).chrome.i18n.getMessage("extName"))).toBe("Jobbbox");
  });

  test("declares the Side Panel and no popup (ADR-0054)", () => {
    const manifest = JSON.parse(readFileSync(path.join(extensionDir, "manifest.json"), "utf8"));
    expect(manifest.side_panel).toEqual({ default_path: "sidepanel.html" });
    expect(manifest.permissions).toContain("sidePanel");
    // The toolbar icon has no popup: it opens the Side Panel.
    expect(manifest.action).not.toHaveProperty("default_popup");
    expect(JSON.stringify(manifest)).not.toContain("popup");
    expect(existsSync(path.join(extensionDir, "popup.html"))).toBe(false);
    expect(existsSync(path.join(extensionDir, "analyse.html"))).toBe(false);
  });

  test("loads in Chrome and its Side Panel speaks French from the shared catalogue", async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${unpackedExtensionId(extensionDir)}/sidepanel.html`);
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page).toHaveTitle(`${frCatalogue.extension.analysis.title} – Jobbbox`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(frCatalogue.extension.analysis.title);
    await expect(page.getByText("Capturez une offre d'emploi depuis la page que vous consultez.")).toBeVisible();

    const allowed = new Set(catalogueStrings(frCatalogue));
    const texts = await renderedTexts(page);
    expect(texts.map((t) => t.text).filter((text) => !allowed.has(text))).toEqual([]);
  });

  test("the Side Panel uses the shared design tokens and meets the ADR-0009 floor", async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${unpackedExtensionId(extensionDir)}/sidepanel.html`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe("16px");
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
    for (const t of await renderedTexts(page)) {
      expect.soft(t.fontSizePx, `font size of "${t.text}"`).toBeGreaterThanOrEqual(16);
      expect.soft(t.contrast, `contrast of "${t.text}"`).toBeGreaterThanOrEqual(4.5);
    }

    // The shared stylesheet honours the text-size setting here too.
    await page.evaluate(() => (document.documentElement.dataset.textSize = "xlarge"));
    expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe("18px");
  });

  test("the Side Panel's foot leads to the web app in the browser's English, under /en (#550)", async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${unpackedExtensionId(extensionDir)}/sidepanel.html`);
    const foot = page.getByRole("navigation", { name: frCatalogue.extension.links.label });
    await expect(foot.getByRole("link")).toHaveCount(3);
    // The web app this build talks to, whichever it is: the paths and the new tab are what the browser's language decides.
    const links = await foot.getByRole("link").evaluateAll((all) => all.map((link) => [new URL(link.getAttribute("href")!).pathname, link.getAttribute("target")]));
    expect(links).toEqual([
      ["/en/aide/extension", "_blank"],
      ["/en/legal/confidentialite", "_blank"],
      ["/en/legal/cgu", "_blank"],
    ]);
    // So does « J'ai déjà un compte · Se connecter » (#570): the sign-in page, and the account it creates, in English.
    const signIn = page.getByRole("link", { name: frCatalogue.extension.analysis.signIn });
    expect(new URL((await signIn.getAttribute("href"))!).pathname).toBe("/en/connexion");
  });

  test("the Side Panel follows the device's dark theme (#473), at AA, and switches with it", async () => {
    const page = await context.newPage();
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(`chrome-extension://${unpackedExtensionId(extensionDir)}/sidepanel.html`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(18, 18, 25)");
    for (const t of await renderedTexts(page)) {
      expect.soft(t.contrast, `contrast of "${t.text}" (${t.color} on ${t.background})`).toBeGreaterThanOrEqual(4.5);
    }

    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
  });
});

// Issue #2: the extension shares the Candidate's web-app session (needed by
// Guest conversion). Built against the e2e web server, whose EXTENSION_ORIGINS
// trusts exactly this build (see playwright.config.ts).
test.describe("browser extension shares the web app session", () => {
  const origin = process.env.E2E_WEB_ORIGIN!;
  const en = JSON.parse(readFileSync("packages/shared/src/i18n/locales/en.json", "utf8"));
  let context: BrowserContext;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    buildE2eExtension();
    context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      locale: "en-US",
      baseURL: origin,
      args: [`--disable-extensions-except=${e2eExtensionDir}`, `--load-extension=${e2eExtensionDir}`],
    });
  });

  test.afterAll(async () => {
    await context?.close();
  });

  /** The Side Panel's page, opened in a tab: Playwright cannot drive the browser's Side Panel itself. */
  async function openPanel(): Promise<Page> {
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${unpackedExtensionId(e2eExtensionDir)}/sidepanel.html`);
    await expect(panel.getByRole("heading", { level: 1 })).toBeVisible();
    return panel;
  }

  test("is a Guest, and points to the web sign-in page, while nobody is signed in", async () => {
    const panel = await openPanel();
    await expect(panel.getByText(frCatalogue.extension.guest, { exact: true })).toBeVisible();
    // In the browser's language (#570): this browser speaks English.
    await expect(panel.getByRole("link", { name: frCatalogue.extension.analysis.signIn })).toHaveAttribute(
      "href",
      `${origin}/en/connexion`,
    );
  });

  test("knows the Candidate signed in on the web app, speaks their language, and may act for them", async () => {
    const email = newAddress("extension");
    const web = await context.newPage();
    await signInWithMagicLink(web, email);

    let panel = await openPanel();
    await expect(panel.getByText(frCatalogue.extension.guest, { exact: true })).toHaveCount(0);
    await expect(panel.getByText(frCatalogue.extension.signedInAs.replace("{{email}}", email))).toBeVisible();
    await expect(panel.getByRole("link", { name: frCatalogue.extension.account })).toHaveAttribute(
      "href",
      `${origin}/compte`,
    );

    // The Interface Language is in Mon compte's Preferences Section (ADR-0024).
    await web.goto("/compte/preferences");
    await web.getByLabel(frCatalogue.account.interfaceLanguage).selectOption("en");
    await expect(web.locator("html")).toHaveAttribute("lang", "en");
    panel = await openPanel();
    await expect(panel.locator("html")).toHaveAttribute("lang", "en");
    await expect(panel.getByText(en.extension.signedInAs.replace("{{email}}", email))).toBeVisible();
    await expect(panel.getByRole("link", { name: en.extension.account })).toBeVisible();

    // The extension is a trusted origin: it may act for the Candidate (here, sign out).
    const status = await panel.evaluate(async (webOrigin) => {
      const response = await fetch(`${webOrigin}/api/auth/sign-out`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      return response.status;
    }, origin);
    expect(status).toBe(200);
    await web.goto("/compte");
    await expect(web).toHaveURL(/\/connexion(\?|$)/);
    panel = await openPanel();
    await expect(panel.getByText(frCatalogue.extension.guest, { exact: true })).toBeVisible();
  });
});

// Issue #10: a Guest captures a job page in their own browser and gets a Match Score.
test.describe("Guest Capture and Match Score", () => {
  const origin = process.env.E2E_WEB_ORIGIN!;
  const fr = frCatalogue.extension;
  const posting = {
    "@context": "https://schema.org/",
    "@type": "JobPosting",
    title: "Directeur administratif et financier H/F",
    description: "<p>Rattaché au DG, vous pilotez la finance du groupe.</p><p>15 ans d'expérience minimum.</p>",
    datePosted: "2026-09-30",
    hiringOrganization: { "@type": "Organization", name: "Groupe Seb" },
    jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Lyon" } },
    skills: "IFRS, Consolidation, Power BI",
    baseSalary: { "@type": "MonetaryAmount", currency: "EUR", value: { "@type": "QuantitativeValue", minValue: 90000, maxValue: 110000, unitText: "YEAR" } },
  };
  // Pages in French: they declare their encoding, or the browser reads their accents as latin-1.
  const jobPageHtml = (jsonLd: object | null, heading = "Directeur administratif et financier H/F") => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${heading} – Groupe Seb</title>
    ${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : ""}</head>
    <body><main><h1>${heading}</h1><p>Rattaché au DG, vous pilotez la finance du groupe.</p></main></body></html>`;
  // Postings on other major job boards and career sites (ATS), recognised by their address alone (no JSON-LD).
  const boardPages: Record<string, string> = {
    "https://www.linkedin.com/jobs/view/4012345678/": "LinkedIn",
    "https://fr.indeed.com/viewjob?jk=8f2c1a9b7e6d5c4b": "Indeed",
    "https://www.apec.fr/candidat/recherche-emploi.html/emploi/detail-offre/176543210W": "Apec",
    "https://candidat.francetravail.fr/offres/recherche/detail/190ABCD": "France Travail",
    "https://jobs.lever.co/doctolib/3f1d2c4b-5a6e-4f70-8a9b-0c1d2e3f4a5b": "Lever",
    "https://boards.greenhouse.io/alan/jobs/4567890": "Greenhouse",
    "https://seb.teamtailor.com/jobs/3456789-controleur-de-gestion": "Teamtailor",
    "https://groupeseb.wd3.myworkdayjobs.com/fr-FR/careers/job/Lyon/DAF_R-12345": "Workday",
  };
  const boardPageHtml = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Contrôleur de gestion H/F</title></head>
    <body><main><h1>Contrôleur de gestion H/F</h1><p>Vous rejoignez la direction financière à Lyon.</p></main></body></html>`;
  const careerPosting = {
    ...posting,
    title: "Responsable consolidation H/F",
    description: "<p>Vous pilotez la consolidation IFRS du groupe, à Lyon.</p>",
    hiringOrganization: { "@type": "Organization", name: "Groupe Seb" },
  };
  const careerSitePort = Number(process.env.E2E_WEB_PORT) + 100;
  const careerSiteUrl = `http://127.0.0.1:${careerSitePort}/carrieres/responsable-consolidation-lyon`;
  // Not a posting address Jobbbox knows: the page is detected by its schema.org JobPosting.
  const careerPageUrl = "https://groupeseb.teamtailor.com/fr/carrieres/responsable-consolidation-lyon";
  const careerSiteVisits: IncomingMessage[] = [];
  let careerSite: Server;
  let sidePanel: Awaited<ReturnType<typeof watchSidePanel>>;
  const postingUrl = "https://www.welcometothejungle.com/fr/companies/seb/jobs/daf-lyon";
  // A posting's address whose page has nothing to read yet (a single-page app still loading).
  const emptyPostingUrl = "https://www.welcometothejungle.com/fr/companies/seb/jobs/empty";
  const articleUrl = "https://www.welcometothejungle.com/fr/articles/bien-negocier-son-salaire";
  // LinkedIn's search view, invented: the results, the posting open in the detail pane, and a hidden reCAPTCHA frame whose
  // page, never laid out, reads as the text of its long script (2026-11-27). Served locally: LinkedIn is never fetched.
  const linkedInSearchUrl = "https://www.linkedin.com/jobs/search/?currentJobId=4100000001&keywords=operations";
  const linkedInCaptchaUrl = "https://www.linkedin.com/e2e-fixture/recaptcha/anchor";
  const linkedInResults = Array.from({ length: 10 }, (_, i) => `<li><a href="/jobs/view/41000000${10 + i}/">Poste fictif ${i}</a> · Entreprise fictive ${i}</li>`).join("");
  const linkedInSearchHtml = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>(3) Responsable des opérations solutions | Société Fictive | LinkedIn</title></head><body>
    <header><nav><a href="/feed/">Accueil</a></nav></header>
    <main id="main" class="scaffold-layout__main">
      <div class="scaffold-layout__list"><ul>${linkedInResults}</ul></div>
      <div class="scaffold-layout__detail jobs-search__job-details"><div class="jobs-search__job-details--container">
        <div><a href="/company/fictive/">Société Fictive</a></div>
        <div class="job-details-jobs-unified-top-card__job-title"><h1><a href="/jobs/view/4100000001/">Responsable des opérations solutions</a></h1></div>
        <div>Lyon (Hybride)</div><button>Enregistrer</button><button>Postuler</button>
        <div id="job-details"><h2>À propos de l'offre d'emploi</h2><p>Vous structurez les opérations de l'équipe solutions et pilotez ses outils.</p></div>
      </div></div>
    </main>
    <iframe src="${linkedInCaptchaUrl}" style="display: none"></iframe>
  </body></html>`;
  const linkedInCaptchaHtml = `<!doctype html><html><head><meta charset="utf-8"><title>reCAPTCHA</title></head><body><div>Je ne suis pas un robot</div><script>window.fixture = "${"x".repeat(40_000)}";</script></body></html>`;
  const cvFile = { name: "CV Marie Dupont.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdfCv(MARIE_DUPONT_CV)) };
  let context: BrowserContext;

  test.beforeAll(async () => {
    test.setTimeout(180_000);
    buildE2eExtension();
    context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      locale: "fr-FR",
      baseURL: origin,
      args: [`--disable-extensions-except=${e2eExtensionDir}`, `--load-extension=${e2eExtensionDir}`],
    });
    // The job board, served locally: the page is read in this browser, never fetched by Jobbbox (ADR-0002).
    await context.route(postingUrl, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: jobPageHtml(posting) }));
    await context.route(articleUrl, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: jobPageHtml(null) }));
    await context.route(emptyPostingUrl, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><html><head></head><body></body></html>" }));
    await context.route(linkedInSearchUrl, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: linkedInSearchHtml }));
    await context.route(linkedInCaptchaUrl, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: linkedInCaptchaHtml }));
    for (const url of Object.keys(boardPages)) {
      await context.route(url, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: boardPageHtml }));
    }
    // An employer's career site: a real HTTP server, which notes who reads it, behind the site's public address.
    careerSite = createServer((request, response) => {
      careerSiteVisits.push(request);
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(jobPageHtml(careerPosting, careerPosting.title));
    });
    await new Promise<void>((resolve) => careerSite.listen(careerSitePort, "127.0.0.1", resolve));
    await context.route(careerPageUrl, async (route) => route.fulfill({ response: await route.fetch({ url: careerSiteUrl }) }));
    sidePanel = await watchSidePanel(context, extensionId());
  });

  test.afterAll(async () => {
    await context?.close();
    await new Promise((resolve) => careerSite?.close(resolve));
  });

  // The browser is shared: an analysis page an earlier test left open reloads when the session it watches changes
  // (another Candidate signing in) and scores the session's Job Offer, which a test counting Match Scores would see.
  test.beforeEach(async () => {
    for (const page of context.pages()) await page.close();
  });

  const extensionId = () => unpackedExtensionId(e2eExtensionDir);
  type SessionStorage = { get(key: string): Promise<Record<string, { cv: { fullName: string }; jobOffer: { id: string }; expiresAt: number }>> };
  const guestSession = (page: Page) =>
    page.evaluate(() => (globalThis as unknown as { chrome: { storage: { session: SessionStorage } } }).chrome.storage.session.get("guestSession"));

  // The Side Panel (ADR-0054). Playwright cannot drive the browser's Side Panel itself: the extension's service worker
  // tells whether it is open, and the panel's page is driven in a tab, the same page reading the same Guest session.
  type SidePanelBrowser = {
    runtime: { getContexts(filter: { contextTypes: string[] }): Promise<unknown[]> };
    sidePanel: { getPanelBehavior(): Promise<{ openPanelOnActionClick?: boolean }>; close(options: { windowId: number } | { tabId: number }): Promise<void> };
    windows: { getAll(options: { populate: true }): Promise<{ id: number; tabs?: { id: number }[] }[]> };
    storage: { session: SessionStorage };
  };
  const serviceWorker = async () => {
    const ours = (worker: Worker) => worker.url().startsWith(`chrome-extension://${extensionId()}/`);
    return context.serviceWorkers().find(ours) ?? context.waitForEvent("serviceworker", ours);
  };
  /** How many Side Panels the browser shows. */
  const openSidePanels = async () =>
    (await serviceWorker()).evaluate(async () => {
      const { runtime } = (globalThis as unknown as { chrome: SidePanelBrowser }).chrome;
      return (await runtime.getContexts({ contextTypes: ["SIDE_PANEL"] })).length;
    });
  /** Closes the browser's Side Panel, so only its page in a tab acts (on a sign-up, say). */
  const closeSidePanels = async () => {
    await (await serviceWorker()).evaluate(async () => {
      const { sidePanel, windows } = (globalThis as unknown as { chrome: SidePanelBrowser }).chrome;
      // Opened for the badge's tab, it is closed for that tab; the toolbar icon's, for the window.
      for (const { id, tabs } of await windows.getAll({ populate: true })) {
        await sidePanel.close({ windowId: id }).catch(() => {});
        for (const tab of tabs ?? []) await sidePanel.close({ tabId: tab.id }).catch(() => {});
      }
    });
    await expect.poll(openSidePanels).toBe(0);
  };
  /** The Guest session as stored, read by the service worker, which forgets nothing on reading it. */
  const storedGuestSession = async () =>
    (await serviceWorker()).evaluate(() => (globalThis as unknown as { chrome: SidePanelBrowser }).chrome.storage.session.get("guestSession"));
  /** The Side Panel's page, in a tab. */
  const openPanel = async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId()}/sidepanel.html`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(fr.analysis.title);
    return page;
  };
  /**
   * The posting's badge opens the browser's Side Panel beside it; its page is then driven in a tab. The Side Panel
   * acts on opening (a signed-in Candidate's Job Offer is scored at once): it is closed once it has done so, so
   * nothing it asks for is cut short, and what it asked for is counted with the rest (`countScoreRequests`).
   */
  const panelFromBadge = async (jobPage: Page) => {
    sidePanel.expectOpening();
    await jobPage.getByRole("button", { name: fr.badgeLabel }).click();
    await expect.poll(openSidePanels).toBe(1);
    await expect.poll(() => sidePanel.settled(), { timeout: 30_000 }).toBe(true);
    await closeSidePanels();
    return openPanel();
  };
  /** Whether a text comes from the catalogue, its {{placeholders}} filled. */
  const fromCatalogue = (text: string) =>
    catalogueStrings(frCatalogue).some((entry) =>
      new RegExp(`^${entry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\\\{\w+\\\}\\\}/g, ".+")}$`).test(text),
    );

  test("is one MV3 build for Chrome and Edge, asking only for what Capture needs", () => {
    const manifest = JSON.parse(readFileSync(path.join(e2eExtensionDir, "manifest.json"), "utf8"));
    expect(manifest.manifest_version).toBe(3);
    // Edge rejects store-specific keys and "Chrome" in the name or description.
    expect(manifest).not.toHaveProperty("update_url");
    const messages = readFileSync(path.join(e2eExtensionDir, "_locales/fr/messages.json"), "utf8");
    expect(messages).not.toMatch(/chrome/i);
    expect(manifest.permissions.sort()).toEqual(["activeTab", "alarms", "scripting", "sidePanel", "storage"]);
    expect(manifest.content_scripts[0].matches).toContain("https://www.welcometothejungle.com/*");
    // The web app, for its session cookie, and the Job Sites the badge already matches, so Capture may read a
    // job site's iframe in another site's page (gestmax.fr, #187): nothing beyond them.
    expect([...manifest.host_permissions].sort()).toEqual([`${origin}/*`, ...manifest.content_scripts[0].matches].sort());
    for (const pattern of manifest.content_scripts[0].matches) expect(pattern).toMatch(/^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\/\*$/);
    expect(manifest.content_scripts[0].all_frames).toBe(true);
    expect(JSON.stringify(manifest)).not.toContain("<all_urls>");
    // Every other site only if the person opts in, from the Side Panel; the badge's script is then registered from the build.
    expect(manifest.optional_host_permissions).toEqual(["https://*/*"]);
    expect(manifest.content_scripts[0].js).toEqual(["content-scripts/job-page.js"]);
  });

  test("offers, unticked, to detect postings on every site, an employer's own career site included", async () => {
    const panel = await openPanel();
    const option = panel.getByRole("checkbox", { name: fr.allSites });
    await expect(option).not.toBeChecked();
    await expect(option).toHaveAccessibleDescription(fr.allSitesHint);
  });

  test("opens the Side Panel from the toolbar icon, which has no popup (ADR-0054)", async () => {
    const manifest = JSON.parse(readFileSync(path.join(e2eExtensionDir, "manifest.json"), "utf8"));
    expect(manifest.side_panel).toEqual({ default_path: "sidepanel.html" });
    expect(manifest.action).not.toHaveProperty("default_popup");
    // Chrome and Edge open the panel on the toolbar icon's click once the extension asks them to.
    const behavior = await (await serviceWorker()).evaluate(() => (globalThis as unknown as { chrome: SidePanelBrowser }).chrome.sidePanel.getPanelBehavior());
    expect(behavior).toEqual({ openPanelOnActionClick: true });
  });

  test("shows the badge on a job posting, which opens the Side Panel, captures it, and scores the Guest's CV, keeping it in the browser only", async () => {
    const jobPage = await context.newPage();
    await jobPage.goto(postingUrl);
    const badge = jobPage.getByRole("button", { name: fr.badgeLabel });
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText(fr.badge);

    // The badge opens the browser's Side Panel beside the posting, the page itself staying where it is.
    const pages = context.pages().length;
    const analysis = await panelFromBadge(jobPage);
    expect(context.pages()).toHaveLength(pages + 1);
    await expect(analysis.getByText(fr.guest, { exact: true })).toBeVisible();
    await expect(analysis.getByText("Directeur administratif et financier H/F")).toBeVisible();
    await expect(analysis.getByText(fr.analysis.guestNotice)).toBeVisible();
    await expect(analysis.getByRole("link", { name: fr.analysis.signIn })).toHaveAttribute("href", `${origin}/connexion`);

    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(/^Match Score : \d+ \/ 100$/)).toBeVisible();
    // Then: another CV, the Match Score's detail, when the Guest's data goes, and the footer's two ways out.
    await expect(analysis.getByRole("button", { name: fr.analysis.changeCv })).toBeVisible();
    await expect(analysis.getByText(fr.analysis.breakdownTitle)).toBeVisible();
    await expect(analysis.getByText(/^Vos données seront effacées au plus tard le /)).toBeVisible();
    await expect(analysis.getByRole("link", { name: fr.analysis.signUp })).toBeVisible();
    await expect(analysis.getByRole("button", { name: fr.analysis.forget })).toBeVisible();
    await expect(analysis.getByText(fr.analysis.covered.replace("{{skills}}", "IFRS, Consolidation"))).toBeVisible();
    await expect(analysis.getByText(fr.analysis.missing.replace("{{skills}}", "Power BI"))).toBeVisible();
    // The offer states its salary: the Guest, who gave no minimum, is told so, not that the offer is silent.
    const salary = analysis.getByRole("listitem").filter({ hasText: fr.analysis.criteria.salary });
    await expect(salary).toContainText(fr.analysis.status.noPreference);
    await expect(salary).toContainText(/L'offre : 90\s000\s€ – 110\s000\s€ brut par an/);

    // ADR-0009 floor, and every text from the catalogue but the Job Offer's own.
    const texts = await renderedTexts(analysis);
    // The ring's number draws the Match Score the score line says; « GS », Groupe Seb's Monogram, its employer's logo (#1270).
    expect(texts.map((t) => t.text).filter((text) => !fromCatalogue(text) && !/Directeur|Groupe Seb|^GS$|^Lyon$|^·$|^\d+$/.test(text))).toEqual([]);
    for (const t of texts) {
      expect.soft(t.fontSizePx, `font size of "${t.text}"`).toBeGreaterThanOrEqual(16);
      expect.soft(t.contrast, `contrast of "${t.text}"`).toBeGreaterThanOrEqual(4.5);
    }

    // The Guest session lives in the browser's session storage, for 23 hours at most (ADR-0003).
    const { guestSession: stored } = await guestSession(analysis);
    expect(stored.cv.fullName).toBe("Marie Dupont");
    expect(stored.expiresAt - Date.now()).toBeLessThanOrEqual(24 * 3_600_000);
    expect(stored.expiresAt - Date.now()).toBeGreaterThan(22 * 3_600_000);
    // The Job Offer is stored once, for everyone, and found by its id.
    expect((await analysis.request.get(`${origin}/api/job-offers/${stored.jobOffer.id}`)).status()).toBe(200);

    // Reopening the page shows the same Match Score without computing it again (#51); a rescore computes it anew.
    const scoreRequests: string[] = [];
    analysis.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/match-score") scoreRequests.push(request.url());
    });
    const shown = await analysis.getByText(/^Match Score : \d+ \/ 100$/).textContent();
    await analysis.reload();
    await expect(analysis.getByText(/^Match Score : \d+ \/ 100$/)).toHaveText(shown!);
    expect(scoreRequests).toEqual([]);
    // A Guest's Match Scores use no Plan Quota: no confirmation, but the page says the rescore happened (#76).
    await analysis.getByRole("button", { name: fr.analysis.rescore }).click();
    await expect.poll(() => scoreRequests.length).toBe(1);
    await expect(analysis.getByText(/^Match Score : \d+ \/ 100$/)).toBeVisible();
    await expect(analysis.getByRole("status").filter({ hasText: /^Match Score recalculé à \d{2}:\d{2} : inchangé\.$/ })).toBeVisible();

    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
    expect(await guestSession(analysis)).toEqual({});
  });

  // Issue #51: a Match Score uses the Candidate's Plan Quota, so the extension scores once per Job Offer and CV.
  const scoreLine = /^Match Score : \d+ \/ 100$/;
  /** Every request any page of the context makes to /api/match-score, from now on, and what each sent. */
  const countScoreRequests = () => {
    const requests: string[] = [];
    const bodies: Record<string, unknown>[] = [];
    const listener = (request: { url(): string; postData(): string | null }) => {
      if (new URL(request.url()).pathname !== "/api/match-score") return;
      requests.push(request.url());
      bodies.push(JSON.parse(request.postData() ?? "{}"));
    };
    context.on("request", listener);
    // The browser's Side Panel, which Playwright does not see, is watched over CDP.
    const stopPanel = sidePanel.onRequest((request) => listener({ url: () => request.url, postData: () => request.postData ?? null }));
    return {
      requests,
      bodies,
      stop: () => {
        context.off("request", listener);
        stopPanel();
      },
    };
  };
  const reopenAnalysis = openPanel;
  const captureFromBadge = async (url: string) => {
    const jobPage = await context.newPage();
    await jobPage.goto(url);
    return panelFromBadge(jobPage);
  };
  const otherCvFile = {
    name: "CV Marie Dupont 2026.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(pdfCv(MARIE_DUPONT_CV.map((line) => (line.startsWith("Consolidation,") ? "Consolidation, IFRS, Power BI, SAP" : line)))),
  };

  test("a Guest's Match Score is kept for its Job Offer and CV: reopened without scoring again, scored anew for another CV or Job Offer (#51)", async () => {
    const analysis = await captureFromBadge(postingUrl);
    const scores = countScoreRequests();
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(scoreLine)).toBeVisible();
    await expect(analysis.getByText(fr.analysis.missing.replace("{{skills}}", "Power BI"))).toBeVisible();
    await expect.poll(() => scores.requests.length).toBe(1);
    const shown = await analysis.getByText(scoreLine).textContent();
    // The Guest's CV goes with the Search Criteria read from it (#75), as kept in the Guest session.
    const { guestSession: kept } = await guestSession(analysis);
    expect(scores.bodies[0]).toEqual({ jobOfferId: kept.jobOffer.id, cv: kept.cv, searchCriteria: kept.searchCriteria });
    expect(scores.bodies[0]).not.toHaveProperty("profileId");

    // Reloading, or opening the analysis page again, shows the same Match Score without asking for one.
    await analysis.reload();
    await expect(analysis.getByText(scoreLine)).toHaveText(shown!);
    const reopened = await reopenAnalysis();
    await expect(reopened.getByText(scoreLine)).toHaveText(shown!);
    await expect(reopened.getByText(fr.analysis.missing.replace("{{skills}}", "Power BI"))).toBeVisible();
    await reopened.close();
    expect(scores.requests).toHaveLength(1);

    // Another CV is scored anew, and that score is the one kept.
    await analysis.getByRole("button", { name: fr.analysis.changeCv }).click();
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(otherCvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(fr.analysis.covered.replace("{{skills}}", "IFRS, Consolidation, Power BI"))).toBeVisible();
    await expect.poll(() => scores.requests.length).toBe(2);
    await analysis.reload();
    await expect(analysis.getByText(fr.analysis.covered.replace("{{skills}}", "IFRS, Consolidation, Power BI"))).toBeVisible();
    expect(scores.requests).toHaveLength(2);

    // Another Job Offer captured is scored anew with the kept CV, then kept in turn.
    const other = await captureFromBadge(Object.keys(boardPages)[4]!);
    await expect(other.getByText(/^Contr.+leur de gestion H\/F$/)).toBeVisible();
    // A board page states nothing to compare, and its text gives nothing either: not computable, never 0 / 100 (#94).
    await expect(other.getByText(fr.analysis.scoreNotComputable, { exact: true })).toBeVisible();
    await expect(other.getByText(fr.analysis.notComputableNote)).toBeVisible();
    await expect.poll(() => scores.requests.length).toBe(3);
    await other.reload();
    await expect(other.getByText(fr.analysis.scoreNotComputable, { exact: true })).toBeVisible();
    await expect(other.getByText(/^Contr.+leur de gestion H\/F$/)).toBeVisible();
    expect(scores.requests).toHaveLength(3);

    // "Recalculer le Match Score" asks for one, whatever is kept.
    await other.getByRole("button", { name: fr.analysis.rescore }).click();
    await expect.poll(() => scores.requests.length).toBe(4);
    await expect(other.getByText(fr.analysis.scoreNotComputable, { exact: true })).toBeVisible();
    scores.stop();
    await other.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(other.getByText(fr.analysis.forgotten)).toBeVisible();
  });

  test("the kept Match Score is forgotten with the rest of the Guest session, by \"Oublier\" or at its end (#51)", async () => {
    const scores = countScoreRequests();
    // "Oublier": reopening the page shows no Match Score, and asks for none.
    let analysis = await captureFromBadge(postingUrl);
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(scoreLine)).toBeVisible();
    expect((await guestSession(analysis)).guestSession).toHaveProperty("matchScore");
    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
    expect(await guestSession(analysis)).toEqual({});
    let reopened = await reopenAnalysis();
    await expect(reopened.getByText(fr.analysis.noJobOffer)).toBeVisible();
    await expect(reopened.getByText(scoreLine)).toHaveCount(0);
    await reopened.close();
    await expect.poll(() => scores.requests.length).toBe(1);

    // The session's end (24 hours at most, ADR-0003) takes the kept Match Score with it.
    analysis = await captureFromBadge(postingUrl);
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(scoreLine)).toBeVisible();
    await expect.poll(() => scores.requests.length).toBe(2);
    await analysis.evaluate(async () => {
      type Storage = { get(key: string): Promise<Record<string, object>>; set(items: object): Promise<void> };
      const storage = (globalThis as unknown as { chrome: { storage: { session: Storage } } }).chrome.storage.session;
      const { guestSession } = await storage.get("guestSession");
      await storage.set({ guestSession: { ...guestSession, expiresAt: Date.now() - 1_000 } });
    });
    reopened = await reopenAnalysis();
    await expect(reopened.getByText(fr.analysis.noJobOffer)).toBeVisible();
    await expect(reopened.getByText(scoreLine)).toHaveCount(0);
    expect(await guestSession(reopened)).toEqual({});
    expect(scores.requests).toHaveLength(2);
    scores.stop();
  });

  test("a slow rescore uses one Match Score however often it is clicked, and \"Oublier\" meanwhile keeps nothing once it returns (#51)", async () => {
    const analysis = await captureFromBadge(postingUrl);
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(scoreLine)).toBeVisible();
    // /api/match-score answers 1.5 s late; `answered` counts the answers that reached the page.
    let answered = 0;
    await context.route("**/api/match-score", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue();
      answered += 1;
    });
    const scores = countScoreRequests();
    try {
      // A double-click on "Recalculer le Match Score" asks for one Match Score, not two.
      await analysis.getByRole("button", { name: fr.analysis.rescore }).dblclick();
      await expect(analysis.getByText(scoreLine)).toBeVisible();
      await expect.poll(() => answered).toBeGreaterThanOrEqual(1);
      await analysis.waitForTimeout(2_000);
      expect(scores.requests).toHaveLength(1);

      // "Oublier" while a Match Score is computed: once it comes back, the session stays forgotten (ADR-0003).
      await analysis.getByRole("button", { name: fr.analysis.rescore }).click();
      await expect(analysis.getByText(fr.analysis.scoring)).toBeVisible();
      await analysis.getByRole("button", { name: fr.analysis.forget }).click();
      await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
      await expect.poll(() => answered).toBe(2);
      await analysis.waitForTimeout(500);
      expect(await guestSession(analysis)).toEqual({});
      await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
      await expect(analysis.getByText(scoreLine)).toHaveCount(0);
    } finally {
      scores.stop();
      await context.unroute("**/api/match-score");
    }
  });

  test("a signed-in Free Candidate's new Job Offer is scored against their Profile, no CV asked; reopening uses no Match Score; past their Plan Quota, the Upgrade Prompt (#51, #75)", async () => {
    test.slow();
    const web = await context.newPage();
    await signInWithMagicLink(web, newAddress("extension-score-quota"));
    const masterCv = {
      fullName: "Marie Dupont", headline: "Directrice financière", email: "", phone: "", location: "Lyon", summary: "",
      experience: [], education: [], skills: ["IFRS"], languages: [],
    };
    const created = await web.request.post(`${origin}/api/profiles`, { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Directrice financière", locations: ["Lyon"] } } });
    expect(created.status(), await created.text()).toBe(201);
    const profileId = (await created.json()).id as string;
    const used = async () => {
      await web.goto("/abonnement");
      return web.locator("dl div").filter({ hasText: "Match Scores" }).locator("dd").textContent();
    };

    // A new Job Offer is scored against their Profile at once: no CV is asked for.
    const scores = countScoreRequests();
    const analysis = await captureFromBadge(postingUrl);
    await expect(analysis.getByText(fr.analysis.candidateNotice)).toBeVisible();
    await expect(analysis.getByText(scoreLine)).toBeVisible();
    await expect(analysis.getByLabel(fr.analysis.scoreProfileLabel)).toHaveValue(profileId);
    await expect(analysis.getByLabel(frCatalogue.cvUpload.fileLabel)).toHaveCount(0);
    expect(scores.bodies).toEqual([{ jobOfferId: expect.any(String), profileId }]);
    const shown = await analysis.getByText(scoreLine).textContent();
    expect(await used()).toBe("1 sur 1");

    // Reopening and reloading the page, again and again, shows the kept Match Score and uses none of the Plan Quota.
    for (let i = 0; i < 3; i++) {
      await analysis.reload();
      await expect(analysis.getByText(scoreLine)).toHaveText(shown!);
    }
    const reopened = await reopenAnalysis();
    await expect(reopened.getByText(scoreLine)).toHaveText(shown!);
    await reopened.close();
    expect(scores.requests).toHaveLength(1);
    expect(await used()).toBe("1 sur 1");

    // A rescore uses the Plan Quota, so it is confirmed first: cancelled, it asks for nothing (#76).
    await analysis.getByRole("button", { name: fr.analysis.rescore }).click();
    await expect(analysis.getByText(fr.analysis.rescoreConfirm)).toBeVisible();
    await analysis.getByRole("button", { name: fr.analysis.rescoreCancel }).click();
    await expect(analysis.getByText(fr.analysis.rescoreConfirm)).toHaveCount(0);
    await expect(analysis.getByRole("button", { name: fr.analysis.rescore })).toBeVisible();
    expect(scores.requests).toHaveLength(1);

    // Confirmed, it would use the Plan Quota, but the Free Plan's one Match Score of the week went on
    // the first score: the Upgrade Prompt (QA case 11.3). A rescore within the quota is driven above, for a Guest.
    await analysis.getByRole("button", { name: fr.analysis.rescore }).click();
    await analysis.getByRole("button", { name: fr.analysis.rescoreConfirmAction }).click();
    const prompt = analysis.getByRole("alert").filter({ hasText: "Vous avez utilisé le Match Score compris cette semaine" });
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole("link", { name: "Découvrir l'offre Standard" })).toHaveAttribute("href", `${origin}/abonnement`);
    expect(scores.requests).toHaveLength(2);
    expect(await used()).toBe("1 sur 1");

    // The kept Match Score is still shown on reopen, past the quota, without asking for one.
    await analysis.reload();
    await expect(analysis.getByText(scoreLine)).toBeVisible();
    expect(scores.requests).toHaveLength(2);
    scores.stop();

    // Another CV can still be scored instead, and the Profile chosen again.
    await analysis.getByRole("button", { name: fr.analysis.changeCv }).click();
    await expect(analysis.getByLabel(frCatalogue.cvUpload.fileLabel)).toBeVisible();
    await analysis.getByRole("button", { name: fr.analysis.useProfile }).click();
    await expect(analysis.getByText(scoreLine)).toHaveText(shown!);
    await analysis.getByRole("button", { name: fr.analysis.forgetCv }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
    await web.request.post(`${origin}/api/auth/sign-out`, { headers: { origin }, data: {} });
  });

  // Issue #550 (ADR-0062): the Guest's box before their session's first CV. The suite's server carries no CGU version
  // (e2e/acceptances.spec.ts): the version in effect is answered here, by routing the web app's reply.
  test("with a CGU version in effect, a Guest sends no CV until they tick the box, never ticked for them, which stays in the Guest session only (#550)", async () => {
    const inEffectUrl = `${origin}/api/legal/cgu/in-effect`;
    // Without a version in effect, the web app says so and the panel shows no box (the other tests send CVs that way).
    const none = await (await context.newPage()).request.get(inEffectUrl);
    expect(await none.json()).toEqual({ version: null });

    const version = "2025-03-17";
    await context.route(inEffectUrl, (route) => route.fulfill({ json: { version, url: `/legal/cgu/${version}` } }));
    // Every request the extension makes from now on, the browser's Side Panel's included.
    const sent: { url: string; postData?: string }[] = [];
    const listener = (request: { url(): string; postData(): string | null }) => sent.push({ url: request.url(), postData: request.postData() ?? undefined });
    context.on("request", listener);
    const stopPanel = sidePanel.onRequest((request) => sent.push(request));
    try {
      const analysis = await captureFromBadge(postingUrl);
      const box = analysis.getByRole("checkbox", { name: /^J'accepte les conditions d'utilisation pour les invités \(version du 17\/03\/2025\) et j'ai lu l'information sur mes données$/ });
      await expect(box).toBeVisible();
      await expect(box).not.toBeChecked();
      await expect(analysis.getByRole("link", { name: fr.guestTerms.terms })).toHaveAttribute("href", `${origin}/legal/cgu#invite`);
      await expect(analysis.getByRole("link", { name: fr.guestTerms.privacy })).toHaveAttribute("href", `${origin}/legal/confidentialite`);
      await expect(analysis.getByRole("link", { name: fr.guestTerms.terms })).toHaveAttribute("target", "_blank");

      // Unticked, the CV is not sent.
      await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
      await analysis.getByRole("button", { name: fr.analysis.submit }).click();
      await expect(analysis.getByRole("alert").filter({ hasText: fr.guestTerms.required })).toBeVisible();
      await expect(box).toBeFocused();
      expect(sent.filter(({ url }) => new URL(url).pathname === "/api/cv/draft")).toEqual([]);
      expect((await guestSession(analysis)).guestSession).not.toHaveProperty("guestTerms");

      // Ticked, it is: the version accepted and when are kept in the Guest session.
      await box.check();
      await analysis.getByRole("button", { name: fr.analysis.submit }).click();
      await expect(analysis.getByText(scoreLine)).toBeVisible();
      const { guestSession: stored } = (await guestSession(analysis)) as unknown as { guestSession: { guestTerms: { version: string; acceptedAt: number } } };
      expect(stored.guestTerms.version).toBe(version);
      expect(Date.now() - stored.guestTerms.acceptedAt).toBeLessThan(120_000);

      // Accepted once for the session: another CV goes without the box.
      await analysis.getByRole("button", { name: fr.analysis.changeCv }).click();
      await expect(analysis.getByLabel(frCatalogue.cvUpload.fileLabel)).toBeAttached();
      await expect(analysis.getByRole("checkbox", { name: /^J'accepte les conditions/ })).toHaveCount(0);

      // No request carries the Acceptance: not the version, not the Guest session's field.
      const toWebApp = sent.filter(({ url }) => url.startsWith(origin));
      expect(toWebApp.some(({ url }) => new URL(url).pathname === "/api/cv/draft")).toBe(true);
      for (const { url, postData } of toWebApp) {
        expect(`${url} ${postData ?? ""}`, url).not.toContain(version);
        expect(postData ?? "", url).not.toContain("guestTerms");
      }

      // Forgotten with the Guest session: the next session's first CV asks again.
      await analysis.getByRole("button", { name: fr.analysis.forget }).click();
      await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
      expect(await guestSession(analysis)).toEqual({});
      const next = await captureFromBadge(postingUrl);
      await expect(next.getByRole("checkbox", { name: /^J'accepte les conditions/ })).not.toBeChecked();
      await next.getByRole("button", { name: fr.analysis.forget }).click();
      await expect(next.getByText(fr.analysis.forgotten)).toBeVisible();
    } finally {
      context.off("request", listener);
      stopPanel();
      await context.unroute(inEffectUrl);
    }
  });

  test("the Side Panel's foot opens Aide (« L'extension »), Confidentialité and CGU on the web app, in a new tab, in the browser's French (#550)", async () => {
    const analysis = await openPanel();
    const foot = analysis.getByRole("navigation", { name: fr.links.label });
    for (const [name, path] of [
      [fr.links.help, "/aide/extension"],
      [fr.links.privacy, "/legal/confidentialite"],
      [fr.links.terms, "/legal/cgu"],
    ] as const) {
      const link = foot.getByRole("link", { name, exact: true });
      await expect(link).toHaveAttribute("href", `${origin}${path}`);
      const opened = context.waitForEvent("page");
      await link.click();
      const tab = await opened;
      await tab.waitForLoadState();
      expect(tab.url()).toBe(`${origin}${path}`);
      await tab.close();
    }
    // Every text of the foot from the catalogue.
    expect(await foot.getByRole("link").allTextContents()).toEqual([fr.links.help, fr.links.privacy, fr.links.terms]);
  });

  test("shows no badge on a page that is not a job posting, where Capture is still possible by hand", async () => {
    const jobPage = await context.newPage();
    await jobPage.goto(articleUrl);
    await expect(jobPage.locator("h1")).toBeVisible();
    await jobPage.waitForTimeout(2500);
    await expect(jobPage.getByRole("button", { name: fr.badgeLabel })).toHaveCount(0);

    // The Side Panel reads the page in view, here the article: no posting, so a Capture by hand.
    const analysis = await openPanel();
    await jobPage.bringToFront();
    await analysis.getByRole("button", { name: fr.capturePage }).click();
    await expect(analysis.getByText("Directeur administratif et financier H/F", { exact: true })).toBeVisible();
    await expect(analysis.getByLabel(frCatalogue.cvUpload.fileLabel)).toBeVisible();
    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
  });

  test("follows the posting in view from tab to tab: « Offre détectée sur cette page », analysed in a click", async () => {
    const analysis = await openPanel();
    const article = await context.newPage();
    await article.goto(articleUrl);
    const jobPage = await context.newPage();
    await jobPage.goto(postingUrl);
    await jobPage.bringToFront();
    await expect(analysis.getByText(fr.detected)).toBeVisible();
    await expect(analysis.getByText("Directeur administratif et financier H/F", { exact: true })).toBeVisible();

    // Another tab, with no posting: the panel follows it.
    await article.bringToFront();
    await expect(analysis.getByText(fr.detected)).toHaveCount(0);
    await expect(analysis.getByRole("button", { name: fr.capturePage })).toBeVisible();

    // Back on the posting, analysed from the panel: its Job Offer is shown, the posting still detected.
    await jobPage.bringToFront();
    await analysis.getByRole("button", { name: fr.badge }).click();
    await expect(analysis.getByRole("heading", { level: 2, name: "Directeur administratif et financier H/F" })).toBeVisible();
    await expect(analysis.getByText(fr.detected)).toBeVisible();
    await expect(analysis.getByRole("button", { name: fr.badge })).toHaveCount(0);
    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
  });

  // Issue #1270 (ADR-0126): the employer's Entity Logo in the Side Panel. The fixture: a posting whose page offers every
  // image a logo could be taken from (its favicon, its og:image, its JobPosting's logo), and which Jobbbox has already
  // stored, its employer's domain given by its feed, with a logo kept for that domain.
  test("the employer's logo: its Monogram while the posting is not saved, then the logo Jobbbox serves, never an image from the page's host (#1270)", async () => {
    const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const employer = `Atelier Exemple ${tag}`;
    const domain = `atelier-${tag}.test`;
    const url = `https://www.welcometothejungle.com/fr/companies/atelier/jobs/daf-${tag}`;
    const pageHost = new URL(url).host;
    const fixture = { ...posting, title: `Directrice administrative et financière ${tag}`, hiringOrganization: { "@type": "Organization", name: employer, logo: `https://${pageHost}/logo-${tag}.png` } };
    const html = jobPageHtml(fixture, fixture.title).replace(
      "</head>",
      `<link rel="icon" href="https://${pageHost}/favicon-${tag}.ico"><meta property="og:image" content="https://${pageHost}/og-${tag}.png"></head>`,
    );
    await context.route(url, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));

    const stored = await context.request.post(`${origin}/api/job-offers`, {
      headers: { origin },
      data: { source: { url }, title: fixture.title, content: `(réf. ${tag}) Rattaché au DG, vous pilotez la finance du groupe.`, employer, location: "Lyon" },
    });
    expect(stored.status(), await stored.text()).toBe(200);
    const database = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
    await database.connect();
    try {
      await database.query("UPDATE job_offer SET employer_domain = $2 WHERE id = $1", [(await stored.json()).id, domain]);
      const png = (side: number) => sharp({ create: { width: side, height: side, channels: 4, background: { r: 40, g: 90, b: 200, alpha: 1 } } }).png().toBuffer();
      await database.query(
        `INSERT INTO entity_logo (domain, status, png_64, png_128, source_url, fetched_at) VALUES ($1, 'ok', $2, $3, $4, now())
         ON CONFLICT (domain) DO UPDATE SET status = 'ok', png_64 = EXCLUDED.png_64, png_128 = EXCLUDED.png_128`,
        [domain, await png(64), await png(128), `https://${domain}/apple-touch-icon.png`],
      );
    } finally {
      await database.end();
    }

    const analysis = await openPanel();
    const asked: string[] = [];
    analysis.on("request", (request) => asked.push(request.url()));
    const jobPage = await context.newPage();
    await jobPage.goto(url);
    await jobPage.bringToFront();

    // Not saved from here yet: no domain is known, and the employer shows its Monogram.
    const inView = analysis.locator(".ds-note").filter({ hasText: fixture.title });
    await expect(inView.locator(".ds-entity-name")).toContainText(employer);
    await expect(inView.locator(".ds-entity-logo[data-monogram]")).toHaveText("AE");
    await expect(inView.locator("img")).toHaveCount(0);

    // Saved: the Job Offer Jobbbox stored, with its employer's domain, and the logo Jobbbox serves for it.
    await inView.getByRole("button", { name: fr.badge }).click();
    const head = analysis.locator(".job-offer").filter({ has: analysis.getByRole("heading", { level: 2, name: fixture.title }) });
    await expect(head).toBeVisible();
    // In front, so its logo (`loading="lazy"`) loads as it would in the browser's Side Panel.
    await analysis.bringToFront();
    const logo = head.locator(".ds-entity-name .ds-entity-logo img");
    await expect(logo).toHaveAttribute("src", `${origin}/logos/d/${domain}.png?s=64`);
    await expect(logo).toHaveAttribute("alt", "");
    await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await expect(head.locator(".ds-entity-name__text")).toHaveText(employer);
    // What the panel itself fetched (its resource timing).
    const fetched = () => analysis.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name));
    // The image the browser chose is Jobbbox's own (the fixture's PNG: 64 or 128 px of it, by the screen's density).
    const shown = await logo.evaluate((img: HTMLImageElement) => ({ current: img.currentSrc, width: img.naturalWidth }));
    expect(shown.current.startsWith(`${origin}/logos/d/${domain}.png?s=`)).toBe(true);
    expect([64, 128]).toContain(shown.width);
    expect((await fetched()).filter((address) => new URL(address).host === pageHost)).toEqual([]);
    // Nothing asked of the page's host for an image: not its favicon, og:image nor JobPosting logo.
    expect(asked.filter((address) => new URL(address).host === pageHost)).toEqual([]);

    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
  });

  test("on LinkedIn's search view, reads the posting open in the detail pane, never the hidden reCAPTCHA frame beside it", async () => {
    const analysis = await openPanel();
    const jobPage = await context.newPage();
    await jobPage.goto(linkedInSearchUrl);
    await expect(jobPage.frames()).toHaveLength(2);
    await jobPage.bringToFront();
    await expect(analysis.getByText(fr.detected)).toBeVisible();
    await expect(analysis.getByText("Responsable des opérations solutions", { exact: true })).toBeVisible();
    await expect(analysis.getByText("reCAPTCHA")).toHaveCount(0);
    // The badge shows on the posting, and analysing it from the panel takes the posting's own address.
    await expect(jobPage.getByRole("button", { name: fr.badgeLabel })).toBeVisible();
    await analysis.getByRole("button", { name: fr.badge }).click();
    await expect(analysis.getByRole("heading", { level: 2, name: "Responsable des opérations solutions" })).toBeVisible();
    const stored = (await storedGuestSession()).guestSession as unknown as { jobOffer: { title: string; source: { url: string } } };
    expect(stored.jobOffer).toMatchObject({ title: "Responsable des opérations solutions", source: { url: "https://www.linkedin.com/jobs/view/4100000001/" } });
    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
  });

  test("says so when the badge is clicked on a posting's address with nothing to capture, and reports it to Jobbbox with the page's domain alone (#924)", async () => {
    const since = new Date();
    const jobPage = await context.newPage();
    await jobPage.goto(emptyPostingUrl);
    await jobPage.getByRole("button", { name: fr.badgeLabel }).click();
    await expect(jobPage.getByRole("status")).toHaveText(fr.captureImpossible);
    // The Side Panel opened on the click, and nothing was captured into it.
    expect(await storedGuestSession()).toEqual({});
    await closeSidePanels();

    // An Extension Event `error` / `captureImpossible`, a Guest's.
    // Sent at best by the background, without waiting: it lands shortly after.
    const database = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
    await database.connect();
    try {
      const reported = async () =>
        (
          await database.query(
            `SELECT kind, candidate_id, extension_version, error_code, message_key, place, page_domain, route, http_status, browser, object_id
               FROM extension_event WHERE at >= $1 AND error_code = 'captureImpossible'`,
            [since],
          )
        ).rows;
      await expect.poll(reported).toHaveLength(1);
      const [row] = await reported();
      expect(row).toEqual({
        kind: "error",
        candidate_id: null,
        extension_version: EXTENSION_VERSION,
        error_code: "captureImpossible",
        message_key: "extension.captureImpossible",
        place: "page_button",
        page_domain: "www.welcometothejungle.com",
        route: null,
        http_status: null,
        browser: expect.stringMatching(/^Chrom(e|ium) \d+$/),
        object_id: null,
      });
      // Never the page's address.
      expect(JSON.stringify(row)).not.toMatch(/jobs\/empty|https?:/);
    } finally {
      await database.end();
    }
  });

  test("shows only the latest CV error, however many files were refused", async () => {
    const jobPage = await context.newPage();
    await jobPage.goto(postingUrl);
    const analysis = await panelFromBadge(jobPage);
    const file = analysis.getByLabel(frCatalogue.cvUpload.fileLabel);
    const submit = analysis.getByRole("button", { name: fr.analysis.submit });

    const refuse = async (name: string, mimeType: string) => {
      await file.setInputFiles({ name, mimeType, buffer: Buffer.from("Mes notes") });
      await Promise.all([analysis.waitForResponse(`${origin}/api/cv/draft`), submit.click()]);
      await expect(analysis.getByRole("alert")).toHaveText(frCatalogue.cvUpload.errors.unsupported_format);
    };
    await refuse("notes.txt", "text/plain");
    await refuse("notes.doc", "application/msword");
    await expect(analysis.getByRole("alert")).toHaveCount(1);

    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
  });

  test("shows the badge on postings of the other major job boards and career sites, known by their address", async () => {
    for (const [url, site] of Object.entries(boardPages)) {
      const boardPage = await context.newPage();
      await boardPage.goto(url);
      await expect(boardPage.getByRole("button", { name: fr.badgeLabel }), site).toBeVisible();
      await boardPage.close();
    }
  });

  test("detects a posting on an employer's career site by its JobPosting, read in this browser and never fetched by Jobbbox", async () => {
    const careerPage = await context.newPage();
    await careerPage.goto(careerPageUrl);
    const analysis = await panelFromBadge(careerPage);
    await expect(analysis.getByText(careerPosting.title, { exact: true })).toBeVisible();
    // « [Monogram] Groupe Seb · Lyon » (#1270): the employer sits in its own element beside the logo, so the line is read whole.
    await expect(analysis.locator(".meta").filter({ hasText: "Groupe Seb" })).toContainText("Groupe Seb · Lyon");
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(/^Match Score : \d+ \/ 100$/)).toBeVisible();

    // Jobbbox does not scrape (ADR-0002): told only where a posting is, it fetches nothing and captures nothing;
    // given a posting, it keeps what the browser read and still fetches nothing.
    const capture = (body: object) =>
      analysis.evaluate(
        async ([webOrigin, json, header, version]) =>
          (await fetch(`${webOrigin}/api/job-offers`, { method: "POST", headers: { "content-type": "application/json", [header]: version }, body: json })).status,
        [origin, JSON.stringify(body), API_VERSION_HEADER, String(API_VERSION)] as const,
      );
    expect(await capture({ source: { url: `${careerSiteUrl}?ref=address-only` } })).toBe(400);
    expect(await capture({ source: { url: `${careerSiteUrl}?ref=with-text` }, title: "Contrôleur financier H/F", content: "Poste à Lyon." })).toBe(200);

    // The career site was read once, by the person's browser, when they opened the page.
    expect(careerSiteVisits).toHaveLength(1);
    expect(careerSiteVisits[0]!.headers["user-agent"]).toMatch(/Chrome\//);
    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
  });

  // Issue #564: the web app serves the extension's API Version and the one before; an older one, or none, is answered
  // 426, and the Side Panel asks for the update, keeping the Guest session.
  test("an extension the web app no longer serves is asked to update, its Guest session kept (#564)", async () => {
    const jobPage = await context.newPage();
    await jobPage.goto(postingUrl);
    const analysis = await panelFromBadge(jobPage);
    await expect(analysis.getByText(posting.title, { exact: true })).toBeVisible();

    // The web app itself, called by the extension (a GET: no Origin, Sec-Fetch-Site none): without an API Version, or
    // with one no longer served, 426.
    const call = (version: string | null) =>
      analysis.evaluate(
        async ([webOrigin, header, value]) => {
          const response = await fetch(`${webOrigin}/api/profiles`, { headers: value === null ? {} : { [header]: value } });
          return { status: response.status, body: (await response.json()) as Record<string, unknown> };
        },
        [origin, API_VERSION_HEADER, version] as const,
      );
    const refused = await call(null);
    expect(refused.status).toBe(426);
    expect(refused.body).toMatchObject({ error: "extension_outdated", apiVersion: API_VERSION });
    expect((await call(String(API_VERSION - 1))).status).toBe(426);
    // The current one is served: a Guest has no Profiles to list.
    expect((await call(String(API_VERSION))).status).toBe(401);

    // As when this build's API Version is no longer served: reading the CV is answered 426.
    const store = "https://chromewebstore.google.com/detail/jobbbox/abcdefghijklmnopabcdefghijklmnop";
    const outdated = `${origin}/api/cv/draft`;
    await context.route(outdated, (route) => route.fulfill({ status: 426, json: { error: "extension_outdated", storeUrl: store, apiVersion: API_VERSION + 2 } }));
    try {
      await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
      await analysis.getByRole("button", { name: fr.analysis.submit }).click();
      const notice = analysis.getByRole("alert").filter({ hasText: fr.updateRequired.title });
      await expect(notice).toBeVisible();
      await expect(notice).toContainText(fr.updateRequired.text);
      await expect(notice.getByRole("link", { name: fr.updateRequired.action })).toHaveAttribute("href", store);
      // The Job Offer is still shown, and the Guest session kept; reopened, the panel still asks for the update.
      await expect(analysis.getByText(posting.title, { exact: true })).toBeVisible();
      expect((await guestSession(analysis)).guestSession?.jobOffer.id).toBeTruthy();
      await analysis.reload();
      await expect(notice).toBeVisible();
      await expect(analysis.getByLabel(frCatalogue.cvUpload.fileLabel)).toHaveCount(0);
    } finally {
      await context.unroute(outdated);
    }

    // Updated (here: served again), « Réessayer » brings the panel back, with the same Job Offer.
    await analysis.getByRole("button", { name: fr.updateRequired.retry }).click();
    await expect(analysis.getByRole("alert").filter({ hasText: fr.updateRequired.title })).toHaveCount(0);
    await expect(analysis.getByText(posting.title, { exact: true })).toBeVisible();
    await expect(analysis.getByRole("button", { name: fr.analysis.submit })).toBeVisible();
    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
  });

  /** The worker's clean-up of Guest captures (ADR-0003), run as its schedule would at a later time. */
  const forgetGuestCapturesAt = (time: number) => {
    const run = spawnSync(path.resolve("node_modules/.bin/tsx"), ["e2e/support/worker-job.ts", "guests.forget", String((time - Date.now()) / 3_600_000)], {
      env: { ...process.env, DATABASE_URL: process.env.E2E_DATABASE_URL },
      encoding: "utf8",
    });
    expect(run.status, run.stderr).toBe(0);
  };

  test("a Guest's Job Offer is kept for their session and forgotten by the worker within 24 hours, unlike a Candidate's", async ({ page }) => {
    // A Candidate captures a posting from the web app: theirs is never forgotten.
    await signInWithMagicLink(page, newAddress("guest-retention"));
    const kept = await page.request.post(`${origin}/api/job-offers`, {
      headers: { origin },
      data: { title: "Trésorier groupe H/F", content: `Poste de trésorier à Lyon (${Date.now()}).` },
    });
    expect(kept.status()).toBe(200);
    const candidateOffer = (await kept.json()) as { id: string };

    // A Guest captures and scores a posting from the badge.
    const capturedAt = Date.now();
    const boardPage = await context.newPage();
    await boardPage.goto(Object.keys(boardPages)[0]!);
    const analysis = await panelFromBadge(boardPage);
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(fr.analysis.scoreNotComputable, { exact: true })).toBeVisible();
    const { guestSession: stored } = await guestSession(analysis);
    const jobOffer = (id: string) => analysis.request.get(`${origin}/api/job-offers/${id}`);

    // Within the session, the Guest's Job Offer is kept.
    forgetGuestCapturesAt(capturedAt + 22 * 3_600_000);
    expect((await jobOffer(stored.jobOffer.id)).status()).toBe(200);

    // Less than 24 hours after the capture, it is gone; the Candidate's stays.
    forgetGuestCapturesAt(capturedAt + 23 * 3_600_000 + 60_000);
    expect((await jobOffer(stored.jobOffer.id)).status()).toBe(404);
    expect((await jobOffer(candidateOffer.id)).status()).toBe(200);
    // Reopening shows the kept Match Score (#51); a new one cannot be computed for an offer that is gone.
    await analysis.reload();
    await analysis.getByRole("button", { name: fr.analysis.rescore }).click();
    await expect(analysis.getByText(fr.analysis.jobOfferGone)).toBeVisible();
    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
  });

  test("forgets the Guest session in the browser when it expires, even if the Guest never comes back to it", async () => {
    const jobPage = await context.newPage();
    await jobPage.goto(postingUrl);
    const analysis = await panelFromBadge(jobPage);
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(/^Match Score : \d+ \/ 100$/)).toBeVisible();
    // The notice tells the Guest when their data goes: at most 24 hours from now.
    await expect(analysis.getByText(/^Vos données seront effacées au plus tard le /)).toBeVisible();

    // Bring the session's end to a few seconds from now, then leave it alone.
    await analysis.evaluate(async () => {
      type Storage = { get(key: string): Promise<Record<string, object>>; set(items: object): Promise<void> };
      const storage = (globalThis as unknown as { chrome: { storage: { session: Storage } } }).chrome.storage.session;
      const { guestSession } = await storage.get("guestSession");
      await storage.set({ guestSession: { ...guestSession, expiresAt: Date.now() + 3_000 } });
    });
    await analysis.close();
    await expect.poll(storedGuestSession, { timeout: 30_000 }).toEqual({});

    const later = await openPanel();
    await expect(later.getByText(fr.analysis.noJobOffer)).toBeVisible();
  });

  test("tells a signed-in Candidate their Job Offer is kept in their account, not forgotten within 24 hours", async () => {
    const web = await context.newPage();
    await signInWithMagicLink(web, newAddress("extension-candidate"));
    const jobPage = await context.newPage();
    await jobPage.goto(postingUrl);
    const analysis = await panelFromBadge(jobPage);

    await expect(analysis.getByText(fr.analysis.candidateNotice)).toBeVisible();
    await expect(analysis.getByText(fr.analysis.guestNotice)).toHaveCount(0);
    await expect(analysis.getByText(/^Vos données seront effacées/)).toHaveCount(0);
    await expect(analysis.getByRole("link", { name: fr.analysis.signUp })).toHaveCount(0);

    await analysis.getByRole("button", { name: fr.analysis.forgetCv }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
    await web.request.post(`${origin}/api/auth/sign-out`, { headers: { origin }, data: {} });
  });

  // Issue #11: from the extension, a Guest signs up (or in) on the web app and keeps their work;
  // a signed-in Candidate captures straight into an Application on the Profile they choose.
  const applicationIn = async (page: Page, link: string) => {
    const id = new URL(link).pathname.split("/").pop()!;
    const response = await page.request.get(`${origin}/api/applications/${id}`);
    expect(response.status()).toBe(200);
    return (await response.json()) as { id: string; status: string; profile: { id: string; name: string }; jobOffer: { title: string } };
  };

  test("a Guest who signs up from the extension keeps their work: their CV becomes their first Profile, the Job Offer their first Application", async () => {
    const jobPage = await context.newPage();
    await jobPage.goto(postingUrl);
    const analysis = await panelFromBadge(jobPage);
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(/^Match Score : \d+ \/ 100$/)).toBeVisible();
    await expect(analysis.getByText(fr.analysis.signUpHint)).toBeVisible();

    // Signing up happens on the web app, whose session the extension shares (ADR-0011).
    const [web] = await Promise.all([context.waitForEvent("page"), analysis.getByRole("link", { name: fr.analysis.signUp }).click()]);
    await expect(web).toHaveURL(`${origin}/connexion`);
    await signInWithMagicLink(web, newAddress("guest-sign-up"));

    // Back on the analysis page, the Guest's work is kept at once.
    await analysis.bringToFront();
    await expect(analysis.getByText(fr.analysis.saved)).toBeVisible({ timeout: 15_000 });
    await expect(analysis.getByText(/^Votre CV est devenu votre profil « .+ »\.$/)).toBeVisible();
    const link = analysis.getByRole("link", { name: fr.analysis.openApplication });
    const application = await applicationIn(web, (await link.getAttribute("href"))!);
    expect(application.status).toBe("to_apply");
    expect(application.jobOffer.title).toBe("Directeur administratif et financier H/F");
    const profiles = await (await web.request.get(`${origin}/api/profiles`)).json();
    expect(profiles).toEqual([{ id: application.profile.id, name: application.profile.name }]);
    // Now in the Candidate's account, the CV and the Job Offer leave the browser (ADR-0003).
    const { guestSession: left } = await guestSession(analysis);
    expect(left).not.toHaveProperty("cv");
    expect(left).not.toHaveProperty("jobOffer");

    // The web app shows it among the Candidate's Applications, "À postuler".
    await web.goto("/candidatures");
    await expect(web.getByText("Directeur administratif et financier H/F").first()).toBeVisible();
    await expectSavedInWebApp(web, (await link.getAttribute("href"))!, application.profile.id);

    // The Job Offer the Guest captured is now the Candidate's: the worker's clean-up of Guest captures, a day later, leaves it alone.
    forgetGuestCapturesAt(Date.now() + 25 * 3_600_000);
    expect((await applicationIn(web, (await link.getAttribute("href"))!)).jobOffer.title).toBe("Directeur administratif et financier H/F");
    await web.request.post(`${origin}/api/auth/sign-out`, { headers: { origin }, data: {} });
  });

  test("a Guest who signs up in another tab while the analysis page is still waiting on a Match Score keeps their work, without reopening it (#66)", async () => {
    const analysis = await captureFromBadge(postingUrl);
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(scoreLine)).toBeVisible();

    // Another part of the extension (its service worker) holds the Match Score's lock and never lets it go: the
    // Side Panel, opened again, never finishes its first render.
    const holder = await serviceWorker();
    await holder.evaluate(() => {
      const held = globalThis as unknown as { releaseMatchScoreLock?: () => void };
      void navigator.locks.request("jobbbox-match-score", () => new Promise<void>((resolve) => (held.releaseMatchScoreLock = resolve)));
    });
    await analysis.reload();
    await expect(analysis.getByText(fr.analysis.scoring)).toBeVisible();

    try {
      // The page shows no sign-up link yet: the Guest signs up on the web app, in another tab.
      const web = await context.newPage();
      await web.goto(`${origin}/connexion`);
      await signInWithMagicLink(web, newAddress("guest-sign-up-stalled"));

      await analysis.bringToFront();
      await expect(analysis.getByText(fr.analysis.saved)).toBeVisible({ timeout: 15_000 });
      const link = analysis.getByRole("link", { name: fr.analysis.openApplication });
      const application = await applicationIn(web, (await link.getAttribute("href"))!);
      expect(application.status).toBe("to_apply");
      const profiles = await (await web.request.get(`${origin}/api/profiles`)).json();
      expect(profiles).toEqual([{ id: application.profile.id, name: application.profile.name }]);
      await web.request.post(`${origin}/api/auth/sign-out`, { headers: { origin }, data: {} });
    } finally {
      await holder.evaluate(() => (globalThis as unknown as { releaseMatchScoreLock?: () => void }).releaseMatchScoreLock?.());
    }
  });

  test("a Match Score request that never answers is given up after a bounded time, and can be tried again (#66)", async () => {
    const captured = await captureFromBadge(postingUrl);
    await captured.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await captured.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(captured.getByText(scoreLine)).toBeVisible();
    await captured.close();

    // The analysis page, opened again, on a clock the test moves forward.
    const analysis = await context.newPage();
    await analysis.clock.install();
    await analysis.goto(`chrome-extension://${extensionId()}/sidepanel.html`);
    await expect(analysis.getByText(scoreLine)).toBeVisible();

    // The web app takes the next Match Score request and never answers it.
    const stalled: { abort(): Promise<void> }[] = [];
    await context.route("**/api/match-score", async (route) => {
      if (stalled.length === 0) stalled.push(route);
      else await route.continue();
    });
    try {
      await analysis.getByRole("button", { name: fr.analysis.rescore }).click();
      await expect(analysis.getByText(fr.analysis.scoring)).toBeVisible();
      await expect.poll(() => stalled.length).toBe(1);

      // A minute on, it is still waited for; past the bound, it is given up with the usual retry state.
      await analysis.clock.fastForward("01:00");
      await expect(analysis.getByText(fr.analysis.scoring)).toBeVisible();
      await analysis.clock.fastForward("02:00");
      await expect(analysis.getByRole("alert").filter({ hasText: fr.unreachable })).toBeVisible();
      await expect(analysis.getByText(fr.analysis.scoring)).toHaveCount(0);

      // Tried again while the stalled request is still open: the page waits on nothing left behind.
      await analysis.getByRole("button", { name: fr.analysis.rescore }).click();
      await expect(analysis.getByText(scoreLine)).toBeVisible();
      await expect(analysis.getByText(fr.unreachable)).toHaveCount(0);
    } finally {
      await context.unroute("**/api/match-score");
      await Promise.all(stalled.map((route) => route.abort().catch(() => {})));
    }
    // The next tests start from no Guest session.
    await analysis.getByRole("button", { name: fr.analysis.forget }).click();
    await expect(analysis.getByText(fr.analysis.forgotten)).toBeVisible();
    await analysis.close();
  });

  /** The web app shows the Application "À postuler", and the Profile's Master CV, version 1, read from the Guest's CV. */
  const expectSavedInWebApp = async (web: Page, applicationLink: string, profileId: string) => {
    await web.goto(new URL(applicationLink).pathname);
    await expect(web.getByRole("heading", { level: 1 })).toContainText("Directeur administratif et financier H/F");
    await expect(web.getByLabel(frCatalogue.application.statusLabel)).toHaveValue("to_apply");
    await expect(web.getByLabel(frCatalogue.application.statusLabel).locator("option:checked")).toHaveText(frCatalogue.applicationStatuses.to_apply);
    await web.goto(`/profils/${profileId}/cv`);
    await expect(web.getByText("Vous modifiez la version 1.")).toBeVisible();
    await expect(web.getByLabel(frCatalogue.cvReview.fullName)).toHaveValue("Marie Dupont");
    await expect(web.getByLabel(frCatalogue.cvReview.headline)).toHaveValue("Directrice financière");
    await expect(web.getByLabel(frCatalogue.cvReview.employer).first()).toHaveValue("Groupe Seb");
  };

  test("a Guest who signs in to their existing account from the extension can turn their CV into a new Profile and the Job Offer into an Application", async () => {
    test.slow(); // two magic-link sign-ins, a subscription and a Profile before the Capture even starts
    // An existing Candidate with one Profile, on a Plan allowing more, who is signed out.
    const web = await context.newPage();
    const email = newAddress("guest-sign-in");
    await signInWithMagicLink(web, email);
    await subscribe(web, email, "standard");
    const masterCv = {
      fullName: "Marie Dupont", headline: "Contrôleuse de gestion", email: "", phone: "", location: "Lyon", summary: "",
      experience: [], education: [], skills: [], languages: [],
    };
    const existing = await web.request.post(`${origin}/api/profiles`, { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Contrôleuse de gestion", locations: ["Lyon"] } } });
    expect(existing.status(), await existing.text()).toBe(201);
    const existingId = (await existing.json()).id as string;
    await web.request.post(`${origin}/api/auth/sign-out`, { headers: { origin }, data: {} });

    // As a Guest, they capture a posting and score their CV.
    const jobPage = await context.newPage();
    await jobPage.goto(postingUrl);
    const analysis = await panelFromBadge(jobPage);
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    await analysis.getByRole("button", { name: fr.analysis.submit }).click();
    await expect(analysis.getByText(/^Match Score : \d+ \/ 100$/)).toBeVisible();

    // They sign in on the web app, from the extension's link; the extension shares that session.
    const [signIn] = await Promise.all([context.waitForEvent("page"), analysis.getByRole("link", { name: fr.analysis.signUp }).click()]);
    await expect(signIn).toHaveURL(`${origin}/connexion`);
    await signInWithMagicLink(signIn, email);
    await analysis.bringToFront();

    // Having a Profile already, they choose: theirs, or a new one from this CV.
    const profile = analysis.getByLabel(fr.analysis.profileLabel);
    await expect(profile.getByRole("option")).toHaveText(["Contrôleuse de gestion", fr.analysis.newProfileFromCv], { timeout: 15_000 });
    await profile.selectOption({ label: fr.analysis.newProfileFromCv });
    // The panel is drawn again before « Enregistrer » (another tab in view, the session changed, #797): here an
    // earlier build's update asked, which this build ignores, makes it render. The choice is still theirs.
    await profile.evaluate((select) => (select.dataset.drawnBefore = "true"));
    await analysis.evaluate(
      ([key, apiVersion]) =>
        (globalThis as unknown as { chrome: { storage: { local: { set(items: object): Promise<void> } } } }).chrome.storage.local.set({ [key]: { apiVersion, storeUrl: "" } }),
      [UPDATE_STORAGE_KEY, API_VERSION - 1] as const,
    );
    await expect(analysis.locator("#profile:not([data-drawn-before])")).toHaveCount(1);
    await expect(profile).toHaveValue("");
    await analysis.getByRole("button", { name: fr.analysis.save }).click();

    await expect(analysis.getByText(fr.analysis.saved)).toBeVisible();
    await expect(analysis.getByText(/^Votre CV est devenu votre profil « .+ »\.$/)).toBeVisible();
    const link = (await analysis.getByRole("link", { name: fr.analysis.openApplication }).getAttribute("href"))!;
    const application = await applicationIn(signIn, link);
    expect(application.status).toBe("to_apply");
    expect(application.profile.id).not.toBe(existingId);
    const profiles = (await (await signIn.request.get(`${origin}/api/profiles`)).json()) as { id: string }[];
    expect(profiles.map((p) => p.id)).toEqual([existingId, application.profile.id]);
    const { guestSession: left } = await guestSession(analysis);
    expect(left).not.toHaveProperty("cv");
    expect(left).not.toHaveProperty("jobOffer");

    await expectSavedInWebApp(signIn, link, application.profile.id);
    await signIn.request.post(`${origin}/api/auth/sign-out`, { headers: { origin }, data: {} });
  });

  // Issue #926 (docs/research/issue-912.md § 1): the AI reads a signed-in Candidate's CV (cv_parsing), and the Profile made
  // from it in the extension counts one CV read in their Consumption, as one made on the web app does (#799).
  test("a signed-in Candidate's CV the AI read in the extension, saved as a new Profile, counts one CV read in their Consumption (#926)", async () => {
    test.slow(); // a sign-in, a subscription and a Profile before the Capture
    const web = await context.newPage();
    const email = newAddress("extension-cv-reading");
    await signInWithMagicLink(web, email);
    await subscribe(web, email, "standard"); // more than the Free Plan's one Profile
    const masterCv = {
      fullName: "Marie Dupont", headline: "Contrôleuse de gestion", email: "", phone: "", location: "Lyon", summary: "",
      experience: [], education: [], skills: [], languages: [],
    };
    const existing = await web.request.post(`${origin}/api/profiles`, { headers: { origin }, data: { masterCv, searchCriteria: { targetRole: "Contrôleuse de gestion", locations: ["Lyon"] } } });
    expect(existing.status(), await existing.text()).toBe(201);
    const cvReadings = async () => {
      const exported = await (await web.request.get(`${origin}/api/account/export`)).json();
      return (exported.consumption as { tool: string; count: number }[]).filter((row) => row.tool === "cvReading").reduce((sum, row) => sum + row.count, 0);
    };
    // A Profile saved with no reading (typed in, not read from a file) counts none.
    expect(await cvReadings()).toBe(0);

    // Scored against their Profile at once, they score another CV instead: the AI reads it, as it reads any Candidate's.
    const analysis = await captureFromBadge(postingUrl);
    await expect(analysis.getByText(scoreLine)).toBeVisible();
    await analysis.getByRole("button", { name: fr.analysis.changeCv }).click();
    await analysis.getByLabel(frCatalogue.cvUpload.fileLabel).setInputFiles(cvFile);
    const [read] = await Promise.all([analysis.waitForResponse(`${origin}/api/cv/draft`), analysis.getByRole("button", { name: fr.analysis.submit }).click()]);
    expect((await read.json()).provenance?.steps).toEqual([expect.objectContaining({ kind: "ai", task: "cv_parsing" })]);
    await expect(analysis.getByText(scoreLine)).toBeVisible();

    // They save the Job Offer with a new Profile made from that CV.
    const profile = analysis.getByLabel(fr.analysis.profileLabel);
    await expect(profile.getByRole("option")).toHaveText(["Contrôleuse de gestion", fr.analysis.newProfileFromCv], { timeout: 15_000 });
    await profile.selectOption({ label: fr.analysis.newProfileFromCv });
    await analysis.getByRole("button", { name: fr.analysis.save }).click();
    await expect(analysis.getByText(fr.analysis.saved)).toBeVisible();
    await expect(analysis.getByText(/^Votre CV est devenu votre profil « .+ »\.$/)).toBeVisible();

    // One CV read in their Consumption, as from the web app.
    expect(await cvReadings()).toBe(1);
    await analysis.close();
    await web.request.post(`${origin}/api/auth/sign-out`, { headers: { origin }, data: {} });
  });

  test("a signed-in Candidate chooses the Profile and the captured Job Offer becomes an Application directly", async () => {
    const web = await context.newPage();
    const email = newAddress("extension-profiles");
    await signInWithMagicLink(web, email);
    await subscribe(web, email, "standard"); // more than the Free Plan's one Profile
    const masterCv = {
      fullName: "Marie Dupont", headline: "Directrice financière", email: "", phone: "", location: "Lyon", summary: "",
      experience: [], education: [], skills: ["IFRS"], languages: [],
    };
    const profileIds: string[] = [];
    // Two Profiles whose Master CVs match the posting's skills differently, so their Match Scores differ.
    for (const [targetRole, skills] of [["Directrice financière", ["IFRS", "Consolidation", "Power BI"]], ["Consultante transformation", []]] as const) {
      const data = { masterCv: { ...masterCv, skills }, searchCriteria: { targetRole, locations: ["Lyon"] } };
      const created = await web.request.post(`${origin}/api/profiles`, { headers: { origin }, data });
      expect(created.status(), await created.text()).toBe(201);
      profileIds.push((await created.json()).id);
    }

    const scores = countScoreRequests();
    const jobPage = await context.newPage();
    await jobPage.goto(postingUrl);
    const analysis = await panelFromBadge(jobPage);

    // Scored against their first Profile at once; switching the Profile scores the Job Offer against that one (#75).
    const scoredWith = analysis.getByLabel(fr.analysis.scoreProfileLabel);
    await expect(scoredWith.getByRole("option")).toHaveText(["Directrice financière", "Consultante transformation"]);
    await expect(analysis.getByText(fr.analysis.covered.replace("{{skills}}", "IFRS, Consolidation, Power BI"))).toBeVisible();
    const first = await analysis.getByText(scoreLine).textContent();
    await scoredWith.selectOption({ label: "Consultante transformation" });
    await expect(analysis.getByText(fr.analysis.covered.replace("{{skills}}", "IFRS, Consolidation, Power BI"))).toHaveCount(0);
    await expect(analysis.getByText(scoreLine)).not.toHaveText(first!);
    expect(scores.bodies.map((body) => body.profileId)).toEqual(profileIds);
    // Reopened, the page shows the Match Score kept for the Profile chosen, without asking for one.
    const second = await analysis.getByText(scoreLine).textContent();
    const reopened = await reopenAnalysis();
    await expect(reopened.getByLabel(fr.analysis.scoreProfileLabel)).toHaveValue(profileIds[1]!);
    await expect(reopened.getByText(scoreLine)).toHaveText(second!);
    await reopened.close();
    expect(scores.requests).toHaveLength(2);
    scores.stop();

    // Captured and scored, not followed: the Offer box has no entry of it (ADR-0090, #819).
    const offerBox = async () => (await (await web.request.get(`${origin}/api/offer-box`)).json()) as OfferBoxResponse;
    expect((await offerBox()).entries).toEqual([]);

    const profile = analysis.getByLabel(fr.analysis.profileLabel);
    await expect(profile.getByRole("option")).toHaveText(["Directrice financière", "Consultante transformation"]);
    await profile.selectOption({ label: "Consultante transformation" });
    await analysis.getByRole("button", { name: fr.analysis.save }).click();

    await expect(analysis.getByText(fr.analysis.saved)).toBeVisible();
    await expect(analysis.getByText(/^Votre CV est devenu/)).toHaveCount(0);
    const application = await applicationIn(web, (await analysis.getByRole("link", { name: fr.analysis.openApplication }).getAttribute("href"))!);
    expect(application).toMatchObject({ status: "to_apply", profile: { id: profileIds[1], name: "Consultante transformation" } });
    // Followed from the Side Panel, it is in the Offer box already « Suivie », under « Extension » (#819).
    expect((await offerBox()).entries).toEqual([
      expect.objectContaining({
        jobOffer: expect.objectContaining({ title: posting.title }),
        profile: { id: profileIds[1], name: "Consultante transformation" },
        sources: [{ source: "extension", at: expect.any(String) }],
        state: "followed",
        applicationId: application.id,
      }),
    ]);
    await web.request.post(`${origin}/api/auth/sign-out`, { headers: { origin }, data: {} });
  });
});
