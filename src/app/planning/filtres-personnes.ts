// Filtres « personnes » du Planning (vue Par nom), portés par l'URL :
//   ?interim=1 — intérimaires seulement (types de contrat `avec_agence`) ;
//   ?mgr=1     — managers (poste fixe ou placement sur un poste `manager`) ;
//   ?pend=1    — personnes ayant, sur les jours affichés, une pendule (horaire
//                modifié et / ou commentaire, table `horaire_exception`).
// Les sélecteurs qui reconstruisent l'URL (quart, service, équipe, Conducteurs)
// les reportent par `reporterFiltresPersonnes`, sinon un clic les perdrait.
export const FILTRES_PERSONNES = ["interim", "pend", "mgr"] as const;

export function reporterFiltresPersonnes(p: URLSearchParams): void {
  if (typeof window === "undefined") return;
  const actuels = new URLSearchParams(window.location.search);
  for (const k of FILTRES_PERSONNES) if (actuels.get(k) === "1") p.set(k, "1");
}
