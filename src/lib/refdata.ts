import { cache } from "react";
import { unstable_cache } from "next/cache";
import { getAdminClient } from "@/lib/supabase-server";
import { getCurrentSite } from "@/lib/current-site";
import { fetchAll } from "@/lib/fetch-all";
import type { PosteQuartRow } from "@/lib/poste-quart";
import type { ValiditeRow } from "@/lib/referentiel-validite";

// Donnees de reference (rarement modifiees, identiques pour tous les users) mises
// en cache pour ne pas etre rechargees a chaque clic de filtre / navigation.
// Lecture via le client service (hors cookies) -> cacheable. Invalidation par
// tag a chaque modification (expiration 300 s en filet).
//
// ⚠️ MULTI-SITE : le cache est SEGMENTÉ PAR SITE. Le siteId passe en argument
// des fonctions cachées ; Next.js l'inclut dans la clé de cache, donc deux sites
// n'écrasent JAMAIS le cache l'un de l'autre. Ne jamais retirer cet argument :
// sans lui, on servirait les ateliers du site A à un utilisateur du site B.
//
// ⚠️ MIGRATION 0053 : plus AUCUNE ligne partagée (site_id NULL). Chaque
// nouveau site part d'un référentiel copié depuis un site source (voir
// /platform). L'ancien fallback `siteFilteredOrLegacy` et la clause
// `.or(site_id.is.null,…)` ont donc été retirés.
// 300 s (2026-10-16, journaux Supabase : à 30 s, les quarts étaient relus toutes
// les 30 s pendant une saisie au Placement) : chaque écran qui modifie une table
// en cache invalide son tag aussitôt (vérifié : la copie de référentiels de la
// Plateforme ne vise qu'un site neuf, sans cache) ; l'expiration n'est qu'un filet
// pour une modification faite hors de l'application (SQL Editor).
const OPTS = { revalidate: 300 };

async function siteId(): Promise<string> {
  return (await getCurrentSite()).id;
}

// Tags exposes pour permettre l'invalidation IMMEDIATE (revalidateTag /
// updateTag) apres une mutation, plutot que d'attendre l'expiration.
// Cf. audit P2 (2026-09-10).
export const ATELIERS_TAG = "refdata-ateliers";
export const EQUIPES_TAG = "refdata-equipes";
export const QUARTS_TAG = "refdata-quarts";
export const MOTIFS_TAG = "refdata-motifs";

// -------- Ateliers -------------------------------------------------

const getAteliersBySite = unstable_cache(
  async (site: string) => {
    const { data } = await getAdminClient()
      .from("atelier")
      .select("id, nom")
      .eq("actif", true)
      .eq("site_id", site)
      .order("ordre_affichage").order("nom");
    return (data ?? []) as { id: string; nom: string }[];
  },
  ["refdata-ateliers"],
  { ...OPTS, tags: [ATELIERS_TAG] }
);
export async function getAteliersC() {
  return getAteliersBySite(await siteId());
}

// -------- Equipes --------------------------------------------------

type EquipeRow = {
  id: string;
  nom: string;
  couleur: string | null;
  quart_fixe: string | null;
};

const getEquipesBySite = unstable_cache(
  async (site: string) => {
    const { data } = await getAdminClient()
      .from("equipe")
      .select("id, nom, couleur, quart_fixe")
      .eq("actif", true)
      .eq("site_id", site)
      .order("nom");
    return (data ?? []) as EquipeRow[];
  },
  ["refdata-equipes"],
  { ...OPTS, tags: [EQUIPES_TAG] }
);
export async function getEquipesC() {
  return getEquipesBySite(await siteId());
}

// -------- Quarts ---------------------------------------------------
// Depuis la migration 0053, `quart` est site-scopé (PK composite
// (code, site_id)). Chaque site a son propre jeu de quarts, seedé à la
// création (copie depuis le site source).

