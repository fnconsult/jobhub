# Recherche #1305 : Fantastic.jobs passe à `locations_normalized`

Sources : l'annonce de Fantastic.jobs reçue par le PO le 2026-12-07, résumée dans l'issue ; le guide de migration (developer.fantastic.jobs/documentation/migrating-to-locations-normalized), la page des champs de lieu (developer.fantastic.jobs/documentation/location-fields) et le changelog. developer.fantastic.jobs n'est pas résolu depuis le réseau autorisé de la session de développement, et aucune clé de la Beta n'y était disponible : rien ci-dessous n'a pu être vérifié contre la documentation ni par un appel réel. Les points « à vérifier » le sont sur la Beta (voir la fin).

## Conditions

- **Nouveaux champs**, sur `active-ats`, `modified-ats` et `active-jb`, toujours renvoyés et dans le même ordre :
  - `locations_normalized` : « Ville/Comté, Région, Pays », par exemple « Lyon, Auvergne-Rhône-Alpes, France ». Il remplace `locations_derived`. Les noms gardent leurs accents (« Île-de-France », là où `locations_derived` écrivait « Ile-de-France »).
  - `locations_normalized_structured` : un objet par lieu, avec les coordonnées et toute la hiérarchie administrative (locality, county, region/macroregion, country…), chaque niveau avec un identifiant stable `*_gid`.
