# Leçons

Pièges déjà payés une fois. Les relire évite de les repayer.

## L1 — Valider la stack/hébergement AVANT de coder
Le cahier des charges imposait une stack (Docker/Postgres/Prisma, serveur local),
mais l'utilisateur a finalement choisi Supabase + Vercel. Beaucoup de code a été
écrit puis jeté.
**Règle** : en cadrage, confirmer explicitement stack ET hébergement avant tout
scaffolding. Une exigence « imposée » dans un cahier peut être renégociée par le client.

## L2 — PowerShell 5.1 : pas de guillemets `"` dans un message git inline
Un `git commit -m @'...'@` contenant des guillemets doubles a cassé le passage
d'arguments (mots interprétés comme pathspecs).
**Règle** : pour les messages multi-lignes, here-string `@'…'@` avec le `'@` final en
colonne 0, ou écrire le message dans un fichier et faire `git commit -F fichier`.

## L3 — Un `<select>` contrôlé (client) ne se soumet pas dans un `<form action={serverAction}>`
L'enregistrement de la rotation des équipes échouait silencieusement : la grille était un
composant client avec des `<select>` contrôlés à l'intérieur d'un `<form>` server-action
parent ; les valeurs n'étaient pas sérialisées de façon fiable.
**Règle** : pour une grille éditable, ne pas compter sur la sérialisation du formulaire —
poster explicitement l'état en JSON vers une route API (modèle : `/api/ordonnancement/semaine-type`
+ bouton « Enregistrer » côté client). NB : la rotation des équipes, qui illustrait ce piège,
n'utilise plus ce pattern depuis le passage aux références datées (selects non contrôlés rendus
côté serveur dans un `<form action={serverAction}>` — la sérialisation native fonctionne alors).

## L4 — `<input type="color">` fait planter le navigateur
Le sélecteur de couleur natif ouvre une boîte de dialogue OS qui gelait le navigateur.
**Règle** : proposer une palette de pastilles cliquables (`TeamColorPicker`), jamais le
picker natif.

## L5 — Droit « module » ≠ périmètre : le chef d'équipe ne doit jamais recevoir le client admin
En donnant `getAdminClient()` dès que le module était en `write`, le chef d'équipe a pu
éditer hors de son équipe (régression de périmètre).
**Règle** : `canWriteModule()` renvoie `false` pour `chef_equipe`. Écriture « complète »
→ `getAdminClient()` ; sinon `getServerClient()` et on laisse la RLS (`can_edit_personne`)
faire le tri.

## L6 — `personne_competence.date_expiration` est stockée, pas calculée
Une formation passée à 24 mois de validité continuait de s'afficher « à vie » : l'échéance
avait été figée (ou laissée nulle) au moment de la saisie et changer
`competence.duree_validite_mois` ne recalcule rien.
**Règle** : à l'affichage, retomber sur `addMonthsIso(date_obtention, duree_validite_mois)`
quand `date_expiration` est nulle (`src/lib/habilitations.ts`). Se méfier plus largement des
colonnes dérivées figées à l'écriture.

## L7 — Le build échoue sur le code mort
`next build` fait échouer les imports et variables inutilisés. En supprimant une section
d'écran, penser à retirer imports, types, requêtes et props devenus orphelins.

## L8 — PostgREST tronque silencieusement à 1000 lignes
Une modification de la matrice partait bien en base mais ne se réaffichait jamais : la
lecture de `matrice` (1276 lignes) renvoyait `data` de longueur 1000 et `error` à `null`.
Le réglage `db-max-rows` de Supabase plafonne **chaque** réponse, sans le signaler. Toutes
les lectures non paginées de `matrice` et `personne_competence` étaient donc fausses —
matrice, planning, habilitations et les cinq bilans.
Le piège est latent ailleurs : `placement` ne compte que 380 lignes tant que le planning
est vide, mais un mois rempli en produit ~7 000 (231 personnes x 31 jours). `ouverture_quart`
atteint déjà 764 lignes pour un seul mois.
**Règle** : dès qu'une table *peut* dépasser 1000 lignes, passer par `fetchAll()`
(`src/lib/fetch-all.ts`), qui pagine par tranches de 1000. La fabrique de requête doit
poser un `.order(...)` déterministe, sinon deux tranches peuvent se recouvrir. Attention
à la clé de tri : `matrice`, `personne_competence` et `placement` ont un `id`, mais
`ouverture_quart` et `jour_quart` n'en ont pas — il faut y trier sur la clé composite.

## L9 — `scrollbar-gutter: stable` ampute la course sur un axe `overflow: hidden`
Le panneau d'en-têtes de la matrice suit le `scrollLeft` de la liste. Il s'arrêtait
**15 px trop tôt** en fin de course, décalant les noms de poste d'une demi-colonne.
Chrome retranche la gouttière réservée de la zone défilable quand l'axe est en
`overflow: hidden` : `scrollWidth - clientWidth` annonce 331 px, mais `scrollLeft`
plafonne à 316.
**Règle** : sur un panneau dont un axe est masqué et l'autre asservi, utiliser
`overflow-y: scroll` (une vraie piste vide réserve la même largeur) plutôt que
`overflow-y: auto` + `scrollbar-gutter: stable`.

## L10 — La hauteur de ligne d'un tableau dépend de la ligne de base
À contenu identique (une pastille de 28 px), la matrice affichait des lignes de 44 px et
les habilitations de 41 px : la case de la matrice est un `<button>` (`inline-block`, donc
aligné sur la ligne de base, ce qui ajoute la place de la descendante), celle des
habilitations un `<span>` inerte.
**Règle** : pour deux grilles jumelles, fixer explicitement `height` sur la cellule et
`vertical-align: middle` sur son contenu, plutôt que de laisser la typographie décider.
Aujourd'hui : `--row-h: 32px`, `--cell: 28px` dans `persongrid.module.css`.

## L11 — Un `<button>` à fond clair rend son texte invisible
Sur l'écran Placement, les flèches de navigation du jour et les libellés des chips
d'absence étaient **invisibles** : le style global `button` (globals.css) impose
`color: var(--primary-text)` (blanc), et ces boutons ne redéfinissaient que `background: #fff`
→ blanc sur blanc.
**Règle** : tout bouton qui change son `background` pour une teinte claire doit **aussi**
poser un `color` explicite. Symptôme typique : « le bouton est là mais vide ».

## L12 — L'audit n'attribue rien quand on écrit via le service role
Le journal affichait « Système » pour les affectations du planning et la matrice, alors que
les motifs (server action) étaient bien à l'utilisateur. Cause : `audit_trigger` lit
`auth.uid()`, **null** avec `getAdminClient()` (service role, sans session JWT) — or les
écritures « complètes » passent justement par ce client (cf. L5).
**Règle** : ne pas compter sur `auth.uid()` dans un trigger pour du code qui bypasse la RLS.
Repli retenu (migration 0031) : le trigger prend `created_by` / `auteur_app_user_id` de la
ligne. Une table sans colonne d'auteur restera non attribuée.

## L13 — Next.js 16 : `revalidateTag` prend 2 arguments, `updateTag` est fait pour les server actions
`revalidateTag(tag)` ne compile plus (`Expected 2 arguments`) : la signature est
`revalidateTag(tag, profile)`. Depuis une server action, la bonne fonction est
`updateTag(tag)` (sémantique *read-your-own-writes*).
**Règle** : pour qu'un edit se reflète immédiatement dans un cache `unstable_cache`, tagger
le cache (`tags: [...]`) et appeler `updateTag(tag)` dans l'action — `revalidatePath` seul
n'invalide pas un `unstable_cache`.
**Corollaire** : après suppression d'une route API, `.next/dev/types/validator.ts` la
référence encore et fait échouer le build → `rm -rf .next` puis rebuild.

## L14 — JSX/SWC : l'espace après `</strong>` disparaît si le texte contient `&apos;`
Symptôme : « BOY Melvin**n'est** pas habilitée » — l'espace entre le gras et le texte
suivant a disparu, alors qu'il est bien présent dans le source.
**Cause** : SWC (Next.js) supprime les espaces de tête de chaque ligne d'un nœud texte
JSX multi-ligne, y compris la première, **quand ce nœud contient une entité HTML**
(`&apos;`, `&ge;`…). Sans entité, l'espace survit — d'où le caractère intermittent.
Deux formes touchées :
- `<strong>x</strong>\n   texte` (fermeture en fin de ligne) → toujours cassé ;
- `<strong>x</strong> texte\n   suite` → cassé **seulement** si le nœud a une entité.
⚠️ **Ne pas vérifier avec esbuild** : il garde l'espace dans les deux cas et innocente à
tort le code. La seule preuve est le build : `grep -rho '.\{0,10\}mon texte' .next/server`
— on doit y voir `," ","mon texte` et non `,"mon texte`.
**Règle** : dès qu'un texte suit une balise inline fermante, poser un `{" "}` explicite et
faire commencer le texte sans espace. C'est déjà le pattern du projet (cf. `/planning`).
Piège dormant : un texte correct aujourd'hui casse le jour où l'on y ajoute une apostrophe.

## L15 — Lien de récupération : `generateLink` renvoie un `action_link` inutilisable ici
Symptôme : le lien créé depuis `/admin/users` atterrissait sur `/login#access_token=…`,
sans ouvrir de session — donc impossible de définir son mot de passe.
**Deux causes cumulées**, toutes deux dues à `properties.action_link` :
1. il passe par `/auth/v1/verify` avec un `redirect_to` qui doit figurer dans la liste
   blanche « Redirect URLs » du projet ; absent, Supabase retombe **en silence** sur la
   Site URL (le fragment `#` survit aux redirections HTTP, d'où l'URL trompeuse) ;
