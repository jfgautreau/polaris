"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { basculerSelection, ecrireListe, lireListe } from "@/lib/planning-filtres";

type Opt = { id: string; label: string };

// Filtres « Atelier » et « Équipe » en segments, portes par l'URL.
// Partage entre la Matrice et les Habilitations : meme presentation, meme
// comportement, un seul endroit a corriger. `base` est la route a repeindre.
export default function AtelierEquipeFiltres({
  base,
  ateliers = [],
  equipes = [],
  atelier = "",
  equipe = "",
  conserver = [],
}: {
  base: string;
  ateliers?: Opt[];
  equipes?: Opt[];
  atelier?: string;
  equipe?: string;
  /** Paramètres d'URL de l'écran à recopier (filtres côté client), sinon perdus. */
  conserver?: string[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  function go(next: { atelier?: string; equipe?: string }) {
    const a = next.atelier ?? atelier;
    const e = next.equipe ?? equipe;
    const actuels = new URLSearchParams(window.location.search);
    const params = new URLSearchParams();
    for (const k of conserver) {
      const v = actuels.get(k);
      if (v) params.set(k, v);
    }
    if (a) params.set("atelier", a);
    if (e) params.set("equipe", e);
    const qs = params.toString();
    start(() => router.push(qs ? `${base}?${qs}` : base));
  }

  // Ctrl+clic (2026-12-11) : ajoute / retire la valeur ; « a,b » dans l'URL.
  const ats = lireListe(atelier);
  const eqs = lireListe(equipe);
  const ctrl = (e: React.MouseEvent) => e.ctrlKey || e.metaKey;

  return (
    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", opacity: pending ? 0.5 : 1, transition: "opacity .1s" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span className="muted">Service :</span>
        <div className="segments">
          <button type="button" className={ats.length === 0 ? "seg active" : "seg"} onClick={() => go({ atelier: "" })}>
            Tous
          </button>
          {ateliers.map((a) => (
            <button
              key={a.id}
              type="button"
              className={ats.includes(a.id) ? "seg active" : "seg"}
              onClick={(ev) => go({ atelier: ecrireListe(basculerSelection(ats, a.id, ctrl(ev))) })}
              title="Ctrl+clic : sélection multiple"
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span className="muted">Équipe :</span>
        <div className="segments">
          <button type="button" className={eqs.length === 0 ? "seg active" : "seg"} onClick={() => go({ equipe: "" })}>
            Toutes
          </button>
          {equipes.map((e2) => (
            <button
              key={e2.id}
              type="button"
              className={eqs.includes(e2.id) ? "seg active" : "seg"}
              onClick={(ev) => go({ equipe: ecrireListe(basculerSelection(eqs, e2.id, ctrl(ev))) })}
              title="Ctrl+clic : sélection multiple"
            >
              {e2.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
