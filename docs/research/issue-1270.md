# Recherche #1270 : logo de l'employeur dans le Side Panel

Note : le skill `mattpocock-skills:research` n'était pas disponible dans la session. developer.chrome.com n'est pas résolu depuis le réseau autorisé de la session : rien ci-dessous n'a pu être confirmé contre la documentation primaire. Les points « à confirmer » doivent l'être avant de figer le code (autoriser developer.chrome.com dans la liste réseau, ou vérifier à la main).

## Ce que le ticket suppose de l'extérieur

Un seul fait externe : la CSP par défaut des pages d'extension Chrome MV3 (Side Panel compris).

1. Défaut MV3 pour `extension_pages` (connaissance de la plateforme, à confirmer) : `script-src 'self'; object-src 'self'`. Pas de directive `img-src` ni `default-src` : les images ne sont donc pas restreintes et une image `https://` distante se charge. Il n'y a rien à ajouter pour `<origine de l'API>/logos/d/<domain>.png`.
2. Si le manifeste définit sa propre `content_security_policy.extension_pages`, elle remplace le défaut et il faudrait y ajouter `img-src 'self' <origine de l'API>`. Le dépôt ne définit aucune CSP dans `apps/extension/wxt.config.ts` (seuls `host_permissions` et `optional_host_permissions` y figurent) : on reste sur le défaut, donc rien à changer.
3. `host_permissions` n'est pas requis pour un `<img src>` (cela concerne fetch/XHR et les API d'extension). L'origine web est de toute façon déjà dans `host_permissions`.
4. Le serveur qui sert `/logos/d/<domain>.png` n'a pas besoin de CORS pour un simple `<img>` ; il en faudrait pour un `fetch` ou un canvas lu. Hors périmètre : rester sur `<img>`.
5. Aucune requête vers l'hôte de la page : ne jamais utiliser `tab.favIconUrl`, l'image `og:` ni `hiringOrganization.logo` (déjà dit par le ticket). Le domaine vient d'`employerDomain` fourni par l'API.

## Règlement et vie privée

Aucun nouveau tiers : l'image vient de l'origine de Jobbbox, pas de la page ni d'un fournisseur de logos. Moins de fuite (pas de requête de l'utilisateur vers le site de l'employeur). Rien de nouveau au registre de traitement a priori ; à vérifier par le conseil si la source des logos (ADR-0054) change.

## Recommandation d'implémentation

- `<img alt="" src="${apiOrigin}/logos/d/${encodeURIComponent(domain)}.png">` seulement si `employerDomain` est connu ; sinon monogramme. Prévoir `onerror` -> monogramme.
- Ne pas toucher au manifeste ni à la CSP ; ajouter un test de manifeste qui vérifie l'absence de `content_security_policy` personnalisée (ou la présence de l'origine dans `img-src` si elle est ajoutée un jour).
- Test fixture : monogramme avant enregistrement, logo après, aucune requête vers l'hôte de la page.
