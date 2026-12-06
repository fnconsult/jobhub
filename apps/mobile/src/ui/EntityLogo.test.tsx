import { designTokens } from "@jobhub/shared/design/tokens";
import { Dimensions, StyleSheet } from "react-native";
import { webAddress } from "../navigation/links";
import { monogramOf } from "@jobhub/shared/entity-logo";
import { fireEvent, screen } from "@testing-library/react-native";
import { colorsFor } from "../theme/colors";
import { renderInApp, setWindow } from "../testing";
import { WEB_APP_URL } from "../web-app-url";
import { AppText, CappedTextScale } from "./AppText";
import { employerEntity, EntityLogo, LogoLine, SiteGlyph, siteEntity } from "./EntityLogo";

const LIGHT = colorsFor("light");
const DARK = colorsFor("dark");
const scheme = { current: "light" as "light" | "dark" };
jest.mock("react-native/Libraries/Utilities/useColorScheme", () => ({ __esModule: true, default: () => scheme.current }));
const hidden = { includeHiddenElements: true } as const;
const tile = () => screen.getByTestId("entity-logo", hidden);
const image = () => screen.queryByTestId("entity-logo-image", hidden);
const styleOf = (element: ReturnType<typeof tile>) => Object.assign({}, ...[element.props.style].flat(Infinity).filter(Boolean));

beforeEach(() => {
  scheme.current = "light";
  setWindow({ width: 390, height: 844, fontScale: 1 });
});

describe("EntityLogo in the app (ADR-0126, #1267)", () => {
  it("shows the logo Jobbbox serves for the entity's domain, from Jobbbox's origin, at 128 px, on the fixed light tile", async () => {
    await renderInApp(<EntityLogo name="Groupe Sorelis" domain="sorelis.fr" size="md" />);
    expect(image()!.props.source).toMatchObject({ uri: `${WEB_APP_URL}/logos/d/sorelis.fr.png?s=128` });
    expect(styleOf(tile())).toMatchObject({ width: 24, height: 24, backgroundColor: LIGHT.logoTile, borderColor: LIGHT.border });
  });

  it("keeps its light tile in the dark theme, most logos being drawn for white; a Monogram takes the dark theme's colour", async () => {
    scheme.current = "dark";
    const logo = await renderInApp(<EntityLogo name="Groupe Sorelis" domain="sorelis.fr" size="md" />);
    expect(styleOf(tile())).toMatchObject({ backgroundColor: DARK.logoTile, borderColor: DARK.border });
    expect(DARK.logoTile).toBe(LIGHT.logoTile);
    await logo.unmount();
    await renderInApp(<EntityLogo name="Groupe Sorelis" size="md" />);
    expect(styleOf(tile())).toMatchObject({ backgroundColor: DARK[monogramOf("Groupe Sorelis").colour] });
    expect(styleOf(screen.getByText("GS", hidden))).toMatchObject({ color: DARK.onMonogram });
  });

  it("never asks another host than Jobbbox's, whatever the domain it is given", async () => {
    for (const domain of ["evil.example/@attacker.test", "//attacker.test", "attacker.test#", "attacker.test?x=1"]) {
      const { unmount } = await renderInApp(<EntityLogo name="Acme" domain={domain} size="md" />);
      const uri = new URL(image()!.props.source.uri);
      expect(uri.origin).toBe(new URL(WEB_APP_URL).origin);
      expect(uri.pathname.startsWith("/logos/d/")).toBe(true);
      await unmount();
    }
  });

  it("is hidden from VoiceOver and TalkBack: the name beside it says what it is", async () => {
    for (const domain of ["sorelis.fr", null]) {
      const { unmount } = await renderInApp(<EntityLogo name="Groupe Sorelis" domain={domain} size="sm" />);
      expect(tile().props.accessible).toBe(false);
      expect(tile().props.importantForAccessibility).toBe("no-hide-descendants");
      expect(screen.queryByTestId("entity-logo")).toBeNull();
      expect(screen.queryByText("GS")).toBeNull();
      await unmount();
    }
  });

  it("shows the Monogram with no domain: the name's initials on the colour its name hashes to, its words in onMonogram", async () => {
    await renderInApp(<EntityLogo name="Groupe Sorelis" size="lg" />);
    expect(image()).toBeNull();
    const { colour } = monogramOf("Groupe Sorelis");
    expect(styleOf(tile())).toMatchObject({ width: 32, height: 32, backgroundColor: LIGHT[colour] });
    const initials = screen.getByText("GS", hidden);
    expect(styleOf(initials)).toMatchObject({ color: LIGHT.onMonogram });
  });

  it("falls back on the Monogram when the logo fails to load (none stored: a 404), its colour drawn from the domain", async () => {
    await renderInApp(<EntityLogo name="Groupe Sorelis" domain="sorelis.fr" size="md" />);
    await fireEvent(image()!, "error");
    expect(image()).toBeNull();
    expect(screen.getByText("GS", hidden)).toBeTruthy();
    expect(styleOf(tile())).toMatchObject({ backgroundColor: LIGHT[monogramOf("Groupe Sorelis", "sorelis.fr").colour] });
  });

  it("tries the logo again when it is given another domain", async () => {
    const view = await renderInApp(<EntityLogo name="Acme" domain="acme.test" size="md" />);
    await fireEvent(image()!, "error");
    await view.rerender(<EntityLogo name="Acme" domain="acme.example" size="md" />);
    expect(image()!.props.source).toMatchObject({ uri: `${WEB_APP_URL}/logos/d/acme.example.png?s=128` });
  });

  it("takes one or two initials, and the same colour for the same name every time", async () => {
    for (const [name, initials] of [["Sorelis", "S"], ["Banque Populaire Rives de Paris", "BP"], ["école centrale", "ÉC"]] as const) {
      const first = await renderInApp(<EntityLogo name={name} size="md" />);
      const colour = styleOf(tile()).backgroundColor;
      expect(screen.getByText(initials, hidden)).toBeTruthy();
      await first.unmount();
      const again = await renderInApp(<EntityLogo name={name} size="md" />);
      expect(styleOf(tile()).backgroundColor).toBe(colour);
      await again.unmount();
    }
  });

  it("grows with the system's text size (Dynamic Type), up to twice its size, or as the text beside it is capped", async () => {
    setWindow({ width: 390, height: 844, fontScale: 1.5 });
    const scaled = await renderInApp(<EntityLogo name="Acme" domain="acme.fr" size="md" />);
    expect(styleOf(tile())).toMatchObject({ width: 36, height: 36 });
    await scaled.unmount();

    // iOS's largest accessibility size (AX5): the logo stops at twice its size, beside a name that wraps.
    setWindow({ width: 320, height: 568, fontScale: 3.1 });
    const largest = await renderInApp(<EntityLogo name="Acme" domain="acme.fr" size="md" />);
    expect(styleOf(tile())).toMatchObject({ width: 48, height: 48 });
    await largest.unmount();

    await renderInApp(
      <CappedTextScale scale={1.25}>
        <EntityLogo name="Acme" size="lg" />
      </CappedTextScale>,
    );
    expect(styleOf(tile())).toMatchObject({ width: 40, height: 40 });
    // Its initials are drawn at the tile's size: the system does not scale them again.
    expect(screen.getByText("A", hidden).props.allowFontScaling).toBe(false);
  });
});