const getQuartsBySite = unstable_cache(
  async (site: string) => {
    // `creneau` (matin/aprem/null, 0057) : pilote la demi-journée du TP ET
    // l'éclatement Matin/Après-midi de l'affichage TV. Sans lui, la TV classait
    // tout le monde le matin (créneau toujours null → repli par défaut).
    const { data } = await getAdminClient()
      .from("quart")
      .select("code, libelle, ordre, creneau, couleur")
      .eq("site_id", site)
      .order("ordre");
    return (data ?? []) as { code: string; libelle: string; ordre: number; creneau: string | null; couleur: string | null }[];
  },
  ["refdata-quarts"],
  { ...OPTS, tags: [QUARTS_TAG] }
);
export async function getQuartsC() {
  return getQuartsBySite(await siteId());
}

// -------- Motifs d'absence -----------------------------------------
// Depuis la 0053, `motif_absence.site_id` est NOT NULL : chaque site a ses
// motifs. Plus de branche « ligne groupe (NULL) » à agréger.

type MotifRow = {
  id: string;
  code_court: string;
  libelle: string;
  couleur: string;
  visible_operateurs: boolean;
  // Couleur du texte choisie (0099) ; null = automatique (cf. couleur-texte.ts).
  couleur_texte: string | null;
  // Formation sur poste (0100) : la pendule du Planning propose un poste.
  formation_poste: boolean;
};

const getMotifsBySite = unstable_cache(
  async (site: string) => {
    const lire = (colonnes: string) =>
      getAdminClient().from("motif_absence").select(colonnes).eq("actif", true).eq("site_id", site).order("libelle");
    const r = await lire("id, code_court, libelle, couleur, visible_operateurs, couleur_texte, formation_poste");
    if (!r.error) return (r.data ?? []) as unknown as MotifRow[];
    // Colonne couleur_texte (0099) pas encore en base : mêmes motifs, texte automatique.
    const r2 = await lire("id, code_court, libelle, couleur, visible_operateurs");
    if (r2.error) throw new Error(`motif_absence : ${r2.error.message}`); // jamais mémorisée
    return ((r2.data ?? []) as unknown as Omit<MotifRow, "couleur_texte" | "formation_poste">[]).map((m) => ({ ...m, couleur_texte: null, formation_poste: false }));
  },
  // Clé versionnée (0100) : une entrée en cache sans formation_poste n'est pas relue.
  ["refdata-motifs-v2"],
  { ...OPTS, tags: [MOTIFS_TAG] }
);
export async function getMotifsC() {
  return getMotifsBySite(await siteId());
}

// -------- Echelle des niveaux (0..4) -------------------------------
// Depuis la 0053, `competence_niveau_libelle` est site-scopée. La PK est
// (site_id, niveau). Tag dédié pour invalidation immédiate depuis l'écran
// des libellés.
export const NIVEAUX_TAG = "refdata-niveaux";

const getNiveauxBySite = unstable_cache(
  async (site: string) => {
    const { data } = await getAdminClient()
      .from("competence_niveau_libelle")
      .select("niveau, libelle")
      .eq("site_id", site)
      .order("niveau");
    return (data ?? []) as { niveau: number; libelle: string }[];
  },
  ["refdata-niveaux"],
  { ...OPTS, tags: [NIVEAUX_TAG] }
);
export async function getNiveauxC() {
  return getNiveauxBySite(await siteId());
}

// -------- Nombre de niveaux activés (par site) ---------------------
// Réglé dans /admin/competences (colonne site.nb_niveaux, migration 0061).
// Nombre de niveaux POSITIFS de l'échelle (1..N), N ∈ [2,4] ; le 0 et la
// restriction restent toujours présents. Repli 4 = échelle complète (comportement
// historique), utilisé aussi tant que la migration 0061 n'est pas appliquée
// (colonne absente → erreur avalée, on rend 4).
export const NB_NIVEAUX_TAG = "refdata-nb-niveaux";
export const NB_NIVEAUX_DEFAUT = 4;

