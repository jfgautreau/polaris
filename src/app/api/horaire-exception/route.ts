import { NextResponse, type NextRequest } from "next/server";
import { getServerClient, getAdminClient } from "@/lib/supabase-server";
import { getCurrentProfile } from "@/lib/current-user";
import { canWriteModule } from "@/lib/permissions";
import { verifierIdSite } from "@/lib/verifier-site";
import { getQuartsC, getMotifsC } from "@/lib/refdata";
import { posteAEnregistrer } from "@/lib/formation-poste";
import { chargerContexteCoupure, joursEtendus, refusPendule } from "@/lib/coupure-data";
import type { HM } from "@/lib/horaires";

// POST /api/horaire-exception { op, personne_id, jour, debut?, fin?, motif?, poste_id?, jours? }
//   op = "save"  -> upsert (ou suppression si tout est vide)
//   op = "save-many" -> upsert du même horaire sur `jours` (recopie de la pendule)
//   op = "delete" -> suppression
// Droits : RLS (can_edit_personne) ; admin ou chef de l'equipe de la personne.
// `poste_id` (0100, « Formation sur poste ») : gardé seulement pour un jour dont
// la case porte un motif coché « Formation sur poste » (Param. RH), vérifié ici
// contre le placement du jour ; tout autre jour l'enregistre à vide.
const s = (v: unknown) => String(v ?? "").trim();
const orNull = (v: string) => (v === "" ? null : v);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export async function POST(req: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const op = s(body?.op);
  const personne_id = s(body?.personne_id);
  const jour = s(body?.jour);
  if (!personne_id || !isDate(jour)) {
    return NextResponse.json({ error: "Paramètres manquants" }, { status: 400 });
  }

  const supabase = (await canWriteModule(profile.role, "planning")) ? getAdminClient() : await getServerClient();

  // Coupure de 11 h (2026-12-08) : un horaire saisi (ou effacé) qui raccourcit le
  // repos sous 11 h avec la veille ou le lendemain est refusé (422), avec le détail.
  // Poste de formation par jour (0100) : le poste choisi, validé sur le site, pour
  // les jours dont le motif est « Formation sur poste » ; null ailleurs.
  async function postesParJour(jours: string[]): Promise<{ error: string } | { postes: Map<string, string | null> }> {
    const choisi = orNull(s(body?.poste_id));
    const postes = new Map<string, string | null>(jours.map((j) => [j, null]));
    if (!choisi) return { postes };
    const errPoste = await verifierIdSite(supabase, "poste", choisi, profile!.siteId, "Poste");
    if (errPoste) return { error: errPoste };
    const [motifs, { data, error }] = await Promise.all([
      getMotifsC(),
      supabase
        .from("placement")
        .select("jour, motif_absence_id")
        .eq("site_id", profile!.siteId)
        .eq("personne_id", personne_id)
        .in("jour", jours)
        .returns<{ jour: string; motif_absence_id: string | null }[]>(),
    ]);
    if (error) return { error: `Lecture des absences impossible : ${error.message}` };
    const formation = new Set(motifs.filter((m) => m.formation_poste).map((m) => m.id));
    for (const r of data ?? []) postes.set(r.jour, posteAEnregistrer(r.motif_absence_id, formation, choisi));
    return { postes };
  }

  async function refusCoupure(jours: string[], nouvel: HM | null): Promise<NextResponse | null> {
    const ctx = await chargerContexteCoupure(supabase, {
      siteId: profile!.siteId,
      quarts: await getQuartsC(),
      isos: joursEtendus(jours),
      personneIds: [personne_id],
    });
    const refus = refusPendule(ctx, personne_id, jours, nouvel);
    return refus ? NextResponse.json({ error: refus.message, coupure: refus.defauts, jour: refus.jour }, { status: 422 }) : null;
  }

  if (op === "delete") {
    const refus = await refusCoupure([jour], null);
    if (refus) return refus;
    const { error } = await supabase
      .from("horaire_exception")
      .delete()
      .eq("site_id", profile.siteId)
      .eq("personne_id", personne_id)
      .eq("jour", jour);
    if (error) return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json({ ok: true });
  }

  // Recopie de la pendule (» en tête de la fenêtre) : même horaire / commentaire
  // sur plusieurs jours de la personne, en une écriture.
  if (op === "save-many") {
    const jours = Array.isArray(body?.jours) ? (body.jours as unknown[]).map(s) : [];
    if (jours.length === 0 || jours.length > 31 || !jours.every(isDate)) {
      return NextResponse.json({ error: "Jours invalides" }, { status: 400 });
    }
    const debut = orNull(s(body?.debut));
    const fin = orNull(s(body?.fin));
    const motif = orNull(s(body?.motif));
    if (!debut && !fin && !motif && !orNull(s(body?.poste_id))) return NextResponse.json({ error: "Rien à recopier" }, { status: 400 });
    // En service_role, la RLS ne borne plus la personne au site : on le vérifie.
    const errSite = await verifierIdSite(supabase, "personne", personne_id, profile.siteId, "Personne");
    if (errSite) return NextResponse.json({ error: errSite }, { status: 400 });
    const pp = await postesParJour(jours);
    if ("error" in pp) return NextResponse.json({ error: pp.error }, { status: 400 });
    const refus = await refusCoupure(jours, { debut, fin });
    if (refus) return refus;
    const { error } = await supabase.from("horaire_exception").upsert(
      jours.map((j) => ({ personne_id, jour: j, debut, fin, motif, poste_id: pp.postes.get(j) ?? null, created_by: profile.authId, site_id: profile.siteId })),
      { onConflict: "personne_id,jour" }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json({ ok: true, n: jours.length, postes: Object.fromEntries(pp.postes) });
  }

  if (op === "save") {
    const debut = orNull(s(body?.debut));
    const fin = orNull(s(body?.fin));
    const motif = orNull(s(body?.motif));
    const pp = await postesParJour([jour]);
    if ("error" in pp) return NextResponse.json({ error: pp.error }, { status: 400 });
    const poste_id = pp.postes.get(jour) ?? null;
    // Tout vide -> on efface l'exception (retour a l'horaire standard).
    if (!debut && !fin && !motif && !poste_id) {
      const refusEff = await refusCoupure([jour], null);
      if (refusEff) return refusEff;
      const { error } = await supabase
        .from("horaire_exception")
        .delete()
        .eq("site_id", profile.siteId)
        .eq("personne_id", personne_id)
        .eq("jour", jour);
      if (error) return NextResponse.json({ error: error.message }, { status: 403 });
      return NextResponse.json({ ok: true, cleared: true });
    }
    const refus = await refusCoupure([jour], debut || fin ? { debut, fin } : null);
    if (refus) return refus;
    // MULTI-SITE : site_id explicite pour le cas admin client (service_role).
    const { error } = await supabase.from("horaire_exception").upsert(
      { personne_id, jour, debut, fin, motif, poste_id, created_by: profile.authId, site_id: profile.siteId },
      { onConflict: "personne_id,jour" }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json({ ok: true, poste_id });
  }

  return NextResponse.json({ error: "Op inconnue" }, { status: 400 });
}
