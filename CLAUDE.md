# Polaris — brief agent

App web de gestion des plannings d'une usine agroalimentaire, multi-site (Le Bignon,
La Vraie Croix). **Réponds en français.**

Ce fichier est le seul chargé automatiquement : il doit suffire pour 90 % des tâches.
Docs plus profondes (à lire **seulement si besoin**) : `ARCHITECTURE.md` (modèle de
données, RLS), `tasks/handoff.md` (détail écran par écran), `tasks/lessons.md` (pièges
rencontrés), `tasks/multi-site.md`, `tasks/todo.md`, `INSTALL.md` / `OPERATIONS.md`.
L'historique des décisions est dans git et dans l'en-tête de chaque migration.

## Stack & emplacements
- `C:\dev\planning-usine` · remote `github.com/jfgautreau/polaris` · branche **main**.
- **Next.js 16.5** (App Router, RSC + server actions) · React 19.3 · TypeScript 5 · **Supabase**
  (Postgres + Auth + RLS, supabase-js 2.120, `@supabase/ssr` 0.10) · **Vercel** (push `main` →
  build auto, région `cdg1`). Versions exactes figées pour `next` / `react` / `react-dom`.
  Montées majeures écartées (2026-12-07) : TypeScript 7, Vitest 5, `@supabase/ssr` 0.12 (à faire
  à part, connexion testée), `@types/node` à aligner sur le Node de Vercel (pas 26).
- Scripts : `npm run dev` · `npm run build` · `npm test` (Vitest). Sur ce poste (Windows ARM),
  Turbopack est indisponible : `npx next build --webpack`. Le SWC natif y est bloqué par Windows :
  le build tourne en WASM — **à chaque nouvelle version de Next**, cf. `lessons.md` L68.

## Règles de travail (non négociables)
1. **Build avant tout commit.** Pas de config ESLint : le build ne signale PAS le code
   devenu inutile — nettoie à la main ce que tu retires.
2. **Commit + push sur `main` après chaque tâche terminée**, sans redemander. Message en
   français, style conventional commit. Trailer
   `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`. Pas de branche ni de PR.
3. **Auteur git = `jf.gautreau@gmail.com`** — jamais d'email no-reply (bloque Vercel Hobby).
4. **Repo GitHub PUBLIC.** INTERDIT de commit des données sensibles : dumps SQL, `.env`,
   exports réels (matricules, noms, absences…). Vérifier la staging list avant tout
   `git add -A`, refuser tout fichier > 100 Ko non légitime. Les scripts jetables
   (lecture de `SUPABASE_SERVICE_ROLE_KEY`, UUID en dur) vivent **hors du repo**
   (scratchpad) ; `.gitignore` bloque `_tmp_*`, `scratch_*`, `inject_*`, dumps, `.env*.local`.
