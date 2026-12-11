# Reste à faire — Polaris

> État au 2026-12-07. Migrations appliquées jusqu'à **0099**.
> Ce fichier ne garde que ce qui reste ouvert ; le détail de ce qui est fait est dans
> `git log` (et l'en-tête de chaque migration).

## À vérifier sur le terrain (lot du 2026-10-09)
- [ ] **Impressions du Placement** : PDF Manager et PDF pour Affich. compacts, en portrait
      ou paysage selon le plan. Si l'aperçu reste en paysage alors que le plan a été
      calculé en portrait (feuille réduite dans un coin), passer par un autre réglage
      d'impression (cf. `lessons.md` L52).
- [ ] **Journal** : contrôler que les nouvelles entrées ne sont plus signées « Système »
      (comptage en lecture seule à refaire quelques jours après le 2026-10-09).
- [ ] **Horaires après une nuit / par place** : saisir les variantes sur le site concerné,
      ajouter les numéros de rotation des postes à arrivées décalées, puis comparer la TV
      un jour qui suit une nuit et un jour sans nuit.
- [ ] Vérifier sur une vraie impression l'Affichage multi-services (2 ou 3 services cochés).

## À vérifier sur le terrain (lot du 2026-10-19)
- [ ] **Fin de contrat** : saisir une date de fin au Cycle de vie sur une personne déjà placée
      au-delà → la fenêtre « Retirer / Garder » s'ouvre à la sortie du champ (pas pendant la
      frappe), et aussi si l'on ferme la modale aussitôt. Retrait = une ligne LOT au Journal.
- [ ] **Noms de place** (Le Bignon, Palettisation) : saisir « Ailes, Panés, Aide
      palettisation » au Référentiel, puis contrôler les cases du Placement, le PDF pour
      Affich. et la vue Par poste du Planning.

## À vérifier sur le terrain (lot du 2026-11-04)
- [ ] **TV** : créer le rôle « TV » (droit `affichage` seul) et un compte, se connecter sur
      chaque écran, vérifier que la page tient plusieurs jours (retour sur `/login` puis sur
      le service si la session se perd).
- [ ] **En-têtes de sécurité** (CSP) : parcourir les écrans en production, console du
      navigateur ouverte — aucune ressource bloquée (PDF, Excel, captures du guide, TV).
- [ ] **Import du suivi des formations** (Le Bignon, 04/11) : 10 personnes présentes dans le
      fichier mais parties dans Polaris ont reçu leurs habilitations — statut à confirmer
      par les RH (liste dans le rapport hors dépôt, jamais dans le repo).

## À vérifier sur le terrain (lot du 2026-11-05)
- [ ] **TV** : un planning de service ne montre que les personnes affectées dans ce service ; une
      personne matin puis nuit figure dans les deux sections ; « ★ » sur les arrivées < 14 jours.
      Impression A3 (et A4) : une page par section, numéro de semaine en tête.
- [ ] **Excel agence** : choisir la couleur de chaque service au Référentiel, régler le nom du
      fichier dans Param. RH, puis extraire deux fois la même agence / semaine avec un changement
      entre les deux → cases en jaune fluo, retiré barré ; contrôler l'aperçu d'impression.
- [ ] **Mise en page PDF** : enregistrer une mise en page (cadres, postes en cases, cases vides),
      imprimer le PDF correspondant un jour chargé → postes à leur case, étirement sur les cases
      vides, page réduite si besoin ; une ligne non placée qui tourne s'imprime sous la grille.
- [ ] **Sous-droits des habilitations** : fermer une famille à un rôle dans Droits, vérifier le
      cadenas dans la grille et le refus à l'enregistrement.
- [ ] **Placement** : prénoms complets sur les tuiles et les PDF ; noms très longs.

## À vérifier sur le terrain (lot du 2026-11-27)
- [ ] **Imprimante par agence** (Synthèses → Intérim) : la fenêtre d'impression doit s'ouvrir
      avec le PDF de l'agence ; si le navigateur ne sait pas (lecteur PDF intégré coupé), le
      fichier se télécharge au bout de 4 s. À essayer sur les postes RH (Chrome / Edge).
- [ ] **PDF agence** : texte à taille fixe, deuxième page si l'agence est nombreuse ; cases
      en gras = jours différents du reste de la semaine (égalité : la première case fait référence).
- [ ] **Couleur du texte des motifs** (Param. RH, bouton « A ») et aperçu du code ; AANP / AAP
      lisibles au Planning.
