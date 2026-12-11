// Objectif d'opérateurs (0103) — règles pures, partagées par l'Ordonnancement
// (saisie par la production) et le bilan du Planning.
//
// Un objectif est saisi par service × jour × quart tournant. Case vide = pas de
// ligne en base = on retombe sur le besoin du Référentiel : somme des effectifs,
// sur ce quart, des postes de catégorie « opérateur » des lignes OUVERTES ce jour.
// Plusieurs services affichés : on additionne leurs objectifs.

export const OBJECTIF_MAX = 999;

/** Clé d'une case d'objectif : service × jour × quart. */
export const cleObjectif = (atelierId: string, iso: string, quart: string) => `${atelierId}|${iso}|${quart}`;

/**
 * Valeur saisie dans une case : entier 0..999, `null` = case vidée (retour au
 * Référentiel), `undefined` = saisie invalide.
 */
export function lireNombreObjectif(v: unknown): number | null | undefined {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (s === "") return null;
  if (!/^\d+$/.test(s)) return undefined;
  const n = Number(s);
  return n <= OBJECTIF_MAX ? n : undefined;
}

export type SourceObjectif = "saisi" | "referentiel" | "mixte";

/**
 * Objectif total de plusieurs services un jour donné, et d'où il vient.
 * `saisi` : objectif saisi par service (absent = pas de saisie) ;
 * `referentiel` : besoin calculé par service.
 */
export function objectifTotal(
  services: Iterable<string>,
  saisi: (atelierId: string) => number | undefined,
  referentiel: (atelierId: string) => number,
): { valeur: number; source: SourceObjectif } {
  let valeur = 0;
  let nSaisi = 0;
  let nRef = 0;
  for (const a of services) {
    const s = saisi(a);
    if (s !== undefined) {
      valeur += s;
      nSaisi++;
    } else {
      valeur += referentiel(a);
      nRef++;
    }
  }
  const source: SourceObjectif = nSaisi > 0 && nRef > 0 ? "mixte" : nSaisi > 0 ? "saisi" : "referentiel";
  return { valeur, source };
}

export const LIBELLE_SOURCE: Record<SourceObjectif, string> = {
  saisi: "objectif saisi par la production",
  referentiel: "besoin du Référentiel",
  mixte: "objectif de la production, Référentiel pour les services sans saisie",
};
