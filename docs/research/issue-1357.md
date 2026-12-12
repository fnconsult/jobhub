# Recherche #1357 : type de contrat et salaire dans les API des ATS

Note : le skill `mattpocock-skills:research` n'était pas disponible dans la session ; recherche faite à la main, limitée à ce que le ticket exige. Les hôtes developers.greenhouse.io et developers.ashbyhq.com étaient hors de la liste réseau autorisée : ces deux documentations n'ont PAS pu être lues. Rien n'est supposé à leur place.

## Lever Postings API (lue)

Source : https://github.com/lever/postings-api
- Type de contrat : `categories.commitment` (aussi filtrable par le paramètre `commitment`). Pas d'autre champ de type d'emploi.
- Salaire : `salaryRange` (objet optionnel : `currency`, `interval`, `min`, `max`), `salaryDescription` (HTML), `salaryDescriptionPlain` (texte).
- Télétravail : `workplaceType` (non filtrable).
- Le ticket ne cite que `commitment` ; `salaryRange` existe aussi et peut être lu.

## Greenhouse Job Board API (NON lue)

Source prévue : https://developers.greenhouse.io/job-board.html (hôte non joignable). Aucun nom de champ affirmé. À confirmer avant de lire un champ ; sinon repli sur l'IA (étape 1 du ticket).

## Ashby public job posting API (NON lue)

Source prévue : https://developers.ashbyhq.com/docs/public-job-posting-api (hôte non joignable). Le ticket cite `employmentType` et `compensation` : non confirmé ici. À vérifier (y compris si la rémunération exige un paramètre d'inclusion) avant de les lire.

## Teamtailor API (lue partiellement)

Source : https://docs.teamtailor.com/ . La page récupérée n'a donné que son titre et une mention générale d'attributs de contrat/salaire sans nom de champ. Rien de précis ne peut être cité ; l'API est de plus à clé, à vérifier si l'accès public convient à notre lecture.

## Recommandation

- Lever : lire `categories.commitment` et `salaryRange` quand présents.
- Greenhouse, Ashby, Teamtailor : ne lire aucun champ non confirmé ; passer par `readOfferFields` (étape 1) pour tout champ manquant, en gardant la priorité aux champs structurés.
- Lever les blocages réseau (deux hôtes) pour confirmer Greenhouse et Ashby avant l'implémentation, ou accepter le repli IA.
