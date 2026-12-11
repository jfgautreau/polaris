import { Fragment } from "react";
import { lireListe } from "@/lib/planning-filtres";
import ReportActions from "@/app/bilans/ReportActions";
import { getServerClient } from "@/lib/supabase-server";
import AppHeader from "@/components/AppHeader";
import PageTitle from "@/components/PageTitle";
import ReportAtelierFilter from "@/app/bilans/ReportAtelierFilter";
import ReportQuartFilter from "@/app/bilans/ReportQuartFilter";
import { requireRapportBilan } from "@/lib/permissions";
import { fetchAll } from "@/lib/fetch-all";
import { getNbNiveauxC, getCouleursNiveauxC, getTypesAgenceC } from "@/lib/refdata";
import { couleursNiveau } from "@/lib/couleurs-niveau";
import { INTERIM_BG } from "@/lib/interim";
import FeuilleRouteNav from "./FeuilleRouteNav";
import { chargerPosteQuart, effectifSurQuart, tourneSurQuart } from "@/lib/poste-quart";
import { chargerValidites, actifLe } from "@/lib/referentiel-validite";
import { rotationForWeek, type RotationRef } from "@/lib/rotation";
import HabilitationsToggle from "./HabilitationsToggle";
import {
  calculerGrille,
  construireSemaines,
  lundiIsoDe,
  nbQuartsPostesDe,
  type Atelier,
  type Contrat,
  type MatCell,
  type Personne,
  type Poste,
} from "@/lib/feuille-route-data";

const HORIZON = 24;
const CAT_COULEUR: Record<string, { fg: string; bg: string }> = {
  manager: { fg: "#9333ea", bg: "#f3e8ff" },
  conducteur: { fg: "#4338ca", bg: "#eceafe" },
  operateur: { fg: "#0e7490", bg: "#e2f2f6" },
};

type LigneAtelier = {
  id: string;
  atelier_id: string | null;
  regroupement: string | null;
  poste: { id: string; actif: boolean; categorie: string | null; effectif_requis: number | null; niveau_min_requis: number | null }[];
};

type PlRow = { personne_id: string; jour: string; motif_absence_id: string | null };
type CpRow = { personne_id: string; date_debut: string; date_fin: string | null };
type PcRow = { personne_id: string; competence_id: string; date_expiration: string | null };
type PcReqRow = { poste_id: string; competence_id: string };

