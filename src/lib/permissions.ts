import { unstable_cache } from "next/cache";
import { parRequete } from "@/lib/par-requete";
import { redirect } from "next/navigation";
import { getServerClient } from "@/lib/supabase-server";
import { getCurrentProfile } from "@/lib/current-user";
import { ROLES, type Role } from "@/lib/roles";
import { estCleFamille, peutActualiser } from "@/lib/habilitations-familles";

export type Niveau = "none" | "read" | "write";

// Modules de l'application. `admin: true` = page de gestion (menu visible si
// droit d'ecriture) ; sinon module operationnel (menu visible des la lecture).
// `menu: false` = droit sans entrée de menu propre (il agit dans l’écran d’un
// autre module).
export const MODULES: { key: string; label: string; href: string; admin: boolean; menu?: boolean }[] = [
  { key: "personnel", label: "Personnel", href: "/personnel", admin: false },
  { key: "matrice", label: "Matrice", href: "/matrice", admin: false },
  { key: "habilitations", label: "Habilitations", href: "/habilitations", admin: false },
  { key: "planning", label: "Planning", href: "/planning", admin: false },
  // Absences : droit a part entiere (l'action « declarer une absence » etait
  // auparavant empruntee au module `planning`, alors qu'elle est proposee depuis
  // DEUX ecrans — Personnel et le bouton 🤒 du Planning). Ecran operationnel
  // (admin: false), sa tuile apparait des la lecture ; l'ecran /absences-specifiques
  // en est la page. L'ecriture reste soumise au perimetre RLS pour le chef d'equipe.
  { key: "absences", label: "Absences", href: "/absences-specifiques", admin: false },
  { key: "placement", label: "Placement", href: "/placement", admin: false },
  // Visites médicales : suivi des DATES et des TYPES de visites, jamais d'info
  // médicale. Réservé aux RH par défaut (aucun autre rôle n'en reçoit le droit) ;
  // le paramétrage des déclencheurs a sa propre clé pour rester ouvrable sans
  // donner accès au dossier des personnes.
  { key: "visites", label: "Visites méd.", href: "/visites", admin: false },
  { key: "ordonnancement", label: "Ordonnancement", href: "/ordonnancement", admin: false },
  // Objectif opérateurs (0103) : ligne de l’Ordonnancement saisie par la
  // production (nombre d’opérateurs par service × jour × quart). Droit dédié,
  // accordé à personne par défaut ; il s’ajoute à l’Ordonnancement en LECTURE.
  { key: "objectif_operateurs", label: "Objectif opérateurs", href: "/ordonnancement", admin: false, menu: false },
  { key: "bilans", label: "Bilans", href: "/bilans", admin: false },
  { key: "journal", label: "Journal", href: "/journal", admin: false },
  { key: "affichage", label: "Affichage", href: "/affichage", admin: false },
  { key: "referentiel", label: "Référentiel", href: "/admin/referentiel", admin: true },
  { key: "equipes", label: "Équipes", href: "/admin/equipes", admin: true },
  { key: "competences", label: "Compétences", href: "/admin/competences", admin: true },
  { key: "habilitations_param", label: "Param. Habilitation", href: "/admin/habilitations-param", admin: true },
  // Cle `motifs` conservee : elle est stockee dans role_permission, la renommer
  // reinitialiserait les droits deja accordes. Seul le libelle a change, l'ecran
  // couvrant desormais les motifs d'absence ET les agences d'interim.
  { key: "motifs", label: "Param. RH", href: "/admin/motifs", admin: true },
  { key: "visites_param", label: "Param. Visites", href: "/admin/visites-param", admin: true },
  { key: "horaires", label: "Horaires", href: "/admin/horaires", admin: true },
  // Mise en page des PDF du Placement (0094) : droit dédié, accordé à personne
  // par défaut (l’admin l’a par la matrice).
  { key: "placement_pdf", label: "Mise en page PDF", href: "/admin/mise-en-page-pdf", admin: true },
  // GPEC (0097) : hypothèses de la projection des effectifs (volumes, capacités,
  // départs prévus — nominatifs) ET lecture du rapport « Projection des
  // effectifs » de Bilans. Droit dédié, accordé à personne par défaut.
  { key: "gpec", label: "Param. GPEC", href: "/admin/gpec", admin: true },
  { key: "utilisateurs", label: "Utilisateurs", href: "/admin/users", admin: true },
  { key: "rgpd", label: "RGPD", href: "/admin/rgpd", admin: true },
];

