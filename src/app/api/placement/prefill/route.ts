import { NextResponse, type NextRequest } from "next/server";
import { chargerContexteCoupure, defautsAffectation, joursEtendus, type LigneCoupure } from "@/lib/coupure-data";
import { texteDefaut } from "@/lib/coupure";
import { avecLotJournal } from "@/lib/journal-contexte";
import { getAdminClient } from "@/lib/supabase-server";
import { getCurrentProfile } from "@/lib/current-user";
import { canWritePlacementData } from "@/lib/permissions";
import { getQuartsC, getRotationRefsC } from "@/lib/refdata";
import { quartParDefaut, quartJournee, quartOuDefaut } from "@/lib/quarts";
import { quartsDuPoste, quartPourPosteFixe, type PqMap } from "@/lib/poste-quart";
import { rotationForWeek } from "@/lib/rotation";
import { parseMonday, weekDays, dowMon } from "@/lib/week";
import { motifInactivite, type Periode } from "@/lib/personne-statut";
import { addMonthsIso, habValable } from "@/lib/habilitations";
import { parseNumeros } from "@/lib/numeros-rotation";
import { numerosPourSemaine } from "@/lib/numeros-prefill";
import { fetchAll } from "@/lib/fetch-all";
import { isoDate, addDays } from "@/lib/week";

