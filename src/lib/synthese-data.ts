// Chargement des donnees des deux syntheses de `/bilans/syntheses` :
//   - la vue « 4 semaines » des absences a venir (mini-calendrier jour par jour,
//     hors interimaires) ;
//   - le planning previsionnel des interimaires, groupe par agence, avec la liste
//     des interimaires SANS besoin (non planifies) de chaque agence.
//
// Lecture sous RLS (`getServerClient`) : l'ecran est derriere l'authentification
// et le site courant borne deja chaque table. On garde donc `getServerClient`
// plutot que le client admin — pas de `site_id` a poser a la main (cf.
// isolation-site.test.ts).

import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "@/lib/fetch-all";
import { horaireTxt, type MapsHoraire, type HM, type TpCfg, type HorairePlace } from "@/lib/horaires";
import { chargerNuitsAvant } from "@/lib/nuit-avant-data";
import { estAvecAgence } from "@/lib/interim";
import { contratCouvreLe, type Periode } from "@/lib/personne-statut";
import type { QuartRef } from "@/lib/quarts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = SupabaseClient<any, "public", any>;

// Abreviation courte d'un motif pour la case du mini-calendrier (« Congés payés »
// -> « CP », « Maladie » -> « MAL »). Sert de repere imprimable, la couleur seule
// n'etant pas fiable (impression N&B, daltonisme). Le libelle complet reste en
// info-bulle et dans la legende « Par motif ».
export function abregerMotif(libelle: string): string {
  const mots = libelle.trim().split(/\s+/).filter(Boolean);
  if (mots.length >= 2) return mots.slice(0, 3).map((m) => m[0]).join("").toUpperCase();
  return libelle.trim().slice(0, 3).toUpperCase();
}

// ---------------------------------------------------------------------------
// Absences a venir sur 4 semaines (hors interim) — mini-calendrier jour/jour
// ---------------------------------------------------------------------------

export type CelluleAbsence = {
  motifId: string | null;
  libelle: string;
  couleur: string | null;
  abbr: string;
};
export type LigneAbsence4 = {
  personneId: string;
  nom: string;
  prenom: string;
  atelierId: string | null;
  atelierNom: string;
  equipeNom: string;
  jours: Record<string, CelluleAbsence>; // cle = iso (jour ouvre)
  total: number; // nb de jours absents dans la fenetre affichee
};
export type RecapMotif = {
  motifId: string | null;
  libelle: string;
  couleur: string | null;
  abbr: string;
  personnes: number;
  jours: number;
};
export type Absences4 = { lignes: LigneAbsence4[]; recap: RecapMotif[] };

/**
 * Absences posees sur les `workdayIsos` (jours ouvres des 4 semaines affichees),
 * hors interim. On ne garde que les personnes ayant au moins une absence sur la
 * fenetre. Filtrable par atelier (d'affectation) et par motif.
 *
 * Contrairement a la vue d'origine, on ne reconstruit PAS les periodes completes :
 * le mini-calendrier montre uniquement les jours qui tombent dans la fenetre, jour
 * par jour — c'est une projection, pas un releve historique.
 */
