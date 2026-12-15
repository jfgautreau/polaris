# Détail par écran — Polaris

> **Ne pas lire d'office.** Les règles de travail, la stack, les permissions et les
> pièges tiennent dans **`CLAUDE.md`** (chargé automatiquement). Ce fichier est la
> couche de détail : à consulter quand on touche précisément un des écrans ci-dessous.
> Historique des sessions et des migrations : `git log` et `ARCHITECTURE.md`.

## Placement (`/placement`)
- **Prénoms** (2026-11-05) : tuiles du plan et 3 PDF en « NOM Prénom » complet (`NomPrenom`, prénom
  insécable qui passe à la ligne d'un bloc) ; la pastille `.chip` n'est plus `nowrap` (rayon 10 px).
- **Mise en page des PDF** (2026-11-05, migration 0094, droit `placement_pdf`) : éditeur
  `/admin/mise-en-page-pdf` (`MiseEnPageEditor`, pointer events, grille 15 × 15, enregistrement explicite,
  « Copier depuis… » un autre PDF du service, « Revenir à l'automatique » = DELETE). Route
  `/api/placement-mise-en-page` (garde du module, atelier vérifié du site, `validerMiseEnPage` : blocs dans la
  grille, une fois chacun, lignes du service ; postes de la ligne seulement, dans le cadre, sans chevauchement). Le Placement lit la mise en
  page du service (RLS) ; à l'impression, `ajusterGrille()` remplace `ajusterFeuille()` et la classe de page
  vient du format choisi (`feuille()`). Migration 0094 appliquée le 2026-11-05.
Saisie « un jour / un quart » par glisser-déposer. **Module de droits à part entière**
(`MODULES`, entrée normale de `MAIN_ORDER`) ; sa page exige `write`, donc l'entrée de
menu suit l'écriture, pas la lecture.
- **Écrit dans `placement`** via `/api/placement/cell` — même route que le Planning →
  lien automatique avec Planning, Bilans et TV. Aucune table dédiée.
- Plan **schématique auto-généré** (postes de l'atelier groupés par ligne) = zones de
  dépôt avec `présents/requis`. La **V2** prévue est un vrai plan géographique (image
  d'atelier + position x/y des postes) → migration + écran de calibrage à venir.
- Liste de droite : personnel actif **pré-filtré sur l'équipe qui tourne ce quart ce
  jour** (`defaultEquipeId`), regroupé *à placer → absents → sur poste → autre quart*.
- **Aide à la compétence** au glissement : postes compatibles en vert, restrictions
  (`matrice` = -1) en rouge, niveaux insuffisants grisés.
- `/api/placement/copy` : copie les affectations d'un jour vers un autre, même quart,
  en deux modes — `ecraser` (défaut) ou `completer` (ne touche à aucune personne déjà
  saisie ce jour-là). Mode appliqué côté serveur.
- ⚠️ `placement` est unique par **(personne, jour)** : `/api/placement/cell` renvoie
  **409** si on pose la personne sur un autre quart le même jour. Si l'état client
  connaît l'autre affectation (`autreQuart`), le board la libère d'avance (delete puis
  upsert). Sinon (état périmé après copie / navigation), le 409 remonte tagué
  (`autreQuart`) et le board ouvre la modale **« Placer quand même (retirer de l'autre
  quart) »** (`askAutreQuart` → `confirmerAutreQuart`) au lieu d'un échec muet — P1c,
  2026-09-15, cf. CLAUDE.md § Placement.
- Board **keyé** sur `atelier|jour|quart` : il remonte à chaque changement de filtre,
  réinitialisant l'état local depuis les props serveur (cf. `lessons.md` L26).
- **Lignes fermées** : le plan applique `jour_quart` / `ouverture_quart` comme le
  Planning (asymétrie des défauts dans CLAUDE.md). Semaine non initialisée → plan vide
  + message renvoyant vers l'Ordonnancement.
- **Cases numérotées** : `poste.numero_rotation` développé par `parseNumeros()` ; au-delà
  des numéros saisis (et postes non numérotés) → zone « sans numéro ». Depuis le 2026-10-19,
  un numéro peut être un nom de place avec espaces (« Aide palettisation », séparateurs `,` `;`,
  150 car. au total) ; la pastille passe à la ligne au-delà de 45 % de la case, jamais rognée.
- **Alertes couleur** : sureffectif → tuile orange ; niveau sous le minimum du poste →
  pastille rouge ; habilitation manquante/périmée → rouge **encadré** (distinct du niveau).
- **Vue Absences** : `SlideSwitch` Plan / Absences (`?vue=absences`), une carte par motif,
  filtrée par l'atelier affiché.
- **Avertissement « À vérifier avec les RH »** (module Visites médicales) : `/cell` et
  `/move` peuvent répondre **428** avec `alertesRh` (messages génériques, jamais de
  motif), dans le même 428 que les habilitations manquantes. Le board ouvre la modale
  `askRh` → « Placer quand même » renvoie `forcer: true`. Au Planning, la modale de
  forçage existante affiche les deux (`Refus = { manquantes, alertes }`). Les quatre cas
  sont **désactivés par défaut** (`Param. Visites → Alertes`) : sans cas actif, la route
  ne lit que les réglages.
- **Navigation par jour** (`JourNav.tsx`, remplace le `<input type="date">` natif) : les
  flèches **◀ / ▶ sautent** au jour **ouvert** précédent / suivant (≥ 1 ligne de l'atelier
  ouverte sur le quart courant ; repli ±1 j si aucun connu). Le **calendrier déroulant
  grise** (désactive) les jours sans ligne ouverte — le natif ne sait pas désactiver des
  jours arbitraires. `openDays` calculé **serveur** (`page.tsx`) sur une fenêtre
  **[-90 ; +150] jours** autour du jour affiché, bornée **quart + atelier** (mêmes règles
  que `ligneOuverte` : `jour_quart.actif` + `ouverture_quart`, défaut ouvert), à laquelle
  la navigation du calendrier est bornée. **Aujourd'hui** est marqué en vert (même style que
  le `DateRangePicker` des absences : `STYLE_AUJOURDHUI`, `src/lib/calendrier.ts`).
- **Trois boutons PDF**, mise à l'échelle **mesurée** (cf. `lessons.md` L16, L42) :
  - **PDF Manager** (`mode="ce"`, **A4**) = plan + colonne « **Absents / TP du jour** » (tous
    les motifs, + bloc « Temps partiel » : personnes TP ce jour non placées ni absentes, TP
    calculé serveur). **Sans couleur de ligne** : seuls le surnombre (fond orangé) et le hors
    compétence (rouge) sont en couleur.
  - **PDF pour Affich.** (`mode="simple"`, ex-« PDF opérateurs », **A3**) = plan + colonne
    « **Absents du jour** » limitée aux motifs `visible_operateurs` (0083, cochés dans
    Param. RH ; colonne absente s'il n'y a personne). Codes d'alerte en noir.
  - **PDF pour Affich. + heures** (`mode="heures"`) = la même, avec l'horaire de chacun au
    bout de son nom (résolu **serveur** dans `page.tsx` par `src/lib/horaires.ts` :
    pendule > TP > place > poste, variantes après une nuit).
  - **Couleur des lignes** (PDF pour Affich. seulement) : une ligne qui **tourne** (≥ 1
    personne placée sur un de ses postes) prend `ligne.couleur` (0082, Référentiel) :
    liseré, bandeau pâle sur le nom des postes. Une ligne sans personne est **« à l'arrêt »**
    (pointillés, gris) — sauf une ligne d'**encadrement** (que des postes `categorie =
    manager`), jamais à l'arrêt ; une case manager n'est jamais grisée.
  - **Mise en page compacte, portrait OU paysage** : `ajusterFeuille()` mesure le plan dans
    les deux orientations (A4 pour le Manager, A3 pour les autres) et garde la plus grande
    échelle (portrait seulement s'il gagne > 5 %) ; pages nommées `plcA3`, `plcA3P`,
    `plcA4P` (globals.css) via une classe posée sur `<body>` le temps du print (L52).
  - Sur toutes : **numéros de rotation imprimés même vides** (« n° · libre »), nom (et heure)
    sur une ligne, **commentaire du jour** dessous en retrait. Le plan imprimé exclut les
    postes `imprimable = false` (`groupsImpr`).
  - **En-tête** : grille 3 colonnes `1fr auto 1fr` — service à gauche, quart en **pastille
    noire** au centre, date en toutes lettres à droite. Hors de `printInner` : jamais réduit,
    sa hauteur est retranchée de la cible.
- **Écran** : les rangs d'un poste (numéros + occupants) se répartissent en **2-3 colonnes**
  (10 lignes max par colonne, variable CSS `--cols`) — chaque occupant est une rangée.
- **Colonne « À répartir »** (2026-10-07) : les postes `zone_attente` (0077, ex. CDT) sortent
  du plan (`groupsPlan`) et s'affichent entre le plan et les noms (`postesAttente`, 220 px,
  violet) ; mêmes `chip` / `overProps` / `clickTarget` qu'une tuile. Ligne mixte : seuls les
  postes en attente partent. Les PDF partent de `groups` (seule « Impr. » décide) ; leurs
  occupants sont « placés », donc hors du compteur « à placer ».

## Personnel — impression (`ImpressionPersonnel`, 2026-12-04)
- Imprimante sous « + Ajouter » : imprime le tableau tel qu'il est filtré. Au `beforeprint`,
  chaque champ est remplacé par son texte (`data-pp-texte`, couleurs des pastilles reprises),
  l'en-tête est cloné, colonnes d'action masquées, page réduite pour ne rien rogner ;
  `afterprint` défait tout. Colonnes étroites (TP, pointure) centrées.

## Personnel — recherche au-dessus des filtres (2026-12-11)
- Dès qu'un terme est tapé (`enRecherche`), `passeFiltres` ne regarde plus que la recherche :
  statut, fiche incomplète, contrat, service et équipe sont ignorés, gardés dans l'URL et grisés
  « en veille » (opacité, info-bulle) avec la pastille « Recherche sur tout le personnel ».
  Recherche vidée → les filtres reprennent. Statut et Contrat acceptent le Ctrl+clic.

## Personnel — Excel, tri, création (2026-12-10)
- **Excel** à côté de l'imprimante : mêmes lignes (filtres + tri) et mêmes colonnes que
  l'impression, boutons rendus en texte (Abs. → départ prévu, ⚠ 18m → date, une colonne par
  accueil), dates en vraies dates Excel, fichier `Personnel-AAAA-MM-JJ-HHhMM.xlsx` (`xlsx.ts`).
- **Tri par en-tête** (`src/lib/personnel-tri.ts`) : 1er clic ▲, 2e ▼ ; vides toujours en fin ;
  départage nom, prénom, id ; `?tri=<col>&sens=desc` par `replaceState`. Une ligne en cours de
  frappe garde sa place (valeur « figée » d'avant la saisie) jusqu'au prochain clic d'en-tête.
- **Création** : bouton « Création… » désactivé + garde par ref (le double clic créait deux
  fiches, le contrôle d'homonyme ne voyant pas encore la première) ; erreur affichée DANS la
  modale (avant : 4 s dans l'en-tête, derrière la modale) ; filtres levés dans `doCreate` ;
  annonce verte 8 s. Côté API, si le contrat échoue, la fiche tout juste insérée est supprimée.
- « Cycle de vie » s'appelle **« Historique »** à l'écran (composant `CycleDeVieModal` inchangé).

## Personnel — Historique, ex-« Cycle de vie » (`CycleDeVieModal`)
- Arrivée, départ prévu et statut sont **dérivés des contrats** (`contrat_periode`) ; le
  statut bascule par `rafraichir_statuts_personnes()` (cf. L48).
- **Affectations hors contrat** (2026-10-08) : le pré-remplissage et les saisies refusent
  déjà un jour qu'aucun contrat ne couvre, mais une fin de contrat saisie ou avancée
  **après** coup laissait les affectations déjà posées (cf. L49). La modale affiche un
  bandeau rouge « N affectations hors contrat déjà posées : jj/mm (poste)… » et un bouton
  **Retirer…** avec confirmation en deux temps. `/api/personnel` ops `hors-contrat-list` /
  `hors-contrat-retirer` : lignes à venir (jour ≥ aujourd'hui) poste / NT / TP dont le jour
  n'est couvert par aucun contrat (`motifInactivite`) ; absences conservées.
  **Validation à la saisie** (2026-10-19) : à la sortie d'un champ date (ou après suppression
  d'une période), si de **nouveaux** jours hors contrat apparaissent, une fenêtre propose
  « Retirer ces N affectations » / « Les garder » (`onSaisieTerminee` de `PeriodesEditor`,
  qui attend les enregistrements en vol ; jamais au changement : une date s'enregistre à
  chaque frappe). Fermer la modale juste après la saisie attend la vérification. Jours déjà
  présents à l'ouverture ou gardés : bandeau seulement. Le retrait ne demande plus que le
  droit d'écriture Personnel (garde de la route) et s'inscrit en un lot du Journal.

## Personnel — fusion et suppression RGPD
- **Fusion de deux fiches** (`/api/personnel/merge`, 2026-11-03) : un seul appel à la
  fonction SQL `fusionner_personnes(p_keep, p_dup, p_site, p_patch)` (0092, service_role) —
  toutes les références (FK introspectées) passent sur la fiche gardée dans la même
  transaction, les conflits d'index uniques sont résolus en gardant la ligne existante.
  **Colonnes uniques de la fiche** (2026-12-10, `src/lib/fusion-personnes.ts`) : le complément
  des champs vides copiait le matricule du doublon AVANT sa suppression → index
  `personne_site_matricule_unique` → « Cette valeur existe déjà » (cas type : fiche recréée
  sans matricule gardée, ancienne fiche « Parti » avec matricule en doublon). Le matricule est
  désormais écrit après la fusion ; `messageDoublonPersonne()` nomme la donnée en double.
  Ensuite `syncPersonneFromPeriodes()` (et `syncPersonneTP()` si des périodes de temps
  partiel ont bougé) — helpers de `src/lib/personne-reflets.ts`, partagés avec
  `/api/personnel`. Sans ce recalcul (bug du 2026-11-04), la fiche gardée affichait le type
  de contrat / l'agence du doublon (« Intérimaire ») alors que ses contrats disaient CDI.
- **Suppression (droit à l'oubli)** : `SupprimerPersonne.tsx` lit
  `/api/personnel/[id]/impact` (droit `rgpd` en écriture, comptages `head: true` bornés au
  site) et l'écrit sous le bouton et dans la confirmation : jours placés sur un poste (dont
  à venir, en orange avec ⚠), jours d'absence, habilitations, contrats. Lecture impossible
  → la confirmation le dit. `anonymiserPersonne` / `supprimerPersonne` filtrent par
  `site_id` ; une suppression qui ne touche aucune ligne → « Personne introuvable sur ce site ».
- **Export RGPD** (`/api/personnel/[id]/export`) : tables volumineuses lues par `fetchAll` ;
  le dossier médical (visites) n'en fait pas partie.

## Temps partiel (`personne.tp_config`, jsonb, options cumulables)
Modale `TempsPartielModal`, API `/api/personnel` op `tp`. Périodes datées dans
`tp_periode` (migration 0052) avec repli sur `personne.tp_config`.
- `demi` : `{ mode: matin|aprem|tournant, source: quart|horaires, matin?/aprem?: {dow:{debut,fin}} }`.
- `off` : `{ dow: ["matin","aprem"] }` demi-journées non travaillées.
- `horaires` : `{ dow: {debut,fin} }` horaires journée entière.

⚠️ **Calcul de `tpBlocked`** (`src/app/planning/page.tsx`, côté serveur). « TP » s'écrit
dans le planning quand l'une des deux conditions est vraie :
1. **Journée entière off** — les deux demi-journées `matin` et `aprem` dans `off`.
2. **Équipe sur le créneau non travaillé cette semaine** — si l'équipe tourne et se
   retrouve, la semaine considérée, sur le créneau que la personne ne fait pas. Ex.
   Sylvie mi-temps après-midi (off matin) en équipe B tournante : la semaine où B est au
   matin → TP tous les jours ; la semaine où B est l'après-midi → rien. D'où un **TP
   automatique une semaine sur deux**, via `rotByWeek[wi]` + `equipe.quart_fixe`.

⚠️ **Ne pas confondre `tpBlocked` (TP, fond violet) et `horsEffectif`** (hors effectif,
fond gris) — deux canaux distincts de bout en bout (cf. `lessons.md` L28). L'ancienne
flèche `tpRedirect` a été supprimée.

⚠️ **TP MATÉRIALISÉ** (migration 0064). Le calcul `tpBlocked` ci-dessus reste l'**aperçu**
des semaines **non chargées**. Le bouton « TP + postes fixes » du Planning pose de **vraies
lignes `placement.tp`** (jeton `"TP"`, déplaçables au glisser-déposer) et un marqueur
`tp_charge(site_id, semaine_lundi)` : sur une semaine chargée, le calcul virtuel s'éteint et
seules les lignes réelles font foi (sinon un TP déplacé serait recréé). Le virtuel s'éteint
AUSSI dès qu'une vraie ligne de placement existe pour la case. La **TV** suit les lignes
réelles sur les semaines chargées (jour de TP éventuellement déplacé), repli calculé sinon.

Priorité d'affichage de l'horaire (TV) : **exception ponctuelle > temps partiel > standard**.

## Planning (`/planning`)
- **Lot du 2026-12-11** :
  - **Par poste — barres** (maquette `tasks/maquette-planning-par-poste.html`, noms fictifs) :
    poignées aux deux bouts = allonger / raccourcir dans la semaine ; milieu glissé = déplacement ;
    menu du clic : un jour avant / après, « déplacer vers », retirer. Un jour occupé BLOQUE
    (`bloqueur` : la barre s'arrête avant) ; un refus serveur annule tout le déplacement
    (`changerPlage`). Flèche `»` retirée de cette vue ; « (effectif N) » au bout du nom ;
    habilitations requises en bulle au survol du nom du poste.
  - Gain de hauteur : plus de blanc au-dessus de la bande de quart, sous les alertes, ni
    au-dessus du premier nom.
  - Formation sur poste : « → poste » centré en bas de la case (`left/right: 14`).
- **Lot du 2026-12-10** :
  - **Intérim F/H** (`planning-interim.ts`) : femme = gris `#cbd5e1`, homme / sexe vide = jaune ;
    Planning seul (Par nom : nom ; Par poste : barre). `interim.ts` inchangé.
  - **Managers** (`?mgr=1`, `FiltrePersonnesToggle`) : poste fixe `manager` (postes inactifs
    compris) OU placé sur un poste `manager` un jour affiché, tout quart ; UNION avec Conducteurs.
  - **Multi-sélection** (`planning-filtres.ts`, ≤ 20 valeurs) : `atelier=a,b`, `equipe=a,b` par
    Ctrl/Cmd+clic ; serveur en union (postes, besoin, bilan, personnes) ; quart déduit, « Suivre
    l'équipe » et `»` du jour exigent une seule équipe ; « Tous » vide les services, retirer la
    dernière équipe ramène en Auto. Menu : première valeur seulement.
  - **Coupure de 11 h** : le refus 422 était bien annoncé, mais dans un `div` absolu sans
    z-index, caché sous les en-têtes sticky (z 20-25) — « Enregistré » / « Échec » aussi. Bandeau
    fixe bas (z 120). `refusCoupure` renvoie `periode` + `voisins` ; modale (Par nom, saisie et
    glisser) préremplie, contrôlée par les règles pures (`coupure-horaire.ts`, `phraseCoupure`),
    `/cell` / `/move` reçoivent `horaire` : horaire écrit d'abord, affectation ensuite,
    `restaurerHoraire` si elle échoue ; le 428 d'habilitation reprend l'horaire. Par poste : message seul.
  - **Formation sur poste** (0100) : voir CLAUDE.md ; pendule avec menu de postes
    (`optionsPostesFormation` / `postesProposes`), « → nom court » en 8 px absolu dans la case.
- **Bilan, ligne « poste au choix »** (2026-11-05) : menu déroulant des postes de la grille (rangés par
  ligne), présents / effectif requis du poste sur le quart du jour (0 si sa ligne est fermée), rouge si
  manque ; choix gardé dans `localStorage planning.bilanPoste`. Rangée sticky n° 6, Alertes passe en 7
  (`STICK_TOP`). Compilateur React toujours actif sur `PlanningGrid` (vérifié après build).
- Filtres, dans l'ordre : **Quart / Atelier / Équipe**. Choisir un quart auto-sélectionne
  l'équipe de la rotation de la semaine (`rotationForWeek()` depuis `rotation_reference`,
  sinon `equipe.quart_fixe`) ; le filtre Équipe force une autre équipe. Aucune équipe
  associée → équipe vide (toutes les personnes).
- Panneau d'affectation (`.cellpick`) : ateliers en colonnes côte à côte, **sans
  ascenseur** ; les ateliers longs (ex. CONDI) sont répartis sur jusqu'à 3 colonnes.
  ⚠️ **S'ouvre TOUJOURS sur les postes compétents** (matrice, niveau ≥ min hors
  restriction) : l'état de la bascule « Voir tous » n'est **plus mémorisé** (ni
  localStorage, ni entre deux ouvertures — `setShowAllPostes(false)` à chaque clic de
  case). ⚠️ « **Voir tous** » affiche **TOUTE l'usine** (tous ateliers), pas seulement
  l'atelier filtré : le filtre atelier ne cadre que la grille et les indicateurs, pas les
  postes plaçables (prêt inter-atelier). Le panneau lit `allGroups` + `openAllByIso`
  (indépendants du filtre), la compétence étant calculée depuis l'objet poste.
- **Chargement « ⛁ TP + postes fixes »** (`FillIcon`, pot de peinture) dans l'**entête de
  CHAQUE semaine** (modèle « Initialiser » d'Ordonnancement), → `/api/placement/prefill`,
  **semaine cliquée uniquement**, écriture complète (`canPrefill`). Deux passes, dans cet
  ordre : (1) **matérialise les TP** de la semaine (vraies lignes `placement.tp`, cf.
  migration 0064, + marqueur `tp_charge` qui éteint le calcul virtuel), (2) **pré-remplit les
  postes fixes** (`personne.poste_fixe_id`). ⚠️ **Affectation AUTOMATIQUE : ne demande pas,
  ne force pas** — une personne **non habilitée** pour son poste fixe **n'est pas placée**
  (contrôle groupé). N'écrase jamais une case remplie (`ignoreDuplicates`). Recharge la vue
  au succès (l'état local ignore `router.refresh()`).
- **Glisser-déposer des affectations** (DnD natif) : on **DÉPLACE** une case remplie (poste,
  NT, ou **TP réel**), **jamais une absence**, vers une case **vide**, entre jours et
  personnes. Déplacement seul, dépôt refusé sur case occupée/bloquée. Route
  `/api/placement/move` (contrôle d'habilitation sur la personne d'arrivée → modale de
  forçage `askMove`, recalcul du numéro de rotation libre). Un TP réel devient déplaçable ;
  le déplacer ne le fait pas revenir (le marqueur `tp_charge` a éteint le recalcul).
- **Bandeau de filtres** — 3 colonnes (nav Année/Mois/Semaine · Quart/Atelier/Équipe ·
  boutons 🕐/🤒) alignées par une **hauteur de rangée commune** :
  `.planning-top .filterrow { min-height }` (cf. `lessons.md`, piège du `margin-top`
  global sur les `<button>`).
- Options de case construites **à l'ouverture seulement** (`onMouseDown`/`onFocus`) :
  sinon ~110k `<option>` dans le DOM.
- Colonne des noms : largeur `nb car. × 8 px + 46` (160–480 px), **pas de troncature**.
- Pendule 🕐 (horaire spécifique, `horaire_exception`) : sur une case affectée, sur le
  motif **Formation**, et tant qu'une exception subsiste. Champ libre = **commentaire**
  (colonne `motif` réutilisée) affiché sur la TV. L'infobulle propose l'horaire par
  défaut (`horaire_poste`).
- **Recopie `»`** (règles `src/lib/planning-recopie.ts`, testées, 2026-10-09) : lundi→jeudi =
  fin de semaine en cours ; à partir du vendredi = semaine suivante affichée. Seuls un
  **poste** et le **NT** se recopient ; depuis le 2026-10-15 ils **écrasent les affectations**
  déjà posées (poste, NT — confirmation si une est remplacée), **jamais une absence ni un TP**.
  Un poste hors cycle ce jour-là laisse la case telle quelle. Sur une case vide, `»` **vide la suite** après confirmation
  (postes et NT ; absences et TP conservés). Pas de `»` sur une absence ni un TP.
- **`»` d'un jour** (petite flèche à côté de la date, en-tête) : copie ce jour pour les
  membres affichés de l'**équipe choisie** (masqué en AUTO / Toutes), postes et NT, même
  règle d'écrasement (absences et TP gardés), sans propagation du vide. Compte rendu bref à la place de « Enregistré ».
- **Bande de quart** colorée (MATIN / APRÈS-MIDI / NUIT) au-dessus de chaque semaine, dans
  les deux vues (même quart sur les trois semaines en « Suivre le quart »).
- **Alertes indépendantes du filtre** : habilitations exigées et niveau minimum sont lus pour
  **tous les postes du site** (une personne listée peut être placée dans un autre service).
- Info-bulles de l'horaire spécifique : une borne non saisie est complétée par l'horaire
  du poste (`excLabel(e, std)`), même règle que `src/lib/horaires.ts`. L'horaire du poste
  tient compte de la place (`horaireCase`, calculé serveur) et de la variante après une nuit
  (`horaireApresNuit`, par date).
- **Bouton TV** (2026-12-04) : toujours visible (plus seulement avec un service choisi), ouvre
  l'index `/affichage?retour=<filtres>` ; `retour` (`src/lib/retour-planning.ts`, clés bornées :
  semaine, atelier, quart, equipe, vue, search, cond, par, interim, pend) suit l'impression, l'écran TV
  et l'Affichage par poste ; « ‹ Retour au Planning » rend les filtres.
- Filtre de personnes : libellé « Intérim » (ex-« INT »).
- **TP calculé** (semaine non initialisée) : non déplaçable ; l'infobulle le dit et renvoie au
  bouton « TP + pré-affectation » de la semaine (2026-12-04). Règle inchangée : un TP matérialisé
  ne se dépose que sur une case vide (décision utilisateur, « rien ne change »).
- **Vue « Par poste »** (`?par=poste`, 2026-10-07) — spec `tasks/planning-par-poste.md`.
  Bascule `VueBascule` (SlideSwitch) à **gauche de la recherche** dans les deux vues (prop
  `gauche`) ; `par` propagé par `QuartSelector`, `AtelierFilter` et l'`extra` des
  navigations. Même page serveur : `page.tsx` prépare `parPoste` (postes du quart avec
  `numeros`, `attente`, titulaires ; `equipesQuart` par semaine ; `numeroParCase` ;
  placés hors plan) et rend `PlanningParPoste.tsx` au lieu de `PlanningGrid`. Filtres
  Équipe / Conducteurs et « Suivre l'équipe » masqués. Rangées : `attribuerRangees`
  (n° de rotation > continuité sur place requise > 1re place libre > surnombre) ;
  candidats : `classerCandidat` (`src/lib/planning-par-poste.ts`, testé). Écritures via
  `/cell` avec `proteger: true` (422 sur absence / NT / TP ; retrait borné à
  `poste_attendu`) ; `numero` toujours envoyé (`null` en surnombre). Postes
  `zone_attente` repliés « N à répartir » en tête de service. React Compiler actif
  (`"use memo"`) — aucun `d++` dans une fonction imbriquée (cf. `lessons.md` L47).

## Ordonnancement (`/ordonnancement`)
- **Fenêtre 15 jours** (2 semaines + le lundi suivant), à partir du lundi de la semaine
  choisie. Nav `OrdoQuinzaineNav` (`?debut=<lundiISO>`, flèches par 14 j, bouton
  Aujourd'hui). ⚠️ `weekDays()` **ne pose pas `firstOfWeek`** : la page le remet sur chaque
  lundi (sinon même n° de semaine sur toute la fenêtre — `lessons.md` L39).
- **Grille unique**, en-tête figé par la **méthode du Planning** (deux cartes alignées par un
  `colgroup` partagé + `table-layout: fixed` : en-tête `flex:0`, corps `flex:1` défilant).
  Sous chaque date, 3 sous-colonnes **matin / après-midi / nuit**. **1ʳᵉ ligne « Activation »**
  = bascule `jour_quart` des quarts tournants. Puis **lignes groupées par atelier** (ordre du
  Référentiel : atelier → `ordre_affichage` → nom). Case grise « · » = la ligne ne tourne pas
  sur ce quart ; case verrouillée = quart inactif ce jour.
- **Journée** (pleine journée) **à part, en dessous** ; colonnes alignées (colgroup partagé,
  `colSpan` par jour). ⚠️ **Activation dérivée** : le quart *journée* (détecté sans code en
  dur = quart **sans `creneau` au plus petit `ordre`**) n'a plus de bascule. Son
  `jour_quart.actif` est **maintenu en base = OU(quarts tournants du jour)** par
  `/api/ordonnancement/quart` (à chaque bascule) **et** `/reset-week` (à l'initialisation) →
  Planning / Placement / TV cohérents, sans dérivation dupliquée en lecture.
- **Semaine type** (`/ordonnancement/semaine-type`) : **même trame** sur **7 jours** (Lun→Dim,
  dimanche en rouge), ligne « Activation » (tournants), lignes par atelier, **journée
  dérivée** à part. Gabarit appliqué par « Initialiser ». Gestion des profils inchangée.
- **Bascules optimistes, sans rechargement** (2026-10-14) : une case cochée (quart du jour,
  ouverture d'une ligne) est appliquée tout de suite à l'écran ; plus de `router.refresh()`
  ensuite (il relisait toute la quinzaine sans rien changer : l'état vient de
  `useState(props)`). Gardé après « Initialiser la semaine ». En cas de refus, la case revient.
- **Objectif opérateurs** (2026-12-11, 0103, spec `tasks/objectif-operateurs.md`) : sous l'en-tête de chaque service,
  ligne « Objectif opérateurs », une case par jour × quart tournant. Case vide = besoin du Référentiel en gris
  (`effOp` par ligne, calculé par la page : effectif sur le quart des postes `operateur` ; somme des lignes OUVERTES,
  suit les cases cochées) ; saisi = gras sur fond jaune. Brouillon local, enregistré au `blur` / Entrée (Échap annule),
  optimiste avec retour en arrière. Route `/api/ordonnancement/objectif` : droit `objectif_operateurs` (sans menu,
  personne par défaut), service vérifié, quart du site, 422 si `jour_quart` inactif (vider reste permis), vide = DELETE.
  Rôle « Production » créé : Ordonnancement en lecture + ce droit en écriture (recette OK le 2026-12-11).
  Au Planning, `catRequis.operateur` = `objectifTotal()` des services affichés (saisi, sinon Référentiel) ; « /N » en
  gras si saisi, info-bulle de la source. Rangs figés du bilan dérivés de `CAT_BILANS.length` (`RANG_CHOIX`,
  `RANG_ALERTES`) — ne plus écrire d'indice en dur.

## Matrice de polyvalence (`/matrice`)
- Bilan **plié par défaut** (« + Bilan / − Bilan »), alimenté en **une seule passe**
  `useMemo` sur personnes × postes (pas de balayage par cellule).
- Bascule **Actuel / Cible** = `SlideSwitch` à droite du bandeau (bleu = actuel, vert =
  cible). Recherche centrée, légende à droite.
- En-têtes de poste verticaux, **sur une seule ligne** ; ils répètent le nom de la ligne
  (« Conducteur Thermo 1 » sous « Thermo 1 »). Retirer ce suffixe a été **écarté** par
  l'utilisateur (la règle naïve ne couvre que 38 des 82 postes).
- **Intitulés obliques** (demande utilisateur, essai du 2026-10-13 **validé le 2026-10-14**, bascule conservée) :
  2e `SlideSwitch` « Verticaux / Obliques » (état local, non mémorisé, Verticaux par
  défaut). En oblique : chaque en-tête de poste porte une bande `.obliqueBand`
  (`skewX(-45deg)` depuis le coin bas gauche) qui prolonge la colonne ; le libellé est
  posé sur l'axe de la bande. Teintes alternées **par ligne** (`data-alt` = index du
  groupe ; le nom de ligne prend la teinte de ses bandes), séparateurs fin / épais
  inclinés aussi, survol et filtre teintent la bande. Les noms de ligne sont décalés vers
  la droite de `--oblique-h` (hauteur estimée sur le plus long nom : 7,4 px par capitale ×
  sin 45°, bornée 60-240 px) ; une `<col>` de marge de même largeur en bout de tableau
  laisse dépasser les derniers libellés. Mode Verticaux inchangé. Guide utilisateur : § 6,
  « Intitulés verticaux ou obliques ».
- Saisie : clic = +1, clic droit = −1, cycle `0→1→…→N→❌ (restriction)→0`, où **N =
  `site.nb_niveaux`** (2..4, réglé dans `/admin/competences`). ⚠️ Non découvrable,
  impossible au tactile (pas de clic droit) — un popover de choix reste à faire si la
  saisie passe un jour sur tablette.
- **Échelle paramétrable par site** (`/admin/competences`) : nombre de niveaux activés
  (N), seuil « compétent » de la ligne de bilan et des rapports, et **couleur de chaque
  niveau positif** (palette fermée de 4 teintes). La grille lit ces réglages ; le niveau
  0 (blanc) et la restriction sont toujours là. Le camembert est mis à l'échelle sur N
  (le plus haut niveau = disque plein) ; à N=4 le rendu est identique à l'historique.
- La grille vient du module partagé `persongrid` (cf. CLAUDE.md), pas de code local.
- **Postes « en attente » hors matrice** (2026-10-08) : un poste `zone_attente` (0077, ex.
  CDT, Conducteur, Périphériques de « A placer » au Bignon) n'a pas de colonne ; une ligne
  qui n'a que de tels postes disparaît. Ils ne comptent pas non plus pour la pastille « sans
  compétence » ni pour le filtre Conducteurs (`poste.zone_attente = false` sur la jointure),
  ni dans `/matrice/bilan`, les postes fragiles du Cockpit, Polyvalence & compétences et
  Assez de compétences ?. La Feuille de route les garde (besoin et titulaires). Décocher
  « Attente » au Référentiel les fait revenir (rien n'est supprimé).

## Habilitations (`/habilitations`)
- **Sous-droits par famille** (2026-11-05) : « qui peut actualiser quelle famille » dans l'écran Droits
  (sous-lignes d'Habilitations, une par `competence.groupe`, « Sans famille » comprise). Stockage :
  `role_permission` module `habfam:<groupe en minuscules>`, `none` = refus, `write` = rétabli ; aucune
  ligne = ouvert. `getFamillesRefusees(role)` lit les surcharges en cache (PERMISSIONS_TAG) ; le plafond
  anti-escalade d'une famille = ce que l'appelant actualise lui-même. Renommer un groupe dans Param.
  Habilitation « rouvre » la famille (nouvelle clé) : refaire le réglage.
- **Même grille que la matrice** (`persongrid.module.css`, `usePersonGrid`). Deux pages
  distinctes car les droits diffèrent : `chef_equipe` écrit dans la matrice, pas ici.
- Vue **Grille** (pastilles) ou **Liste** : `SlideSwitch` en ligne 2 de l'en-tête.
- Pastille 28 px. « Non habilité » = **cercle vide** (comme le niveau 0 de la matrice).
- Accent des en-têtes **neutre** (gris) : pas de mode Actuel/Cible ici, et l'ambre se
  confondrait avec l'orange « bientôt dépassée ».
- En-têtes de formation **non rognés** (bande d'en-tête jusqu'à 243 px).
- Recherche **multi-critères** : matche des personnes → filtre les lignes ; matche des
  formations → filtre les colonnes.
- Saisie **au clic sur une pastille** (`HabMajModal`, pré-remplie) → POST `/api/habilitations`.
- Compteurs globaux dans la cellule d'angle. Marqueur « autorisation de conduite » =
  volant blanc sur pastille bleue (`AutorisationMark`).
- Formation sans durée de validité → échéance « **-** ». Statut : rouge < 30 j · orange
  30–90 j · vert > 90 j. ⚠️ `date_expiration` est **stockée à la saisie** — repli
  `addMonthsIso(date_obtention, duree)` à l'affichage (cf. `lessons.md` L6).
- **Changer la durée d'une formation** (Param. Habilitation → `/api/habilitations-param`,
  ou Compétences → `updateCompetence`) recalcule les échéances déjà saisies
  (`recalculerEcheances`, `src/lib/echeances-habilitations.ts`, 2026-11-04) : lecture
  `fetchAll` bornée au site, upsert des seules échéances qui changent par tranches de 500,
  une ligne de lot au Journal. Durée vidée → échéances vidées. Avant, l'ancienne durée
  restait figée dans les lignes existantes (EPI saisis à 24 mois après passage à 36).
- `/api/habilitations` refuse (400) une formation qui n'est pas celle du site.
- **Historique** (0084) : chaque ajout, recyclage, modification et suppression est gardé
  (`personne_competence_historique`, déclencheur). Fenêtre de saisie → section Historique ;
  une case vide dont l'habilitation a été supprimée est **grisée** dans la grille.
- **Vue Liste** : segments **Détenues / Supprimées / Toutes** (suppressions = dernière de
  chaque couple, sauf ressaisie depuis) et bouton **Historique** par ligne, en lecture seule
  (`HistoriqueHabilitation.tsx`, route `/api/habilitations/historique`, droit de lecture).
- Paramétrage : `/admin/habilitations-param`.

## Visites médicales (`/visites`, `/admin/visites-param`)
Module RH (droits `visites` et `visites_param`, rôle `rh` seul par défaut). **Deux écrans,
pas de troisième** : la fiche d'une personne est une modale du Suivi.
- **Calcul** : tout est dans `src/lib/visites.ts` (pur, testé) — `regimeDe`,
  `echeancePeriodique`, `echeanceIntermediaire`, `echeanceReprise`, `anciManquants`,
  `evaluerPersonne`. `src/lib/visites-data.ts` lit la base en deux vagues parallèles et
  nourrit le calcul ; rien n'est stocké du résultat.
- **Régime** : le plus exigeant l'emporte entre poste à risque tenu / habilitation à
  risque détenue (`renforce`), quart de nuit ou « suivi adapté » coché (`adapte`). Toutes
  les raisons restent affichées. Un « régime imposé » court-circuite le calcul.
- **Travail de nuit** : équipe à quart fixe → ce quart ; équipe tournante → de nuit dès
  qu'un quart **tournant** est coché `nuit`. La colonne « heures de nuit » du paramétrage
  (`heuresDeNuit`, plage 21 h – 6 h) n'est qu'une **indication** : la coche fait foi.
- **Poste tenu** : titulaire (`poste_fixe_id`) **ou** au moins N placements sur les M
  dernières semaines (réglages, défaut 3 / 12).
- **Échéances** : dernière visite initiale/périodique + plafond du régime, ou
  `prochaine_date` si plus proche ; sans visite → arrivée + 3 mois (simple) ou arrivée
  (avant affectation, adapté/renforcé). **Entrée récente en suivi renforcé**
  (`renforceDepuis` = obtention la plus ancienne d'une habilitation à risque) : si la
  dernière visite est antérieure, l'examen d'aptitude est dû à cette date (R4624-24).
- **ANCI** : usage exigé par un poste ou une habilitation, délivré par une visite, valable
  jusqu'au plafond du régime compté depuis cette visite.
- **Reprise** : périodes reconstruites depuis les jours d'absence (`grouperAbsences`, 18
  mois), durée en jours **calendaires** sur les motifs cochés, échéance = fin + 8 j.
- **Statut** : reprise > retard > RDV pris > à planifier (fenêtre d'alerte) > à jour ;
  un RDV à venir apaise un retard (affiché « RDV pris »).
- **Exclus** : statut `PARTI`, types de contrat avec agence (intérim).
- **Lectures en service_role bornées au site** (0092 : plus aucune lecture RLS sur
  `visite`, `visite_anci`, `personne_suivi`, `contrainte_affectation`) : `/visites` après
  `requireModule("visites")`, `alertesVisite()` du Placement en interne (`getAdminClient`).
- Écritures : `/api/visites` (visite, suivi, contraintes) et `/api/visites-param`
  (régimes, types, usages, drapeaux des référentiels, réglages). Une visite se
  réécrit avec sa liste d'ANCI (effacer puis poser `visite_anci`).

## Absences (`/absences-specifiques`, module `absences`)
- **Fenêtre Absences du Personnel** (`AbsencesModal`, 2026-11-05, maquette A retenue) : plus de bouton
  « Déclarer une absence » — la ligne de saisie (`RowsEdit`, brouillon `BROUILLON_VIDE`) est toujours
  ouverte en tête du tableau, puis une rangée d'espace de 32 px, puis l'historique. Le popover suit la
  rangée qui l'a ouvert (`popLigne` : haut / ligne en modification). L'écran Absences garde son bouton.
- Périodes **reconstruites depuis les jours** d'absence (`src/lib/absences-periodes.ts`) ;
  édition inline, crayon / corbeille.
- **2026-12-11** : Service / Équipe / Contrat en Ctrl+clic (`choix()` : un clic simple sur la seule
  valeur choisie la retire). **Imprimante** à droite de la ligne « + Déclarer » : liste filtrée,
  titre + filtres + nombre + « Édité le ». A4 portrait par page nommée `absA4P` posée sur `<body>`
  (classe `print-abs` ajoutée au clic, retirée à `afterprint`) ; `print-flow` sur la racine — la
  carte en `break-inside: avoid` poussait tout le tableau en page 2 (page blanche) ; colonne
  Commentaire bornée (`abs-cmt`, 32 %) ; filtres, boutons, colonne d'actions en `noprint`.
- Filtres (2026-10-09) : nom, période, et en un clic **Service** et **Équipe** (boutons avec
  le nombre d'absences) et **Motif** (pastilles de couleur, plusieurs à la fois). Chaque
  compteur tient compte des autres filtres. Tous portés par l'URL (`search`, `atelier`,
  `equipe`, `motif=a,b`). L'équipe est celle, **actuelle**, de la personne.

## Horaires (`/admin/horaires`, module `horaires`)
- Horaire **standard** par poste × quart × jour de semaine (`horaire_poste`).
- **Après une nuit** (0087) : case « Horaires après une nuit » (sites avec un quart `nuit`) →
  seconde saisie sous chaque horaire ; appliquée le lendemain d'une nuit où la ligne a
  tourné (quart de nuit activé dans `jour_quart`, ligne non fermée dans `ouverture_quart`,
  un poste qui tourne : `src/lib/nuit-avant.ts`). Borne vide = même horaire.
- **Par place** (0088) : un poste à numéros de rotation affiche une ligne « Place N » par
  quart, **valable toute la semaine**, avec sa variante après une nuit. Priorité, borne par
  borne : place après nuit > place > poste après nuit > poste (`horaireDuPoste`).
- L'écran envoie toujours les quatre bornes d'une case (rien n'est écrasé par omission).
- Lus par la TV, les Synthèses intérim, le PDF pour Affich. + heures et l'info-bulle du
  Planning. Pendule et temps partiel restent prioritaires (le TP garde son horaire).

## Journal (`/journal`, module `journal`)
- Voir `ARCHITECTURE.md` § Audit. Lecture service_role bornée au site après la garde de
  module ; filtres dans l'URL ; 100 lignes par page ; Planning + Polyvalence masqués par
  défaut ; opérations groupées en une ligne `LOT` (« voir le détail » = `?lot=`) ;
  conservation réglable (droit `journal` en écriture).
- **0086 réellement appliquée le 2026-10-14** seulement (délimiteurs `$`, cf. L54) : jusque-là
  l'écran montrait « Lecture du journal impossible ». Le même jour, panne « number 0 is not
  iterable » : le résultat de `journal_purger` tombait dans les dictionnaires de noms
  (corrigé, place fixe dans le `Promise.all`, L57).
- **Noms** : dictionnaires du site lus en entier (personnes, services, équipes, motifs,
  habilitations, comptes du site + super_admin), lignes / postes du cache du Référentiel ;
  plus de liste des ids cités. La recherche garde sa liste plafonnée (38 ids).
- **0090** : lignes compactes (champs modifiés + contexte, sans colonnes techniques ; rien
  pour une écriture sans effet). `champsMontres` / `decrireElement` fonctionnent tels quels.

## Affichage TV (`/affichage`)
- **2026-12-11** : samedi / dimanche affichés seulement si l'ordo y a activé un quart
  (`jour_quart` actif) — un congé posé en période (qui couvre le week-end) ne les fait plus
  apparaître ; même règle pour l'Affichage par poste. Formation sur poste : nom du poste sous le
  motif (`horaire_exception.poste_id`). **Gras des horaires** : horaire différent de l'horaire le
  plus fréquent de la personne sur les jours affichés (`casesDifferentes`, égalité → le premier
  rencontré fait la norme, jour sans horaire non compté), OU saisi à la pendule (toujours gras).
- **2026-12-10** : plus d'étoile ni de nom bleu des arrivants (lecture `contrat_periode` retirée).
  Semaine de la date (`?date` / `?semaine`, sinon aujourd'hui dans `site.fuseau`) :
  `semaineDe` + `joursAffiches` (`src/lib/affichage-semaine.ts`) = lun-ven + sam/dim s'ils
  portent un poste ou une absence à motif démasqué (une absence masquée ne suffit pas :
  `creer_absence` crée aussi samedi et dimanche). `parametres.ts` (fenêtre) supprimé, réglage
  retiré de Param. RH (`/api/param-affichage` supprimée ; `parametre_affichage` en base, encore
  écrite par `platform/actions.ts` à la création d'un site — code mort inoffensif). Date de
  référence préremplie (prop `aujourdhui`) ; depuis le Planning, `preselectionAffichage(retour)`
  coche les services et prend la semaine. Par poste : personnes en formation sur poste sous le
  poste, « (formation) », hors places tenues.
- **Compte requis** (2026-11-03) : plus de route publique. Pages et impression gardées par
  `requireModule("affichage","read")`, site = celui du compte. `versionDonnees` renvoie
  `"hors-session"` sans profil ou sans le droit → `MiseAJourEconome` voit la version changer,
  `router.refresh()`, et le proxy renvoie vers `/login?next=<page TV>` ; après connexion,
  retour sur la page (`cheminInterne`). `requireModule` refusé sur `/planning` redirige vers
  `/` (et non plus vers lui-même : un compte TV sans Planning bouclait).
- Index : liste des services avec **cases à cocher** (« Tous les services », date de
  référence facultative) → « Imprimer N services » ouvre `/affichage/impression?atelier=…`
  (paramètre répété, impression lancée au chargement). Mêmes règles d'impression que
  l'écran TV (2026-11-05) : A3 portrait, **une feuille par section** (Matin, Après-midi,
  Nuit ; section vide non imprimée) de chaque service (`.aff-feuille`, `break-before: page`),
  en-tête fixe (numéro de semaine ISO en gros, service, section) et pied (légende). Chaque
  section est mise à l'échelle **séparément** au `beforeprint` (`FeuillesImpression`,
  gabarit `feuilles-impression.ts`, feuille ≈ zone imprimable) — échelle commune aux feuilles d'UN même service depuis le 2026-12-03, jamais entre services (cf. L50 révisée).
  Section dense : largeur de mise en page cherchée par **dichotomie** jusqu'au croisement
  `L/w = H/h` (remplit largeur ET hauteur ; une liste de largeurs fixes laissait des marges).
  Section courte : largeur jamais sous 260 + 120 px par jour (sinon noms de poste hachés puis
  agrandis = illisibles), échelle ≤ 1,25, et ce sont les **rangées qui s'étirent** (≤ 1,8×).
  ⚠️ Retraits des cellules posés en `.aff-zoom td { … !important }` : la règle d'impression
  globale des rapports (`td { padding: 1.5px 6px !important }`) rendait les rangées imprimées plus
  basses que la mesure écran → marge blanche en bas des pages denses. Impression en A4 : même
  rapport largeur/hauteur que l'A3, Chrome réduit la page entière (×0,71) si l'échelle est « par défaut ».
- **Échelle par service** (2026-12-03, révise L50) : les feuilles Matin / Après-midi / Nuit d'un
  même service prennent la même échelle (la plus petite des optimales), blanc en bas des moins
  chargées ; police plafonnée à **12 pt** (`POLICE_MAX_PT`, `FeuillesImpression.tsx`).
- **Horaire modifié en gras** (2026-12-03) : un horaire venant de la pendule (`horaire_exception`)
  s'affiche en gras, légende « en gras = horaire modifié ».
- **Absence à motif démasqué** (0098 ; complété le 2026-12-04) : libellé du motif, horaire de la
  pendule (gras) et commentaire — pendule, à défaut `absence.commentaire` de la période (lu par
  `placement.absence_id`, liste courte bornée au site). Motif masqué = « Absence » seul.
- **Affichage par poste** (2026-12-04, `/affichage/par-poste`) : section de l'index sous
  l'Affichage couloir (services cochés + date de référence). Semaine de la date, une feuille A4
  paysage par service × quart (quart sauté s'il est inactif toute la semaine ou sans poste qui
  tourne) ; rangées par `attribuerRangees` (mêmes places que la vue Par poste du Planning),
  toutes les places même vides, nom + prénom, intérim en jaune, « – » les jours fermés,
  samedi / dimanche seulement s'ils portent une affectation, pied « places tenues / besoin »
  (postes en attente exclus). Impression lancée au chargement (`ImpressionAuto`).
- **Boutons de retour** (2026-11-05) : « ‹ Services » sur l’écran TV, « ‹ Choix des services » sur
  l’impression, « ‹ Retour à <nom de l’application> » (lien vers `/`) sur le choix des services — écrans sans menu.
- **Roster** (2026-11-05, révisé le même jour) : **seules** les personnes ayant au moins une
  affectation sur un poste du service pendant la fenêtre (une seule lecture des placements du
  site, nom joint) — le service de la fiche Personnel ne compte plus ; sans affectation (absent,
  non planifié) = affiché nulle part. Une personne prêtée figure sur deux plannings. Elle est
  dans **chaque** section (Matin / Après-midi / Nuit) où elle a une affectation sur ce service ;
  sa ligne montre toute la semaine. **Nouveaux** : « ★ » + nom bleu si l'arrivée (plus ancien `contrat_periode.date_debut`) ≥ aujourd'hui
  − 14 jours (`NOUVEAU_JOURS`).
  Les ids reçus ne font que **filtrer** la liste des services du site. Chaque service garde
  son lien **« Écran TV »** (`/affichage/atelier/[id]`, un service). Mise à jour **économe** depuis le 2026-10-14 :
  version des données vérifiée toutes les 5 min (une lecture), rechargement seulement si
  elle change ou au changement de jour.

## Navigation (`AppHeader`)
- **Ctrl+clic partout** (2026-12-11) : `basculerSelection` + `correspond` (`planning-filtres.ts`)
  dans `AtelierEquipeFiltres`, `ReportAtelierFilter` (pas de multi si `avecTous=false`),
  `ReportEquipeFilter` ; serveurs en `lireListe` / `.in(...)` (Matrice + bilan, Habilitations,
  Visites, Bilans, data libs). Restent à une valeur (`premiereValeur`) : Placement, filtres de
  Quart, Couverture, Cockpit, menus du bilan Matrice. Menu : `Ecran.multi` → liste entière,
  sinon première valeur.
- **Aucun cache de navigation côté navigateur** (2026-11-27) : `staleTimes` et
  `GardeCacheNavigation` retirés (cf. `lessons.md` L67) ; chaque changement de filtre ou
  d'écran relit la page, sans rechargement complet.
- **Menu principal** (`MAIN_ORDER`, pastille + icône) : Référentiel → Personnel →
  Absences → Matrice → Habilitations → Visites méd. (cyan) → Ordonnancement → Planning →
  Placement → Bilans. Une entrée n'apparaît que si le module est lisible (Placement :
  inscriptible) et non masqué pour le site.
- Logo + nom de l’application du site (`site.nom_application`, 0095, réglé dans la Plateforme, défaut « Polaris ») (+ pastille `site.nom` en multi-site) → `/` (accueil).
- **Engrenage** (`SettingsMenu`) : tout module de `MODULES` hors `MAIN_ORDER` — Équipes,
  Compétences, Param. Habilitation, Param. RH, Param. Visites, Horaires, Utilisateurs,
  RGPD…
- 🔔 cloche = habilitations à recycler (compteur ≤ 90 j).

## Bilans CODIR (`/bilans`)
`/bilans` = **Cockpit** (KPIs + cartes). Fins de contrat (2026-12-15) : deux cartes S-1 | S,
vrais départs seulement (`src/lib/fins-contrat.ts`, contrats relus depuis le lundi de S-1 ou ouverts,
`fetchAll`) ; l'ancienne carte « à venir (60 j) » est retirée, le KPI « Contrats < 30 j » reste. Catégories : `/bilans/personnel`,
`/bilans/polyvalence`, `/bilans/couverture`, `/bilans/anticipation`. Composant `Bars`
partagé, styles `.kpi / .report-* / .navcard / .barrow` + `@media print` (PDF).
`OrdoMonthNav` (navigation mensuelle), `ReportAtelierFilter` (filtre atelier).

- **Excel intérim des Synthèses** (2026-11-05, migration 0093) : case = horaire + service (plus
  de poste), fond pastel du service (`atelier.couleur`), plus de colonne « Service d'affectation ».
  Titre horodaté ; nom de fichier = `parametre_rh.interim_nom_fichier` (balises, `nom-fichier-interim.ts`).
  « Excel agence » : POST `/api/syntheses/extraction-interim` (droit bilans + rapport non masqué) lit la
  dernière photo (agence, semaine), enregistre la nouvelle, purge > 8 semaines, rend les retirés nommés ;
  le navigateur surligne en jaune fluo (`xlsxInterim(…, { comparaison })`). Échec réseau → fichier sans
  surlignage + message. L'Excel global n'est ni comparé ni photographié.
- **Motifs affichés aux agences** (2026-12-11, 0101) : la synthèse intérim ne lit plus
  `masque_affichage` mais `visible_agences` (case « Agences » de Param. RH, `toggleVisibleAgences`) —
  « Non dispo » aux agences sans paraître sur la TV. `motifsAgences()` retombe sur les motifs
  démasqués si la colonne manque. **Gras** : case différente de la case la plus fréquente de la
  semaine OU portant un horaire saisi à la pendule (`grasInterim`, `CelluleInterim.pendule`),
  écran, PDF et Excel.
- **Motifs démasqués dans la synthèse intérim** (2026-12-04) : une absence d'intérimaire dont le
  motif est démasqué (Param. RH, `masque_affichage = false`, même règle que la TV) devient une
  case `absence: true` de `chargerHorairesInterim` : libellé du motif, horaire de la pendule,
  commentaire (pendule, à défaut celui de la période). Écran, PDF (« Formation : 08:00-16:00 ·
  commentaire ») et Excel. Elle compte comme une case : un intérimaire en formation toute la
  semaine passe au tableau de son agence ; la première extraction Excel après le 2026-12-04 les
  surligne comme changées.

## Plateforme multi-site (`/platform`)
Réservé aux `app_user.est_super_admin`. Layout dédié (fond gris, header noir, sans
AppHeader), défense en profondeur (middleware + revalidation dans le layout). Doc
complète : `tasks/multi-site.md`.
- `/platform` — liste des sites (nom, slug, statut, KPI). Bouton « Nouveau site ».
- `/platform/nouveau` — form (nom, slug, email + nom du 1er admin, **site source** à
  dupliquer). Server action `createSite` : crée `site`, l'auth user, force
  role=admin/site_id/is_active, copie les référentiels, génère le lien mot de passe.
  Rollback si `createUser` échoue.
- `/platform/[id]` — détail : KPI, Suspendre/Réactiver/Archiver, « Entrer dans le site »
  (impersonation), 10 dernières sessions d'impersonation.
- **Impersonation** : cookie signé HMAC (`polaris-impersonate`, TTL 60 min). Le
  middleware valide et pose le header `x-impersonate-site` ; `current_site_id()` (0048)
  ne l'honore que pour un `est_super_admin`. Bandeau rouge sticky tant que le cookie est
  actif, trace complète dans `audit_impersonation`.
- ⚠️ `est_super_admin` n'est **jamais** exposé dans `/admin/users` : un admin local ne
  peut pas se l'accorder.

## Performance — acquis à préserver
~1,3 s → ~300 ms à chaud. Leviers : région **cdg1** + **Fluid Compute**, options de case
**à la demande**, `prefetch={false}` sur les liens de liste, cache des données de
référence (`lib/refdata.ts`, `unstable_cache` 30 s, segmenté par site), Personnel en
**une vague** de requêtes, `loading.tsx` sur les gros écrans, agrégats du bilan matrice
en une passe.

Grandes grilles (`/matrice`, `/habilitations`, ~22 000 cellules sans filtre) : lignes
**virtualisées** depuis 2026-08-26 (`usePersonGrid`) ; la récupération serveur reste le
facteur limitant.

**Consommation Supabase (2026-10-14)** — quota gratuit « Log Ingestion » 1 Go/mois atteint aux
3/4 à mi-mois (une ligne de journal par appel à la base). Corrigé : profil / droits / menus
masqués en cache inter-requêtes (tags invalidés à l'écriture) ; `/api/personnel` ne relit plus
les types de contrat à chaque op ; `fetchAll` en 1 + 3 + 8 ; référentiel du Placement en cache
(`REFERENTIEL_TAG`) ; plus de listes d'ids dans les URL (Planning, Placement, Matrice, Journal,
TV) ; Ordonnancement sans refresh ; TV en mise à jour économe ; journal compact (0090). Analyse
et reste à faire : `tasks/todo.md` § Consommation Supabase.

Redéployer sans changement de code : `git commit --allow-empty`.

## Points ouverts / à recaler
- Sticky/offsets : `--appbar: 40px` ; rangées d'en-tête collantes via `--sub-top` /
  `--col-top` sur `.grid` (matrice 25 px ; habilitations 22 et 44 px).
- Enregistrement d'une cellule de matrice : état **optimiste**, indicateur « Enregistré »
  en haut du panneau (hors champ quand on édite en bas). Rollback en cas d'échec à faire.
- Alerte « > 18 mois » : du début du contrat le plus ancien jusqu'à la fin (ou
  aujourd'hui), hors CDI.
- ⚠️ **Aucun écran n'est vérifiable visuellement par l'agent** (pages derrière login) :
  validation par `npm run build` + tests. Les retours visuels viennent de l'utilisateur.
