# Recherche #1322 : Workday n'est jamais lu, drill down vers le site carrières

Note : le skill `mattpocock-skills:research` n'était pas disponible dans la session ; recherche faite à la main, sur la source primaire citée par le ticket.

## Ce que le ticket suppose de l'extérieur

Seule dépendance externe : les conditions du site de Workday, https://www.workday.com/en-us/legal/site-terms.html. Lues le 2026-12-11 :

- « Last Updated: 08/13/2026 » : confirmé.
- Section « Prohibited Conduct and Content » : interdit d'« Use any data mining, robots or similar data gathering or extraction methods designed to scrape or extract data from our Sites » : confirmé.
- Interdit aussi de « Develop or use any applications that interact with our Sites without our prior written consent » : confirmé.
- Interdit aussi de « Bypass or ignore instructions contained in our robots.txt file » (non cité par le ticket ; à ajouter à l'ADR-0143).
- Définition de « Sites » : www.workday.com et pages associées, documents qui renvoient à ces conditions, la Community et les API Workday.

## Point à trancher dans l'ADR-0143

Les conditions ne nomment pas `myworkdayjobs.com` ni les sites carrières hébergés pour les clients de Workday. Le texte ne prouve donc pas que ces sites en relèvent ; la décision du PO (ne jamais les lire) est une règle de prudence, pas une obligation établie. L'ADR doit le dire ainsi, sans affirmer que les conditions visent `myworkdayjobs.com`.

## Pour l'implémentation

- Hôtes à reconnaître (fonction pure) : `*.myworkdayjobs.com`, `*.workday.com`, comme demandé. À ajouter par prudence, non vérifié contre une source primaire : `*.myworkdaysite.com` (variante d'hébergement des sites carrières Workday). Confirmer avec le PO avant de l'inclure.
- Ne jamais appeler le JSON « cxs » : couvert par l'interdiction des hôtes ci-dessus.
- Registre : aucune donnée envoyée à Workday ; rien d'autre à vérifier côté tiers.
