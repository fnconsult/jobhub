import type { ReactNode } from "react";

/** A mark no translation holds: a character of the Private Use Area. */
const MARK = "\u{E000}";

/**
 * A translated sentence with `node` where it names its value, whatever the language's word order: a site with its logo
 * in « Autre : <site>, le 5 novembre » (#1269). `translate` is given the mark to interpolate in the value's place.
 *
 *   placed((mark) => t("emailIntake.ignored.item", { reason, domain: mark, date }), <SiteName site={domain} />)
 */
export function placed(translate: (mark: string) => string, node: ReactNode): ReactNode {
  const [before = "", ...rest] = translate(MARK).split(MARK);
  return (
    <>
      {before}
      {node}
      {rest.join("")}
    </>
  );
}