- [ ] **» sur une absence** (JNT, CP…) depuis la case d'UNE personne ; le » d'un jour reste
      aux postes et NT.
- [ ] **Pré-affectation du jour** (Placement) : le premier jour initialisé d'une semaine pose
      aussi les TP de toute la semaine.
- [ ] **Affichage** : motif démasqué (« Formation » + commentaire) ; lien TV du Planning en
      semaine entière, retour au Planning avec quart et équipe.

## À vérifier sur le terrain (lot du 2026-12-04)
- [ ] **Synthèse intérim** : un intérimaire en Formation (motif démasqué) apparaît avec horaire
      de la pendule et commentaire, à l'écran, dans le PDF et l'Excel agence.
- [ ] **Affichage par poste** : impression A4 paysage d'un service, une page par quart.
- [ ] **Impression TV** : feuilles d'un service à la même échelle, texte ≤ 12 pt, lisible en fab.
- [ ] **Personnel** : impression du tableau filtré (pastilles, colonnes centrées, rien de rogné).
- [ ] **Référentiel** : plus d'ascenseur horizontal (colonnes N° rot, quarts abrégés, catégorie).

## À vérifier sur le terrain (lot du 2026-12-10)
- [ ] **Coupure de 11 h** : poser une affectation trop proche (saisie puis glisser-déposer) →
      message visible + fenêtre ; horaire corrigé → affectation posée ; Annuler → rien écrit.
- [ ] **Ctrl+clic** Service / Équipe au Planning (Fab + MP) ; passage au Placement / Matrice par
      le menu (premier service repris, pas de grille vide).
- [ ] **Formation atelier** : cocher « Formation sur poste » sur le motif (Param. RH), choisir le
      poste à la pendule, le voir au Placement (pointillés, hors effectif), sur les PDF et
      l'Affichage par poste.
- [ ] **Intérim gris / jaune** au Planning (H/F renseigné dans Personnel) ; jaune partout ailleurs.
- [ ] **Personnel** : Excel, tri par en-tête (livret), fusion de la paire « Parti avec matricule /
      Actif sans », création (bouton « Création… », erreur dans la fenêtre).
- [ ] **Champs date** : clic n'importe où → calendrier (Chrome / Edge), y compris dans les modales.
- [ ] **Affichage** : date du jour par défaut, lundi → vendredi, week-end seulement s'il est travaillé.

## À vérifier sur le terrain (lot du 2026-12-11)
- [ ] **Param. RH** : cocher « Agences » sur « Non Dispo » (Le Bignon) → visible au planning des
      intérimaires (écran, PDF, Excel), toujours « Absence » sur la TV.
- [ ] **Affichage TV** : gras = horaire différent de la semaine ou saisi à la pendule (cas PAIR,
      semaine du 14/12) ; week-end seulement si l'ordo l'a ouvert (semaine 53).
- [ ] **Planning Par poste** : poignées, glisser du milieu, jour occupé qui bloque, refus annulé.
- [ ] **Absences** : impression A4 portrait sans page blanche, commentaire lisible.
- [ ] **Personnel** : recherche qui passe au-dessus des filtres (un « Parti » retrouvé).
- [ ] **Ctrl+clic** sur Matrice, Habilitations, Visites, Bilans ; report par le menu.
- [ ] **Référentiel** : postes périphériques reclassés en « Périphérique » sur les DEUX sites ; nouvelle
      catégorie lue dans la Feuille de route, Polyvalence, Assez de compétences ?, GPEC.
- [x] **Objectif opérateurs** : rôle « Production » créé, saisie à l'Ordonnancement et bilan du
      Planning vérifiés par l'utilisateur le 2026-12-11.

## Base de données
- [ ] Table `parametre_affichage` inutilisée depuis le 2026-12-10 (fenêtre TV retirée) : retirer
      son écriture dans `platform/actions.ts` puis la supprimer par une migration.
- [ ] Table `import_absence_personne` inutilisée depuis le retrait de l'import des absences RH
      (2026-11-05) : la supprimer par une migration une fois le retrait confirmé.
- [ ] Commentaire de la migration 0094 : il décrit encore une grille 0-11 et un champ `postes` ;
      le format réel (grille 15 × 15, `places`) est dans `src/lib/mise-en-page-pdf.ts`.
