import { NextResponse, type NextRequest } from "next/server";
import { moduleWriteGuard } from "@/lib/permissions";
import { verifierIdSite } from "@/lib/verifier-site";
import { lireNombreObjectif } from "@/lib/objectif-operateurs";

// POST /api/ordonnancement/objectif
//   { atelier_id, jour, quart_code, nombre }  -> objectif_operateurs (0103)
// `nombre` vide / null = la case est vidée : on supprime la ligne, le besoin
// retombe sur le Référentiel. Droit dédié `objectif_operateurs` (la production),
// distinct de `ordonnancement` : il ne permet que cette ligne.
// Saisie refusée sur un quart inactif ce jour (aucune production prévue).
export async function POST(req: NextRequest) {
  const garde = await moduleWriteGuard("objectif_operateurs");
  if (!garde.ok) return NextResponse.json({ error: garde.error }, { status: garde.status });
  const supabase = garde.supabase;
  const site_id = garde.profile.siteId;

  const body = (await req.json().catch(() => null)) as {
    atelier_id?: string;
    jour?: string;
    quart_code?: string;
    nombre?: unknown;
  } | null;
  const atelier_id = String(body?.atelier_id ?? "");
  const jour = String(body?.jour ?? "");
  const quart_code = String(body?.quart_code ?? "");
  if (!atelier_id || !/^\d{4}-\d{2}-\d{2}$/.test(jour) || !quart_code) {
    return NextResponse.json({ error: "Paramètres manquants." }, { status: 400 });
  }
  const nombre = lireNombreObjectif(body?.nombre);
  if (nombre === undefined) {
    return NextResponse.json({ error: "Objectif invalide : un nombre entier de 0 à 999." }, { status: 400 });
  }

  const [errAtelier, { data: quart, error: eQuart }, { data: jq, error: eJq }] = await Promise.all([
    verifierIdSite(supabase, "atelier", atelier_id, site_id, "Service"),
    supabase.from("quart").select("code").eq("site_id", site_id).eq("code", quart_code).maybeSingle(),
    supabase
      .from("jour_quart")
      .select("actif")
      .eq("site_id", site_id)
      .eq("jour", jour)
      .eq("quart_code", quart_code)
      .maybeSingle<{ actif: boolean }>(),
  ]);
  if (errAtelier) return NextResponse.json({ error: errAtelier }, { status: 400 });
  if (eQuart || eJq) return NextResponse.json({ error: (eQuart ?? eJq)!.message }, { status: 500 });
  if (!quart) return NextResponse.json({ error: "Quart inconnu." }, { status: 400 });
  // Vider une case reste toujours permis (nettoyage après une désactivation).
  if (nombre !== null && !jq?.actif) {
    return NextResponse.json({ error: "Ce quart n'est pas activé ce jour : pas d'objectif à saisir." }, { status: 422 });
  }

  if (nombre === null) {
    const { error } = await supabase
      .from("objectif_operateurs")
      .delete()
      .eq("site_id", site_id)
      .eq("atelier_id", atelier_id)
      .eq("jour", jour)
      .eq("quart_code", quart_code);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, nombre: null });
  }

  const { error } = await supabase
    .from("objectif_operateurs")
    .upsert(
      { site_id, atelier_id, jour, quart_code, nombre, updated_at: new Date().toISOString() },
      { onConflict: "atelier_id,jour,quart_code" },
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, nombre });
}