describe("a Provenance site's logo: its logo, else its 🌐, never a Monogram (ADR-0129)", () => {
  const glyph = () => screen.queryByTestId("site-glyph", hidden);

  it("shows its 🌐 while its logo loads, unseen, then the logo alone on its light tile", async () => {
    await renderInApp(<EntityLogo name="apec.fr" domain="apec.fr" size="xs" fallback={<SiteGlyph />} />);
    expect(glyph()).toHaveTextContent("🌐");
    expect(styleOf(image()!)).toMatchObject({ opacity: 0 });
    expect(styleOf(tile())).toMatchObject({ backgroundColor: "transparent" });
    await fireEvent(image()!, "load");
    expect(glyph()).toBeNull();
    expect(styleOf(image()!).opacity).toBeUndefined();
    expect(styleOf(tile())).toMatchObject({ backgroundColor: LIGHT.logoTile });
  });

  it("keeps its 🌐 when no logo is stored (a 404), and with no domain: no initials, no Monogram colour", async () => {
    const stored = await renderInApp(<EntityLogo name="apec.fr" domain="apec.fr" size="xs" fallback={<SiteGlyph />} />);
    await fireEvent(image()!, "error");
    expect(image()).toBeNull();
    expect(glyph()).toHaveTextContent("🌐");
    expect(screen.queryByText("A", hidden)).toBeNull();
    expect(styleOf(tile())).toMatchObject({ backgroundColor: "transparent" });
    await stored.unmount();

    await renderInApp(<EntityLogo name="192.168.1.10" domain={null} size="xs" fallback={<SiteGlyph />} />);
    expect(image()).toBeNull();
    expect(glyph()).toHaveTextContent("🌐");
    expect(screen.queryByText("1", hidden)).toBeNull();
  });
});