2. il répond en **flux implicite** : jetons dans le fragment, qu'une route serveur ne voit
   jamais. `/auth/callback` attend un `?code=` (PKCE), **structurellement impossible** ici —
   le `code_verifier` PKCE naît dans le navigateur de qui lance la demande, or c'est
   l'admin qui génère le lien.
**Règle** : utiliser `properties.hashed_token` et fabriquer sa propre URL
`{base}/reset?token_hash=…` ; la page appelle `verifyOtp({ token_hash, type: "recovery" })`
puis nettoie l'URL. Aucune liste blanche à configurer, marche en local comme en ligne.
**Corollaire** : ne pas bâtir le lien sur l'origine de la requête — un admin sur
localhost fabriquerait des liens morts pour ses collègues. Cf. `baseApplication()` dans
`src/lib/password-link.ts` (NEXT_PUBLIC_SITE_URL > VERCEL_PROJECT_PRODUCTION_URL > origine).

## L16 — Impression : `zoom` refait la mise en page, `transform: scale()` non
Pour faire tenir une vue sur **une** page, aucune règle CSS ne sait « réduire jusqu'à ce
que ça rentre » : il faut mesurer puis mettre à l'échelle.
⚠️ `zoom` **relayoute** : la hauteur ne diminue pas proportionnellement. Mesuré sur le plan
de placement — 96 postes, 1377 px de haut, zoom 0,53 → encore **802 px**, soit deux pages.
`transform: scale()` ne change que le rendu : 1377 × 0,53 = 730 exactement.
Il faut alors **borner le conteneur à la hauteur d'une page** (`height` + `overflow:hidden`),
sinon l'impression réserve la hauteur non réduite et sort une feuille blanche.
**Astuce de lisibilité** : réduire à largeur fixe gaspille la page (à 53 %, la moitié de la
largeur reste blanche). Essayer plusieurs largeurs de feuille et garder le meilleur facteur
— une feuille plus large range le contenu sur moins de rangées. Même plan : 1600 px à 66 %
au lieu de 1060 px à 53 %. Cf. `ajusterFeuille()` dans `PlacementBoard`.
**Mesurer avant d'imprimer** suppose que l'élément soit rendu : le garder hors écran
(`position: fixed; left: -20000px`) plutôt que `display: none`, qui donne `scrollHeight = 0`.

## L17 — Anti-escalade ≠ anti-rétrogradation

En interdisant qu'on accorde plus qu'on n'a, on ferme la promotion. Mais on laisse
passer la **dégradation** : un délégué peut *retirer* un droit à l'admin, ce qui n'est
pas une escalade (il ne gagne rien) mais fait autant de dégâts, ramenant tout le monde
à son niveau. Bug remonté sur la matrice des droits : `/api/droits` vérifiait bien
« n'accorde pas plus que soi » et ratait cette voie. Vérifiée par le test
`REGRESSION : un délégué ne peut pas DÉGRADER l'admin` (`permissions.test.ts`).
**Règle** : quand un contrôle porte sur *ce qu'on donne*, il faut son symétrique sur
*ce qu'on retire à quelqu'un qui vous domine*. Formulation générique dans
`droitsCouvertsPar()` : « on ne touche pas à un rôle qui détient des droits qu'on n'a
pas soi-même ».

## L18 — Séquence delete + insert applicative : à passer en fonction SQL