// POST /api/placement/prefill { semaines?: string[], semaine?: string }
// Pré-remplit une (ou plusieurs) semaine(s) affichée(s). Deux passes, dans cet
// ordre — d'où le libellé « TP + postes fixes » du bouton :
//
//   1. TEMPS PARTIEL : matérialise les jours de TP (jour entier off) en vraies
//      lignes `placement.tp`, et pose le marqueur `tp_charge` de la semaine.
//      Une fois la semaine « chargée », le planning n'affiche plus le TP calculé
//      mais ces lignes réelles — désormais DÉPLAÇABLES au glisser-déposer, et le
//      recalcul ne les recrée plus. La règle métier est identique à l'affichage
//      calculé (src/app/planning/page.tsx) : « TP » = journée entière off OU
//      équipe, cette semaine, sur le créneau que la personne ne travaille pas.
//   2. POSTES FIXES : place chaque personne à poste fixe (personne.poste_fixe_id)
//      sur son poste, jours ouvrés lundi→vendredi. ⚠️ Le CYCLE DU POSTE décide du
//      quart (2026-09-28, cf. quartPourPosteFixe) : quart de l'équipe s'il en fait
//      partie ; Journée pour un poste de Journée seule ; sinon la personne n'est
//      PAS placée et la réponse le signale (`nonPlaces`). Avant, seul le quart de
//      l'équipe comptait : un titulaire de RA Fab (poste de Journée) en équipe
//      tournante était posé en Matin / Après-midi, où le poste n'existe pas —
//      invisible au Placement.
//   3. NUMÉROS DE ROTATION (2026-10-15) : sur un poste numéroté, le titulaire
//      reçoit une place (même numéro toute la semaine si possible, son dernier
//      numéro d'abord) au lieu de tomber en « sans numéro » ; les titulaires déjà
//      posés sans numéro sont complétés (seul le numéro est écrit). Surnombre
//      signalé (`sansNumero`).
//
// MODE « JOUR » (2026-11-27, bouton du Placement) : { jour, atelierId, quart }.
// Seuls les titulaires d'un poste fixe de CE service dont le quart, ce jour-là,
// est CE quart sont placés, sur ce seul jour (lundi→vendredi comme la semaine).
// Temps partiel : le marqueur `tp_charge` vaut pour la SEMAINE entière (le poser
// en n'écrivant qu'un jour éteindrait le TP calculé des autres jours). Le premier
// jour pré-affecté d'une semaine pas encore chargée pose donc les TP de TOUTE la
// semaine, pour tout le site, et le marqueur ; ensuite (semaine déjà chargée) le
// TP n'est plus touché : les lignes réelles font foi.
//
// Les deux passes insèrent en `ignoreDuplicates` (onConflict personne,jour) :
// jamais d'écrasement. Faire le TP D'ABORD garantit qu'un jour de TP d'une
// personne à poste fixe reste un TP (le poste fixe saute la case déjà prise).
async function traiterPOST(req: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  // Écriture « complète » (droit Planning OU Placement) : action de masse, client
  // admin. Le chef d'équipe (exclu par canWritePlacementData) ne pré-remplit pas.
  if (!(await canWritePlacementData(profile.role))) {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { semaines?: unknown; semaine?: string; jour?: unknown; atelierId?: unknown; quart?: unknown } | null;
  const siteId = profile.siteId;
  const supabase = getAdminClient();
  try {

  // Lundis demandés : la liste `semaines`, ou le singulier `semaine` (compat).
  // Mode jour : un seul jour, un service, un quart (cf. en-tête).
  const jourSeul = typeof body?.jour === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.jour) ? body.jour : null;
  const atelierSeul = typeof body?.atelierId === "string" ? body.atelierId : null;
  const quartSeul = typeof body?.quart === "string" ? body.quart : null;
  if (jourSeul && (!atelierSeul || !quartSeul)) {
    return NextResponse.json({ error: "Service et quart requis pour pré-affecter un jour." }, { status: 400 });
  }
  const brutes = jourSeul
    ? [isoDate(parseMonday(jourSeul))]
    : Array.isArray(body?.semaines) && body.semaines.length ? body.semaines : [body?.semaine];
  const mondays = [...new Set(brutes.filter((x): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)))];
  if (!mondays.length) return NextResponse.json({ ok: true, crees: 0 });

  // Une seule initialisation par semaine (0104, 2026-12-14) : relancer replaçait
  // les titulaires laissés volontairement vides. Le mode jour (Placement) n'est
  // pas concerné. Colonne absente (0104 pas encore jouée) : pas de verrou.
  if (!jourSeul) {
    const { data: dejaD, error: dejaErr } = await supabase
      .from("tp_charge")
      .select("semaine_lundi, prefill_le")
      .eq("site_id", siteId)
      .in("semaine_lundi", mondays)
      .returns<{ semaine_lundi: string; prefill_le: string | null }[]>();
    const deja = dejaErr ? [] : (dejaD ?? []).filter((r) => r.prefill_le);
    if (deja.length) {
      return NextResponse.json(
        { error: "Semaine déjà initialisée : elle ne peut l'être qu'une fois. Placez à la main les personnes restantes.", dejaInitialisee: deja.map((r) => r.semaine_lundi) },
        { status: 409 },
      );
    }
  }

  const quarts = await getQuartsC();
  const quartDefaut = quartParDefaut(quarts);
  const codeJournee = quartJournee(quarts);
  const quartCodes = quarts.map((q) => q.code);
  if (jourSeul && !quartCodes.includes(quartSeul!)) {
    return NextResponse.json({ error: "Quart inconnu sur ce site." }, { status: 400 });
  }
  const libelleQuart = (code: string) => quarts.find((q) => q.code === code)?.libelle ?? code;
  const rotRefs = await getRotationRefsC();
  const rotByMonday = new Map(mondays.map((m) => [m, rotationForWeek(rotRefs, m)]));

  // Tous les jours (lundi→dimanche) de chaque semaine, + jours ouvrés seuls pour
  // les postes fixes. Le TP peut tomber n'importe quel jour de la semaine.
  const semaines = mondays.map((m) => {
    const jours = weekDays(parseMonday(m));
    return {
      monday: m,
      isosTous: jours.map((j) => j.iso),
      // Mode jour : les postes fixes ne concernent que le jour demandé (le TP, lui,
      // se pose sur la semaine entière).
      isosOuvres: jours.filter((j) => dowMon(j.iso) <= 4 && (!jourSeul || j.iso === jourSeul)).map((j) => j.iso),
    };
  });
  const allIsos = [...new Set(semaines.flatMap((s) => s.isosTous))];
  if (!allIsos.length) return NextResponse.json({ ok: true, crees: 0 });
  const minIso = allIsos.reduce((a, b) => (a < b ? a : b));
  const maxIso = allIsos.reduce((a, b) => (a > b ? a : b));

  // Créneau (demi-journée) d'un quart : matin / aprem / null (plein). Piloté par
  // quart.creneau (0057), plus codé en dur. Best-effort si la colonne manque.
  const { data: quartRows } = await supabase
    .from("quart")
    .select("code, creneau")
    .eq("site_id", siteId)
    .returns<{ code: string; creneau: string | null }[]>();
  const creneauDeQuart = new Map((quartRows ?? []).map((q) => [q.code, q.creneau]));
  const creneauDe = (q?: string | null): "matin" | "aprem" | null => {
    const c = q ? creneauDeQuart.get(q) : null;
    return c === "matin" || c === "aprem" ? c : null;
  };

  // Équipes (quart fixe éventuel).
  const { data: eqD } = await supabase
    .from("equipe")
    .select("id, quart_fixe")
    .eq("site_id", siteId)
    .returns<{ id: string; quart_fixe: string | null }[]>();
  const quartFixe = new Map((eqD ?? []).map((e) => [e.id, e.quart_fixe]));
  const teamQuart = (equipeId: string | null, monday: string): string | null => {
    if (!equipeId) return null;
    return quartFixe.get(equipeId) ?? (rotByMonday.get(monday) ?? {})[equipeId] ?? null;
  };
  const quartDe = (equipeId: string | null, monday: string): string =>
    teamQuart(equipeId, monday) ?? quartDefaut;

  const isoDow = (iso: string) => {
    const d = new Date(iso + "T00:00").getDay();
    return d === 0 ? 7 : d;
  };

  // ---------- Passe 1 : TEMPS PARTIEL ----------
  type TpCfg = { off?: Record<string, string[]> } | null;
  type TpRow = { id: string; personne_id: string; date_debut: string; date_fin: string | null; tp_config: TpCfg };
  const { data: tpPeriodes } = await supabase
    .from("tp_periode")
    .select("id, personne_id, date_debut, date_fin, tp_config")
    .eq("site_id", siteId)
    .lte("date_debut", maxIso)
    .or(`date_fin.is.null,date_fin.gte.${minIso}`)
    .order("date_debut")
    .returns<TpRow[]>();
  const periodesByPers = new Map<string, TpRow[]>();
  for (const p of tpPeriodes ?? [])
    (periodesByPers.get(p.personne_id) ?? periodesByPers.set(p.personne_id, []).get(p.personne_id)!).push(p);

  // Repli personne.tp_config (personnes temps_partiel sans période migrée) +
  // équipe de tout le monde concerné.
  const { data: tpFallback } = await supabase
    .from("personne")
    .select("id, equipe_id, tp_config")
    .eq("site_id", siteId)
    .eq("temps_partiel", true)
    .returns<{ id: string; equipe_id: string | null; tp_config: TpCfg }[]>();
  const equipeDe = new Map<string, string | null>();
  const fallbackMap = new Map<string, TpCfg>();
  for (const r of tpFallback ?? []) {
    equipeDe.set(r.id, r.equipe_id);
    if (!periodesByPers.has(r.id)) fallbackMap.set(r.id, r.tp_config);
  }
  // Équipe des personnes à période mais non temps_partiel (état rare mais possible).
  const sansEquipe = [...periodesByPers.keys()].filter((id) => !equipeDe.has(id));
  if (sansEquipe.length) {
    const { data: extra } = await supabase
      .from("personne")
      .select("id, equipe_id")
      .eq("site_id", siteId)
      .in("id", sansEquipe)
      .returns<{ id: string; equipe_id: string | null }[]>();
    for (const r of extra ?? []) equipeDe.set(r.id, r.equipe_id);
  }

  const configPourJour = (persId: string, iso: string): TpCfg => {
    const periodes = periodesByPers.get(persId);
    if (periodes) {
      for (const p of periodes)
        if (p.date_debut <= iso && (!p.date_fin || p.date_fin >= iso)) return p.tp_config;
      return null; // trou entre périodes = temps plein
    }
    return fallbackMap.get(persId) ?? null;
  };
  const tpPersonIds = new Set([...periodesByPers.keys(), ...fallbackMap.keys()]);

  // ---------- Passe 2 : POSTES FIXES (personnes + poste actif) ----------
  const { data: persFixe } = await supabase
    .from("personne")
    .select("id, nom, prenom, equipe_id, poste_fixe_id, poste:poste_fixe_id(actif, nom, numero_rotation, ligne:ligne_id(atelier_id))")
    .eq("site_id", siteId)
    .not("poste_fixe_id", "is", null)
    .neq("statut", "PARTI")
    .returns<{ id: string; nom: string; prenom: string; equipe_id: string | null; poste_fixe_id: string; poste: { actif: boolean; nom: string; numero_rotation: string | null; ligne: { atelier_id: string } | null } | null }[]>();
  // Mode jour : seuls les postes fixes du service affiché.
  const cibles = (persFixe ?? []).filter((p) => p.poste?.actif !== false && (!jourSeul || p.poste?.ligne?.atelier_id === atelierSeul));

  // Cycle des postes fixes (quarts où ils tournent), borné au site.
  const pqFixe: PqMap = new Map();
  const idsPostesFixes = [...new Set(cibles.map((p) => p.poste_fixe_id))];
  if (idsPostesFixes.length) {
    const { data: pqD, error: pqErr } = await supabase
      .from("poste_quart")
      .select("poste_id, quart_code, actif")
      .eq("site_id", siteId)
      .in("poste_id", idsPostesFixes)
      .returns<{ poste_id: string; quart_code: string; actif: boolean }[]>();
    if (pqErr) return NextResponse.json({ error: `poste_quart: ${pqErr.message}` }, { status: 500 });
    for (const r of pqD ?? []) pqFixe.set(`${r.poste_id}:${r.quart_code}`, { actif: r.actif, effectif: null });
  }

  // Contrats de toutes les personnes concernées (TP + postes fixes) : ne pas
  // placer hors effectif (avant l'arrivée, dans un trou, après le départ).
  const idsContrats = [...new Set([...tpPersonIds, ...cibles.map((p) => p.id)])];
  const contratsDe = new Map<string, Periode[]>();
  if (idsContrats.length) {
    const { data: cpD } = await supabase
      .from("contrat_periode")
      .select("personne_id, date_debut, date_fin")
      .eq("site_id", siteId)
      .in("personne_id", idsContrats)
      .returns<{ personne_id: string; date_debut: string | null; date_fin: string | null }[]>();
    for (const c of cpD ?? [])
      (contratsDe.get(c.personne_id) ?? contratsDe.set(c.personne_id, []).get(c.personne_id)!).push(c as Periode);
  }
  // Statut des personnes concernées : une personne PARTIE sans contrat renseigné
  // ne reçoit rien non plus (règle unique motifInactivite, 2026-09-28).
  const statutDe = new Map<string, string>();
  if (idsContrats.length) {
    const { data: stD } = await supabase
      .from("personne")
      .select("id, statut")
      .eq("site_id", siteId)
      .in("id", idsContrats)
      .returns<{ id: string; statut: string }[]>();
    for (const r of stD ?? []) statutDe.set(r.id, r.statut);
  }
  const dansEffectif = (persId: string, iso: string): boolean =>
    // Contrats connus : un contrat doit couvrir le jour. Sans contrat (données
    // historiques) : on fait confiance, sauf statut PARTI.
    motifInactivite(statutDe.get(persId), contratsDe.get(persId) ?? [], iso) === null;

  // Cases déjà occupées (toutes personnes concernées) : ni TP ni poste fixe ne
  // les touche. Recalcul implicite entre passes via ignoreDuplicates au niveau DB.
  const occ = new Set<string>();
  if (idsContrats.length) {
    const { data: existD } = await supabase
      .from("placement")
      .select("personne_id, jour")
      .eq("site_id", siteId)
      .in("jour", allIsos)
      .in("personne_id", idsContrats)
      .returns<{ personne_id: string; jour: string }[]>();
    for (const r of existD ?? []) occ.add(`${r.personne_id}:${r.jour}`);
  }

  // Mode jour : semaine déjà « chargée » ? Alors les TP réels (déjà dans `occ`)
  // font foi et l'on ne recalcule rien ; sinon c'est le premier jour initialisé de
  // la semaine : ses TP sont posés en entier, comme au Planning.
  let semaineChargee = false;
  if (jourSeul) {
    const { data: tcD, error: tcErr } = await supabase
      .from("tp_charge")
      .select("semaine_lundi")
      .eq("site_id", siteId)
      .in("semaine_lundi", mondays)
      .returns<{ semaine_lundi: string }[]>();
    semaineChargee = !tcErr && (tcD ?? []).length > 0;
  }

  // Construire les lignes TP.
  const tpRows: Record<string, unknown>[] = [];
  for (const persId of semaineChargee ? [] : tpPersonIds) {
    const eq = equipeDe.get(persId) ?? null;
    for (const sem of semaines) {
      for (const iso of sem.isosTous) {
        if (occ.has(`${persId}:${iso}`)) continue;
        const cfg = configPourJour(persId, iso);
        if (!cfg) continue;
        const dayOff = cfg.off?.[String(isoDow(iso))] ?? [];
        if (!dayOff.length) continue;
        const journee = dayOff.includes("matin") && dayOff.includes("aprem");
        const cr = creneauDe(teamQuart(eq, sem.monday));
        const equipeCreneau = !!cr && dayOff.includes(cr);
        if (!(journee || equipeCreneau)) continue;
        if (!dansEffectif(persId, iso)) continue;
        occ.add(`${persId}:${iso}`); // le poste fixe sautera cette case
        tpRows.push({
          personne_id: persId,
          jour: iso,
          tp: true,
          equipe_id: eq,
          created_by: profile.authId,
          site_id: siteId,
        });
      }
    }
  }

  // Contrôle d'habilitation — AFFECTATION AUTOMATIQUE : contrairement à la saisie
  // manuelle (qui propose de forcer via un pop-up), le pré-remplissage NE DEMANDE
  // PAS et NE FORCE PAS. Une personne qui n'a pas (ou plus) les habilitations
  // exigées par son poste fixe n'est simplement pas placée. Contrôle groupé.
  const posteFixeIds = [...new Set(cibles.map((p) => p.poste_fixe_id))];
  const reqByPoste = new Map<string, { competence_id: string; duree: number | null }[]>();
  const compIds = new Set<string>();
  if (posteFixeIds.length) {
    const { data: pcr } = await supabase
      .from("poste_competence_requise")
      .select("poste_id, competence_id, competence:competence_id(duree_validite_mois)")
      .eq("site_id", siteId)
      .in("poste_id", posteFixeIds)
      .returns<{ poste_id: string; competence_id: string; competence: { duree_validite_mois: number | null } | null }[]>();
    for (const r of pcr ?? []) {
      (reqByPoste.get(r.poste_id) ?? reqByPoste.set(r.poste_id, []).get(r.poste_id)!).push({ competence_id: r.competence_id, duree: r.competence?.duree_validite_mois ?? null });
      compIds.add(r.competence_id);
    }
  }
  const detByKey = new Map<string, { obt: string | null; exp: string | null }>();
  if (compIds.size && cibles.length) {
    const { data: det } = await supabase
      .from("personne_competence")
      .select("personne_id, competence_id, date_obtention, date_expiration")
      .eq("site_id", siteId)
      .in("personne_id", cibles.map((p) => p.id))
      .in("competence_id", [...compIds])
      .returns<{ personne_id: string; competence_id: string; date_obtention: string | null; date_expiration: string | null }[]>();
    for (const d of det ?? []) detByKey.set(`${d.personne_id}:${d.competence_id}`, { obt: d.date_obtention, exp: d.date_expiration });
  }
  // Vrai si la personne détient TOUTES les habilitations valides exigées par le poste.
  const habilitePourFixe = (persId: string, posteId: string): boolean =>
    (reqByPoste.get(posteId) ?? []).every((r) => {
      const d = detByKey.get(`${persId}:${r.competence_id}`);
      if (!d) return false;
      const exp = d.exp ?? addMonthsIso(d.obt, r.duree);
      return habValable({ expiration: exp });
    });

  // Quarts fermés par l'ordo (jour_quart.actif = false, 2026-12-16) : aucun poste
  // fixe n'y est posé. Une semaine non initialisée (aucune ligne) reste permise,
  // comme avant. Le TP, qui ne porte pas de quart, est posé quand même.
  // 7 jours × quarts du site par semaine : bien moins de 1000 lignes.
  const { data: jqD, error: jqErr } = await supabase
    .from("jour_quart")
    .select("jour, quart_code")
    .eq("site_id", siteId)
    .eq("actif", false)
    .in("jour", allIsos)
    .returns<{ jour: string; quart_code: string }[]>();
  if (jqErr) return NextResponse.json({ error: `jour_quart: ${jqErr.message}` }, { status: 500 });
  const quartFerme = new Set((jqD ?? []).map((r) => `${r.quart_code}:${r.jour}`));
  // Jours écartés pour cette raison : « quart:jour » -> nombre de titulaires.
  const fermesSautes = new Map<string, number>();

  // Construire les lignes postes fixes.
  const posteRows: Record<string, unknown>[] = [];
  // Titulaires NON placés faute de quart compatible avec le cycle du poste : une
  // entrée par personne et par semaine, renvoyée au client pour être signalée.
  const nonPlaces: { personne: string; poste: string; semaine: string; raison: string }[] = [];
  for (const sem of semaines) {
    for (const p of cibles) {
      // Non habilité(e) pour son poste fixe : on ne le/la place pas (aucun forçage).
      if (!habilitePourFixe(p.id, p.poste_fixe_id)) continue;
      const choix = quartPourPosteFixe({
        quartsPoste: quartsDuPoste(pqFixe, p.poste_fixe_id, quartCodes),
        quartEquipe: quartDe(p.equipe_id, sem.monday),
        quartJournee: codeJournee,
        libelle: libelleQuart,
      });
      if (choix.quart === null) {
        nonPlaces.push({ personne: `${p.nom} ${p.prenom}`, poste: p.poste?.nom ?? "?", semaine: sem.monday, raison: choix.raison });
        continue;
      }
      const q = choix.quart;
      // Mode jour : seulement le quart affiché (les autres quarts ont leur vue).
      if (jourSeul && q !== quartSeul) continue;
      for (const iso of sem.isosOuvres) {
        if (occ.has(`${p.id}:${iso}`)) continue;
        if (!dansEffectif(p.id, iso)) continue;
        if (quartFerme.has(`${q}:${iso}`)) {
          fermesSautes.set(`${q}:${iso}`, (fermesSautes.get(`${q}:${iso}`) ?? 0) + 1);
          continue;
        }
        occ.add(`${p.id}:${iso}`);
        posteRows.push({
          personne_id: p.id,
          jour: iso,
          poste_id: p.poste_fixe_id,
          quart_code: q,
          equipe_id: p.equipe_id ?? null,
          // tp explicite : dans un upsert de lot, PostgREST prend l'union des clés
          // et écrit NULL (pas le DEFAULT) là où une clé manque. Sans ce false, les
          // lignes postes fixes (mêlées aux lignes TP qui portent tp:true) violaient
          // la contrainte NOT NULL de placement.tp.
          tp: false,
          // Place numérotée : posée plus bas (numéros de rotation), null sinon.
          numero_rotation: null,
          created_by: profile.authId,
          site_id: siteId,
        });
      }
    }
  }

  // ---------- Numéros de rotation (2026-10-15, src/lib/numeros-prefill.ts) ----------
  // Un titulaire d'un poste numéroté reçoit une place, la même toute la semaine si
  // possible (celle qu'il tient déjà, sinon son dernier numéro, sinon la 1re libre).
  // Les titulaires DÉJÀ posés sur leur poste fixe sans numéro (pré-remplissages
  // antérieurs) sont complétés : seul `numero_rotation` est écrit.
  const numerosDuPoste = new Map<string, string[]>();
  for (const p of cibles) {
    const n = parseNumeros(p.poste?.numero_rotation);
    if (n.length) numerosDuPoste.set(p.poste_fixe_id, n);
  }
  const postesNumerotes = [...numerosDuPoste.keys()];
  const majNumeros: { personne_id: string; poste_id: string; numero: string; jours: string[] }[] = [];
  const sansNumero: { personne: string; poste: string; semaine: string; raison: string }[] = [];
  let numerotes = 0;
  if (postesNumerotes.length) {
    type Existant = { personne_id: string; jour: string; poste_id: string; quart_code: string | null; numero_rotation: string | null };
    // Placements de ces postes (liste courte d'ids) : semaines traitées + 12
    // semaines avant, pour retrouver le dernier numéro de chacun.
    const debutHist = isoDate(addDays(parseMonday(minIso), -84));
    const existants = await fetchAll<Existant>(() =>
      supabase
        .from("placement")
        .select("personne_id, jour, poste_id, quart_code, numero_rotation")
        .eq("site_id", siteId)
        .in("poste_id", postesNumerotes)
        .gte("jour", debutHist)
        .lte("jour", maxIso)
        .order("jour")
        .order("personne_id"),
    );
    // Places tenues : « poste:quart:jour » -> numéro -> personne.
    const pris = new Map<string, Map<string, string>>();
    const tenir = (poste: string, quart: string, iso: string, numero: string, pid: string) => {
      const k = `${poste}:${quart}:${iso}`;
      (pris.get(k) ?? pris.set(k, new Map()).get(k)!).set(numero, pid);
    };
    const dernier = new Map<string, string>(); // « pid:poste » -> dernier numéro avant la période
    const aCompleter = new Map<string, Existant[]>(); // « pid:poste » -> lignes sans numéro
    const tenuSemaine = new Map<string, string>(); // « pid:poste:lundi » -> numéro déjà tenu
    const lundiDe = new Map(semaines.flatMap((s) => s.isosTous.map((iso) => [iso, s.monday] as const)));
    const ouvres = new Set(semaines.flatMap((s) => s.isosOuvres));
    for (const r of existants) {
      const k = `${r.personne_id}:${r.poste_id}`;
      if (r.jour < minIso) {
        if (r.numero_rotation) dernier.set(k, r.numero_rotation); // trié par jour : le plus récent gagne
        continue;
      }
      if (r.numero_rotation) {
        tenir(r.poste_id, quartOuDefaut(r.quart_code, quarts), r.jour, r.numero_rotation, r.personne_id);
        tenuSemaine.set(`${k}:${lundiDe.get(r.jour)}`, r.numero_rotation);
      } else if (ouvres.has(r.jour)) {
        (aCompleter.get(k) ?? aCompleter.set(k, []).get(k)!).push(r);
      }
    }
    const nouvelle = new Map(posteRows.map((r) => [`${r.personne_id}:${r.jour}`, r]));
    // La continuité d'abord : qui tient déjà une place cette semaine, puis qui a un
    // dernier numéro, puis les autres (ordre alphabétique, stable).
    const titulaires = cibles
      .filter((p) => numerosDuPoste.has(p.poste_fixe_id))
      .sort((a, b) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`, "fr"));
    for (const sem of semaines) {
      const rang = (p: (typeof titulaires)[number]) =>
        tenuSemaine.has(`${p.id}:${p.poste_fixe_id}:${sem.monday}`) ? 0 : dernier.has(`${p.id}:${p.poste_fixe_id}`) ? 1 : 2;
      for (const p of [...titulaires].sort((a, b) => rang(a) - rang(b))) {
        const k = `${p.id}:${p.poste_fixe_id}`;
        // Jours à numéroter : lignes créées maintenant + lignes existantes sans numéro.
        const quartLe = new Map<string, string>();
        for (const iso of sem.isosOuvres) {
          const r = nouvelle.get(`${p.id}:${iso}`);
          if (r) quartLe.set(iso, String(r.quart_code));
        }
        const anciennes = (aCompleter.get(k) ?? []).filter((r) => lundiDe.get(r.jour) === sem.monday);
        for (const r of anciennes) {
          const qa = quartOuDefaut(r.quart_code, quarts);
          if (jourSeul && qa !== quartSeul) continue; // mode jour : le quart affiché seulement
          quartLe.set(r.jour, qa);
        }
        if (!quartLe.size) continue;
        const jours = [...quartLe.keys()].sort();
        const choix = numerosPourSemaine(
          numerosDuPoste.get(p.poste_fixe_id)!,
          jours,
          (iso) => {
            const m = pris.get(`${p.poste_fixe_id}:${quartLe.get(iso)}:${iso}`);
            return new Set([...(m ?? new Map<string, string>())].filter(([, pid]) => pid !== p.id).map(([n]) => n));
          },
          [tenuSemaine.get(`${k}:${sem.monday}`), dernier.get(k)],
        );
        const parNumero = new Map<string, string[]>();
        let manque = 0;
        for (const iso of jours) {
          const n = choix[iso];
          if (!n) {
            manque++;
            continue;
          }
          tenir(p.poste_fixe_id, quartLe.get(iso)!, iso, n, p.id);
          numerotes++;
          const r = nouvelle.get(`${p.id}:${iso}`);
          if (r) r.numero_rotation = n;
          else (parNumero.get(n) ?? parNumero.set(n, []).get(n)!).push(iso);
        }
        for (const [numero, js] of parNumero) majNumeros.push({ personne_id: p.id, poste_id: p.poste_fixe_id, numero, jours: js });
        if (manque)
          sansNumero.push({
            personne: `${p.nom} ${p.prenom}`,
            poste: p.poste?.nom ?? "?",
            semaine: sem.monday,
            raison: `${manque} jour(s) sans place numérotée libre`,
          });
      }
    }
  }

  // ---------- Coupure de 11 h (2026-12-08) ----------
  // Un titulaire dont l'affectation casserait la coupure avec la veille ou le
  // lendemain (déjà saisis, ou posés par ce même pré-remplissage) n'est PAS placé
  // ce jour-là, et c'est signalé (`coupures`). Ordre chronologique : un jour
  // écarté ne compte plus pour les suivants.
  const coupures: { personne: string; poste: string; semaine: string; raison: string }[] = [];
  if (posteRows.length) {
    const ctxCoupure = await chargerContexteCoupure(supabase, {
      siteId,
      quarts,
      isos: joursEtendus(semaines.flatMap((x) => x.isosOuvres)),
    });
    const versLigne = (r: Record<string, unknown>): LigneCoupure => ({
      personne_id: String(r.personne_id),
      jour: String(r.jour),
      poste_id: String(r.poste_id),
      quart_code: (r.quart_code as string | null) ?? null,
      numero_rotation: (r.numero_rotation as string | null) ?? null,
      motif_absence_id: null,
    });
    const posees = new Map(posteRows.map((r) => [`${r.personne_id}:${r.jour}`, r]));
    const nomDe = new Map(cibles.map((p) => [p.id, { nom: `${p.nom} ${p.prenom}`, poste: p.poste?.nom ?? "?" }]));
    const lundiDe = new Map(semaines.flatMap((x) => x.isosTous.map((iso) => [iso, x.monday] as const)));
    for (const r of [...posteRows].sort((a, b) => String(a.jour).localeCompare(String(b.jour)))) {
      const pid = String(r.personne_id);
      const defauts = defautsAffectation(ctxCoupure, versLigne(r), (iso) => {
        const n = posees.get(`${pid}:${iso}`);
        return n ? versLigne(n) : undefined;
      });
      if (!defauts.length) continue;
      posees.delete(`${pid}:${r.jour}`);
      const qui = nomDe.get(pid);
      coupures.push({
        personne: qui?.nom ?? "?",
        poste: qui?.poste ?? "?",
        semaine: lundiDe.get(String(r.jour)) ?? "",
        raison: `${String(r.jour).split("-").reverse().join("/")} — ${defauts.map(texteDefaut).join(" ; ")}`,
      });
    }
    if (coupures.length) {
      const gardees = new Set(posees.values());
      for (let i = posteRows.length - 1; i >= 0; i--) if (!gardees.has(posteRows[i])) posteRows.splice(i, 1);
    }
  }

  // Insertions (jamais d'écrasement) : TP puis postes fixes.
  const rows = [...tpRows, ...posteRows];
  if (rows.length) {
    const { error } = await supabase
      .from("placement")
      .upsert(rows, { onConflict: "personne_id,jour", ignoreDuplicates: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 403 });
  }
  // Numéros des titulaires déjà posés : seul le numéro est écrit, et seulement là
  // où il manque encore (`is null` : une place choisie entre-temps reste).
  if (majNumeros.length) {
    const res = await Promise.all(
      majNumeros.map((m) =>
        supabase
          .from("placement")
          .update({ numero_rotation: m.numero })
          .eq("site_id", siteId)
          .eq("personne_id", m.personne_id)
          .eq("poste_id", m.poste_id)
          .is("numero_rotation", null)
          .in("jour", m.jours),
      ),
    );
    const err = res.find((r) => r.error)?.error;
    if (err) return NextResponse.json({ error: `numéros de rotation : ${err.message}` }, { status: 403 });
  }

  // Marqueur « TP chargés » de chaque semaine : coupe le calcul virtuel, ce qui
  // rend les TP déplaçables/supprimables sans qu'ils soient recréés.
  // Mode jour sur une semaine déjà chargée : le marqueur existe, on n'y touche pas.
  const { error: mErr } = semaineChargee
    ? { error: null }
    : await supabase
    .from("tp_charge")
    .upsert(
      mondays.map((m) => ({ site_id: siteId, semaine_lundi: m, charge_par: profile.authId })),
      { onConflict: "site_id,semaine_lundi" },
    );
  // Best-effort UNIQUEMENT sur « table absente / cache PostgREST pas encore
  // rechargé » (migration 0064 juste jouée) : dans ce cas les lignes TP restent
  // et le repli calculé opère. Toute AUTRE erreur du marqueur est surfacée —
  // sinon un marqueur silencieusement perdu laisse le TP non déplaçable.
  const cacheAbsent = mErr && /schema cache|does not exist|42P01|PGRST205/i.test(mErr.message);
  if (mErr && !cacheAbsent) {
    return NextResponse.json({ error: `marqueur tp_charge: ${mErr.message}` }, { status: 403 });
  }
  // Semaine initialisée (0104) : verrouille un nouveau lancement. Mode jour exclu.
  // Colonne absente (0104 pas encore jouée) : ignoré, comme le verrou plus haut.
  if (!jourSeul && !mErr) {
    const { error: pErr } = await supabase
      .from("tp_charge")
      .update({ prefill_le: new Date().toISOString() })
      .eq("site_id", siteId)
      .in("semaine_lundi", mondays);
    if (pErr && !/prefill_le|schema cache|PGRST204|42703/i.test(pErr.message)) {
      return NextResponse.json({ error: `marqueur d'initialisation : ${pErr.message}` }, { status: 403 });
    }
  }

  return NextResponse.json({
    ok: true,
    crees: rows.length,
    tp: tpRows.length,
    fixe: posteRows.length,
    nonPlaces,
    coupures,
    // Jours × quarts fermés par l'ordo où des titulaires n'ont pas été posés.
    quartsFermes: [...fermesSautes]
      .map(([k, n]) => {
        const [quart, jour] = [k.slice(0, k.lastIndexOf(":")), k.slice(k.lastIndexOf(":") + 1)];
        return { jour, quart: libelleQuart(quart), n };
      })
      .sort((a, b) => a.jour.localeCompare(b.jour) || a.quart.localeCompare(b.quart)),
    numerotes,
    completes: majNumeros.reduce((n, m) => n + m.jours.length, 0),
    sansNumero,
    site: siteId,
    marqueur: semaineChargee ? "déjà posé" : mErr ? `ignoré (${mErr.message})` : "posé",
  });
  } catch (e) {
    // Toute exception non prévue est renvoyée en clair : sans ça, le bouton
    // n'affichait qu'un « Échec » muet et le TP restait non déplaçable.
    const msg = e instanceof Error ? `${e.message}` : String(e);
    return NextResponse.json({ error: `prefill: ${msg}` }, { status: 500 });
  }
}

// Journal (0086) : l'opération entière forme UN lot — une ligne de synthèse au
// Journal au lieu de centaines. La garde d'accès reste dans traiterPOST.
export async function POST(req: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return traiterPOST(req);
  const b = (await req.clone().json().catch(() => null)) as { semaines?: unknown; semaine?: string; jour?: unknown; quart?: unknown } | null;
  const fr = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : iso ?? "");
  if (typeof b?.jour === "string") {
    const q = (await getQuartsC()).find((x) => x.code === b.quart)?.libelle ?? "";
    return avecLotJournal(profile.siteId, `Pré-affectation du jour — ${fr(b.jour)}${q ? ` · ${q}` : ""}`, () => traiterPOST(req));
  }
  return avecLotJournal(profile.siteId, `Pré-remplissage TP + pré-affectation — semaine${Array.isArray(b?.semaines) && b.semaines.length > 1 ? "s" : ""} du ${(Array.isArray(b?.semaines) && b.semaines.length ? b.semaines : [b?.semaine]).map((x) => fr(String(x ?? ""))).join(", ")}`, () => traiterPOST(req));
}
