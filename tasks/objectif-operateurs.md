# Objectif opérateurs + catégorie Périphérique (2026-12-11)

## Besoin
La production fixe le nombre d'opérateurs voulus au conditionnement, jour par jour et
par quart (matin / après-midi / nuit). Le Planning compte, dans son bilan, les
opérateurs placés contre cet objectif. Un opérateur du CDT déplacé sur un poste
opérateur de ligne reste compté ; sur un poste conducteur ou périphérique, non.

## Décisions (utilisateur)
- **Comptage par poste tenu** : toute personne placée sur un poste de catégorie
  `operateur` (intérimaires compris).
- **Nouvelle catégorie `peripherique`** (0102) plutôt qu'une case « compte CDT » :
  « Opérateur » = opérateurs de ligne + CDT. Affichée **partout** comme catégorie à part
  entière (Référentiel, bilan Planning, Feuille de route, Polyvalence, Assez de
  compétences ?, GPEC) — liste commune `src/lib/categories-poste.ts`.
- **Objectif par service**, saisi à l'Ordonnancement ; case vide = besoin du
  Référentiel (effectif des postes opérateurs des lignes ouvertes).
- **Portée V1 : bilan du Planning seulement** (pas le Placement, ni la Feuille de route,
  ni la TV).

## Approches écartées
- Case « compte CDT » par poste : explicite mais ne fait pas apparaître les périphériques
  dans les bilans.
- Exclusion par regroupement de ligne : faux dès qu'un poste périphérique est sur une
  ligne de production.
- Objectif par ligne : plus fin, trop long à saisir pour la production.

## Réalisation
- **0102** `categorie_peripherique` : CHECK de `poste.categorie` à 4 valeurs.
- **0103** `objectif_operateurs` : `(site_id, atelier_id, jour, quart_code, nombre)`,
  unique `(atelier_id, jour, quart_code)`, lecture RLS bornée au site, écriture
  service_role, audit, `verifier_site_fk`.
- Droit `objectif_operateurs` (`MODULES`, `menu: false`, personne par défaut). Rôle
  « Production » = `ordonnancement: read` + `objectif_operateurs: write`.
- Route `/api/ordonnancement/objectif` (garde du droit, service vérifié, quart du site,
  saisie refusée 422 si le quart est inactif ce jour — vider reste permis).
- `OrdoGrid` : ligne « Objectif opérateurs » sous chaque service ; saisie en quittant la
  case ; gris = Référentiel (suit les cases cochées), gras / jaune = saisi.
- `PlanningGrid` : `catRequis.operateur` = `objectifTotal()` des services affichés
  (`src/lib/objectif-operateurs.ts`, testé) ; info-bulle de la source ; « /N » en gras si
  saisi par la production.

## Mise en service
1. Exécuter 0102 puis 0103 dans le SQL Editor.
2. Référentiel : passer les postes périphériques en « Périphérique » (deux sites) ;
   vérifier que les postes CDT sont en « Opérateur ».
3. Créer le rôle « Production » (Ordonnancement en lecture, Objectif opérateurs en
   écriture) et les comptes ; recette avec un compte de la production.