export async function chargerAbsences4Semaines(
  supabase: DB,
  workdayIsos: string[],
  filtreAtelier?: string,
  filtreMotif?: string,
  // Codes de contrat pilotés par agence (0072) : exclus de la vue Absences,
  // comme l'était l'intérim. Repli (undefined) = le seul code INTERIM.
  agenceCodes?: Iterable<string>,
): Promise<Absences4> {
  // 1) Jours d'absence tombant dans la fenetre. fetchAll : au-dela de 1000 lignes,
  //    PostgREST tronque en silence (cf. L8).
  const jours = await fetchAll<{ personne_id: string; jour: string; motif_absence_id: string | null }>(() =>
    supabase
      .from("placement")
      .select("personne_id, jour, motif_absence_id")
      .in("jour", workdayIsos)
      .not("motif_absence_id", "is", null)
      .order("personne_id")
      .order("jour")
      .returns<{ personne_id: string; jour: string; motif_absence_id: string | null }[]>()
  );
  const persIds = [...new Set(jours.map((r) => r.personne_id))];
  if (!persIds.length) return { lignes: [], recap: [] };

  // 2) Details des personnes (on ecarte les interimaires) + tables de libelles.
  const [{ data: persD }, { data: atD }, { data: eqD }, { data: motifD }] = await Promise.all([
    supabase
      .from("personne")
      .select("id, nom, prenom, type_contrat, atelier_id, equipe_id")
      .in("id", persIds)
      .returns<{ id: string; nom: string; prenom: string; type_contrat: string; atelier_id: string | null; equipe_id: string | null }[]>(),
    supabase.from("atelier").select("id, nom").returns<{ id: string; nom: string }[]>(),
    supabase.from("equipe").select("id, nom").returns<{ id: string; nom: string }[]>(),
    supabase.from("motif_absence").select("id, libelle, couleur").returns<{ id: string; libelle: string; couleur: string | null }[]>(),
  ]);
  const persById = new Map((persD ?? []).map((p) => [p.id, p]));
  const atNom = new Map((atD ?? []).map((a) => [a.id, a.nom]));
  const eqNom = new Map((eqD ?? []).map((e) => [e.id, e.nom]));
  const motif = new Map((motifD ?? []).map((m) => [m.id, m]));

  // 3) Cellules par personne / jour (premier motif rencontre pour un jour donne).
  const cellsByPerson = new Map<string, Record<string, CelluleAbsence>>();
  for (const r of jours) {
    const p = persById.get(r.personne_id);
    if (!p || estAvecAgence(p.type_contrat, agenceCodes)) continue;
    if (filtreMotif && r.motif_absence_id !== filtreMotif) continue;
    const cells = cellsByPerson.get(r.personne_id) ?? cellsByPerson.set(r.personne_id, {}).get(r.personne_id)!;
    if (cells[r.jour]) continue; // un seul motif par case
    const m = r.motif_absence_id ? motif.get(r.motif_absence_id) : undefined;
    cells[r.jour] = {
      motifId: r.motif_absence_id,
      libelle: m?.libelle ?? "Absence",
      couleur: m?.couleur ?? null,
      abbr: abregerMotif(m?.libelle ?? "Absence"),
    };
  }

  // 4) Lignes (une par personne conservee) + recap par motif.
  const lignes: LigneAbsence4[] = [];
  const recap = new Map<string, { libelle: string; couleur: string | null; abbr: string; pers: Set<string>; jours: number }>();
  for (const [pid, cells] of cellsByPerson) {
    const p = persById.get(pid);
    if (!p) continue;
    if (filtreAtelier && p.atelier_id !== filtreAtelier) continue;
    const isos = Object.keys(cells);
    if (!isos.length) continue;
    lignes.push({
      personneId: pid,
      nom: p.nom,
      prenom: p.prenom,
      atelierId: p.atelier_id,
      atelierNom: p.atelier_id ? atNom.get(p.atelier_id) ?? "—" : "—",
      equipeNom: p.equipe_id ? eqNom.get(p.equipe_id) ?? "—" : "—",
      jours: cells,
      total: isos.length,
    });
    for (const iso of isos) {
      const c = cells[iso];
      const key = c.motifId ?? "—";
      const cur = recap.get(key) ?? { libelle: c.libelle, couleur: c.couleur, abbr: c.abbr, pers: new Set<string>(), jours: 0 };
      cur.pers.add(pid);
      cur.jours += 1;
      recap.set(key, cur);
    }
  }
  lignes.sort((a, b) => (a.nom + a.prenom).localeCompare(b.nom + b.prenom));

  const recapArr: RecapMotif[] = [...recap.entries()]
    .map(([motifId, v]) => ({ motifId: motifId === "—" ? null : motifId, libelle: v.libelle, couleur: v.couleur, abbr: v.abbr, personnes: v.pers.size, jours: v.jours }))
    .sort((a, b) => b.jours - a.jours);

  return { lignes, recap: recapArr };
}