- [ ] RLS `audit_log` : `can_read_audit()` nomme encore admin + codir. L'écran Journal ne
      s'en sert plus (lecture service_role après la garde de module) ; l'aligner sur la
      matrice ou la laisser comme simple filet.

## Planning « Par poste »
Spécification : `tasks/planning-par-poste.md`.
- [ ] Mesurer la fluidité au Bignon (99 postes) ; virtualiser les rangées si besoin.
- [x] Impression de la vue par poste : faite le 2026-12-04 en A4 paysage, depuis l'index de
      l'Affichage (« Affichage par poste »), pas de bouton au Planning (demande utilisateur).
- [x] Glisser-déposer d'une barre dans sa rangée (déplacement, durée par poignées) : fait le
      2026-12-11. Reste **plus tard** : déposer une barre sur une AUTRE place.

## Visites médicales (module RH)
- [ ] **Import initial de l'historique** des visites (matricule, date, type, éventuelles
      ANCI). Sans lui, tout le personnel apparaît « En retard ». Format à obtenir des RH ;
      l'ancien import des absences RH (retiré le 2026-11-05, voir l'historique git de
      `src/lib/import-absences-rh.ts`) peut servir de modèle.
- [ ] **Relire les déclencheurs posés par la migration 0076** avec les RH : quarts de nuit,
      habilitations à autorisation de conduite, motifs d'arrêt cochés pour la reprise.
- [ ] **Postes à risques particuliers** : à cocher depuis la liste annuelle transmise au
      service de santé au travail (à demander aux RH, sans noms).
- [ ] **Motifs d'arrêt** : vérifier qu'AT, maladie professionnelle et maternité sont
      distincts de « AM » ; sinon la règle de reprise ne les distingue pas.
- [ ] **Visite de mi-carrière** (L4624-2-2) : type créé mais désactivé (pas de date de
      naissance). À confronter à la convention collective applicable.
- [ ] Rappel « rendez-vous de liaison » à 30 jours d'arrêt (L1226-1-3) : non codé.

## Sécurité / multi-site
- [ ] **Test d'isolation « en conditions réelles »** — les gardes actuelles sont statiques
      (analyse du source). Un vrai test RLS cross-site (deux sites, une base de test)
      reste à mettre en place quand un environnement de test avec base dédiée existera.
- [ ] **CSP sans `'unsafe-inline'`** (scripts) : passer à un nonce par requête posé par le
      proxy ; demande de rendre les pages dynamiques, à mesurer avant.
- [ ] **Domaine `polaris.app` + sous-domaines par site** — cosmétique, non bloquant
      (cf. `tasks/multi-site.md`).

## Chantiers techniques
- [ ] **Lenteurs post-0053 à investiguer** — pistes : index sur composite FK/PK
      `jour_quart` (EXPLAIN planning + placement), invalidations de cache Next.
      Cf. `tasks/multi-site.md`.
- [ ] Prochain candidat React Compiler : `PlacementBoard`.
- [ ] Pistes de l'audit du 2026-11-03 : Personnel lisant le référentiel par les caches de
      `refdata` (comme le Planning) ; index `placement (site_id, jour)` à confirmer par un
      EXPLAIN avant migration.
- [ ] **Montées de version écartées le 2026-12-07** (mineures faites : Next 16.5.0, React 19.3.1,
      supabase-js 2.120) : `@supabase/ssr` 0.10 → 0.12 (gère les cookies de connexion : à faire seule,
      connexion testée), Vitest 5, TypeScript 7 (nouveau compilateur, aucun gain en ligne),
      `@types/node` à aligner sur le Node du projet Vercel (22 ou 24). Audit npm : 0 vulnérabilité.

## Consommation Supabase (analyse du 2026-10-14)
Quota gratuit « Log Ingestion » de 1 Go/mois (0,77 Go au 14/10) : une ligne de journal par
appel à la base. Fait le 2026-10-14 : socle en cache (profil, droits, modules masqués),
types de contrat lus seulement par les ops qui en ont besoin (`/api/personnel`),
rechargement auto de la TV retiré, `fetchAll` par total demandé d'emblée (`count=exact`, 2026-10-16 :
plus aucune tranche vide), référentiel du Placement en cache (~13 appels de moins par affichage),
Ordonnancement sans rechargement à chaque case, TV en mise à jour économe.
Reste, par ordre d'impact :
- [ ] **Listes d'ids dans l'URL** (`.in("personne_id", [200-400 ids])`) : 8 à 15 Ko par ligne
      de journal, répétés à chaque tranche. **Planning fait le 2026-10-14** (filtre `site_id` /
      `statut` + tri en mémoire, horaires par place en cache), **Placement et Matrice aussi**
      (listes de postes gardées quand un service est filtré : courtes), **Journal aussi** (noms lus
      par site, lignes / postes du cache ; la recherche garde sa liste plafonnée à 38 ids). TV faite aussi.
