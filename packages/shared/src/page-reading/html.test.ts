import { describe, expect, it } from "vitest";
import { decodeEntities, holdsMarkup, htmlToText, jsonLdBlocks, mainHeading, metaRobots } from "./html";

/** An invented posting, as a site writes it in HTML. */
const POSTING =
  "<p>Rejoindre l'équipe Finance d'Exemple Industrie.</p><br /><p><b>Finalité du poste : </b></p>" +
  "<p>Vous tenez la comptabilité &amp; le reporting.</p><ul><li>Clôtures mensuelles</li><li>Budget &lt; 2 M€</li></ul>";

/** The same posting with its HTML escaped once more, as some sites' JSON-LD gives `description` (#1353). */
const escape = (html: string) => html.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const EXPECTED =
  "Rejoindre l'équipe Finance d'Exemple Industrie.\n\nFinalité du poste :\n\nVous tenez la comptabilité & le reporting.\n\n" +
  "• Clôtures mensuelles\n• Budget < 2 M€";

describe("htmlToText", () => {
  it("reads HTML into paragraphs, as before #1353", () => {
    expect(htmlToText(POSTING)).toBe(EXPECTED);
  });

  it("reads HTML escaped once more into the same paragraphs, with no tag left (#1353)", () => {
    const text = htmlToText(escape(POSTING));

    expect(text).toBe(EXPECTED);
    expect(text).not.toMatch(/<\/?[a-z][^>]*>/i);
  });

  it("reads HTML whose tags are escaped inside a real element the same way", () => {
    expect(htmlToText(`<div>${escape(POSTING)}</div>`)).toBe(EXPECTED);
  });

  it("converts escaped HTML one more time only, never in a loop: HTML escaped twice reads as it did before", () => {
    expect(htmlToText("&amp;lt;p&amp;gt;Exemple&amp;lt;/p&amp;gt;")).toBe("&lt;p&gt;Exemple&lt;/p&gt;");
  });

  it("leaves a text that only speaks of angle brackets intact", () => {
    for (const text of ["Salaire < 50 k€, prime > 3 k€", "C++ et C# exigés", "x <= y >= z", "Note : 4/5 <3"]) expect(htmlToText(text)).toBe(text);
  });

  it("leaves an escaped text that only speaks of angle brackets intact", () => {
    for (const text of ["Salaire < 50 k€, prime > 3 k€", "C++ et C# exigés", "Si a<b et c>d, alors x <= y", "Note : 4/5 <3"]) {
      expect(htmlToText(escape(text))).toBe(text);
      expect(htmlToText(`<p>${escape(text)}</p>`)).toBe(text);
    }
  });

  it("keeps a link or an address between angle brackets on the extra pass, as Email intake writes an anchor", () => {
    const html =
      "<p>Nouvelle offre : Contrôleur de gestion &lt;https://carrieres.exemple.example/offres/42&gt;</p>" +
      "<p>Contact : Service RH &lt;rh@exemple.example&gt;</p><p>Extrait : &lt;p&gt;Vous pilotez le budget.&lt;/p&gt;</p>";

    expect(htmlToText(html)).toBe(
      "Nouvelle offre : Contrôleur de gestion <https://carrieres.exemple.example/offres/42>\n\nContact : Service RH <rh@exemple.example>\n\n" +
        "Extrait :\n\nVous pilotez le budget.",
    );
  });

  it("keeps a link between angle brackets in HTML in clear, and still removes a namespaced tag (`<o:p>`)", () => {
    expect(htmlToText("<p>Voir l'offre <https://carrieres.exemple.example/offres/42><o:p></o:p></p>")).toBe(
      "Voir l'offre <https://carrieres.exemple.example/offres/42>",
    );
  });

  it("keeps a literal « < » inside a paragraph of real HTML", () => {
    expect(htmlToText("<p><b>Salaire < 50 k€</b> brut annuel</p>")).toBe("Salaire < 50 k€ brut annuel");
  });

  it("still reads a text in clear that looks like a tag as one: « a<b et c>d » loses « <b et c> », a known limit (#1368)", () => {
    expect(htmlToText("Si a<b et c>d, alors x <= y")).toBe("Si a d, alors x <= y");
  });
});

describe("decodeEntities", () => {
  it("decodes HTML5 named entities, Latin-1 and typographic ones", () => {
    expect(decodeEntities("Ing&eacute;nieur &agrave; Exempleville &ndash; 45&nbsp;k&euro; &laquo;&nbsp;senior&nbsp;&raquo;")).toBe(
      "Ingénieur à Exempleville – 45 k€ « senior »",
    );
    expect(decodeEntities("l&rsquo;&eacute;quipe &mdash; &ldquo;R&amp;D&rdquo; &hellip; &bull; &ccedil;a &oelig;uvre &times;2 &deg;C &copy;")).toBe(
      "l’équipe — “R&D” … • ça œuvre ×2 °C ©",
    );
  });

  it("tells capitals from small letters, as HTML does", () => {
    expect(decodeEntities("&Eacute;quipe &Agrave; &OElig; &eacute;")).toBe("Équipe À Œ é");
  });

  it("leaves an entity it does not know as it is", () => {
    expect(decodeEntities("R&D &inconnue; &amp")).toBe("R&D &inconnue; &amp");
  });
});

