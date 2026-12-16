import { NextResponse, type NextRequest } from "next/server";
import { getServerClient, getAdminClient } from "@/lib/supabase-server";
import { getCurrentProfile } from "@/lib/current-user";
import { canWritePlacementData, canWriteModule } from "@/lib/permissions";
import { getQuartsC, getVisiteReglagesC } from "@/lib/refdata";
import { quartOuDefaut } from "@/lib/quarts";
import { controlesPlacement, premierNumeroLibre, MSG_HORS_CYCLE, MSG_QUART_FERME } from "@/lib/placement-helpers";
import { verifierIdSite } from "@/lib/verifier-site";
import { alertesVisite } from "@/lib/visites-placement";
import { enAvance } from "@/lib/en-avance";
import { avecHoraire, chargerCoupurePersonne, refusCoupure, type ContexteCoupure } from "@/lib/coupure-data";
import { lireHoraireAffectation, MSG_HORAIRE_INVALIDE, poserHoraire, restaurerHoraire } from "@/lib/coupure-horaire";

// POST /api/placement/cell { personne_id, jour, equipe_id, value, forcer }
//   value = ""  -> efface le placement
//   value = "X" -> jour non travaille
//   value = <poste_id> -> affecte au poste
//   forcer = true -> accepte le poste malgre une habilitation manquante/expiree
//   proteger = true (vue « Par poste » du Planning) -> ne remplace JAMAIS une
//     absence, un NT ou un TP (422) ; un retrait (value = "") ne supprime que le
//     placement sur `poste_attendu`. Cette vue ne montre pas la case de la
//     personne : sans ce garde, l'upsert sur (personne, jour) ecraserait en
//     silence une absence saisie entre-temps.
//   horaire = { debut, fin } (Planning, 2026-12-10) -> horaire spécifique saisi à
//     la pendule après un refus pour la coupure de 11 h : l'affectation est jugée
//     sur cet horaire, qui est enregistré AVANT elle (et rendu si elle échoue).
export async function POST(req: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Non authentifie" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as {
    personne_id?: string;
    jour?: string;
    equipe_id?: string | null;
    quart?: string | null;
    value?: string;
    forcer?: boolean;
    numero?: string | null;
    proteger?: boolean;
    poste_attendu?: string | null;
    lot?: string[];
    remplacer?: boolean;
    horaire?: unknown;
  } | null;

  const personne_id = body?.personne_id;
  const jour = body?.jour;
  const value = body?.value ?? "";
  if (!personne_id || !jour) {
    return NextResponse.json({ error: "Parametres manquants" }, { status: 400 });
  }

  // Ecriture complete (droit Planning OU Placement) -> client admin ; sinon RLS
  // (admin ou chef de l'équipe de la personne). Cette route sert les DEUX ecrans.
  const ecritureComplete = await canWritePlacementData(profile.role);
  const supabase = ecritureComplete ? getAdminClient() : await getServerClient();
  // Repli des placements historiques sans `quart_code` (cf. src/lib/quarts.ts).
  const quarts = await getQuartsC();

  const proteger = body?.proteger === true;
  if (value === "") {
    if (proteger && !body?.poste_attendu) {
      return NextResponse.json({ error: "Poste attendu manquant" }, { status: 400 });
    }
    let del = supabase
      .from("placement")
      .delete()
      .eq("site_id", profile.siteId)
      .eq("personne_id", personne_id)
      .eq("jour", jour);
    if (proteger) del = del.eq("poste_id", String(body?.poste_attendu));
    const { error } = await del;
    if (error) return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json({ ok: true });
  }

  let poste_id: string | null = null;
  let motif_absence_id: string | null = null;
  let non_travaille = false;
  // « TP » = temps partiel matérialisé (jour entier off). Comme le « NT », ce
  // n'est ni un poste ni une absence : une vraie ligne, donc déplaçable.
  let tp = false;
  if (value === "X") non_travaille = true;
  else if (value === "TP") tp = true;
  else if (value.startsWith("m:")) motif_absence_id = value.slice(2);
  else poste_id = value;

  // Le quart ne s'applique qu'a un placement sur poste (une absence/NT vaut
  // pour toute la journee, tous quarts). Idem pour le numero de rotation.
  const quart_code = poste_id ? (body?.quart ?? null) : null;
  const numeroSaisi = poste_id ? String(body?.numero ?? "").trim() || null : null;

  // Le Planning affecte a un POSTE sans choisir de place : le champ `numero` est
  // alors ABSENT de la requete, et on prend le premier numero libre dans l'ordre du
  // referentiel. L'ecran Placement, lui, envoie toujours `numero` — une valeur pour
  // une case numerotee, `null` pour la zone « sans numero ». Tester `undefined` et
  // non la faussete distingue les deux : sinon un depot volontaire hors numero se
  // verrait attribuer une place automatiquement.
  const numeroAuto = !!poste_id && body?.numero === undefined;

  // Horaire saisi avec l'affectation (pendule rouverte après un refus de coupure).
  const horaire = poste_id ? lireHoraireAffectation(body?.horaire) : undefined;
  if (horaire === null) return NextResponse.json({ error: MSG_HORAIRE_INVALIDE }, { status: 400 });

  // Perf : les LECTURES de controle partent ENSEMBLE (2026-09-28), et depuis le
  // 2026-10-15 (journaux Supabase : ~11 appels par depot) elles sont REGROUPEES
  // — personne + contrats + habilitations, poste + exigences + cycle : deux
  // lectures au lieu de neuf (`controlesPlacement`). Les verdicts sont examines
  // dans le MEME ORDRE qu'avant : meme reponse, memes codes d'erreur. Aucune
  // ecriture n'a lieu avant ces verdicts.
  //
  // Validation cross-site (audit S2) : les UUID injectes par le client doivent
  // appartenir au site de l'appelant. Sans ca, le service_role ecrirait un
  // placement rattache a un poste/equipe d'un autre site (grille silencieusement
  // cassee cote lecture). Les lectures annexes (numero, placement existant,
  // habilitations) sont toutes bornees par site_id : rien ne fuit d'un autre site
  // meme si un identifiant est refuse ensuite.
  const siteId = profile.siteId;
  const quartVise = poste_id ? quartOuDefaut(quart_code, quarts) : null;
  // Coupure de 11 h (2026-12-08) : veille et lendemain de la personne, lus avec
  // les autres contrôles ; jugés une fois la place (n° de rotation) connue.
  const pCoupure = poste_id ? enAvance(chargerCoupurePersonne(supabase, siteId, quarts, personne_id, jour)) : null;
  const [ctrl, errMo, existingRes, alertesRh] = await Promise.all([
    // Personne / poste du site, hors effectif, cycle du poste, habilitations.
    controlesPlacement(supabase, { personne_id, poste_id, quart: quartVise, jour, siteId }),
    motif_absence_id ? verifierIdSite(supabase, "motif_absence", motif_absence_id, siteId, "Motif") : null,
    poste_id
      ? supabase
          .from("placement")
          .select("poste_id, quart_code, motif_absence_id, non_travaille, tp")
          .eq("personne_id", personne_id)
          .eq("jour", jour)
          .eq("site_id", siteId)
          .maybeSingle<{ poste_id: string | null; quart_code: string | null; motif_absence_id: string | null; non_travaille: boolean; tp: boolean | null }>()
      : null,
    // Visites medicales : avertissement SANS detail, si les RH l'ont active.
    // Reglages en cache ; dossier lu en service_role borne au site (cf. visites-placement.ts).
    poste_id
      ? alertesVisite({
          personne_id,
          poste_id,
          quart: quart_code,
          jour,
          siteId,
          reglages: getVisiteReglagesC(siteId),
        })
      : ([] as string[]),
  ]);
  if (ctrl.errPers) return NextResponse.json({ error: ctrl.errPers }, { status: 400 });
  if (ctrl.errPo) return NextResponse.json({ error: ctrl.errPo }, { status: 400 });
  // Equipe : celle de la personne (deja lue, donc du site) n'est pas revérifiée.
  if (body?.equipe_id && body.equipe_id !== ctrl.equipePersonne) {
    const errEq = await verifierIdSite(supabase, "equipe", body.equipe_id, siteId, "Equipe");
    if (errEq) return NextResponse.json({ error: errEq }, { status: 400 });
  }
  if (errMo) return NextResponse.json({ error: errMo }, { status: 400 });
  // Personne partie / hors effectif ce jour : aucune affectation (le retrait,
  // value === "", est traité plus haut et reste toujours permis).
  if (ctrl.inactif) return NextResponse.json({ error: ctrl.inactif }, { status: 422 });
  // Cycle du poste (2026-09-28) : un poste marqué « – » sur ce quart au Référentiel
  // n'existe pas sur ce quart. L'écran ne le propose pas ; le serveur le refuse
  // aussi — sinon la personne devient invisible au Placement (poste non dessiné).
  // 422 et non 409 : au Placement, 409 signifie « déjà placé sur un autre quart ».
  if (ctrl.horsCycle) return NextResponse.json({ error: MSG_HORS_CYCLE }, { status: 422 });
  // Quart fermé par l'ordo ce jour (2026-12-16) : plus de nouveau poste dessus.
  if (ctrl.quartFerme) return NextResponse.json({ error: MSG_QUART_FERME }, { status: 422 });
  const manquantes = ctrl.manquantes;

  // Vue « Par poste » : une absence / un NT / un TP du jour n'est jamais
  // remplace par un poste (cf. `proteger` en tete).
  if (poste_id && proteger) {
    const ex = existingRes?.data;
    if (ex && (ex.motif_absence_id || ex.non_travaille || ex.tp)) {
      return NextResponse.json(
        { error: "Cette personne est absente, en temps partiel ou non travaillée ce jour-là : à modifier dans la vue Par nom." },
        { status: 422 }
      );
    }
  }

  // Une personne placee sur un poste un quart ne peut pas etre placee sur un
  // poste d'un autre quart le meme jour (legacy quart null = matin). `remplacer`
  // (Placement, après confirmation) : l'affectation de l'autre quart est remplacée
  // par l'upsert ci-dessous, en une seule écriture.
  if (poste_id && body?.remplacer !== true) {
    const existing = existingRes?.data;
    if (existing?.poste_id) {
      const exQ = quartOuDefaut(existing.quart_code, quarts);
      const newQ = quartOuDefaut(quart_code, quarts);
      if (exQ !== newQ) {
        return NextResponse.json(
          { error: "Personne deja placee sur un autre quart ce jour-la." },
          { status: 409 }
        );
      }
    }
  }

  // Premier numero libre (Planning, `numero` absent) : lu une fois les verdicts
  // rendus, et seulement pour un poste numerote (aucune lecture sinon). Lu AVANT
  // la confirmation d'habilitation : la coupure, refus absolu, dépend de la place
  // (horaire par place) et doit tomber avant qu'on propose de forcer.
  const numero_rotation =
    numeroAuto && poste_id
      ? await premierNumeroLibre(supabase, ctrl.numeros, poste_id, jour, quart_code, personne_id, quarts, siteId)
      : numeroSaisi;

  // Coupure de 11 h non respectée avec la veille ou le lendemain : refus absolu
  // (décision du 2026-12-08, aucun forçage). `lot` = jours écrits par la même
  // recopie du Planning, jugés sur la valeur recopiée.
  // `horaire` : jugée sur l'horaire saisi à la pendule avec l'affectation.
  let ctxCoupure: ContexteCoupure | null = null;
  if (poste_id && pCoupure) {
    ctxCoupure = await pCoupure;
    const lot = Array.isArray(body?.lot) ? body.lot.filter((x): x is string => typeof x === "string") : [];
    const refus = refusCoupure(
      horaire ? avecHoraire(ctxCoupure, personne_id, jour, horaire) : ctxCoupure,
      { personne_id, jour, poste_id, quart_code, numero_rotation, motif_absence_id: null },
      { lot },
    );
    if (refus)
      return NextResponse.json(
        { error: refus.message, coupure: refus.defauts, periode: refus.periode, voisins: refus.voisins },
        { status: 422 },
      );
  }

  // Habilitations exigees par le poste. Sans confirmation explicite du client, on
  // refuse et on renvoie ce qui manque : c'est ce qui alimente la modale de forcage.
  // (`manquantes` lu avec les autres controles ci-dessus.)
  const forcer = body?.forcer === true;
  if ((manquantes.length || alertesRh.length) && !forcer) {
    return NextResponse.json(
      { error: manquantes.length ? "Habilitation manquante" : "À vérifier avec les RH", manquantes, alertesRh },
      { status: 428 },
    );
  }

  // Horaire saisi avec l'affectation : enregistré d'abord (même client que la
  // pendule, /api/horaire-exception : service_role avec le droit Planning en
  // écriture, sinon RLS), rendu tel qu'avant si l'affectation échoue ensuite.
  const supaExc = horaire
    ? (await canWriteModule(profile.role, "planning")) ? getAdminClient() : await getServerClient()
    : null;
  const horaireAvant = ctxCoupure?.maps.excMap.get(`${personne_id}:${jour}`);
  if (horaire && supaExc) {
    const errH = await poserHoraire(supaExc, { siteId, personneId: personne_id, jour, horaire, authId: profile.authId });
    if (errH) return NextResponse.json({ error: errH }, { status: 403 });
  }

  // MULTI-SITE : site_id explicite pour le cas admin client (service_role).
  const { error } = await supabase.from("placement").upsert(
    {
      personne_id,
      jour,
      equipe_id: body?.equipe_id ?? null,
      poste_id,
      motif_absence_id,
      non_travaille,
      tp,
      quart_code,
      numero_rotation,
      created_by: profile.authId,
      // Trace d'audit : seul un placement reellement en manque compte comme force.
      forcage_habilitation: manquantes.length > 0,
      forcage_auteur_app_user_id: manquantes.length ? profile.authId : null,
      forcage_le: manquantes.length ? new Date().toISOString() : null,
      site_id: profile.siteId,
    },
    { onConflict: "personne_id,jour" }
  );
  if (error) {
    if (horaire && supaExc) await restaurerHoraire(supaExc, { siteId, personneId: personne_id, jour, avant: horaireAvant });
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  return NextResponse.json({ ok: true });
}
