import Link from "next/link";
import { getServerClient } from "@/lib/supabase-server";
import { fetchAll } from "@/lib/fetch-all";
import AppHeader from "@/components/AppHeader";
import PageTitle from "@/components/PageTitle";
import { requireModule, canWrite } from "@/lib/permissions";
import { parseMonday, weekDays, isoDate, mondayOf, addDays, isoWeekNumber, dowMon, type Jour } from "@/lib/week";
import { getProfils } from "@/lib/semaine-type";
import { chargerPosteQuart, tourneSurQuart, effectifSurQuart } from "@/lib/poste-quart";
import { cleObjectif } from "@/lib/objectif-operateurs";
import { chargerValidites, actifLe } from "@/lib/referentiel-validite";
import OrdoGrid from "./OrdoGrid";
import PlanningNav from "@/components/PlanningNav";

type Ligne = {
  id: string;
  nom: string;
  ordre_affichage: number | null;
  atelier: { id: string; nom: string; ordre_affichage: number | null } | null;
  poste: { id: string; actif: boolean; categorie: string | null; effectif_requis: number | null }[];
};
type Quart = { code: string; libelle: string; ordre: number; creneau: string | null };

const JOURS_CIBLES = 14; // fenêtre affichée : 2 semaines pleines (14 jours).