const getNbNiveauxBySite = unstable_cache(
  async (site: string) => {
    try {
      const { data, error } = await getAdminClient()
        .from("site")
        .select("nb_niveaux")
        .eq("id", site)
        .single<{ nb_niveaux: number }>();
      if (error || !data?.nb_niveaux) return NB_NIVEAUX_DEFAUT;
      return data.nb_niveaux;
    } catch {
      return NB_NIVEAUX_DEFAUT;
    }
  },
  ["refdata-nb-niveaux"],
  { ...OPTS, tags: [NB_NIVEAUX_TAG] }
);
export async function getNbNiveauxC() {
  return getNbNiveauxBySite(await siteId());
}

// -------- Couleurs des niveaux (par site) --------------------------
// Réglées dans /admin/competences (colonne competence_niveau_libelle.couleur,
// migration 0063). Renvoie une map niveau -> hex des SEULS niveaux personnalisés
// (les autres retombent sur COULEUR_NIVEAU_DEFAUT côté rendu). Résilient : tant
// que la colonne n'existe pas (0063 non appliquée), on renvoie {} et tout
// retombe sur les défauts historiques. Partage le tag des libellés (même écran).
const getCouleursNiveauxBySite = unstable_cache(
  async (site: string) => {
    try {
      const { data, error } = await getAdminClient()
        .from("competence_niveau_libelle")
        .select("niveau, couleur")
        .eq("site_id", site)
        .not("couleur", "is", null);
      if (error || !data) return {} as Record<number, string>;
      const out: Record<number, string> = {};
      for (const r of data as { niveau: number; couleur: string | null }[]) {
        if (r.couleur) out[r.niveau] = r.couleur;
      }
      return out;
    } catch {
      return {} as Record<number, string>;
    }
  },
  ["refdata-couleurs-niveaux"],
  { ...OPTS, tags: [NIVEAUX_TAG] }
);
export async function getCouleursNiveauxC() {
  return getCouleursNiveauxBySite(await siteId());
}

// -------- Seuil « compétent » (par site) ---------------------------
// Réglé dans /admin/competences (colonne site.seuil_competent, migration 0062).
// Niveau minimal à partir duquel une personne est comptée COMPÉTENTE dans les
// bilans et la ligne « Compétences (≥N) » de la Matrice. Repli 2 = comportement
// historique (utilisé aussi tant que la migration 0062 n'est pas appliquée :
// colonne absente → erreur avalée, on rend 2).
export const SEUIL_COMPETENT_TAG = "refdata-seuil-competent";
export const SEUIL_COMPETENT_DEFAUT = 2;

const getSeuilCompetentBySite = unstable_cache(
  async (site: string) => {
    try {
      const { data, error } = await getAdminClient()
        .from("site")
        .select("seuil_competent")
        .eq("id", site)
        .single<{ seuil_competent: number }>();
      if (error || !data?.seuil_competent) return SEUIL_COMPETENT_DEFAUT;
      return data.seuil_competent;
    } catch {
      return SEUIL_COMPETENT_DEFAUT;
    }
  },
  ["refdata-seuil-competent"],
  { ...OPTS, tags: [SEUIL_COMPETENT_TAG] }
);
export async function getSeuilCompetentC() {
  return getSeuilCompetentBySite(await siteId());
}

// -------- Références de rotation -----------------------------------
// Site-scopées : la rotation des équipes d'un site n'est pas celle d'un
// autre. Tag dédié invalide à chaque enregistrement.
export const ROTATION_TAG = "refdata-rotation";

type RotationRefRow = {
  semaine: string;
  equipe_id: string;
  quart_code: string;
};

const getRotationRefsBySite = unstable_cache(
  async (site: string) => {
    const { data } = await getAdminClient()
      .from("rotation_reference")
      .select("semaine, equipe_id, quart_code")
      .eq("site_id", site)
      .order("semaine");
    return (data ?? []) as RotationRefRow[];
  },
  ["refdata-rotation"],
  { ...OPTS, tags: [ROTATION_TAG] }
);
export async function getRotationRefsC() {
  return getRotationRefsBySite(await siteId());
}

