import { describe, expect, it } from "vitest";
import { noIsolablePosting } from "./posting-isolation";

const TALENT_SPACE = "https://espace.talents-fictifs.example/talent/recommandations?jobId=J-2048&recommendationId=R-77";
const cards = (n: number) => Array.from({ length: n }, (_, i) => `<a href="/talent/recommandations?jobId=J-${i}">Poste fictif ${i}</a>`).join("");
const similar = Array.from({ length: 4 }, (_, i) => `<a href="/offres/poste-similaire-${i}">Poste similaire ${i}</a>`).join("");
const text = "Vous coordonnez le plan de sobriété énergétique des sites de la Société Imaginaire et suivez ses indicateurs. ".repeat(3);

describe("whether the server can tell one posting apart on a page (#1303)", () => {
  it("cannot on an app's empty shell", () => {
    expect(noIsolablePosting(`<html><body><div id="root"></div><script src="/app.js"></script></body></html>`, TALENT_SPACE)).toBe("app_shell");
    expect(noIsolablePosting(`<html><body><noscript>Enable JavaScript to run this app.</noscript><div id="app" data-v></div></body></html>`, "https://exemple.example/offres/x")).toBe("app_shell");
  });

  it("cannot on the list a posting named by the query alone opens over", () => {
    expect(noIsolablePosting(`<html><body><h1>Recommandé pour vous</h1>${cards(6)}</body></html>`, TALENT_SPACE)).toBe("listing");
  });

  it("may on a posting's own page, its similar offers below it, or a page stating one JobPosting", () => {
    expect(noIsolablePosting(`<html><body><main><h1>Chargée de mission</h1><p>${text}</p>${similar}</main></body></html>`, "https://carrieres.societe-imaginaire.example/offres/charge-de-mission")).toBeNull();
    expect(noIsolablePosting(`<html><body><main><h1>Chargée de mission</h1><p>${text}</p>${cards(2)}</main></body></html>`, TALENT_SPACE)).toBeNull();
    const jsonLd = `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Chargée de mission", description: text })}</script>`;
    expect(noIsolablePosting(`<html><head>${jsonLd}</head><body><div id="root"></div></body></html>`, TALENT_SPACE)).toBeNull();
  });
});