describe("htmlToText and named entities", () => {
  it("decodes a named entity escaped once more, in a text or in HTML", () => {
    expect(htmlToText("Ing&amp;eacute;nieur")).toBe("Ingénieur");
    expect(htmlToText("<p>Ing&amp;eacute;nieur</p>")).toBe("Ingénieur");
    expect(htmlToText("&lt;p&gt;Ing&amp;eacute;nieur&lt;/p&gt;")).toBe("Ingénieur");
    expect(htmlToText("5 ans d&amp;rsquo;expérience")).toBe("5 ans d’expérience");
  });

  it("goes one extra pass only, never in a loop, and that pass never decodes an &amp; (the outcome is the one written here)", () => {
    // Escaped three times: decoded once; the extra pass finds only « &amp; », which it leaves, so it reads decoded once.
    expect(htmlToText("&amp;amp;amp;eacute;")).toBe("&amp;amp;eacute;");
    // Escaped twice: decoded once, and the « &amp; » left is not decoded again.
    expect(htmlToText("Ing&amp;amp;eacute;nieur")).toBe("Ing&amp;eacute;nieur");
    // HTML escaped once whose entity is escaped once more: the extra pass reads the HTML, and nothing goes further.
    expect(htmlToText("&lt;p&gt;Ing&amp;amp;eacute;nieur&lt;/p&gt;")).toBe("Ing&eacute;nieur");
  });

  it("never turns an escaped « < » into a tag on the extra pass", () => {
    expect(htmlToText("Ing&amp;eacute;nieur &amp;lt;senior&amp;gt;")).toBe("Ingénieur &lt;senior&gt;");
  });
});

describe("htmlToText and lists", () => {
  it("writes each list item on its own line after a bullet, the items of a list together", () => {
    expect(htmlToText("<p>Vos missions :</p><ul><li>Piloter le budget</li><li>Animer les clôtures</li></ul><p>Poste basé à Exempleville.</p>")).toBe(
      "Vos missions :\n\n• Piloter le budget\n• Animer les clôtures\n\nPoste basé à Exempleville.",
    );
  });

  it("keeps the items of an indented list together, and a paragraph inside an item on the bullet's line", () => {
    const html = "<ol>\n  <li><p>Clôturer les comptes</p></li>\n  <li>Préparer<br>le budget</li>\n  <li>Suivre la trésorerie\n</ol>";
    expect(htmlToText(html)).toBe("• Clôturer les comptes\n• Préparer le budget\n• Suivre la trésorerie");
  });

  it("flattens a list inside an item into the same list", () => {
    expect(htmlToText("<ul><li>Finance<ul><li>Budget</li></ul></li><li>Achats</li></ul>")).toBe("• Finance\n• Budget\n• Achats");
  });
});

describe("holdsMarkup", () => {
  it("is true of a text holding HTML tags in clear", () => {
    expect(holdsMarkup("<p>Rejoindre l'équipe.</p><br /><p><b>Finalité du poste : </b></p>")).toBe(true);
    expect(holdsMarkup("Première ligne<br>Seconde ligne")).toBe(true);
  });

  it("is false of a text that only speaks of angle brackets", () => {
    for (const text of ["Salaire < 50 k€", "C++", "Si a<b et c>d", "<3", "x <= y >= z"]) expect(holdsMarkup(text)).toBe(false);
  });
});

describe("htmlToText on page sources it does not control", () => {
  /** Long runs of white space or of list tags, with or without a list: each is read in linear time, never quadratic. */
  const SOURCES = {
    "a paragraph, then white space": "<p>a</p>" + "\n".repeat(200_000),
    "white space alone": "\n".repeat(200_000),
    "a list item, then white space": "<li>" + " ".repeat(200_000),
    "closing list tags, one after the other": "</li>".repeat(40_000),
    "closing list tags between white space": "</li> \n".repeat(30_000) + "<li>a",
    "list items between white space": "<ul>" + "<li>a \n ".repeat(30_000) + "</ul>",
    "list item tags never closed by >": "<li".repeat(20_000),
    "paragraph tags never closed by >": "<p".repeat(20_000),
    "escaped list item tags never closed by >, after markup": "&lt;/p&gt;" + "&lt;li".repeat(20_000),
    "escaped paragraph tags never closed by >, after markup": "&lt;/p&gt;" + "&lt;p".repeat(20_000),
    "script tags never closed": "<script".repeat(20_000),
    "style tags never closed": "<style>".repeat(20_000),
    "comments never closed": "<!--".repeat(20_000),
  };

  for (const [name, source] of Object.entries(SOURCES)) {
    it(`reads ${name} in well under a second`, () => {
      const start = performance.now();
      htmlToText(source);
      expect(performance.now() - start).toBeLessThan(1_000);
    });
  }
});

