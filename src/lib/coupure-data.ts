// Lectures de la coupure de 11 h (règles pures : src/lib/coupure.ts).
//
// Période travaillée d'une personne un jour :
//   - affectation sur poste : horaire AFFICHÉ (src/lib/horaires.ts — pendule >
//     temps partiel > place > poste, variante après une nuit) ;
//   - absence (Formation…) : horaire saisi à la pendule ce jour-là, s'il a ses
//     deux bornes ;
//   - NT, TP, case vide, horaire incomplet : rien (pas de contrôle).
// Toutes les lectures sont bornées au site ; le client reçu est celui de l'appelant
// (RLS pour un chef d'équipe, service_role pour une écriture complète).
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "@/lib/fetch-all";
import { getHorairesPlaceC, getHorairesPosteC } from "@/lib/refdata";
import { chargerNuitsAvant } from "@/lib/nuit-avant-data";
import { resoudreHoraire, type HM, type HorairePlace, type MapsHoraire, type TpCfg } from "@/lib/horaires";
import type { QuartRef } from "@/lib/quarts";
import { decalerIso, defautsDuJour, messageRefusCoupure, periode, type DefautCoupure, type Periode, type VoisinsCoupure } from "@/lib/coupure";

export type LigneCoupure = {
  personne_id: string;
  jour: string;
  poste_id: string | null;
  quart_code: string | null;
  numero_rotation: string | null;
  motif_absence_id: string | null;
};
export type ExcCoupure = { personne_id: string; jour: string; debut: string | null; fin: string | null };

export type ContexteCoupure = {
  maps: MapsHoraire;
  quarts: QuartRef[];
  /** `${personne}:${iso}` -> ligne de placement (poste ou absence). */
  lignes: Map<string, LigneCoupure>;
};

const cle = (p: string, iso: string) => `${p}:${iso}`;

/** Jours du premier − 1 au dernier + 1, tous (week-end compris). */
export function joursEtendus(isos: string[]): string[] {
  if (!isos.length) return [];
  const tri = [...isos].sort();
  const out: string[] = [];
  for (let d = decalerIso(tri[0], -1); d <= decalerIso(tri[tri.length - 1], 1); d = decalerIso(d, 1)) out.push(d);
  return out;
}

/**
 * Charge de quoi calculer les périodes sur `isos`.
 * `personneIds` (liste COURTE) borne les lectures à ces personnes.
 * `deja` : placements / pendules déjà lus par l'écran pour `deja.isos` (aucune
 * relecture de ces jours-là).
 */
