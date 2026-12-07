# An Administrator's word on a company's Official domain, including « no logo », is final

Status: accepted (#1264, point 4 of ADR-0126)

## Decision

- Activité › Entreprises (`/admin/activite/entreprises`, resource `companyLogos`, super-admins and Support only) lists every company and opens its sheet: domain, source, logo (`EntityLogo` `lg`) and the last fetch. No other Back Office page shows the shared Company Dossiers.
- « Modifier le domaine » saves the domain with `domain_source = 'admin'` and queues its logo even when one was fetched recently (`enqueue(domain, { again: true })`, never while one is already queued). A job board's or an ATS's domain is refused. « Récupérer à nouveau » queues the current domain again.
- « Aucun logo » saves no domain with source `admin`. The `admin` source outranks every other (ADR-0128), so nothing replaces it, `keep()` and company merges test the source, not the domain, and the Monogram shows everywhere.
- Once a company has any source, the feed's domain (`job_offer.employer_domain`) is no longer used for its Job Offers: that is how « Aucun logo » reaches the Boîte de réception.
- Every action is written to the Back Office Audit, section `company_logos` (« Logos des entreprises »), with the domain and source before and after; « Récupérer à nouveau » is `fetched_again`.

## Consequences

Only an Administrator can undo an Administrator's word, by setting a domain. The privacy register is unchanged: a company's domain is not personal data.
