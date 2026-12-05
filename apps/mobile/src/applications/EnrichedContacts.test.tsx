import type { EnrichedContactsResponse } from "@jobhub/shared/reads";
import { screen } from "@testing-library/react-native";
import { webAddress } from "../navigation/links";
import { renderInApp } from "../testing";
import { EnrichedContacts } from "./EnrichedContacts";

const CONTACTS: EnrichedContactsResponse = {
  enabled: true,
  searchable: true,
  shared: false,
  searching: false,
  found: [],
  contacts: [
    {
      id: "c1",
      name: "Camille Martin",
      jobTitle: "Responsable du recrutement",
      emails: ["camille.martin@atelier-exemple.test"],
      phones: [],
      reachedAt: "2026-12-01T10:00:00.000Z",
      outdated: false,
      note: null,
      source: { provider: "kaspr", retrievedAt: "2026-12-01T10:00:00.000Z" },
    },
  ],
};

describe("an Application's Enriched Contacts, in the app (#691)", () => {
  afterEach(() => jest.restoreAllMocks());

  it("names the provider their details came from with its Entity Logo, from Jobbbox's own origin (ADR-0126 point 5, #1271)", async () => {
    jest.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      new URL(String(input)).pathname === "/api/applications/a1/enriched-contacts" ? Response.json(CONTACTS) : Response.json({ error: "not_found" }, { status: 404 }),
    );
    await renderInApp(<EnrichedContacts applicationId="a1" />);

    expect(await screen.findByText(/^Source : Kaspr/)).toBeOnTheScreen();
    const logo = screen.getByTestId("entity-logo-image", { includeHiddenElements: true });
    expect(logo.props.source).toEqual(expect.objectContaining({ uri: webAddress("/logos/d/kaspr.io.png?s=128") }));
  });
});
