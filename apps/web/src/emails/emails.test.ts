import { readFileSync } from "node:fs";
import { monogramOf } from "@jobhub/shared";
import { designTokens } from "@jobhub/shared/design";
import { describe, expect, it } from "vitest";
import { EMAIL_LOGO_PATH, EMAIL_LOGO_SIZE, emailEntityLogoUrl, emailLogoUrl, renderEmail, withSenderAddress, type Email, type EmailCard } from "./index";
import { mailClientLint } from "./mail-client-lint";

const digest: Email = {
  language: "fr",
  subject: "Job Digest « DAF » : 2 nouvelles offres",
  title: "2 nouvelles offres pour « DAF »",
  body: [
    "Votre coach a trouvé 2 nouvelles offres pour votre profil « DAF » :",
    { card: { title: "DAF H/F", subtitle: "Acme Industrie, Lyon", details: ["score de correspondance : 92 / 100", "publiée le 20 octobre 2026"], url: "https://app.jobbbox.fr/offres/1" } },
    { card: { title: "Responsable financier", details: ["score de correspondance : 81 / 100"] } },
    { action: { label: "Voir ce Job Digest", url: "https://app.jobbbox.fr/job-digests/9" } },
  ],
  footer: {
    reason: "Vous recevez cet e-mail parce que le Job Digest de votre profil « DAF » est activé.",
    link: { label: "Ne plus recevoir le Job Digest de ce profil", url: "https://app.jobbbox.fr/desabonnement?t=abc" },
  },
};

describe("renderEmail: the plain-text part", () => {
  it("greets, gives the body in order, signs, then the footer under a separator, in the email's language", () => {
    expect(renderEmail(digest).text).toBe(
      [
        "Bonjour,",
        "Votre coach a trouvé 2 nouvelles offres pour votre profil « DAF » :",
        "- DAF H/F (Acme Industrie, Lyon)\n  score de correspondance : 92 / 100\n  publiée le 20 octobre 2026\n  https://app.jobbbox.fr/offres/1",
        "- Responsable financier\n  score de correspondance : 81 / 100",
        "Voir ce Job Digest :\nhttps://app.jobbbox.fr/job-digests/9",
        "L'équipe Jobbbox",
        "--\nVous recevez cet e-mail parce que le Job Digest de votre profil « DAF » est activé.",
        "Ne plus recevoir le Job Digest de ce profil :\nhttps://app.jobbbox.fr/desabonnement?t=abc",
      ].join("\n\n"),
    );
  });

  it("speaks English for an English email", () => {
    const text = renderEmail({ ...digest, language: "en", body: [{ action: { label: "Sign in to Jobbbox", url: "https://x/y" } }], footer: { reason: "Why." } }).text;
    expect(text).toBe("Hello,\n\nSign in to Jobbbox:\nhttps://x/y\n\nThe Jobbbox team\n\n--\nWhy.");
  });

  it("greets the Candidate by their Preferred Name when the email gives it, in both parts (#921)", () => {
    const named = renderEmail({ ...digest, greetingName: "Mimi" });
    expect(named.text.startsWith("Bonjour Mimi,\n\n")).toBe(true);
    expect(named.html).toContain(">Bonjour Mimi,</p>");
    expect(renderEmail({ ...digest, language: "en", greetingName: "Mimi" }).text.startsWith("Hello Mimi,\n\n")).toBe(true);
  });

  it("greets without a name when there is none, or only spaces, and escapes the name in the HTML", () => {
    expect(renderEmail({ ...digest, greetingName: null }).text.startsWith("Bonjour,\n\n")).toBe(true);
    expect(renderEmail({ ...digest, greetingName: "  " }).text.startsWith("Bonjour,\n\n")).toBe(true);
    expect(renderEmail({ ...digest, greetingName: "<b>Jo</b>" }).html).toContain(">Bonjour &lt;b&gt;Jo&lt;/b&gt;,</p>");
  });

  it("keeps the subject", () => {
    expect(renderEmail(digest).subject).toBe(digest.subject);
  });
});

