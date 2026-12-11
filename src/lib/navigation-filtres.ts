// Report CONTEXTUEL des filtres quand on bascule d'un écran à l'autre par le
// menu (décisions produit 2026-09-15 puis 2026-09-28, élargi le 2026-12-10).
// Règles pures, lues par MainNav (menu), ReportActions (retour au Cockpit) et
// l'Affichage (préselection depuis le bouton TV du Planning). Le filtre ne suit
// que ce saut précis ; la persistance au-delà est portée par les cookies de
// session (quart, dernier service de Placement — cf. src/lib/filtres-session.ts).
//
// Chaque écran déclare les filtres qu'il comprend et le NOM de son paramètre :
//   - service : `service` côté Personnel, `atelier` partout ailleurs ;
//   - équipe  : deux dialectes. « planning » (Planning, Placement) : absent =
//     automatique (équipes du quart), `all` = toutes, sinon un id. « simple »
//     (Personnel, Matrice, Habilitations, Absences, Visites, Bilans) : absent =
//     toutes, sinon un id ;
//   - quart   : Planning, Placement, Bilans. Pris dans l'URL courante, sinon dans
//     la mémoire de session (`quartSession`) — pour Bilans, la mémoire de session
//     n'est reprise que si l'écran source porte lui-même un quart ;
//   - jour    : la date regardée. Planning `?semaine=<lundi>`, Placement
//     `?date=<jour>`, Ordonnancement `?debut=<lundi>` (parseMonday recale tout
//     jour sur son lundi). Placement reçoit aujourd'hui si aujourd'hui tombe dans
//     la semaine regardée, sinon le lundi de cette semaine.
// Multi-sélection (?atelier=a,b / ?equipe=a,b, Planning 2026-12-10, tous les
// écrans 2026-12-11) : un écran `multi` reçoit la liste entière ; les autres
// (Placement : un plan = un service) reçoivent la PREMIÈRE valeur (`premiereValeur`).
// Exception : d'un rapport Bilans (/bilans/xxx) vers le Cockpit, on rend au
// Cockpit le service, le quart et l'équipe du rapport (`lienCockpit`).
import { ecrireListe, lireListe, premiereValeur } from "@/lib/planning-filtres";
import { isoDate, mondayOf } from "@/lib/week";

export type DimensionJour = "semaine" | "date" | "debut";
export type Ecran = {
  search?: boolean;
  equipe?: "planning" | "simple";
  service?: string;
  quart?: boolean;
  /** Le quart de session n'est repris que si l'écran source porte un quart. */
  quartSessionSiSource?: boolean;
  jour?: DimensionJour;
  /** Comprend une liste « a,b » pour le service et l'équipe (Ctrl+clic). */
  multi?: boolean;
};

export const ECRANS: Record<string, Ecran> = {
  "/planning": { search: true, equipe: "planning", service: "atelier", quart: true, jour: "semaine", multi: true },
  "/placement": { search: true, equipe: "planning", service: "atelier", quart: true, jour: "date" },
  "/ordonnancement": { jour: "debut" },
  "/personnel": { search: true, equipe: "simple", service: "service", multi: true },
  "/matrice": { search: true, equipe: "simple", service: "atelier", multi: true },
  "/habilitations": { search: true, equipe: "simple", service: "atelier", multi: true },
  "/absences-specifiques": { search: true, equipe: "simple", service: "atelier", multi: true },
  "/visites": { search: true, equipe: "simple", service: "atelier", multi: true },
  "/bilans": { equipe: "simple", service: "atelier", quart: true, quartSessionSiSource: true, multi: true },
};

/** Les rapports (/bilans/xxx) comptent comme l'écran Bilans. */
export const ecranDe = (path: string) => (path.startsWith("/bilans/") ? "/bilans" : path);

type Lecteur = { get(k: string): string | null };

/** Jour « aaaa-mm-jj » valide (date réelle), sinon "". */
export function jourValide(v: string | null | undefined): string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return "";
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return isoDate(dt) === v ? v : "";
}

