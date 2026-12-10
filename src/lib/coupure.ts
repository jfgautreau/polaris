// Coupure de 11 h entre deux journées de travail (2026-12-08). Règles pures.
//
// On mesure le temps RÉEL entre la fin d'une période travaillée et le début de la
// suivante : du vendredi soir au lundi matin, le samedi et le dimanche comptent
// (aucune alerte) ; seul un jour effectivement travaillé la veille ou le lendemain
// peut faire passer sous 11 h. Une période dont la fin est avant (ou égale à) son
// début finit le LENDEMAIN (nuit 21:00-05:00).
//
// Les périodes sont calculées par `coupure-data.ts` : horaire affiché d'une
// affectation sur poste (src/lib/horaires.ts) et horaire saisi à la pendule sur une
// absence (Formation…). Un horaire incomplet (une seule borne) n'est pas contrôlé.
// Comme une période dure moins de 24 h, seules la veille et le lendemain peuvent
// tomber sous 11 h : on ne regarde qu'eux.

export const REPOS_MIN_HEURES = 11;
const REPOS_MIN = REPOS_MIN_HEURES * 60;

/** Période travaillée, en minutes depuis le 1970-01-01 (calendrier, sans fuseau). */
export type Periode = { debut: number; fin: number };

export type DefautCoupure = {
  /** Jour voisin en cause (iso). */
  avec: string;
  sens: "veille" | "lendemain";
  /** Repos réel en minutes (négatif si les deux périodes se chevauchent). */
  reposMin: number;
};

const HM = /^(\d{1,2}):(\d{2})/;

function minutes(hm: string | null | undefined): number | null {
  const m = HM.exec(hm ?? "");
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function jourNum(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

export function decalerIso(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Période d'un jour à partir de « HH:MM » ; null si une borne manque. */
export function periode(iso: string, debut: string | null | undefined, fin: string | null | undefined): Periode | null {
  const d = minutes(debut);
  const f = minutes(fin);
  if (d === null || f === null) return null;
  const base = jourNum(iso) * 1440;
  return { debut: base + d, fin: base + f + (f <= d ? 1440 : 0) };
}

/**
 * Défauts de coupure du jour `iso` (période `p`) face à la veille et au lendemain.
 * `voisin(iso)` rend la période travaillée d'un autre jour, ou null.
 */
export function defautsDuJour(iso: string, p: Periode, voisin: (iso: string) => Periode | null | undefined): DefautCoupure[] {
  const out: DefautCoupure[] = [];
  const hier = decalerIso(iso, -1);
  const v = voisin(hier);
  if (v && p.debut - v.fin < REPOS_MIN) out.push({ avec: hier, sens: "veille", reposMin: p.debut - v.fin });
  const demain = decalerIso(iso, 1);
  const l = voisin(demain);
  if (l && l.debut - p.fin < REPOS_MIN) out.push({ avec: demain, sens: "lendemain", reposMin: l.debut - p.fin });
  return out;
}

/** Tous les défauts d'une personne, par jour (`${iso}` -> défauts), pour ses périodes. */
export function defautsPersonne(periodes: ReadonlyMap<string, Periode>): Map<string, DefautCoupure[]> {
  const out = new Map<string, DefautCoupure[]>();
  for (const [iso, p] of periodes) {
    const d = defautsDuJour(iso, p, (x) => periodes.get(x));
    if (d.length) out.set(iso, d);
  }
  return out;
}

/** « 8 h », « 8 h 30 », « 0 h » (chevauchement). */
export function libelleRepos(min: number): string {
  const m = Math.max(0, min);
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, "0")}` : `${h} h`;
}

const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
/** « lun. 08/12 ». */
export function libelleJour(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${JOURS[dow]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

/** Texte court d'un défaut : « repos 8 h avec la veille (dim. 07/12) ». */
export function texteDefaut(d: DefautCoupure): string {
  return `repos de ${libelleRepos(d.reposMin)} avec ${d.sens === "veille" ? "la veille" : "le lendemain"} (${libelleJour(d.avec)})`;
}

// ─── Refus détaillé du Planning (2026-12-10) ──────────────────────────────────
// Le refus d'une affectation renvoie, en plus du message, la période qui aurait
// été appliquée et celles de la veille et du lendemain : l'écran en tire une
// phrase nominative et rouvre la pendule préremplie, qu'il contrôle à la frappe.

/** Périodes travaillées autour d'un jour (null = rien à contrôler ce jour-là). */
export type VoisinsCoupure = { veille: Periode | null; lendemain: Periode | null };

/** « HH:MM » d'un instant (minutes depuis 1970, calendrier). */
export function hmDe(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Jour (iso) d'un instant : une nuit qui finit à 05:00 finit le lendemain. */
export function isoDe(min: number): string {
  return new Date(Math.floor(min / 1440) * 86400000).toISOString().slice(0, 10);
}

const JOURS_LONGS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
/** « mardi 08/12 ». */
export function jourLong(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${JOURS_LONGS[dow]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

/** Défauts d'une période envisagée sur `iso`, face à des voisins connus. */
export function defautsAvecVoisins(iso: string, p: Periode, v: VoisinsCoupure): DefautCoupure[] {
  const hier = decalerIso(iso, -1);
  const demain = decalerIso(iso, 1);
  return defautsDuJour(iso, p, (x) => (x === hier ? v.veille : x === demain ? v.lendemain : null));
}

/**
 * Phrase d'un défaut, au nom de la personne :
 * « Paul finit à 21:00 mardi 08/12, ne peut pas commencer à 05:00 mercredi 09/12 :
 *   8 h de repos au lieu de 11 h ».
 */
export function phraseCoupure(nom: string, p: Periode, d: DefautCoupure, v: VoisinsCoupure): string {
  const repos = `${libelleRepos(d.reposMin)} de repos au lieu de ${REPOS_MIN_HEURES} h`;
  const voisin = d.sens === "veille" ? v.veille : v.lendemain;
  if (!voisin) return `${nom} : ${repos} (${texteDefaut(d)})`;
  if (d.sens === "veille")
    return `${nom} finit à ${hmDe(voisin.fin)} ${jourLong(isoDe(voisin.fin))}, ne peut pas commencer à ${hmDe(p.debut)} ${jourLong(isoDe(p.debut))} : ${repos}`;
  return `${nom} commence à ${hmDe(voisin.debut)} ${jourLong(isoDe(voisin.debut))}, ne peut pas finir à ${hmDe(p.fin)} ${jourLong(isoDe(p.fin))} : ${repos}`;
}

/** Message de refus d'une écriture. */
export function messageRefusCoupure(iso: string, defauts: DefautCoupure[]): string {
  return `Coupure de ${REPOS_MIN_HEURES} h non respectée le ${libelleJour(iso)} : ${defauts.map(texteDefaut).join(" ; ")}. Affectation refusée — changez l'horaire (pendule) ou l'affectation voisine.`;
}