describe("htmlToText and a tag whose attribute holds « < » (#1370)", () => {
  it("leaves a block's tag whose attribute holds « < » in the text, as a known limit", () => {
    expect(htmlToText('<p title="a<b">texte</p><p>suite</p>')).toBe('<p title="a<b">texte\n\nsuite');
  });
});

describe("mainHeading, jsonLdBlocks and metaRobots on page sources they do not control (#1370)", () => {
  /** As many element names as asked: `a` to `z`, then `aa`, `ab`… */
  const names = (count: number) =>
    Array.from({ length: count }, (_, index) => {
      let name = "";
      for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) name = String.fromCharCode(97 + ((rest - 1) % 26)) + name;
      return name;
    });

  /** Long runs of tags never closed: each is read in linear time, never quadratic. */
  const SOURCES: Record<string, [(html: string) => unknown, string]> = {
    "mainHeading: script tags never closed": [mainHeading, "<script".repeat(20_000)],
    "mainHeading: comments never closed": [mainHeading, "<!--".repeat(20_000)],
    "mainHeading: h1 tags never closed by >": [mainHeading, "<h1".repeat(20_000)],
    "mainHeading: h1 elements never closed": [mainHeading, "<h1>".repeat(20_000)],
    "mainHeading: tags with a role never closed by >": [mainHeading, "<div role".repeat(20_000)],
    "mainHeading: main tags never closed by >": [mainHeading, "<main".repeat(20_000)],
    "mainHeading: banners never closed": [mainHeading, '<div role="banner">'.repeat(20_000)],
    "mainHeading: headers never closed": [mainHeading, "<header>".repeat(20_000)],
    "mainHeading: banners of as many names, never closed": [mainHeading, names(20_000).map((name) => `<${name} role=banner>`).join("")],
    "mainHeading: a tag with many roles, never closed by >": [mainHeading, "<div" + ' role="main"'.repeat(20_000)],
    "jsonLdBlocks: script tags never closed by >": [jsonLdBlocks, "<script".repeat(20_000)],
    "jsonLdBlocks: JSON-LD blocks never closed": [jsonLdBlocks, '<script type="application/ld+json">'.repeat(20_000)],
    "jsonLdBlocks: a script tag with many types, never closed by >": [jsonLdBlocks, "<script" + ' type="application/ld+json"'.repeat(20_000)],
    "metaRobots: meta tags never closed by >": [metaRobots, "<meta".repeat(20_000)],
  };

  for (const [name, [read, source]] of Object.entries(SOURCES)) {
    it(`reads ${name} in well under a second`, () => {
      const start = performance.now();
      read(source);
      expect(performance.now() - start).toBeLessThan(1_000);
    });
  }
});

describe("mainHeading, jsonLdBlocks and metaRobots on a well-formed page (#1370)", () => {
  const PAGE =
    '<html><head><meta name="robots" content="NoIndex, follow"><meta name="description" content="Offre">' +
    '<meta content="noarchive" name="jobbboxbot"><script type="application/ld+json">{"@type":"JobPosting"}</script>' +
    '<script>var t = "<h1>Pas un titre</h1>";</script><style>h1 { color: red }</style></head><body>' +
    '<header><h1>Un slogan</h1></header><nav><h1>Menu</h1></nav><div role="banner"><h1>Bannière</h1></div>' +
    "<!-- <h1>Commentaire</h1> --><h1 class=\"titre\">  Chef de projet <b>Data</b> &amp; IA </h1>" +
    '<SCRIPT TYPE=application/ld+json>{"@type":"Organization"}</SCRIPT ></body></html>';

  it("reads the heading outside the banner, scripts and comments", () => {
    expect(mainHeading(PAGE)).toBe("Chef de projet Data & IA");
  });

  it("reads the heading inside <main> or role=\"main\" first", () => {
    expect(mainHeading('<h1>Ailleurs</h1><main id="m"><h1>Dans main</h1></main>')).toBe("Dans main");
    expect(mainHeading('<h1>Ailleurs</h1><div class="c" role=\'main\'><h1>Dans le rôle</h1></div>')).toBe("Dans le rôle");
  });

  it("keeps a « < » written bare in the heading's text", () => {
    expect(mainHeading("<h1>Salaire < 40 k€ <b>Paris</b></h1>")).toBe("Salaire < 40 k€ Paris");
  });

  it("reads every JSON-LD block", () => {
    expect(jsonLdBlocks(PAGE)).toEqual(['{"@type":"JobPosting"}', '{"@type":"Organization"}']);
  });

  it("reads every robots meta, lower-cased", () => {
    expect(metaRobots(PAGE)).toEqual(["noindex, follow", "noarchive"]);
  });
});
