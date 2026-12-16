"use client";

import { useState } from "react";

const carre = (style: React.CSSProperties) => (
  <span style={{ display: "inline-block", width: 12, height: 12, verticalAlign: "-2px", marginRight: 6, flex: "none", ...style }} />
);

// Légende du Planning (2026-12-15) : un petit bouton centré sous la grille ; la
// légende s'ouvre au survol (ou au clic / focus clavier) au-dessus du bouton.
// Remplace le paragraphe de trois lignes qui prenait une rangée de grille.
export default function LegendePlanning() {
  const [ouvert, setOuvert] = useState(false);
  return (
    <div
      className="noprint"
      style={{ position: "relative", display: "flex", justifyContent: "center", marginTop: 4 }}
      onMouseEnter={() => setOuvert(true)}
      onMouseLeave={() => setOuvert(false)}
    >
      <button
        type="button"
        onClick={() => setOuvert((o) => !o)}
        onFocus={() => setOuvert(true)}
        onBlur={() => setOuvert(false)}
        aria-expanded={ouvert}
        style={{ margin: 0, width: "auto", height: 22, padding: "0 12px", boxSizing: "border-box", lineHeight: 1, fontSize: 12, fontWeight: 600, color: "var(--muted)", background: "#fff", border: "1px solid var(--border)", borderRadius: 999 }}
      >
        Légende
      </button>
      {ouvert && (
        // paddingBottom = pont invisible : la souris passe du bouton à la bulle sans la fermer.
        <div style={{ position: "absolute", bottom: "100%", left: "50%", transform: "translateX(-50%)", width: "min(760px, 92vw)", zIndex: 100, paddingBottom: 6 }}>
        <div
          role="tooltip"
          style={{ background: "#fff", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "0 10px 28px rgba(0,0,0,.16)", padding: "12px 16px", fontSize: 12, lineHeight: 1.5, color: "var(--text)" }}
        >
          <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "grid", gap: 5 }}>
            <li>
              Survolez une case et cliquez sur <strong>&raquo;</strong> pour recopier sa valeur (poste, NT, absence ou
              « non-affecté ») : du lundi au jeudi sur la fin de la semaine en cours, à partir du vendredi sur la semaine
              suivante ; elle remplace les affectations déjà posées, jamais une absence ni un TP.
            </li>
            <li style={{ display: "flex", alignItems: "center" }}>{carre({ background: "#fef2f2", border: "1px solid #fca5a5" })}Fond rouge = hors compétence</li>
            <li style={{ display: "flex", alignItems: "center" }}>{carre({ background: "#fffbeb", border: "1px solid #f59e0b" })}Fond jaune = sur-effectif</li>
            <li style={{ display: "flex", alignItems: "center" }}>{carre({ background: "#fef2f2", outline: "2px solid #dc2626", outlineOffset: -2 })}Encadré rouge = forçage, habilitation manquante</li>
            <li style={{ display: "flex", alignItems: "center" }}>
              {carre({ boxShadow: "inset 0 0 0 2px #ea580c" })}Encadré orange = coupure de 11 h non respectée (repos réel entre deux journées travaillées)
            </li>
            <li style={{ display: "flex", alignItems: "center" }}>
              <span style={{ background: "#1d4ed8", color: "#fff", borderRadius: 3, padding: "0 3px", fontSize: 10, marginRight: 6 }}>🕐</span>
              Horaire spécifique (survolez une case placée)
            </li>
            <li style={{ display: "flex", alignItems: "center" }}>
              {carre({ background: "#ffedd5", outline: "2px dashed #ea580c", outlineOffset: -2 })}
              Colonne hachurée = quart fermé par l&apos;ordo : les postes déjà posés sont à réaffecter (pastille ⛔) ; absence, NT
              ou TP restent possibles, pas de nouveau poste
            </li>
            <li>Cliquez une pastille de la ligne « Alertes » pour surligner les cases concernées.</li>
            <li>Jour sans production = semaine non initialisée par l&apos;ordonnancement.</li>
            <li>
              Cliquez une case puis <kbd>Suppr</kbd> pour l&apos;effacer ; <strong>glissez</strong> une affectation (poste, NT,
              TP) vers une case vide pour la déplacer (les absences ne se déplacent pas).
            </li>
          </ul>
        </div>
        </div>
      )}
    </div>
  );
}
