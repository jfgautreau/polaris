// Catégories d'un poste (`poste.categorie`, CHECK en base — 0021, élargi par
// 0102). Source unique des libellés et couleurs : Référentiel, bilan du
// Planning, Feuille de route, Polyvalence, Assez de compétences ?, GPEC.
//
// « Périphérique » (0102, 2026-12-11) : postes autour des lignes, ni conducteur
// ni opérateur de ligne. Séparés pour que « Opérateur » regroupe exactement les
// opérateurs de ligne et du CDT — c'est la population comptée contre
// l'objectif opérateurs saisi à l'Ordonnancement.
//
// L'ordre du tableau est l'ordre d'affichage partout.

export type CategoriePoste = "manager" | "conducteur" | "peripherique" | "operateur";

export const CATEGORIES_POSTE: readonly {
  key: CategoriePoste;
  label: string; // singulier (Référentiel)
  pluriel: string; // bilans
  court: string; // pastille
  fg: string;
  bg: string;
}[] = [
  { key: "manager", label: "Manager", pluriel: "Managers", court: "Mgr", fg: "#9333ea", bg: "#f3e8ff" },
  { key: "conducteur", label: "Conducteur", pluriel: "Conducteurs", court: "Cond.", fg: "#4338ca", bg: "#eceafe" },
  { key: "peripherique", label: "Périphérique", pluriel: "Périphériques", court: "Périph.", fg: "#b45309", bg: "#fef3c7" },
  { key: "operateur", label: "Opérateur", pluriel: "Opérateurs", court: "Opér.", fg: "#0e7490", bg: "#e2f2f6" },
];

export const CLES_CATEGORIE: readonly CategoriePoste[] = CATEGORIES_POSTE.map((c) => c.key);

const PAR_CLE = new Map(CATEGORIES_POSTE.map((c) => [c.key as string, c]));

/** Catégorie connue, sinon « opérateur » (valeur par défaut en base). */
export function categoriePoste(c: string | null | undefined) {
  return PAR_CLE.get(c ?? "") ?? PAR_CLE.get("operateur")!;
}

export function estCategoriePoste(c: string): c is CategoriePoste {
  return PAR_CLE.has(c);
}

/** Compteur à zéro pour chaque catégorie. */
export function compteurCategories(): Record<CategoriePoste, number> {
  return { manager: 0, conducteur: 0, peripherique: 0, operateur: 0 };
}
