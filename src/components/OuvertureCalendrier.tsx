"use client";

import { useEffect } from "react";

// Un clic n'importe où dans un champ date (pas seulement sur la petite icône)
// ouvre le calendrier natif — HTMLInputElement.showPicker().
//
// Monté UNE fois dans le layout racine : un seul écouteur au niveau du
// document (délégation), qui couvre aussi les champs rendus plus tard
// (modales, lignes ajoutées…).
//
// - Types couverts : date, datetime-local, month, week. PAS `time` : les heures
//   (pendule du Planning, horaires du Référentiel) se tapent au clavier en série,
//   et le sélecteur d'heure de Chrome (colonnes déroulantes) gênerait plus qu'il
//   n'aide.
// - Phase de CAPTURE : un composant qui arrête la propagation (carte de
//   `ModaleDeplacable`, `onClick={e => e.stopPropagation()}`) ne doit pas
//   empêcher l'ouverture.
// - Jamais sur un champ désactivé (`:disabled` couvre aussi un `<fieldset
//   disabled>`, donc `<LectureSeule>`) ni en lecture seule.
// - Clic seulement (souris / tactile, `detail > 0`) : la navigation au clavier
//   (Tab, flèches, saisie des chiffres) reste celle du navigateur.
// - Pas de réouverture en boucle : un second clic sur le même champ alors que
//   le calendrier qu'on vient d'ouvrir l'est encore (le clic sert alors à le
//   refermer) est ignoré ; l'état est oublié au changement de valeur ou à la
//   perte du focus.
// - Échappatoire : attribut `data-sans-calendrier` sur un champ.

const TYPES = new Set(["date", "datetime-local", "month", "week"]);

export default function OuvertureCalendrier() {
  useEffect(() => {
    // Champ dont NOUS avons ouvert le calendrier et qui ne l'a pas encore refermé.
    let ouvert: HTMLInputElement | null = null;

    function oublier(e: Event) {
      if (e.target === ouvert) ouvert = null;
    }

    function onClick(e: MouseEvent) {
      if (e.button !== 0 || e.detail === 0) return;
      const el = e.target;
      if (!(el instanceof HTMLInputElement)) return;
      if (!TYPES.has(el.type)) return;
      if (el.readOnly || el.matches(":disabled")) return;
      if (el.hasAttribute("data-sans-calendrier")) return;
      if (typeof el.showPicker !== "function") return;
      if (ouvert === el) {
        // Ce clic referme le calendrier ouvert juste avant : ne pas le rouvrir.
        ouvert = null;
        return;
      }
      try {
        el.showPicker();
        ouvert = el;
      } catch {
        // Lève si non autorisé (pas d'activation utilisateur, cadre
        // cross-origin…) : on laisse le comportement natif.
      }
    }

    document.addEventListener("click", onClick, true);
    document.addEventListener("change", oublier, true);
    document.addEventListener("focusout", oublier, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("change", oublier, true);
      document.removeEventListener("focusout", oublier, true);
    };
  }, []);

  return null;
}
