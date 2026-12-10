// Horaire spécifique envoyé AVEC une affectation (Planning, 2026-12-10).
//
// Une affectation refusée pour la coupure de 11 h rouvre la pendule de la case,
// préremplie avec l'horaire qui aurait été appliqué. Si l'horaire saisi respecte
// les 11 h, /api/placement/cell (ou /move) le reçoit dans `horaire` : il juge
// l'affectation sur cet horaire, enregistre l'horaire PUIS l'affectation, et rend
// l'horaire d'avant si l'affectation échoue — rien n'est écrit à moitié.
//
// Seuls l'heure de début et l'heure de fin sont écrites : un commentaire de
// pendule déjà saisi ce jour-là est conservé (upsert sans la colonne `motif`).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { HM } from "@/lib/horaires";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Horaire reçu avec une affectation : `undefined` = aucun, `null` = invalide
 * (deux bornes « HH:MM » distinctes exigées), sinon l'horaire.
 */
export function lireHoraireAffectation(v: unknown): { debut: string; fin: string } | null | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "object") return null;
  const o = v as { debut?: unknown; fin?: unknown };
  const debut = typeof o.debut === "string" ? o.debut.trim().slice(0, 5) : "";
  const fin = typeof o.fin === "string" ? o.fin.trim().slice(0, 5) : "";
  if (!HHMM.test(debut) || !HHMM.test(fin) || debut === fin) return null;
  return { debut, fin };
}

export const MSG_HORAIRE_INVALIDE = "Horaire invalide : saisissez une heure de début et une heure de fin.";

/** Enregistre l'horaire (début / fin) de la personne ce jour-là ; rend l'erreur ou null. */
export async function poserHoraire(
  supabase: SupabaseClient,
  o: { siteId: string; personneId: string; jour: string; horaire: { debut: string; fin: string }; authId: string },
): Promise<string | null> {
  // MULTI-SITE : site_id explicite (service_role possible).
  const { error } = await supabase.from("horaire_exception").upsert(
    { personne_id: o.personneId, jour: o.jour, debut: o.horaire.debut, fin: o.horaire.fin, created_by: o.authId, site_id: o.siteId },
    { onConflict: "personne_id,jour" },
  );
  return error ? error.message : null;
}

/**
 * Rend l'horaire d'avant (affectation finalement refusée) : `avant` = ligne
 * existante (bornes d'origine), `undefined` = aucune ligne, on la supprime.
 */
export async function restaurerHoraire(
  supabase: SupabaseClient,
  o: { siteId: string; personneId: string; jour: string; avant: HM | undefined },
): Promise<string | null> {
  if (o.avant) {
    const { error } = await supabase
      .from("horaire_exception")
      .update({ debut: o.avant.debut ?? null, fin: o.avant.fin ?? null })
      .eq("site_id", o.siteId)
      .eq("personne_id", o.personneId)
      .eq("jour", o.jour);
    return error ? error.message : null;
  }
  const { error } = await supabase
    .from("horaire_exception")
    .delete()
    .eq("site_id", o.siteId)
    .eq("personne_id", o.personneId)
    .eq("jour", o.jour);
  return error ? error.message : null;
}