export const MODULE_KEYS = MODULES.map((m) => m.key);
export type Perms = Record<string, Niveau>;

const NONE: Perms = Object.fromEntries(MODULE_KEYS.map((k) => [k, "none"]));

// Droits par defaut (utilises tant qu'aucune ligne ne les surcharge en base).
export function defaultsFor(role: string): Perms {
  if (role === "admin") return Object.fromEntries(MODULE_KEYS.map((k) => [k, "write"]));
  const p: Perms = { ...NONE };
  const set = (o: Partial<Perms>) => Object.assign(p, o);
  switch (role) {
    case "chef_equipe":
      // Placement suit Planning : c'est le meme travail par une autre saisie.
      // Absences : ecriture, mais cantonnee a son equipe par la RLS (comme matrice/planning).
      set({ personnel: "read", bilans: "read", matrice: "write", habilitations: "write", planning: "write", placement: "write", absences: "write" });
      break;
    case "ordo":
      set({ personnel: "read", matrice: "read", habilitations: "read", planning: "read", bilans: "read", ordonnancement: "write", absences: "read" });
      break;
    case "rh":
      // Visites médicales : le module est à eux, paramétrage compris — ce sont
      // les RH qui règlent les déclencheurs (quarts de nuit, postes à risque,
      // habilitations, motifs d'absence) sans passer par un administrateur.
      set({ personnel: "read", matrice: "read", habilitations: "read", planning: "read", bilans: "read", absences: "read", visites: "write", visites_param: "write" });
      break;
    case "codir":
      set({ personnel: "read", matrice: "read", habilitations: "read", planning: "read", ordonnancement: "read", bilans: "read", journal: "read", absences: "read" });
      break;
    case "planning":
      set({ personnel: "read", matrice: "read", habilitations: "read", planning: "read", ordonnancement: "read", bilans: "read", absences: "read" });
      break;
  }
  return p;
}

export function canRead(p: Perms, mod: string): boolean {
  return p[mod] === "read" || p[mod] === "write";
}
export function canWrite(p: Perms, mod: string): boolean {
  return p[mod] === "write";
}

// Ordre des niveaux, pour comparer deux profils de droits.
export const RANG: Record<Niveau, number> = { none: 0, read: 1, write: 2 };

// Vrai si les droits de `role` sont ENTIEREMENT couverts par ceux de `appelant` :
// nulle part `role` ne detient plus que lui.
//
// C'est la regle « on ne donne pas ce qu'on n'a pas », et c'est la MATRICE qui la
// calcule — aucun nom de role n'est ecrit ici. Un titulaire du droit
// « utilisateurs: write » ne peut donc pas se fabriquer un compte plus puissant
// que lui puis s'y connecter (le lien de mot de passe est affiche en clair), ni
// retrograder un compte qui le domine. Si la matrice accorde un jour tous les
// modules a un role, ce role pourra promouvoir admin : c'est cohérent, il aura
// deja tous les droits.
export async function droitsCouvertsPar(role: string, appelant: string): Promise<boolean> {
  if (role === appelant) return true;
  const [cible, moi] = await Promise.all([getPermissions(role), getPermissions(appelant)]);
  return MODULE_KEYS.every((m) => RANG[cible[m] ?? "none"] <= RANG[moi[m] ?? "none"]);
}

