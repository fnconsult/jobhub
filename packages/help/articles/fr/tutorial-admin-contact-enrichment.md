---
kind: tutorial
audience: administrator
topic: fournisseurs-et-tools
title: Activer l'enrichissement de contacts et son DPA
synonyms: [enrichissement de contacts, contacts enrichis, dpa, accord de traitement, lusha, kaspr, apollo, sous-traitant, téléphone, marquer le dpa signé]
---
Les contacts enrichis restent désactivés tant que le DPA (l'accord de traitement des données) avec leur fournisseur n'est pas marqué signé, quels que soient le fournisseur et sa clé. Le code ne peut pas vérifier le DPA : le marquer signé est une étape volontaire, confirmée et inscrite dans Activité.

1. Faites signer le DPA avec le fournisseur choisi, hors de Jobbbox. Lusha et Apollo traitent les données hors UE, Kaspr là où ce n'est pas établi : lisez d'abord « Activer un destinataire hors UE ».
2. Ouvrez Paramètres, onglet « Enrichissement de contacts ».
3. Un super-admin ouvre la fiche du fournisseur et saisit sa clé, comme dans « Ajouter un fournisseur et le rendre actif ».
4. Dans « Fournisseurs possibles », cliquez sur « Rendre actif » sur la ligne du fournisseur. Le « Fournisseur des contacts enrichis » prend sa valeur.
5. Dans la carte « Fournisseur actif », sur la ligne « Accord de traitement (DPA) signé », choisissez true dans « Nouvelle valeur de CONTACT_ENRICHMENT_DPA_SIGNED » et cliquez sur « Enregistrer ».
6. À la question « Marquer le DPA signé ? », cliquez sur « Oui, le DPA est signé » si c'est vrai, sinon sur « Annuler ».

Les contacts enrichis s'activent alors. Pour les arrêter, remettez false dans le même réglage, ou cliquez sur « Rétablir ».

Le même onglet tient les « Contacts enrichis partagés entre candidats (« Afficher » ; seulement après la Legal Review et l'accord des fournisseurs) » (SHARED_ENRICHED_CONTACTS), à false par défaut. Éteint, chaque candidat ne voit que les contacts que ses propres recherches ont trouvés et ses propres demandes ont obtenus, rattachés à l'entreprise sans candidature. Allumé, un contact obtenu par un autre candidat il y a moins de 180 jours s'affiche avec « Afficher », gratuit, et une seule recherche à la fois tourne par entreprise. Ne l'allumez qu'une fois la revue légale faite et les conditions des fournisseurs vérifiées ; l'allumer demande la même confirmation.

Les demandes d'effacement ou d'opposition d'une personne trouvée se traitent avec `npm run db:contact-person-request -- --email <adresse> [--object]` : la personne est effacée pour tous les candidats et, avec --object, inscrite sur la liste d'opposition.
