import { describe, expect, it } from "vitest";
import { fixtureLogoFile } from "./entity-logos";

describe("the tests' fixture logos (ADR-0126)", () => {
  it("answer the address of a fixture's domain, at either size", () => {
    expect(fixtureLogoFile("http://localhost:3000/logos/d/atelier-exemple.test.png?s=64")).toBe("e2e/public/logos/d/atelier-exemple.test.png");
    expect(fixtureLogoFile("http://localhost:3000/logos/d/atelier-exemple.test.png?s=128")).toBe("e2e/public/logos/d/atelier-exemple.test.png");
  });

  it("leave any other logo to the app, and never read outside their folder", () => {
    expect(fixtureLogoFile("http://localhost:3000/logos/d/sorelis.fr.png?s=64")).toBeNull();
    expect(fixtureLogoFile("http://localhost:3000/logos/d/..%2F..%2Fpackage.json.png")).toBeNull();
    expect(fixtureLogoFile("http://localhost:3000/brand/logo.png")).toBeNull();
  });

  it("lend a fixture's file to a real domain the tests name, a vendor's, and to no other (#1271)", () => {
    const stand = { "mistral.ai": "atelier-exemple.test.png" };
    expect(fixtureLogoFile("http://localhost:3000/logos/d/mistral.ai.png?s=64", undefined, stand)).toBe("e2e/public/logos/d/atelier-exemple.test.png");
    expect(fixtureLogoFile("http://localhost:3000/logos/d/openai.com.png?s=64", undefined, stand)).toBeNull();
    expect(fixtureLogoFile("http://localhost:3000/logos/d/mistral.ai.png?s=64", undefined, { "mistral.ai": "../../package.json" })).toBeNull();
  });
});
