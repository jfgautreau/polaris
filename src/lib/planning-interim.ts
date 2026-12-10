// Fond du nom d'un intérimaire AU PLANNING SEULEMENT (vues Par nom et Par poste,
// décision du 2026-12-10) : jaune commun (INTERIM_BG) pour un homme ou un sexe
// non renseigné, GRIS pour une femme (`personne.sexe` = 'F', migration 0022).
// Tous les autres écrans (Placement, PDF, TV, Personnel…) gardent le jaune seul.
//
// Gris choisi lisible en texte noir et distinct des fonds de case du Planning :
// « hors effectif » (#f1f5f9, très clair) et TP (#e0e7ff, violet pâle).
import { INTERIM_BG } from "@/lib/interim";

export const INTERIM_FEMME_BG = "#cbd5e1"; // ardoise 300

/** Fond du nom au Planning ; `undefined` pour une personne qui n'est pas intérimaire. */
export function fondInterimPlanning(interim: boolean, sexe: string | null | undefined): string | undefined {
  if (!interim) return undefined;
  return sexe === "F" ? INTERIM_FEMME_BG : INTERIM_BG;
}
