import { fireEvent, screen } from "@testing-library/react-native";
import { monogramOf } from "@jobhub/shared";
import { designTokens } from "@jobhub/shared/design/tokens";
import { Dimensions, StyleSheet } from "react-native";
import { renderInApp } from "../testing";
import { webAddress } from "../navigation/links";
import { EntityLogo } from "./EntityLogo";

const tile = () => screen.getByTestId("entity-logo", { includeHiddenElements: true });
const image = () => screen.queryByTestId("entity-logo-image", { includeHiddenElements: true });
const initials = () => screen.queryByTestId("entity-logo-initials", { includeHiddenElements: true });

describe("EntityLogo in the app (ADR-0126 point 1)", () => {
  it("asks Jobbbox's own origin for the logo of the entity's Official domain, never a third party", async () => {
    await renderInApp(<EntityLogo name="Mistral AI" domain="mistral.ai" size={16} />);
    expect(image()!.props.source).toEqual({ uri: webAddress("/logos/d/mistral.ai.png?s=128") });
    expect(image()!.props.source.uri.startsWith(webAddress("/logos/d/"))).toBe(true);
    // In points, scaled with the system's text size, as the name beside it is (ADR-0076).
    const side = Math.round(16 * Dimensions.get("window").fontScale);
    expect(StyleSheet.flatten(tile().props.style)).toEqual(expect.objectContaining({ width: side, height: side, backgroundColor: designTokens.color.logoTile.light }));
  });

  it("is hidden from screen readers: the name beside it says what it is", async () => {
    await renderInApp(<EntityLogo name="Mistral AI" domain="mistral.ai" size={16} />);
    expect(tile().props.accessible).toBe(false);
    expect(tile().props.importantForAccessibility).toBe("no-hide-descendants");
    expect(screen.queryByTestId("entity-logo")).toBeNull();
  });

  it("shows the Monogram with no domain: the name's initials on the colour its name hashes to", async () => {
    await renderInApp(<EntityLogo name="Groupe Sorelis" size={24} />);
    expect(image()).toBeNull();
    expect(initials()!.props.children).toBe("GS");
    const colour = monogramOf("Groupe Sorelis").colour;
    expect(StyleSheet.flatten(tile().props.style).backgroundColor).toBe(designTokens.color[colour].light);
  });

  it("falls back on the Monogram when the logo fails to load (none stored: a 404)", async () => {
    await renderInApp(<EntityLogo name="Mistral AI" domain="mistral.ai" size={16} />);
    await fireEvent(image()!, "error");
    expect(image()).toBeNull();
    expect(initials()!.props.children).toBe("MA");
  });
});