describe("a site's entity (#1267, as on the web #1269)", () => {
  it("reads a web address by its host, even with an @ in its path or query", () => {
    expect(siteEntity("https://www.indeed.fr/viewjob?contact=rh@acme.example")).toEqual({ name: "indeed.fr", domain: "indeed.fr" });
    expect(siteEntity("https://medium.com/@acme/post")).toEqual({ name: "medium.com", domain: "medium.com" });
  });

  it("is the domain it is named by, www. removed, from a host, a web address or an email address", () => {
    expect(siteEntity("https://www.indeed.fr/viewjob?jk=1")).toEqual({ name: "indeed.fr", domain: "indeed.fr" });
    expect(siteEntity("alertes.apec.fr")).toEqual({ name: "alertes.apec.fr", domain: "alertes.apec.fr" });
    expect(siteEntity("offres@hellowork.com")).toEqual({ name: "hellowork.com", domain: "hellowork.com" });
  });

  it("has no logo, only its Monogram, for a shared sending platform or what is no public domain", () => {
    expect(siteEntity("em12.sendgrid.net")).toEqual({ name: "em12.sendgrid.net", domain: null });
    expect(siteEntity("http://192.168.1.10/offre")).toEqual({ name: "http://192.168.1.10/offre", domain: null });
  });
});

describe("a Job Offer's employer, and the line that names an entity (#1267)", () => {
  it("is its employer's name and Official domain; none when it names no employer", () => {
    expect(employerEntity({ employer: "Aéroline", employerDomain: "aeroline.fr" })).toEqual({ name: "Aéroline", domain: "aeroline.fr" });
    expect(employerEntity({ employer: "Aéroline" })).toEqual({ name: "Aéroline", domain: null });
    expect(employerEntity({ employer: null, employerDomain: "aeroline.fr" })).toBeUndefined();
  });

  it("puts the entity's logo before its words, which wrap beside it; its words alone without an entity", async () => {
    setWindow({ width: 320, height: 568, fontScale: 3.1 });
    const line = await renderInApp(
      <LogoLine entity={{ name: "Aéroline", domain: "aeroline.fr" }}>
        <AppText>Aéroline · Toulouse</AppText>
      </LogoLine>,
    );
    expect(screen.getByTestId("entity-logo", hidden)).toBeTruthy();
    expect(styleOf(screen.getByText("Aéroline · Toulouse").parent!)).toMatchObject({ flexShrink: 1 });
    await line.unmount();
    await renderInApp(
      <LogoLine entity={undefined}>
        <AppText>Toulouse</AppText>
      </LogoLine>,
    );
    expect(screen.queryByTestId("entity-logo", hidden)).toBeNull();
    expect(screen.getByText("Toulouse")).toBeTruthy();
  });
});

const mainTile = () => screen.getByTestId("entity-logo", { includeHiddenElements: true });
const mainImage = () => screen.queryByTestId("entity-logo-image", { includeHiddenElements: true });
const initials = () => screen.queryByTestId("entity-logo-initials", { includeHiddenElements: true });

describe("EntityLogo in the app, a size in points (ADR-0126 point 1, #1271)", () => {
  it("asks Jobbbox's own origin for the logo of the entity's Official domain, never a third party", async () => {
    await renderInApp(<EntityLogo name="Mistral AI" domain="mistral.ai" size={16} />);
    expect(mainImage()!.props.source).toEqual(expect.objectContaining({ uri: webAddress("/logos/d/mistral.ai.png?s=128") }));
    expect(mainImage()!.props.source.uri.startsWith(webAddress("/logos/d/"))).toBe(true);
    // In points, scaled with the system's text size, as the name beside it is (ADR-0076).
    const side = Math.round(16 * Dimensions.get("window").fontScale);
    expect(StyleSheet.flatten(mainTile().props.style)).toEqual(expect.objectContaining({ width: side, height: side, backgroundColor: designTokens.color.logoTile.light }));
  });

  it("is hidden from screen readers: the name beside it says what it is", async () => {
    await renderInApp(<EntityLogo name="Mistral AI" domain="mistral.ai" size={16} />);
    expect(mainTile().props.accessible).toBe(false);
    expect(mainTile().props.importantForAccessibility).toBe("no-hide-descendants");
    expect(screen.queryByTestId("entity-logo")).toBeNull();
  });

  it("shows the Monogram with no domain: the name's initials on the colour its name hashes to", async () => {
    await renderInApp(<EntityLogo name="Groupe Sorelis" size={24} />);
    expect(mainImage()).toBeNull();
    expect(initials()!.props.children).toBe("GS");
    const colour = monogramOf("Groupe Sorelis").colour;
    expect(StyleSheet.flatten(mainTile().props.style).backgroundColor).toBe(designTokens.color[colour].light);
  });

  it("falls back on the Monogram when the logo fails to load (none stored: a 404)", async () => {
    await renderInApp(<EntityLogo name="Mistral AI" domain="mistral.ai" size={16} />);
    await fireEvent(mainImage()!, "error");
    expect(mainImage()).toBeNull();
    expect(initials()!.props.children).toBe("MA");
  });
});
