import { addDays, isoDate, isoWeekNumber } from "@/lib/week";

// Règles pures de la frise des semaines du Planning (PlanningNav, 2026-12-15).

export const MOIS_COURTS = ["Janv", "Févr", "Mars", "Avr", "Mai", "Juin", "Juil", "Août", "Sept", "Oct", "Nov", "Déc"];

// `annee` = année ISO de la semaine (celle de son jeudi) : S53 2026 finit le 3 janvier 2027.
export type SemaineFrise = { iso: string; num: number; date: string; annee: number };
export type MoisFrise = { cle: string; libelle: string; nb: number; janvier: boolean };

// Semaines de la frise : `avant` semaines avant le lundi pivot, `apres` après.
export function semainesFrise(lundi: Date, avant: number, apres: number): SemaineFrise[] {
  const out: SemaineFrise[] = [];
  for (let k = -avant; k <= apres; k++) {
    const m = addDays(lundi, k * 7);
    out.push({
      iso: isoDate(m),
      num: isoWeekNumber(m),
      date: `${String(m.getDate()).padStart(2, "0")}/${String(m.getMonth() + 1).padStart(2, "0")}`,
      annee: addDays(m, 3).getFullYear(),
    });
  }
  return out;
}

// Bandeau des mois : une semaine appartient au mois de son jeudi (convention ISO),
// donc aucune semaine n'est coupée. Janvier porte l'année.
export function moisFrise(semaines: SemaineFrise[]): MoisFrise[] {
  const out: MoisFrise[] = [];
  for (const s of semaines) {
    const jeudi = addDays(new Date(`${s.iso}T00:00:00`), 3);
    const y = jeudi.getFullYear();
    const m = jeudi.getMonth();
    const cle = `${y}-${m}`;
    const der = out[out.length - 1];
    if (der && der.cle === cle) der.nb++;
    else out.push({ cle, libelle: m === 0 ? `${MOIS_COURTS[m]} ${y}` : MOIS_COURTS[m], nb: 1, janvier: m === 0 });
  }
  return out;
}

// Rang de la semaine sous la fenêtre pour un défilement donné, borné pour que les
// `fenetre` semaines affichées (3 au Planning, 2 à l'Ordonnancement) existent toutes
// dans la frise.
export function rangSousFenetre(scrollLeft: number, largeur: number, nb: number, fenetre = 3): number {
  return Math.max(0, Math.min(nb - fenetre, Math.round(scrollLeft / largeur)));
}

// Plage affichée sous la frise (2026-12-18) : les numéros de semaine se répètent
// d'une année à l'autre, l'année est donc toujours écrite — une fois si la plage
// tient dans une année (« S10 → S12 2027 »), deux fois sinon (« S52 2026 → S01 2027 »).
export function libellePlage(premiere: SemaineFrise, derniere: SemaineFrise): string {
  return premiere.annee === derniere.annee
    ? `S${premiere.num} → S${derniere.num} ${derniere.annee}`
    : `S${premiere.num} ${premiere.annee} → S${derniere.num} ${derniere.annee}`;
}