// Le rôle « tout-puissant » : celui à qui `defaultsFor` accorde l'écriture sur
// TOUS les modules. Il vaut `admin` aujourd'hui, mais il est **déduit** de la
// matrice, pas écrit en dur — si la liste des rôles change, la règle suit.
//
// Ses droits ne sont modifiables par personne : c'est le socle sur lequel repose
// la possibilité de réparer tout le reste. Le laisser modifiable, c'est offrir à
// un délégué `utilisateurs: write` le moyen de déclasser l'administration.
export const ROLE_TOUT_PUISSANT: string | undefined = ROLES.find((r) =>
  MODULE_KEYS.every((m) => defaultsFor(r)[m] === "write")
);

// Un rôle est-il modifiable dans la matrice des droits par `appelant` ?
//
// Deux verrous, aucun nom de rôle littéral :
//  - **anti-verrou** : on ne touche pas à SON PROPRE rôle. Sinon on se retire
//    `utilisateurs` et plus personne ne rouvre l'écran.
//  - **protection du rôle tout-puissant** : la colonne de l'admin reste visible,
//    affichant ses droits réels, mais grisée — pour tout le monde, lui compris.
//
// Ce que ces verrous ne couvrent PAS, volontairement : un délégué peut abaisser
// les droits d'un rôle intermédiaire. Ce n'est pas une escalade (il ne gagne
// rien), c'est une nuisance — désormais tracée au journal (migration 0036).
// Interdire aussi cela reviendrait à n'autoriser que les rôles strictement plus
// faibles que soi, et comme les rôles ne sont pas ordonnés entre eux, la matrice
// deviendrait entièrement grisée pour tout autre qu'un admin.
export async function roleModifiablePar(role: string, appelant: string): Promise<boolean> {
  if (role === appelant) return false;
  if (role === ROLE_TOUT_PUISSANT) return false;
  return true;
}

// Décision complète d'un changement de droit (rôle × module → niveau), pour
// /api/droits. Rendue ici plutôt que dans la route : c'est la règle de sécurité,
// elle doit être testable sans passer par HTTP.
export async function verifierChangementDroit(
  appelant: string,
  role: string,
  module: string,
  niveau: Niveau
): Promise<{ ok: true } | { ok: false; status: 400 | 403; error: string }> {
  if (role === appelant) {
    return { ok: false, status: 400, error: "Vous ne pouvez pas modifier les droits de votre propre rôle." };
  }
  if (role === ROLE_TOUT_PUISSANT) {
    return { ok: false, status: 403, error: "L'administrateur conserve tous les droits." };
  }
  const miens = await getPermissions(appelant);
  // Sous-droit d'une famille d'habilitation (habfam:…) : le plafond est ce que
  // l'appelant peut lui-même actualiser dans cette famille.
  const plafond: Niveau = estCleFamille(module)
    ? canWrite(miens, "habilitations") && !(await getFamillesRefusees(appelant)).has(module) ? "write" : "none"
    : miens[module] ?? "none";
  if (RANG[niveau] > RANG[plafond]) {
    return { ok: false, status: 403, error: "Vous ne pouvez pas accorder un droit que vous n'avez pas vous-même." };
  }
  return { ok: true };
}

// Écriture "complète" d'un module (édite tout le monde / global) selon la matrice
// des droits -> client admin dans les API. Le CHEF D'ÉQUIPE en est exclu : il
// garde uniquement son périmètre (édition de SON équipe via la RLS
// can_edit_personne), même si le module est en "write".
export async function canWriteModule(role: string, mod: string): Promise<boolean> {
  if (role === "chef_equipe") return false;
  return canWrite(await getPermissions(role), mod);
}

// Écriture « complète » des données de placement (bypass RLS dans les API).
// La table `placement` est alimentée par DEUX écrans — Planning et Placement —
// qui ont chacun leur droit : l'un ou l'autre suffit. Sans ce « ou », activer
// Placement seul donnerait un écran où aucune saisie ne s'enregistre, et retirer
// Placement casserait la saisie du Planning.
export async function canWritePlacementData(role: string): Promise<boolean> {
  return (await canWriteModule(role, "planning")) || (await canWriteModule(role, "placement"));
}