// ---------------------------------------------------------------------------
// Planning previsionnel des interimaires, par agence
// ---------------------------------------------------------------------------

// atelierCouleur : couleur pastel du service du poste (atelier.couleur, 0093),
// pour l'Excel agence ; null = pas de couleur.
// Absence à motif DÉMASQUÉ (Param. RH, « Motif masqué » décoché, 0098 — Formation,
// Délégation…) : case `absence: true`, atelierNom = libellé du motif, horaire de la
// pendule, commentaire (pendule, à défaut celui de la période). Même règle que la TV.
export type CelluleInterim = {
  posteNom: string;
  atelierNom: string;
  atelierCouleur: string | null;
  distant: boolean;
  horaire: string;
  absence?: boolean;
  commentaire?: string;
  // Horaire saisi à la pendule du Planning ce jour-là : case toujours en gras (2026-12-11).
  pendule?: boolean;
};
export type LigneInterim = {
  personneId: string;
  nom: string;
  prenom: string;
  atelierNom: string; // atelier d'affectation (— si aucun)
  cells: Record<string, CelluleInterim[]>; // cle = iso
};
export type InterimDispo = { personneId: string; nom: string; prenom: string };
export type GroupeAgence = { agence: string; lignes: LigneInterim[]; sansAffectation: InterimDispo[] };

// Où figure un intérimaire dans la synthèse de la semaine (2026-10-20) :
//  - « tableau » : au moins un poste dans la semaine ;
//  - « sans-affectation » : AUCUNE ligne au Planning de la semaine (ni poste, ni
//    JNT, ni NT, ni absence, ni TP) ET un contrat qui couvre au moins un jour de
//    la semaine — ceux dont l'agence doit savoir qu'ils ne sont pas appelés ;
//  - « aucune part » : JNT / absence / NT / TP seuls (la semaine est réglée au
//    Planning), ou aucun contrat sur la semaine (arrivée plus tard, mission finie).
export function placeInterimaire(o: { postes: number; lignesSemaine: number; contrats: Periode[]; jours: string[] }): "tableau" | "sans-affectation" | "aucune" {
  if (o.postes > 0) return "tableau";
  if (o.lignesSemaine > 0) return "aucune";
  return o.jours.some((iso) => contratCouvreLe(o.contrats, iso)) ? "sans-affectation" : "aucune";
}

