import { getAdminClient } from "@/lib/supabase-server";
import { getCurrentSite } from "@/lib/current-site";
import { requireModule } from "@/lib/permissions";
import { getQuartsC } from "@/lib/refdata";
import { parseJour } from "@/lib/week";
import { semaineDe, aujourdhuiDans } from "@/lib/affichage-semaine";
import AtelierPlanning from "../atelier/[atelier]/AtelierPlanning";
import ImpressionAuto from "./ImpressionAuto";
import { filtresRetour } from "@/lib/retour-planning";

export const dynamic = "force-dynamic";

// Impression des plannings (version affichage TV) : une feuille A3 portrait par
// section (Matin, Après-midi, Nuit) de chaque service.
// Ouverte depuis /affichage, où l'on coche les services (`?atelier=…` répété) ;
// sans `atelier`, tous les services ayant du contenu. L'impression se lance
// automatiquement (ImpressionAuto). Réservée au droit « affichage » (compte
// requis depuis le 2026-11-03), résolue au site courant (impersonation-aware).
export default async function ImpressionTousLesPlannings({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; atelier?: string | string[]; retour?: string }>;
}) {
  await requireModule("affichage", "read");
  const sp = await searchParams;
  const site = await getCurrentSite();
  // La semaine de la date de référence (2026-12-10) : lundi → vendredi, + samedi /
  // dimanche s'ils portent une affectation (AtelierPlanning). Sans date : la
  // semaine d'aujourd'hui, dans le fuseau du site.
  const days = semaineDe(parseJour(sp.date ?? aujourdhuiDans(site.fuseau)));
  const quarts = await getQuartsC();

  const admin = getAdminClient();
  // Ateliers du site AYANT au moins une ligne active avec un poste actif : sinon
  // une page A3 blanche par atelier vide. Bornés au site (service_role).
  const { data: ateliersD } = await admin
    .from("atelier")
    .select("id, nom")
    .eq("site_id", site.id)
    .order("ordre_affichage").order("nom")
    .returns<{ id: string; nom: string }[]>();
  const { data: lignesD } = await admin
    .from("ligne")
    .select("atelier_id, actif, poste(actif)")
    .eq("site_id", site.id)
    .eq("actif", true)
    .returns<{ atelier_id: string; actif: boolean; poste: { actif: boolean }[] }[]>();
  const atelierAvecContenu = new Set<string>();
  for (const l of lignesD ?? []) {
    if ((l.poste ?? []).some((p) => p.actif)) atelierAvecContenu.add(l.atelier_id);
  }
  // Services cochés : les identifiants venus de l'URL ne servent qu'à FILTRER la
  // liste du site (jamais lus tels quels) — un id d'un autre site est ignoré.
  const choisis = new Set([sp.atelier ?? []].flat().filter(Boolean));
  const ateliers = (ateliersD ?? []).filter(
    (a) => atelierAvecContenu.has(a.id) && (choisis.size === 0 || choisis.has(a.id)),
  );

  return (
    <div>
      <ImpressionAuto retour={filtresRetour(sp.retour)} />

      {/* Une feuille A3 portrait par section (Matin, Après-midi, Nuit) de chaque
          service, mise à l'échelle pour remplir la page : règles et mesure portées
          par AtelierPlanning / FeuillesImpression (2026-11-05). */}
      <style>{`
        .atelier-page { padding: 18px 24px; }
        @media print { .atelier-page { padding: 0; } }
      `}</style>

      {ateliers.length === 0 ? (
        <p className="muted" style={{ padding: 24 }}>
          Aucun service avec des lignes actives à imprimer.
        </p>
      ) : (
        ateliers.map((a) => (
          <section key={a.id} className="atelier-page">
            <AtelierPlanning atelierRef={a.id} site={site} quarts={quarts} days={days} />
          </section>
        ))
      )}
    </div>
  );
}