// Droits effectifs d'un role = defauts surchargés par la table role_permission.
// `parRequete` : dedupe la requete role_permission par role sur toute la requete
// HTTP — routes API comprises (cf. src/lib/par-requete.ts).
//
// MULTI-SITE : depuis 0053, role_permission.site_id est NOT NULL. La RLS filtre
// déjà par site_id = current_site_id(), mais on ajoute `.eq('site_id', siteId)`
// explicite (défense en profondeur + planner Postgres qui touche l'index composite).
//
// CACHE (2026-10-14) : les surcharges d'un rôle sont gardées entre les requêtes
// (elles étaient relues à chaque page et à chaque appel d'API, ~10 % des journaux
// Supabase). Invalidation immédiate par PERMISSIONS_TAG dans /api/droits et à la
// création d'un site ; `revalidate` = filet pour une modification hors appli.
// Lecture service_role (pas de cookies dans un cache) bornée par site_id + role.
// Une erreur LÈVE (rien n'est mis en cache) et l'appelant retombe sur les défauts.
export const PERMISSIONS_TAG = "socle-permissions";
const lireSurcharges = unstable_cache(
  async (site: string, role: string): Promise<{ module: string; niveau: Niveau }[]> => {
    const { getAdminClient } = await import("@/lib/supabase-server");
    const { data, error } = await getAdminClient()
      .from("role_permission")
      .select("module, niveau")
      .eq("role", role)
      .eq("site_id", site)
      .returns<{ module: string; niveau: Niveau }[]>();
    if (error) throw new Error(error.message);
    return data ?? [];
  },
  ["socle-permissions"],
  { revalidate: 300, tags: [PERMISSIONS_TAG] }
);

export const getPermissions = parRequete(async function getPermissions(role: string): Promise<Perms> {
  const p = defaultsFor(role);
  try {
    const { getCurrentSite } = await import("@/lib/current-site");
    const site = await getCurrentSite();
    for (const r of await lireSurcharges(site.id, role)) if (r.module in p) p[r.module] = r.niveau;
  } catch {
    // table absente ou erreur : on garde les defauts
  }
  return p;
});

// Familles d'habilitation REFUSÉES à un rôle (clés `habfam:…` au niveau none,
// cf. src/lib/habilitations-familles.ts) — mêmes surcharges en cache que
// getPermissions. Erreur de lecture : aucun refus (comportement d'avant).
export const getFamillesRefusees = parRequete(async function getFamillesRefusees(role: string): Promise<Set<string>> {
  try {
    const { getCurrentSite } = await import("@/lib/current-site");
    const site = await getCurrentSite();
    return new Set((await lireSurcharges(site.id, role)).filter((r) => estCleFamille(r.module) && r.niveau === "none").map((r) => r.module));
  } catch {
    return new Set();
  }
});

// Ce rôle peut-il actualiser une habilitation de cette famille (competence.groupe) ?
// Droit « Habilitations » en écriture ET famille non refusée. Le périmètre RLS
// du chef d'équipe reste appliqué par la base.
export async function peutActualiserFamille(role: string, groupe: string | null | undefined): Promise<boolean> {
  const [p, refus] = await Promise.all([getPermissions(role), getFamillesRefusees(role)]);
  return peutActualiser(canWrite(p, "habilitations"), refus, groupe);
}

// Refus de familles de TOUS les rôles du site (écran Droits).
export async function getAllFamillesRefusees(): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  try {
    const { getCurrentSite } = await import("@/lib/current-site");
    const [supabase, site] = await Promise.all([getServerClient(), getCurrentSite()]);
    const { data } = await supabase
      .from("role_permission")
      .select("role, module, niveau")
      .eq("site_id", site.id)
      .like("module", "habfam:%")
      .returns<{ role: string; module: string; niveau: Niveau }[]>();
    for (const r of data ?? []) if (r.niveau === "none") (out[r.role] ??= []).push(r.module);
  } catch {
    /* aucun refus */
  }
  return out;
}

