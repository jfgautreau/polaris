// Tri des colonnes de l'écran Personnel (2026-12-10) — règles pures.
//
// 1er clic sur un en-tête : croissant ; 2e clic : décroissant (puis on alterne).
// Les cases VIDES vont toujours en fin de liste, quel que soit le sens. Les dates
// sont des chaînes AAAA-MM-JJ : l'ordre alphabétique est l'ordre chronologique.
// Le tri est porté par l'URL (`?tri=<colonne>&sens=desc`) et s'applique aussi à
// l'impression et à l'extraction Excel (mêmes lignes, même ordre).

export type SensTri = "asc" | "desc";
export type Tri = { col: string; sens: SensTri };
export type ValeurTri = string | number | boolean | null | undefined;

const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

const estVide = (v: ValeurTri) => v === null || v === undefined || v === "" || v === false;

/** Compare deux valeurs non vides (nombres entre eux, sinon texte « naturel »). */
function comparerValeurs(a: ValeurTri, b: ValeurTri): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
}

/**
 * Trie une copie de `items` selon `valeur`, vides en fin, puis `departage`
 * (ordre stable et déterministe : nom, prénom, id…) à valeur égale.
 */
export function trierAvecVidesEnFin<T>(
  items: readonly T[],
  valeur: (x: T) => ValeurTri,
  sens: SensTri,
  departage: (a: T, b: T) => number,
): T[] {
  const cles = new Map<T, ValeurTri>();
  for (const x of items) cles.set(x, valeur(x));
  const signe = sens === "desc" ? -1 : 1;
  return [...items].sort((a, b) => {
    const va = cles.get(a);
    const vb = cles.get(b);
    const ea = estVide(va);
    const eb = estVide(vb);
    if (ea !== eb) return ea ? 1 : -1;
    if (!ea) {
      const c = comparerValeurs(va, vb);
      if (c !== 0) return signe * c;
    }
    return departage(a, b);
  });
}

/** Tri suivant après un clic sur l'en-tête `col`. */
export function triSuivant(actuel: Tri | null, col: string): Tri {
  if (actuel && actuel.col === col) return { col, sens: actuel.sens === "asc" ? "desc" : "asc" };
  return { col, sens: "asc" };
}

/** Lit le tri porté par l'URL ; `null` si absent ou colonne inconnue. */
export function lireTri(col: string | null, sens: string | null, colonnesTriables: readonly string[]): Tri | null {
  if (!col || !colonnesTriables.includes(col)) return null;
  return { col, sens: sens === "desc" ? "desc" : "asc" };
}