- [ ] **Planning** : relit toute la matrice du site à chaque affichage
      (`planning/page.tsx`, `MatRow`), même filtré sur un service.
- [ ] Placement, encore lus à chaque affichage : `poste_competence_requise` (le nom et la
      durée de l'habilitation y sont joints : invalider aussi depuis les écrans d'habilitations),
      `chargerNuitsAvant` (4 appels, partagé avec Planning et TV).
- [ ] Planning, Ordonnancement, TV, Bilans : passer eux aussi par le référentiel en cache.
- [ ] Personnel : `refresh-statuts` à chaque ouverture de l'écran (une fois par jour suffit).
- [ ] **0090 appliquée le 2026-10-14** (journal compact) : vérifier sur les premières lignes
      écrites après coup (plus de created_at / updated_at / site_id dans old/new_values,
      taille moyenne en baisse). Option non retenue pour l'instant : raccourcir la
      conservation du Planning (décision utilisateur).

## Décisions ouvertes (arbitrage utilisateur)
- [ ] **Anonymisation RGPD** — conserve matricule, badge, sexe, pointure, contrats,
      motifs d'horaires : c'est une **pseudonymisation**, pas une anonymisation. Soit
      effacer tout ce qui ré-identifie, soit renommer le bouton. (Le journal d'audit, lui,
      est purgé des traces d'identité depuis 0086.)
- [ ] **Placement multi-quart** — afficher les quarts cochés côte à côte (3 dispositions
      proposées, en attente d'arbitrage).
- [ ] **Placement V2** — vrai plan géographique (image d'atelier + position x/y des
      postes, écran de calibrage) → migration à prévoir. La V1 schématique est en place.
- [ ] **Poste à cheval sur deux lignes** (sortie de ligne servant A et B) — EN ATTENTE.
      Proposition du 2026-10-13 : ligne principale + lignes partagées
      (`poste_ligne_partagee`, migration 0090) ; besoin si AU MOINS une ligne ouverte,
      compté une fois ; reflet en pointillés au Placement ; Matrice / bilans inchangés
      (ligne principale). Alternative sans code : une ligne commune « Sortie A/B ».
      À trancher : option, règle du besoin (une / toutes), même service seulement ?,
      placement depuis le reflet, impression du reflet.

- [ ] **Bascule Matin ↔ Après-midi instantanée au Planning** — depuis le retrait du cache de
      navigation (2026-11-27), chaque bascule relit la page. Si c'est trop lent à l'usage :
      charger les quarts d'un coup côté Planning (proposé, pas demandé).
- [ ] **Écran TV depuis la page Affichage couloir** : semaine entière aussi, comme le lien TV
      du Planning ? (question posée le 2026-11-27, sans réponse.)
- [ ] **» des absences réservé à certains motifs** : possible par une case par motif dans
      Param. RH (proposé le 2026-11-27 ; aujourd'hui ouvert à tous les motifs).

- [x] **Objectif CDT de Julien (Condi)** — réalisé le 2026-12-11 sous une autre forme (spec
      `tasks/objectif-operateurs.md`) : catégorie « Périphérique » (0102) et objectif OPÉRATEURS par
      service × jour × quart (0103), case vide = Référentiel, compté dans la ligne Opérateurs du
      bilan du Planning. Reste ouverte l'option « correction du surnombre ».
- [ ] **Objectif opérateurs, suites possibles** (écartées de la V1) : l'afficher au Placement,
      dans la Feuille de route, sur la TV ; dans l'Ordonnancement, montrer les opérateurs déjà placés.

## Rappels
- Tests et build avant chaque commit, en lisant leur **code de sortie** (pas de
  `vitest | grep`, cf. `lessons.md` L51) ; commit + push sur `main` (déploiement Vercel
  auto). Auteur git = `jf.gautreau@gmail.com`.
- Toute nouvelle migration s'exécute **manuellement** dans le SQL Editor Supabase ; le
  code qui la lit ne part qu'une fois la migration appliquée.