// Tous les droits effectifs (pour l'editeur de la matrice).
// `rolesSupplementaires` : codes des roles personnalises (role_custom) a inclure
// en plus des roles integres. Ils partent de defaultsFor(code)=NONE, puis les
// lignes role_permission les surchargent comme les autres.
//
// MULTI-SITE : filtre explicite par site (RLS le fait déjà, on ajoute .eq
// pour l'indice au planner et défense en profondeur).
export async function getAllPermissions(rolesSupplementaires: string[] = []): Promise<Record<string, Perms>> {
  const all: Record<string, Perms> = {};
  for (const r of ROLES) all[r] = defaultsFor(r);
  for (const r of rolesSupplementaires) if (!all[r]) all[r] = defaultsFor(r);
  try {
    const { getCurrentSite } = await import("@/lib/current-site");
    const [supabase, site] = await Promise.all([getServerClient(), getCurrentSite()]);
    const { data } = await supabase
      .from("role_permission")
      .select("role, module, niveau")
      .eq("site_id", site.id)
      .returns<{ role: string; module: string; niveau: Niveau }[]>();
    for (const row of data ?? []) {
      if (all[row.role] && row.module in all[row.role]) all[row.role][row.module] = row.niveau;
    }
  } catch {
    /* defauts */
  }
  return all;
}

// Garde d'ecriture d'un module, pour les server actions et les routes API.
// C'est LA matrice qui decide : l'admin l'emporte parce qu'elle lui accorde tout,
// pas parce que son nom serait ecrit en dur ici.
//
// Renvoie le client admin : les tables de parametrage sont protegees par une RLS
// `is_admin()`, un titulaire du droit qui ne serait pas admin ne pourrait rien
// ecrire sans cela. canWriteModule exclut le chef d'equipe par construction, il ne
// peut donc pas obtenir ce client (cf. son commentaire).
export async function requireModuleWrite(mod: string) {
  const profile = await getCurrentProfile();
  if (!profile) throw new Error("Non authentifié.");
  if (!(await canWriteModule(profile.role, mod))) {
    throw new Error("Accès refusé.");
  }
  const { getAdminClient } = await import("@/lib/supabase-server");
  return getAdminClient();
}

// Meme garde, pour une ROUTE API : au lieu de lever, elle rend de quoi repondre.
//
// ⚠️ A utiliser des qu'une route ecrit dans une table de parametrage. Ces tables
// portent une RLS qui nomme des ROLES en dur (`is_admin()`, `has_role('ordo')`) :
// se contenter du client RLS fait echouer en silence tout titulaire du droit qui
// ne porte pas l'un de ces roles — l'ecran propose alors un bouton qui repond 403.
// C'est la matrice qui decide, la RLS n'est plus qu'un filet de securite.
export async function moduleWriteGuard(mod: string): Promise<
  | { ok: true; profile: NonNullable<Awaited<ReturnType<typeof getCurrentProfile>>>; supabase: Awaited<ReturnType<typeof import("@/lib/supabase-server").getAdminClient>> }
  | { ok: false; status: 401 | 403; error: string }
> {
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, status: 401, error: "Non authentifié" };
  if (!(await canWriteModule(profile.role, mod))) {
    return { ok: false, status: 403, error: "Accès refusé" };
  }
  const { getAdminClient } = await import("@/lib/supabase-server");
  return { ok: true, profile, supabase: getAdminClient() };
}

// Garde des routes de GESTION DE COMPTES (creation, role, activation, lien de
// mot de passe). Elle ajoute a `moduleWriteGuard("utilisateurs")` le controle
// anti-escalade : l'appelant ne peut agir que sur un compte dont les droits ne
// depassent nulle part les siens.
//
// `cibleUserId` : le compte vise, s'il existe deja.
// `roleVise`    : le role que l'on cherche a attribuer, le cas echeant.
export async function userAdminGuard(opts: { cibleUserId?: string; roleVise?: string } = {}): Promise<
  | { ok: true; profile: NonNullable<Awaited<ReturnType<typeof getCurrentProfile>>>; supabase: Awaited<ReturnType<typeof import("@/lib/supabase-server").getAdminClient>> }
  | { ok: false; status: 401 | 403 | 404; error: string }
