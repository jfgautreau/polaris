"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import Logo from "@/components/Logo";
import { addDays, isoDate, isoWeekNumber, mondayOf } from "@/lib/week";
import { avecRetour } from "@/lib/retour-planning";

// Barre d'actions de l'ecran TV : retour au menu Affichage, choix de la semaine
// affichee, impression PDF et retour a l'application. Masquee a l'impression
// (`noprint`).
//
// Impression (2026-11-05) : une feuille A3 portrait par section (Matin,
// Après-midi, Nuit), mise à l'échelle pour remplir la page — règles et mesure
// portées par AtelierPlanning / FeuillesImpression. Ici, seul le cadre de l'écran
// perd son retrait à l'impression.

// Gabarit commun aux commandes : le bouton porte une bordure, le logo n'en a pas.
const TAILLE = 42;

function jjmm(iso: string) {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

export default function AffichageBarre({
  cadreId,
  pivotIso,
  debutIso,
  finIso,
  estCourant,
  semaine = null,
  retourPlanning = null,
  retourFiltres = "",
  retourServices = "/affichage",
}: {
  cadreId: string;
  pivotIso: string;
  debutIso: string;
  finIso: string;
  estCourant: boolean;
  // Ouvert depuis le Planning (`?semaine=<lundi>`) : lien de retour vers le
  // Planning sur cette semaine.
  semaine?: string | null;
  retourPlanning?: string | null;
  // Filtres du Planning (quart, équipe…) à conserver en changeant de semaine.
  retourFiltres?: string;
  // Choix des services, avec le retour au Planning s'il y en a un.
  retourServices?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();

  // Navigation de semaine : `?date` choisit la semaine affichée (lundi →
  // vendredi, + week-end s'il porte une affectation, cf. affichage-semaine.ts).
  // ± 7 jours = semaine précédente / suivante ; « cette semaine » retire le
  // paramètre (retour à la semaine d'aujourd'hui).
  const pivot = new Date(pivotIso + "T00:00");
  // Ouvert depuis le Planning, on reste calé sur les lundis (`?semaine`) et l'on
  // REMPLACE l'entrée d'historique : le bouton Précédent du navigateur ramène au
  // Planning, pas à la semaine d'avant.
  const allerA = (iso: string | null) => {
    if (semaine) router.replace(`${pathname}?semaine=${iso ?? isoDate(mondayOf())}${retourFiltres ? `&retour=${encodeURIComponent(retourFiltres)}` : ""}`);
    else router.push(avecRetour(iso ? `${pathname}?date=${iso}` : pathname, retourFiltres));
  };

  return (
    <>
      {/* Le @page A3 portrait est posé par AtelierPlanning. */}
      <style>{`
        @media print {
          #${cadreId} { padding: 0 !important; }
        }
      `}</style>

      <div className="noprint" style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {/* Retour à l'écran de base (choix des services), sans passer par le
            bouton Précédent du navigateur. */}
        <Link
          href={retourPlanning ?? retourServices}
          prefetch={false}
          title={retourPlanning ? "Revenir au Planning, sur cette semaine" : "Revenir au choix des services (menu Affichage)"}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: TAILLE,
            boxSizing: "border-box",
            padding: "0 14px",
            background: "#fff",
            color: "#1d4ed8",
            border: "1px solid var(--border)",
            borderRadius: 9,
            fontWeight: 600,
            fontSize: 15,
            textDecoration: "none",
            whiteSpace: "nowrap",
          }}
        >
          <span aria-hidden="true" style={{ fontSize: 20, lineHeight: 1 }}>&lsaquo;</span> {retourPlanning ? "Planning" : "Services"}
        </Link>
        {/* Selecteur de semaine : precedente / periode affichee / suivante. */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            onClick={() => allerA(isoDate(addDays(pivot, -7)))}
            title="Semaine précédente"
            aria-label="Semaine précédente"
            style={btnFleche}
          >
            &lsaquo;
          </button>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1.2, minWidth: 120 }}>
            <span style={{ fontSize: 15, fontWeight: 700, whiteSpace: "nowrap" }}>
              S{isoWeekNumber(pivot)} · {jjmm(debutIso)} → {jjmm(finIso)}
            </span>
            {estCourant ? (
              <span style={{ fontSize: 11, color: "#16a34a", fontWeight: 600 }}>Semaine en cours</span>
            ) : (
              <button
                type="button"
                onClick={() => allerA(null)}
                style={{ width: "auto", margin: 0, padding: 0, border: "none", background: "transparent", color: "#1d4ed8", fontSize: 11, fontWeight: 600, cursor: "pointer", textDecoration: "underline" }}
              >
                Revenir à cette semaine
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => allerA(isoDate(addDays(pivot, 7)))}
            title="Semaine suivante"
            aria-label="Semaine suivante"
            style={btnFleche}
          >
            &rsaquo;
          </button>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          title="Imprimer / enregistrer en PDF (A3 portrait : une page Matin, une Après-midi, une Nuit)"
          aria-label="Imprimer"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            // Meme gabarit que le logo a cote.
            width: TAILLE,
            height: TAILLE,
            padding: 0,
            margin: 0,
            // Fond clair : la couleur doit etre posee explicitement, le style
            // global des boutons impose du blanc (cf. CLAUDE.md).
            background: "#fff",
            color: "#1d4ed8",
            border: "1px solid var(--border)",
            borderRadius: 9,
            cursor: "pointer",
          }}
        >
          {/* Imprimante : capot, corps, feuille qui sort. */}
          <svg viewBox="0 0 24 24" width={Math.round(TAILLE * 0.62)} height={Math.round(TAILLE * 0.62)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 9V3h10v6" />
            <path d="M7 18H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
            <rect x="7" y="15" width="10" height="6" rx="1" />
          </svg>
        </button>

        <Link
          href="/"
          title="Revenir à l'accueil"
          aria-label="Revenir à l'application"
          style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}
        >
          <Logo size={TAILLE} id="affichage" />
        </Link>
      </div>
    </>
  );
}

const btnFleche: React.CSSProperties = {
  width: 34,
  height: 34,
  padding: 0,
  margin: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 22,
  fontWeight: 800,
  lineHeight: 1,
  background: "#fff",
  color: "#1d4ed8",
  border: "1px solid var(--border)",
  borderRadius: 9,
  cursor: "pointer",
};