/** Lundi (aaaa-mm-jj) de la semaine du jour donné ("" si invalide). */
export function lundiDe(iso: string): string {
  const v = jourValide(iso);
  if (!v) return "";
  const [y, m, d] = v.split("-").map(Number);
  return isoDate(mondayOf(new Date(y, m - 1, d)));
}

/**
 * Jour à ouvrir pour la semaine de `ref` : aujourd'hui s'il tombe dans cette
 * semaine, sinon le lundi de la semaine ("" si `ref` invalide).
 */
export function jourDansSemaine(ref: string, aujourdhui: string): string {
  const lundi = lundiDe(ref);
  if (!lundi) return "";
  const auj = jourValide(aujourdhui);
  return auj && lundiDe(auj) === lundi ? auj : lundi;
}

/** Valeur du paramètre « jour » à poser sur l'écran destination ("" = aucune). */
export function traduireJour(ref: string, dst: DimensionJour, aujourdhui: string): string {
  return dst === "date" ? jourDansSemaine(ref, aujourdhui) : lundiDe(ref);
}

/** Chemin + paramètres non vides (ordre conservé), ex. Matrice ↔ bilan Matrice. */
export function lienAvec(chemin: string, filtres: Record<string, string | null | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filtres)) if (v) p.set(k, v);
  const qs = p.toString();
  return qs ? `${chemin}?${qs}` : chemin;
}

/** Retour au Cockpit depuis un rapport : service, quart et équipe du rapport. */
export function lienCockpit(params: Lecteur): string {
  const p = new URLSearchParams();
  for (const k of ["atelier", "quart", "equipe"]) {
    const v = premiereValeur(params.get(k));
    if (v) p.set(k, v);
  }
  const qs = p.toString();
  return qs ? `/bilans?${qs}` : "/bilans";
}

/**
 * Lien du menu vers `href` depuis l'écran `pathname` (paramètres `params`).
 * `quartSession` : quart mémorisé ; `aujourdhui` : date du jour (aaaa-mm-jj,
 * "" si inconnue : Placement reçoit alors le lundi de la semaine regardée).
 */
export function lienMenu({
  pathname,
  href,
  params,
  quartSession = "",
  aujourdhui = "",
}: {
  pathname: string;
  href: string;
  params: Lecteur;
  quartSession?: string;
  aujourdhui?: string;
}): string {
  const srcKey = ecranDe(pathname);
  if (srcKey === "/bilans" && href === "/bilans" && pathname !== "/bilans") return lienCockpit(params);
  const src = ECRANS[srcKey];
  const dst = ECRANS[href];
  // On ne reporte que lorsqu'on QUITTE l'un de ces écrans vers un AUTRE.
  if (!src || !dst || srcKey === href) return href;
  const p = new URLSearchParams();

  const search = src.search ? params.get("search") : null;
  if (search && dst.search) p.set("search", search);

  // Équipe : traduction entre les deux dialectes.
  const valeur = (v: string | null) => (dst.multi ? ecrireListe(lireListe(v)) : premiereValeur(v));
  const equipe = src.equipe ? valeur(params.get("equipe")) : "";
  if (equipe && dst.equipe) {
    if (equipe !== "all") p.set("equipe", equipe);
    else if (src.equipe === "planning" && dst.equipe === "planning") p.set("equipe", "all");
  }

  const service = src.service ? valeur(params.get(src.service)) : null;
  if (service && dst.service) p.set(dst.service, service);

  if (dst.quart) {
    const session = !dst.quartSessionSiSource || src.quart ? quartSession : "";
    const quart = (src.quart ? params.get("quart") : null) || session;
    if (quart) p.set("quart", quart);
  }

  if (src.jour && dst.jour) {
    const v = traduireJour(params.get(src.jour) ?? "", dst.jour, aujourdhui);
    if (v) p.set(dst.jour, v);
  }

  const qs = p.toString();
  return qs ? `${href}?${qs}` : href;
}