export async function chargerContexteCoupure(
  supabase: SupabaseClient,
  o: {
    siteId: string;
    quarts: QuartRef[];
    isos: string[];
    personneIds?: string[];
    deja?: { isos: string[]; lignes: LigneCoupure[]; exc: ExcCoupure[] };
  },
): Promise<ContexteCoupure> {
  const { siteId, quarts, personneIds } = o;
  const dejaIsos = new Set(o.deja?.isos ?? []);
  const aLire = o.isos.filter((iso) => !dejaIsos.has(iso));
  // Liste de personnes : « id IN (…) », sinon toutes (filtre neutre).
  const persCol = personneIds ? personneIds : null;

  const [lignesLues, excLues, tpLus, horaires, places, nuits] = await Promise.all([
    aLire.length
      ? fetchAll<LigneCoupure>(() => {
          let q = supabase
            .from("placement")
            .select("personne_id, jour, poste_id, quart_code, numero_rotation, motif_absence_id")
            .eq("site_id", siteId)
            .in("jour", aLire)
            .or("poste_id.not.is.null,motif_absence_id.not.is.null");
          if (persCol) q = q.in("personne_id", persCol);
          return q.order("id").returns<LigneCoupure[]>();
        })
      : Promise.resolve([] as LigneCoupure[]),
    aLire.length
      ? fetchAll<ExcCoupure>(() => {
          let q = supabase
            .from("horaire_exception")
            .select("personne_id, jour, debut, fin")
            .eq("site_id", siteId)
            .in("jour", aLire);
          if (persCol) q = q.in("personne_id", persCol);
          return q.order("personne_id").order("jour").returns<ExcCoupure[]>();
        })
      : Promise.resolve([] as ExcCoupure[]),
    (() => {
      let q = supabase.from("personne").select("id, tp_config").eq("site_id", siteId).eq("temps_partiel", true);
      if (persCol) q = q.in("id", persCol);
      return q.returns<{ id: string; tp_config: TpCfg | null }[]>();
    })(),
    getHorairesPosteC(),
    getHorairesPlaceC(),
    chargerNuitsAvant(supabase, siteId, o.isos),
  ]);

  const horMap = new Map<string, HM>();
  const apresNuitMap = new Map<string, HM>();
  for (const h of horaires) {
    horMap.set(`${h.poste_id}:${h.quart_code}:${h.jour}`, { debut: h.debut, fin: h.fin });
    if (h.debut_apres_nuit || h.fin_apres_nuit)
      apresNuitMap.set(`${h.poste_id}:${h.quart_code}:${h.jour}`, { debut: h.debut_apres_nuit, fin: h.fin_apres_nuit });
  }
  const placeMap = new Map<string, HorairePlace>();
  for (const h of places) placeMap.set(`${h.poste_id}:${h.quart_code}:${h.numero}`, { debut: h.debut, fin: h.fin, debutN: h.debut_apres_nuit, finN: h.fin_apres_nuit });
  const excMap = new Map<string, HM>();
  for (const e of [...(o.deja?.exc ?? []), ...excLues]) excMap.set(cle(e.personne_id, e.jour), { debut: e.debut, fin: e.fin });
  const tpCfgMap = new Map<string, TpCfg>();
  for (const r of tpLus.data ?? []) if (r.tp_config) tpCfgMap.set(r.id, r.tp_config);

  const lignes = new Map<string, LigneCoupure>();
  for (const l of [...(o.deja?.lignes ?? []), ...lignesLues])
    if (l.poste_id || l.motif_absence_id) lignes.set(cle(l.personne_id, l.jour), l);

  return {
    maps: { horMap, excMap, tpCfgMap, apresNuitMap, nuitAvant: nuits.parPoste, placeMap },
    quarts,
    lignes,
  };
}

/** Période travaillée d'une ligne, ou null (rien à contrôler). */
export function periodeDeLigne(ctx: ContexteCoupure, l: LigneCoupure | null | undefined): Periode | null {
  if (!l) return null;
  if (l.poste_id) {
    const h = resoudreHoraire(ctx.maps, ctx.quarts, l.personne_id, l.poste_id, l.quart_code, l.jour, l.numero_rotation);
    return periode(l.jour, h.debut, h.fin);
  }
  if (l.motif_absence_id) {
    const e = ctx.maps.excMap.get(cle(l.personne_id, l.jour));
    return periode(l.jour, e?.debut, e?.fin);
  }
  return null;
}

/**
 * Défauts d'une affectation ENVISAGÉE (`ligne`), face à la veille et au lendemain
 * enregistrés. `hypothese(iso)` remplace la ligne d'un jour voisin (undefined =
 * celle de la base, null = plus rien ce jour-là) : jour source d'un déplacement,
 * jours d'une même recopie.
 */
export function defautsAffectation(
  ctx: ContexteCoupure,
  ligne: LigneCoupure,
  hypothese?: (iso: string) => LigneCoupure | null | undefined,
): DefautCoupure[] {
  const p = periodeDeLigne(ctx, ligne);
  if (!p) return [];
  return defautsDuJour(ligne.jour, p, (iso) => {
    const h = hypothese?.(iso);
    return periodeDeLigne(ctx, h === undefined ? ctx.lignes.get(cle(ligne.personne_id, iso)) : h);
  });
}

/** Contexte d'UNE personne autour d'un jour (veille, jour, lendemain) : routes d'écriture. */
export function chargerCoupurePersonne(supabase: SupabaseClient, siteId: string, quarts: QuartRef[], personneId: string, jour: string) {
  return chargerContexteCoupure(supabase, { siteId, quarts, isos: joursEtendus([jour]), personneIds: [personneId] });
}