5. **Base de données : jamais de DDL par l'agent.** Écrire la migration dans
   `supabase/migrations/` et **demander à l'utilisateur de l'exécuter** dans le SQL Editor.
   Pour de la *donnée* seulement, un script Node lisant `SUPABASE_SERVICE_ROLE_KEY` de
   `.env.local` est acceptable (simulation d'abord, écriture après accord).
   Projet Supabase : ref `stcxlsmmnplxpirrnefm`, eu-west-3.
   Dernière migration appliquée : `0105` (`statut_reprise`, 2026-12-15 : `personne_statut_calcule`, reprise = À venir) ; avant elle `0104` (`prefill_semaine_unique`, 2026-12-14 : `tp_charge.prefill_le`, une initialisation par semaine) ; avant elle `0103` (`objectif_operateurs`, 2026-12-11 : table nouvelle, objectif de la production à l’Ordonnancement) ; avant elle `0102` (`categorie_peripherique`, 2026-12-11 : CHECK de `poste.categorie` à 4 valeurs) ; avant elle `0101` (`motif_visible_agences`, 2026-12-11 : `motif_absence.visible_agences`, reprise = motifs démasqués) ; avant elle `0100` (`formation_poste`, 2026-12-10 : `motif_absence.formation_poste`, `horaire_exception.poste_id` — « Formation atelier ») ; avant elle `0099` (`motif_couleur_texte`, 2026-11-27 : `motif_absence.couleur_texte`, NULL = automatique) ; avant elle `0098` (`motif_masque_affichage`, 2026-11-27 : `motif_absence.masque_affichage`, défaut true) ; avant elle `0097` (`gpec`, 2026-11-25 : trois tables nouvelles `gpec_*`, aucune table existante modifiée) ; avant elle `0096` (`accueil_nouveaux`, 2026-11-23) ; avant elle `0095`
   (`site_nom_application`, 2026-11-10) et `0094`
   (`placement_mise_en_page`, 2026-11-05) et `0093`
   (`export_interim` : atelier.couleur, parametre_rh, export_interim_photo) et `0092` (durcissement sécurité, audit du 2026-11-03). Toute nouvelle policy RLS s'écrit
   `site_id = (select public.current_site_id())` (forme InitPlan, calculée une fois par
   requête) — idem pour `is_admin()`, `has_role('x')`, `auth.uid()`.
   **Toute nouvelle table** (`create table` dans `public`, migration 0091+) porte dans la même
   migration `grant select, insert, update, delete on public.<t> to authenticated, service_role;`
   (+ `grant usage on sequence …` si `serial`/`identity`) : depuis le 2026-10-30, Supabase ne
   l'ouvre plus d'office à l'API → « permission denied ». Test `migrations-sql` (échoue sinon).
   **0091** (`grants_api_explicites`, appliquée le 2026-10-23) réaffirme les droits existants et pose les
   privilèges PAR DÉFAUT de `postgres` sur `public` (tables + séquences → authenticated, service_role).
   **0092** (`durcissement_securite`, appliquée le 2026-11-03) : app_user
   fermé en écriture à `authenticated` (⚠️ tout futur « grant … on all tables » doit être suivi
   du même REVOKE), dossier médical sans lecture sous RLS, trigger `verifier_site_fk`, fonction
   `fusionner_personnes` (service_role seulement).
6. **PowerShell 5.1** : message de commit multi-lignes via here-string `@'…'@` (le `'@`
   en colonne 0) ou `git commit -F`. **Jamais** `Get-Content`/`Set-Content`/`Out-File`
   pour éditer un fichier source accentué (mojibake + BOM) : outil Edit ou Node.
   Une **expression régulière** (`\d`…) ne s'écrit jamais par heredoc, `node -e` ou `sed` (la barre oblique se perd en silence, `lessons.md` L66) : outil Edit, ou script fichier en `String.raw`.
7. **Toute lecture Supabase pouvant dépasser 1000 lignes passe par `fetchAll()`**
   (`src/lib/fetch-all.ts`) : PostgREST tronque à 1000 **sans erreur**. Concernées :
   `matrice`, `personne_competence`, `placement`, `ouverture_quart`, `contrat_periode`, et
   `personne` lue sans filtre de statut (partis compris : ~800 lignes en 2026-11).
   La fabrique pose un `.order()` déterministe (clé composite pour `ouverture_quart` /
   `jour_quart`, sans `id`).

## Sécurité / permissions
- **Deux couches à ne pas confondre** :
  - **A — matrice de modules** : `role_permission` surcharge `defaultsFor()`
    (`src/lib/permissions.ts` : `MODULES`, `canRead`, `canWrite`, `requireModule`).
  - **B — périmètre RLS** : `can_edit_personne()` = admin **ou** chef de l'équipe de la
    personne.
- `canWriteModule(role, mod)` renvoie **toujours `false` pour `chef_equipe`** : le chef reste
  dans son périmètre. En API : écriture « complète » → `getAdminClient()` (bypass RLS) ;
  sinon `getServerClient()` (RLS). Jamais le client admin pour un chef d'équipe.
- **Aucun `role === "admin"` en dur** : la matrice décide seule (`routes-gardees.test.ts`
  échoue sinon). Un droit accordé à l'écran doit fonctionner.
  - Server actions / routes de paramétrage → `requireModuleWrite(mod)` ; variante route API
    `moduleWriteGuard(mod)`. Une route qui écrit dans une table de paramétrage ne se
    contente **jamais** de `getServerClient()` (RLS à rôles en dur → 403 silencieux).
  - `placement` est écrite par Planning **et** Placement → `canWritePlacementData()`.
- **Anti-escalade** `droitsCouvertsPar(role, appelant)` : on ne donne pas ce qu'on n'a pas.
  Les routes `/api/users/*` passent par `userAdminGuard({ cibleUserId, roleVise })` (droit +
  escalade dans les deux sens + cible bornée au site de l'appelant). `/api/users/create`
  pose `user_metadata.site_id`.
- **`/api/droits`** : `verifierChangementDroit()` (testée), rôle validé contre
  `getAllRoles()` ; verrous : pas ses propres droits, rôle tout-puissant non modifiable,
  pas d'accord au-dessus de son niveau. Refus serveur → la cellule revient à sa valeur et
  le message s'affiche.
- **Site courant = `getCurrentProfile().siteId`**, conscient de l'impersonation (cookie
  signé ; le header `x-impersonate-site` est absent sur `/api/`). Toute écriture
  site-scopée utilise ce `siteId`. `getCurrentProfile` lit sa ligne en service_role.
  `app_user` sans `site_id` ou compte `is_active = false` → pas de profil.
- **Isolation multi-site** : toutes les tables de paramétrage sont site-scopées
  (`site_id NOT NULL`, aucune ligne partagée) ; un nouveau site copie les référentiels d'un
  site source (`copierReferentiels()`). Toute écriture pose `site_id` explicitement, même
  en service_role. Tout UUID de rattachement venu du client et écrit en service_role est
  validé par `verifierIdSite()` / `verifierFksSite()` (`src/lib/verifier-site.ts`).
  **Filet en base** (0092) : le trigger `verifier_site_fk` refuse toute référence (FK à une
  colonne, tables avec `site_id` des deux côtés, hors `site` / `app_user`) vers une ligne d'un
  autre site, même en service_role — une nouvelle table est couverte en rejouant le bloc DO de 0092.
  Les références vers `app_user` (chefs d'équipe) restent vérifiées dans le code.
- **`app_user`** : écrit **uniquement** en service_role (aucun droit d'écriture à
  `authenticated`, 0092) ; sous RLS on ne lit que sa propre ligne (+ l'admin du site). Une liste
  de comptes se lit en service_role bornée au site, après la garde du module.
- Les écrans de réglage s'ouvrent en **lecture** (`<LectureSeule>` = `fieldset disabled`) ;
  seul Placement exige `write`.
- **Droit `objectif_operateurs`** (2026-12-11, `menu: false`, personne par défaut) : seule la ligne « Objectif opérateurs » de l’Ordonnancement ; rôle de la production = `ordonnancement: read` + ce droit en écriture.
- **Droits ajoutés le 2026-11-05** : `placement_pdf` (écran Mise en page PDF, à personne par défaut) ;
  sous-droits `habfam:<famille>` (module de `role_permission`, niveau `none` = refus d'actualiser cette
  famille d'habilitations, cf. Habilitations) — hors `MODULE_KEYS`, ignorés par `getPermissions`, lus par
  `getFamillesRefusees`.
- Rôles intégrés : `admin`, `chef_equipe`, `ordo`, `rh`, `codir`, `planning`. Rôles
  personnalisés (`role_custom`, `getAllRoles()`) : naissent sans aucun droit.
- Routes publiques (`src/proxy.ts`) : `/login`, `/forgot`, `/reset`, `/auth/*`. **Plus
  `/affichage`** (2026-11-03) : une TV se connecte avec un compte dont le rôle ne porte que le
  droit `affichage`. Le proxy vérifie le jeton par `getClaims()` et renvoie vers
  `/login?next=<page>` ; tout `next` passe par `cheminInterne()` (`src/lib/redirection.ts`,
  anti-redirection ouverte, aussi dans `/auth/callback`).
- **Mot de passe** : jamais choisi par l'admin ; `/admin/users` génère un **lien**
  `{base}/reset?token_hash=…` (`src/lib/password-link.ts`) — ne pas revenir à `action_link`.
- **RGPD** (export / anonymiser / supprimer) : droit dédié `rgpd`, distinct de `personnel`.
  Bornés au site ; « Supprimer » annonce ce qu'il efface (`/api/personnel/[id]/impact`).
- **En-têtes de sécurité** (`next.config.ts`, 2026-11-04) : CSP (`'self'` + URL Supabase
  seulement, `frame-ancestors 'none'`), `X-Frame-Options`, `nosniff`… Tout nouveau domaine
  externe (script, image, API) doit être ajouté à la CSP, sinon le navigateur le bloque.
- **Visites médicales** : deux droits, `visites` (écran de suivi) et `visites_param`
  (déclencheurs), accordés au rôle `rh` par défaut et **à personne d'autre**. Aucune
  donnée de santé en base : dates, type de visite, et `avis` borné par CHECK à
  quatre valeurs. Seule chose qui sorte du module : l'avertissement du Placement,
  **sans motif** (cf. `src/lib/visites-placement.ts`) — les quatre cas partent
  **éteints** (module vide = tout le monde en défaut), les RH les allument.
  `visite`, `visite_anci`, `personne_suivi`, `contrainte_affectation` : **aucune lecture sous
  RLS** (0092) — l'écran Suivi (après `requireModule("visites")`) et l'avertissement lisent en
  service_role borné au site. Ne jamais les relire avec `getServerClient()`.

## Modèle métier — invariants et pièges
- **« Atelier » (code) = « Service » (UI).** `atelier` partout dans le code et la base ;
  **jamais « atelier » dans une chaîne visible**.
- **Quart ≠ Équipe.** Les équipes tournent sauf `equipe.quart_fixe`. **Rotation par
  référence datée** (`rotation_reference`, `src/lib/rotation.ts`) : on saisit le quart de
  chaque équipe pour UNE semaine, la suite est calculée ; changer = ajouter une référence
  (le passé n'est jamais recalculé). Quarts composant le cycle = `quart.rotation`.
- **Quarts : aucun code en dur** (`src/lib/quarts.ts`, test statique). Le `code` d'un quart
  est figé à la création et **peut ne plus correspondre au libellé** (La Vraie Croix : code
  `matin` = « Jour »). Ne JAMAIS déduire la sémantique du code : lire `creneau`
  (`matin`/`aprem`/null), `ordre`, `libelle`.
  - `quartParDefaut` = quart de `creneau = "matin"` ; placement sans `quart_code` = quart
    par défaut (`quartOuDefaut`, `memeQuart`).
  - `quartJournee` = quart sans créneau au plus petit `ordre` (pleine journée). Son
    activation (`jour_quart`) est **dérivée** = OU des quarts tournants du jour, maintenue
    par `/api/ordonnancement/quart` et `/reset-week`.
- **`poste_quart` = cycle et effectif PAR quart** (`src/lib/poste-quart.ts`, seul lecteur) —
  trois états : **aucune ligne** = tourne, effectif = `poste.effectif_requis` (colonne
  dépréciée, repli seulement) ; **`actif=false`** = « – », **ne tourne pas** ;
  **`actif=true`** = tourne, effectif 0 (« tourne à 0 », distinct de « – ») ou N.
  Helpers `tourneSurQuart`, `effectifSurQuart`, `quartsDuPoste`, `chargerPosteQuart`.
- **Ouverture / fermeture datée** (`ligne`/`poste`.`date_ouverture`/`date_fermeture`) :
  `actifLe(x, iso)` (`src/lib/referentiel-validite.ts`), évalué à aujourd'hui ; `actif` reste
  le coupe-circuit. Masque Planning, Placement, Ordonnancement et Bilans.
- **Ouverture des lignes (Ordonnancement)** — deux canaux distincts :
  - `jour_quart` = **visibilité du jour** : **absent** (semaine non initialisée) ⇒ colonne fermée « Jour sans
    production — pour l'activer, contacter l'ordo », aucune saisie. **`actif = false`** (quart fermé par l'ordo,
    2026-12-16) ⇒ au Planning Par nom la colonne reste visible, hachurée et saisissable (retirer, déplacer,
    absence, NT, TP) ; les postes déjà posés sont « à réaffecter » (fond orange, pointillés), pastille ⛔ dans
    l'en-tête du jour et la ligne Alertes (surlignage) ; **aucun nouveau poste** : `/cell` et `/move` refusent en
    422 (`quartFerme` de `controlesPlacement`, `MSG_QUART_FERME`). Vue Par poste (même jour) : colonne hachurée, barres des placés orange « à réaffecter » (retirer / déplacer), aucune place à pourvoir ni ajout, pastille ⛔ dans l'en-tête.
  - `ouverture_quart` = **besoin** : `ouverte = false` ⇒ besoin 0, la ligne **reste visible
    et plaçable** (tuile « X/0 · fermée par ordo »).
  - Fermer un quart / réinitialiser une semaine portant des affectations → 409
    `{ conflit, affectes }`, puis « … quand même et retirer » (`force: true`).
- **Cycle de vie du personnel** : `personne.statut` ∈ `A_VENIR | ACTIF | PARTI` est un
  **cache calculé par trigger** depuis `contrat_periode` (seule source : arrivée = MIN
  début, départ = MAX fin si tout est fermé, motif = `motif_fin` du dernier) ; **reprise** (0105, 2026-12-15) : sans contrat aujourd'hui + contrat à venir = `A_VENIR`,
  écart ≤ 3 j toléré — `dateReprise`, champ `date_reprise` du Personnel seulement). Helpers
  `src/lib/personne-statut.ts` (`statutALaDate`, `estAuTravailLe`, `contratCouvreLe`,
  `motifInactivite`).
- **Temps partiel** : `tp_config` (jsonb `demi`/`off`/`horaires`) + périodes `tp_periode`.
  « TP » s'écrit quand la **journée entière** est off, **ou** quand l'équipe est, cette
  semaine, sur le **créneau** que la personne ne fait pas (TP une semaine sur deux, piloté
  par la rotation). Le créneau d'un quart vient de `quart.creneau`. TP **matérialisé** :
  `placement.tp` + `tp_charge` (semaine « chargée » = le calcul virtuel s'éteint).
  Les demi-journées de `tp_config` (`matin`/`aprem`) sont un vocabulaire de créneau, pas
  des codes de quart.
- **Planning : deux masquages de case distincts** — `tpBlocked` (violet, « TP ») et
  `horsEffectif` (gris, hors contrat). Ne jamais recycler l'un pour l'autre.
- **Habilitations** : `competence` × `personne_competence`. `date_expiration` est stockée à
  la saisie : afficher avec repli `addMonthsIso(date_obtention, duree)`
  (`src/lib/habilitations.ts`). Changer la durée d'une formation (Param. Habilitation,
  Compétences) recalcule les échéances déjà saisies (`recalculerEcheances`,
  `src/lib/echeances-habilitations.ts`, une ligne de lot au Journal) — 2026-11-04. La durée
  s'enregistre **en quittant la case**, jamais à la frappe (chaque recalcul écrit une ligne dans
  l'historique de chaque titulaire). Historique d'une formation (icône horloge, Param. Habilitation,
  2026-11-17) : relu dans `audit_log` (table `competence`), recalculs rattachés par le libellé du LOT
  (`src/lib/historique-formation.ts`, route `/api/habilitations-param/historique`). Rouge < 30 j · orange 30-90 j · vert > 90 j.
  Exigences d'un poste : `poste_competence_requise` ; placer sans elles demande
  confirmation (forçage tracé `placement.forcage_*`), le rouge est recalculé à l'affichage.
- **Poste** : `categorie` ∈ manager/conducteur/peripherique/operateur (0102 ; liste, libellés et couleurs : `src/lib/categories-poste.ts`, jamais en dur ; source des bilans ;
  `est_conducteur` déprécié, jamais lu) ; `remplacable=false` = **PTNR** (un seul titulaire
  par conception : exclu des fragilités, isolé dans les rapports, sans effet sur le
  planning) ; `imprimable=false` = masqué des PDF de placement seulement ;
  `numero_rotation` = texte « 12, 15-17 » (`parseNumeros()`), place mémorisée dans
  `placement.numero_rotation`. Un « numéro » est un **nom de place** (2026-10-19 : « Ailes, Aide
  palettisation ») : séparateurs `,` `;` seulement (espace entre nombres seuls = ancienne saisie),
  150 car. (`NUMERO_ROTATION_MAX`), affichage `libellePlace()`. Renommer une place détache les
  affectations et horaires de place déjà posés.
- **Poste fixe** (`personne.poste_fixe_id`) : même donnée que la colonne « Titulaire » du
  Référentiel (plusieurs titulaires par poste, un seul poste fixe par personne).
  **Libéré automatiquement au départ** (trigger 0078 : statut → PARTI ⇒ `poste_fixe_id = null`).
- **Intérim** : piloté par `type_contrat.avec_agence` (intérim, CDI intérimaire…) → champ
  Agence, surlignage jaune (`styleInterim` / `estAvecAgence`, `getTypesAgenceC()`),
  Synthèses. `estInterim()` (code INTERIM littéral) sert seulement à l'alerte légale 18 mois
  (`date_livret_accueil + 18 mois`).
- **Absences longues** (`absence`) matérialisées en `placement` (un par jour,
  `placement.absence_id`). Les périodes affichées sont **reconstruites depuis les jours**
  (`src/lib/absences-periodes.ts`) : la plupart sont saisies au Planning sans période.
- **Horaire affiché** : exception ponctuelle > temps partiel > standard, par source
  (`src/lib/horaires.ts`, partagé TV / Synthèses / PDF heures / Planning). Standard = horaire du
  poste, ou sa variante **« après une nuit »** (`horaire_poste.debut_apres_nuit` / `fin_apres_nuit`,
  0087, vide = même borne) quand la ligne a tourné de nuit la veille (`quart.nuit` activé dans
  jour_quart, ligne non fermée, un poste qui tourne : `src/lib/nuit-avant.ts` + `-data.ts`) ;
  le temps partiel garde son horaire. **Horaire par place** (`horaire_place`, 0088) : une place
  (n° de rotation, `placement.numero_rotation`) peut avoir son horaire, valable toute la semaine,
  avec sa variante après une nuit ; priorité place > poste (`horaireDuPoste`) ; une exception saisie d’un seul côté
  complète la borne manquante par le temps partiel, sinon le standard du poste.
- **Séquences « effacer puis réécrire »** → fonction SQL (`set_rotation_reference`,
  `creer_absence`, `maj_absence`), jamais deux requêtes applicatives.

## Écritures de placement (Planning, Placement, pré-remplissage)
Routes `/api/placement/{cell,move,copy,prefill,reset-week}` ; helpers partagés dans
`src/lib/placement-helpers.ts` pour que saisie et déplacement ne divergent pas.
- **Contrôles groupés** (2026-10-15, coût des journaux) : `controlesPlacement()` lit la personne
  (+ contrats, habilitations) et le poste (+ exigences, cycle du quart) en **deux** requêtes à
  jointures ; l'équipe n'est revérifiée que si elle diffère de celle de la personne ; le n° libre
  n'est lu qu'après les verdicts et pour un poste numéroté ; réglages des visites en cache
  (`getVisiteReglagesC`, `VISITE_PARAM_TAG`), l'avertissement entier étant lu en service_role
  borné au site (0092). Un dépôt : ~4 appels
  au lieu de ~11. Ne pas revenir à une lecture par contrôle.
- **Unicité `(personne_id, jour)`** : `/cell` fait un upsert qui remplace poste, absence, NT ou TP.
  Un écran qui ne montre pas la case de la personne (vue Par poste) envoie **`proteger: true`** :
  refus 422 si la ligne existante est une absence / NT / TP, et un retrait ne supprime que le
  placement sur `poste_attendu`.
- **Le cycle du poste décide du quart.** Aucun poste sur un quart où il ne tourne pas :
  `/cell` et `/move` refusent en **422** (`posteNeTournePas`) ; `/copy` ne recopie pas
  (`horsCycle`). ⚠️ Au Placement, **409 = « déjà placé sur un autre quart »** (modale
  « placer quand même ») : ne pas réutiliser 409 pour autre chose.
- **Personne partie / hors effectif** (`motifInactivite`) : aucune affectation un jour
  qu'aucun contrat ne couvre (sans contrat : statut PARTI). 422 (`refusInactivite`) ;
  `/copy` compte `inactives`. **Retirer** une affectation reste toujours permis.
  Fin de contrat saisie **après** coup : l'Historique (ex-Cycle de vie) liste les affectations à venir hors
  contrat (poste / NT / TP, absences gardées) et, dès la saisie de date terminée (sortie du
  champ, jamais à la frappe), **demande** de les retirer si de nouveaux jours apparaissent
  (`/api/personnel` ops `hors-contrat-list` / `hors-contrat-retirer`, droit Personnel en écriture).
- **Pré-remplissage « TP + pré-affectation »** (bouton par semaine du Planning,
  `/api/placement/prefill`) : TP matérialisés **puis** postes fixes, lundi→vendredi, sans
  jamais écraser (`ignoreDuplicates`). **Une seule fois par semaine** (0104, 2026-12-14) :
  `tp_charge.prefill_le` posé par le mode semaine (pas par le mode jour du Placement) → 409 au
  relancement, bouton « Semaine initialisée » grisé. **Quart fermé par l'ordo** (`jour_quart.actif = false`,
  2026-12-16) : aucun poste fixe n'y est posé (semaine ET jour), signalé (`quartsFermes`) ; le TP est posé quand
  même ; une ligne fermée (`ouverture_quart`) ne bloque rien. Quart d'un titulaire = `quartPourPosteFixe` :
  quart de l'équipe s'il fait partie du cycle du poste ; Journée pour un poste de Journée
  seule ; sinon **non placé et signalé** (`nonPlaces`, affiché dans l'alerte). Affectation
  automatique : ne force jamais une habilitation manquante (non placé). **Poste numéroté**
  (2026-10-15, `src/lib/numeros-prefill.ts`) : le titulaire reçoit une place, la même toute la
  semaine si possible (numéro déjà tenu > dernier numéro sur 12 semaines > 1er libre) ; les
  titulaires déjà posés sans numéro sont complétés (seul `numero_rotation` écrit) ; surnombre
  signalé (`sansNumero`).
- **Numéro de rotation** : `/cell` prend la 1ʳᵉ place libre **seulement si `numero` est
  absent** de la requête (Planning) ; le Placement envoie toujours `numero` (`null` =
  volontairement hors numéro).
- **Copie** (Placement) : postes du quart affiché, tout le site ; **ne touche jamais une
  ligne sans poste** du jour cible (absence, NT, TP). « Compléter » saute aussi les déjà
  placés ; « Écraser les affectations » ne supprime personne. Quart cible **fermé par l'ordo** ce jour-là (`jour_quart.actif = false`, 2026-12-16) : copie refusée en 422 avant toute écriture.
- **Coupure de 11 h** (2026-12-08, règles pures `src/lib/coupure.ts`, lectures `src/lib/coupure-data.ts`) :
  repos RÉEL entre la fin d'une période travaillée et le début de la suivante (week-end compris : vendredi soir
  → lundi = rien) ; seuls la veille et le lendemain sont comparés. Période = horaire affiché d'un poste
  (`resoudreHoraire`) ou pendule complète d'une absence (Formation…) ; NT / TP / horaire incomplet = rien.
  **Refus absolu** (422, sans forçage) dans `/cell` et `/move` (avant la modale d'habilitation) et à la pendule
  (`/api/horaire-exception`, seulement si le repos RACCOURCIT) ; `/copy` et `/prefill` sautent et renvoient
  `coupures` ; la recopie « » » envoie `lot` (jours de la même recopie, jugés sur la valeur recopiée). Le
  Placement remplace une affectation d'un autre quart en UNE écriture (`remplacer: true`), jamais « retirer puis
  poser ». Alertes : encadré orange + pastille « coupure » (Planning), statut « ⚠ coupure 11 h » et encadré
  (Placement), « ⚠ 11 h » (PDF Manager seul). Un changement d'horaire au Référentiel n'est pas bloqué.
  Refus au Planning (2026-12-10) : bandeau fixe bas d'écran (l'ancien message était caché sous les en-têtes figés)
  + modale « Coupure de 11 h » (vue Par nom, saisie et glisser-déposer) qui propose l'horaire : `/cell` et `/move`
  acceptent `horaire: {debut, fin}`, enregistré AVANT l'affectation et rétabli si elle échoue (`coupure-horaire.ts`).
- **Glisser-déposer** (Planning) : `/move` déplace poste / NT / TP réel vers une case
  **vide** (409 si occupée), insertion cible avant suppression source, habilitation de la
  personne d'arrivée → 428 + forçage.
- **Placés hors plan** (Placement) : une personne placée sur ce quart sur un poste
  qu'aucun plan ne dessine (ne tourne pas, désactivé, fermé, service inactif) ou absente
  de la liste chargée (partie, hors effectif) est **toujours affichée** : en tête de liste,
  statut orange « ⚠ poste — raison », bandeau de décompte (`horsPlan`, calculé par
  `placement/page.tsx`). Pendant une recherche, « Masquer les placés » ne s'applique pas.

## Conventions UI (réutiliser, ne pas réinventer)
- **Écrans grille** (Matrice, Personnel, Planning, Habilitations, Ordonnancement) :
  `.pagecol` (100dvh, seule la grille défile) · `.headband` (+ `.hb-l1` titre · recherche ·
  fin, `.hb-l2` actions · filtres) · `.gridband` (pleine largeur ; `.scroll` + `grow` si
  plusieurs cartes). Les rapports Bilans et `/matrice/bilan` restent à 1500 px (imprimables).
- **Hauteur de rangée unique** `--grid-row-h: 32px` (`persongrid --row-h`,
  `.pers-table tbody td`, `.pcell`, `.rowh`) ; Référentiel : `.refpostes` / `.refhead`.
- **Grille personnes × colonnes** (Matrice, Habilitations) : `persongrid.module.css` +
  `usePersonGrid()` (virtualisation des lignes, croix de survol peinte dans le DOM). Ne pas
  la dupliquer. Panneau d'en-têtes en `overflow-y: scroll` (sinon décalage de 15 px).
- **Écrans de paramétrage** (référence `/admin/motifs`) : icônes SVG de
  `src/components/icons.tsx` (jamais d'emoji sur fond coloré) ; boutons `.iconbtn`
  (`.edit`, `.save`, `.ok`, `.del`, `.ghost`) ; colonne « Actif » via `<ActifCheckbox>`
  (`keyName="code"` si la PK n'est pas `id`) ; édition inline colonne par colonne (inputs
  reliés par `form=`) ; réglage simple = auto-save débouncé 500 ms via route API.
- **Modales** : TOUJOURS `<ModaleDeplacable>` avec un élément `.mdd-drag`.
- **Info-bulles et popovers** dans une zone `overflow: auto` : `position: fixed`, coordonnées
  depuis `getBoundingClientRect`, fermeture au scroll extérieur seulement
  (`<InfoBulle>`, `openPop` / `popStyle` d'`AbsencesModal`).
- **Ctrl+clic = multi-sélection** (2026-12-11) sur tous les filtres Service / Équipe (+ Statut, Contrat au Personnel ;
  Contrat aux Absences) : liste « a,b » dans l'URL, `lireListe` / `basculerSelection` / `correspond`
  (`src/lib/planning-filtres.ts`) ; composants `AtelierEquipeFiltres`, `ReportAtelierFilter`, `ReportEquipeFilter`.
  Restent à UNE valeur : Placement, tout filtre Quart, rapport Couverture, menus déroulants du bilan Matrice.
- **Filtres** : `.filterrow` + segments, navigation en `useTransition`, portés par l'URL
  (recherche débouncée). **Report entre écrans** par le menu (`src/components/MainNav.tsx`,
  table `ECRANS` et logique pure testée dans `src/lib/navigation-filtres.ts`, 2026-12-10) : recherche, équipe (deux dialectes
  traduits), service (`service` au Personnel, `atelier` ailleurs ; multi-sélection reportée entière vers un écran `multi`, première valeur vers le Placement), quart, et **jour**
  (Planning `semaine` = lundi, Placement `date` = aujourd'hui si dans la semaine sinon lundi, Ordonnancement `debut`).
  Absences, Visites, Ordonnancement et Bilans (équipe → rapports `equipe: true` de `bilans-rapports.ts`) y figurent ;
  le quart du cookie ne va au Cockpit que si l'écran source porte un quart ; retour au Cockpit avec les filtres du rapport.
  L'Affichage ouvert depuis le bouton TV du Planning pré-coche ses services et sa semaine (`preselectionAffichage`). **Mémoire de session** (cookies,
  `src/lib/filtres-session.ts`) : dernier quart, dernier plan de Placement — toujours
  revalidés contre le site. Bilans : le Cockpit transmet service + quart avec un bandeau
  « Filtres repris ».
- **Texte sur fond de motif** : `texteSur(fond, choisie)` (`src/lib/couleur-texte.ts`) — couleur choisie dans Param. RH (`motif_absence.couleur_texte`, 0099, composant `CouleursMotif` avec aperçu du code) ou, à défaut, noir / blanc selon le fond. Jamais de couleur de texte en dur sur un fond de motif.
- **Composants partagés** : `SlideSwitch` (entre deux vues, largeur fixe) ≠ `ToggleSwitch`
  (actif/inactif) · `AtelierEquipeFiltres` · `LectureSeule` · `PageTitle` · `PrintButton` ·
  `DateRangePicker` (logique `src/lib/calendrier.ts`) · `BandeauErreur` · `InfoBulle` ·
  `PastillesCouleur` (choix de couleur par pastilles, input caché + `form=`).
- **Pièges CSS globaux** : `button` impose `color` blanc (poser `color` sur un bouton clair)
  et `margin-top: 18px` (annuler par `margin: 0` dans une rangée d'icônes) ; `.navlink`
  porte un padding qui casse une taille fixe. Boutons icône côte à côte :
  `boxSizing: border-box`, `padding: 0`, `margin: 0`, `lineHeight: 1`.
- **Champs date** : un clic n'importe où ouvre le calendrier (`OuvertureCalendrier`, écouteur global en capture
  monté dans `layout.tsx`, `showPicker()`) ; `data-sans-calendrier` pour l'exclure ; `time` non concerné.
- **Pièges React** : ne jamais définir un composant dans un autre (perte de focus) ; un
  `<select>` contrôlé ne se sérialise pas de façon fiable dans un `<form action>` → poster
  en JSON ; jamais d'`<input type="color">` (palette de pastilles) ; ne pas cibler un libellé
  par `:first-of-type`.
- **Intérim = jaune** (`INTERIM_BG`), vert réservé à « aujourd'hui » sur la TV.
- **Impression** : `@page` A4 paysage + `.noprint` dans `globals.css` ; faire tenir une page
  par `transform: scale()` mesuré (jamais `zoom`), cible de hauteur **plus courte** que la
  feuille (`ajusterFeuille`, `PAGE_H`). Tableaux imprimés multi-pages : `print-flow`,
  `sticky` neutralisé.
- **Erreurs d'écriture** : toujours lire l'erreur (`ecritures-verifiees.test.ts`) ;
  `messageErreur()` / `messageRefusPerimetre()` (`src/lib/erreurs.ts`) ; server actions →
  `?err=` + `<BandeauErreur>`. Sur refus : revenir à la valeur enregistrée et afficher le
  message, jamais un « Échec » muet.
- `prefetch={false}` sur tout lien répété en liste. Ne pas rogner les libellés.

## Performance — règles à préserver
- **Mémo par requête = `parRequete(fn)`** (`src/lib/par-requete.ts`), pas `cache()` : le
  `cache()` de React ne mémorise rien hors rendu (routes API). Déjà appliqué à
  `getServerClient`, `getCurrentProfile`, `getCurrentSite`, `getPermissions`, modules masqués.
- **Pas d'`await` en série sur des lectures indépendantes** : `Promise.all`, ou `enAvance()`
  (`src/lib/en-avance.ts`) pour lancer tôt et attendre plus tard. Dans les routes, les
  contrôles partent ensemble et les verdicts sont examinés dans l'ordre.
- **`fetchAll`** (2026-10-16) : la 1re tranche demande le total (`Prefer: count=exact`, même
  réponse) puis lance **exactement** les tranches restantes par vagues de 8 — aucune tranche vide
  (5 646 lignes : 6 appels au lieu de 12). Sans total (fausse requête) : découverte par vagues
  3 puis 8 (2026-10-14). Testé (`fetch-all.test.ts`).
- **Données de référence** : `src/lib/refdata.ts` (`unstable_cache` par site, argument
  `site` obligatoire, `revalidate` 300 s depuis le 2026-10-16 : l'invalidation par tag fait foi). Toute écriture dans une table référencée appelle
  `updateTag(TAG)` (`ATELIERS_TAG`, `EQUIPES_TAG`, `QUARTS_TAG`, `MOTIFS_TAG`, `NIVEAUX_TAG`,
  `NB_NIVEAUX_TAG`, `SEUIL_COMPETENT_TAG`, `ROTATION_TAG`, `TYPES_AGENCE_TAG`, `REFERENTIEL_TAG`).
  **`REFERENTIEL_TAG`** (2026-10-14) : lignes + postes, cycles `poste_quart`, dates d'ouverture,
  horaires standard et par place (`getLignesPostesC`, `getPosteQuartC`, `getValiditesC`,
  `getHorairesPosteC`, `getHorairesPlaceC`) — lus par le **Placement** ; `/api/referentiel` et
  `/api/horaires` l'invalident après CHAQUE requête (wrapper `POST` → `traiter`). Toute nouvelle
  route qui écrit ces tables doit en faire autant.
  ⚠️ `updateTag` **lève dans une route API** (Next 16, réservé aux Server Actions) : en
  route, `revalidateTag(TAG, { expire: 0 })` (test `cache-invalidation`).
  **Planning** (2026-10-15) : lit le même référentiel en cache que le Placement (équipes,
  lignes + postes, services `getAteliersTousC`, motifs, quarts, cycles, validités, horaires
  standard, exigences `getExigencesPostesC`) ; `atelier_id` / `tp_config` viennent de la
  lecture de l'effectif. Ne pas y remettre de lecture directe de ces tables.
- **Socle** : profil + site en une requête ; `getAdminClient()` = client unique (sans
  session) ; `AppHeader` en `Promise.all`, compteur d'alertes en cache 60 s par site.
  **Socle en cache inter-requêtes** (2026-10-14, coût des journaux Supabase) : profil
  (`PROFIL_TAG`, clé user_id), surcharges de droits (`PERMISSIONS_TAG`, site + rôle),
  modules masqués (`MODULES_MASQUES_TAG`), `revalidate` 300 s en filet. Toute écriture
  d'`app_user`, de `site.statut`, de `role_permission` ou de `site_module` invalide le tag
  correspondant. Une erreur de lecture LÈVE dans le cache (jamais mémorisée).
- **Pas de longue liste d'ids dans une URL PostgREST** (2026-10-14) : `.in("personne_id",
  [200-400 ids])` = 8 à 15 Ko par appel, répétés à chaque tranche de `fetchAll` et journalisés
  par Supabase (quota « Log Ingestion » 1 Go/mois en gratuit). Recette appliquée à Planning,
  Placement, Matrice, Journal, TV : filtrer par `site_id` (ou `statut`) et trier en mémoire
  avec un `Set` ; une liste COURTE (postes d'un service, quelques dizaines) reste admise.
- **Pas de `router.refresh()` après une écriture déjà appliquée à l'écran** quand l'état
  vient de `useState(props)` (un refresh ne le remplace pas, il relit tout pour rien) —
  retiré de l'Ordonnancement le 2026-10-14.
- **Filtre appliqué côté client = `window.history.replaceState`, jamais `router.replace`**
  (2026-10-16) : `router.replace` relance TOUT le chargement serveur (Absences : 7 rechargements
  en 5 s pour un nom tapé). Next.js suit l'historique natif (`useSearchParams`, `router.refresh`).
  Appliqué à Absences, Personnel, recherche de Matrice / Habilitations. Le Planning garde
  `router.replace` débouncé : son serveur lit `search` pour ses liens de filtres.
- **Clés JWKS partagées** (`src/lib/jwks.ts`, 2026-10-16) : `getClaims(undefined, await
  optionsClaims())` (proxy, `getCurrentProfile`, auteur du journal) — mémoire 10 min + cache de
  données 1 h, repli sur la lecture de la bibliothèque. Tout nouvel appel à `getClaims` fait de même.
- **Pas de cache de navigation côté navigateur** (2026-11-27) : `staleTimes` et `GardeCacheNavigation` retirés — le cache
  de 30 s réaffichait l'état d'avant une saisie (Planning, bascule Matin / Après-midi) et le garde-fou ne voyait plus
  `router.push` (Next 16 : `useRouter()` rend une copie par composant, la surcharger ne sert à rien). Chaque navigation
  relit la page ; ne pas remettre `staleTimes.dynamic` sans invalidation à l'écriture, ni de `window.location` pour « rafraîchir » (`lessons.md` L67).
- **React Compiler** en mode opt-in (`"use memo"`, `next.config.ts`) : actif sur
  Personnel (`PersonnelEditor` + `LignePersonne`) et Planning (`PlanningGrid` +
  `LignePlanning`). Motif : ligne extraite et `memo`, props stables (valeurs en chaînes,
  sélection passée seulement à la ligne concernée, `ctx` en useMemo, actions d'identité
  constante via `useState` à initialiseur + ref « dernière version »). Le compilateur
  **renonce en silence** si : `eslint-disable` des hooks dans le fichier ; `try … finally`,
  `throw` ou `?? ?. ||` DANS un `try/catch` (sortir le réseau dans des fonctions de module
  qui ne lèvent pas) ; `useMemo(…, [])` non préservable ; `x++` capturé dans une lambda ;
  `[ternaires…].join() || …` en JSX ; fonction utilisée avant sa déclaration. **Vérifier**
  après build : `react.memo_cache_sentinel` dans `.next/static/chunks/app/<écran>/page-*.js`.
  Aussi `PlanningParPoste`. Prochain candidat : `PlacementBoard`.
- Acquis : `loading.tsx` sur tous les gros écrans ; options de `<select>` du Planning
  construites à l'ouverture ; bilan Matrice agrégé en une passe.

## Écrans — repères
- **Planning** (`src/app/planning/`) : 3 semaines, la choisie à gauche puis S+1, S+2. Choix de la semaine
  (2026-12-15) = **frise** `PlanningNav` (ex-Année / Mois / Semaine) : bande de ±52 semaines glissée sous une
  fenêtre fixe de 3 (souris, molette, ← →, clic, ‹ Aujourd'hui ›), navigation au lâcher seulement ;
  règles pures `src/lib/frise-semaines.ts`. Filtres
  Quart / Service / Équipe (mode AUTO = équipes du quart ∪ personnes réellement placées sur
  ce quart). Plus de bandeau « Vous éditez le quart… » (retiré le 2026-12-10 : la bande de quart de chaque semaine suffit ;
  `QuartBandeau` ne sert plus qu'au Placement). Bascule **Suivre le quart / Suivre l'équipe** (`?vue=equipe`, une équipe
  tournante exigée) : chaque semaine prend le quart de l'équipe (`Jour.quart`, groupes
  et effectifs **par semaine** dans la grille) ; bande de quart colorée par semaine en tête (dans les deux vues, même quart sur les 3 semaines en « Suivre le quart »,
  `BANDE_H` décale tous les en-têtes figés) ; `»` écrit chaque jour sur son quart et
  saute un poste hors cycle. Jours de semaine toujours affichés (jour fermé = message fusionné). Bilan (Besoin / Présent / Delta retirés le 2026-12-10) : catégories,
  ligne **poste au choix** (menu, `localStorage planning.bilanPoste`, présents / effectif du poste sur le quart), Alertes. Bascule
  Conducteurs (`?cond=1`) et **Managers** (`?mgr=1`, 2026-12-10 : poste fixe `manager` ou placé sur un poste `manager` dans les 3 semaines ; union avec Conducteurs). **Multi-sélection** Service / Équipe par Ctrl+clic (`atelier=a,b`, `equipe=a,b`, `src/lib/planning-filtres.ts`, ≤ 20) : le serveur suit l'union ; quart déduit, « Suivre l'équipe » et `»` du jour exigent UNE équipe. **Intérim F/H** au Planning seul (`planning-interim.ts`) : femme = gris, homme ou sexe vide = jaune ; ailleurs tout reste jaune. Pendule 🕐 (horaire + commentaire, `horaire_exception` ; son `»`
  recopie l'horaire sur les mêmes jours cibles que `»`, jours postés → postés, Formation →
  Formation, remplace après confirmation, op `save-many`),
  **Changer de quart** (2026-12-16, règles `src/lib/changement-quart.ts`) : rangée « Quart » en tête du panneau d'une case posée (Par nom) et groupe du menu de la barre (Par poste) — même poste, ce jour seulement, UNE écriture `/cell` avec `remplacer: true` sans `numero` ; quart grisé si le poste n'y tourne pas, s'il est fermé par l'ordo ou sans production ce jour-là (`jour_quart` lu pour TOUS les quarts) ; refus serveur (coupure 11 h…) = retour arrière + message.
  recopie `»` (règles `src/lib/planning-recopie.ts` : postes, NT et — par le `»` d'UNE personne seulement, 2026-11-27 — absences ; écrasent les affectations (poste, NT) mais jamais une AUTRE absence ni un TP ; le `»` d'un jour reste postes + NT ;
  `»` sur case vide = vider la suite sauf absences / TP ; `»` du jour en en-tête = membres affichés de l'équipe choisie, masqué en AUTO / Toutes), glisser-déposer, croix de survol. Le bouton de pré-remplissage recharge la vue.
  Bascule **Par nom / Par poste** (`?par=poste`, `PlanningParPoste.tsx`, règles pures
  `src/lib/planning-par-poste.ts`, spec `tasks/planning-par-poste.md`) : une rangée par place
  (attribution stable : n° de rotation > continuité, surnombre compris — une seule barre, 2026-12-14 > 1re place libre > surnombre), un seul quart,
  saisie au clic (candidats triés, Remplacer / Retirer) ; barres (2026-12-11) : poignées aux deux bouts = durée, milieu glissé =
  déplacement, menu ◀ / ▶ / « déplacer vers » ; un jour occupé BLOQUE (la barre s'arrête avant, `bloqueur`), un refus serveur
  annule un déplacement (`changerPlage`) ; habilitation manquante = 428 → « Placer quand même » relance en forçant ;
  plus de titulaires sous le nom du poste (2026-12-14) ; effectif au bout du nom, habilitations en bulle au survol ; postes
  `zone_attente` (0077) repliés « N à répartir ». Ces postes « en attente » sont **hors
  matrice** : absents de la Matrice (colonnes, « sans compétence », Conducteurs), de son
  bilan, du Cockpit, de Polyvalence & compétences et d'Assez de compétences ? (pas de la
  Feuille de route).
- **Placement** (`src/app/placement/`, droit `placement`) : plan par ligne → postes → cases
  numérotées, rangs en 1 à 3 colonnes (au-delà de 10 par colonne). Bascule Plan /
  Absences. `JourNav` (calendrier grisant les jours sans quart actif ; flèches ‹ › = jour −1 / +1 strict, 2026-11-27).
  Bouton **« Pré-affectation du jour »** (2026-11-27) : `/api/placement/prefill` en mode jour `{ jour, atelierId, quart }` —
  seuls les titulaires d'un poste fixe du service affiché dont le quart est le quart affiché, ce seul jour (lundi→vendredi) ;
  semaine pas encore chargée (`tp_charge` absent) = le premier jour initialisé pose les TP de TOUTE la semaine (tout le site) et le marqueur ; ensuite le TP n'est plus touché.
  Les postes fixes de la semaine entière se chargent au Planning (`src/lib/prefill-semaine.ts`, partagé ; écriture complète seulement, `canPrefill`). Filtres de la liste
  (recherche, équipe) dans l'URL. Trois PDF : **PDF Manager** (A4 compact, paysage OU portrait selon ce qui imprime le plus grand — `ajusterFeuille`, page `plcA4P` —, absents / TP du jour,
  ex-« PDF CE ») et **PDF** « pour Affich. » (ex-« PDF opérateurs », A3 compact paysage OU portrait — page `plcA3P` —, codes d'alerte en noir, colonne « Absents du jour » limitée aux motifs `motif_absence.visible_operateurs`, 0083, cochés dans Param. RH), plus **PDF pour Affich. + heures** (= PDF pour Affich. + horaire de chacun, résolu par `src/lib/horaires.ts` côté `page.tsx`) ; sur les PDF pour Affich. (pas le Manager, qui garde le surnombre et le hors compétence seuls en couleur), les lignes qui tournent (≥ 1 personne placée) prennent la couleur fixe de leur ligne (`ligne.couleur`, 0082, choisie au Référentiel dans la palette fermée `src/lib/ligne-couleurs.ts`), celles à l'arrêt restent grisées (jamais une ligne d'encadrement, que des postes `manager`) ; en-tête service ·
  quart (pastille centrée) · date, hors zone mise à l'échelle ; numéros vides et commentaires du jour imprimés (sur les PDF pour Affich., aussi sous le nom d'un absent en **Formation** — motif repéré par libellé comme au Planning, jamais pour un autre motif ; pendule du Planning puis commentaire de la période saisi dans Absences, `absence.commentaire` lu pour les seules absences de Formation du jour) ; filtre
  `imprimable`. TP du jour sans placement = carte « Temps partiel », pas « à placer ».
  **Mise en page sur mesure** (2026-11-05, 0094, droit dédié `placement_pdf`, écran `/admin/mise-en-page-pdf`,
  règles `src/lib/mise-en-page-pdf.ts`) : par service × PDF (`placement_mise_en_page`), format + orientation +
  blocs sur une grille 15 × 15 (entête, légende, absents, et un CADRE par ligne). Dans son cadre, chaque poste
  occupe des cases de la même grille (`places`, relatives au cadre, 1 case par défaut, agrandissable, cases vides
  permises, jamais hors du cadre ; sans case → 1re case libre, `placerPostes`). Le jour J une case s'étire sur
  les cases vides sous elle (`hauteursDisponibles`). `ajusterGrille()` : la zone est agrandie d'un facteur k
  jusqu'à ce qu'aucune case ne déborde, puis `scale(1/k)` (toute la page rétrécit) ; lignes non placées qui tournent =
  imprimées sous la grille. Sans ligne en base : disposition automatique (`ajusterFeuille`).
  Postes `zone_attente` (CDT) : hors du plan, colonne « À répartir » entre le plan et les noms
  (dépôt et glisser-déposer comme une tuile) ; les PDF suivent seulement « Impr. ».
- **Ordonnancement** (`src/app/ordonnancement/`) : quinzaine (`?debut=`), choisie par la même frise que le Planning (`PlanningNav` avec `param="debut"`, `fenetre={2}`, 2026-12-18), sous-colonnes par
  quart tournant, ligne « Activation », lignes par service, Journée à part (activation
  dérivée) ; une ligne ne tournant sur aucun quart posté n'apparaît qu'en Journée.
  `weekDays()` ne pose pas `firstOfWeek` : la page le remet. Semaine type = même trame sur
  7 jours.
  **Objectif opérateurs** (0103, spec `tasks/objectif-operateurs.md`) : ligne sous chaque service, nombre par jour × quart
  tournant (`/api/ordonnancement/objectif`, saisie en quittant la case, refusée si le quart est inactif) ; vide = besoin du
  Référentiel (postes `operateur` des lignes ouvertes). Le bilan du Planning compte les placés sur un poste `operateur`
  contre la somme des objectifs des services affichés (`objectifTotal`, `src/lib/objectif-operateurs.ts`).
- **Personnel** (`src/app/personnel/`) : édition inline (casse normalisée par `noms.ts`),
  Contrat et Statut = résultantes ouvrant `CycleDeVieModal` ; fiche incomplète = aucun
  contrat ou agence manquante ; **reflets du contrat** (`type_contrat`, agence, dates) recalculés
  par `src/lib/personne-reflets.ts` — toute écriture de `contrat_periode` hors de
  `/api/personnel` (fusion de doublons…) doit l'appeler (`statut` seul est un trigger, L62) ; engrenage unique (commentaire, poste fixe, RGPD) ; **imprimante** (2026-12-04, `ImpressionPersonnel`) : tableau filtré, champs remplacés par leur texte au `beforeprint` ; **Excel** à côté (2026-12-10, mêmes lignes et colonnes) ; **tri par en-tête** (`?tri=&sens=`, `personnel-tri.ts`, vides en fin) ; « Cycle de vie » s'appelle **« Historique »** à l'écran (fichiers inchangés) ; fusion : les colonnes uniques (matricule) sont écrites APRÈS la suppression du doublon (`fusion-personnes.ts`) ;
  recherche multi-colonnes, qui **passe au-dessus des filtres** (2026-12-11 : statut, fiche, contrat, service, équipe ignorés,
  grisés « en veille », `enRecherche` dans `passeFiltres`) ; filtres dans l'URL. **Colonne Accueil** (0096, 2026-11-23) : une
  pastille par accueil actif de Param. RH (table `accueil`, libellés libres, aucun lien avec les
  services), entre « ⚠ 18m » et « Point. » ; OK = `personne.accueils[accueil_id] = date`, op `accueil`
  de `/api/personnel` ; absente si le site n'a aucun accueil (La Vraie Croix).
- **Matrice** (`src/app/matrice/`) : charge tout l'effectif, `displayedIds` = sous-ensemble
  par défaut, la recherche balaie tout ; colonnes bornées au service. Cible qui suit
  l'actuel si elle y collait, sinon `cible ≥ actuel`. Pastille « sans compétence » (aucun
  niveau ≥ 1 nulle part, calcul serveur). Filtre au clic sur un en-tête. Bascule **« Verticaux /
  Obliques »** (2026-10-13, validée, non mémorisée, Verticaux par défaut) — en oblique, chaque
  colonne se prolonge par une bande inclinée à 45° (`.obliqueBand`, `skewX`) portant le
  libellé, teintes alternées **par ligne de production**, noms de ligne décalés de
  `--oblique-h`, colonne de marge en bout de tableau (cf. `lessons.md` L53).
- **Habilitations** (`src/app/habilitations/`) : **sous-droits par famille** (2026-11-05,
  `src/lib/habilitations-familles.ts`) : `role_permission.module = habfam:<groupe>` au niveau `none` = ce rôle
  n'actualise pas cette famille (`competence.groupe`), sans migration ; défaut = tout ouvert. Écran Droits :
  sous-lignes sous Habilitations ; routes `/api/habilitations{,/autorisation,/commentaire}` → `refusFamille()` ;
  grille : pastilles verrouillées (🔒). Même principe de recherche transverse ;
  bilan sur le sous-ensemble affiché ; saisie au clic sur une pastille ; filtre au clic sur
  un en-tête. **Historique** (`personne_competence_historique`, 0084, écrit par déclencheur) :
  rien n'est perdu à la suppression ; case grisée si supprimée ; vue Liste « Détenues /
  Supprimées / Toutes » + bouton Historique en lecture seule. Noms d'auteurs via
  `src/lib/noms-comptes.ts` (service_role borné au site).
- **Référentiel** (`src/app/admin/referentiel/`, `/api/referentiel`) : N° aff. par service (`atelier.ordre_affichage`, 0085 — tout écran classe les services par ce numéro puis par nom) ; colonnes N° rot,
  Habil. requises, Rempl. (PTR/PTNR), Impr., Attente (`zone_attente`, 0077), Titulaire, effectif par quart (vide « – » / 0 /
  N), Ouvre / Ferme le, Regroup., Couleur de ligne (PDF du Placement, `CouleurLigne`), Couleur du service
  (`atelier.couleur`, 0093, Excel intérim ; « aucune » possible) — sélecteur commun `ChoixCouleur`.
  Noms de poste / nom court / ligne **uniques par site**
  parmi les actifs (409) ; erreurs en toast fixe bas-centre.
- **Absences** (module `absences`, `src/app/absences-specifiques/`) : périodes reconstruites
  depuis les jours ; édition inline ; filtres synchronisés à l'URL — nom, période, **Service**
  et **Équipe** en boutons avec compteurs, **Contrat** (`?contrat=<code>`, reflet `personne.type_contrat`, 2026-12-10), **Motif** en pastilles (plusieurs, `motif=a,b`) ;
  **imprimante** (2026-12-11 : liste filtrée, A4 portrait par page nommée `absA4P` posée sur <body>, `print-flow` contre la page blanche, filtres en tête, colonne d'actions masquée, Commentaire bornée) ;
  chaque compteur tient compte des autres filtres. **Temps partiels** (2026-12-15) : jours `placement.tp` listés sous le pseudo-motif
  `MOTIF_TP` (pastille « Temps partiel », allumée par défaut), lecture seule, jamais un motif de Param. RH ; au Planning, puce « TP »
  du clic sur une case (`value: "TP"` de `/cell`) pour remettre un TP effacé. **Historique** (2026-10-16) : par défaut les
  périodes terminées depuis < 12 mois ou à venir (`?historique=tout` pour tout) ; une absence en
  cours à la limite est reconstituée en entier (passé relu pour ces seules personnes).
- **Bilans** (`src/app/bilans/`, liste `src/lib/bilans-rapports.ts`) : Cockpit + rapports
  imprimables (bouton « PDF »). **Cockpit** (2026-12-15) : deux cartes « Fins de contrat » semaine passée | semaine en cours
  (lundi → dimanche), vrais départs seulement — un contrat suivi d'un autre dans les 3 jours (`TOLERANCE_REPRISE_JOURS`)
  n'est pas listé, partis et CDI datés compris (`departsDeLaSemaine`, `src/lib/fins-contrat.ts`) ; Postes fragiles dessous, pleine largeur. Feuille de route (24 semaines × service × catégorie ;
  besoin = somme simple des quarts, **journée comprise** ; besoin actualisé par
  l'ordonnancement ; Total = titulaires tenant ≥ 1 poste de la catégorie, intérim à part).
  Assez de compétences ? (affectation optimale par jour, besoin additif). Polyvalence &
  compétences (couverture opérationnelle niveau_min + habilitation ; verdict de fragilité
  sur la relève globale). Synthèses (absences sur 4 semaines, intérim par agence ; liste
  « Sans affectation cette semaine » = aucune ligne `placement` de la semaine ET un contrat qui
  couvre au moins un jour, `placeInterimaire()` ; JNT / absence seuls = nulle part ; exports
  PDF / Excel par `src/lib/syntheses-export.ts`, global et par agence). **PDF intérim** (2026-11-27) : case = « Service : horaire » sur une ligne, SANS poste ; absence à motif **affiché aux agences** (`motif_absence.visible_agences`, 0101, case « Agences » de Param. RH, 2026-12-11 — séparé du « Motif masqué » de la TV ; repli sur les motifs démasqués tant que 0101 n'est pas jouée, `motifsAgences`) = « Motif : horaire pendule · commentaire » (pendule, à défaut `absence.commentaire`), écran / PDF / Excel, compte comme une case ; samedi / dimanche seulement s'ils portent une affectation ; taille de texte FIXE (7,5 pt), jamais réduit : plusieurs pages si besoin (la réduction « une page » a été retirée, illisible) ; nom SANS fond jaune (écran, PDF) ; **en gras, les cases qui diffèrent de la case la plus fréquente de la semaine** (`casesDifferentes`, jour vide jamais compté) **ou qui portent un horaire saisi à la pendule** (`grasInterim`, `CelluleInterim.pendule` — écran, PDF, Excel) ; par agence, une **imprimante** entre « PDF agence » et « Excel agence » envoie ce PDF à l'imprimante (`imprimerPdf`, `src/lib/telecharger.ts` : cadre caché, d'où `frame-src 'self' blob:` dans la CSP ; repli = téléchargement). **Excel intérim** (2026-11-05,
  0093) : case = horaire + service, SANS poste, fond = `atelier.couleur` (pastel, `service-couleurs.ts`,
  choisie au Référentiel) ; plus de colonne « Service d'affectation » ; horodaté (titre + nom de fichier,
  forme `parametre_rh.interim_nom_fichier` réglée dans Param. RH, `nom-fichier-interim.ts`) ; week-end
  seulement s'il porte quelque chose. **Excel agence** : `/api/syntheses/extraction-interim` mémorise une
  photo (`export_interim_photo`, personne_id → texte des cases, sans nom, purge 8 semaines) et rend la
  précédente de la même agence et de la même semaine → cases changées en jaune fluo, retirés barrés en bas.
  `xlsx.ts` : lignes de titre, barré, mise en page (A4 paysage, 1 page de large, en-tête répété, zone
  d'impression, quadrillage, « Page n / N ») pour TOUS les Excel. **PDF = vrai fichier**
  (2026-10-20, `src/lib/pdf.ts`, générateur maison sans dépendance : titres, textes, tableaux
  paginés, Helvetica WinAnsi) via `BoutonPdf` / `BoutonExcel` (`src/app/bilans/BoutonsExport.tsx`,
  `telechargerFichier`) ; `ReportActions showPdf={false}` masque l'ancien bouton qui ouvrait
  l'impression (les autres rapports l'ont encore). PTNR
  exclus des fragilités. **Recyclages à prévoir** (2026-10-20, garde `habilitations`, règles
  `src/lib/recyclages.ts`) : personne active × formation `a_recycler` détenue, échéance dans
  l'horizon (expirées comprises), type = `competence.categorie` (réglementaire / interne / non
  classée) ; extraction Excel par `src/lib/xlsx.ts` (générateur .xlsx maison, sans dépendance —
  réutiliser pour toute autre extraction).
- **GPEC — projection des effectifs** (2026-11-25, 0097, droit dédié `gpec` accordé à personne par défaut ;
  règles pures `src/lib/gpec.ts`, lectures `src/lib/gpec-data.ts`) : reprise de l’outil Excel GPEC sans rien
  ressaisir. Deux écrans : **Param. GPEC** (`/admin/gpec`, route `/api/gpec`) = hypothèses de l’année
  (jours ouvrés, congés, modulation, seuils des paliers, lignes capacitaires = volume annuel ou 12 mois +
  capacité/jour + lignes du Référentiel rattachées + quarts ouverts par palier, absentéisme subi forcé, motifs
  exclus, départs prévus) et le rapport **Projection des effectifs** (`/bilans/projection-effectifs`, garde
  `gpec`, carte du Cockpit masquée sans ce droit). Chaîne : volume ÷ (capacité × jours) = saturation → palier →
  quarts ouverts → besoin théorique = effectif du Référentiel (`poste_quart`) sur ces quarts → besoin réel =
  × 52 ÷ (52 − semaines d’absence) → + départs → déficit arrondi au supérieur POSTE PAR POSTE → à former
  (vivier interne, couplage sans double compte `affecterVivier`) / à recruter. **Dérivations** (décision
  utilisateur) : titulaire = `personne.poste_fixe_id`, niveau = matrice sur ce poste (référent = niveau max,
  « en cours de formation » = sous `niveau_min_requis`), vivier = personnes SANS poste fixe au niveau requis ;
  intérim (types `avec_agence`) exclu ; toutes catégories ; **PTNR** (`remplacable=false`) : coefficient 1, besoin réel = théorique (2026-11-25) ; postes `zone_attente` exclus. Absentéisme subi =
  absences non planifiées des 12 derniers mois par service (÷ effectif ÷ 5 = semaines). **Pas de date de
  naissance** : la retraite se saisit en départ prévu (`gpec_depart`, nominatif ou sans nom sur un poste,
  AUCUNE lecture sous RLS — service_role borné au site). Ligne du Référentiel non rattachée = organisation
  actuelle. Le besoin suit le palier ANNUEL ; les mois sont affichés pour information. Habilitations exigées
  non vérifiées (V1). Pas de plan d’action suivi : listes simples (recrutements, à former, départs) + Excel.
- **Affichage TV** (`src/app/affichage/`, droit `affichage`, compte requis depuis le 2026-11-03 :
  pages et server action `versionDonnees` gardées, site = celui du compte) : **seules** les personnes
  affectées au moins une fois sur un poste du service dans la fenêtre, quel que soit leur service à la fiche
  (2026-11-05, deux plannings possibles ; sans affectation = nulle part, SAUF absence à motif démasqué — Formation… — sans aucun poste de la fenêtre : planning du service de son poste fixe, à défaut de sa fiche, section du quart de son équipe, 2026-12-08) ; sections Matin / Après-midi / Nuit
  classées par `creneau`, une personne dans **chaque** section où elle est affectée ici (ligne = semaine entière) ;
  absence = « Absence » sans motif, sauf motif démasqué dans Param. RH (colonne « Motif masqué », `motif_absence.masque_affichage`, 0098) : libellé du motif + horaire de la pendule + commentaire ; **gras des horaires** (2026-12-11) = horaire différent de l'horaire le plus fréquent de la personne sur les jours affichés (`horaireDifferent`, `casesDifferentes` comme le PDF des agences), quelle que soit son origine, **ou** saisi à la pendule (toujours en gras) (pendule, à défaut `absence.commentaire` de la période) ;
  `?semaine=<lundi>` **Affichage par poste** (2026-12-04, `/affichage/par-poste`, section sous l'Affichage couloir de l'index) : vue Par poste imprimée, semaine de la date de référence, une feuille A4 paysage par service × quart (`attribuerRangees`), places tenues / besoin ; (ex-lien TV du Planning, 2026-11-27 ; depuis le 2026-12-04 la TV du Planning, toujours visible, ouvre l'index `/affichage?retour=<filtres>` : « ‹ Retour au Planning » rend ses filtres, `retour` suit impression et écran TV, `src/lib/retour-planning.ts`) = semaine entière, flèches S−1 / S+1 en `router.replace`, bouton « ‹ Planning » qui rend les filtres reçus dans `retour` (quart, équipe, vue…) ;
  plus aucune mention des nouveaux (étoile retirée le 2026-12-10) ; **semaine de la date de référence** (date du jour par défaut), lundi → vendredi + samedi / dimanche si l'ordo y a activé un quart (`jour_quart`, 2026-12-11 — les absences ne comptent plus ; `src/lib/affichage-semaine.ts`) — la fenêtre de Param. RH n'est plus lue ; impression A3 portrait, **une feuille par section**,
  toutes à l'échelle de la plus chargée (même police, mêmes colonnes, blanc en bas ; 2026-12-03, `FeuillesImpression`), numéro de semaine en gros en tête de page. **Mise à jour
  économe** (2026-10-14, `MiseAJourEconome`) : toutes les 5 min, la server action
  `versionDonnees` (`src/app/affichage/actions.ts`, dernier id d'`audit_log` du site) ;
  `router.refresh()` seulement si la version change, ou au changement de jour (≥ 3 h). L'ancien
  rechargement complet 24/7 coûtait ~5 800 appels/jour par écran.
- **Visites médicales** (`src/app/visites/`, droit `visites`) : deux écrans seulement,
  Suivi et Paramètres — pas de troisième (le « rapport » des retards par régime × visite due
  × professionnel est un panneau du Suivi, filtres dans l'URL). Visite : médecin et/ou
  infirmière, vu et prévu (0081) ; poste à risque : plusieurs motifs et attestations (0080). Le **régime** (`simple` / `adapte` / `renforce`)
  n'est jamais saisi : il est **calculé** (`src/lib/visites.ts`, pur et testé ;
  `visites-data.ts` pour les lectures) à partir des quarts de nuit, des postes tenus
  (titulaire **ou** N placements sur M semaines) et des habilitations détenues — le plus
  exigeant l'emporte, et l'écran dit toujours *pourquoi*. Les plafonds sont des **maxima**
  (`MAX_LEGAL`) : une valeur au-delà passe mais s'affiche en rouge ; une `prochaine_date`
  fixée par le médecin l'emporte si elle est plus proche. **ANCI** (attestation de non
  contre-indication) : un *usage* (`visite_anci_usage`, conduite / électrique) est **exigé**
  par un poste ou une habilitation et **délivré** par une visite — c'est ce qui distingue
  deux visites simples. Reprise : seuil en jours **calendaires** sur les motifs cochés.
  Intérim **exclu** (suivi par l'agence, R4625-8). Pas de date de naissance, donc pas de
  visite de mi-carrière. Paramétrage (`/admin/visites-param`, droit `visites_param`) :
  régimes, déclencheurs (quarts / postes / habilitations / motifs), catalogue, alertes —
  **séparé de Param. RH**, ce sont deux métiers.
- **Formation sur poste** (« Formation atelier », 0100, 2026-12-10, règles pures `src/lib/formation-poste.ts`) : pour un motif
  coché, la pendule du Planning propose le poste (`horaire_exception.poste_id`, posé par le serveur seulement les jours à motif
  « formation sur poste », sinon null). La personne apparaît dans la tuile du poste au Placement (pointillés, « form. », PDF
  « (formation) ») et sur sa ligne de l'Affichage par poste, **jamais comptée** ; sur l'Affichage TV, le nom du poste sous le motif
  (2026-12-11) ; au Planning, « → poste » centré en bas de la case (effectif, surnombre, ligne qui tourne). Quart :
  celui de son équipe s'il est dans le cycle du poste, sinon tous les quarts où le poste tourne.
- **Param. RH** (`/admin/motifs`, droit `motifs`) : motifs (code GT, planifié ou non, affiché sur le « PDF pour Affich. »,
  « Motif masqué » sur l'Affichage, 0098), agences, accueils des nouveaux (0096), nom du fichier Excel intérim (`parametre_rh`, 0093), types de contrat (`avec_agence`), case **« Formation sur poste »** (0100). La fenêtre d'affichage TV a été retirée le 2026-12-10 (table `parametre_affichage` restée en base, encore écrite à la création d'un site — sans effet). L'import des absences du logiciel RH a été **retiré**
  le 2026-11-05 (écran, route, règles ; la table `import_absence_personne` reste en base, inutilisée).
- **Journal** (`src/app/journal/`, droit `journal`, règles pures `src/lib/journal.ts`) : lu en
  service_role borné au site (la matrice décide, pas la RLS d'audit_log à rôles en dur) ;
  filtres dans l'URL, 100 lignes par page, Planning + Polyvalence masqués par défaut.
  **Auteur** : toute écriture service_role porte l'en-tête `x-polaris-auteur` (fetch des
  clients Supabase, `src/lib/journal-contexte.ts`) lu par `audit_trigger()` (0086).
  **Opérations de masse** (copie, pré-remplissage, réinitialisation, imports, absence) :
  `avecLotJournal()` → une ligne de synthèse `LOT`, détail à la demande. Conservation
  `site.journal_conservation_mois` (purge à l'ouverture) ; RGPD : anonymiser / supprimer
  une personne purge ses traces (`journal_purger_personne`). **Format compact** (0090) : une
  modification ne garde que les champs modifiés + le contexte (personne, jour, quart, poste,
  nom…) ; créations / suppressions sans colonnes techniques ; une écriture sans effet n'est
  plus journalisée. Noms des éléments résolus par dictionnaires du site (pas de liste d'ids).
- **Plateforme** (super_admin, `src/app/platform/`) : sites, impersonation, masquage par
  site (`site_module` : menus, `guide`, `quifaitquoi`, rapports `bilan:<slug>`). **Nom de l’application par site**
  (2026-11-10, 0095, `site.nom_application`, vide = « Polaris ») : onglet, en-tête, accueil, TV,
  guide et « Qui fait quoi ? » (`?app=` lu par un script de la page, `lienGuide(nom, page)`), pied des PDF des Synthèses — toujours via
  `getNomApplication()` (`nom-application-server.ts`, cache `NOM_APPLICATION_TAG`), jamais « Polaris »
  en dur dans une chaîne visible. « Polaris » reste le nom technique (dépôt, docs, cookies
  `polaris-*`, en-tête `x-polaris-auteur` lu par la base : ne pas renommer).

## Carte des fichiers (socle)
- `src/lib/` : `permissions`, `roles(-server)`, `current-user`, `current-site`,
  `supabase-server`, `par-requete`, `en-avance`, `fetch-all`, `refdata`, `site-modules`,
  `verifier-site`, `quarts`, `poste-quart`, `referentiel-validite`, `rotation`,
  `personne-statut`, `placement-helpers`, `habilitations`, `horaires`, `interim`, `week`,
  `calendrier`, `numeros-rotation`, `absences-periodes`, `erreurs`, `noms`, `parametres`,
  `filtres-session`, `bilans-rapports`, `*-data` (données des bilans), `visites`
  (règles pures), `visites-data` (lectures de l'écran Suivi), `visites-placement`
  (avertissement sans motif), `journal` (règles de l'écran Journal) et `journal-contexte`
  (en-têtes auteur / lot), `nuit-avant` (+ `-data`), `planning-recopie`, `ligne-couleurs`,
  `noms-comptes`, `personne-reflets` (reflets du contrat sur la fiche), `echeances-habilitations`
  (recalcul des échéances), `redirection` (`cheminInterne`), `service-couleurs` (pastels de service),
  `nom-fichier-interim` (nom de l'Excel intérim), `syntheses-export` (PDF / Excel des Synthèses, photo et
  comparaison des extractions), `habilitations-familles` (+ `-server`, sous-droits par famille),
  `mise-en-page-pdf` (grille, validation, cases des postes), `gpec` (+ `-data`, projection des effectifs).
- `src/components/` : `AppHeader`, `MainNav`, `icons`,
  `ModaleDeplacable`, `InfoBulle`, `usePersonGrid`, `persongrid.module.css`,
  `PastillesCouleur`, composants partagés listés plus haut.
- Guide utilisateur : `public/guide.html` ; « Qui fait quoi ? » : `public/qui-fait-quoi.html`
  (organisation du Bignon, masqué ailleurs). Liens dans `UserMenu`, **même onglet** (pas de
  `target="_blank"`, décision du 2026-11-13) ; chaque page a un bandeau « ← Retour à … ».

## Tests (Vitest)
Règles pures (`src/lib/*.test.ts`) + tests statiques de garde : `routes-gardees` (toute route
API a une garde, aucun rôle en dur), `routes-multi-site` (INSERT/UPSERT site-scopé avec
`site_id`), `refdata-cache` (`unstable_cache` avec argument `site`), `admin-client` et
`isolation-site` (en service_role, chaque lecture/écriture site-scopée bornée par
`.eq("site_id", …)`), `ecritures-verifiees` (erreurs d'écriture lues), `migrations-sql`
(délimiteurs `$$` des migrations, cf. L54), `cache-invalidation` (pas d'`updateTag` dans une
route API), tests interdisant
codes de quart en dur, `est_conducteur` et `equipe_quart_semaine`. `vitest.config.ts`
résout l'alias `@/`.
