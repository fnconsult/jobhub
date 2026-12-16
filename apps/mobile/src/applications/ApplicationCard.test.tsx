import type { ApplicationRow } from "@jobhub/shared/reads";
import { screen, userEvent, waitFor, within } from "@testing-library/react-native";
import { Linking } from "react-native";
import { Shell } from "../shell/Shell";
import { renderInApp, setWindow } from "../testing";
import { ApplicationCard } from "./ApplicationCard";

const navigate = jest.fn();

function row(id: string, overrides: Partial<ApplicationRow> = {}): ApplicationRow {
  return {
    id,
    title: `Poste ${id}`,
    employer: "Atlantique Agro",
    employerDomain: null,
    status: "applied",
    matchScore: 72,
    matchScoreCompared: null,
    toHandle: null,
    nextDeadline: null,
    expired: false,
    reportedByYou: false,
    archived: false,
    profileId: "p1",
    profileName: "Acheteuse",
    postedAt: "2026-12-03T09:00:00.000Z",
    savedAt: "2026-12-05T10:00:00.000Z",
    url: null,
    site: null,
    ...overrides,
  };
}

describe("an Application's card on Mes candidatures (#1325), as the web's", () => {
  beforeEach(() => navigate.mockClear());

  it("is named by its title, its employer and its status, and opens the Application (on its Fiche on a phone, #1334)", async () => {
    setWindow({ width: 375, height: 667 });
    await renderInApp(
      <Shell page={{ key: "/candidatures", title: "Mes candidatures", pane: "activite" }} navigate={navigate} paneContent={null} sidebar={() => null} onNewConversation={() => {}}>
        <ApplicationCard row={row("a1", { title: "Acheteuse industrielle" })} />
      </Shell>,
    );

    const card = screen.getByLabelText("Acheteuse industrielle, Atlantique Agro, Postulée");
    expect(within(card).getByText("Match Score 72")).toBeTruthy();
    await userEvent.press(within(card).getByRole("link", { name: "Acheteuse industrielle · Atlantique Agro" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/candidatures/a1"));
  });

  it("dates it by its Job Offer's publication, else by the day it was saved, then its next Interview, its Profile and what is à traiter", async () => {
    await renderInApp(
      <>
        <ApplicationCard row={row("a1", { title: "Publiée", postedAt: "2026-12-02T23:30:00.000Z", toHandle: "follow_up" })} />
        <ApplicationCard row={row("a2", { title: "Enregistrée", postedAt: null, status: "interview", nextDeadline: "2026-12-17T13:30:00.000Z", expired: true, reportedByYou: true })} />
      </>,
    );

    expect(within(screen.getByLabelText("Publiée, Atlantique Agro, Postulée")).getByText("Postulée · publiée le 3 déc. · Acheteuse · Relance prête")).toBeTruthy();
    expect(within(screen.getByLabelText("Enregistrée, Atlantique Agro, Entretien")).getByText("Entretien · enregistrée le 5 déc. · Entretien le 17 déc. · Acheteuse · Signalée indisponible")).toBeTruthy();
  });

  it("opens its offer's own address in the browser", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await renderInApp(<ApplicationCard row={row("a1", { title: "Acheteuse", url: "https://emploi.example.org/offre/1", site: "emploi.example.org" })} />);

    await userEvent.press(screen.getByRole("button", { name: /emploi\.example\.org/ }));
    expect(open).toHaveBeenCalledWith("https://emploi.example.org/offre/1");
  });
});