// -------- Types de contrat pilotés par agence (0072) ---------------
// Codes type_contrat dont le drapeau `avec_agence` est coché (intérim classique,
// CDI intérimaire…). Généralise le test `type_contrat = 'INTERIM'` codé en dur :
// ces codes activent le champ Agence, sont surlignés en jaune et remontent dans
// les Synthèses. Le code INTERIM historique est toujours inclus (défensif : il
// reste piloté par agence même si le drapeau n'a pas été coché). Repli tant que
// la colonne n'existe pas (0072 non jouée) : le seul code INTERIM.
export const TYPES_AGENCE_TAG = "refdata-types-agence";

const getTypesAgenceBySite = unstable_cache(
  async (site: string): Promise<string[]> => {
    const { data, error } = await getAdminClient()
      .from("type_contrat")
      .select("code, avec_agence")
      .eq("site_id", site);
    if (error) return ["INTERIM"]; // colonne absente (0072 non appliquée)
    const codes = (data ?? [])
      .filter((t) => (t as { avec_agence?: boolean }).avec_agence)
      .map((t) => (t as { code: string }).code);
    if (!codes.some((c) => c.toUpperCase() === "INTERIM")) codes.push("INTERIM");
    return codes;
  },
  ["refdata-types-agence"],
  { ...OPTS, tags: [TYPES_AGENCE_TAG] }
);
export async function getTypesAgenceC(): Promise<string[]> {
  return getTypesAgenceBySite(await siteId());
}

// -------- Compteur d'alertes habilitations (cloche de l'en-tête) ----
// Nombre d'habilitations dont l'échéance tombe dans les 90 jours (ou est
// dépassée). Recalculé à CHAQUE page par AppHeader avant 2026-09-28 (comptage
// exact, RLS évaluée ligne à ligne) : désormais mis en cache 60 s par site
// (perf P7). Même périmètre qu'avant : la RLS de lecture de
// `personne_competence` ne filtrait que par site, d'où le `.eq("site_id")`.
// `cache()` de React par-dessus : requireModule lance le calcul en avance,
// AppHeader récupère la même promesse (perf P4).
export const ALERTES_HAB_TAG = "refdata-alertes-hab";

const getAlertesHabilitationsBySite = unstable_cache(
  async (site: string): Promise<number> => {
    const limit = new Date();
    limit.setDate(limit.getDate() + 90);
    const { count } = await getAdminClient()
      .from("personne_competence")
      .select("*", { count: "exact", head: true })
      .eq("site_id", site)
      .not("date_expiration", "is", null)
      .lte("date_expiration", limit.toISOString().slice(0, 10));
    return count ?? 0;
  },
  ["refdata-alertes-hab"],
  { revalidate: 60, tags: [ALERTES_HAB_TAG] }
);
export const getAlertesHabilitationsC = cache(async function getAlertesHabilitationsC(): Promise<number> {
  return getAlertesHabilitationsBySite(await siteId());
});

// -------- Référentiel des postes (lignes, postes, cycles, dates, horaires) ----
// 2026-10-14 (journaux Supabase) : le Placement relisait tout cela à chaque
// affichage (~13 appels sur ~32). Mis en cache par site ; toute écriture passe
// par /api/referentiel ou /api/horaires, qui invalident REFERENTIEL_TAG après
// chaque requête. Une lecture en échec LÈVE (rien n'est mémorisé).
export const REFERENTIEL_TAG = "refdata-referentiel";

