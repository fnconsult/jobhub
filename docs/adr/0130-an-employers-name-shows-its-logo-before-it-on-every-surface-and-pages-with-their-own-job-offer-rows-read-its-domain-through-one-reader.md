# An employer's name shows its logo before it on every surface, and pages with their own Job Offer rows read its Official domain through one reader

Status: accepted (#1265, point 5 of ADR-0126)

## Decision

- `EntityName` puts the Entity Logo before the name: `sm` in lists, `lg` on the Application card and the Job Offer header. No domain: the Monogram. A Job Offer naming no employer: no logo. The logo stays lazy-loaded, so a Boîte de réception of 40 entries requests only the logos in view.
- Pages that read Job Offers in their own rows (the Agenda, « Votre point du jour », the Coach IA's cards, the target of an Action Card) get `employerDomain` through `employerDomainsReader` (`apps/web/src/company-dossiers/employer-domains.ts`), which applies ADR-0128's rule to several Job Offers in one read. `createAgenda` and the Coach Conversations take it as an option; their tests may omit it.
- These reads gain the field with no new API version; an absent value reads as `null`. A card saved before has no employer field and shows no logo.
- `offer-target.ts` names the object of every Action Card about an Application or a Job Offer, in place of eight copies of one helper.
- A cancelled Interview's employer name stays struck through in the Agenda.

## Consequences

The browser still reaches only Jobbbox for a logo (ADR-0126). The Release Note fragment is the only public documentation: logos were already served before this change.
