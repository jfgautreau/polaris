// Fusion de deux fiches personne — règles pures (2026-12-10).
//
// Bug corrigé : la fusion échouait sur « Cette valeur existe déjà » (23505). La
// route complète les champs VIDES de la fiche gardée avec ceux du doublon, et la
// fonction SQL `fusionner_personnes` (0092) applique ce complément AVANT de
// supprimer le doublon. Le cas courant — une ancienne fiche « Parti » avec
// matricule, une fiche recréée sans matricule que l'on garde — copiait donc le
// matricule alors que le doublon le portait encore : l'index unique partiel
// `personne_site_matricule_unique (site_id, matricule) where matricule is not null`
// (0043) refusait l'écriture, et toute la fusion était annulée.
//
// Correctif sans migration : une colonne UNIQUE n'entre jamais dans le complément
// envoyé à la fonction ; elle est reportée sur la fiche gardée APRÈS la fusion,
// quand le doublon n'existe plus.

/** Colonnes de `personne` couvertes par un index unique (hors id / site_id). */
export const COLONNES_UNIQUES_PERSONNE = ["matricule"] as const;

const vide = (v: unknown) => v === null || v === undefined || v === "";

/**
 * Complète les champs vides de la fiche gardée (`k`) avec ceux du doublon (`d`).
 * `patch` part dans la fonction SQL (avant suppression du doublon) ; `apres`
 * regroupe les colonnes uniques, à écrire une fois le doublon supprimé.
 */
export function calculerComplementFusion(
  k: Record<string, unknown>,
  d: Record<string, unknown>,
  colonnes: readonly string[],
): { patch: Record<string, unknown>; apres: Record<string, unknown> } {
  const uniques = new Set<string>(COLONNES_UNIQUES_PERSONNE);
  const patch: Record<string, unknown> = {};
  const apres: Record<string, unknown> = {};
  for (const c of colonnes) {
    if (!vide(k[c]) || vide(d[c])) continue;
    if (uniques.has(c)) apres[c] = d[c];
    else patch[c] = d[c];
  }
  return { patch, apres };
}

// Libellés des colonnes citées par Postgres dans un conflit d'unicité.
const LIBELLE_COLONNE: Record<string, string> = {
  matricule: "matricule",
  numero_badge: "badge",
  jour: "jour",
  poste_id: "poste",
  competence_id: "habilitation",
  quart_code: "quart",
  personne_id: "personne",
  semaine: "semaine",
  accueil_id: "accueil",
};

type ErreurPgLike = { code?: string; message?: string; details?: string | null } | null | undefined;

/**
 * Message lisible pour un conflit d'unicité touchant une fiche personne : dit
 * QUELLE donnée est en double (au lieu de « Cette valeur existe déjà »).
 * `null` si l'erreur n'est pas un conflit d'unicité.
 */
export function messageDoublonPersonne(e: ErreurPgLike): string | null {
  if (!e) return null;
  const brut = `${e.message ?? ""} ${e.details ?? ""}`;
  if (e.code !== "23505" && !brut.includes("duplicate key")) return null;
  // « Key (site_id, matricule)=(<uuid>, 1234) already exists. »
  const m = /Key \(([^)]*)\)=\((.*)\) already exists/.exec(brut);
  const cols = m ? m[1].split(",").map((x) => x.trim()) : [];
  const vals = m ? m[2].split(",").map((x) => x.trim()) : [];
  const valeurDe = (col: string) => {
    const i = cols.indexOf(col);
    return i >= 0 && i < vals.length ? vals[i] : "";
  };
  if (brut.includes("personne_site_matricule_unique") || brut.includes("personne_matricule_key") || cols.includes("matricule")) {
    const v = valeurDe("matricule");
    return v
      ? `Le matricule « ${v} » est déjà porté par une autre fiche de ce site.`
      : "Ce matricule est déjà porté par une autre fiche de ce site.";
  }
  const contrainte = /unique constraint "([^"]+)"/.exec(brut)?.[1] ?? "";
  const parties = cols
    .filter((c) => c !== "site_id" && c !== "personne_id" && c !== "id")
    .map((c) => `${LIBELLE_COLONNE[c] ?? c} = ${valeurDe(c) || "?"}`);
  const quoi = parties.length ? ` : ${parties.join(", ")}` : "";
  return `Donnée en double${quoi}${contrainte ? ` (contrainte ${contrainte})` : ""}.`;
}
