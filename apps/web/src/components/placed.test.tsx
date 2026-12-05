// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { placed } from "./placed";

describe("placed: a node where its sentence names it (#1269)", () => {
  it("puts the node where the translation put its value, whatever the word order", () => {
    const fr = render(<p>{placed((mark) => `Autre : ${mark}, le 5 novembre`, <b>apec.fr</b>)}</p>).container;
    expect(fr.innerHTML).toBe("<p>Autre : <b>apec.fr</b>, le 5 novembre</p>");
    const en = render(<p>{placed((mark) => `${mark} was ignored`, <b>apec.fr</b>)}</p>).container;
    expect(en.innerHTML).toBe("<p><b>apec.fr</b> was ignored</p>");
  });

  it("puts the node after a sentence that does not name it", () => {
    const { container } = render(<p>{placed(() => "Ignoré", <b>apec.fr</b>)}</p>);
    expect(container.innerHTML).toBe("<p>Ignoré<b>apec.fr</b></p>");
  });
});
