# Recherche #1321 : lire Teamtailor (conditions, robots.txt, accès public)

Note : le skill `mattpocock-skills:research` n'était pas disponible dans la session ; recherche faite à la main, limitée à ce que le ticket exige. Aucun code produit.

## 1. Conditions d'utilisation

Source primaire : https://www.teamtailor.com/en/terms-and-conditions/ (consultée le 2026-12-11).

- Les conditions lient le **Client** et ses **Users** (employés). Les visiteurs publics d'un site carrières n'y sont ni parties ni Users ; ils n'apparaissent que comme personnes concernées (protection des données).
- Aucune clause ne mentionne le scraping, le crawl, les robots ou l'extraction de données.
- Clauses voisines (section 3, obligations du Client) : interdiction de surveiller le Service « for any competitive purpose », de contourner les limites techniques, de rétro-ingénierie. Elles visent l'usage du Service par un Client, pas la lecture d'une page publique.
- Section 14 : l'accès par API passe par des clés fournies au Client ; sans rapport avec le flux public.

Conclusion : les conditions n'interdisent pas la lecture automatisée d'un site carrières public. Les conditions propres à chaque employeur (site carrières) n'ont pas été vérifiées ; c'est le risque résiduel. Ce n'est pas un avis juridique : à faire confirmer par le volet « Légal : ».

## 2. robots.txt

Source : https://www.teamtailor.com/robots.txt (site marketing teamtailor.com, consulté le 2026-12-11).

- `User-agent: *` avec `Disallow:` vide : rien n'est bloqué ; crawlers IA nommés (ClaudeBot, GPTBot, PerplexityBot, etc.) explicitement autorisés.
- Ce fichier est celui du site marketing, pas celui des sites carrières des employeurs (`{entreprise}.teamtailor.com` ou domaine propre). **Non vérifié** : le robots.txt d'un site carrières, qui peut varier par employeur. À faire au runtime : lire le robots.txt de l'hôte avant de lire (comportement ADR-0002 : refus ou anti-bot, abandon).

## 3. Accès public aux annonces d'un employeur

Aucune documentation officielle Teamtailor n'a pu être récupérée (docs.teamtailor.com : seul le titre « Teamtailor API » est lisible ; l'API officielle exige une clé du Client, donc inutilisable ici). Sources secondaires seulement (pages d'acteurs Apify, billets de blog) :

- Flux public sans clé : `GET https://{entreprise}.teamtailor.com/jobs.rss` (annonces publiées, description, date, lieu, département, télétravail), environ 100 annonces par page. Présenté par certains comme documenté pour la syndication, par d'autres comme non documenté et non versionné : **non confirmé** par Teamtailor.
- Un billet évoque aussi une version `.json` de la page des annonces : contradictoire, **non confirmé**.

## Recommandation pour l'implémentation

1. Les conditions ne l'interdisant pas, implémenter le Tool `teamtailor` (branche 2 du ticket), en lisant le flux RSS de l'employeur seul, plus la page d'annonce pour le détail.
2. Avant de figer les fixtures, vérifier à la main sur un site carrières Teamtailor réel : forme exacte de `/jobs.rss` (champs, date de publication, annonce fermée = absence du flux ou 404), robots.txt de l'hôte, en-têtes anti-bot. Inventer ensuite les fixtures d'après cette forme, sans nom réel.
3. Écrire dans la PR et dans `tools.ts` : conditions consultées, robots.txt du site marketing seulement, flux non documenté officiellement, donc lecture tolérante aux changements de format (échec = abandon, pas d'erreur bruyante).
4. Résidence des données : Teamtailor est suédois (UE) ; à confirmer pour la fiche du Tool.

## Sources

- https://www.teamtailor.com/en/terms-and-conditions/
- https://www.teamtailor.com/robots.txt
- https://docs.teamtailor.com/ (inexploitable)
- Secondaires : https://apify.com/freshactors/teamtailor-jobs-scraper, https://dev.to/freshactors/how-to-scrape-teamtailor-career-site-jobs-in-python-no-api-key-18ce
