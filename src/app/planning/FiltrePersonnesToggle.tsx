"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

// Bascule d'un filtre « personnes » du Planning (?interim=1, ?pend=1) : même
// gabarit 30×30 que le bouton Conducteurs ; préserve tous les autres paramètres.
// Combinée aux autres filtres (intersection) ; la recherche par nom passe outre.
export default function FiltrePersonnesToggle({
  param,
  actif,
  libelle,
  titreActif,
  titreInactif,
  fondActif = "var(--primary)",
  texteActif = "#fff",
  children,
}: {
  param: string;
  actif: boolean;
  libelle: string;
  titreActif: string;
  titreInactif: string;
  fondActif?: string;
  texteActif?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const [pending, start] = useTransition();

  function go() {
    const p = new URLSearchParams(sp.toString());
    if (actif) p.delete(param);
    else p.set(param, "1");
    const qs = p.toString();
    start(() => router.push(qs ? `/planning?${qs}` : "/planning"));
  }

  return (
    <button
      type="button"
      onClick={go}
      aria-label={libelle}
      aria-pressed={actif}
      title={actif ? titreActif : titreInactif}
      style={{
        opacity: pending ? 0.5 : 1,
        transition: "opacity .1s",
        // Largeur au contenu (libellé « Intérim »), 30 px au moins comme les boutons icône.
        width: "auto",
        minWidth: 30,
        height: 30,
        boxSizing: "border-box",
        flex: "none",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        // Annule le style global `button` (margin-top 18px + width 100%).
        margin: 0,
        padding: "0 6px",
        lineHeight: 1,
        border: "1px solid var(--border)",
        borderRadius: 8,
        background: actif ? fondActif : "#fff",
        color: actif ? texteActif : "var(--text)",
        cursor: "pointer",
        fontSize: 11,
        fontWeight: 700,
      }}
    >
      {children}
    </button>
  );
}
