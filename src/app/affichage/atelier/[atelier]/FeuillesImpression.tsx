"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { FEUILLE_L, FEUILLE_H, ENTETE_H, PIED_H, ECART_H } from "./feuilles-impression";

// Impression de l'affichage TV (2026-11-05) : UNE feuille A3 portrait par section
// (Matin, Après-midi, Nuit), toutes à la même échelle (celle de la plus chargée).
//
// Au `beforeprint` (bouton, impression automatique ou Ctrl+P), chaque
// `.aff-zoom` est mesuré, puis mis à l'échelle par `transform: scale()` (jamais
// `zoom`) ; `afterprint` rend l'écran TV tel quel.
//  - Chaque section cherche d'abord SON échelle optimale : la largeur de mise en
//    page est cherchée par dichotomie jusqu'au point où le tableau réduit touche À
//    LA FOIS le bord droit et le bas. Jamais plus étroit qu'une colonne de jour
//    lisible (JOUR_MIN).
//  - Même mise en page sur toutes les feuilles du service (2026-12-03, décision
//    utilisateur) : on retient la PLUS PETITE de ces échelles (la page la plus
//    chargée) et toutes les feuilles la prennent, avec la même largeur de mise en
//    page — même police, mêmes colonnes, même hauteur de rangée. Une page moins
//    remplie (la Nuit) garde un blanc en bas, sans rangées étirées ni police
//    agrandie. Toute largeur ≥ l'optimum d'une section y tient en hauteur (plus
//    large = moins de retours à la ligne), d'où l'absence de débordement.

// Petite réserve en bas : le rendu imprimé peut dépasser d'un rien la mesure
// faite à l'écran, et la feuille coupe ce qui déborde.
const CIBLE_H = FEUILLE_H - ENTETE_H - ECART_H - PIED_H - 16;
const NOM_W = 260; // colonne des noms (largeur fixe du tableau)
const JOUR_MIN = 120; // colonne de jour la plus étroite admise
// Police plafonnée (2026-12-04, demande utilisateur : « 14 maximum », ramené à 12 le même jour) : une page
// peu remplie ne grossit plus le texte au-delà de 12 pt sur papier. Le texte
// courant du tableau (noms, postes) est à 16 px ; la feuille fait 1044 px pour
// 277 mm, soit 1 px ≈ 0,75 pt. Échelle max = 12 / (16 × 0,75) = 1.
const POLICE_MAX_PT = 12;
const TEXTE_TABLEAU_PX = 16;
const PT_PAR_PX = (277 / 25.4) * 72 / FEUILLE_L; // ≈ 0,75
const ECHELLE_MAX = POLICE_MAX_PT / (TEXTE_TABLEAU_PX * PT_PAR_PX);

/** Échelle optimale d'une section seule (mesure à l'écran). */
function echelleOptimale(zoom: HTMLElement): number {
  const nJours = Math.max(1, (zoom.querySelector("thead tr")?.children.length ?? 2) - 1);
  const wMin = NOM_W + nJours * JOUR_MIN;
  const echelles = (w: number) => {
    zoom.style.width = `${w}px`;
    const h = zoom.scrollHeight || 1;
    return { fl: FEUILLE_L / w, fh: CIBLE_H / h };
  };

  // L'échelle permise par la largeur décroît avec la largeur de mise en page,
  // celle permise par la hauteur croît (moins de retours à la ligne) : l'optimum
  // est leur croisement, ou la largeur minimale si la hauteur n'est pas limitante.
  let w = wMin;
  let e = echelles(w);
  if (e.fh < e.fl) {
    let lo = wMin;
    let hi = Math.max(4000, wMin * 3);
    if (echelles(hi).fh < echelles(hi).fl) {
      w = hi; // contenu démesuré : on prend la plus large, bornée par la hauteur
    } else {
      while (hi - lo > 4) {
        const mid = (lo + hi) / 2;
        const m = echelles(mid);
        if (m.fh >= m.fl) hi = mid;
        else lo = mid;
      }
      w = hi;
    }
    e = echelles(w);
  }
  zoom.style.width = "";
  return Math.min(ECHELLE_MAX, e.fl, e.fh);
}

function ajusterFeuilles(zooms: HTMLElement[]) {
  zooms.forEach(retablirZoom);
  // Sections masquées (aucun élément à mesurer) : hors calcul.
  const visibles = zooms.filter((z) => z.offsetParent);
  if (!visibles.length) return;
  const f = Math.min(...visibles.map(echelleOptimale));
  const largeur = FEUILLE_L / f; // remplit la largeur de la feuille à l'échelle commune
  for (const zoom of visibles) {
    zoom.style.width = `${largeur}px`;
    zoom.style.transformOrigin = "top left";
    zoom.style.transform = `scale(${f})`;
  }
}

function retablirZoom(zoom: HTMLElement) {
  zoom.style.width = "";
  zoom.style.transform = "";
  zoom.style.transformOrigin = "";
}

export default function FeuillesImpression({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const zooms = () => [...(ref.current?.querySelectorAll<HTMLElement>(".aff-zoom") ?? [])];
    const avant = () => {
      // Date et heure d'édition (2026-12-03) : l'instant de l'impression, dans
      // l'en-tête de chaque feuille.
      const maintenant = new Date();
      const texte = `Édité le ${maintenant.toLocaleDateString("fr-FR")} à ${maintenant.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
      ref.current?.querySelectorAll<HTMLElement>(".aff-edition").forEach((el) => (el.textContent = texte));
      ajusterFeuilles(zooms());
    };
    const apres = () => zooms().forEach(retablirZoom);
    window.addEventListener("beforeprint", avant);
    window.addEventListener("afterprint", apres);
    return () => {
      window.removeEventListener("beforeprint", avant);
      window.removeEventListener("afterprint", apres);
    };
  }, []);

  return <div ref={ref}>{children}</div>;
}
