# A company keeps one Official domain from its most reliable source, never guessed from its name

Status: accepted (#1263, point 4 of ADR-0126)

## Decision

- `company.domain` holds one Official domain, with `company.domain_source`: `admin` > `dossier` (the website of the shared Company Dossier built from the web) > `careers_site` (not on a job board or ATS platform) > `feed` (France Travail `entreprise.url`, Fantastic.jobs `organization_url`). A source replaces a domain from a less reliable source or from itself (the newer wins); never from a more reliable one.
- A SIREN merge moves the name key's domain only when its source is more reliable than the SIREN's own.
- `job_offer.employer_domain` keeps the feed's domain. Reads add `employerDomain`: the company the Application is linked to (even with no domain: an agency's name key must not supply the logo), else the company with the same name key, else `employer_domain`, else `null`. The Data export does not carry it: it belongs to the company.
- Each new domain queues its logo; a queue failure is logged, not thrown.
- No backfill from Company Dossiers built before: they get their domain at their next rebuild (90 days).

## Consequences

The domain is not shown yet; logos wait on #1273's next issues.
