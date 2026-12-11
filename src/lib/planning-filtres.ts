// Multi-sélection des filtres Service et Équipe du Planning (2026-12-10).
//
// Clic simple = une seule valeur (comportement historique) ; Ctrl+clic (ou Cmd+clic)
// ajoute / retire la valeur de la sélection. Portée par l'URL, valeurs séparées
// par des virgules : `?atelier=a,b`, `?equipe=a,b`. Les écrans qui ne comprennent
// qu'une valeur reçoivent la première (cf. MainNav, `premiereValeur`).

/** Borne du nombre de valeurs lues (une URL forgée ne fait pas exploser les filtres). */
export const MAX_VALEURS_FILTRE = 20;

/** Liste lue dans l'URL : sans vide, sans doublon, bornée. */
export function lireListe(v: string | null | undefined): string[] {
  const out: string[] = [];
  for (const x of (v ?? "").split(",")) {
    const t = x.trim();
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= MAX_VALEURS_FILTRE) break;
  }
  return out;
}

/** Valeur d'URL d'une liste ("" = aucune). */
export function ecrireListe(liste: readonly string[]): string {
  return liste.join(",");
}

/**
 * Nouvelle sélection après un clic sur `id` : clic simple = [id] ; Ctrl+clic =
 * ajout ou retrait (la sélection peut redevenir vide).
 */
export function basculerSelection(liste: readonly string[], id: string, ctrl: boolean): string[] {
  if (!ctrl) return [id];
  return liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id];
}

/** Première valeur d'un paramètre multi-valeurs (écran qui n'en lit qu'une). */
export function premiereValeur(v: string | null | undefined): string {
  return lireListe(v)[0] ?? "";
}

/**
 * Filtre multi-valeurs appliqué à une valeur (2026-12-11, Ctrl+clic sur tous les
 * écrans) : `filtre` = valeur d'URL (« a,b », "" = tout passe).
 */
export function correspond(filtre: string | null | undefined, id: string | null | undefined): boolean {
  const liste = lireListe(filtre);
  if (!liste.length) return true;
  return !!id && liste.includes(id);
}