/**
 * Refus d'une affectation sur poste qui casserait la coupure (null = conforme).
 * `retires` : jours de la même personne vidés par la même opération (source d'un
 * déplacement). `lot` : jours écrits par la même recopie, avec la même valeur —
 * on les juge sur cette valeur, pas sur l'ancienne (une semaine passée du matin
 * à l'après-midi ne se bloque pas elle-même).
 */
export function refusCoupure(
  ctx: ContexteCoupure,
  ligne: LigneCoupure,
  o: { retires?: string[]; lot?: string[] } = {},
): { message: string; defauts: DefautCoupure[]; periode: Periode | null; voisins: VoisinsCoupure } | null {
  const retires = new Set(o.retires ?? []);
  const lot = new Set((o.lot ?? []).filter((iso) => iso !== ligne.jour));
  const hypothese = (iso: string) =>
    retires.has(iso) ? null : lot.has(iso) ? { ...ligne, jour: iso, numero_rotation: null } : undefined;
  const defauts = defautsAffectation(ctx, ligne, hypothese);
  if (!defauts.length) return null;
  // Détail pour l'écran (Planning) : période qui aurait été appliquée et périodes
  // voisines, pour nommer les heures et contrôler un nouvel horaire à la frappe.
  const voisin = (iso: string) => {
    const h = hypothese(iso);
    return periodeDeLigne(ctx, h === undefined ? ctx.lignes.get(cle(ligne.personne_id, iso)) : h);
  };
  return {
    message: messageRefusCoupure(ligne.jour, defauts),
    defauts,
    periode: periodeDeLigne(ctx, ligne),
    voisins: { veille: voisin(decalerIso(ligne.jour, -1)), lendemain: voisin(decalerIso(ligne.jour, 1)) },
  };
}

/**
 * Contexte où la personne porte, ce jour-là, l'horaire spécifique `horaire`
 * (pendule saisie avec l'affectation, Planning) : on juge l'affectation sur lui.
 */
export function avecHoraire(ctx: ContexteCoupure, personneId: string, jour: string, horaire: HM): ContexteCoupure {
  const excMap = new Map(ctx.maps.excMap);
  excMap.set(cle(personneId, jour), horaire);
  return { ...ctx, maps: { ...ctx.maps, excMap } };
}

/**
 * Refus d'un changement de pendule (horaire spécifique) sur `jours` : `nouvel`
 * = nouvel horaire (null = pendule effacée, retour à l'horaire standard). Refusé
 * seulement s'il AGGRAVE la coupure (un repos plus court qu'avant sous 11 h) :
 * changer le commentaire d'un jour déjà en défaut reste permis.
 */
export function refusPendule(
  ctx: ContexteCoupure,
  personneId: string,
  jours: string[],
  nouvel: HM | null,
): { message: string; defauts: DefautCoupure[]; jour: string } | null {
  const excApres = new Map(ctx.maps.excMap);
  for (const j of jours) {
    if (nouvel) excApres.set(cle(personneId, j), nouvel);
    else excApres.delete(cle(personneId, j));
  }
  const apres: ContexteCoupure = { ...ctx, maps: { ...ctx.maps, excMap: excApres } };
  const pire = (d: DefautCoupure[]) => d.reduce((m, x) => Math.min(m, x.reposMin), Number.POSITIVE_INFINITY);
  for (const j of [...jours].sort()) {
    const l = ctx.lignes.get(cle(personneId, j));
    if (!l) continue;
    const dApres = defautsAffectation(apres, l);
    if (dApres.length && pire(dApres) < pire(defautsAffectation(ctx, l)))
      return {
        jour: j,
        defauts: dApres,
        message: messageRefusCoupure(j, dApres).replace("Affectation refusée", "Horaire refusé"),
      };
  }
  return null;
}

/** Défauts de toutes les lignes chargées sur `isos` : `${personne}:${iso}` -> défauts. */
export function defautsEnregistres(ctx: ContexteCoupure, isos: string[]): Map<string, DefautCoupure[]> {
  const voulus = new Set(isos);
  const out = new Map<string, DefautCoupure[]>();
  for (const [k, l] of ctx.lignes) {
    if (!voulus.has(l.jour)) continue;
    const d = defautsAffectation(ctx, l);
    if (d.length) out.set(k, d);
  }
  return out;
}
