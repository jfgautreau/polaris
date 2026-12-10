import { getAdminClient } from "@/lib/supabase-server";
import { requireModule } from "@/lib/permissions";
import { getCurrentSite } from "@/lib/current-site";
import { getNomApplication } from "@/lib/nom-application-server";
import Link from "next/link";
import SelectionServices from "./SelectionServices";
import { filtresRetour, lienPlanning, preselectionAffichage } from "@/lib/retour-planning";
import { aujourdhuiDans } from "@/lib/affichage-semaine";

// Index des affichages couloir. Reserve aux droits "affichage". Deux usages :
//   - cocher plusieurs services et les imprimer d'un coup (/affichage/impression) ;
//   - ouvrir l'ecran TV d'UN service (lien par service), pour les ecrans de couloir.
export const dynamic = "force-dynamic";

type Atelier = { id: string; nom: string };

export default async function AffichageIndex({ searchParams }: { searchParams: Promise<{ retour?: string }> }) {
  await requireModule("affichage", "read");
  // Ouvert depuis le bouton TV du Planning : « ‹ Planning » le rouvre avec ses filtres.
  const retour = filtresRetour((await searchParams).retour);
  const [site, nomApp] = await Promise.all([getCurrentSite(), getNomApplication()]);
  const admin = getAdminClient();
  // MULTI-SITE : borne par site_id (service_role bypass la RLS).
  const { data } = await admin
    .from("atelier")
    .select("id, nom")
    .eq("actif", true)
    .eq("site_id", site.id)
    .order("ordre_affichage").order("nom")
    .returns<Atelier[]>();
  const ateliers = data ?? [];
  // Date de référence préremplie avec aujourd'hui (fuseau du site).
  const aujourdhui = aujourdhuiDans(site.fuseau);
  // Ouvert depuis le bouton TV du Planning : services de son filtre cochés, date
  // de référence dans la semaine qu'il montrait (sinon : rien de coché, aujourd'hui).
  const pre = preselectionAffichage(retour, ateliers.map((a) => a.id), aujourdhui);

  return (
    <div className="container">
      {/* Écran sans menu : retour à l'accueil de l'application sans le bouton
          Précédent du navigateur (2026-11-05). */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <h1>Affichage couloir</h1>
        <Link
          href={retour ? lienPlanning(retour) : "/"}
          prefetch={false}
          title={retour ? "Revenir au Planning, avec ses filtres" : `Revenir à l'accueil de ${nomApp}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 14px",
            background: "#fff",
            color: "#1d4ed8",
            border: "1px solid var(--border)",
            borderRadius: 9,
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>&lsaquo;</span> {retour ? "Retour au Planning" : `Retour à ${nomApp}`}
        </Link>
      </div>
      <p className="muted">Cochez les services à imprimer ensemble, ou ouvrez l&apos;écran TV d&apos;un service. Affichée : la semaine de la date de référence, lundi → vendredi, + samedi / dimanche s&apos;ils portent une affectation.</p>
      <div className="card">
        <SelectionServices ateliers={ateliers} retour={retour} aujourdhui={aujourdhui} cochesInit={pre.coches} dateInit={pre.date} />
      </div>

      {/* Affichage par poste (2026-12-04) : la vue Par poste du Planning, imprimée
          pour la semaine de la date de référence, une feuille A4 paysage par quart. */}
      <h2 style={{ marginTop: 28 }}>Affichage par poste</h2>
      <p className="muted">Cochez les services : pour la semaine de la date de référence (lundi → vendredi, + samedi / dimanche s&apos;ils portent une affectation), une page A4 paysage par quart, une rangée par place.</p>
      <div className="card">
        <SelectionServices
          ateliers={ateliers}
          retour={retour}
          aujourdhui={aujourdhui}
          cochesInit={pre.coches}
          dateInit={pre.date}
          cible="/affichage/par-poste"
          ecranTv={false}
          consigne="Cochez les services à imprimer (A4 paysage, une page par quart de chaque service)."
        />
      </div>
    </div>
  );
}