export async function chargerHorairesInterim(
  supabase: DB,
  weekIsos: string[],
  quarts: QuartRef[],
  // Codes de contrat pilotés par agence (0072) : intérim + CDI intérimaire…
  // Repli (undefined/vide) = le seul code INTERIM historique.
  agenceCodes?: Iterable<string>,
  // Site courant : règle des horaires « après une nuit » (0087).
  siteId?: string,
): Promise<GroupeAgence[]> {
  const codesAgence = [...new Set([...(agenceCodes ?? []), "INTERIM"])];
  // 1) Les personnes pilotées par agence du site (non parties).
  const { data: persD } = await supabase
    .from("personne")
    .select("id, nom, prenom, agence_interim, atelier_id, statut")
    .in("type_contrat", codesAgence)
    .neq("statut", "PARTI")
    .returns<{ id: string; nom: string; prenom: string; agence_interim: string | null; atelier_id: string | null; statut: string }[]>();
  const interims = persD ?? [];
  if (!interims.length) return [];
  const interimIds = interims.map((p) => p.id);

  // 2) Leurs lignes de la semaine — TOUTES (poste, JNT, NT, absence, TP) : seules
  //    celles sur poste s'affichent, les autres disent « déjà réglé au Planning ».
  //    Filtre par jour puis Set en mémoire (pas de longue liste d'ids dans l'URL).
  //    + contrats (personne sans contrat sur la semaine) et tables de resolution.
  const interimSet = new Set(interimIds);
  type LignePl = { personne_id: string; poste_id: string | null; jour: string; quart_code: string | null; numero_rotation: string | null; motif_absence_id: string | null; absence_id: string | null };
  const [lignesSemaine, contratsD, { data: lignesSiteD }, { data: atD }, hor, { data: exc }, { data: tpH }, { data: motifsVisD }] = await Promise.all([
    fetchAll<LignePl>(() =>
      supabase
        .from("placement")
        .select("personne_id, poste_id, jour, quart_code, numero_rotation, motif_absence_id, absence_id")
        .in("jour", weekIsos)
        .order("id")
        .returns<LignePl[]>()
    ),
    fetchAll<{ personne_id: string; date_debut: string | null; date_fin: string | null }>(() =>
      supabase
        .from("contrat_periode")
        .select("personne_id, date_debut, date_fin")
        .order("id")
        .returns<{ personne_id: string; date_debut: string | null; date_fin: string | null }[]>()
    ),
    supabase.from("ligne").select("id, atelier_id, poste(id, nom)").returns<{ id: string; atelier_id: string | null; poste: { id: string; nom: string }[] }[]>(),
    supabase.from("atelier").select("id, nom, couleur").returns<{ id: string; nom: string; couleur: string | null }[]>(),
    fetchAll<{ poste_id: string; quart_code: string; jour: number; debut: string | null; fin: string | null; debut_apres_nuit: string | null; fin_apres_nuit: string | null }>(() =>
      supabase
        .from("horaire_poste")
        .select("poste_id, quart_code, jour, debut, fin, debut_apres_nuit, fin_apres_nuit")
        .order("poste_id")
        .order("quart_code")
        .order("jour")
        .returns<{ poste_id: string; quart_code: string; jour: number; debut: string | null; fin: string | null; debut_apres_nuit: string | null; fin_apres_nuit: string | null }[]>()
    ),
    supabase
      .from("horaire_exception")
      .select("personne_id, jour, debut, fin, motif")
      .in("jour", weekIsos)
      .in("personne_id", interimIds)
      .returns<{ personne_id: string; jour: string; debut: string | null; fin: string | null; motif: string | null }[]>(),
    supabase
      .from("personne")
      .select("id, tp_config")
      .in("id", interimIds)
      .eq("temps_partiel", true)
      .returns<{ id: string; tp_config: TpCfg | null }[]>(),
    // Motifs affichés aux agences (0101, case « Agences » de Param. RH) — distincts
    // de ceux démasqués sur l'Affichage TV (0098). Migration pas encore jouée :
    // repli sur les motifs démasqués (comportement d'avant).
    motifsAgences(supabase),
  ]);

  const lignesInterim = lignesSemaine.filter((r) => interimSet.has(r.personne_id));
  const placements = lignesInterim.filter((r) => r.poste_id);
  const nbLignes = new Map<string, number>();
  for (const r of lignesInterim) nbLignes.set(r.personne_id, (nbLignes.get(r.personne_id) ?? 0) + 1);
  const contratsPar = new Map<string, Periode[]>();
  for (const c of contratsD) if (interimSet.has(c.personne_id)) (contratsPar.get(c.personne_id) ?? contratsPar.set(c.personne_id, []).get(c.personne_id)!).push(c);

  // Poste -> { nom, atelierId } sur tout le site (pret possible vers un autre atelier).
  const posteInfo = new Map<string, { nom: string; atelierId: string | null }>();
  for (const l of lignesSiteD ?? []) for (const p of l.poste ?? []) posteInfo.set(p.id, { nom: p.nom, atelierId: l.atelier_id });
  const atNom = new Map((atD ?? []).map((a) => [a.id, a.nom]));
  const atCouleur = new Map((atD ?? []).map((a) => [a.id, a.couleur]));

  // Maps de resolution d'horaire (cf. src/lib/horaires.ts).
  const horMap = new Map<string, HM>();
  const apresNuitMap = new Map<string, HM>();
  for (const h of hor) {
    horMap.set(`${h.poste_id}:${h.quart_code}:${h.jour}`, { debut: h.debut, fin: h.fin });
    if (h.debut_apres_nuit || h.fin_apres_nuit)
      apresNuitMap.set(`${h.poste_id}:${h.quart_code}:${h.jour}`, { debut: h.debut_apres_nuit, fin: h.fin_apres_nuit });
  }
  const excMap = new Map<string, HM>();
  const excCmt = new Map<string, string>();
  for (const e of exc ?? []) {
    excMap.set(`${e.personne_id}:${e.jour}`, { debut: e.debut, fin: e.fin });
    const c = (e.motif ?? "").trim();
    if (c) excCmt.set(`${e.personne_id}:${e.jour}`, c);
  }
  const tpCfgMap = new Map<string, TpCfg>();
  for (const r of tpH ?? []) if (r.tp_config) tpCfgMap.set(r.id, r.tp_config);
  const nuits = siteId ? await chargerNuitsAvant(supabase, siteId, weekIsos) : null;
  // Horaires par place (0088) des postes occupés.
  const placeMap = new Map<string, HorairePlace>();
  const postesOccupes = [...new Set(placements.map((p) => p.poste_id).filter((x): x is string => !!x))];
  if (postesOccupes.length) {
    const hp = await fetchAll<{ poste_id: string; quart_code: string; numero: string; debut: string | null; fin: string | null; debut_apres_nuit: string | null; fin_apres_nuit: string | null }>(() =>
      supabase
        .from("horaire_place")
        .select("poste_id, quart_code, numero, debut, fin, debut_apres_nuit, fin_apres_nuit")
        .in("poste_id", postesOccupes)
        .order("poste_id")
        .order("quart_code")
        .order("numero")
        .returns<{ poste_id: string; quart_code: string; numero: string; debut: string | null; fin: string | null; debut_apres_nuit: string | null; fin_apres_nuit: string | null }[]>(),
    );
  for (const h of hp) placeMap.set(`${h.poste_id}:${h.quart_code}:${h.numero}`, { debut: h.debut, fin: h.fin, debutN: h.debut_apres_nuit, finN: h.fin_apres_nuit });
  }
  const maps: MapsHoraire = { horMap, excMap, tpCfgMap, apresNuitMap, nuitAvant: nuits?.parPoste, placeMap };

  // 3) Cellules par personne / jour.
  const cellsByPerson = new Map<string, Record<string, CelluleInterim[]>>();
  const persById = new Map(interims.map((p) => [p.id, p]));
  for (const r of placements) {
    if (!r.poste_id) continue;
    const info = posteInfo.get(r.poste_id);
    const cells = cellsByPerson.get(r.personne_id) ?? cellsByPerson.set(r.personne_id, {}).get(r.personne_id)!;
    const arr = (cells[r.jour] ??= []);
    const affId = persById.get(r.personne_id)?.atelier_id ?? null;
    arr.push({
      posteNom: info?.nom ?? "?",
      atelierNom: info?.atelierId ? atNom.get(info.atelierId) ?? "—" : "—",
      atelierCouleur: info?.atelierId ? atCouleur.get(info.atelierId) ?? null : null,
      distant: !!info && info.atelierId !== affId && affId !== null,
      horaire: horaireTxt(maps, quarts, r.personne_id, r.poste_id, r.quart_code, r.jour, r.numero_rotation),
      pendule: !!(excMap.get(`${r.personne_id}:${r.jour}`)?.debut || excMap.get(`${r.personne_id}:${r.jour}`)?.fin),
    });
  }

  // 3 bis) Absences à motif démasqué (Formation…) : une case « motif : horaire »
  //    et son commentaire, pour que l'agence sache où est son intérimaire.
  const libelleVisible = new Map((motifsVisD ?? []).map((m) => [m.id, m.libelle]));
  const absVisibles = lignesInterim.filter((r) => !r.poste_id && r.motif_absence_id && libelleVisible.has(r.motif_absence_id));
  if (absVisibles.length) {
    const absIds = [...new Set(absVisibles.map((r) => r.absence_id).filter((x): x is string => !!x))];
    const cmtPeriode = new Map<string, string>();
    if (absIds.length) {
      const { data: absD } = await supabase
        .from("absence")
        .select("id, commentaire")
        .in("id", absIds)
        .returns<{ id: string; commentaire: string | null }[]>();
      for (const a of absD ?? []) if ((a.commentaire ?? "").trim()) cmtPeriode.set(a.id, a.commentaire!.trim());
    }
    for (const r of absVisibles) {
      const cle = `${r.personne_id}:${r.jour}`;
      const e = excMap.get(cle);
      const cells = cellsByPerson.get(r.personne_id) ?? cellsByPerson.set(r.personne_id, {}).get(r.personne_id)!;
      (cells[r.jour] ??= []).push({
        posteNom: "",
        atelierNom: libelleVisible.get(r.motif_absence_id!) ?? "Absence",
        atelierCouleur: null,
        distant: false,
        horaire: e?.debut || e?.fin ? `${e.debut ?? "?"}-${e.fin ?? "?"}` : "",
        absence: true,
        pendule: !!(e?.debut || e?.fin),
        commentaire: excCmt.get(cle) || (r.absence_id ? cmtPeriode.get(r.absence_id) : undefined) || "",
      });
    }
  }

  // 4) Groupe par agence (cf. placeInterimaire). Une agence n'apparaît que si
  //    l'un de ses intérimaires est au tableau ou « sans affectation » : sa liste
  //    dit alors à l'agence lesquels ne sont pas appelés cette semaine.
  const parAgence = new Map<string, { lignes: LigneInterim[]; sansAffectation: InterimDispo[] }>();
  for (const p of interims) {
    const cells = cellsByPerson.get(p.id);
    const place = placeInterimaire({
      postes: cells ? Object.keys(cells).length : 0,
      lignesSemaine: nbLignes.get(p.id) ?? 0,
      contrats: contratsPar.get(p.id) ?? [],
      jours: weekIsos,
    });
    if (place === "aucune") continue;
    const agence = (p.agence_interim ?? "").trim() || "Agence non renseignée";
    const g = parAgence.get(agence) ?? parAgence.set(agence, { lignes: [], sansAffectation: [] }).get(agence)!;
    if (place === "tableau" && cells) {
      g.lignes.push({
        personneId: p.id,
        nom: p.nom,
        prenom: p.prenom,
        atelierNom: p.atelier_id ? atNom.get(p.atelier_id) ?? "—" : "—",
        cells,
      });
    } else {
      g.sansAffectation.push({ personneId: p.id, nom: p.nom, prenom: p.prenom });
    }
  }

  const groupes: GroupeAgence[] = [...parAgence.entries()]
    .map(([agence, g]) => ({
      agence,
      lignes: g.lignes.sort((a, b) => (a.nom + a.prenom).localeCompare(b.nom + b.prenom)),
      sansAffectation: g.sansAffectation.sort((a, b) => (a.nom + a.prenom).localeCompare(b.nom + b.prenom)),
    }))
    .sort((a, b) => a.agence.localeCompare(b.agence));
  return groupes;
}

/** Motifs dont le libellé sort sur le prévisionnel des agences (0101, repli 0098). */
async function motifsAgences(supabase: DB): Promise<{ data: { id: string; libelle: string }[] }> {
  const r = await supabase.from("motif_absence").select("id, libelle").eq("visible_agences", true).returns<{ id: string; libelle: string }[]>();
  if (!r.error) return { data: r.data ?? [] };
  const r2 = await supabase.from("motif_absence").select("id, libelle").eq("masque_affichage", false).returns<{ id: string; libelle: string }[]>();
  return { data: r2.data ?? [] };
}
