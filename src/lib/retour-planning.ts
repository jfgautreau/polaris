// Retour au Planning depuis l'Affichage (2026-12-04) : le bouton TV du Planning
// ouvre `/affichage?retour=<filtres>`, et chaque page de l'Affichage (choix des
// services, impression, écran TV) rend ce paramètre à la suivante, puis propose
// « ‹ Planning » qui rouvre le Planning avec ses filtres.
// Seules des clés connues sont reprises (valeurs bornées) : le chemin de retour
// reste toujours /planning, jamais une adresse venue de l'URL.
// Service et équipe peuvent être des LISTES (« a,b », multi-sélection du
// 2026-12-10) : bornées par élément (lireListe : 20 valeurs de 100 caractères au
// plus), jamais coupées au milieu d'un identifiant.
import { ecrireListe, lireListe } from "@/lib/planning-filtres";
import { jourDansSemaine } from "@/lib/navigation-filtres";

const CLES = ["semaine", "atelier", "quart", "equipe", "vue", "search", "cond", "par", "interim", "pend", "mgr"] as const;
const LISTES = new Set<string>(["atelier", "equipe"]);

/** Filtres du Planning nettoyés (chaîne de requête, vide si aucun). */
export function filtresRetour(brut: string | null | undefined): string {
  if (!brut) return "";
  const recu = new URLSearchParams(brut);
  const out = new URLSearchParams();
  for (const k of CLES) {
    const v = recu.get(k);
    if (!v) continue;
    const propre = LISTES.has(k) ? ecrireListe(lireListe(v).map((x) => x.slice(0, 100))) : v.slice(0, 100);
    if (propre) out.set(k, propre);
  }
  return out.toString();
}

/** Lien vers le Planning avec ces filtres. */
export function lienPlanning(filtres: string): string {
  return filtres ? `/planning?${filtres}` : "/planning";
}

/** Suffixe `retour=…` à ajouter à un lien de l'Affichage ("" sans retour). */
export function paramRetour(filtres: string): string {
  return filtres ? `retour=${encodeURIComponent(filtres)}` : "";
}

/** Ajoute le paramètre `retour` à un chemin (avec ou sans « ? »). */
export function avecRetour(chemin: string, filtres: string): string {
  const p = paramRetour(filtres);
  if (!p) return chemin;
  return `${chemin}${chemin.includes("?") ? "&" : "?"}${p}`;
}

/**
 * Préselection de l'Affichage ouvert depuis le bouton TV du Planning : services
 * cochés = ceux du filtre Service du Planning qui existent (ordre de la liste
 * `ateliersIds`) ; date de référence = aujourd'hui si la semaine regardée au
 * Planning le contient, sinon son lundi. Sans retour (ou sans semaine) : aucun
 * service coché, date du jour.
 */
export function preselectionAffichage(
  filtres: string,
  ateliersIds: readonly string[],
  aujourdhui: string,
): { coches: string[]; date: string } {
  if (!filtres) return { coches: [], date: aujourdhui };
  const recu = new URLSearchParams(filtres);
  const voulus = new Set(lireListe(recu.get("atelier")));
  const coches = ateliersIds.filter((id) => voulus.has(id));
  const date = jourDansSemaine(recu.get("semaine") ?? "", aujourdhui) || aujourdhui;
  return { coches, date };
}
