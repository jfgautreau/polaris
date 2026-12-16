// Changer le quart d'une affectation depuis le Planning (2026-12-16) : vue Par nom
// (panneau de la case) et vue Par poste (menu de la barre). Le poste est gardé, le
// jour aussi ; l'écriture est UN upsert `/api/placement/cell` avec `remplacer: true`
// (jamais « retirer puis poser »). Ces règles disent seulement quel quart griser et
// pourquoi ; le serveur refuse de toute façon un quart hors cycle, fermé par l'ordo
// ou qui casserait la coupure de 11 h.

export type ChangementQuart = {
  /** Quarts du site, dans l'ordre d'affichage. */
  quartsChoix: { code: string; libelle: string }[];
  /** « jour|quart » -> jour_quart.actif ; absent = semaine non initialisée sur ce quart. */
  etatQuart: Record<string, boolean>;
  /** poste -> quarts où il tourne (cf. tourneSurQuart). */
  cycleQuarts: Record<string, string[]>;
};

export const CHANGEMENT_QUART_VIDE: ChangementQuart = { quartsChoix: [], etatQuart: {}, cycleQuarts: {} };

/** Raison qui empêche de passer `posteId` sur le quart `cible` le jour `iso`, ou null. */
export function raisonQuartIndisponible(c: ChangementQuart, posteId: string, iso: string, cible: string): string | null {
  const cycle = c.cycleQuarts[posteId];
  if (cycle && !cycle.includes(cible)) return "le poste ne tourne pas sur ce quart";
  const etat = c.etatQuart[`${iso}|${cible}`];
  if (etat === false) return "quart fermé par l'ordo ce jour-là";
  if (etat === undefined) return "pas de production sur ce quart ce jour-là";
  return null;
}

export type OptionQuart = { code: string; libelle: string; actuel: boolean; raison: string | null };

/** Quarts proposés pour une affectation de `posteId` le jour `iso`, actuellement sur `actuel`. */
export function optionsQuart(c: ChangementQuart, posteId: string, iso: string, actuel: string): OptionQuart[] {
  return c.quartsChoix.map((q) => ({
    code: q.code,
    libelle: q.libelle,
    actuel: q.code === actuel,
    raison: q.code === actuel ? null : raisonQuartIndisponible(c, posteId, iso, q.code),
  }));
}
