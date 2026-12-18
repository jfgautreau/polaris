"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { parseMonday, isoDate, mondayOf } from "@/lib/week";
import { libellePlage, moisFrise, rangSousFenetre, semainesFrise } from "@/lib/frise-semaines";
import s from "./PlanningNav.module.css";

// Largeur d'une semaine dans la frise (px) et étendue de part et d'autre de la
// semaine affichée. La frise est reconstruite autour de chaque nouvelle semaine.
const W = 44;
const ETENDUE = 52;
// Molette : un cran (~100 px de deltaY) = une semaine ; la navigation part quand
// la molette s'arrête, pour ne pas recharger la page à chaque cran.
const CRAN = 60;
const ATTENTE_MOLETTE = 350;

// Navigation du Planning (2026-12-15, remplace les rangées Année / Mois / Semaine) :
// une frise continue de semaines qu'on fait glisser (souris, molette, ← →) sous une
// fenêtre fixe de 3 semaines. Ce qui est dans la fenêtre = S, S+1, S+2 du Planning.
// Un clic sur une semaine l'amène en première position.
// Réutilisée par l'Ordonnancement (2026-12-18) : `fenetre` = 2 semaines, paramètre
// d'URL `debut` au lieu de `semaine`.
// Cadre visible : 13 semaines ; la fenêtre est centrée, le reste en marge de la piste.
const VISIBLES = 13;
export default function PlanningNav({
  base,
  semaine,
  extra = {},
  param = "semaine",
  fenetre = 3,
}: {
  base: string;
  semaine: string;
  extra?: Record<string, string>;
  /** Paramètre d'URL portant le lundi affiché en premier. */
  param?: string;
  /** Nombre de semaines sous la fenêtre (affichées à l'écran). */
  fenetre?: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const centre = parseMonday(semaine);
  const centreIso = isoDate(centre);
  const todayMonday = isoDate(mondayOf());

  const semaines = useMemo(() => semainesFrise(parseMonday(centreIso), ETENDUE, ETENDUE), [centreIso]);
  const mois = useMemo(() => moisFrise(semaines), [semaines]);
  const iToday = semaines.findIndex((w) => w.iso === todayMonday);

  const friseRef = useRef<HTMLDivElement>(null);
  const [rang, setRang] = useState(ETENDUE);
  const [drag, setDrag] = useState(false);
  const geste = useRef({ actif: false, x0: 0, s0: 0, bouge: false, pointer: -1 });
  const molette = useRef({ acc: 0, timer: 0 });

  // Nouvelle semaine (navigation terminée) : la frise est recentrée sans animation.
  useLayoutEffect(() => {
    const el = friseRef.current;
    if (el) el.scrollLeft = ETENDUE * W;
    setRang(ETENDUE);
  }, [centreIso]);

  const naviguer = (i: number) => {
    const w = semaines[i];
    if (!w || w.iso === centreIso) return;
    const p = new URLSearchParams({ ...extra, [param]: w.iso });
    start(() => router.push(`${base}?${p.toString()}`));
  };
  // Dernière version de naviguer, pour l'écouteur de molette posé une seule fois.
  const naviguerRef = useRef(naviguer);
  naviguerRef.current = naviguer;

  const placer = (i: number, doux: boolean) => {
    const el = friseRef.current;
    if (!el) return;
    const r = Math.max(0, Math.min(semaines.length - fenetre, i));
    el.scrollTo({ left: r * W, behavior: doux ? "smooth" : "auto" });
    setRang(r);
    return r;
  };
  const allerA = (i: number) => {
    const r = placer(i, true);
    if (r !== undefined) naviguer(r);
  };

  // Molette (non passive pour bloquer le défilement de la page).
  useEffect(() => {
    const el = friseRef.current;
    if (!el) return;
    const nb = semaines.length;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const m = molette.current;
      // deltaMode 1 = lignes (Firefox) : ramené à des pixels.
      const d = (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 40 : 1);
      m.acc += d;
      let pas = 0;
      while (m.acc >= CRAN) { pas++; m.acc -= CRAN; }
      while (m.acc <= -CRAN) { pas--; m.acc += CRAN; }
      if (pas !== 0) {
        el.scrollLeft = (rangSousFenetre(el.scrollLeft, W, nb, fenetre) + pas) * W;
        setRang(rangSousFenetre(el.scrollLeft, W, nb, fenetre));
      }
      window.clearTimeout(m.timer);
      m.timer = window.setTimeout(() => {
        m.acc = 0;
        const r = rangSousFenetre(el.scrollLeft, W, nb, fenetre);
        el.scrollTo({ left: r * W, behavior: "smooth" });
        naviguerRef.current(r);
      }, ATTENTE_MOLETTE);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.clearTimeout(molette.current.timer);
    };
  }, [semaines, fenetre]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = friseRef.current;
    if (!el) return;
    geste.current = { actif: true, x0: e.clientX, s0: el.scrollLeft, bouge: false, pointer: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = geste.current;
    const el = friseRef.current;
    if (!g.actif || !el) return;
    const dx = e.clientX - g.x0;
    if (!g.bouge && Math.abs(dx) > 4) {
      g.bouge = true;
      setDrag(true);
      el.setPointerCapture(g.pointer);
    }
    if (g.bouge) {
      el.scrollLeft = g.s0 - dx;
      setRang(rangSousFenetre(el.scrollLeft, W, semaines.length, fenetre));
    }
  };
  const finGeste = () => {
    const g = geste.current;
    const el = friseRef.current;
    if (!g.actif) return;
    g.actif = false;
    setDrag(false);
    if (g.bouge && el) allerA(rangSousFenetre(el.scrollLeft, W, semaines.length, fenetre));
  };
  const onClickSemaine = (i: number) => {
    if (geste.current.bouge) {
      geste.current.bouge = false; // fin d'un glisser, pas un clic
      return;
    }
    allerA(i);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      allerA(rang + (e.key === "ArrowRight" ? 1 : -1));
    }
  };

  const premiere = semaines[rang];
  const derniere = semaines[rang + fenetre - 1];
  const anneeCourante = semaines[iToday]?.annee ?? new Date().getFullYear();
  const autreAnnee = !!premiere && !!derniere && (premiere.annee !== anneeCourante || derniere.annee !== anneeCourante);

  return (
    <div className={s.nav} style={{ opacity: pending ? 0.6 : 1, transition: "opacity .1s" }}>
      <div className={s.cadre}>
        <div
          ref={friseRef}
          className={drag ? `${s.frise} ${s.drag}` : s.frise}
          tabIndex={0}
          aria-label="Semaines : glisser, molette ou flèches gauche / droite"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finGeste}
          onPointerCancel={finGeste}
          onKeyDown={onKeyDown}
        >
          <div className={s.piste} style={{ padding: `0 ${((VISIBLES - fenetre) * W) / 2}px` }}>
            <div className={s.mois}>
              {mois.map((m) => (
                <div key={m.cle} className={m.janvier ? s.annee : undefined} style={{ width: m.nb * W }}>
                  {m.libelle}
                </div>
              ))}
            </div>
            <div className={s.sems}>
              {semaines.map((w, i) => {
                const cls = [s.sem, w.iso < todayMonday ? s.passe : "", w.iso === todayMonday ? s.today : ""].join(" ");
                return (
                  <div key={w.iso} className={cls} onClick={() => onClickSemaine(i)} title={w.iso === todayMonday ? "Semaine en cours" : `Lundi ${w.date}`}>
                    S{w.num}
                    <small>{w.date}</small>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className={s.fenetre} style={{ width: fenetre * W }} aria-hidden />
      </div>
      <div className={s.barre}>
        <button type="button" className={s.fleche} onClick={() => allerA(rang - 1)} title="Semaine précédente">
          &lsaquo;
        </button>
        <button
          type="button"
          className={s.auj}
          onClick={() => {
            const p = new URLSearchParams({ ...extra, [param]: todayMonday });
            if (iToday >= 0) placer(iToday, true);
            if (todayMonday !== centreIso) start(() => router.push(`${base}?${p.toString()}`));
          }}
          title="Revenir à la semaine en cours"
        >
          <span className={s.point} />
          Aujourd&apos;hui
        </button>
        <button type="button" className={s.fleche} onClick={() => allerA(rang + 1)} title="Semaine suivante">
          &rsaquo;
        </button>
        {premiere && derniere && (
          <span
            className={autreAnnee ? `${s.plage} ${s.autreAnnee}` : s.plage}
            title={autreAnnee ? "Autre année que l'année en cours" : undefined}
          >
            {libellePlage(premiere, derniere)}
          </span>
        )}
        <span className={s.aide}>glisser · molette · ← →</span>
      </div>
    </div>
  );
}