export default async function FeuilleRouteReport({
  searchParams,
}: {
  searchParams: Promise<{ atelier?: string; quart?: string; hab?: string; debut?: string }>;
}) {
  const { profile } = await requireRapportBilan("feuille-route");
  const sp = await searchParams;
  const atelier = sp.atelier ?? "";
  // Quart choisi : "" = Tous (besoin = somme des quarts, comportement historique).
  const quartSel = sp.quart ?? "";
  // Bascule habilitations : `hab=off` = mode « ignorées » ; par défaut strict.
  const habilitationStricte = sp.hab !== "off";

  const supabase = await getServerClient();

  // Navigation temporelle (2026-09-23) : `?debut=<lundiISO>` décale la fenêtre
  // de 24 semaines vers le futur pour « aller voir plus loin ». Défaut / borne
  // basse = lundi de la semaine courante (la projection n'a pas de sens dans le
  // passé). `realTodayLundi` sert à ne surligner « aujourd'hui » que s'il tombe
  // dans la fenêtre affichée.
  const realTodayLundi = lundiIsoDe(new Date());
  const debutParam =
    sp.debut && /^\d{4}-\d{2}-\d{2}$/.test(sp.debut) ? lundiIsoDe(new Date(sp.debut + "T00:00:00")) : null;
  const pivotLundi = debutParam && debutParam > realTodayLundi ? debutParam : realTodayLundi;
  const semaines = construireSemaines(pivotLundi, HORIZON);
  const derniereIso = semaines[semaines.length - 1].lundi;
  // Fenêtre absences : du 1er lundi au vendredi de la dernière semaine.
  const finFenetreIso = (() => {
    const d = new Date(derniereIso + "T00:00:00");
    d.setDate(d.getDate() + 4);
    return d.toISOString().slice(0, 10);
  })();

  // Jours ouvrés (Lun→Ven) de chaque semaine de l'horizon : servent à lire
  // l'ordonnancement (jour_quart / ouverture_quart) pour actualiser le besoin
  // des semaines INITIALISÉES (cf. besoin par semaine plus bas).
  const joursOuvresParSemaine: string[][] = semaines.map((s) => {
    const base = new Date(s.lundi + "T00:00:00");
    const out: string[] = [];
    for (let k = 0; k < 5; k++) {
      const d = new Date(base);
      d.setDate(base.getDate() + k);
      out.push(d.toISOString().slice(0, 10));
    }
    return out;
  });
  const joursOuvresIsos = joursOuvresParSemaine.flat();

  const nbNiveaux = await getNbNiveauxC();
  const couleursCfg = await getCouleursNiveauxC();
  const couleurs = couleursNiveau(couleursCfg);
  // Codes de contrat pilotés par agence (intérim, CDI intérimaire…, drapeau
  // avec_agence 0072) : séparent titulaires / intérim dans le Total.
  const agenceCodes = new Set(await getTypesAgenceC());

  const [{ data: atD }, { data: persD }, { data: lignesD }, matD, plD, cpD, pcD, { data: pcrD }, { data: quartsD }, { data: eqRotD }, { data: rrD }, pq, ligneVal, posteVal, jqD, ovD] = await Promise.all([
    supabase.from("atelier").select("id, nom").eq("actif", true).order("ordre_affichage").order("nom").returns<Atelier[]>(),
    supabase.from("personne").select("id, atelier_id, equipe_id, regroupement, type_contrat").eq("statut", "ACTIF").returns<(Personne & { type_contrat: string })[]>(),
    supabase
      .from("ligne")
      .select("id, atelier_id, regroupement, poste(id, actif, categorie, effectif_requis, niveau_min_requis)")
      .eq("actif", true)
      .returns<LigneAtelier[]>(),
    fetchAll<MatCell>(() =>
      supabase.from("matrice").select("personne_id, poste_id, niveau_actuel").order("id").returns<MatCell[]>(),
    ),
    fetchAll<PlRow>(() =>
      supabase
        .from("placement")
        .select("personne_id, jour, motif_absence_id")
        .gte("jour", pivotLundi)
        .lte("jour", finFenetreIso)
        .not("motif_absence_id", "is", null)
        .order("jour")
        .returns<PlRow[]>(),
    ),
    fetchAll<CpRow>(() =>
      supabase.from("contrat_periode").select("personne_id, date_debut, date_fin").order("id").returns<CpRow[]>(),
    ),
    fetchAll<PcRow>(() =>
      supabase.from("personne_competence").select("personne_id, competence_id, date_expiration").order("id").returns<PcRow[]>(),
    ),
    supabase.from("poste_competence_requise").select("poste_id, competence_id").returns<PcReqRow[]>(),
    // Quarts du site + désactivations poste×quart : servent à compter les
    // quarts POSTÉS de chaque poste pour le besoin (matin + après-midi = 2).
    supabase.from("quart").select("code, libelle, creneau, ordre").order("ordre").returns<{ code: string; libelle: string; creneau: string | null; ordre: number }[]>(),
    // Équipes (quart fixe) + références de rotation : résolvent le quart d'une
    // personne (via son équipe) pour chaque semaine, quand un quart est filtré.
    supabase.from("equipe").select("id, quart_fixe").eq("actif", true).returns<{ id: string; quart_fixe: string | null }[]>(),
    supabase.from("rotation_reference").select("semaine, equipe_id, quart_code").returns<RotationRef[]>(),
    chargerPosteQuart(supabase),
    chargerValidites(supabase, "ligne"),
    chargerValidites(supabase, "poste"),
    // Ordonnancement sur les jours ouvrés de l'horizon : jour_quart (quart actif
    // ce jour) + ouverture_quart (ligne ouverte ce quart/jour). Servent au besoin
    // par semaine (semaine initialisée). fetchAll : ouverture_quart peut dépasser
    // 1000 lignes (jours × lignes × quarts).
    fetchAll<{ jour: string; quart_code: string; actif: boolean }>(() =>
      supabase.from("jour_quart").select("jour, quart_code, actif").in("jour", joursOuvresIsos).order("jour").order("quart_code").returns<{ jour: string; quart_code: string; actif: boolean }[]>(),
    ),
    fetchAll<{ jour: string; ligne_id: string; quart_code: string; ouverte: boolean }>(() =>
      supabase.from("ouverture_quart").select("jour, ligne_id, quart_code, ouverte").in("jour", joursOuvresIsos).order("jour").order("ligne_id").order("quart_code").returns<{ jour: string; ligne_id: string; quart_code: string; ouverte: boolean }[]>(),
    ),
  ]);

  // Quarts postés par poste (référentiel) : tous les quarts du site sauf ceux
  // désactivés (`poste_quart`, défaut actif). `journeeCode` = quart pleine
  // journée (sans créneau, plus petit ordre) — même détection que l'ordo.
  const quartCodes = (quartsD ?? []).map((q) => q.code);
  const quartLabel = (quartsD ?? []).find((q) => q.code === quartSel)?.libelle ?? quartSel;
  const journeeCode = [...(quartsD ?? [])].filter((q) => !q.creneau).sort((a, b) => a.ordre - b.ordre)[0]?.code ?? null;
  const nbQuartsDe = (posteId: string): number => {
    const actifs = quartCodes.filter((q) => tourneSurQuart(pq, posteId, q));
    return nbQuartsPostesDe(actifs, journeeCode);
  };
  // Besoin d'un poste = SOMME simple des effectifs par quart. Quart choisi
  // (`quartSel`) : ce quart seul (0 si le poste n'y tourne pas). « Tous » : la
  // somme des quatre quarts → le total réconcilie TOUJOURS avec le détail par
  // quart (une addition = ses parts). Un poste sain tourne soit en journée, soit
  // en quarts postés : la journée ne double-compte donc pas avec matin/après-midi.
  // Si un poste a la journée active EN MÊME TEMPS que des quarts postés, le total
  // le reflète (au lieu de masquer l'anomalie) — c'est un cas à corriger au
  // Référentiel, pas dans le rapport.
  const besoinPosteDe = (posteId: string, posteEff: number): number => {
    const quarts = quartSel ? [quartSel] : quartCodes;
    return quarts.reduce((s, q) => s + effectifSurQuart(pq, posteId, q, posteEff), 0);
  };

  // Postes actifs indexés + rattachement à leur atelier (via ligne). L'atelier_id
  // du POSTE est celui de sa ligne : il sert à ventiler le Besoin et la Cible par
  // service (indépendamment de l'atelier d'affectation des personnes).
  const postes: Poste[] = [];
  const posteLigne = new Map<string, string>(); // posteId -> ligneId (pour ouverture_quart)
  const posteEffDe = new Map<string, number>(); // posteId -> effectif de repli
  for (const l of lignesD ?? []) {
    // Fermeture datée (0071) : ligne fermée dès le début du rapport -> exclue de l'abaque.
    if (!actifLe(ligneVal.get(l.id), pivotLundi)) continue;
    for (const p of l.poste ?? []) {
      if (!p.actif || !actifLe(posteVal.get(p.id), pivotLundi)) continue;
      postes.push({
        id: p.id,
        atelier_id: l.atelier_id,
        actif: true,
        categorie: p.categorie ?? "operateur",
        effectif_requis: p.effectif_requis ?? 0,
        nbQuartsPostes: nbQuartsDe(p.id),
        besoinPoste: besoinPosteDe(p.id, p.effectif_requis ?? 0),
        niveauMin: p.niveau_min_requis ?? 0,
        regroupement: l.regroupement,
      });
      posteLigne.set(p.id, l.id);
      posteEffDe.set(p.id, p.effectif_requis ?? 0);
    }
  }

  // ---- Besoin PAR SEMAINE, actualisé par l'ordonnancement (décision 2026-09-23) ----
  // Pour une semaine INITIALISÉE dans l'ordonnancement (au moins un jour ouvré
  // porte une ligne jour_quart), le besoin hebdo d'une catégorie = le total du
  // JOUR OUVRÉ LE PLUS CHARGÉ (« besoin max ») : pour chaque jour, on somme les
  // effectifs des postes×quarts OUVERTS ce jour-là (jour_quart.actif ET
  // ouverture_quart.ouverte, défaut ouvert), puis on prend le max des 5 jours. Une
  // semaine NON initialisée garde l'abaque référentiel (somme de tous les quarts).
  const quartsPourBesoin = quartSel ? [quartSel] : quartCodes;
  // Pré-calcul par poste : ses (quart, effectif) actifs (>0), respectant le filtre quart.
  const posteQuartsEff = new Map<string, { q: string; eff: number }[]>();
  for (const p of postes) {
    const arr: { q: string; eff: number }[] = [];
    for (const q of quartsPourBesoin) {
      const eff = effectifSurQuart(pq, p.id, q, posteEffDe.get(p.id) ?? 0);
      if (eff > 0) arr.push({ q, eff });
    }
    posteQuartsEff.set(p.id, arr);
  }
  // Ordonnancement indexé.
  const joursOrdo = new Set<string>();
  const actMap = new Map<string, boolean>(); // `${quart}:${jour}` -> actif
  for (const r of jqD) { actMap.set(`${r.quart_code}:${r.jour}`, r.actif); joursOrdo.add(r.jour); }
  const ouvMap = new Map<string, boolean>(); // `${quart}:${ligne}:${jour}` -> ouverte
  for (const r of ovD) ouvMap.set(`${r.quart_code}:${r.ligne_id}:${r.jour}`, r.ouverte);
  // Postes groupés par clé atelier|cat.
  const postesParCle = new Map<string, typeof postes>();
  for (const p of postes) {
    const cle = `${p.atelier_id}|${p.categorie}`;
    (postesParCle.get(cle) ?? postesParCle.set(cle, []).get(cle)!).push(p);
  }
  const abaqueDe = (cle: string) =>
    (postesParCle.get(cle) ?? []).reduce((s, p) => s + (posteQuartsEff.get(p.id) ?? []).reduce((a, x) => a + x.eff, 0), 0);
  const ouvertLe = (q: string, ligneId: string, jour: string) =>
    (actMap.get(`${q}:${jour}`) ?? false) && (ouvMap.get(`${q}:${ligneId}:${jour}`) ?? true);
  const besoinParCleParSemaine = new Map<string, number[]>();
  for (const cle of postesParCle.keys()) {
    const abaque = abaqueDe(cle);
    besoinParCleParSemaine.set(
      cle,
      semaines.map((_, wi) => {
        const jours = joursOuvresParSemaine[wi];
        if (!jours.some((d) => joursOrdo.has(d))) return abaque; // semaine non initialisée
        let mx = 0;
        for (const d of jours) {
          let s = 0;
          for (const p of postesParCle.get(cle) ?? []) {
            const ligneId = posteLigne.get(p.id)!;
            for (const { q, eff } of posteQuartsEff.get(p.id) ?? []) if (ouvertLe(q, ligneId, d)) s += eff;
          }
          if (s > mx) mx = s;
        }
        return mx;
      }),
    );
  }

  // Contrats indexés par personne.
  const contratsParPersonne = new Map<string, Contrat[]>();
  for (const c of cpD) {
    const arr = contratsParPersonne.get(c.personne_id) ?? [];
    arr.push({ personne_id: c.personne_id, date_debut: c.date_debut, date_fin: c.date_fin });
    contratsParPersonne.set(c.personne_id, arr);
  }

  // Jours d'absence par personne (fenêtre).
  const absencesParPersonne = new Map<string, Set<string>>();
  for (const r of plD) {
    if (!r.motif_absence_id) continue;
    let s = absencesParPersonne.get(r.personne_id);
    if (!s) { s = new Set(); absencesParPersonne.set(r.personne_id, s); }
    s.add(r.jour);
  }

  // Habilitations exigées par poste + habilitations de chaque personne.
  const posteCompRequise = new Map<string, string[]>();
  for (const r of pcrD ?? []) {
    const arr = posteCompRequise.get(r.poste_id) ?? [];
    arr.push(r.competence_id);
    posteCompRequise.set(r.poste_id, arr);
  }
  const competencesPersonne = new Map<string, Map<string, string | null>>();
  for (const r of pcD) {
    let m = competencesPersonne.get(r.personne_id);
    if (!m) { m = new Map(); competencesPersonne.set(r.personne_id, m); }
    m.set(r.competence_id, r.date_expiration);
  }

  // Résolveur du quart d'une personne (via son équipe) pour une semaine donnée :
  // quart FIXE de l'équipe s'il existe, sinon la rotation datée de la semaine.
  // Sert au filtre quart pour ne compter que les personnes réellement sur ce quart.
  const quartFixeParEquipe = new Map((eqRotD ?? []).map((e) => [e.id, e.quart_fixe]));
  const rotParSemaine = new Map<string, Record<string, string>>();
  for (const s of semaines) rotParSemaine.set(s.lundi, rotationForWeek(rrD ?? [], s.lundi));
  const quartParPersonne = (equipeId: string | null | undefined, lundi: string): string | null => {
    if (!equipeId) return null;
    const fixe = quartFixeParEquipe.get(equipeId);
    if (fixe) return fixe;
    return rotParSemaine.get(lundi)?.[equipeId] ?? null;
  };

  const personnesInterim = (persD ?? []).map((p) => ({ ...p, interim: agenceCodes.has(p.type_contrat) }));

  const grille = calculerGrille({
    personnes: personnesInterim,
    postes,
    matrice: matD,
    contratsParPersonne,
    absencesParPersonne,
    posteCompRequise,
    competencesPersonne,
    ateliers: atD ?? [],
    ateliersFiltre: atelier ? lireListe(atelier) : null,
    quartFiltre: quartSel || null,
    quartParPersonne,
    semaines,
    nbNiveaux,
    habilitationStricte,
    besoinParCleParSemaine,
  });

  const semainesLabel = grille.semaines.map((s) => `S${String(s.num).padStart(2, "0")}`);
  const todayLundi = realTodayLundi;
  // Regroupement des semaines par année pour la rangée d'en-tête supérieure :
  // les 24 semaines peuvent enjamber le 31 décembre (…S52 2026, S01 2027…).
  const anneeSpans: { annee: number; span: number; firstIdx: number }[] = [];
  grille.semaines.forEach((s, i) => {
    const last = anneeSpans[anneeSpans.length - 1];
    if (last && last.annee === s.annee) last.span++;
    else anneeSpans.push({ annee: s.annee, span: 1, firstIdx: i });
  });

  return (
    <>
      <AppHeader role={profile.role} active="/bilans" />
      <div className="container" style={{ maxWidth: 1500 }}>
        <div className="report-head">
          <div>
            <PageTitle module="bilans">Projection de compétences — feuille de route</PageTitle>
            <div className="sub">
              24 semaines glissantes · comptage <strong>exact</strong> (personne = son niveau MAX par catégorie) · service = <strong>atelier d&apos;affectation</strong> de la personne · variations : absences pleine semaine, expirations d&apos;habilitation, fins de contrat.
            </div>
            <div className="sub" style={{ marginTop: 4 }}>
              {quartSel ? (
                <>
                  <strong>Besoin</strong> = somme, sur les postes actifs de la catégorie <em>dans l&apos;atelier</em>, de l&apos;effectif requis <strong>sur le quart {quartLabel}</strong> (Référentiel) — un poste qui ne tourne pas sur ce quart ne compte pas.{" "}
                  <strong>Total</strong> = seules les personnes dont l&apos;équipe est sur le quart {quartLabel} <em>cette semaine-là</em> (quart fixe ou rotation datée) ; il <strong>varie d&apos;une semaine à l&apos;autre</strong> au fil de la rotation. Une personne sans équipe n&apos;est comptée dans aucun quart.{" "}
                </>
              ) : (
                <>
                  <strong>Besoin</strong> = somme, sur les postes actifs de la catégorie <em>dans l&apos;atelier</em>, de l&apos;effectif requis <strong>de tous les quarts</strong> (Référentiel) : un poste à 1 place tournant matin + après-midi compte 2. « Tous » = la somme des quarts pris séparément.{" "}
                </>
              )}
              Pour une <strong>semaine initialisée dans l&apos;ordonnancement</strong>, le besoin est <strong>actualisé</strong> = besoin du <em>jour ouvré le plus chargé</em> de la semaine (les lignes fermées ce jour-là sont retirées) ; sinon l&apos;abaque référentiel s&apos;applique.{" "}
              Les lignes <strong>Niv&nbsp;1…{nbNiveaux}</strong> comptent le niveau <em>max</em> acquis par personne (compétence, sans seuil). <strong>Total titulaires</strong> = personnes <em>hors intérim</em> <strong>opérationnelles</strong> : elles tiennent au moins un poste de la catégorie (niveau&nbsp;≥&nbsp;niveau minimum requis du poste{habilitationStricte ? " + habilitation valide" : ""}) — donc <strong>Total&nbsp;≤&nbsp;somme des Niv</strong> ; <span style={{ color: "#15803d", fontWeight: 700 }}>vert</span> si ≥ besoin, <span style={{ color: "#b91c1c", fontWeight: 700 }}>rouge</span> sinon. <strong>Total intérim</strong> = intérimaires opérationnels, comptés <em>à part</em> (jaune) — non inclus dans la comparaison au besoin.
            </div>
          </div>
          <ReportActions showPrint={false} />
        </div>

        <ReportAtelierFilter ateliers={atD ?? []} atelier={atelier} />
        <ReportQuartFilter quarts={(quartsD ?? []).map((q) => ({ code: q.code, libelle: q.libelle }))} quart={quartSel} />
        <HabilitationsToggle strict={habilitationStricte} />
        <FeuilleRouteNav debut={pivotLundi} today={realTodayLundi} finIso={derniereIso} />

        {grille.services.length === 0 ? (
          <div className="card"><p className="muted" style={{ margin: 0 }}>Aucune personne dans ce filtre.</p></div>
        ) : (
          grille.services.map((svc) => (
            <div key={svc.atelierId} className="card" style={{ marginBottom: 18, padding: "12px 14px" }}>
              <h2 style={{ margin: "0 0 10px", fontSize: 16 }}>{svc.atelierNom}</h2>
              <table className="matrix" style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
                <colgroup>
                  <col style={{ width: 170 }} />
                  {grille.semaines.map((_, i) => <col key={i} />)}
                </colgroup>
                <thead>
                  {/* Rangée années : une cellule fusionnée par année couverte. */}
                  <tr>
                    <th style={{ padding: "2px 8px", background: "#fff" }}>&nbsp;</th>
                    {anneeSpans.map((a) => (
                      <th
                        key={a.annee}
                        colSpan={a.span}
                        style={{
                          textAlign: "center",
                          fontSize: 11,
                          fontWeight: 700,
                          color: "var(--muted)",
                          padding: "2px 0",
                          background: "#f1f5f9",
                          borderLeft: "1px solid var(--border)",
                        }}
                      >
                        {a.annee}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    <th style={{ textAlign: "left", padding: "4px 8px", fontSize: 12, color: "var(--muted)" }}>&nbsp;</th>
                    {grille.semaines.map((s, i) => (
                      <th
                        key={s.lundi}
                        style={{
                          textAlign: "center",
                          fontSize: 11,
                          fontWeight: 700,
                          padding: "4px 0",
                          background: s.lundi === todayLundi ? "#dbeafe" : "#f8fafc",
                          borderLeft: i === 0 ? "1px solid var(--border)" : "1px solid #eef2f7",
                        }}
                        title={`Lundi ${s.lundi} — S${s.num} / ${s.annee}`}
                      >
                        {semainesLabel[i]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {svc.blocs.map((bloc) => {
                    const cat = CAT_COULEUR[bloc.cat] ?? { fg: "#334155", bg: "#f1f5f9" };
                    return (
                      <Fragment key={`${svc.atelierId}:${bloc.cat}`}>
                        <tr key={`${svc.atelierId}:${bloc.cat}:head`}>
                          <td colSpan={grille.semaines.length + 1} style={{ padding: "8px 8px 4px", fontWeight: 700, fontSize: 13 }}>
                            <span
                              style={{
                                display: "inline-block",
                                background: cat.bg,
                                color: cat.fg,
                                padding: "1px 8px",
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              {bloc.catLabel}
                            </span>
                          </td>
                        </tr>
                        {/* Ligne Besoin : abaque référentiel par défaut, ACTUALISÉ
                            par l'ordonnancement pour les semaines initialisées
                            (max journalier des postes×quarts ouverts). Peut donc
                            varier d'une semaine à l'autre. */}
                        {bloc.besoinParSemaine.some((v) => v > 0) && (
                          <tr key={`${svc.atelierId}:${bloc.cat}:besoin`}>
                            <td
                              style={{ padding: "3px 8px", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", color: "#334155" }}
                              title={quartSel
                                ? `Effectif requis sur le quart ${quartLabel} des postes ${bloc.catLabel.toLowerCase()} actifs de l'atelier. Référentiel par défaut ; pour une semaine initialisée dans l'ordonnancement, besoin du jour ouvré le plus chargé (lignes fermées ce jour retirées).`
                                : `Somme des effectifs de tous les quarts sur les postes ${bloc.catLabel.toLowerCase()} actifs de l'atelier (1 place matin + après-midi = 2). Référentiel par défaut ; pour une semaine initialisée dans l'ordonnancement, besoin du jour ouvré le plus chargé (lignes fermées ce jour retirées).`}
                            >
                              Besoin
                            </td>
                            {grille.semaines.map((s, wi) => {
                              const b = bloc.besoinParSemaine[wi];
                              const ordo = b !== bloc.besoin;
                              return (
                                <td
                                  key={wi}
                                  style={{
                                    textAlign: "center",
                                    fontSize: 12,
                                    fontWeight: 700,
                                    color: "#334155",
                                    background: s.lundi === todayLundi ? "#eff6ff" : "#f8fafc",
                                    borderLeft: wi === 0 ? "1px solid var(--border)" : "1px solid #eef2f7",
                                  }}
                                  title={ordo ? `Besoin ${b} — actualisé par l'ordonnancement (abaque référentiel : ${bloc.besoin})` : `Besoin ${b} (abaque référentiel)`}
                                >
                                  {b}
                                </td>
                              );
                            })}
                          </tr>
                        )}
                        {bloc.niveaux.map((niv, ni) => {
                          const teinte = couleurs[niv.niveau] ?? "#94a3b8";
                          return (
                            <tr key={`${svc.atelierId}:${bloc.cat}:${niv.niveau}`}>
                              <td style={{ padding: "3px 8px", fontSize: 12, whiteSpace: "nowrap" }}>
                                <span
                                  style={{
                                    display: "inline-block",
                                    width: 10,
                                    height: 10,
                                    borderRadius: 999,
                                    background: teinte ?? "#fff",
                                    border: teinte ? undefined : "1px solid #94a3b8",
                                    marginRight: 6,
                                    verticalAlign: "middle",
                                  }}
                                />
                                Niv.&nbsp;{niv.niveau}
                              </td>
                              {niv.parSemaine.map((v, wi) => {
                                const prev = wi > 0 ? niv.parSemaine[wi - 1] : v;
                                const couleurVal =
                                  wi === 0 || v === prev
                                    ? "var(--text)"
                                    : v > prev
                                    ? "#15803d"
                                    : "#b91c1c";
                                return (
                                  <td
                                    key={wi}
                                    style={{
                                      textAlign: "center",
                                      fontSize: 12,
                                      fontWeight: v > 0 ? 700 : 400,
                                      color: v > 0 ? couleurVal : "#cbd5e1",
                                      background: grille.semaines[wi].lundi === todayLundi ? "#eff6ff" : undefined,
                                      borderLeft: ni === 0 && wi === 0 ? "1px solid var(--border)" : "1px solid #eef2f7",
                                    }}
                                    title={wi > 0 && v !== prev ? `${prev} → ${v} (${v > prev ? "+" : ""}${v - prev})` : undefined}
                                  >
                                    {v || "·"}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                        {/* Total TITULAIRES : personnes compétentes hors intérim,
                            comparées au besoin (vert ≥ besoin, rouge sinon).
                            L'intérim est compté à part sur la ligne suivante. */}
                        <tr style={{ borderTop: "2px solid #cbd5e1" }}>
                          <td
                            style={{ padding: "3px 8px", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap" }}
                            title={`Titulaires ${bloc.catLabel.toLowerCase()} OPÉRATIONNELS, hors intérim, chacun compté une fois : comptés seulement s'ils peuvent tenir AU MOINS UN poste de la catégorie (niveau ≥ niveau minimum requis de ce poste au Référentiel${habilitationStricte ? " + habilitation valide" : ""}). Une personne compétente mais sous le niveau min de tous ses postes n'est PAS comptée (elle reste dans les lignes Niv). Vert si ≥ besoin de la semaine, rouge sinon.`}
                          >
                            Total titulaires
                          </td>
                          {grille.semaines.map((s, wi) => {
                            const v = bloc.totalTitulaires[wi];
                            const besoinSem = bloc.besoinParSemaine[wi];
                            const suffisant = v >= besoinSem;
                            return (
                              <td
                                key={wi}
                                style={{
                                  textAlign: "center",
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: "#fff",
                                  background: suffisant ? "#15803d" : "#b91c1c",
                                  borderLeft: wi === 0 ? "1px solid var(--border)" : "1px solid rgba(255,255,255,0.35)",
                                  outline: s.lundi === todayLundi ? "2px solid #1d4ed8" : undefined,
                                  outlineOffset: -2,
                                }}
                                title={`${v} titulaire(s) compétent(s) / besoin ${besoinSem}${suffisant ? "" : ` — manque ${besoinSem - v}`}`}
                              >
                                {v}
                              </td>
                            );
                          })}
                        </tr>
                        {/* Total INTÉRIM : informatif (jaune intérim), compté à
                            part — non inclus dans la comparaison au besoin.
                            Rendu seulement si la catégorie compte des intérimaires. */}
                        {bloc.totalInterim.some((v) => v > 0) && (
                          <tr>
                            <td
                              style={{ padding: "3px 8px", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", color: "#92400e" }}
                              title={`Intérimaires ${bloc.catLabel.toLowerCase()} OPÉRATIONNELS (tiennent ≥ 1 poste de la catégorie : niveau ≥ niveau minimum requis${habilitationStricte ? " + habilitation valide" : ""}), comptés à part — non inclus dans la comparaison au besoin ci-dessus.`}
                            >
                              Total intérim
                            </td>
                            {grille.semaines.map((s, wi) => {
                              const v = bloc.totalInterim[wi];
                              return (
                                <td
                                  key={wi}
                                  style={{
                                    textAlign: "center",
                                    fontSize: 12,
                                    fontWeight: v > 0 ? 700 : 400,
                                    color: v > 0 ? "#78350f" : "#cbd5e1",
                                    background: v > 0 ? INTERIM_BG : (s.lundi === todayLundi ? "#eff6ff" : undefined),
                                    borderLeft: wi === 0 ? "1px solid var(--border)" : "1px solid #eef2f7",
                                  }}
                                  title={`${v} intérimaire(s) compétent(s)`}
                                >
                                  {v || "·"}
                                </td>
                              );
                            })}
                          </tr>
                        )}
                        {/* Sous-totaux par regroupement de lignes (0069) : « en
                            plus », sous chaque catégorie. Effectif ventilé par
                            personne.regroupement, besoin par ligne.regroupement.
                            Rendu seulement si le service a des regroupements. */}
                        {(() => {
                          const regs = (bloc.regroupements ?? []).filter((e) => e.besoin > 0 || e.parSemaine.some((v) => v > 0));
                          if (regs.length === 0) return null;
                          return (
                            <>
                              <tr>
                                <td colSpan={grille.semaines.length + 1} style={{ padding: "6px 8px 2px", fontSize: 11, color: "var(--muted)", fontStyle: "italic" }}>
                                  Détail par regroupement
                                </td>
                              </tr>
                              {regs.map((e) => (
                                <tr key={`${svc.atelierId}:${bloc.cat}:reg:${e.nom ?? "_sans"}`}>
                                  <td
                                    style={{ padding: "2px 8px 2px 18px", fontSize: 11, whiteSpace: "nowrap", color: e.nom ? "#334155" : "var(--muted)" }}
                                    title={e.besoin > 0 ? `Besoin ${e.besoin} pour ce regroupement` : undefined}
                                  >
                                    ↳ {e.label}
                                    {e.besoin > 0 ? <span style={{ color: "var(--muted)", fontWeight: 400 }}> (bes.&nbsp;{e.besoin})</span> : null}
                                  </td>
                                  {e.parSemaine.map((v, wi) => {
                                    const couleur = e.besoin > 0 ? (v >= e.besoin ? "#15803d" : "#b91c1c") : "#64748b";
                                    return (
                                      <td
                                        key={wi}
                                        style={{
                                          textAlign: "center",
                                          fontSize: 11,
                                          fontWeight: v > 0 ? 700 : 400,
                                          color: v > 0 ? couleur : "#cbd5e1",
                                          background: grille.semaines[wi].lundi === todayLundi ? "#eff6ff" : undefined,
                                          borderLeft: wi === 0 ? "1px solid var(--border)" : "1px solid #eef2f7",
                                        }}
                                        title={e.besoin > 0 ? `${v} / besoin ${e.besoin}` : `${v}`}
                                      >
                                        {v || "·"}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </>
                          );
                        })()}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))
        )}
      </div>
    </>
  );
}