Deux allers-retours HTTP entre un `delete` et son `insert` (rotation de semaine,
rematérialisation d'une absence) ne sont **pas atomiques** : un échec de la seconde
requête laisse la donnée détruite, souvent en silence. Une fonction PL/pgSQL appelée
en RPC s'exécute dans la transaction de l'appelant — tout ou rien. Choisir
`SECURITY INVOKER` (le défaut) préserve la RLS et le modèle d'autorisation. Cf.
migration `0037` : `set_rotation_reference`, `creer_absence`, `maj_absence`.
**Règle** : dès qu'un écran fait « on efface tout, puis on ré-écrit », suspect. Une
fonction SQL est presque toujours la bonne réponse.

## L19 — PostgREST rejette toute la requête si une colonne est absente

Sélectionner `col_qui_nexiste_pas` échoue l'appel **entier**, pas seulement le champ.
Une page qui ajoute une colonne nouvelle avant la migration s'affiche donc **vide**,
pas simplement privée de la colonne. Découvert lors de l'ajout de `date_depart_prevu` :
un repli temporaire a été écrit puis retiré quand j'ai constaté que la colonne existait
déjà. **Règle** : quand une migration est en attente, soit on l'exécute avant le
déploiement, soit la lecture prévoit un repli — jamais « on verra ». Bien vérifier
aussi qu'aucune colonne ne dérive en dehors des migrations (`grep -rw <col>
supabase/migrations/`) : lors de cette vérification, aucune n'a été trouvée sur
`personne`/`poste`/`placement`/`equipe`/`contrat_periode` — l'écart repéré avec
`date_depart_prevu` était donc un cas isolé, mais il valait la peine d'être contrôlé.

## L20 — Composant React défini dans un composant : perte de focus à chaque touche

Le champ Commentaire de la modale Absences devenait inutilisable : chaque touche
faisait perdre le focus. Cause : `LigneEdition` était défini **à l'intérieur** du
composant parent (`function LigneEdition() { ... }` puis `<LigneEdition />`). À
chaque re-render du parent, React voit une nouvelle référence de fonction, donc
un « type de composant différent » → il démonte tout l'arbre et le remonte, et
l'`<input>` perd son focus. Bug vécu **deux fois** (modale Personnel puis éditeur
Planning).
**Règle** : ne jamais définir un composant qui porte des `<input>` à l'intérieur
d'un autre. Deux solutions : extraire au TOP-LEVEL du module (voir `RowsEdit` dans
`AbsencesModal.tsx`), **ou** inliner le JSX directement (`{LigneEdition()}` au
lieu de `<LigneEdition />`) — ce dernier reste un simple appel de fonction pour
React, pas un élément.

## L21 — Popover en `position: absolute` rogné par `overflow: auto`

Les listes déroulantes des modales Absences (motif, personne, calendrier) étaient
tronquées à 2 lignes visibles et déclenchaient un ascenseur : elles étaient en
`position: absolute` dans la cellule, or la carte de la modale est en `overflow:
auto` — le débordement est rogné, exactement comme l'InfoBulle avait connu (L9
variante). Fermeture au moindre scroll par-dessus, y compris quand on essayait
de dérouler la liste.
**Règle** : dans une carte scrollable, un popover doit être en **`position: fixed`**,
coordonnées calculées au clic depuis le rect du bouton (`getBoundingClientRect`),
gauche bornée à `[8, vw - width - 8]`. Fermeture au scroll EXTÉRIEUR uniquement :
si `popRef.current.contains(e.target)`, on ignore — sinon impossible de faire
défiler une liste longue. Cf. `openPop` / `popStyle` dans `AbsencesModal.tsx`.

## L22 — Erreurs Supabase : `e instanceof Error` renvoie false

L'API `/api/personnel` répondait « Erreur » sec sur toute écriture ratée, sans
détail. Le catch faisait `e instanceof Error ? e.message : "Erreur"`. Or les
erreurs Supabase/PostgREST ne sont **pas** des instances de `Error` : ce sont
des objets plats `{ code, message, details, hint }`. Le test échoue toujours,
et le vrai message Postgres (« violates check constraint... ») disparaît.
**Règle** : `const err = e as { message?, details?, hint?, code? }` puis
`err?.message ?? (e instanceof Error ? e.message : "Erreur")` ; joindre
`details` et `hint` pour un message complet. Répliqué dans `messageErreur()`.

## L23 — CHECK enum figé : ajouter une valeur en table ne suffit pas

Ajouter « STAGIAIRE » dans la table `type_contrat` (Param. RH) faisait échouer
l'affectation avec « Erreur » silencieux. Cause : les migrations d'origine
(0002 personne, 0017 contrat_periode) posaient un `CHECK (type_contrat in
('CDI','CDD','INTERIM'))` qui refuse toute autre valeur. La table de référence
gouverne le menu déroulant, mais la colonne portait toujours l'ancien verrou.
**Règle** : dès qu'on transforme un enum en table de référence, **retirer le
CHECK** (migration 0041). La validation passe côté application (liste des
codes actifs). Un test d'inventaire éviterait la récidive : `grep -rn "check.*in (" supabase/migrations/`.

## L24 — `onChange` inline sur `<input>` dans un Server Component

La page `/admin/motifs` (server component) plantait au chargement : mon
`<input type="checkbox" onChange={...}>` inline pour toggler l'actif d'un type
de contrat était rejeté silencieusement par Next 16. Les handlers d'événement
ne peuvent vivre que dans un composant `"use client"`.
**Règle** : toute interaction sur un input passe par un composant client dédié
(cf. `ActifCheckbox`, generalisé pour accepter une PK sous un autre nom via
`keyName`). Le server component ne fait que la mise en page ; il passe le
server action en prop au client — Next.js sait le sérialiser.

## L26 — `useState(prop)` ne se met pas à jour aux changements de props

Bug ordonnancement (2026-08-20) : « j'initialise la semaine 40, je clique
Octobre, les tableaux apparaissent vides ». L'`OrdoMonthNav` fait un
`router.push()` (soft nav), le server component re-rend avec les nouvelles
props, MAIS le client `OrdoGrid` garde son `useState(jourQuartState)`
initialisé sur les props du **mois précédent** — `useState` ne relit son
initialValue **qu'au mount**, jamais quand les props changent. La grille
paraît vide car son état interne est celui d'un autre mois.
**Règle** : dès qu'un composant client dérive son état d'une prop qui peut
changer (URL param, filtre parent), poser un `key={valeur}` sur son
utilisation dans le parent — React démonte/remonte quand la clé change,
`useState` relit l'initialValue fraîche. Alternative : `useEffect` pour
resynchroniser, mais le `key` est plus honnête et le pattern est déjà en
place sur PlacementBoard (`key={atelier|jour|quart}`) et PlanningGrid.

## L27 — Router cache RSC : sans `router.refresh()`, un retour de menu montre l'état pré-mutation

Corollaire de L26. Bug de la même session : la navigation vers un autre
menu puis retour sur `/ordonnancement` montrait un écran vide, alors que
la base avait bien enregistré l'initialisation. Cause : `applyProfil()`
mettait à jour l'état local (checkboxes visibles immédiatement) mais
n'appelait jamais `router.refresh()`. Le router Next met la page en cache
RSC lors du départ **avec les props d'avant l'écriture** ; au retour, il
sert ce cache et `useState` s'initialise à nouveau vide.
**Règle** : toute mutation applicative (POST vers une route API,
`router.push`, etc.) qui doit se refléter au prochain rendu serveur du
même URL exige `router.refresh()` en fin de handler. Le pattern est déjà
en place dans PersonnelEditor / OrdoGrid désormais. Test naturel :
« je fais l'action, je navigue ailleurs, je reviens — c'est là ? ».

## L28 — Ne pas recycler un canal UI pour un sens différent

Bug planning (2026-08-20) : après la refonte cycle de vie, l'écran
affichait « TP » partout, y compris sur des personnes sans temps partiel.
Cause : j'avais recyclé le map `tpBlocked` pour marquer aussi les jours
« hors effectif » (avant arrivée, trou de contrat, après départ) — même
mécanisme de désactivation (case grisée, non-cliquable), pratique. MAIS le
rendu client, lui, interprète toujours `tpBlocked` comme « afficher le
badge TP violet » → toute case marquée hors-effectif recevait le label.
**Règle** : quand deux causes distinctes justifient le même comportement
technique (désactiver une cellule), garder **deux canaux distincts** de
bout en bout, même si le rendu commence identique. Renommer un canal
existant est un piège : l'UI garde en tête l'ancien sens. Ici : canal
`horsEffectif` séparé de `tpBlocked`, fond gris (pas violet), point
discret (pas « TP »), tooltip explicite. Le comportement (case bloquée)
converge côté UX ; le sens sémantique reste séparé.

## L29 — `getAdminClient()` (service_role) : trigger `set_site_id_from_context` tombe en fallback Lebignon

Continuation de L25. Chaque route API qui écrit via `getAdminClient()`
(service_role) sur une table site-locale doit passer `site_id`
explicitement dans la ligne insérée. Sinon le trigger
`set_site_id_from_context` (0043 ligne 583) essaie 3 fallbacks : (1)
`current_site_id()` — NULL car pas d'`auth.uid()` en service_role ; (2) GUC
`app.site_id` — NULL sauf si posé explicitement ; (3) hardcoded Lebignon.
Résultat : les écritures partent dans le site Lebignon quel que soit le
site de l'utilisateur qui a déclenché l'action. Sur un site ≠ Lebignon,
l'écran ne re-voit jamais ses propres écritures (RLS filtre sur son site).
Bug corrigé en 0044 pour les 3 fonctions SQL `creer_absence` / `maj_absence`
/ `set_rotation_reference` (paramètre `p_site`), corrigé en 2026-08-20
pour `/api/ordonnancement/reset-week` + `/api/ordonnancement/quart`
(rows portent `site_id: garde.profile.siteId` explicite, DELETE filtré
sur `site_id`).
**Règle** : ne pas se fier au trigger fallback. La règle a été **étendue aux lectures
et modifications** (2026-08-23, « Sujet 1 ») : dans tout fichier utilisant
`getAdminClient()`, chaque `.select`/`.update`/`.delete` sur une table site-scopée doit
être borné par `.eq("site_id", …)` — sinon, sous service_role, il agit sur la ligne de
n'importe quel site (même classe de faille que `userAdminGuard`). Verrouillé par
`src/lib/isolation-site.test.ts`, qui complète `routes-multi-site` (INSERT/UPSERT) et
`admin-client` (présence de site_id).

## L25 — Composite FKs incompatibles avec les embeds PostgREST

Chantier multi-site (2026-08-20) : la migration 0043 §G a posé des composite
FKs `(child.parent_id, site_id) → parent(id, site_id)` pour interdire à la
base tout mélange inter-sites. Effet immédiat : PostgREST ne trouvait plus la
relation « simple » que ses embeds implicites attendent
(`.select("id, ligne(id, nom)")`), et rejetait la requête avec
`Could not find a relationship between X and Y in the schema cache`.
La 0046 a restauré les FKs simples EN PLUS des composites — nouveau bug :
PostgREST voyait alors DEUX relations et refusait avec
`Could not embed because more than one relationship was found`. **Sans
throw** — Supabase JS retourne juste `data: null`, les pages s'affichent
vides sans erreur. Perdu ~2 h à diagnostiquer parce qu'aucune stack ne
remontait.
**Règle** :
- Ne pas mélanger composite FK et FK simple sur la même colonne. PostgREST
  ne sait pas trancher.
- Choix retenu (0047) : DROP les composite FKs, garder les FKs simples. La
  garantie « aucun mélange inter-sites » est portée par RLS
  (`site_id = current_site_id()`) + trigger `set_site_id_from_context` qui
  auto-remplit `site_id`. Ceinture (composite FK) enlevée, bretelles (RLS +
  trigger) suffisent en V1a.
- **Toujours** vérifier `error` sur un retour Supabase JS, même sur un
  `data ?? []` : un `data: null` avec `error: {...}` est silencieux à
  l'exécution. Pattern : `if (error) throw error;` en amont du `.map()`.
- Pour un jour remettre les composite FKs (V2 multi-sites), il faudra
  ajouter des hints explicites partout : `.select("ligne!ligne_atelier_id_fkey(...)")`.
  Documenté dans `tasks/multi-site.md §3.4`.

## L30 — Impersonation : le « site courant » n'est PAS le site du super_admin, et le header manque sur `/api/`

Incident 2026-08-23 (après application de 0055). Deux régressions en chaîne,
même racine : confondre « qui je suis » (`profile.siteId` = site d'origine) et
« quel site je regarde » (site impersonné).

1. **Boucle `/login ↔ /`** : 0055 a retiré `OR is_super_admin()` de la policy
   `app_user_select`. En impersonation, `current_site_id()` renvoie le site
   cible, donc via `getServerClient` (RLS) la propre ligne `app_user` du
   super_admin (rattachée à un AUTRE site) devient invisible →
   `getCurrentProfile()` null → la page redirige `/login`, le middleware voit un
   user connecté sur `/login` et redirige `/` → boucle infinie. **Fix** :
   `getCurrentProfile` lit sa ligne (clé `user_id`) en **`getAdminClient`**
   (service_role), découplée de la RLS site-scopée. Le profil de l'appelant ne
   doit jamais dépendre du site qu'il consulte.

2. **Écritures sur le mauvais site** : ~20 routes écrivent `site_id:
   profile.siteId`. En impersonation, `profile.siteId` valait le site d'origine
   du super_admin → compte et atelier créés sur Le Bignon depuis LVC. **Fix** :
   rendre `getCurrentProfile().siteId` conscient de l'impersonation, à la source,
   pour réparer les ~20 routes d'un coup. `getServerClient` et `getCurrentSite()`
   suivent.

⚠️ **Piège transverse** : le header `x-impersonate-site` est posé par le
middleware, or **le matcher du middleware exclut `/api/`** → sur une route API le
header est ABSENT. La seule source d'impersonation fiable partout est le
**cookie signé** (`getImpersonatedSiteId()`), pas le header
(`getImpersonatedSiteIdFromHeader()`). Depuis, `getCurrentProfile` et
`getServerClient` lisent le cookie.

**Règle** : pour toute opération site-scopée, « site courant » =
`getCurrentProfile().siteId` (ou `getCurrentSite()` qui en dérive), jamais une
valeur recalculée à partir du header ou d'un site codé en dur. C'est le pendant
applicatif exact de `current_site_id()` en SQL.

## L31 — Whitelist de patch : une clé non prévue est écartée EN SILENCE

Incident 2026-08-24. Désactiver un poste dans le Référentiel n'avait aucun effet :
le poste restait dans la Matrice de polyvalence (et partout où l'on filtre
`poste.actif`). La bascule cochait/décochait bien à l'écran (état local optimiste)
puis « revenait » au rechargement.

**Racine** : `togglePoste` (client) postait `update-poste { patch: { actif } }`,
mais la route `/api/referentiel` normalise chaque clé de patch via un **whitelist**
(`posteValue`) qui n'avait **pas** de `case "actif"` → `default → undefined` →
`if (v !== undefined) patch[k] = v` écartait la clé. Le `UPDATE poste` partait
sans `actif`, sans la moindre erreur (contrairement à L19 où une colonne absente
faisait *rejeter* toute la requête : ici c'est l'inverse, une clé en trop est
silencieusement *ignorée*). Le flag `actif` restait `true`, tous les écrans qui
filtrent `poste.actif` (18 pages : Matrice, Planning, Placement, Ordonnancement,
Bilans, TV…) continuaient de l'afficher.

**Aggravant** : `toggleAtelier` et `toggleLigne` passaient, eux, par l'op dédiée
`toggle` (qui gérait déjà l'entité `poste` + `site_id`). Seul `togglePoste` avait
divergé du motif en réutilisant `posteField`/`update-poste`.

**Fix** : réaligner `togglePoste` sur l'op `toggle` (`post("toggle", { entity:
"poste", id, actif })`), comme atelier et ligne. Une fois le flag réellement écrit,
le masquage marche partout — c'est un *soft-hide* (`actif=false`), aucune donnée
supprimée.

**Règle** : un whitelist de patch qui `return undefined` par défaut masque toute
faute de frappe/oubli de colonne. Quand une écriture « ne prend pas » sans erreur,
suspecter d'abord que la clé n'est pas dans le whitelist. Et une action booléenne
(activer/désactiver) a sa propre op — ne pas la faire transiter par la route
d'édition des champs texte/nombre.

## L32 — Regroupement par jours : deux périodes DÉCLARÉES distinctes se fondaient

Incident 2026-08-25. Deux arrêts maladie saisis séparément (01→10 puis 11→30 juillet)
s'affichaient comme UNE période 01→30 dans la modale Absences. Pire, la « réduction »
d'une de ces périodes était impossible.

**Racine** : `grouperAbsences` (`src/lib/absences-periodes.ts`) part des JOURS (401/421
jours d'absence n'ont pas de période déclarée) et fusionne les jours consécutifs de
même motif à ≤ 3 jours d'écart. Deux absences déclarées contiguës (écart 10→11 = 1 jour)
et de même motif tombaient dans la même période, dont l'`absence_id` passait à `null`
(hétérogène). Conséquence en cascade : la modale, voyant `absence_id` null, traitait
l'édition comme une **re-déclaration** (`creer_absence`) au lieu d'un `update`
(`maj_absence`). Réduire 01→30 en 01→20 créait une nouvelle absence 01→20 mais laissait
la **queue** (21→30) de l'autre absence en place → « impossible de réduire ».

**Fix** : ne jamais fusionner deux jours issus de deux `absence_id` **déclarés
différents** (frontière `!!j.absence_id && !!curDecl && j.absence_id !== curDecl`). Un
jour saisi au planning (`absence_id` null) continue de rejoindre la période voisine.
Chaque période déclarée garde ainsi son `absence_id` → reste éditable via `maj_absence`,
qui supprime puis réinsère la plage réduite proprement.

**Règle** : quand un regroupement d'affichage part des lignes-filles (jours) et non des
entités-mères (périodes déclarées), il doit préserver les **frontières d'entité** — sinon
il perd le détail ET casse l'édition, qui s'appuie sur l'identité de l'entité.

## L33 — `<input type="time">` trop étroit : valeur incomplète = valeur vide

Incident 2026-08-25. Dans le popover « horaire spécifique » du Planning (petite pendule),
l'heure de **fin** « ne s'enregistrait pas », l'heure de début oui — alors que le code
front, l'API et la colonne DB traitent les deux de façon strictement symétrique.

**Racine** : le popover `.exc-pop` faisait 168 px pour DEUX `<input type="time">` côte à
côte (≈ 95 px chacun requis en Chrome). Le second champ (fin) était rogné, ses minutes
inaccessibles. Or un `<input type="time">` dont l'heure est saisie mais **pas** les
minutes renvoie `""` — pas une valeur partielle. Donc `draft.fin` restait vide et
partait `null`. Symptôme trompeur : « la fin ne s'enregistre pas », qui pointe vers le
back alors que le coupable est la **largeur** du contrôle.

**Fix** : popover élargi à 220 px, deux colonnes `flex:1` étiquetées Début/Fin, inputs
en `width:100%`. Chaque champ dispose de la place pour HH:MM.

**Règle** : un `<input type="time">`/`date` doit avoir la largeur d'afficher son masque
complet ; rogné, il paraît fonctionner mais renvoie du vide. Un champ « qui ne sauve
pas » alors que le back est symétrique → suspecter la **saisissabilité** du widget avant
de fouiller l'API.

## L34 — PowerShell 5.1 `Set-Content -Encoding utf8` corrompt les fichiers UTF-8 (mojibake + BOM)

Incident 2026-08-25. Pour swapper deux lignes (`requireModule` → `requireRapportBilan`)
dans 9 pages de Bilans, un remplacement en masse via
`(Get-Content $p -Raw) -replace ... | Set-Content $p -Encoding utf8` a **corrompu tous les
accents** des fichiers (`é` → `Ã©`, `→` → `â†’`, `—` → `â€”`) et ajouté un **BOM** en tête.
Le `npm run build` est passé (le mojibake reste du TS syntaxiquement valide, dans des
chaînes/commentaires), donc le piège survit à la compilation et n'aurait été vu qu'à
l'affichage utilisateur — repéré ici à la relecture du `git diff`.

**Racine** : sous PowerShell 5.1, `Get-Content` lit un fichier UTF-8 en le **réinterprétant
selon l'encodage ANSI par défaut** (les octets multi-octets UTF-8 deviennent des caractères
Latin-1), puis `Set-Content -Encoding utf8` **ré-encode ce texte déjà faux** en UTF-8 —
double-encodage — et pose en plus le BOM que Chrome/Next affiche comme `ï»¿`.

**Fix** : restauration depuis HEAD (`git checkout HEAD -- <fichiers>`, après avoir confirmé
via `git diff HEAD` qu'aucune modif sémantique pré-existante ne serait perdue), puis
remplacement refait via un **script Node** (`fs.readFileSync(p,"utf8")` / `writeFileSync` —
UTF-8 par défaut, sans BOM).

**Règle** : pour éditer un fichier source (UTF-8) sous Windows, **ne jamais** passer par
`Get-Content`/`Set-Content`/`Out-File` de PowerShell 5.1 sur du texte accentué. Utiliser
l'outil **Edit** (préserve l'encodage) ou un **script Node**. Et comme le mojibake ne casse
pas le build, **toujours relire le `git diff`** d'un remplacement en masse avant de commit.

## L35 — Une grille cliente initialisée par `useState(props)` ignore `router.refresh()`

**Symptôme** : après le bouton « Pré-remplir postes fixes » (écriture serveur en masse dans
`placement`), le message de succès s'affiche mais **le tableau du planning ne bouge pas** ;
il faut un **F5** pour voir les nouvelles cases.

**Racine** : `PlanningGrid` porte l'état des cellules dans `const [vals] = useState(initial)`.
Un `useState(x)` ne lit `x` **qu'au montage** : il ignore les rendus suivants. La grille est
ré-montée **uniquement** via sa `key` (qui n'inclut que les filtres : équipe/atelier/quart/
semaine). Un `router.refresh()` ré-exécute bien le Server Component et renvoie un `initial`
frais, mais **la `key` ne change pas** → React réutilise l'instance → `vals` reste **périmé**.
Le F5 marche parce qu'il **remonte tout**.

**Fix retenu** (action de masse ponctuelle) : après succès, `window.location.reload()` — on
affiche d'abord le message, puis recharge (`setTimeout(reload, 650)`). Simple et infaillible.

**Alternatives** (non retenues ici) : (a) un `useEffect` qui resynchronise `vals` depuis
`initial` — mais la grille évite volontairement ce sync pour ne pas écraser les éditions
optimistes en attente ; (b) glisser un *nonce* dans la `key` de la grille pour forcer le
remontage. Les deux sont plus intrusifs qu'un reload pour un bouton occasionnel.

**Règle** : quand une écriture serveur doit se refléter dans un composant client dont l'état
vient de `useState(props)`, `router.refresh()` **ne suffit pas**. Soit remonter le composant
(changer sa `key`), soit recharger la page, soit resynchroniser explicitement l'état.

## L36 — Impression PDF : trois causes distinctes de « première page blanche »

**Symptôme** : sur `/bilans/syntheses`, une page blanche à l'impression — au départ sur les
« PDF agence », puis persistante sur le calendrier des absences.

**Trois racines, à ne pas confondre** (toutes dans le bloc `@media print` de `globals.css`) :

1. **Saut de page posé avant un frère `display:none`.** La règle
   `.agence-print + .agence-print { break-before: page }` fait un saut avant chaque agence
   sauf la première. Le bouton « PDF agence » masque les autres en `display:none` — mais
   **elles restent dans le DOM**, donc le combinateur `+` matche toujours et pose un saut
   **avant** la seule agence visible dès qu'elle n'est pas la première → page blanche en tête.
   *Fix* : ne cibler que des frères réellement visibles —
   `.agence-print:not(.print-hidden) + .agence-print:not(.print-hidden)`.

2. **`position: sticky` résiduel dans un tableau imprimé.** Bug Chrome connu : un `thead`/`td`
   figé (colonne de noms `sticky left:0`) fait insérer une page blanche. Le figement ne sert
   qu'au **défilement écran**. *Fix* : `th[style*="sticky"], td[style*="sticky"] { position:
   static !important }` en impression (le `!important` d'une feuille bat le style inline).

3. **`break-inside: avoid` sur un tableau plus haut qu'une page.** Les `.card`/`.report-section`
   des rapports Cockpit sont en `break-inside: avoid` (une carte = un bloc, un rapport = une
   page). Un **grand tableau** (calendrier des absences, ~30 lignes suffisent) dépasse une
   page : Chrome, ne pouvant pas le garder d'un bloc, le **rejette entièrement** sur la page 2
   → la page 1 ne garde que le titre (perçue comme blanche). *Fix* : classe `print-flow` sur
   la section, remettant `break-inside: auto` → scission naturelle, en-tête répété via
   `thead { display: table-header-group }` (défaut).

**Règle** : un rapport imprimable a deux régimes. Contenu **borné** (KPI, petits tableaux) →
`break-inside: avoid`, tient sur une page. Contenu **potentiellement long** (grille de N
personnes) → doit pouvoir **se scinder** ; ne jamais lui laisser `avoid`, et neutraliser tout
`sticky`. Et un saut de page relatif (`+`, `~`, `:not(:first)`) doit tenir compte des frères
masqués par `display:none`, qui restent dans l'arbre.

## L37 — La règle `button` GLOBALE (`margin-top: 18px`) casse l'alignement d'un `<button>` non resetté

**Symptôme** : dans le bandeau du Planning, les 3 icônes (📌/🕐/🤒) refusaient de s'aligner
sur les lignes de filtres (Année/Quart, Mois/Atelier, Semaine/Équipe). Après plusieurs
essais d'alignement (flex, grille, `space-between`), nav ↔ filtres finissaient alignés mais
la colonne de boutons restait **décalée ~15 px vers le bas**, de façon quasi constante.

**Racine** : `globals.css` porte une règle **de type** `button { margin-top: 18px; padding:
10px; width: 100%; … }` (pensée pour les gros boutons de formulaire). Elle est neutralisée
partout où on s'y attend — `.seg { margin: 0 }` (segments de filtre) — et n'atteint pas les
liens (`<a class="navlink">`, cas de 🕐/🤒). **Mais** le bouton 📌 (Pré-remplir) était un vrai
`<button>` **sans reset** : il héritait de `margin-top: 18px`, ce qui gonflait sa rangée et,
par cascade en colonne flex, **poussait toute la colonne** vers le bas.

**Diagnostic** : mesuré au pixel (centres de rangées) — nav & filtres à 93/133/173, boutons
à 109/147/187 (+14 à +16). Avec `margin: 0` sur le `<button>` → 291/331/371 pour les trois,
alignés au pixel.

**Fix / règle** : tout `<button>` icône hors formulaire doit poser `margin: 0` explicitement
(les `<a>` et `.seg` n'ont pas le souci). Piège transverse : un désalignement « constant »
d'une colonne de boutons face à des segments trahit presque toujours cette marge globale, pas
la stratégie de layout.

## L38 — Aligner N colonnes indépendantes = imposer une hauteur de rangée COMMUNE

**Contexte** : le bandeau du Planning a 3 colonnes indépendantes (nav `PlanningNav` /
filtres `QuartSelector`+`AtelierFilter`+`PlanningFilters` / boutons), chacune une colonne
flex de `.filterrow`. Des colonnes flex séparées calculent **leurs propres** hauteurs de
rangée : l'alignement inter-colonnes n'est jamais garanti, il « marche par hasard » tant que
les contenus font la même hauteur, et casse au moindre écart (gap différent, bouton d'une
autre taille, grille étirée par `align-items: stretch` + `align-content` qui fait *grandir*
les rangées).

**Solution déterministe retenue** : une règle scoppée `.planning-top .filterrow { min-height:
32px }` force **toutes** les rangées des 3 colonnes à la même hauteur (min-height ≥ hauteur
des segments **et** ≥ hauteur des boutons 30 px → toutes à 32) ; avec le **même `gap`** (2 px)
dans les 3 colonnes et un alignement en haut (`align-items: flex-start`), la ligne N de chaque
colonne tombe au même Y. « Espace entre les lignes » = ce `gap` (levier direct, sans toucher
la hauteur des rangées). Ne PAS descendre `min-height` sous la hauteur des segments : sinon
les rangées de filtres grandiraient (contenu) pendant que les rangées de boutons resteraient
à `min-height` → re-décalage. Éviter les grilles étirées : `align-self: flex-start` /
`align-content: start` si grille il y a.

## L39 — `weekDays()` ne pose PAS `firstOfWeek` : blocs-semaine non découpés

**Contexte** : refonte Ordonnancement en fenêtre de 15 jours. La page construisait les jours
par `[...weekDays(start), ...weekDays(start+7), ...weekDays(start+14).slice(0,1)]`, puis calculait
les blocs-semaine (pour le n° de semaine en en-tête) via une boucle
`if (d.firstOfWeek || blocs.length===0) { nouveau bloc } else { span++ }`.

**Symptôme** : **le même numéro de semaine s'étalait sur toute la fenêtre** (« S36 » sur 15 j).
`isoWeekNumber` était pourtant correct (vérifié, y compris à la bascule d'année). Le bug : la
fabrique `weekDays()` (`src/lib/week.ts`) renvoie `{ iso, nom, num }` **sans** `firstOfWeek` —
et un diagnostic hâtif qui *réplique* `weekDays` en posant `firstOfWeek:i===0` masque le bug
(lire la VRAIE source, pas une ré-implémentation). Résultat : tous les `d.firstOfWeek` valent
`undefined` → seul le tout premier jour crée un bloc → **un unique bloc de 15 jours** → un seul
n° de semaine.

**Solution** : marquer `firstOfWeek` après coup dans la page, sur les vrais lundis :
`.map((d) => ({ ...d, firstOfWeek: dowMon(d.iso) === 0 }))`. Les blocs se redécoupent en
[7, 7, 1] et chaque semaine reçoit son numéro. Leçon générale : **ne pas présumer qu'un helper
partagé remplit un champ optionnel** (`firstOfWeek?`) — le vérifier dans sa source.
## L40 — Une date JS invalide (année hors plage) plante tout le rendu client à `toISOString()`

Incident 2026-09-15. La modale Cycle de vie du Personnel plantait à l'ouverture pour une
personne (BICHARA) — écran « This page couldn't load ». Cause : son unique contrat intérim
portait `date_fin = "262026-08-30"`, une faute de frappe sur l'année (262026 au lieu de
2026, un « 26 » en trop).

**Chaîne du bug** : `<input type="date">` accepte des années à plus de 4 chiffres (la spec
HTML va jusqu'à l'an 275760) ; le `onChange` enregistrait immédiatement ; ni le client ni
l'API ne validaient la plage ; le type `date` de Postgres accepte l'année aberrante → la
valeur était stockée telle quelle. Elle n'explosait qu'au rendu : `new Date("262026-08-30")`
→ `Invalid Date`, puis `decale()`/`fmtLendemain()` appelaient `.toISOString()` →
**`RangeError: Invalid time value`** levé PENDANT le rendu du composant client → tout
l'écran tombe. Symptôme trompeur : « ça plante juste pour cette personne » pointe vers un
bug de logique, alors que le coupable est **une seule cellule de donnée** hors plage.

**Solution (défense en profondeur)** :
1. **Rendu** : `decale()`/`ecart()` (CycleDeVieModal) testent `Number.isNaN(d.getTime())` et
   renvoient l'entrée telle quelle plutôt que de faire tomber l'écran. Une seule ligne de
   donnée pourrie ne doit JAMAIS crasher tout le composant.
2. **API** : `dateContratOuNull()` (`/api/personnel`, ops periode-create/update) rejette
   toute date hors `AAAA-MM-JJ` ou hors plage 1900-2200 → null. La mine ne peut plus être
   écrite.
3. **Saisie** : `min="1900-01-01" max="2200-12-31"` sur les champs date de PeriodesEditor.

**Règle générale** : toute valeur qui finira dans `new Date(...).toISOString()` (ou
`toLocaleDateString`, etc.) doit être validée à l'écriture OU le point de sérialisation doit
être gardé contre `Invalid Date`. Postgres `date` accepte des années jusqu'à 5874897 : ce
n'est pas lui qui vous protégera.

## L41 — Un loader `refdata` partagé qui oublie une colonne casse SILENCIEUSEMENT tous ses lecteurs

**Symptôme (2026-09-15)** : sur l'affichage TV, l'éclatement Matin / Après-midi mettait
**tout le monde au matin**. Aucune erreur, aucune exception.

**Cause** : `getQuartsC()` (`src/lib/refdata.ts`) sélectionnait `code, libelle, ordre` —
**sans `creneau`**. Les consommateurs qui typaient les quarts avec `creneau?: string | null`
recevaient donc `creneau === undefined` partout. Le classeur matin/aprem de la TV (qui lit
`quart.creneau`) ne matchait JAMAIS → chaque personne tombait sur le repli « matin ». Le
calcul du TP (`creneauDe`, planning) était exposé au même trou. Le champ étant **optionnel**
dans le type, TypeScript ne signalait rien : un `undefined` silencieux, pas une erreur.

**Solution** : ajouter `creneau` au `select` du loader partagé. Un seul point de correction
répare TOUS les lecteurs (TV, TP). La colonne existe depuis 0057 ; c'est le loader qui la
laissait tomber.

**Règle générale** : un loader `refdata` mutualisé est un contrat. Si un écran a besoin
d'une colonne, elle doit être dans le `select` du loader — et le **type de retour ne doit
pas la rendre optionnelle** si elle est toujours présente en base, sinon un oubli de `select`
devient un `undefined` muet au lieu d'une erreur de compilation. Vérifier le `select` d'un
loader partagé AVANT de soupçonner la logique métier d'un consommateur.

## L42 — Mise à l'échelle « pour tenir sur une page » : viser une hauteur PLUS COURTE que la feuille

**Symptôme (2026-09-15)** : les PDF du Placement (« PDF » et « PDF CE ») rognaient la
**dernière ligne** des plans denses, malgré `ajusterFeuille()` qui met le contenu à l'échelle
pour tenir dans la hauteur imprimable. Augmenter la marge de la feuille (680 → 650) n'a pas
suffi.

**Cause** : `ajusterFeuille()` mesure `scrollHeight` en **media screen**, puis calcule un
`scale` garantissant `hauteur ≤ cible`. Mais le rendu **imprimé** est systématiquement un
peu plus haut que la mesure écran (métriques de police, arrondis) : le contenu mis à l'échelle
sur la hauteur EXACTE de la feuille (`.printSheet` en `overflow:hidden`) débordait donc de
quelques pixels à l'impression → dernière ligne coupée. Tant que la cible d'échelle = la
hauteur de la feuille, il n'y a **aucune marge** pour absorber cet écart.

**Solution** : **découpler** la cible d'échelle de la hauteur de la feuille. La feuille reste
à 650 px (zone de page), mais le contenu vise `PAGE_H = 600` → ~50 px de marge INTERNE. Le
débordement d'impression tient dans cette marge, la feuille ne rogne plus.

**Règle générale** : quand on met un contenu à l'échelle pour tenir sur une page avec un
cadre en `overflow:hidden`, la cible de hauteur doit être **strictement plus petite** que le
cadre. Ne jamais « aligner » les deux pour « remplir la page » : la mesure écran n'est pas la
hauteur imprimée, et un cadre au ras coupera toujours quelque chose. (Un commentaire dans
`PlacementBoard.tsx` et `placement.module.css` interdit désormais ce ré-alignement.)

## L43 — Contenu qui peut dépasser une page : FLUX multi-pages plutôt que mise à l'échelle

**Contexte (2026-09-15)** : le PDF de l'affichage TV (`AffichageBarre`) écrasait tout le
planning d'un service sur **une** page A3 mise à l'échelle (`transform: scale()` mesuré) ;
sur les services denses ou une fenêtre de plusieurs semaines, la police devenait minuscule et
la dernière ligne se coupait quand même.

**Solution** : dès que le contenu **peut légitimement occuper plusieurs feuilles**, ne pas
le mettre à l'échelle — le laisser **couler**. Cadre en `width/height:auto; overflow:visible`,
contenu `transform:none; width:auto`, tableau `width:100%` (les **colonnes s'ajustent à la
largeur** de la feuille), puis pagination naturelle : `tr { break-inside: avoid }` (aucune
rangée coupée), `thead { display: table-header-group }` (en-tête répété en haut de chaque
page), `section { break-inside: auto }` (une section peut se scinder).

**Quand choisir quoi** :
- **L42 (scale-to-fit)** quand le rendu DOIT tenir sur **une seule** page (ex. feuille de
  Placement A4, une page A3 par service dans `/affichage/impression`).
- **L43 (flux multi-pages)** quand plusieurs pages sont acceptables et qu'on veut garder une
  **police lisible** + des rangées entières (ex. PDF de l'écran TV `AffichageBarre`).

## L44 — Une fonctionnalité « invisible » : compter la mauvaise unité

**Symptôme (2026-09-16)** : demande « afficher les noms sur 2-3 colonnes, 10 lignes max par
poste » au Placement. Première version livrée, `npm run build`/tests OK, déployée — et
l'utilisateur : « je ne vois pas l'affichage avec 10 lignes max ». Aucune erreur, aucun crash.

**Racine** : le nombre de colonnes se calculait sur `numerosDe(po).length` (les **numéros de
rotation**), pas sur les **occupants**. Or beaucoup de postes ont peu/pas de numéros : leurs
personnes s'affichaient en pastilles qui s'enroulent dans **une seule case**, jamais comptées
comme « lignes ». Le seuil (>10) n'était donc jamais franchi → toujours une colonne. Le
libellé « les **noms** » désignait pourtant les occupants, pas les numéros.

**Fix** : chaque occupant (même sans numéro) devient une **rangée** à part entière, et le
nombre de colonnes dérive du **total des rangées** (numéros + occupants), 10 max par colonne
(plafond 3). `nCols = min(3, ceil(nbRangs / 10))`, posé en `--cols` sur `.poste` ; CSS
`columns: var(--cols)`.

**Règle** : quand une mise en page « par lignes » ne se déclenche pas, vérifier que le
**compteur qui pilote le seuil compte bien l'unité visible par l'utilisateur** (ici : les
noms), pas une unité voisine (les numéros de rotation). Un build vert ne prouve pas que la
condition d'affichage se déclenche jamais — se méfier des features dont le déclencheur est un
seuil : les tester sur une donnée qui **dépasse** le seuil, pas seulement à la compilation.

## L45 — Le `code` d'un quart peut ne plus coller à son `libellé` : lire `creneau`, jamais le code

**Symptôme (2026-09-22)** : à La Vraie Croix, le Planning s'ouvrait par défaut sur le quart
« Jour » au lieu de « Matin » ; « Assez de compétences ? » affichait **deux colonnes « M »** ;
les horaires TP par demi-journée étaient inversés matin ↔ après-midi. À Le Bignon, tout allait
bien.

**Racine** : le `code` d'un quart est **dérivé du libellé à sa création** (`slugifyQuart`) puis
**figé** — c'est une clé primaire `(code, site_id)` référencée par ~10 FK, donc impossible à
changer. Quand un site **renomme le libellé** d'un quart après coup, le code **ne suit pas**.
À La Vraie Croix les libellés ont dérivé : code `matin` = libellé **« Jour »** (creneau null),
code `apres_midi` = **« Matin »** (creneau matin), code `journee` = **« Après-midi »** (creneau
aprem). Tout code qui testait `quart.code === "matin"` / `=== "journee"` / `=== "nuit"` visait
donc le mauvais quart. Fooled : `quartParDefaut` (`code === "matin"`), `labelQuart`
(`code === "journee/nuit"` + repli `code[0]`), `horaireTp` (`quart === "matin"/"apres_midi"`
pour la demi-journée TP), et un `creneauDe` de la TV. Les libellés ET les `creneau` restent,
eux, cohérents entre eux — seul le `code` a divergé, donc le site fonctionne partout où la
logique lit `creneau`.

**Fix** : ne JAMAIS déduire la sémantique d'un quart de son `code`. Lire la colonne **`creneau`**
(matin/aprem/null), l'**`ordre`**, ou le **`libellé`**. `quartParDefaut` prend le quart de
`creneau === "matin"` (repli : code `matin`, puis 1ᵉʳ par ordre) ; `labelQuart` s'appuie sur
`creneau` puis l'initiale du **libellé** ; `horaireTp` reçoit le `creneau` du quart résolu ;
le `creneauDe` de la TV lit `quart.creneau`. Test `quarts.test.ts` verrouillant le cas.

**Règle** : le **code** d'un quart est un identifiant technique **immuable**, pas sa sémantique.
La sémantique vit dans `creneau` (demi-journée), `ordre` (défaut/journée) et `libellé`
(affichage). Un `=== "matin"` sur un `code` de quart est un bug en puissance dès qu'un site
renomme ses quarts ; sur une **valeur de `creneau`** (`c === "matin" || c === "aprem"`), c'est
correct. Même piège de fond que « est_conducteur déprécié » : ne pas se fier à une colonne dont
la source de vérité a bougé.

## L46 — Un module neuf démarre vide : aucune alerte transverse allumée par défaut

**Contexte** (Visites médicales, 2026-09-28) : le module calcule pour chacun une échéance de
visite. Tant que l'historique n'est pas repris, **tout le monde** est « en retard » ou « sans
attestation ». Le premier jet allumait par défaut l'avertissement du Placement sur les
contraintes d'affectation : inoffensif tant qu'aucune contrainte n'existe, mais le réglage
suivant (ANCI, aptitude) aurait fait clignoter chaque placement le jour même — et un
avertissement qui sonne partout est un avertissement que plus personne ne lit.

**Règle** : une alerte qui **sort** d'un module (vers un autre écran, un autre rôle) part
**éteinte**, et l'utilisateur l'allume quand les données sont là. Écrire le défaut dans le
code (`PARAMETRES_DEFAUT`), le **tester** (« aucun avertissement actif par défaut »), et le
dire à l'écran (bandeau expliquant pourquoi c'est éteint). Effet de bord utile : sans cas
actif, la route de placement s'arrête sur la lecture des réglages, zéro requête en plus.

**Corollaire** : quand une règle compare une date de visite à une date de déclenchement,
se demander si le déclencheur peut être **postérieur** à la dernière visite (habilitation à
risque obtenue après la VIP). Sans `renforceDepuis`, un cariste fraîchement formé ressortait
« à jour » pour quatre ans — alors que l'examen d'aptitude est dû avant l'affectation.

## L47 — React Compiler : même un compteur de boucle `d++` dans une fonction imbriquée le fait renoncer

**Contexte** (vue « Par poste » du Planning, 2026-10-07) : le composant était marqué
`"use memo"`, le build passait, mais aucune `memo_cache_sentinel` n'apparaissait dans le code
de la vue : le compilateur avait renoncé **en silence**. Cause : des boucles
`for (let d = …; d++)` dans des fonctions **déclarées dans le composant** (handler async,
calcul en IIFE). Le compilateur refuse tout `UpdateExpression` (`++` / `--`) dans une lambda —
pas seulement sur une variable capturée de l'extérieur, aussi sur le compteur local.

**Règle** : dans un composant compilé, écrire `d += 1` (affectation, acceptée). Pour savoir
POURQUOI il renonce, ne pas deviner : passer le fichier au plugin avec un `logger`
(`babel-plugin-react-compiler` + `next/dist/compiled/babel/core.js` +
`plugin-syntax-typescript`, `compilationMode: "annotation"`, `logEvent` → `CompileError`
avec la ligne fautive, `CompileSuccess` sinon). Vérifier ensuite la sentinelle dans le chunk.

## L48 — Réagir à un statut CALCULÉ : s'accrocher à la mise à jour du cache, pas à la saisie

**Contexte** (titulaires des personnes parties, 0078) : `personne.statut` dépend de la date
du jour. Une fin de contrat saisie à l'avance ne fait pas passer la personne `PARTI` ; c'est
`rafraichir_statuts_personnes()`, appelée au chargement de `/personnel`, qui la bascule le
lendemain. Un trigger sur `contrat_periode` aurait donc raté la plupart des départs.

**Règle** : un effet de bord lié au statut (libérer le poste fixe) se branche **sur la mise à
jour du statut lui-même** — `before update of statut on personne`, condition
`new.statut = 'PARTI' and old.statut is distinct from 'PARTI'` — ce qui couvre tous les
chemins (contrats, import, rafraîchissement). Le rattrapage de la migration rafraîchit
d'abord les statuts, puis corrige les données existantes.

## L49 — Une garde à l'écriture ne corrige pas ce qui a été écrit avant que le verdict change

**Contexte** (pré-affectation et départ prévu, 2026-10-08) : le pré-remplissage refusait bien
tout jour qu'aucun contrat ne couvre. Pourtant une personne avait encore deux affectations
après sa fin de contrat : elles avaient été posées le 28/09, la date de fin saisie le 29/09.
La règle était juste ; c'est la donnée qui avait changé **après** l'écriture.

**Règle** : quand une donnée de référence change le verdict d'une garde (fin de contrat,
fermeture de ligne, habilitation retirée), traiter **aussi** l'existant au moment où cette
donnée est saisie : lister ce qui ne passerait plus la garde et proposer de le retirer, sur
confirmation (même schéma que la fermeture d'un quart, 409 `{ conflit, affectes }`).
Avant de « corriger » une règle signalée comme fausse, vérifier en base la chronologie
(`created_at` des lignes contre `updated_at` de la donnée de référence).

## L50 — Impression de plusieurs blocs : pas d'échelle commune dictée par le plus dense

**Contexte** (Affichage, impression des services cochés) : chaque service était mesuré, puis
TOUS recevaient le même `scale()` = celui qui faisait tenir le plus haut sur une page. Un
seul service dense suffisait à rétrécir toutes les feuilles bien en deçà de leur largeur.

**Règle** : pour des tableaux, préférer le flux du navigateur — `width: 100%`, pagination
naturelle (`thead { display: table-header-group }`, `tr { break-inside: avoid }`) et un
saut de page par bloc. La mise à l'échelle mesurée (`ajusterFeuille`) reste réservée à ce qui
DOIT tenir sur une feuille (plan de Placement), et se calcule bloc par bloc.

**Révisé le 2026-12-03 (décision utilisateur)** : à l'intérieur d'UN service, les feuilles
Matin / Après-midi / Nuit partagent désormais la même échelle (la plus petite des échelles
optimales, police plafonnée à 12 pt) — même police, mêmes colonnes, blanc en bas de la feuille
la moins chargée. Entre services, la règle ci-dessus tient toujours : chaque service a la sienne.

## L51 — Ne jamais enchaîner un commit derrière `vitest | grep`
**Contexte** : 2026-10-09, `npx vitest run | grep -E "Tests|failed" && git commit … && git push`.
Deux tests de garde échouaient (admin-client / isolation-site), mais le `grep` trouvait le
mot « failed » et sortait en succès : le commit fautif est parti en production.
**Règle** : lancer tests et build en lisant leur **code de sortie** (sortie redirigée vers un
fichier, puis `echo $?`) et ne committer que si les deux valent 0. Les gardes statiques sont
**par fichier** : un fichier qui appelle `getAdminClient()` doit mentionner `site_id` ;
une lecture service_role d'appoint (noms de comptes…) va dans un helper de `src/lib/`
borné au site (ex. `noms-comptes.ts`).

## L52 — Orientation d'impression choisie au moment du clic
**Contexte** : PDF du Placement en portrait OU paysage selon le plan (2026-10-09).
`@page { size }` ne se modifie pas en JS ; un `@page` nommé (`plcA3P`, `plcA4P`) est
activé par une classe posée sur `<body>` (`page: plcA4P`) juste avant `window.print()`,
puis retirée. On **mesure** le contenu dans les deux orientations (même cible de hauteur
plus courte que la feuille, cf. L42) et on garde la plus grande échelle ; le portrait ne
l'emporte qu'au-delà de 5 % de gain pour éviter de basculer pour rien. Ceinture et
bretelles : poser aussi la page nommée sur la feuille elle-même (`[data-orient]`), Chrome
ne propageant pas toujours `page` depuis `<body>`. À vérifier à l'aperçu : si le
navigateur ignore la page nommée, la feuille portrait sort réduite dans un coin.

## L53 — En-têtes inclinés dans une grille à `th` collants : incliner la colonne, pas seulement le texte
**Contexte** : intitulés obliques dans la Matrice (essai du 2026-10-13, validé). Première version :
seul le libellé tournait (`rotate(-45deg)`), les cases restaient droites — jugé
**illisible** par l'utilisateur (impossible de relier un nom à sa colonne).
**Règle** : prolonger chaque colonne par une bande `skewX(-45deg)` (origine bas gauche) qui
porte fond, séparateur et libellé ; les bandes se juxtaposent sans se chevaucher.
Piège d'empilement : chaque `th` `position: sticky` + `z-index` est un contexte
d'empilement peint dans l'ordre du DOM — le fond du `th` suivant recouvre ce qui déborde
du précédent. Rendre le `th` transparent et mettre le fond sur la bande. Les éléments
au-dessus (noms de ligne) se décalent de la hauteur de la rangée inclinée, et une colonne
de marge en bout de tableau évite que les derniers libellés soient rognés.

## L54 — Une migration « appliquée » se vérifie en base, pas dans la doc
**Contexte** : 2026-10-14, import d'absences : `journal_clore_lot` introuvable. La 0086,
notée appliquée depuis le 2026-10-09, n'était jamais passée : quatre corps de fonction
délimités par `$` au lieu de `$$` dès le commit, et le SQL Editor rejette tout le script.
Les appels côté application étant « best effort » (try/catch muet), rien ne l'a signalé.
**Règle** : après une migration, sonder un de ses objets (colonne, fonction) en lecture
avant de la déclarer appliquée. Le test `migrations-sql.test.ts` refuse désormais un
délimiteur réduit à `$` et un nombre impair de `$$`. (0086 corrigée et appliquée le
2026-10-14, objets vérifiés en base.)

## L55 — `String.replace(a, b)` interprète les `$` de la chaîne de remplacement
**Contexte** : 2026-10-14, mise à jour de CLAUDE.md et todo.md par un script Node
(`s.replace(ancien, nouveau)`) dont le texte inséré parlait des délimiteurs `` `$` `` et
`` `$$` `` : `` $` `` a recopié tout le début du fichier au milieu de la ligne, `$$` est
devenu `$`. Commit poussé abîmé, réparé au commit suivant.
**Règle** : pour éditer un fichier par script, passer une **fonction** de remplacement
(`s.replace(a, () => b)`) ou couper / recoller (`split` + `join`) ; ou utiliser l'outil Edit.
Relire le diff (`git diff --stat` : un +37 pour une ligne modifiée doit alerter) avant de
committer.

## L56 — `updateTag` dans une route API : l'écriture passe, l'écran affiche une erreur
**Contexte** : 2026-10-14, analyse de la consommation Supabase. `/api/referentiel`
appelait `updateTag(ATELIERS_TAG)` après avoir créé, renommé ou (dés)activé un service.
Next 16 réserve `updateTag` aux Server Actions : dans une route il LÈVE (E872), APRÈS
l'écriture — réponse 500 pour une modification enregistrée.
**Règle** : en route API, `revalidateTag(TAG, { expire: 0 })` (expiration immédiate) ;
`updateTag` seulement dans un fichier `"use server"`. Test `cache-invalidation`.
Corollaire pour tout cache inter-requêtes (`unstable_cache`) : une lecture en échec doit
LEVER dans la fonction cachée, sinon l'échec est mémorisé jusqu'à l'expiration.

## L57 — Un appel « best effort » change de type le jour où sa migration passe
**Contexte** : 2026-10-14, Journal hors service (« number 0 is not iterable ») juste après
l'application de la 0086. La page lançait `journal_purger` dans le même `Promise.all`
que les dictionnaires de noms, en DERNIÈRE position : son résultat tombait dans
`...dicos`. Tant que la fonction n'existait pas, `data` valait `null` (→ `[]`) ; une fois
créée, elle renvoie un nombre et `for (… of 0)` plante. Bug présent depuis le 9 octobre,
invisible tant que la migration n'était pas passée (cf. L54).
**Règle** : dans un `Promise.all` destructuré avec un reste (`...xs`), tout ce qui n'est
pas homogène au reste prend une place FIXE avant lui. Et un code écrit pour une
migration se teste avec la migration appliquée — sinon son chemin nominal n'a jamais
tourné.

## L58 — Une liste d'ids dans l'URL se paie à chaque appel… et dans les journaux
**Contexte** : 2026-10-14, quota Supabase « Log Ingestion » (1 Go/mois en gratuit) aux 3/4 à
mi-mois. Supabase journalise CHAQUE appel avec son URL complète : un `.in("personne_id",
[326 ids])` pèse ~13 Ko, répété à chaque tranche de `fetchAll` (qui en lançait 9 dès 1 000
lignes) ; s'y ajoutaient le profil et les droits relus à chaque requête (~40 % des appels).
**Règle** : borner par `site_id` / `statut` côté base et trier en mémoire avec un `Set` ;
mettre en cache (tag invalidé à l'écriture) ce qui change rarement ; ne garder une liste
d'ids que si elle est courte. Pour diagnostiquer : export CSV des journaux, regrouper les
appels par rafale (= un affichage d'écran) et compter tables et listes.

## L59 — Un `<input type="date">` enregistré au changement passe par des dates transitoires
**Contexte** : 2026-10-19, validation du retrait des affectations hors contrat au Cycle de
vie. Les dates de contrat s'enregistrent à chaque `onChange` : taper 19/10 sur 09/10 écrit
d'abord 01/10, et une année en cours de frappe (0002…) arrive comme une date valide (rejetée
en `null` côté API, donc « contrat ouvert » le temps d'une frappe).
**Règle** : ne jamais déclencher d'effet de bord sur le changement d'un champ date (retrait,
recalcul coûteux, alerte). Réagir à la **sortie du champ** (`onBlur`) après avoir attendu les
enregistrements en vol (`PeriodesEditor.onSaisieTerminee`), et faire attendre la fermeture de
la modale si une vérification est en cours.

## L60 — Un séparateur qui sert aussi dans les valeurs finit par couper les libellés
**Contexte** : 2026-10-19, `poste.numero_rotation`. L'espace séparait les places au même titre
que la virgule : « Aide palettisation » devenait deux places, et l'utilisateur abrégeait
(« AideP ») sans comprendre pourquoi, en plus de la limite de 20 caractères.
**Règle** : un champ « liste de libellés » ne sépare que par `,` / `;`. Avant de changer un
séparateur, vérifier en base qu'aucune saisie n'en dépend (ici aucune) et garder un repli
étroit pour l'ancien usage (nombres seuls séparés par des espaces). Montrer le découpage
réel à la saisie (info-bulle du Référentiel).

## L61 — Une valeur dérivée stockée doit être recalculée quand sa source change
**Contexte** : 2026-11-04, import du suivi des formations. `personne_competence.date_expiration`
est stockée à la saisie (obtention + `duree_validite_mois`) ; passer les EPI de 24 à 36 mois
dans Param. Habilitation ne touchait que les saisies futures : les échéances existantes
gardaient l'ancienne durée, et l'utilisateur a cru à une « règle en dur ».
**Règle** : toute colonne stockée calculée depuis un paramètre se recalcule à l'écriture du
paramètre (ici `recalculerEcheances`, en un lot du Journal), sur les deux écrans qui
l'écrivent. Avant d'expliquer un écart par « la règle de calcul », vérifier si la valeur a
été figée par une saisie ou un import antérieur.

## L62 — Après une écriture hors de la route habituelle, resynchroniser les reflets
**Contexte** : 2026-11-04, fusion de deux fiches (une en CDI, une en intérim). Les contrats
avaient bien migré, mais la fiche gardée affichait « Intérimaire » : `personne.type_contrat`,
`agence_interim`, `date_debut` / `date_fin` sont des **reflets** de `contrat_periode`,
recalculés par `/api/personnel` (`syncPersonneFromPeriodes`) — pas par un trigger, et pas
par la fusion.
**Règle** : toute écriture de `contrat_periode` / `tp_periode` hors de `/api/personnel`
appelle les helpers de `src/lib/personne-reflets.ts`. Seul `statut` est maintenu par trigger ;
les autres reflets dépendent du code.

## L63 — Une redirection de refus ne doit pas viser la page refusée
**Contexte** : 2026-11-03, écran TV avec un compte n'ayant que le droit `affichage`.
`requireModule` renvoyait tout refus vers `/planning` ; pour un compte sans Planning, la page
de repli refusait à son tour… vers elle-même (boucle de redirection).
**Règle** : la cible de repli d'une garde doit être accessible à tout compte connecté, ou
différente de la page gardée (`planning` refusé → `/`). Tester un rôle « minimal » (un seul
droit) à chaque nouvelle garde.

## L64 — Un script de données s'authentifie avec le compte Polaris, pas l'identité git
**Contexte** : 2026-11-04, script d'import (scratchpad). Il cherchait l'auteur du Journal par
l'adresse git (`jf.gautreau@gmail.com`) : « compte auteur introuvable ». Le compte Polaris de
l'utilisateur est une autre adresse.
**Règle** : un script hors dépôt vérifie TOUS ses prérequis (auteur, site, formations, plan
attendu) **avant** la première écriture et s'arrête sans rien écrire au moindre écart ;
l'auteur se lit dans `app_user` du site, jamais déduit de l'identité git.

## L65 — Une colonne lue par jointure PostgREST doit exister : `personne.date_arrivee` n'existe plus
2026-11-05 : l'affichage TV lisait `personne:personne_id(…, date_arrivee)` pour signaler les
nouveaux. La colonne a été supprimée en 0050 (l'arrivée = plus ancien `contrat_periode.date_debut`) :
PostgREST a refusé TOUTE la requête des placements, `fetchAll` a levé, et chaque écran TV / page
d'impression est tombé en 500 (« This page couldn't load »). Ni `tsc` ni le build ne le voient :
le type passé à `.returns<>()` est déclaratif.
**Règle** : avant d'ajouter une colonne à un `select`, vérifier qu'elle existe encore
(`grep` des migrations : `add column` ET `drop column`) ; un signal secondaire (« nouveau »)
se lit à part, avec repli, pour ne jamais faire tomber la lecture principale.

## L66 — Un `\d` écrit par heredoc ou `sed` perd sa barre oblique, en silence
**Contexte** : 2026-11-27, `?semaine` de l'écran TV. La validation `/^\d{4}-\d{2}-\d{2}$/`,
écrite par un script en ligne, est arrivée dans le fichier sous la forme `/^d{4}-d{2}-d{2}$/` :
expression valide, qui ne reconnaît plus aucune date → paramètre ignoré, le jour J restait en
tête. Ni `tsc` ni le build ne le voient. La même faute dormait dans trois routes
(`/api/absence`, `/api/placement/copy`, `/reset-week`).
**Règle** : une expression régulière s'écrit avec l'outil Edit, ou par un script FICHIER en
`String.raw` — jamais dans un heredoc non protégé, `node -e` ou `sed`. Après coup :
`grep -rn "/^d{" src` doit rester vide.

## L67 — `useRouter()` rend une COPIE du routeur : la surcharger ne garde rien
**Contexte** : 2026-11-27, Planning. Affectation posée ou retirée sur Matin, passage par
Après-midi, retour sur Matin → l'ancienne version. Le cache de navigation
(`experimental.staleTimes.dynamic = 30`) ressortait la page d'avant la saisie ; le garde-fou
`GardeCacheNavigation` surchargeait `router.push` / `router.replace`, mais depuis Next 16
`useRouter()` rend à chaque composant un nouvel objet mémoïsé : seul l'exemplaire du garde-fou
était modifié, les filtres (`router.push`) passaient à côté. Premier « correctif » (retirer la
limite de 30 s du garde-fou) sans effet : il réglait un code qui ne s'exécutait plus.
**Règle** : (1) ne jamais surcharger un objet rendu par un hook de bibliothèque — lire sa
source dans `node_modules/next/dist` avant de s'appuyer dessus ; (2) pas de cache de navigation
côté navigateur sans invalidation à l'écriture : `staleTimes` et le garde-fou sont retirés,
chaque navigation relit la page ; (3) devant un symptôme « périmé puis juste après F5 »,
vérifier que le garde-fou s'exécute réellement avant d'en changer les réglages.

## L68 — Nouvelle version de Next : le build local échoue faute de SWC WASM
**Contexte** : 2026-12-07, montée Next 16.4.6 → 16.5.0. Sur ce poste (Windows ARM), une
stratégie Windows (Application Control) bloque `@next/swc-win32-arm64-msvc` : Next se replie sur
`@next/swc-wasm-nodejs`, qu'il télécharge une fois par version dans `%LOCALAPPDATA%\next-swc`.
Le téléchargement a échoué (`spawn npm ENOENT` depuis Git Bash) et a laissé un dossier VIDE
`node_modules/next/wasm/@next/swc-wasm-nodejs`, que Next prend ensuite pour « déjà téléchargé » :
« Failed to load SWC binary for win32/arm64 », même depuis PowerShell. Rien de cassé dans le code,
Vercel non concerné.
**Règle** : après une montée de Next, dans `%LOCALAPPDATA%\next-swc` :
`npm pack @next/swc-wasm-nodejs@<version>`, renommer `next-swc-wasm-nodejs-<v>.tgz` en
`swc-wasm-nodejs-<v>.tgz`, supprimer `node_modules/next/wasm`, relancer le build. Ne jamais
contourner le blocage Windows lui-même.

## L69 — Un message d'état en `position: absolute` disparaît sous les en-têtes figés
**Contexte** : 2026-12-10, Planning. « Pour la coupure de 11 h, il n'y a pas de message
d'erreur » : le serveur renvoyait bien un 422 expliqué et l'écran appelait `annoncer()`, mais le
texte était posé en absolu, sans z-index ni fond, dans la carte d'en-tête — sous les en-têtes
sticky de la grille (z-index 20-25, fond opaque). Même sort pour « Enregistré » / « Échec ».
**Règle** : un compte rendu d'écriture (succès, refus) s'affiche dans une couche FIXE au-dessus
de tout (bandeau bas d'écran, z-index ≥ 100, fond opaque) ou dans la modale ouverte — jamais
dans un conteneur qu'une grille à en-têtes figés peut recouvrir. Devant un « refus silencieux »,
vérifier d'abord la réponse réseau : si le message existe, le problème est d'affichage.

## L70 — Compléter une fiche avant de supprimer son doublon : collision d'unicité
**Contexte** : 2026-12-10, fusion de fiches → « Cette valeur existe déjà ». `fusionner_personnes`
recopiait le matricule du doublon sur la fiche gardée puis supprimait le doublon : pendant
l'instant où les deux portaient le même matricule, l'index `(site_id, matricule)` refusait, et
toute la transaction était annulée.
**Règle** : dans une fusion, les colonnes sous contrainte d'unicité ne se copient qu'APRÈS la
suppression (ou le vidage) de la ligne qui les porte. Lister les index uniques de la table avant
d'écrire un « compléter les champs vides ».

## L71 — `break-inside: avoid` sur une grande carte = page blanche à l'impression
**Contexte** : 2026-12-11, impression des Absences : première page vide. La carte qui entoure le
tableau portait `break-inside: avoid` (règle globale `.card`) : plus haute qu'une page, le
navigateur la renvoyait entière en page 2.
**Règle** : un écran qui imprime un long tableau pose `print-flow` sur sa racine (neutralise
`break-inside` et `sticky`). Une orientation propre à un écran passe par une page nommée
(`@page nom`) posée sur `<body>` le temps de l'impression (classe ajoutée au clic, retirée à
`afterprint`) — `page:` sur un élément intérieur ne change pas la première feuille.
