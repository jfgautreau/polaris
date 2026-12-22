"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// Fenêtre « Horaire spécifique » de la pendule du Planning.
// Avant (2026-12-22) : `position: absolute` dans la case — rognée par la zone
// défilante de la grille et recouverte par les rangées suivantes, le bouton OK
// restait caché. Désormais : portail dans <body>, `position: fixed` calculée
// depuis la case (getBoundingClientRect), sous la case ou au-dessus s'il manque
// de place, bornée à la fenêtre ; fermée au défilement extérieur (convention
// des popovers, cf. InfoBulle).
const MARGE = 8;

export default function PopoverHoraire({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ancre = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const fermer = useRef(onClose);
  useLayoutEffect(() => {
    fermer.current = onClose;
  });

  useLayoutEffect(() => {
    const placer = () => {
      const cellule = ancre.current?.closest("td") ?? ancre.current?.parentElement;
      const p = pop.current;
      if (!cellule || !p) return;
      const r = cellule.getBoundingClientRect();
      const h = p.offsetHeight;
      const w = p.offsetWidth;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const dessous = vh - r.bottom - MARGE;
      const top = dessous >= h || r.top - MARGE < h
        ? Math.max(MARGE, Math.min(r.bottom + 2, vh - h - MARGE))
        : Math.max(MARGE, r.top - h - 2);
      const left = Math.max(MARGE, Math.min(r.left, vw - w - MARGE));
      setPos({ left, top });
    };
    placer();
    const surScroll = (e: Event) => {
      if (pop.current && e.target instanceof Node && pop.current.contains(e.target)) return;
      fermer.current();
    };
    window.addEventListener("scroll", surScroll, true);
    window.addEventListener("resize", placer);
    return () => {
      window.removeEventListener("scroll", surScroll, true);
      window.removeEventListener("resize", placer);
    };
  }, []);

  return (
    <>
      <span ref={ancre} hidden />
      {createPortal(
        <div
          ref={pop}
          className="exc-pop"
          onClick={(ev) => ev.stopPropagation()}
          style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0, visibility: "hidden" }}
        >
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
