import { EntityName, type EntityLogoSize } from "@/design/EntityLogo";

/**
 * A Job Offer's facts on one line, joined by « · », its employer first with its Entity Logo before its name (ADR-0126):
 * the logo of its Official domain (`domain`), else its Monogram. Nothing when there is no fact at all.
 *
 *   <p className="facts"><EmployerFacts employer="Groupe Sorelis" domain="sorelis.fr" facts={["Lyon", "CDI"]} /></p>
 *   // [logo] Groupe Sorelis · Lyon · CDI
 */
export function EmployerFacts({
  employer,
  domain,
  facts = [],
  size = "sm",
}: {
  employer: string | null | undefined;
  domain: string | null | undefined;
  facts?: ReadonlyArray<string | null | undefined | false>;
  size?: EntityLogoSize;
}) {
  const name = employer?.trim();
  const rest = facts.filter((fact): fact is string => Boolean(fact)).join(" · ");
  if (!name) return rest || null;
  return (
    <>
      <EntityName entity={{ name, domain: domain ?? null }} size={size} />
      {rest ? ` · ${rest}` : null}
    </>
  );
}
