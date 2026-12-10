import { getCurrentSite } from "@/lib/current-site";
import { requireModule } from "@/lib/permissions";
import { getQuartsC } from "@/lib/refdata";
import { parseJour, parseMonday, isoDate, mondayOf } from "@/lib/week";
import { semaineDe, aujourdhuiDans } from "@/lib/affichage-semaine";
import AffichageBarre from "./AffichageBarre";
import AtelierPlanning from "./AtelierPlanning";
import MiseAJourEconome from "./MiseAJourEconome";
import { versionDonnees } from "../../actions";
import { filtresRetour, lienPlanning, avecRetour } from "@/lib/retour-planning";

export const dynamic = "force-dynamic";

export default async function AffichageAtelier({
  params,
  searchParams,
}: {
  params: Promise<{ atelier: string }>;
  searchParams: Promise<{ date?: string; semaine?: string; retour?: string }>;
}) {
  // Compte requis (2026-11-03) : une TV se connecte avec un compte au droit
  // « affichage » ; le site affiché est celui de ce compte.
  await requireModule("affichage", "read");
  const { atelier: param } = await params;
  const sp = await searchParams;
  // Multi-tenant : nom d'usine affiche en haut a droite pour qu'un ecran
  // couloir d'un site ne puisse pas etre confondu avec celui d'un autre.
  const site = await getCurrentSite();
  // Semaine affichée (2026-12-10) : TOUJOURS la semaine de la date de référence,
  // lundi → vendredi (+ samedi / dimanche s'ils portent une affectation, cf.
  // AtelierPlanning). La fenêtre de Param. RH n'est plus lue ici.
  //   - `?date=<jour>` : la semaine de ce jour (choix au menu Affichage, flèches) ;
  //   - `?semaine=<lundi>` (lien TV du Planning) : même semaine, la barre propose
  //     en plus le retour au Planning sur cette semaine ;
  //   - sans paramètre : la semaine d'aujourd'hui (fuseau du site).
  const semaine = sp.semaine && /^\d{4}-\d{2}-\d{2}$/.test(sp.semaine) ? isoDate(parseMonday(sp.semaine)) : null;
  // Filtres du Planning à rendre au retour (quart, équipe, vue…) : seules des clés
  // connues sont reprises, le chemin de retour reste /planning (retour-planning.ts).
  const retourFiltres = filtresRetour(sp.retour);
  // Bouton « ‹ » : en semaine du Planning, droit au Planning sur cette semaine et
  // ce service ; sinon, au choix des services (qui garde le retour au Planning).
  const retourPlanningSemaine = (() => {
    if (!semaine) return null;
    const q = new URLSearchParams(retourFiltres);
    q.set("semaine", semaine);
    q.set("atelier", param);
    return lienPlanning(q.toString());
  })();
  const aujourdhui = aujourdhuiDans(site.fuseau);
  const pivot = semaine ? parseMonday(semaine) : parseJour(sp.date ?? aujourdhui);
  const days = semaineDe(pivot);
  // Comparaison au lundi de la semaine courante : sert au sélecteur de semaine de
  // la barre (« Semaine en cours » / « Revenir à cette semaine »).
  const pivotIso = isoDate(pivot);
  const estCourant = isoDate(mondayOf(pivot)) === isoDate(mondayOf(parseJour(aujourdhui)));

  // Liste des quarts du parametrage : sert de repli aux placements historiques
  // sans `quart_code` (cf. src/lib/quarts.ts).
  const quarts = await getQuartsC();
  // Version des données au moment de l'affichage : l'écran ne se recharge que si
  // elle change (cf. MiseAJourEconome).
  const version = await versionDonnees();

  return (
    // Cadre de l'écran TV ; à l'impression, une feuille A3 par section (cf.
    // AtelierPlanning / FeuillesImpression).
    <div id="affichage-feuille" style={{ padding: "18px 24px" }}>
      <MiseAJourEconome version={version} suitAujourdhui={!sp.date && !semaine} />
      <AtelierPlanning
        atelierRef={param}
        site={site}
        quarts={quarts}
        days={days}
        actions={({ debutIso, finIso }) => (
          <AffichageBarre
            cadreId="affichage-feuille"
            pivotIso={pivotIso}
            debutIso={debutIso}
            finIso={finIso}
            estCourant={estCourant}
            semaine={semaine}
            retourPlanning={retourPlanningSemaine}
            retourServices={avecRetour("/affichage", retourFiltres)}
            retourFiltres={retourFiltres}
          />
        )}
      />
    </div>
  );
}
