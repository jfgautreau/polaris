"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { NavIcon, NAV_COLOR } from "@/components/NavIcons";
import { COOKIE_QUART, COOKIE_PLACEMENT_SERVICE, ecrireCookieSession } from "@/lib/filtres-session";
import { lienMenu } from "@/lib/navigation-filtres";
import { isoDate } from "@/lib/week";

type L = { key: string; href: string; label: string };

// Report contextuel des filtres d'un écran à l'autre : règles pures dans
// src/lib/navigation-filtres.ts (table ECRANS, `lienMenu`).
export default function MainNav({
  links,
  active,
  quartSession = "",
}: {
  links: L[];
  active?: string;
  quartSession?: string;
}) {
  const pathname = usePathname();
  const sp = useSearchParams();

  // Mémoire de session : le quart choisi dans Planning / Placement, et le plan
  // (service) affiché dans Placement.
  const quartUrl = sp.get("quart") ?? "";
  const atelierUrl = sp.get("atelier") ?? "";
  useEffect(() => {
    if ((pathname === "/planning" || pathname === "/placement") && quartUrl) ecrireCookieSession(COOKIE_QUART, quartUrl);
    if (pathname === "/placement" && atelierUrl) ecrireCookieSession(COOKIE_PLACEMENT_SERVICE, atelierUrl);
  }, [pathname, quartUrl, atelierUrl]);

  // Date du jour lue APRÈS l'hydratation (heure du navigateur) : la poser au
  // rendu serveur (UTC) risquerait un écart d'hydratation autour de minuit.
  const [aujourdhui, setAujourdhui] = useState("");
  useEffect(() => {
    setAujourdhui(isoDate(new Date()));
  }, []);

  const hrefFor = (l: L) => lienMenu({ pathname, href: l.href, params: sp, quartSession, aujourdhui });

  return (
    <>
      {links.map((l) => {
        const tile = NAV_COLOR[l.key];
        return (
          <Link
            key={l.href}
            href={hrefFor(l)}
            className={active === l.href ? "navlink active" : "navlink"}
            style={{ display: "inline-flex", alignItems: "center", gap: 7 }}
          >
            {tile && (
              <span
                aria-hidden="true"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 22,
                  height: 22,
                  borderRadius: 7,
                  background: tile,
                  flexShrink: 0,
                  boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.22)",
                }}
              >
                <NavIcon name={l.key} />
              </span>
            )}
            {l.label}
          </Link>
        );
      })}
    </>
  );
}