- **Retirés le 22 février 2027** : `locations_derived`, `cities_derived`, `counties_derived`, `regions_derived`, `countries_derived`, `timezones_derived`, `lats_derived`, `lngs_derived` ; `ai_remote_location_derived` (renommé `ai_remote_location_normalized`) ; `organization_logo` (remplacé par `org_logo_permalink`) ; le filtre `employment_type` d'`active-jb` (remplacé par `ai_employment_type`).
- **Retiré le 21 décembre 2026** : le champ bêta `locations_derived_structured`.
- **Filtres `location` et `location_advanced`** : ils cherchent dans les noms geocode.earth (Who's On First). Il faut le nom anglais complet avec le pays, par exemple « Birmingham, England, United Kingdom ».
- **Endpoints de migration**, jusqu'au 22 février 2027, 1 crédit API Request chacun, sans crédit Jobs : `/v1/location-overrides`, `/v1/location-migration-ats` et `/v1/location-migration-jb` (mêmes filtres, seulement les champs de lieu, 1 000 offres par requête, avec curseur).

## Mapping retenu (apps/worker/src/job-discovery/fantastic-jobs)

| Usage | Avant | Après |
| --- | --- | --- |
| Lieu d'une Job Offer (`readJobs`) | `locations_derived[0]`, sinon `locations_alt[0]` | `locations_normalized[0]`, sinon `locations_derived[0]` tant qu'il existe, sinon `locations_alt[0]` |
| Filtre `location` (`searchParams`) | la première localisation des critères telle que saisie, sinon « France » | la même, nommée en entier par `searchLocation` (`location.ts`) |
| Télétravail par lieu | non lu (`ai_work_arrangement` seul) | non lu ; `ai_remote_location_normalized` le jour où il le serait |
| Logo | non lu | jamais lu : ni `organization_logo` ni `org_logo_permalink` (ADR-0126) ; seul `organization_url` donne le domaine (ADR-0128) |
| `locations_*_structured` | non lu | non lu |
| `employment_type` | non lu (`ai_employment_type` seul) | inchangé |

Aucun champ retiré n'est requis : la fixture `fixtures/fantastic-jobs/active-ats.json` a la forme des réponses d'après le 22 février 2027 (champs retirés supprimés, nouveaux champs ajoutés, `*_gid` et logos inventés), et `include_beta` n'est pas envoyé.

### Lieu affiché

La chaîne complète de `locations_normalized` est gardée telle quelle (« Lyon, Auvergne-Rhône-Alpes, France »), sans la recomposer depuis `locations_normalized_structured` :

- c'est le format que les Candidates voyaient déjà (`locations_derived` avait la même forme) ; seuls les accents des régions reviennent (« Île-de-France ») ;
- la Match Score compare le lieu d'une offre aux localisations des critères comme un texte (l'un contient l'autre, sans casse ni accents) : garder la région permet à un critère « Île-de-France » ou « Auvergne-Rhône-Alpes » de correspondre, ce que « Colombes » seul ne permettrait pas ;
- « Lyon (69) » des offres France Travail se compare de la même façon à un critère « Lyon » ou « Lyon (69) » : les deux sources restent cohérentes pour la Match Score. Le code de département n'existe pas dans `locations_normalized_structured` (il donne le nom du county, pas son numéro) ; le recomposer demanderait une table de plus pour un gain d'affichage faible.

Pas de fragment de Release Note : le libellé garde son format, seuls les accents des régions reviennent.

### Lieu cherché (`searchLocation`)

Le `location` envoyé est le nom complet attendu par le nouveau moteur, calculé sans appel réseau depuis des tables du module (régions, 101 départements, grandes villes), sans casse, accents ni ponctuation :

| Saisie du Candidate | `location` envoyé |
| --- | --- |
| (aucune), « France » | « France » |
| « Île-de-France », « idf », « PACA », « Bretagne » | « Île-de-France, France », « Provence-Alpes-Côte d'Azur, France », « Brittany, France » |
| « Rhône », « hauts de seine », « La Défense » | « Rhône, Auvergne-Rhône-Alpes, France », « Hauts-de-Seine, Île-de-France, France » |
| « Lyon », « Lyon (69) », « 69003 Lyon », « Lyon, France » | « Lyon, Auvergne-Rhône-Alpes, France » |
| « Écully (69) », « Écully, Rhône » | « Écully, Auvergne-Rhône-Alpes, France » |
| « Ajaccio (2A) », « Saint-Denis (974) » | « Ajaccio, Corsica, France », « Saint-Denis, Réunion, France » |
| un lieu inconnu (« Genève », « Colombes » sans département) | tel qu'il est écrit, comme avant |

Les régions qui ont un nom anglais dans Who's On First le prennent (Brittany, Normandy, Corsica, Occitania, French Guiana, Réunion) ; les autres et les villes gardent leur nom français, accents compris. `/v1/location-overrides` n'est pas appelé : un référentiel local suffit pour les lieux que proposent les suggestions de lieux (#235, « Ville (69) », département, région), et il ne coûte aucun crédit.

### Offres déjà stockées

Pas de rafraîchissement via `/v1/location-migration-ats`, donc pas de script :

- le lieu d'une Job Offer Fantastic.jobs est un texte affiché et comparé ; « Colombes, Ile-de-France, France » reste lisible et correspond aux mêmes critères (sans accents ni casse) que « Colombes, Île-de-France, France » ;
- une recherche ne garde que les offres publiées dans les 30 derniers jours (`MAX_POSTING_AGE_DAYS`) : les offres lues avec l'ancien champ sortent d'elles-mêmes du flux bien avant le 22 février 2027 ;
- Jobbbox ne garde pas l'identifiant Fantastic.jobs d'une offre, seulement son URL d'ATS : relier la réponse de la migration aux Job Offers demanderait un rapprochement par URL pour un gain d'affichage nul.

## À vérifier sur la Beta

1. Par un appel réel à faible coût (`limit=1`, 1 crédit Jobs et 1 API Request) avec la clé de la Beta, jamais commitée : que « Lyon, Auvergne-Rhône-Alpes, France », « Paris, Île-de-France, France », « Rhône, Auvergne-Rhône-Alpes, France » et « Brittany, France » renvoient bien des offres de ces lieux, et que « Bretagne, France » n'en renvoie pas (ce qui confirmerait les noms anglais). Si le moteur attend un autre nom pour une région ou un département, corriger la table de `location.ts`.
2. Que « Paris, Île-de-France, France » est bien la forme d'une ville qui est aussi un département (l'annonce dit « à vérifier »).
3. Qu'une réponse réelle d'`active-ats` porte bien `locations_normalized` (et sa forme exacte de `locations_normalized_structured`, inventée dans la fixture).