> {
  const garde = await moduleWriteGuard("utilisateurs");
  if (!garde.ok) return garde;

  // On ne s'attribue pas un role qu'on ne detient pas soi-meme.
  if (opts.roleVise && !(await droitsCouvertsPar(opts.roleVise, garde.profile.role))) {
    return { ok: false, status: 403, error: "Ce rôle accorde des droits que vous n'avez pas vous-même." };
  }

  // On ne touche pas a un compte qui nous domine (promotion comme retrogradation).
  //
  // MULTI-SITE : on ne touche pas non plus a un compte d'un AUTRE site (a
  // l'exception du super_admin qui gere le parc entier). Sans cette borne,
  // un admin du site A modifiait potentiellement les comptes du site B
  // via leur user_id UUID (unique global). La lecture est deja bornee par
  // site via la RLS d'app_user, mais garde.supabase est un client admin
  // (service_role) : il bypass la RLS, d'ou le .eq("site_id", ...) explicite
  // ci-dessous.
  if (opts.cibleUserId && opts.cibleUserId !== garde.profile.authId) {
    let query = garde.supabase
      .from("app_user")
      .select("role, site_id")
      .eq("user_id", opts.cibleUserId);
    if (!garde.profile.estSuperAdmin) {
      query = query.eq("site_id", garde.profile.siteId);
    }
    const { data: cible } = await query.maybeSingle<{ role: string; site_id: string }>();
    if (!cible) return { ok: false, status: 404, error: "Compte introuvable" };
    if (!(await droitsCouvertsPar(cible.role, garde.profile.role))) {
      return { ok: false, status: 403, error: "Ce compte détient des droits que vous n'avez pas vous-même." };
    }
  }
  return garde;
}

export type { Role };

// Garde d'acces a un module pour une page. Redirige si droit insuffisant.
export async function requireModule(module: string, level: "read" | "write") {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  // Masquage par site (0056) : un module désactivé pour ce site est
  // inaccessible pour TOUT LE MONDE, au-dessus de la matrice de droits.
  // Blocage réel : on redirige vers l'accueil (jamais vers /planning, qui
  // peut lui-même être masqué → boucle).
  // Perf (P2/P4, 2026-09-28) : modules masqués, droits et compteur d'alertes de
  // l'en-tête lancés EN PARALLÈLE. Les trois sont dédupliqués par requête
  // (parRequete / cache()) : quand AppHeader les redemande, ils sont déjà résolus — l'en-tête
  // n'ajoute plus d'aller-retour en série après les données de la page.
  const { getModulesMasquesC } = await import("@/lib/site-modules");
  const { getAlertesHabilitationsC } = await import("@/lib/refdata");
  void getAlertesHabilitationsC().catch(() => 0);
  const [masques, perms] = await Promise.all([getModulesMasquesC(), getPermissions(profile.role)]);
  if (masques.has(module)) redirect("/");
  const ok = level === "write" ? canWrite(perms, module) : canRead(perms, module);
  // Sans droit sur Planning lui-même, retour à l'accueil : sinon /planning se
  // redirigeait vers lui-même en boucle (compte TV, droit « affichage » seul).
  if (!ok) redirect(module === "planning" ? "/" : "/planning");
  return { profile, perms };
}

// Garde d'une PAGE-RAPPORT de Bilans. Applique d'abord la garde de module
// habituelle du rapport (`bilans` ou `matrice`, cf. RAPPORTS_BILAN.garde),
// puis vérifie le masquage par site du rapport lui-même : un rapport masqué
// est inaccessible pour tout le monde sur ce site → retour au Cockpit. Couche
// indépendante du masquage du menu Bilans (qui, lui, redirige vers l'accueil).
export async function requireRapportBilan(slug: string) {
  const { RAPPORTS_BILAN, cleRapport } = await import("@/lib/bilans-rapports");
  const rapport = RAPPORTS_BILAN.find((r) => r.slug === slug);
  const res = await requireModule(rapport?.garde ?? "bilans", "read");
  const { getModulesMasquesC } = await import("@/lib/site-modules");
  if ((await getModulesMasquesC()).has(cleRapport(slug))) redirect("/bilans");
  return res;
}