describe("renderEmail: the HTML part", () => {
  const { html } = renderEmail(digest);

  it("is a whole document in the email's language, laid out in tables", () => {
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toContain('<html lang="fr"');
    expect(html).toContain("<table");
    expect(html).not.toMatch(/<div|display:\s*(flex|grid)/i);
  });

  it("draws the header: the logo, its symbol a hosted PNG named « Jobbbox », then the name in bold text (#988)", () => {
    const logo = /<img\b[^>]*>/.exec(html)![0];
    expect(logo).toContain(`src="${emailLogoUrl()}"`);
    expect(logo).toContain('alt="Jobbbox"');
    expect(logo).toContain(`width="${EMAIL_LOGO_SIZE}"`);
    expect(logo).toContain(`height="${EMAIL_LOGO_SIZE}"`);
    // The name beside it says what the image's alt text says: read once.
    expect(html).toMatch(/<td aria-hidden="true"[^>]*font-weight:700[^>]*>Jobbbox</);
    expect(html).not.toContain(">J<");
  });

  it("hosts the symbol at twice its size (@2x), on Jobbbox's own site, with no tracking", () => {
    const png = readFileSync(`apps/web/public${EMAIL_LOGO_PATH}`);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2 * EMAIL_LOGO_SIZE, 2 * EMAIL_LOGO_SIZE]);
    expect(emailLogoUrl({ APP_URL: "https://staging.jobbbox.ai" })).toBe(`https://staging.jobbbox.ai${EMAIL_LOGO_PATH}`);
    expect(emailLogoUrl({})).toBe(`https://jobbbox.ai${EMAIL_LOGO_PATH}`);
    expect(emailLogoUrl({ APP_URL: "https://jobbbox.ai" })).not.toContain("?");
  });

  it("draws the title, the text, each offer card and one primary button to its link", () => {
    expect(html).toContain("2 nouvelles offres pour « DAF »</h1>");
    expect(html).toContain("Votre coach a trouvé 2 nouvelles offres pour votre profil « DAF » :");
    expect(html).toContain('href="https://app.jobbbox.fr/offres/1"');
    expect(html).toContain("Acme Industrie, Lyon · score de correspondance : 92 / 100 · publiée le 20 octobre 2026");
    expect(html).toContain("Responsable financier");
    expect(html.match(/data-button="primary"/g)).toHaveLength(1);
    expect(html).toMatch(/<a [^>]*href="https:\/\/app\.jobbbox\.fr\/job-digests\/9"[^>]*data-button="primary"[^>]*>Voir ce Job Digest<\/a>/);
  });

  it("ends with the footer: why the email came, its unsubscribe link", () => {
    expect(html).toContain("Vous recevez cet e-mail parce que le Job Digest de votre profil « DAF » est activé.");
    expect(html).toMatch(/<a [^>]*href="https:\/\/app\.jobbbox\.fr\/desabonnement\?t=abc"[^>]*>Ne plus recevoir le Job Digest de ce profil<\/a>/);
  });

  it("takes its colours from the Design System tokens, inline", () => {
    for (const token of ["background", "surface", "border", "text", "secondary", "meta", "accent", "onAccent"] as const) {
      expect(html, token).toContain(designTokens.color[token].light);
    }
    expect(html).toContain(`font-size:${designTokens.density.confort.fontSize.body}px`);
  });

  it("stays legible in a mail client's dark mode: it declares both schemes and the dark token values", () => {
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain("prefers-color-scheme: dark");
    for (const token of ["background", "surface", "text", "accent", "onAccent"] as const) {
      expect(html, token).toContain(designTokens.color[token].dark);
    }
  });

  it("passes the mail-client lint", () => {
    expect(mailClientLint(html)).toEqual([]);
  });

  it("escapes what it is given", () => {
    const escaped = renderEmail({ ...digest, title: 'R&D <script>alert("x")</script>', body: [{ action: { label: "Go", url: 'https://x/?a=1&b="2"' } }] }).html;
    expect(escaped).toContain("R&amp;D &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(escaped).not.toContain("<script>");
    expect(escaped).toContain('href="https://x/?a=1&amp;b=&quot;2&quot;"');
  });

  it("draws a link block as a paragraph that leads to its page, beside the one primary button, in both parts (#818)", () => {
    const withLink = renderEmail({ ...digest, body: [...digest.body, { link: { label: "Il vous reste 3 offres à traiter", url: "https://app.jobbbox.fr/recherches" } }] });
    expect(withLink.html).toMatch(/<p [^>]*><a [^>]*href="https:\/\/app\.jobbbox\.fr\/recherches"[^>]*>Il vous reste 3 offres à traiter<\/a><\/p>/);
    expect(withLink.html.match(/data-button="primary"/g)).toHaveLength(1);
    expect(withLink.text).toContain("Voir ce Job Digest :\nhttps://app.jobbbox.fr/job-digests/9\n\nIl vous reste 3 offres à traiter :\nhttps://app.jobbbox.fr/recherches\n\nL'équipe Jobbbox");
    expect(mailClientLint(withLink.html)).toEqual([]);
    expect(() => renderEmail({ ...digest, body: [{ link: { label: "Go", url: "javascript:alert(1)" } }] })).toThrow(/http/);
  });

  it("refuses a second primary button, or a link that is not http(s)", () => {
    const action = { action: { label: "Go", url: "https://x" } };
    expect(() => renderEmail({ ...digest, body: [action, action] })).toThrow(/one primary button/);
    expect(() => renderEmail({ ...digest, body: [{ action: { label: "Go", url: "javascript:alert(1)" } }] })).toThrow(/http/);
  });
});

