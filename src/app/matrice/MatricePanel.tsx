"use client";

import { useCallback, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import AtelierEquipeFiltres from "@/components/AtelierEquipeFiltres";
import ConducteurFiltre from "@/components/ConducteurFiltre";
import CompteurResultats from "@/components/CompteurResultats";
import SlideSwitch from "@/components/SlideSwitch";
import PageTitle from "@/components/PageTitle";
import Link from "next/link";
import { lienAvec } from "@/lib/navigation-filtres";
import MatrixGrid from "./MatrixGrid";
import LegendeModal from "./LegendeModal";

type Poste = { id: string; nom: string; objectifActuel?: number; objectifCible?: number; niveauMin?: number };
type Group = { ligneId: string; ligneNom: string; postes: Poste[] };
type Personne = { id: string; label: string; editable: boolean; interim?: boolean; avenir?: boolean; sansCompetence?: boolean };
type Cell = { a: number; c: number };
type Opt = { id: string; label: string };

export default function MatricePanel({
  groups,
  personnes,
  displayedIds = null,
  initial,
  canEditObjectif,
  ateliers,
  equipes,
  atelier,
  equipe,
  niveauLibelles,
  nbNiveaux,
  seuilCompetent,
  couleurs,
}: {
  groups: Group[];
  personnes: Personne[];
  displayedIds?: string[] | null;
  initial: Record<string, Cell>;
  canEditObjectif: boolean;
  ateliers: Opt[];
  equipes: Opt[];
  atelier: string;
  equipe: string;
  niveauLibelles: { niveau: number; libelle: string }[];
  nbNiveaux: number;
  seuilCompetent: number;
  couleurs: Record<number, string | null>;
}) {
  const [mode, setMode] = useState<"actuel" | "cible">("actuel");
  const [showLegende, setShowLegende] = useState(false);
  // Intitulés de poste verticaux (défaut) ou inclinés à 45° (non mémorisé).
  const [oblique, setOblique] = useState(false);
  // Compteur « affichés / total » remonté par la grille (reflète recherche +
  // filtres atelier/équipe + filtre ligne/poste). Initialisé au sous-ensemble
  // affiché pour éviter un flash « 0 » avant le 1er rendu de la grille.
  const [counts, setCounts] = useState(() => ({ n: displayedIds ? displayedIds.length : personnes.length, t: personnes.length }));
  const onCount = useCallback(
    (n: number, t: number) => setCounts((prev) => (prev.n === n && prev.t === t ? prev : { n, t })),
    [],
  );
  // La recherche vit dans l'en-tete (ligne 1) et pilote la grille. ⚠️ PORTÉE PAR
  // L'URL (?search=) : survit au rafraîchissement et VOYAGE entre Planning /
  // Personnel / Matrice / Habilitations (cf. MainNav). État local pour la
  // réactivité, écriture débouncée.
  const pathname = usePathname();
  const sp = useSearchParams();
  const [search, setSearch] = useState(() => sp.get("search") ?? "");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chooseSearch = (v: string) => {
    setSearch(v);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      const p = new URLSearchParams(window.location.search);
      if (v.trim()) p.set("search", v.trim()); else p.delete("search");
      // `history.replaceState` et non `router.replace` (2026-10-16) : la recherche
      // filtre côté client, le serveur ne la lit pas ; inutile de tout relire.
      const qs = p.toString();
      window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
    }, 500);
  };

  return (
    <>
      {/* En-tete en deux lignes, commun a Personnel / Matrice / Habilitations.
          Ligne 1 : titre · recherche · legende et lien du bilan.
          Ligne 2 : bascule Actuel / Cible a gauche · filtres a droite. */}
      <div className="headband headband-top">
        <div className="hb-l1">
          <PageTitle module="matrice">Matrice de polyvalence</PageTitle>
          <span className="hb-search">
            <input value={search} onChange={(e) => chooseSearch(e.target.value)} placeholder="🔍 Rechercher un nom…" />
            {search && (
              <button type="button" className="clear" onClick={() => chooseSearch("")} title="Effacer la recherche">✕</button>
            )}
          </span>
          <CompteurResultats affiches={counts.n} total={counts.t} />
          <span className="hb-fin">
            <button type="button" className="btn-sm btn-ghost" style={{ width: "auto", margin: 0 }} onClick={() => setShowLegende(true)}>
              📖 Légende
            </button>
            <Link href={lienAvec("/matrice/bilan", { atelier, equipe })} className="navlink" prefetch={false}>
              Voir le bilan &rarr;
            </Link>
          </span>
        </div>

        <div className="hb-l2">
          <SlideSwitch
            on={mode === "cible"}
            onChange={(v) => setMode(v ? "cible" : "actuel")}
            offLabel="Actuelle"
            onLabel="Cible"
            offColor="#1d4ed8"
            onColor="#16a34a"
            width={156}
            title="Basculer entre niveau actuel et niveau cible"
          />
          <SlideSwitch
            on={oblique}
            onChange={setOblique}
            offLabel="Verticaux"
            onLabel="Obliques"
            offColor="#475569"
            onColor="#475569"
            width={180}
            title="Intitulés de poste verticaux ou inclinés"
          />
          <span className="hb-fin">
            <AtelierEquipeFiltres base="/matrice" conserver={["search", "cond"]} ateliers={ateliers} equipes={equipes} atelier={atelier} equipe={equipe} />
            <ConducteurFiltre />
          </span>
        </div>
      </div>

      <div className="gridband">
        {groups.length === 0 ? (
          <p className="muted">Aucun poste actif (vérifiez le référentiel / le filtre atelier).</p>
        ) : (
          <MatrixGrid groups={groups} personnes={personnes} displayedIds={displayedIds} initial={initial} canEditObjectif={canEditObjectif} mode={mode} search={search} nbNiveaux={nbNiveaux} seuilCompetent={seuilCompetent} couleurs={couleurs} onCount={onCount} oblique={oblique} />
        )}
      </div>

      {showLegende && <LegendeModal niveauLibelles={niveauLibelles} nbNiveaux={nbNiveaux} couleurs={couleurs} onClose={() => setShowLegende(false)} />}
    </>
  );
}
