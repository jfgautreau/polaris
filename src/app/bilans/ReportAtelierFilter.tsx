"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { basculerSelection, ecrireListe, lireListe } from "@/lib/planning-filtres";

type Atelier = { id: string; nom: string };

export default function ReportAtelierFilter({
  ateliers,
  atelier,
  avecTous = true,
}: {
  ateliers: Atelier[];
  atelier: string;
  // Certains rapports n'ont de sens que par atelier (Adequation charge/capacite) :
  // melanger les besoins de tous les ateliers n'y veut rien dire.
  avecTous?: boolean;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const path = usePathname();

  function go(a: string) {
    const p = new URLSearchParams(sp.toString());
    if (a) p.set("atelier", a);
    else p.delete("atelier");
    const qs = p.toString();
    router.push(qs ? `${path}?${qs}` : path);
  }

  if (ateliers.length === 0) return null;
  // Ctrl+clic (2026-12-11) : sélection multiple (« a,b »), sauf rapport « un service à la fois ».
  const choisis = lireListe(atelier);
  const multi = avecTous;

  return (
    <div className="noprint" style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
      <span className="muted" style={{ fontWeight: 600 }}>Service :</span>
      <div className="segments">
        {avecTous && (
          <button type="button" className={choisis.length === 0 ? "seg active" : "seg"} onClick={() => go("")}>
            Tous
          </button>
        )}
        {ateliers.map((a) => (
          <button
            key={a.id}
            type="button"
            className={choisis.includes(a.id) ? "seg active" : "seg"}
            onClick={(e) => go(ecrireListe(basculerSelection(choisis, a.id, multi && (e.ctrlKey || e.metaKey))))}
            title={multi ? "Ctrl+clic : sélection multiple" : undefined}
          >
            {a.nom}
          </button>
        ))}
      </div>
    </div>
  );
}
