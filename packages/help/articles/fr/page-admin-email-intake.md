---
kind: page
audience: administrator
topic: plateforme
title: Email intake (réception par email)
synonyms: [email intake, réception par email, emails reçus, email d'offres, alerte emploi, adresse de transfert, boîte reliée, expéditeur reconnu, expéditeurs proposés, expéditeur non reconnu, pas un transfert, plafond atteint, écarté par un garde-fou, mta, transfert, recherche chez l'employeur, trouvée sur, non trouvée]
route: /admin/activite/emails-recus
---
L'Email intake, ou réception par email, transforme en offres les emails d'offres que les candidats transfèrent à leur adresse de transfert : alertes des sites d'emploi, alertes d'un site carrière, message d'un recruteur. Seuls les emails d'un expéditeur reconnu sont lus, par une IA hébergée dans l'UE, une fois passé le garde-fou des emails piégés.

L'onglet « Emails reçus » d'Activité liste chaque email d'offres reçu : « Reçu le », le « Domaine de l'expéditeur », le type (« Alerte », « Recruteur » ou « Autre »), les « Offres nouvelles / déjà là », le verdict du « Garde-fou » et le résultat. Ce résultat peut être « Offres trouvées », « Expéditeur non reconnu », « Pas un transfert » (un e-mail de l'une des adresses du candidat qui ne transfère aucun message, ignoré sans être lu), « Écarté par un garde-fou », « Plafond atteint », « Confirmation de transfert », « En attente de lecture », « Autre » ou « Échec ». Filtrez avec « Résultat », « Type » et « Période », puis cliquez sur « Afficher ». Aucun nom, e-mail ni identifiant de candidat ici, et rien de ce que disent les emails.

La colonne « Recherche chez l'employeur » dit, pour chaque offre d'alerte cherchée chez son employeur (quand la source est activée), ce qu'il en est : « Trouvée sur » suivi du site de l'employeur, « Trouvée chez le recruteur, sur » quand l'e-mail nommait le cabinet qui recrute, ou « Non trouvée : » et pourquoi : « pas d'entreprise nommée », « pas une entreprise », « pas de site connu », « aucune annonce », « plusieurs annonces », « plafond atteint » ou « injoignable au dernier essai ». « (déjà cherchée) » signale une réponse venue de la mémoire de la recherche, sans rien relire. Un registre ou un site injoignable fait réessayer l'email, comme une annonce qui ne répond pas ; au troisième essai, l'offre reste « À capturer ».

Les réglages et les listes d'expéditeurs sont dans Paramètres, onglet « Sources », sur la fiche de MTA Jobbbox (Haraka). « Expéditeurs reconnus » liste ceux de la plateforme, reconnus par leur domaine, ou par leur adresse complète quand le domaine envoie pour plusieurs entreprises. Chacun a un libellé ; « Désactiver … » le garde listé sans le lire, « Supprimer … » le retire. « Expéditeurs proposés » liste ceux que des candidats ont ajoutés pour eux seuls : combien de candidats, jamais lesquels. Les accepter les ajoute pour tous.

Les super-admins, Technique et le Support lisent « Emails reçus ». Les super-admins et Technique modifient les expéditeurs ; chaque changement est inscrit dans Actions des administrateurs, section « Expéditeurs reconnus (Réception par email) ».
