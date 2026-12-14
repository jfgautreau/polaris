// Pendule du Planning (2026-12-14) : quand on saisit le DÉBUT, la FIN est
// pré-saisie en gardant la durée de l'horaire de référence (horaire par défaut
// de la case, ou horaire proposé par la fenêtre « Coupure de 11 h »). La fin
// reste modifiable : dès qu'on la touche à la main, elle ne suit plus le début
// (règle tenue par l'appelant). Sans référence complète : rien n'est pré-saisi.
// Un horaire de nuit passe minuit (22:00-06:00 = 8 h) : calcul modulo 24 h.

const HM = /^(\d{2}):(\d{2})$/;

function minutes(hm: string): number | null {
  const m = HM.exec(hm);
  if (!m) return null;
  const h = Number(m[1]);
  const mn = Number(m[2]);
  return h < 24 && mn < 60 ? h * 60 + mn : null;
}

const JOUR = 24 * 60;
const deux = (n: number) => String(n).padStart(2, "0");

/**
 * Fin à pré-saisir pour `debut`, avec la durée de `refDebut`-`refFin`, ou null
 * si l'une des trois heures manque ou n'est pas lisible (« HH:MM »).
 */
export function finSuggeree(debut: string, refDebut: string | null | undefined, refFin: string | null | undefined): string | null {
  const d = minutes(debut);
  const rd = refDebut ? minutes(refDebut) : null;
  const rf = refFin ? minutes(refFin) : null;
  if (d === null || rd === null || rf === null) return null;
  const duree = (((rf - rd) % JOUR) + JOUR) % JOUR;
  if (duree === 0) return null;
  const f = (d + duree) % JOUR;
  return `${deux(Math.floor(f / 60))}:${deux(f % 60)}`;
}