describe("renderEmail: a card's Entity Logo (ADR-0126, #1276)", () => {
  const card = (logo: EmailCard["logo"]): Email => ({ ...digest, body: [{ card: { title: "DAF H/F", subtitle: "Acme Industrie, Lyon", url: "https://app.jobbbox.fr/offres/1", logo } }] });
  const images = (html: string) => [...html.matchAll(/<img\b[^>]*>/g)].map(([image]) => image);
  const entityImages = (html: string) => images(html).filter((image) => image.includes("/logos/d/"));

  it("draws the logo Jobbbox serves for the domain left of the title, 24 px on a white tile, decorative", () => {
    const { html } = renderEmail(card({ name: "Acme Industrie", domain: "acme.fr", stored: true }));
    const [logo] = entityImages(html);
    expect(logo).toBe(`<img src="${emailEntityLogoUrl("acme.fr")}" width="24" height="24" alt="" role="presentation" style="display:block;width:24px;height:24px;border:0;outline:none">`);
    expect(html.indexOf(logo!)).toBeLessThan(html.indexOf(">DAF H/F</a>"));
    expect(html).toMatch(new RegExp(`<td [^>]*background-color:${designTokens.color.logoTile.light}[^>]*>${logo!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</td>`));
    expect(mailClientLint(html)).toEqual([]);
  });

  it("serves it from Jobbbox's own site, the same address for every recipient: nothing names the Candidate, the email or the sending", () => {
    expect(emailEntityLogoUrl("acme.fr", { APP_URL: "https://staging.jobbbox.ai" })).toBe("https://staging.jobbbox.ai/logos/d/acme.fr.png?s=64");
    expect(emailEntityLogoUrl("acme.fr", {})).toBe("https://jobbbox.ai/logos/d/acme.fr.png?s=64");
    const forMimi = renderEmail({ ...card({ name: "Acme Industrie", domain: "acme.fr", stored: true }), greetingName: "Mimi", footer: { reason: "r", link: { label: "x", url: "https://x/?token=mimi" } } });
    const forJo = renderEmail({ ...card({ name: "Acme Industrie", domain: "acme.fr", stored: true }), greetingName: "Jo", footer: { reason: "r", link: { label: "x", url: "https://x/?token=jo" } } });
    expect(entityImages(forMimi.html)).toEqual(entityImages(forJo.html));
    const src = new URL(/src="([^"]+)"/.exec(entityImages(forMimi.html)[0]!)![1]!.replace(/&amp;/g, "&"));
    expect([...src.searchParams.keys()]).toEqual(["s"]);
    expect(src.pathname).toBe("/logos/d/acme.fr.png");
  });

  it("draws the Monogram in HTML, no image, for an entity with no domain: its initials on its colour", () => {
    const { html } = renderEmail(card({ name: "Acme Industrie" }));
    const { initials, colour } = monogramOf("Acme Industrie");
    expect(entityImages(html)).toEqual([]);
    expect(images(html)).toHaveLength(1);
    expect(html).toMatch(new RegExp(`<td [^>]*class="jb-${colour}"[^>]*background-color:${designTokens.color[colour].light}[^>]*color:${designTokens.color.onMonogram.light}[^>]*>${initials}</td>`));
    expect(mailClientLint(html)).toEqual([]);
  });

  it("draws no image for a domain with no logo stored when the email is rendered: its Monogram, its colour drawn from the domain", () => {
    const { html } = renderEmail(card({ name: "Acme Industrie", domain: "acme.fr", stored: false }));
    expect(entityImages(html)).toEqual([]);
    expect(html).not.toContain("acme.fr");
    const { initials, colour } = monogramOf("Acme Industrie", "acme.fr");
    expect(html).toMatch(new RegExp(`class="jb-${colour}"[^>]*>${initials}</td>`));
  });

  it("gives the Monogram its dark colours where the client follows prefers-color-scheme", () => {
    const { html } = renderEmail(card({ name: "Acme Industrie" }));
    const { colour } = monogramOf("Acme Industrie");
    expect(html).toContain(`.jb-${colour}{background-color:${designTokens.color[colour].dark} !important;color:${designTokens.color.onMonogram.dark} !important;border-color:${designTokens.color.border.dark} !important}`);
  });

  it("draws only the name's letters as initials, and leaves the text part as it was", () => {
    expect(renderEmail(card({ name: "<b> & co" })).html).toMatch(/class="jb-monogram\d"[^>]*>BC<\/td>/);
    const without = renderEmail(card(undefined)).text;
    expect(renderEmail(card({ name: "Acme Industrie", domain: "acme.fr", stored: true })).text).toBe(without);
    expect(renderEmail(card({ name: "Acme Industrie" })).text).toBe(without);
  });

  it("leaves a card without one as it was: no tile beside its title", () => {
    const { html } = renderEmail(card(undefined));
    expect(html).not.toMatch(/class="jb-monogram\d"/);
    expect(entityImages(html)).toEqual([]);
  });
});

describe("withSenderAddress", () => {
  it("writes the sender's address in the footer", () => {
    const html = withSenderAddress(renderEmail(digest).html, "Jobbbox <hello@jobbbox.ai>");
    expect(html).toMatch(/hello@jobbbox\.ai<\/span>\s*<\/td>/);
  });
});