export type PosteRef = {
  id: string;
  nom: string;
  nom_court: string | null;
  actif: boolean;
  effectif_requis: number;
  niveau_min_requis: number;
  ordre_affichage: number;
  numero_rotation: string | null;
  categorie: string | null;
  imprimable: boolean;
  zone_attente: boolean;
  remplacable: boolean; // false = PTNR
};
// TOUTES les lignes du site (actives ou non) avec TOUS leurs postes : à
// l'appelant de filtrer (service, actif), comme le faisaient ses requêtes.
export type LigneRef = {
  id: string;
  nom: string;
  actif: boolean;
  ordre_affichage: number;
  atelier_id: string;
  couleur: string | null;
  poste: PosteRef[];
};
const getLignesPostesBySite = unstable_cache(
  async (site: string): Promise<LigneRef[]> => {
    const { data, error } = await getAdminClient()
      .from("ligne")
      .select(
        "id, nom, actif, ordre_affichage, atelier_id, couleur, poste(id, nom, nom_court, actif, effectif_requis, niveau_min_requis, ordre_affichage, numero_rotation, categorie, imprimable, zone_attente, remplacable)"
      )
      .eq("site_id", site)
      .order("nom")
      .returns<LigneRef[]>();
    if (error) throw new Error(error.message);
    return data ?? [];
  },
  ["refdata-lignes-postes"],
  { ...OPTS, tags: [REFERENTIEL_TAG] }
);
export async function getLignesPostesC(): Promise<LigneRef[]> {
  return getLignesPostesBySite(await siteId());
}

const getPosteQuartBySite = unstable_cache(
  async (site: string): Promise<PosteQuartRow[]> =>
    fetchAll<PosteQuartRow>(() =>
      getAdminClient()
        .from("poste_quart")
        .select("poste_id, quart_code, actif, effectif_requis")
        .eq("site_id", site)
        .order("poste_id")
        .order("quart_code")
        .returns<PosteQuartRow[]>()
    ),
  ["refdata-poste-quart"],
  { ...OPTS, tags: [REFERENTIEL_TAG] }
);
export async function getPosteQuartC(): Promise<PosteQuartRow[]> {
  return getPosteQuartBySite(await siteId());
}

const getValiditesBySite = unstable_cache(
  async (site: string, table: "ligne" | "poste"): Promise<ValiditeRow[]> => {
    const { data, error } = await getAdminClient()
      .from(table)
      .select("id, date_ouverture, date_fermeture")
      .eq("site_id", site)
      .returns<ValiditeRow[]>();
    if (error) throw new Error(error.message);
    return data ?? [];
  },
  ["refdata-validites"],
  { ...OPTS, tags: [REFERENTIEL_TAG] }
);
export async function getValiditesC(table: "ligne" | "poste"): Promise<ValiditeRow[]> {
  return getValiditesBySite(await siteId(), table);
}

export type HorairePosteRow = {
  poste_id: string;
  quart_code: string;
  jour: number;
  debut: string | null;
  fin: string | null;
  debut_apres_nuit: string | null;
  fin_apres_nuit: string | null;
};
const getHorairesPosteBySite = unstable_cache(
  async (site: string): Promise<HorairePosteRow[]> =>
    fetchAll<HorairePosteRow>(() =>
      getAdminClient()
        .from("horaire_poste")
        .select("poste_id, quart_code, jour, debut, fin, debut_apres_nuit, fin_apres_nuit")
        .eq("site_id", site)
        .order("poste_id")
        .order("quart_code")
        .order("jour")
        .returns<HorairePosteRow[]>()
    ),
  ["refdata-horaires-poste"],
  { ...OPTS, tags: [REFERENTIEL_TAG] }
);
export async function getHorairesPosteC(): Promise<HorairePosteRow[]> {
  return getHorairesPosteBySite(await siteId());
}

