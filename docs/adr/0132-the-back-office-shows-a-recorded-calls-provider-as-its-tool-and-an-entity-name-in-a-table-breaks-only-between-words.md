# The Back Office shows a recorded call's provider as its Tool, and an entity's name in a table breaks only between words

Status: accepted (2026-12-06, #1268). Details ADR-0126 and ADR-0130; changes none of their decisions.

## Decision

1. **The Back Office names a provider through `EntityName`**, `xs` in tables and `md` in titles: Paramètres (AI tasks, Fournisseurs possibles, the provider sheet, sign-in providers, Sources), Outils, Appels IA, Consommation IA, the Dashboard, Activité › Recherches, Coût coach, Évaluations and the « Quota atteint » banner. A native `<select>` or `<datalist>` stays text.
2. **A recorded call's provider id is mapped to its Tool's entity by one lookup in `@jobhub/shared`:** `aiProviderEntity` for an AI provider as AI Usage records it (`mistral`, `anthropic`), `externalApiEntity` for an external API (`lusha`, `france_travail`). Both go through `entityOfTool`: a Tool with no Official domain shows its Monogram, and Jobbbox's own Coach Actions show no logo.
3. **An entity's name inside a `.ds-table` breaks only between words**, never one letter per line (`overflow-wrap: anywhere` is overridden there).

## Consequences

- No page keeps its own provider-to-logo table.
- The Tool page title is its own `<h1>`: the top bar wraps only a plain-text title in one.
- Tests read such a title by its accessible name, since the Monogram's initials are hidden from screen readers but present in its text.
