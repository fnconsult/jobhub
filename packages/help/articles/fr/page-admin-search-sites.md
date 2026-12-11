---
kind: page
audience: administrator
topic: fournisseurs-et-tools
title: Sites et recherche web
synonyms: [sites, sites de recherche, sources, recherche d'offres, job discovery, recherche web, site de l'extension, job site, badge, domaine, activer une source, france travail, fantastic.jobs, réception par email, recherche chez l'employeur]
route: /admin/parametres?tab=sources|recherche-web|extension
---
Les sites que Jobbbox parcourt pour trouver des offres, et ceux où l'extension affiche son badge, sont dans trois onglets de Paramètres. Une modification s'applique sans mise en production : à la prochaine recherche pour le worker, en quelques minutes à quelques heures pour l'extension.

L'onglet « Sources » liste les « Sources de la recherche d'offres » : l'API France Travail, l'API Fantastic.jobs, la recherche web, les API publiques des ATS, la réception par email et la recherche chez l'employeur. Chacune a son interrupteur (« Activer … », « Désactiver … ») et sa « Disponibilité » : une source désactivée est ignorée, une source sans sa clé ou son fournisseur est indisponible.

« Recherche chez l'employeur (offres d'alerte illisibles) » est désactivée tant qu'un administrateur ne l'active pas. Activée, une offre d'alerte que la réception par email ne peut pas lire (lien vers LinkedIn, Indeed ou Glassdoor, ou annonce inaccessible) est d'abord cherchée chez l'entreprise que l'e-mail nomme : le registre des entreprises (Recherche d'entreprises), puis son site carrières déjà connu, ou son domaine officiel donné par un administrateur, sa fiche entreprise ou un site carrières (jamais par un flux d'offres), lu par l'API publique de son ATS (Greenhouse, Lever, Ashby) ou comme une page de liste. Sans site connu, et seulement si le registre dit que le nom est celui d'une entreprise (jamais celui d'un entrepreneur individuel, ni un nom qu'il ne connaît pas), une recherche web « intitulé + entreprise » est faite comme pour une entreprise cible, quand la source « Recherche web » est activée et que son fournisseur a sa clé (sinon cette étape est sautée) : seuls l'intitulé de l'offre et le nom de l'entreprise partent chez le fournisseur de recherche web, rien du candidat. Le premier site carrières que ses résultats montrent est gardé pour l'entreprise (et proposé comme son domaine officiel), puis lu de la même façon, avec les pages d'annonce qu'elle a trouvées sur ce site ; l'e-mail suivant de la même entreprise s'en sert sans nouvelle recherche. La recherche est comptée dans AI Usage, sous la recherche web, et dans les plafonds ci-dessous. Une seule annonce de même intitulé, même lieu et publiée avant l'e-mail devient l'offre ; sinon, elle reste « À capturer ». Jamais pour le message d'un recruteur. Ses plafonds par jour, par boîte reliée et pour toute la plateforme, sont sur la fiche de MTA Jobbbox (Haraka) : « Recherches chez l'employeur par jour et par boîte reliée, au plus » et « Recherches chez l'employeur par jour pour toute la plateforme, au plus ». Une réponse déjà connue (le même lien, trouvé, ou non trouvé depuis moins de 7 jours) ne compte pas.

L'onglet « Recherche web » choisit le « Fournisseur de recherche web » et son « Fournisseur de secours », montre les « Tâches IA de la recherche » et la liste « Sites de la recherche d'offres » : un site activé est cherché exprès, un site désactivé est ignoré quand il apparaît dans les résultats. Les sites qui interdisent l'exploration ne peuvent pas être ajoutés.

L'onglet « Extension » liste les « Sites de l'extension », où le badge « Analyser cette offre » s'affiche. Un site intégré à l'extension se désactive mais ne se retire pas.

Les super-admins et « Technique » changent les sources et les sites ; le Support les lit.