export default async function OrdonnancementPage({
  searchParams,
}: {
  searchParams: Promise<{ debut?: string }>;
}) {
  const { profile, perms } = await requireModule("ordonnancement", "read");
  const canEdit = canWrite(perms, "ordonnancement");
  // Objectif opérateurs (0103) : droit dédié de la production, indépendant de
  // l’écriture de l’Ordonnancement (ouverture des quarts et des lignes).
  const canEditObjectif = canWrite(perms, "objectif_operateurs");

  const sp = await searchParams;
  // Fenêtre de 2 semaines pleines à partir du lundi de la semaine choisie (défaut : semaine courante).
  const start = parseMonday(sp.debut);
  const startIso = isoDate(start);
  // ⚠️ weekDays() ne pose PAS firstOfWeek — on le marque ici (chaque lundi), sans
  // quoi les blocs-semaine ne se découpent pas et le même n° de semaine s'étale
  // sur toute la fenêtre.
  const days: Jour[] = [
    ...weekDays(start),
    ...weekDays(addDays(start, 7)),
  ]
    .slice(0, JOURS_CIBLES)
    .map((d) => ({ ...d, firstOfWeek: dowMon(d.iso) === 0 }));
  const isos = days.map((d) => d.iso);

  // Blocs-semaine (annee + n0 ISO) pour l'en-tete des tableaux.
  const weekBlocks: { num: number; year: number; span: number }[] = [];
  for (const d of days) {
    if (d.firstOfWeek || weekBlocks.length === 0) {
      const mon = mondayOf(new Date(d.iso + "T00:00"));
      weekBlocks.push({ num: isoWeekNumber(mon), year: addDays(mon, 3).getFullYear(), span: 1 });
    } else {
      weekBlocks[weekBlocks.length - 1].span += 1;
    }
  }

  const supabase = await getServerClient();
  const [{ data: quartsD }, { data: lignesD }, { data: jq }, ov, pq, profils, ligneVal, posteVal, { data: objD, error: eObj }] = await Promise.all([
    supabase.from("quart").select("code, libelle, ordre, creneau").order("ordre").returns<Quart[]>(),
    supabase
      .from("ligne")
      .select("id, nom, ordre_affichage, atelier:atelier_id(id, nom, ordre_affichage), poste(id, actif, categorie, effectif_requis)")
      .eq("actif", true)
      .returns<Ligne[]>(),
    supabase
      .from("jour_quart")
      .select("jour, quart_code, actif")
      .in("jour", isos)
      .returns<{ jour: string; quart_code: string; actif: boolean }[]>(),
    fetchAll<{ jour: string; ligne_id: string; quart_code: string; ouverte: boolean }>(() =>
      supabase
        .from("ouverture_quart")
        .select("jour, ligne_id, quart_code, ouverte")
        .in("jour", isos)
        .order("jour").order("ligne_id").order("quart_code")
        .returns<{ jour: string; ligne_id: string; quart_code: string; ouverte: boolean }[]>()
    ),
    chargerPosteQuart(supabase),
    getProfils(supabase, profile.siteId),
    chargerValidites(supabase, "ligne"),
    chargerValidites(supabase, "poste"),
    // Objectifs opérateurs de la quinzaine (≤ 14 j × quarts × services : bien
    // moins de 1000 lignes). Table absente (0103 pas encore jouée) = aucun objectif.
    supabase
      .from("objectif_operateurs")
      .select("atelier_id, jour, quart_code, nombre")
      .in("jour", isos)
      .returns<{ atelier_id: string; jour: string; quart_code: string; nombre: number }[]>(),
  ]);
  const objectifs: Record<string, number> = {};
  if (!eObj) for (const r of objD ?? []) objectifs[cleObjectif(r.atelier_id, r.jour, r.quart_code)] = r.nombre;
  // Validité datée (0071) à AUJOURD'HUI : ligne / poste fermé (date atteinte) est masqué.
  const todayIsoRef = isoDate(new Date());

  const quarts = quartsD ?? [];
  // Split : la « journée » (pleine journée, mise à part en bas) = le quart sans
  // créneau au plus petit ordre. Les autres (matin / après-midi / nuit) forment
  // les colonnes. Robuste (aucun code en dur) et correct multi-site.
  const journeeQuart =
    [...quarts].filter((q) => !q.creneau).sort((a, b) => a.ordre - b.ordre)[0] ?? null;
  const columnQuarts = quarts.filter((q) => q.code !== journeeQuart?.code);

  const jourQuartState: Record<string, boolean> = {};
  for (const r of jq ?? []) jourQuartState[`${r.quart_code}:${r.jour}`] = r.actif;
  const ouvertureState: Record<string, boolean> = {};
  for (const r of ov) ouvertureState[`${r.quart_code}:${r.ligne_id}:${r.jour}`] = r.ouverte;

  // Lignes triées comme au Référentiel : atelier, puis ordre_affichage, puis nom.
  // -> lignes regroupées par atelier dans la grille.
  const ordreThenNom = (a: Ligne, b: Ligne) =>
    (a.atelier?.ordre_affichage ?? 0) - (b.atelier?.ordre_affichage ?? 0) ||
    (a.atelier?.nom ?? "").localeCompare(b.atelier?.nom ?? "") ||
    (a.ordre_affichage ?? 0) - (b.ordre_affichage ?? 0) ||
    a.nom.localeCompare(b.nom);

  // Une ligne « tourne » sur un quart si elle a au moins un poste actif qui tourne
  // sur ce quart (effectif par quart, cf. src/lib/poste-quart.ts — « – » = ne tourne pas).
  const quartsDeLigne = (l: Ligne) =>
    quarts
      .filter((q) => (l.poste ?? []).some((p) => p.actif && actifLe(posteVal.get(p.id), todayIsoRef) && tourneSurQuart(pq, p.id, q.code)))
      .map((q) => q.code);

  // Besoin « Référentiel » en opérateurs d’une ligne, par quart : effectif sur
  // ce quart des postes actifs de catégorie « opérateur » (repli de l’objectif
  // quand la production n’a rien saisi — même calcul que le bilan du Planning).
  const effOperateurs = (l: Ligne) => {
    const out: Record<string, number> = {};
    for (const q of quarts) {
      let n = 0;
      for (const p of l.poste ?? [])
        if (p.actif && (p.categorie ?? "operateur") === "operateur" && actifLe(posteVal.get(p.id), todayIsoRef) && tourneSurQuart(pq, p.id, q.code))
          n += effectifSurQuart(pq, p.id, q.code, p.effectif_requis ?? 0);
      out[q.code] = n;
    }
    return out;
  };

  const lignes = (lignesD ?? [])
    .slice()
    .filter((l) => actifLe(ligneVal.get(l.id), todayIsoRef)) // fermeture datée atteinte -> ligne masquée
    .sort(ordreThenNom)
    .map((l) => ({
      id: l.id,
      nom: l.nom,
      atelierId: l.atelier?.id ?? "",
      atelierNom: l.atelier?.nom ?? "—",
      quarts: quartsDeLigne(l),
      effOp: effOperateurs(l),
    }))
    .filter((l) => l.quarts.length > 0);

  return (
    <>
      <div className="pagecol">
      <AppHeader role={profile.role} active="/ordonnancement" />
        <div className="headband headband-top">
        <div className="toolbar" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <PageTitle module="ordonnancement">Ordonnancement</PageTitle>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href="/ordonnancement/semaine-type" className="iconbtn" style={{ padding: "6px 12px" }}>
              ⚙️ Semaine type
            </Link>
          </div>
        </div>
        {/* Même frise que le Planning (2026-12-18), fenêtre de 2 semaines (la quinzaine). */}
        <div style={{ marginTop: 6, marginBottom: 10 }}>
          <PlanningNav base="/ordonnancement" semaine={startIso} param="debut" fenetre={2} />
        </div>
        </div>

        <OrdoGrid
          key={startIso}
          days={days}
          weekBlocks={weekBlocks}
          todayIso={isoDate(new Date())}
          currentWeekIsos={Array.from({ length: 7 }, (_, i) => isoDate(addDays(mondayOf(), i)))}
          quarts={quarts}
          columnQuarts={columnQuarts}
          journeeQuart={journeeQuart}
          lignes={lignes}
          jourQuartState={jourQuartState}
          ouvertureState={ouvertureState}
          profils={profils}
          canEdit={canEdit}
          objectifs={objectifs}
          canEditObjectif={canEditObjectif}
        />
      </div>
    </>
  );
}
