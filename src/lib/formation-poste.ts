// Formation sur poste (« Formation atelier », migration 0100, 2026-12-10).
//
// Un motif d'absence coché « Formation sur poste » dans Param. RH
// (`motif_absence.formation_poste`) fait proposer, par la pendule du Planning,
// un poste du site (`horaire_exception.poste_id`). La personne en formation
// apparaît alors DANS la tuile de ce poste au Placement et sur la ligne du poste
// de l'Affichage par poste, marquée « formation », SANS compter dans l'effectif
// présent ni le besoin : elle reste une absence (placement.motif_absence_id).
//
// Règles pures (testées, src/lib/formation-poste.test.ts) :
//   - liste des postes proposés par la pendule (service → ligne → poste, ouverts ce jour) ;
//   - qui est en formation sur quel poste, un jour donné (motif ET poste de la pendule) ;
//   - sur quel quart la montrer : l'absence ne porte pas de quart, on prend celui
//     de son équipe ce jour-là (quart fixe, sinon rotation) s'il fait partie du
//     cycle du poste ; à défaut, tous les quarts où le poste tourne.

import { actifLe, type Validite } from "./referentiel-validite";

// ─── Pendule : postes proposés ────────────────────────────────────────────────

export type OptionPosteFormation = {
  id: string;
  /** Nom du poste. */
  libelle: string;
  /** Nom court (à défaut le nom) : petit texte de la case du Planning. */
  court: string;
  /** « Service · Ligne » : groupe du menu déroulant. */
  groupe: string;
  /** Bornes de validité combinées (ligne ET poste), null = sans borne. */
  ouvre: string | null;
  ferme: string | null;
};

type LigneSource = {
  id: string;
  nom: string;
  actif: boolean;
  ordre_affichage: number | null;
  atelier_id: string | null;
  poste: { id: string; nom: string; nom_court?: string | null; actif: boolean; ordre_affichage: number | null; zone_attente?: boolean | null }[];
};
type AtelierSource = { id: string; nom: string; ordre_affichage: number | null };

const plusTard = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
const plusTot = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
const parOrdre = <T extends { ordre_affichage: number | null; nom: string }>(a: T, b: T) =>
  (a.ordre_affichage ?? 0) - (b.ordre_affichage ?? 0) || a.nom.localeCompare(b.nom);

/**
 * Postes proposables par la pendule : postes actifs de lignes actives d'un
 * service actif (présent dans `ateliers`), hors zone d'attente, classés par
 * service (N° d'affichage puis nom), ligne puis poste. Les dates d'ouverture /
 * fermeture sont gardées pour filtrer par jour (`postesProposes`).
 */
export function optionsPostesFormation(
  lignes: LigneSource[],
  ateliers: AtelierSource[],
  validiteLigne: Map<string, Validite>,
  validitePoste: Map<string, Validite>,
): OptionPosteFormation[] {
  const ateliersTries = [...ateliers].sort(parOrdre);
  const out: OptionPosteFormation[] = [];
  for (const a of ateliersTries) {
    const ls = lignes.filter((l) => l.actif && l.atelier_id === a.id).sort(parOrdre);
    for (const l of ls) {
      const vl = validiteLigne.get(l.id);
      for (const p of [...l.poste].sort(parOrdre)) {
        if (!p.actif || p.zone_attente) continue;
        const vp = validitePoste.get(p.id);
        out.push({
          id: p.id,
          libelle: p.nom,
          court: (p.nom_court ?? "").trim() || p.nom,
          groupe: `${a.nom} · ${l.nom}`,
          ouvre: plusTard(vl?.date_ouverture ?? null, vp?.date_ouverture ?? null),
          ferme: plusTot(vl?.date_fermeture ?? null, vp?.date_fermeture ?? null),
        });
      }
    }
  }
  return out;
}

/** Options ouvertes le jour `iso`, groupées dans l'ordre ; le poste déjà choisi reste proposé. */
export function postesProposes(
  options: OptionPosteFormation[],
  iso: string,
  choisi = "",
): { groupe: string; postes: OptionPosteFormation[] }[] {
  const groupes: { groupe: string; postes: OptionPosteFormation[] }[] = [];
  for (const o of options) {
    if (o.id !== choisi && !actifLe({ date_ouverture: o.ouvre, date_fermeture: o.ferme }, iso)) continue;
    const dernier = groupes[groupes.length - 1];
    if (dernier && dernier.groupe === o.groupe) dernier.postes.push(o);
    else groupes.push({ groupe: o.groupe, postes: [o] });
  }
  return groupes;
}

/**
 * Poste à enregistrer avec la pendule d'un jour : celui choisi si le motif du
 * jour est « Formation sur poste », sinon null (le poste d'un autre motif est
 * remis à vide).
 */
export function posteAEnregistrer(motifDuJour: string | null | undefined, motifsFormation: Set<string>, posteChoisi: string | null | undefined): string | null {
  const p = (posteChoisi ?? "").trim();
  return p && motifDuJour && motifsFormation.has(motifDuJour) ? p : null;
}

// ─── Qui est en formation sur quel poste ──────────────────────────────────────

/**
 * Personnes en formation sur un poste : clé « personne:jour » → poste. Il faut
 * les DEUX : une case du jour portant un motif « Formation sur poste », et une
 * pendule du même jour qui désigne un poste. Un poste resté sur la pendule après
 * un changement de motif est ignoré.
 */
export function formationsSurPoste(
  placements: { personne_id: string; jour: string; motif_absence_id: string | null }[],
  exceptions: { personne_id: string; jour: string; poste_id: string | null }[],
  motifsFormation: Set<string>,
): Map<string, string> {
  const enFormation = new Set<string>();
  for (const p of placements)
    if (p.motif_absence_id && motifsFormation.has(p.motif_absence_id)) enFormation.add(`${p.personne_id}:${p.jour}`);
  const out = new Map<string, string>();
  for (const e of exceptions) {
    const k = `${e.personne_id}:${e.jour}`;
    if (e.poste_id && enFormation.has(k)) out.set(k, e.poste_id);
  }
  return out;
}

// ─── Sur quel quart ───────────────────────────────────────────────────────────

/** Quart de l'équipe ce jour-là : quart fixe, sinon rotation de la semaine ; null sans équipe. */
export function quartDeLEquipe(
  equipeId: string | null | undefined,
  quartsFixes: Map<string, string | null>,
  rotationSemaine: Record<string, string>,
): string | null {
  if (!equipeId) return null;
  return quartsFixes.get(equipeId) || rotationSemaine[equipeId] || null;
}

/**
 * Quarts où montrer la personne en formation sur ce poste : le quart de son
 * équipe s'il fait partie du cycle du poste ; à défaut (sans équipe, ou poste
 * qui ne tourne pas sur ce quart) tous les quarts où le poste tourne.
 */
export function quartsDeLaFormation(quartEquipe: string | null | undefined, quartsDuPoste: string[]): string[] {
  if (quartEquipe && quartsDuPoste.includes(quartEquipe)) return [quartEquipe];
  return quartsDuPoste;
}

/** La personne en formation figure-t-elle sur ce quart ? */
export const formationSurQuart = (quart: string, quartEquipe: string | null | undefined, quartsDuPoste: string[]): boolean =>
  quartsDeLaFormation(quartEquipe, quartsDuPoste).includes(quart);
