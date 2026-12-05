import { describe, expect, it } from "vitest";
import { homePageIcons, manifestIcons } from "./icons";

// Invented home pages and web manifests: the shapes sites give, nothing copied from a real one.
const HOME = "https://www.acme.fr/";

describe("the icons a home page names (ADR-0126)", () => {
  it("lists its apple-touch-icons, its web manifest and its icons, each list largest first, as absolute addresses", () => {
    const html = `<!doctype html><html><head>
      <link rel="icon" href="/favicon-16.png" sizes="16x16" type="image/png">
      <link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
      <LINK REL="Shortcut Icon" HREF="/favicon.ico">
      <link rel="apple-touch-icon" href="/apple-120.png" sizes="120x120">
      <link rel="apple-touch-icon" sizes="180x180" href="https://cdn.acme.fr/apple-180.png">
      <link rel="apple-touch-icon-precomposed" href="apple-57.png" sizes="57x57">
      <link rel="manifest" href="/site.webmanifest">
      <link rel="stylesheet" href="/style.css">
    </head><body><link rel="icon" href="/late.png"></body></html>`;
    expect(homePageIcons(html, HOME)).toEqual({
      appleTouchIcons: ["https://cdn.acme.fr/apple-180.png", "https://www.acme.fr/apple-120.png", "https://www.acme.fr/apple-57.png"],
      manifest: "https://www.acme.fr/site.webmanifest",
      icons: ["https://www.acme.fr/favicon-32.png", "https://www.acme.fr/favicon-16.png", "https://www.acme.fr/favicon.ico"],
    });
  });

  it("puts a vector icon first: it has every size", () => {
    const html = `<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" type="image/svg+xml" href="/icon.svg"><link rel="icon" href="/big.png" sizes="192x192">`;
    expect(homePageIcons(html, HOME).icons).toEqual(["https://www.acme.fr/icon.svg", "https://www.acme.fr/big.png", "https://www.acme.fr/favicon.ico"]);
  });

  it("reads addresses against the page's <base>, unquoted attributes and entities included", () => {
    const html = `<base href="https://static.acme.fr/v2/"><link rel=apple-touch-icon href=touch.png?a=1&amp;b=2>`;
    expect(homePageIcons(html, HOME).appleTouchIcons).toEqual(["https://static.acme.fr/v2/touch.png?a=1&b=2"]);
  });

  it("leaves out what is not a web address, and names nothing when the page names nothing", () => {
    const html = `<link rel="icon" href="data:image/png;base64,AAAA"><link rel="icon" href="javascript:alert(1)"><link rel="apple-touch-icon" href="">`;
    expect(homePageIcons(html, HOME)).toEqual({ appleTouchIcons: [], manifest: null, icons: [] });
    expect(homePageIcons("<html></html>", HOME)).toEqual({ appleTouchIcons: [], manifest: null, icons: [] });
  });
});

describe("the icons a web manifest names (ADR-0126)", () => {
  const MANIFEST = "https://www.acme.fr/static/site.webmanifest";

  it("lists them largest first, read against the manifest's address, a maskable or monochrome one after the others", () => {
    const manifest = {
      name: "Acme",
      icons: [
        { src: "icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "icon-mono.png", sizes: "1024x1024", purpose: "monochrome" },
        { src: "icon-48.png", sizes: "48x48 32x32" },
      ],
    };
    expect(manifestIcons(manifest, MANIFEST)).toEqual([
      "https://www.acme.fr/static/icon-512.png",
      "https://www.acme.fr/static/icon-192.png",
      "https://www.acme.fr/static/icon-48.png",
      "https://www.acme.fr/icon-512-maskable.png",
    ]);
  });

  it("lists none from a manifest that is not one", () => {
    for (const manifest of [null, "text", 42, {}, { icons: "x" }, { icons: [null, { sizes: "48x48" }, { src: 3 }] }]) expect(manifestIcons(manifest, MANIFEST)).toEqual([]);
  });
});