export type HorairePlaceRow = {
  poste_id: string;
  quart_code: string;
  numero: string;
  debut: string | null;
  fin: string | null;
  debut_apres_nuit: string | null;
  fin_apres_nuit: string | null;
};
const getHorairesPlaceBySite = unstable_cache(
  async (site: string): Promise<HorairePlaceRow[]> =>
    fetchAll<HorairePlaceRow>(() =>
      getAdminClient()
        .from("horaire_place")
        .select("poste_id, quart_code, numero, debut, fin, debut_apres_nuit, fin_apres_nuit")
        .eq("site_id", site)
        .order("poste_id")
        .order("quart_code")
        .order("numero")
        .returns<HorairePlaceRow[]>()
    ),
  ["refdata-horaires-place"],
  { ...OPTS, tags: [REFERENTIEL_TAG] }
);
export async function getHorairesPlaceC(): Promise<HorairePlaceRow[]> {
  return getHorairesPlaceBySite(await siteId());
}

// -------- Réglages des Visites médicales (alertes du Placement) ----------------
// Relus à CHAQUE affectation avant le 2026-10-15 (41 lectures en 50 min dans les
// journaux Supabase). Lu en service_role, comme tout l'avertissement depuis
// 0092 (cf. visites-placement.ts). Écrits par /api/visites-param, qui invalide
// le tag.
export const VISITE_PARAM_TAG = "refdata-visite-param";
const getVisiteReglagesBySite = unstable_cache(
  async (site: string): Promise<{ cle: string; valeur: string }[]> => {
    const { data, error } = await getAdminClient()
      .from("visite_parametre")
      .select("cle, valeur")
      .eq("site_id", site)
      .returns<{ cle: string; valeur: string }[]>();
    // Une erreur LÈVE (jamais mise en cache), comme le socle.
    if (error) throw new Error(`visite_parametre: ${error.message}`);
    return data ?? [];
  },
  ["refdata-visite-param"],
  { ...OPTS, tags: [VISITE_PARAM_TAG] }
);
/** `site` explicite : les routes API connaissent le site du profil (impersonation comprise). */
export async function getVisiteReglagesC(site: string): Promise<{ cle: string; valeur: string }[]> {
  return getVisiteReglagesBySite(site);
}

// -------- Services avec ordre d'affichage, actifs ou non (Planning) -------------
// Le Planning classe les lignes par service (N° aff., 0085) et garde le nom d'un
// service inactif : getAteliersC (actifs, {id, nom}) ne suffit pas.
export type AtelierRef = { id: string; nom: string; ordre_affichage: number | null; actif: boolean };
const getAteliersTousBySite = unstable_cache(
  async (site: string): Promise<AtelierRef[]> => {
    const { data, error } = await getAdminClient()
      .from("atelier")
      .select("id, nom, ordre_affichage, actif")
      .eq("site_id", site)
      .returns<AtelierRef[]>();
    if (error) throw new Error(`atelier: ${error.message}`);
    return data ?? [];
  },
  ["refdata-ateliers-tous"],
  { ...OPTS, tags: [ATELIERS_TAG] }
);
export async function getAteliersTousC(): Promise<AtelierRef[]> {
  return getAteliersTousBySite(await siteId());
}

// -------- Habilitations exigées par les postes (Planning) ----------------------
// Écrites par /api/referentiel, qui invalide REFERENTIEL_TAG après chaque requête.
export type ExigencePosteRow = {
  poste_id: string;
  competence_id: string;
  competence: { nom: string; duree_validite_mois: number | null } | null;
};
const getExigencesPostesBySite = unstable_cache(
  async (site: string): Promise<ExigencePosteRow[]> =>
    fetchAll<ExigencePosteRow>(() =>
      getAdminClient()
        .from("poste_competence_requise")
        .select("poste_id, competence_id, competence:competence_id(nom, duree_validite_mois)")
        .eq("site_id", site)
        .order("poste_id")
        .order("competence_id")
        .returns<ExigencePosteRow[]>()
    ),
  ["refdata-exigences-postes"],
  { ...OPTS, tags: [REFERENTIEL_TAG] }
);
export async function getExigencesPostesC(): Promise<ExigencePosteRow[]> {
  return getExigencesPostesBySite(await siteId());
}
