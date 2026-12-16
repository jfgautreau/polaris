import { NextResponse, type NextRequest } from "next/server";
import { getServerClient, getAdminClient } from "@/lib/supabase-server";
import { getCurrentProfile } from "@/lib/current-user";
import { canWritePlacementData, canWriteModule } from "@/lib/permissions";
import { getQuartsC, getVisiteReglagesC } from "@/lib/refdata";
import { controlesPlacement, premierNumeroLibre, MSG_HORS_CYCLE, MSG_QUART_FERME } from "@/lib/placement-helpers";
import { quartOuDefaut } from "@/lib/quarts";
import { alertesVisite } from "@/lib/visites-placement";
import { enAvance } from "@/lib/en-avance";
import { avecHoraire, chargerCoupurePersonne, refusCoupure, type ContexteCoupure } from "@/lib/coupure-data";
import { lireHoraireAffectation, MSG_HORAIRE_INVALIDE, poserHoraire, restaurerHoraire } from "@/lib/coupure-horaire";

// POST /api/placement/move
//   { from:{personne_id, jour}, to:{personne_id, jour}, equipe_id, quart, forcer, horaire? }
//   horaire = { debut, fin } (2026-12-10) : horaire spécifique de la case d'arrivée,
//     saisi après un refus pour la coupure de 11 h (cf. /cell, coupure-horaire.ts).
//
// DÉPLACE une affectation d'une case vers une autre (entre jours et/ou entre
// personnes) dans le Planning. Règles décidées avec l'utilisateur :
//   • DÉPLACEMENT UNIQUEMENT (la source est vidée) ; pas de copie.
//   • REFUSÉ si la cible porte déjà une ligne (jamais d'écrasement).
//   • Les ABSENCES ne se déplacent pas (défense en profondeur ; le client les
//     rend non-draggables).
//   • Un POSTE déplacé sur une autre personne re-vérifie ses habilitations
//     (428 + forçage), et se voit attribuer le premier numéro de rotation libre.
//
// L'insertion cible précède la suppression source : si l'insertion échoue
// (habilitation, conflit), la source reste en place.
export async function POST(req: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as {
    from?: { personne_id?: string; jour?: string };
    to?: { personne_id?: string; jour?: string };
    equipe_id?: string | null;
    quart?: string | null;
    forcer?: boolean;
    horaire?: unknown;
  } | null;

  const fromPid = body?.from?.personne_id;
  const fromJour = body?.from?.jour;
  const toPid = body?.to?.personne_id;
  const toJour = body?.to?.jour;
  if (!fromPid || !fromJour || !toPid || !toJour) {
    return NextResponse.json({ error: "Paramètres manquants" }, { status: 400 });
  }
  if (fromPid === toPid && fromJour === toJour) {
    return NextResponse.json({ ok: true }); // no-op
  }

  const ecritureComplete = await canWritePlacementData(profile.role);
  const supabase = ecritureComplete ? getAdminClient() : await getServerClient();
  const quarts = await getQuartsC();

  // Perf (2026-09-28) : ligne source et case cible lues ENSEMBLE ; verdicts
  // examinés dans le même ordre qu'avant (source d'abord, puis cible occupée).
  const [{ data: src }, { data: dst }] = await Promise.all([
    supabase
    .from("placement")
    .select("poste_id, motif_absence_id, non_travaille, tp, quart_code")
    .eq("site_id", profile.siteId)
    .eq("personne_id", fromPid)
    .eq("jour", fromJour)
    .maybeSingle<{ poste_id: string | null; motif_absence_id: string | null; non_travaille: boolean; tp: boolean | null; quart_code: string | null }>(),
    // Cible occupée (n'importe quelle ligne) -> refus, pas d'écrasement.
    supabase
      .from("placement")
      .select("personne_id")
      .eq("site_id", profile.siteId)
      .eq("personne_id", toPid)
      .eq("jour", toJour)
      .maybeSingle<{ personne_id: string }>(),
  ]);
  if (!src) return NextResponse.json({ error: "Rien à déplacer" }, { status: 400 });
  if (src.motif_absence_id) {
    return NextResponse.json({ error: "Une absence ne se déplace pas." }, { status: 400 });
  }

  if (dst) return NextResponse.json({ error: "Case occupée" }, { status: 409 });

  const poste_id = src.poste_id;
  // Le quart et le numéro ne concernent qu'un placement sur poste (une absence/NT/TP
  // vaut pour toute la journée, tous quarts). On garde le quart affiché (body.quart)
  // comme pour la saisie — le déplacement conserve la vue courante.
  const quart_code = poste_id ? (body?.quart ?? src.quart_code ?? null) : null;
  const horaire = poste_id ? lireHoraireAffectation(body?.horaire) : undefined;
  if (horaire === null) return NextResponse.json({ error: MSG_HORAIRE_INVALIDE }, { status: 400 });

  // Contrôles de la personne d'arrivée, regroupés (2026-10-15, cf. /cell) :
  // personne du site, hors effectif ce jour, cycle du poste, habilitations (un
  // poste déplacé sur une autre personne re-vérifie ses droits).
  // Coupure de 11 h (2026-12-08) : veille et lendemain de la personne d'arrivée.
  const pCoupure = poste_id ? enAvance(chargerCoupurePersonne(supabase, profile.siteId, quarts, toPid, toJour)) : null;
  const [ctrl, alertesRh] = await Promise.all([
    controlesPlacement(supabase, {
      personne_id: toPid,
      poste_id,
      quart: poste_id ? quartOuDefaut(quart_code, quarts) : null,
      jour: toJour,
      siteId: profile.siteId,
    }),
    // Visites médicales : avertissement SANS détail, si les RH l'ont activé.
    poste_id
      ? alertesVisite({
          personne_id: toPid,
          poste_id,
          quart: quart_code,
          jour: toJour,
          siteId: profile.siteId,
          reglages: getVisiteReglagesC(profile.siteId),
        })
      : ([] as string[]),
  ]);
  if (ctrl.errPers) return NextResponse.json({ error: ctrl.errPers }, { status: 400 });
  if (ctrl.errPo) return NextResponse.json({ error: ctrl.errPo }, { status: 400 });
  // Personne d'arrivée partie / hors effectif ce jour : pas de déplacement vers elle.
  if (ctrl.inactif) return NextResponse.json({ error: ctrl.inactif }, { status: 422 });
  // Cycle du poste (2026-09-28) : jamais de poste sur un quart où il ne tourne pas.
  if (ctrl.horsCycle) return NextResponse.json({ error: MSG_HORS_CYCLE }, { status: 422 });
  // Quart fermé par l'ordo ce jour (2026-12-16) : plus de nouveau poste dessus.
  if (ctrl.quartFerme) return NextResponse.json({ error: MSG_QUART_FERME }, { status: 422 });
  const manquantes = ctrl.manquantes;

  // Premier numéro de rotation libre : lu après les verdicts, et seulement pour
  // un poste numéroté. Avant la confirmation d'habilitation : la coupure en dépend.
  const numero_rotation = poste_id
    ? await premierNumeroLibre(supabase, ctrl.numeros, poste_id, toJour, quart_code, toPid, quarts, profile.siteId)
    : null;

  // Coupure de 11 h : refus absolu. Même personne : le jour de départ sera vidé.
  let ctxCoupure: ContexteCoupure | null = null;
  if (poste_id && pCoupure) {
    ctxCoupure = await pCoupure;
    const refus = refusCoupure(
      horaire ? avecHoraire(ctxCoupure, toPid, toJour, horaire) : ctxCoupure,
      { personne_id: toPid, jour: toJour, poste_id, quart_code, numero_rotation, motif_absence_id: null },
      { retires: fromPid === toPid ? [fromJour] : [] },
    );
    if (refus)
      return NextResponse.json(
        { error: refus.message, coupure: refus.defauts, periode: refus.periode, voisins: refus.voisins },
        { status: 422 },
      );
  }

  const forcer = body?.forcer === true;
  if ((manquantes.length || alertesRh.length) && !forcer) {
    return NextResponse.json(
      { error: manquantes.length ? "Habilitation manquante" : "À vérifier avec les RH", manquantes, alertesRh },
      { status: 428 },
    );
  }

  // 0. Horaire saisi avec le déplacement (pendule rouverte après un refus de
  // coupure) : posé d'abord, rendu tel qu'avant si l'insertion échoue.
  const supaExc = horaire
    ? (await canWriteModule(profile.role, "planning")) ? getAdminClient() : await getServerClient()
    : null;
  const horaireAvant = ctxCoupure?.maps.excMap.get(`${toPid}:${toJour}`);
  if (horaire && supaExc) {
    const errH = await poserHoraire(supaExc, { siteId: profile.siteId, personneId: toPid, jour: toJour, horaire, authId: profile.authId });
    if (errH) return NextResponse.json({ error: errH }, { status: 403 });
  }

  // 1. Insertion de la cible.
  const { error: insErr } = await supabase.from("placement").upsert(
    {
      personne_id: toPid,
      jour: toJour,
      equipe_id: body?.equipe_id ?? null,
      poste_id,
      motif_absence_id: null,
      non_travaille: src.non_travaille === true && !poste_id,
      tp: src.tp === true && !poste_id,
      quart_code,
      numero_rotation,
      created_by: profile.authId,
      forcage_habilitation: manquantes.length > 0,
      forcage_auteur_app_user_id: manquantes.length ? profile.authId : null,
      forcage_le: manquantes.length ? new Date().toISOString() : null,
      site_id: profile.siteId,
    },
    { onConflict: "personne_id,jour" },
  );
  if (insErr) {
    if (horaire && supaExc) await restaurerHoraire(supaExc, { siteId: profile.siteId, personneId: toPid, jour: toJour, avant: horaireAvant });
    return NextResponse.json({ error: insErr.message }, { status: 403 });
  }

  // 2. Suppression de la source (cible posée avec succès).
  const { error: delErr } = await supabase
    .from("placement")
    .delete()
    .eq("site_id", profile.siteId)
    .eq("personne_id", fromPid)
    .eq("jour", fromJour);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 403 });

  return NextResponse.json({ ok: true });
}
