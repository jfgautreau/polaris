"use client";

import Link from "next/link";
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import PageTitle from "@/components/PageTitle";
import CompteurResultats from "@/components/CompteurResultats";
import ConfirmForm from "@/components/ConfirmForm";
import ModaleDeplacable from "@/components/ModaleDeplacable";
import TempsPartielModal from "./TempsPartielModal";
import CycleDeVieModal from "./CycleDeVieModal";
import { anonymiserPersonne } from "./actions";
import SupprimerPersonne from "./SupprimerPersonne";
import BandeauErreur from "@/components/BandeauErreur";
import { normaliseNom, normalisePrenom } from "@/lib/noms";
import AbsencesModal from "./AbsencesModal";
import ImpressionPersonnel from "./ImpressionPersonnel";
import { AbsenceIcon, ExcelIcon, GearIcon } from "@/components/icons";
import { etatDepart } from "@/lib/absences-periodes";
import { statutALaDate, libelleStatut, couleurStatut, type StatutPersonne } from "@/lib/personne-statut";
import { classeurXlsx, type CelluleXlsx } from "@/lib/xlsx";
import { nomFichierSur, telechargerFichier, TYPE_XLSX } from "@/lib/telecharger";
import { basculerSelection, correspond, ecrireListe, lireListe } from "@/lib/planning-filtres";
import { lireTri, trierAvecVidesEnFin, triSuivant, type Tri, type ValeurTri } from "@/lib/personnel-tri";

type HMap = Record<string, { debut: string; fin: string }>;
type TpConfig = { demi?: { mode: string; source: string; matin?: HMap; aprem?: HMap }; off?: Record<string, string[]>; horaires?: HMap };
type Row = {
  id: string;
  matricule: string | null;
  nom: string;
  prenom: string;
  equipe_id: string | null;
  atelier_id: string | null;
  regroupement: string | null;
  sexe: string | null;
  numero_badge: string | null;
  date_livret_accueil: string | null;
  type_contrat: string;
  agence_interim: string | null;
  date_arrivee: string | null;
  date_debut: string | null;
  date_fin: string | null;
  contrat_debut: string | null;
  hasContrat: boolean;
  agenceManquante: boolean;
  pointure: string | null;
  commentaire: string | null;
  statut: string;
  temps_partiel: boolean;
  tp_type: string | null;
  tp_config: TpConfig | null;
  date_depart_prevu: string | null;
  /** Reprise : début du prochain contrat, sans contrat aujourd'hui (« À venir »). */
  date_reprise?: string | null;
  motif_depart: string | null;
  poste_fixe_id: string | null;
  // Accueils des nouveaux (0096) : accueil_id -> date du OK (AAAA-MM-JJ).
  accueils: Record<string, string> | null;
};
type Accueil = { id: string; libelle: string };
type Equipe = { id: string; nom: string; couleur?: string | null; quart_fixe?: string | null };
type Atelier = { id: string; nom: string };
type PosteOpt = { id: string; nom: string; atelierNom: string };
type Motif = { id: string; code_court: string; libelle: string; couleur: string; couleur_texte?: string | null };

type TypeContrat = { code: string; libelle: string };
const CONTRATS_FALLBACK: TypeContrat[] = [
  { code: "CDI", libelle: "CDI" },
  { code: "CDD", libelle: "CDD" },
  { code: "INTERIM", libelle: "Intérim" },
];
const sortRows = (a: Row, b: Row) => (a.nom + a.prenom).localeCompare(b.nom + b.prenom);
// Hors composant : le React Compiler renonce sur `?? … ||` dans une lambda du rendu.
function departagerFigees(figees: Record<string, Row>, a: Row, b: Row): number {
  const ra = figees[a.id] ?? a;
  const rb = figees[b.id] ?? b;
  const c = sortRows(ra, rb);
  return c !== 0 ? c : a.id.localeCompare(b.id);
}
// Normalisation pour comparer des noms : sans accents/casse/ponctuation.
const normName = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const fmtDate = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const monthsBetween = (a: string, b: string) => {
  const d1 = new Date(a + "T00:00"), d2 = new Date(b + "T00:00");
  let m = (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth());
  if (d2.getDate() < d1.getDate()) m--;
  return m;
};

const sexeBg = (x: string | null) => (x === "H" ? "#dbeafe" : x === "F" ? "#fce7f3" : undefined);
const sexeFg = (x: string | null) => (x === "H" ? "#1d4ed8" : x === "F" ? "#db2777" : undefined);
function SexePill({ sexe }: { sexe: string | null }) {
  if (sexe === "H") return <span className="sexe-pill h">H</span>;
  if (sexe === "F") return <span className="sexe-pill f">F</span>;
  return <span className="muted">—</span>;
}

type ColKey =
  | "type_contrat" | "matricule" | "numero_badge" | "nom" | "prenom" | "sexe"
  | "equipe" | "atelier" | "date_livret_accueil" | "absences" | "alerte" | "accueil" | "pointure" | "tp" | "statut" | "commentaire";
// ⚠️ Largeurs (%) resserrees pour loger la colonne Commentaire : tout est reduit
// SAUF Nom/Prenom. `table-layout: fixed` normalise les % a la largeur du tableau,
// c'est donc le rapport entre colonnes qui compte. Libelles longs raccourcis pour
// ne pas deborder d'une colonne etroite (en-tetes en `nowrap`).
const COLS: { key: ColKey; label: string; w: number; search?: boolean }[] = [
  { key: "type_contrat", label: "Contrat", w: 5 },
  { key: "matricule", label: "Matricule", w: 6, search: true },
  { key: "numero_badge", label: "Badge", w: 4, search: true },
  { key: "nom", label: "Nom", w: 11, search: true },
  { key: "prenom", label: "Prénom", w: 10, search: true },
  { key: "sexe", label: "H/F", w: 3, search: true },
  { key: "equipe", label: "Équipe", w: 5, search: true },
  { key: "atelier", label: "Service", w: 4, search: true },
  { key: "date_livret_accueil", label: "Livret", w: 7 },
  { key: "absences", label: "Abs.", w: 4 },
  { key: "alerte", label: "⚠ 18m", w: 5.5 },
  { key: "pointure", label: "Point.", w: 4, search: true },
  { key: "tp", label: "TP", w: 3.5 },
  { key: "statut", label: "Statut", w: 5 },
  { key: "commentaire", label: "Commentaire", w: 17.5 },
];
// Colonne « Accueil » (0096) : présente seulement si Param. RH définit au moins un
// accueil actif, entre « ⚠ 18m » et « Point. ». Une pastille de 30 px par accueil ;
// la place est reprise sur Commentaire et Livret (table-layout fixed normalise le reste).
const AUCUN_ACCUEIL: Accueil[] = [];
function colonnes(nbAccueils: number) {
  if (nbAccueils === 0) return COLS;
  const out: typeof COLS = [];
  for (const c of COLS) {
    if (c.key === "commentaire") out.push({ ...c, w: 14.5 });
    else if (c.key === "date_livret_accueil") out.push({ ...c, w: 6.5 });
    else out.push(c);
    if (c.key === "alerte") out.push({ key: "accueil", label: "Accueil", w: Math.max(3, nbAccueils * 2.3) });
  }
  return out;
}

// Colonnes triables au clic sur l'en-tête (2026-12-10) : toutes sauf Abs. et
// Accueil (boutons / pastilles). Tri porté par l'URL (?tri=&sens=desc).
const COLS_TRIABLES: readonly ColKey[] = [
  "type_contrat", "matricule", "numero_badge", "nom", "prenom", "sexe", "equipe", "atelier",
  "date_livret_accueil", "alerte", "pointure", "tp", "statut", "commentaire",
];
const RANG_STATUT: Record<string, number> = { A_VENIR: 1, ACTIF: 2, PARTI: 3 };
// Largeurs des colonnes de l'extraction Excel (caractères).
const LARGEUR_XLSX: Partial<Record<ColKey, number>> = {
  type_contrat: 12, nom: 22, prenom: 18, equipe: 12, atelier: 22, date_livret_accueil: 12,
  absences: 26, alerte: 12, statut: 10, commentaire: 45,
};

// Colonnes dont le contenu est centre (Commentaire reste aligne a gauche).
const CENTER = new Set<ColKey>(["type_contrat", "matricule", "numero_badge", "sexe", "equipe", "atelier", "tp", "pointure", "absences"]);
// Colonnes a padding lateral reduit (contenu compact : icone / chip) — resserre
// l'espace juste avant et apres Abs. et Statut.
const TIGHT = new Set<ColKey>(["absences", "statut"]);
const tightPad: React.CSSProperties = { paddingLeft: 1, paddingRight: 1 };

// Bouton « Absences » de la ligne : ouvre l'historique et la déclaration.
// Le calendrier barré dit « jours non travaillés » ; une pastille signale le
// départ prévu, orange à venir, rouge une fois la date dépassée.
function BoutonAbsences({ row, onOpen }: { row: Row; onOpen: () => void }) {
  const etat = etatDepart(row.date_depart_prevu, new Date().toISOString().slice(0, 10));
  const titre =
    etat === "aucun"
      ? "Absences : historique et déclaration"
      : `Absences — départ prévu le ${fmtDate(row.date_depart_prevu)}${row.motif_depart ? ` (${row.motif_depart})` : ""}`;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={titre}
      data-depart={etat}
      style={{
        width: "auto",
        margin: 0,
        padding: "2px 7px",
        background: "#fff",
        color: etat === "depasse" ? "#b91c1c" : etat === "a_venir" ? "#b45309" : "#4f46e5",
        border: `1px solid ${etat === "depasse" ? "#fca5a5" : etat === "a_venir" ? "#fcd34d" : "var(--border)"}`,
        borderRadius: 7,
        cursor: "pointer",
        fontSize: 15,
        lineHeight: 1.1,
        position: "relative",
      }}
    >
      {/* Calendrier + pastille × : l'absence (icône partagée, variante B). */}
      <AbsenceIcon />
      {etat !== "aucun" && (
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            top: -3,
            right: -3,
            width: 8,
            height: 8,
            borderRadius: 999,
            background: etat === "depasse" ? "var(--danger)" : "#f59e0b",
          }}
        />
      )}
    </button>
  );
}

// Pastilles « Accueil » d'une ligne : vide = à faire, verte « OK » = fait (date au
// survol). Clic = bascule (droit Personnel en écriture), sinon simple lecture.
const pastilleAccueil: React.CSSProperties = {
  width: 30, height: 20, margin: 0, padding: 0, boxSizing: "border-box", lineHeight: 1,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  borderRadius: 5, fontSize: 9, fontWeight: 700,
};
function PastillesAccueil({ r, accueils, onBascule }: { r: Row; accueils: Accueil[]; onBascule?: (accueilId: string, ok: boolean) => void }) {
  return (
    <div style={{ display: "flex", gap: 3, justifyContent: "center" }}>
      {accueils.map((a) => {
        const date = r.accueils ? r.accueils[a.id] : undefined;
        const ok = !!date;
        const style: React.CSSProperties = {
          ...pastilleAccueil,
          background: ok ? "#16a34a" : "#fff",
          color: ok ? "#fff" : "#94a3b8",
          border: `1px solid ${ok ? "#16a34a" : "var(--border)"}`,
          cursor: onBascule ? "pointer" : "default",
        };
        const titre = ok
          ? `Accueil ${a.libelle} fait le ${fmtDate(date ?? null)}${onBascule ? " — cliquer pour retirer" : ""}`
          : `Accueil ${a.libelle} à faire${onBascule ? " — cliquer pour valider" : ""}`;
        return onBascule ? (
          <button key={a.id} type="button" style={style} title={titre} aria-label={titre} onClick={() => onBascule(a.id, !ok)}>{ok ? "OK" : ""}</button>
        ) : (
          <span key={a.id} style={style} title={titre}>{ok ? "OK" : ""}</span>
        );
      })}
    </div>
  );
}

// ─── Appels réseau (niveau module) ────────────────────────────────────────────
// Sortis du composant : le React Compiler ne sait pas encore traiter un
// `try/catch` contenant des opérateurs conditionnels (`??`, `?.`, `||`…) et
// renonçait alors à tout PersonnelEditor. Ces fonctions ne lèvent JAMAIS : elles
// rendent un résultat que le composant interprète.
type ReponsePersonnel = { ok?: boolean; row?: Row; accueils?: Record<string, string> };
async function appelApiPersonnel(
  op: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true; data: ReponsePersonnel } | { ok: false; message: string }> {
  try {
    const res = await fetch("/api/personnel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, ...payload }),
    });
    const j = await res.json().catch(() => ({} as Record<string, unknown>));
    if (!res.ok) return { ok: false, message: (j as { error?: string }).error ?? `HTTP ${res.status}` };
    return { ok: true, data: j as ReponsePersonnel };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Échec." };
  }
}
// Fusion de deux fiches : `null` si réussie, sinon le message à afficher.
async function appelFusion(keep_id: string, dup_id: string): Promise<string | null> {
  try {
    const res = await fetch("/api/personnel/merge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keep_id, dup_id }) });
    if (res.ok) return null;
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    return j.error || "Échec de la fusion.";
  } catch {
    return "Échec de la fusion.";
  }
}

// ─── Ligne du tableau (perf, React Compiler — 2026-09-28) ─────────────────────
// Composant SÉPARÉ et mémoïsé : quand une seule fiche change (frappe dans un
// champ), seules SES cellules sont redessinées, pas les ~270 lignes. Condition :
// props stables — `actions` est un objet d'identité constante (cf. parent),
// `today` une chaîne, les listes viennent du serveur.
type ActionsLigne = {
  field: (id: string, key: keyof Row, value: string, instant?: boolean) => void;
  setService: (id: string, raw: string) => void;
  ouvrirCycle: (r: Row) => void;
  ouvrirAbsences: (r: Row) => void;
  ouvrirTp: (r: Row) => void;
  ouvrirFiche: (r: Row) => void;
  basculerSel: (id: string) => void;
  basculerAccueil: (id: string, accueilId: string, ok: boolean) => void;
};

const AUCUN_REGROUPEMENT: Record<string, string[]> = {};
const inp: React.CSSProperties = { width: "100%", fontSize: 13, padding: "3px 4px" };
const C = (k: ColKey): React.CSSProperties => (CENTER.has(k) ? { textAlign: "center", textAlignLast: "center" } : {});
const champId = (id: string, key: string) => `pers-${id}-${key}`;
const ligneId = (id: string) => `pers-ligne-${id}`;
// Fiche incomplète = aucune période de contrat OU contrat courant piloté par
// agence sans agence renseignée (agenceManquante, dérivé serveur — 0072).
const ficheIncomplete = (r: Row): boolean => !r.hasContrat || r.agenceManquante;
// Colonne « Service » (0069) : le service seul OU « Service — Regroupement ».
// Séparateur de contrôle (U+0001, jamais dans un UUID ni saisi) pour encoder le choix.
const SVC_SEP = "\u0001";
const encSvc = (aid: string | null, reg: string | null) => (reg ? `${aid ?? ""}${SVC_SEP}${reg}` : aid ?? "");
const styleEquipe = (equipes: Equipe[], id: string | null): React.CSSProperties => {
  const c = id ? equipes.find((e) => e.id === id)?.couleur : null;
  return c ? { background: c, color: "#1e293b", fontWeight: 600 } : {};
};

// Colonne « 18 mois » : borne legale de l'interim. On affiche la date de fin
// (livret + 18 mois) pour tous les INTERIMAIRES ACTIFS, teintee selon l'echeance :
//   - 3-4 mois d'anciennete du livret : jaune (pre-alerte)
//   - 17-18 mois : orange (imminent)
//   - > 18 mois  : rouge (deja depasse)
//   - reste      : date affichee sans code couleur.
// Sans livret renseigne, la date ne peut pas etre calculee -> rien.
type Alerte18 = { dateFin: string; anciennete: number; bg: string; fg: string; titre: string } | null;
function alerte18(r: Row, today: string): Alerte18 {
  if (r.type_contrat !== "INTERIM") return null;
  if (statutALaDate(r, today) !== "ACTIF") return null;
  if (!r.date_livret_accueil) return null;
  const anciennete = monthsBetween(r.date_livret_accueil, today);
  // Date de fin des 18 mois = livret + 18 mois (annee/mois, garde le jour).
  const [y, mo, d] = r.date_livret_accueil.split("-").map(Number);
  const dt = new Date(y, mo - 1 + 18, d);
  const dateFin = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;

  let bg = "transparent";
  let fg = "inherit";
  if (anciennete > 18) { bg = "#fecaca"; fg = "#7f1d1d"; } // rouge
  else if (anciennete >= 17) { bg = "#fed7aa"; fg = "#7c2d12"; } // orange
  else if (anciennete >= 3 && anciennete < 5) { bg = "#fef08a"; fg = "#854d0e"; } // jaune

  const titre =
    anciennete > 18 ? `Dépassé de ${anciennete - 18} mois`
    : anciennete >= 17 ? `Échéance dans ${18 - anciennete} mois`
    : anciennete >= 3 && anciennete < 5 ? `Pré-alerte (${anciennete} mois d'ancienneté)`
    : `${anciennete} mois d'ancienneté depuis le livret`;
  return { dateFin, anciennete, bg, fg, titre };
}

const LignePersonne = memo(function LignePersonne({
  r,
  today,
  canEdit,
  canRgpd,
  selected,
  selPlein,
  equipes,
  ateliers,
  regroupementsParAtelier,
  agenceSet,
  types,
  actions,
  nouveau,
  accueils,
}: {
  r: Row;
  today: string;
  canEdit: boolean;
  canRgpd: boolean;
  selected: boolean;
  selPlein: boolean;
  equipes: Equipe[];
  ateliers: Atelier[];
  regroupementsParAtelier: Record<string, string[]>;
  agenceSet: Set<string>;
  types: TypeContrat[];
  actions: ActionsLigne;
  // Fiche tout juste créée : surlignée quelques secondes (cf. `nouveauId`).
  nouveau: boolean;
  // Accueils actifs du site (0096) : vide = pas de colonne.
  accueils: Accueil[];
}) {
  "use memo"; // React Compiler (mode opt-in, cf. next.config.ts)
  const a18 = alerte18(r, today);
  const eqStyle = (id: string | null) => styleEquipe(equipes, id);
  const equipeNom = (id: string | null) => (id ? equipes.find((e) => e.id === id)?.nom ?? "" : "");
  const atelierNom = (id: string | null) => (id ? ateliers.find((a) => a.id === id)?.nom ?? "" : "");
  // Libellé affiché en lecture : « Atelier — Regroupement » si regroupement posé.
  const serviceLabel = (x: Row) => {
    const a = atelierNom(x.atelier_id);
    if (!a) return "";
    return x.regroupement ? `${a} — ${x.regroupement}` : a;
  };
  // Libelle FR d'un code de contrat (respecte le parametrage Param. RH).
  const typeLabel = (code: string): string =>
    types.find((t) => t.code === code)?.libelle ?? (code === "INTERIM" ? "Intérim" : code);
  // Colonnes Contrat + Statut : chips cliquables qui ouvrent la modale Cycle
  // de vie. Plus de select / toggle direct — les valeurs sont des resultantes.
  const chipBase: React.CSSProperties = {
    display: "inline-block",
    width: "auto",
    margin: 0,
    padding: "3px 10px",
    border: "1px solid transparent",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
    cursor: canEdit ? "pointer" : "default",
    lineHeight: 1.5,
    whiteSpace: "nowrap",
  };
  const contratChip = (x: Row) => {
    const bg = agenceSet.has(x.type_contrat) ? "#fde68a" : "#e0e7ff";
    const fg = agenceSet.has(x.type_contrat) ? "#92400e" : "#3730a3";
    return (
      <button
        type="button"
        className="pp-chip"
        onClick={() => canEdit && actions.ouvrirCycle(x)}
        style={{ ...chipBase, background: bg, color: fg, borderColor: bg }}
        title={canEdit ? "Ouvrir l'historique (contrats, arrivée, départ)" : typeLabel(x.type_contrat)}
      >
        {typeLabel(x.type_contrat)}
      </button>
    );
  };
  const statutChip = (x: Row) => {
    const st = statutALaDate(x, today) as StatutPersonne;
    const c = couleurStatut(st);
    return (
      <button
        type="button"
        className="pp-chip"
        onClick={() => canEdit && actions.ouvrirCycle(x)}
        style={{ ...chipBase, background: c.bg, color: c.fg, borderColor: c.bg }}
        title={canEdit ? "Ouvrir l'historique (contrats, arrivée, départ)" : libelleStatut(st)}
      >
        {libelleStatut(st)}
      </button>
    );
  };
  // Pastille « fiche incomplete » : petit rond orange devant le nom quand
  // aucun contrat n'existe. Clic ouvre la modale Cycle de vie pour en saisir un.
  const pastilleIncomplet = (x: Row) => {
    if (!ficheIncomplete(x)) return null;
    const motif = !x.hasContrat
      ? "Pas de contrat dans l'Historique"
      : "Contrat intérim sans agence renseignée";
    return (
      <button
        type="button"
        onClick={canEdit ? () => actions.ouvrirCycle(x) : undefined}
        title={`${motif}${canEdit ? " — cliquer pour compléter" : ""}`}
        aria-label={motif}
        style={{
          width: 16,
          height: 16,
          margin: "0 6px 0 0",
          padding: 0,
          borderRadius: 999,
          background: "#f59e0b",
          color: "#fff",
          border: "none",
          fontSize: 11,
          fontWeight: 700,
          lineHeight: 1,
          cursor: canEdit ? "pointer" : "help",
          verticalAlign: "middle",
        }}
      >
        !
      </button>
    );
  };

  return (
    <tr id={ligneId(r.id)} className={nouveau ? "pers-new" : undefined} style={{ opacity: statutALaDate(r, today) === "ACTIF" ? 1 : 0.55 }}>
      {canEdit ? (
        <>
          <td style={{ textAlign: "center" }}>{contratChip(r)}</td>
          <td><input value={r.matricule ?? ""} onChange={(e) => actions.field(r.id, "matricule", e.target.value)} style={{ ...inp, ...C("matricule") }} /></td>
          <td><input value={r.numero_badge ?? ""} onChange={(e) => actions.field(r.id, "numero_badge", e.target.value)} style={{ ...inp, ...C("numero_badge") }} /></td>
          <td style={{ position: "relative" }}>
            {pastilleIncomplet(r)}
            <input value={r.nom} onChange={(e) => actions.field(r.id, "nom", e.target.value)} onBlur={(e) => actions.field(r.id, "nom", normaliseNom(e.target.value), true)} style={{ ...inp, width: `calc(100% - ${ficheIncomplete(r) ? 22 : 0}px)` }} />
          </td>
          <td><input value={r.prenom} onChange={(e) => actions.field(r.id, "prenom", e.target.value)} onBlur={(e) => actions.field(r.id, "prenom", normalisePrenom(e.target.value), true)} style={inp} /></td>
          <td><select id={champId(r.id, "sexe")} value={r.sexe ?? ""} onChange={(e) => actions.field(r.id, "sexe", e.target.value, true)} style={{ ...inp, ...C("sexe"), background: sexeBg(r.sexe), color: sexeFg(r.sexe), fontWeight: 600 }}><option value="">-</option><option value="H">H</option><option value="F">F</option></select></td>
          <td><select id={champId(r.id, "equipe_id")} value={r.equipe_id ?? ""} onChange={(e) => actions.field(r.id, "equipe_id", e.target.value, true)} style={{ ...inp, ...C("equipe"), ...eqStyle(r.equipe_id) }}><option value="">-</option>{equipes.map((x) => (<option key={x.id} value={x.id}>{x.nom}</option>))}</select></td>
          <td><select id={champId(r.id, "atelier_id")} value={encSvc(r.atelier_id, r.regroupement)} onChange={(e) => actions.setService(r.id, e.target.value)} style={{ ...inp, ...C("atelier") }} title={serviceLabel(r) || undefined}>
            <option value="">-</option>
            {ateliers.map((x) => {
              const regs = regroupementsParAtelier[x.id] ?? [];
              return (
                <Fragment key={x.id}>
                  <option value={x.id}>{x.nom}</option>
                  {regs.map((rg) => (
                    <option key={`${x.id}:${rg}`} value={encSvc(x.id, rg)}>{x.nom} — {rg}</option>
                  ))}
                </Fragment>
              );
            })}
            {/* Regroupement « orphelin » (posé puis renommé/supprimé au
                Référentiel) : on garde l'option pour ne pas vider le select. */}
            {r.regroupement && r.atelier_id && !(regroupementsParAtelier[r.atelier_id] ?? []).includes(r.regroupement) && (
              <option value={encSvc(r.atelier_id, r.regroupement)}>{atelierNom(r.atelier_id)} — {r.regroupement}</option>
            )}
          </select></td>
          <td><input id={champId(r.id, "date_livret_accueil")} type="date" value={r.date_livret_accueil ?? ""} onChange={(e) => actions.field(r.id, "date_livret_accueil", e.target.value, true)} style={inp} /></td>
          <td style={{ textAlign: "center", ...tightPad }}><BoutonAbsences row={r} onOpen={() => actions.ouvrirAbsences(r)} /></td>
          <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
            {a18 && (
              <span
                className="pp-a18"
                title={a18.titre}
                style={{
                  display: "inline-block",
                  padding: "1px 6px",
                  borderRadius: 4,
                  background: a18.bg,
                  color: a18.fg,
                  fontWeight: 600,
                  fontSize: 12,
                }}
              >
                {fmtDate(a18.dateFin)}
              </span>
            )}
          </td>
          {accueils.length > 0 && <td style={{ ...tightPad }}><PastillesAccueil r={r} accueils={accueils} onBascule={(aid, ok) => actions.basculerAccueil(r.id, aid, ok)} /></td>}
          <td><input value={r.pointure ?? ""} maxLength={5} onChange={(e) => actions.field(r.id, "pointure", e.target.value)} style={{ ...inp, ...C("pointure") }} /></td>
          <td style={{ textAlign: "center" }}>
            {r.temps_partiel ? (
              <span className="sexe-pill" style={{ background: "#e0e7ff", color: "#3730a3", cursor: "pointer" }} onClick={() => actions.ouvrirTp(r)} title="Configurer le temps partiel">TP</span>
            ) : (
              <button type="button" className="btn-sm btn-ghost" onClick={() => actions.ouvrirTp(r)} style={{ padding: "2px 6px" }} title="Activer le temps partiel">TP</button>
            )}
          </td>
          <td style={{ textAlign: "center", ...tightPad }}>{statutChip(r)}</td>
          <td>
            <input
              value={r.commentaire ?? ""}
              onChange={(e) => actions.field(r.id, "commentaire", e.target.value)}
              title={r.commentaire || "Commentaire"}
              placeholder="—"
              style={{ ...inp, textOverflow: "ellipsis" }}
            />
          </td>
          <td className="pers-col-actions" style={{ whiteSpace: "nowrap", textAlign: "center" }}>
            <button type="button" className="iconbtn" title={`Fiche : informations, poste fixe${canRgpd ? ", RGPD" : ""}${r.poste_fixe_id ? " · poste fixe défini 📌" : ""}`} onClick={() => actions.ouvrirFiche(r)} style={r.poste_fixe_id ? { boxShadow: "inset 0 0 0 2px #6366f1" } : undefined}><GearIcon /></button>
            <input type="checkbox" checked={selected} onChange={() => actions.basculerSel(r.id)} disabled={!selected && selPlein} title="Sélectionner pour fusionner (2 max)" style={{ width: "auto", marginLeft: 6, verticalAlign: "middle" }} />
          </td>
        </>
      ) : (
        <>
          <td style={{ textAlign: "center" }}>{contratChip(r)}</td>
          <td style={{ textAlign: "center" }}>{r.matricule || "-"}</td>
          <td style={{ textAlign: "center" }}>{r.numero_badge || "-"}</td>
          <td>{pastilleIncomplet(r)}{r.nom}</td>
          <td>{r.prenom}</td>
          <td style={{ textAlign: "center" }}><SexePill sexe={r.sexe} /></td>
          <td style={{ textAlign: "center" }}>
            {r.equipe_id
              ? <span className="sexe-pill" style={eqStyle(r.equipe_id)}>{equipeNom(r.equipe_id)}</span>
              : "-"}
          </td>
          <td style={{ textAlign: "center" }}>{serviceLabel(r) || "-"}</td>
          <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>{fmtDate(r.date_livret_accueil)}</td>
          <td style={{ textAlign: "center", ...tightPad }}><BoutonAbsences row={r} onOpen={() => actions.ouvrirAbsences(r)} /></td>
          <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
            {a18 && (
              <span
                className="pp-a18"
                title={a18.titre}
                style={{
                  display: "inline-block",
                  padding: "1px 6px",
                  borderRadius: 4,
                  background: a18.bg,
                  color: a18.fg,
                  fontWeight: 600,
                  fontSize: 12,
                }}
              >
                {fmtDate(a18.dateFin)}
              </span>
            )}
          </td>
          {accueils.length > 0 && <td style={{ ...tightPad }}><PastillesAccueil r={r} accueils={accueils} /></td>}
          <td style={{ textAlign: "center" }}>{r.pointure || "-"}</td>
          <td style={{ textAlign: "center" }}>{r.temps_partiel ? <span className="sexe-pill" style={{ background: "#e0e7ff", color: "#3730a3" }}>TP</span> : <span className="muted">—</span>}</td>
          <td style={{ textAlign: "center", ...tightPad }}>{statutChip(r)}</td>
          <td title={r.commentaire || ""} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 0 }}>
            {r.commentaire ? r.commentaire : <span className="muted">—</span>}
          </td>
          {/* Vue lecture seule mais droit RGPD : la roue crantée ouvre la fiche. */}
          {canRgpd && (
            <td className="pers-col-actions" style={{ textAlign: "center" }}>
              <button type="button" className="iconbtn" title="Fiche : informations, poste fixe, RGPD" onClick={() => actions.ouvrirFiche(r)}><GearIcon /></button>
            </td>
          )}
        </>
      )}
    </tr>
  );
});

export default function PersonnelEditor({
  initial,
  equipes,
  ateliers,
  regroupementsParAtelier = AUCUN_REGROUPEMENT,
  postes = [],
  canEdit,
  canRgpd,
  canEditAbsence,
  quarts = [],
  rotationRefs = [],
  motifs = [],
  types = CONTRATS_FALLBACK,
  agences = [],
  agenceCodes = ["INTERIM"],
  accueils = AUCUN_ACCUEIL,
  erreur,
}: {
  initial: Row[];
  equipes: Equipe[];
  ateliers: Atelier[];
  // Regroupements de lignes par service (0069) : proposés dans la colonne
  // « Service » comme entrées « Atelier — Regroupement ».
  regroupementsParAtelier?: Record<string, string[]>;
  postes?: PosteOpt[];
  canEdit: boolean;
  // Droit RGPD (write) : gouverne le bouton roue crantée (export / anonymiser /
  // supprimer), indépendamment de canEdit. Une opération RGPD est bien plus
  // sensible qu'une simple édition de fiche — elle a son propre droit.
  canRgpd: boolean;
  // Droit dédié « absences: write » : gouverne l'édition dans la modale Absences,
  // distinct de `canEdit` (personnel). Le bouton reste visible en lecture pour
  // consulter l'historique ; seule l'édition est masquée sans ce droit.
  canEditAbsence: boolean;
  quarts?: { code: string; libelle: string; creneau?: string | null }[];
  rotationRefs?: { semaine: string; equipe_id: string; quart_code: string }[];
  motifs?: Motif[];
  types?: TypeContrat[];
  // Agences d'intérim actives (menu du champ Agence de la création).
  agences?: string[];
  // Codes de contrat pilotés par agence (drapeau avec_agence, 0072) : activent
  // le champ Agence à la création et le surlignage jaune.
  agenceCodes?: string[];
  // Accueils des nouveaux actifs (0096, Param. RH) : une pastille chacun.
  accueils?: Accueil[];
  // Message des server actions RGPD, repasse par l URL (cf. BandeauErreur).
  erreur?: string;
}) {
  "use memo"; // React Compiler (mode opt-in, cf. next.config.ts)
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [rows, setRows] = useState<Row[]>(initial);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  // Recherche par nom : ⚠️ PORTÉE PAR L'URL (?search=) pour survivre à un
  // rafraîchissement, comme le Planning. État local pour la réactivité de la
  // frappe, écriture débouncée dans l'URL (searchTimer).
  const [gq, setGq] = useState(() => searchParams.get("search") ?? "");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dup, setDup] = useState<Row[] | null>(null);
  const [contratFilter, setContratFilter] = useState("");
  const [tpFor, setTpFor] = useState<Row | null>(null);
  // Modale « Cycle de vie » : rassemble Arrivee + Contrats + Depart. Ouverte
  // au clic sur la colonne Contrat OU sur la colonne Statut d'une ligne. Les
  // deux colonnes deviennent des resultantes non editables directement.
  const [cycleFor, setCycleFor] = useState<Row | null>(null);
  const [absFor, setAbsFor] = useState<Row | null>(null);
  // Modale unique « fiche » (bouton engrenage) : Informations (commentaire, poste
  // fixe) + RGPD (export / anonymiser / supprimer), regroupées.
  const [detailFor, setDetailFor] = useState<Row | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [merge, setMerge] = useState<{ a: Row; b: Row } | null>(null);
  const [keepId, setKeepId] = useState("");
  const [merging, setMerging] = useState(false);
  const [save, setSave] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [showCreate, setShowCreate] = useState(false);
  // Id de la fiche tout juste créée (surlignée, amenée à l'écran).
  const [nouveauId, setNouveauId] = useState<string | null>(null);
  // Création en cours (bouton « Créer » désactivé, garde contre le double clic qui
  // créait deux fiches), erreur affichée DANS la modale, annonce après création.
  const [creant, setCreant] = useState(false);
  const creationEnCours = useRef(false);
  const [erreurCreation, setErreurCreation] = useState<string | null>(null);
  const [annonce, setAnnonce] = useState<string | null>(null);
  // Defaut ACTIF a l'ouverture : la liste montre l'effectif au travail au lieu
  // de tout melanger. Un clic sur « Tous », « A venir » ou « Parti » reste
  // possible, sans persister d'une visite a l'autre.
  // ⚠️ PORTÉ PAR L'URL (?statut=) pour survivre à un rafraîchissement.
  // Ctrl+clic (2026-12-11) : Statut, Contrat, Service et Équipe acceptent
  // plusieurs valeurs, gardées en chaîne « a,b » (comme dans l'URL).
  const statutInit = ecrireListe(lireListe(searchParams.get("statut")).filter((v) => v === "A_VENIR" || v === "ACTIF" || v === "PARTI"));
  const [statutFilter, setStatutFilter] = useState(statutInit);
  // Filtre secondaire : ne montrer que les fiches a completer (champs manquants).
  // Utile pour une session de menage RH. Off par defaut. ⚠️ PORTÉ PAR L'URL
  // (?fiche=incompletes).
  const [incompletFilter, setIncompletFilter] = useState(() => searchParams.get("fiche") === "incompletes");
  // 2e ligne de filtres : Service (atelier) et Équipe. "" = tous. Combines en ET
  // avec la recherche et les autres filtres. ⚠️ PORTÉS PAR L'URL (?service= /
  // ?equipe=) pour survivre à un rafraîchissement : état local pour la réactivité,
  // `history.replaceState` (sans nouvelle entrée d'historique) à chaque changement. Le
  // server component ne lit PAS ces params (il charge tout l'effectif, le filtrage
  // est client) — donc un router.refresh() après écriture ne les réinitialise pas.
  const [atelierFilter, setAtelierFilter] = useState(() => searchParams.get("service") ?? "");
  const [equipeFilter, setEquipeFilter] = useState(() => searchParams.get("equipe") ?? "");
  // Tri au clic sur un en-tête (2026-12-10) : null = ordre alphabétique d'origine.
  // ⚠️ PORTÉ PAR L'URL (?tri=<colonne>&sens=desc), comme les filtres.
  const [tri, setTri] = useState<Tri | null>(() => lireTri(searchParams.get("tri"), searchParams.get("sens"), COLS_TRIABLES));
  // Écrit TOUS les filtres portés par l'URL. Les valeurs par défaut (état courant)
  // sont surchargées par `next`. Sans nouvelle entrée d'historique. Le nom des
  // params (`service`, `equipe`, `search`) est partagé avec le Planning pour le
  // report contextuel (cf. MainNav) — `atelier` (Planning) ↔ `service` (Personnel).
  function pushUrl(next: { service?: string; equipe?: string; search?: string; statut?: string; fiche?: boolean; tri?: Tri }) {
    const service = next.service ?? atelierFilter;
    const equipe = next.equipe ?? equipeFilter;
    const search = (next.search ?? gq).trim();
    const statut = next.statut ?? statutFilter;
    const fiche = next.fiche ?? incompletFilter;
    const triUrl = next.tri ?? tri;
    const p = new URLSearchParams();
    if (service) p.set("service", service);
    if (equipe) p.set("equipe", equipe);
    if (search) p.set("search", search);
    if (statut) p.set("statut", statut);
    if (fiche) p.set("fiche", "incompletes");
    if (triUrl) {
      p.set("tri", triUrl.col);
      if (triUrl.sens === "desc") p.set("sens", "desc");
    }
    const qs = p.toString();
    // `history.replaceState` et non `router.replace` (2026-10-16, journaux
    // Supabase) : le serveur ne lit pas ces filtres ; `router.replace` relisait
    // tout l'effectif à chaque changement. Next.js suit l'historique natif.
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  }
  const chooseAtelier = (v: string) => { setAtelierFilter(v); pushUrl({ service: v }); };
  const chooseEquipe = (v: string) => { setEquipeFilter(v); pushUrl({ equipe: v }); };
  const chooseStatut = (v: string) => { setStatutFilter(v); pushUrl({ statut: v }); };
  // Nouvelle valeur d'un filtre multiple : clic = cette valeur seule, Ctrl+clic = ajout / retrait.
  const bascule = (actuel: string, v: string, e: React.MouseEvent) =>
    ecrireListe(basculerSelection(lireListe(actuel), v, e.ctrlKey || e.metaKey));
  const estChoisi = (actuel: string, v: string) => lireListe(actuel).includes(v);
  const chooseFiche = (v: boolean) => { setIncompletFilter(v); pushUrl({ fiche: v }); };
  // Ligne en cours de frappe : triée sur sa valeur D'AVANT la saisie, sinon elle
  // sauterait ailleurs à chaque touche (et le champ perdrait le focus). Le
  // prochain clic sur un en-tête retrie tout sur les valeurs à jour.
  const [figees, setFigees] = useState<Record<string, Row>>({});
  const chooseTri = (col: ColKey) => { const t = triSuivant(tri, col); setFigees({}); setTri(t); pushUrl({ tri: t }); };
  // Recherche : état instantané pour le filtrage client, écriture débouncée dans
  // l'URL (500 ms) pour ne pas réécrire l'URL à chaque touche.
  const chooseSearch = (v: string) => {
    setGq(v);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => pushUrl({ search: v }), 500);
  };
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const today = todayStr();

  // Ligne d'insertion
  const [nom, setNom] = useState("");
  const [prenom, setPrenom] = useState("");
  const [sexe, setSexe] = useState("");
  const [matricule, setMatricule] = useState("");
  const [badge, setBadge] = useState("");
  const [eq, setEq] = useState("");
  const [at, setAt] = useState("");
  // Defaut du menu Contrat de la creation. ⚠️ Ne JAMAIS coder un code de contrat
  // en dur ici : selon le site, le code « Interim » varie (« INTERIM » a Lebignon,
  // « INTÉRIM » accentue a LVC apres duplication des referentiels). Un defaut absent
  // des options laisse le <select> AFFICHER sa 1re option (« CDI ») tout en gardant
  // l'ancienne valeur dans l'etat -> on enregistrait « INTERIM » alors que l'ecran
  // montrait « CDI ». On derive donc un code qui existe reellement dans `types` :
  // Interim s'il est present (intention metier : embauche interim par defaut),
  // sinon le 1er type disponible.
  const normCode = (c: string) => c.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const codeDefautContrat = types.find((t) => normCode(t.code) === "INTERIM")?.code ?? types[0]?.code ?? "";
  const [contrat, setContrat] = useState(codeDefautContrat);
  // Agence d'intérim saisie à la création, visible seulement pour un contrat
  // piloté par agence (drapeau avec_agence, 0072).
  const [agence, setAgence] = useState("");
  const agenceSet = useMemo(() => new Set(agenceCodes), [agenceCodes]);
  const [livret, setLivret] = useState("");
  const [pointure, setPointure] = useState("");
  // Date d'arrivee saisie a la creation. Defaut = aujourd'hui, editable pour
  // anticiper une embauche (la personne restera A_VENIR jusqu'au jour J).
  const [dateArrivee, setDateArrivee] = useState(todayStr());

  const equipeNom = (id: string | null) => (id ? equipes.find((e) => e.id === id)?.nom ?? "" : "");
  const atelierNom = (id: string | null) => (id ? ateliers.find((a) => a.id === id)?.nom ?? "" : "");
  function setService(id: string, raw: string) {
    if (!raw) { fields(id, { atelier_id: null, regroupement: null }, true); return; }
    const [aid, reg] = raw.split(SVC_SEP);
    fields(id, { atelier_id: aid || null, regroupement: reg ?? null }, true);
  }
  const eqStyle = (id: string | null): React.CSSProperties => styleEquipe(equipes, id);


  // L'appel réseau vit dans `appelApiPersonnel` (niveau module) : le React
  // Compiler ne sait pas encore traiter un `try/catch` contenant des opérateurs
  // conditionnels, et renonçait alors à tout le composant. Comportement identique.
  async function post(op: string, payload: Record<string, unknown>) {
    setSave("saving");
    setSaveMsg(null);
    const r = await appelApiPersonnel(op, payload);
    if (r.ok) {
      setSave("saved");
    } else {
      setSave("error");
      setSaveMsg(r.message);
    }
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => { setSave("idle"); setSaveMsg(null); }, 4000);
    return r.ok ? r.data : null;
  }
  function schedule(key: string, fn: () => void, delay: number) {
    if (timers.current[key]) clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(fn, delay);
  }
  const setRow = (id: string, fn: (r: Row) => Row) => setRows((rs) => rs.map((r) => (r.id === id ? fn(r) : r)));

  function field(id: string, key: keyof Row, value: string, instant = false) {
    if (tri && !instant) {
      const avant = rows.find((x) => x.id === id);
      if (avant) setFigees((f) => (f[id] ? f : { ...f, [id]: avant }));
    }
    setRow(id, (r) => ({ ...r, [key]: value }));
    schedule(`${id}:${key}`, () => post("update", { id, patch: { [key]: value } }), instant ? 0 : 500);
  }
  // Écrit PLUSIEURS colonnes en un seul patch (colonne « Service » : atelier_id
  // + regroupement changent ensemble selon l'option choisie).
  function fields(id: string, patch: Partial<Pick<Row, "atelier_id" | "regroupement">>, instant = false) {
    setRow(id, (r) => ({ ...r, ...patch }));
    schedule(`${id}:svc`, () => post("update", { id, patch }), instant ? 0 : 500);
  }
  // Accueil (0096) : bascule optimiste, retour à l'état précédent si refus.
  async function basculerAccueil(id: string, accueilId: string, ok: boolean) {
    const avant = rows.find((x) => x.id === id)?.accueils ?? {};
    const apres: Record<string, string> = { ...avant };
    if (ok) apres[accueilId] = today; else delete apres[accueilId];
    setRow(id, (r) => ({ ...r, accueils: apres }));
    const j = await post("accueil", { id, accueil_id: accueilId, ok });
    setRow(id, (r) => ({ ...r, accueils: j ? j.accueils ?? apres : avant }));
  }
  // Rafraichissement initial du cache statut : rattrape les bascules
  // automatiques du jour (A_VENIR -> ACTIF a l'arrivee, ACTIF -> PARTI le
  // lendemain du depart). Idempotent, no-op si tout est deja a jour.
  useEffect(() => {
    fetch("/api/personnel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "refresh-statuts" }),
    })
      .then((r) => r.json().catch(() => ({})))
      .then((j) => {
        if ((j as { changes?: number })?.changes) router.refresh();
      })
      .catch(() => {});
    // `router` : identité stable (useRouter) → l'effet ne tourne qu'une fois, comme
    // avant. Dépendance déclarée plutôt qu'un eslint-disable, qui empêchait le
    // React Compiler de traiter tout le composant.
  }, [router]);

  // Fusion de doublons : selection de 2 lignes max.
  function toggleSel(id: string) {
    setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else if (n.size < 2) n.add(id); return n; });
  }
  function openMerge() {
    const ids = [...sel];
    const a = rows.find((r) => r.id === ids[0]);
    const b = rows.find((r) => r.id === ids[1]);
    if (a && b) { setMerge({ a, b }); setKeepId(a.id); }
  }
  async function doMerge() {
    if (!merge) return;
    const keep_id = keepId;
    const dup_id = keepId === merge.a.id ? merge.b.id : merge.a.id;
    setMerging(true);
    // Appel réseau au niveau module (cf. `post` : contrainte du React Compiler).
    const erreurFusion = await appelFusion(keep_id, dup_id);
    if (erreurFusion === null) { window.location.reload(); return; }
    window.alert(erreurFusion);
    setMerging(false);
  }

  // Libellés affichés, partagés par le tri et l'extraction Excel.
  const libelleContrat = (code: string): string =>
    types.find((t) => t.code === code)?.libelle ?? (code === "INTERIM" ? "Intérim" : code);
  const libelleService = (r: Row): string => {
    const a = atelierNom(r.atelier_id);
    if (!a) return "";
    return r.regroupement ? `${a} — ${r.regroupement}` : a;
  };
  const cellText = (r: Row, key: ColKey): string => {
    switch (key) {
      case "type_contrat": return (agenceSet.has(r.type_contrat) ? `${r.type_contrat} intérim interim` : r.type_contrat).toLowerCase();
      case "matricule": return (r.matricule ?? "").toLowerCase();
      case "numero_badge": return (r.numero_badge ?? "").toLowerCase();
      case "nom": return r.nom.toLowerCase();
      case "prenom": return r.prenom.toLowerCase();
      case "sexe": return (r.sexe ?? "").toLowerCase();
      case "equipe": return equipeNom(r.equipe_id).toLowerCase();
      case "atelier": return `${atelierNom(r.atelier_id)} ${r.regroupement ?? ""}`.toLowerCase();
      case "pointure": return (r.pointure ?? "").toLowerCase();
      case "commentaire": return (r.commentaire ?? "").toLowerCase();
      case "statut": {
        const s = statutALaDate(r, today);
        return s === "ACTIF" ? "actif" : s === "A_VENIR" ? "a venir" : "parti";
      }
      default: return "";
    }
  };
  const searchCols = COLS.filter((c) => c.search);
  const gTerms = gq.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // `ficheIncomplete` est définie au niveau du module (partagée avec LignePersonne) :
  // plus de piège d'ordre de déclaration (TDZ) pour le filtre « Incomplètes ».
  // Déclarée AVANT doCreate, qui l'appelle (le React Compiler renonce sur une
  // fonction utilisée avant sa déclaration).
  // Recherche par nom (2026-12-11) : elle PASSE AU-DESSUS des filtres (statut, fiche,
  // contrat, service, équipe) — on trouve la personne où qu'elle soit, partis compris.
  // Les filtres restent choisis, « en veille », et reprennent quand on efface.
  const enRecherche = gTerms.length > 0;
  function passeFiltres(r: Row): boolean {
    if (enRecherche) {
      const hay = searchCols.map((c) => cellText(r, c.key)).join(" ");
      return gTerms.every((t) => hay.includes(t));
    }
    // On compare au statut CALCULE (source de verite), pas au cache : evite
    // toute divergence quand la bascule quotidienne n'a pas encore ete faite.
    if (!correspond(statutFilter, statutALaDate(r, today))) return false;
    if (!correspond(contratFilter, r.type_contrat)) return false;
    if (!correspond(atelierFilter, r.atelier_id)) return false;
    if (!correspond(equipeFilter, r.equipe_id)) return false;
    if (incompletFilter && !ficheIncomplete(r)) return false;
    return true;
  }

  async function doCreate() {
    setDup(null);
    // Garde contre le double clic (2026-12-10) : la création enchaîne 3 à 4 appels
    // (≈ 1 s) sans retour visible ; un 2e clic partait avant que la 1re fiche soit
    // dans la liste — le contrôle d'homonyme ne la voyait pas — et créait un doublon.
    if (creationEnCours.current) return;
    creationEnCours.current = true;
    setCreant(true);
    setErreurCreation(null);
    // La 1re periode de contrat prend la date d'arrivee comme date_debut, pour
    // que l'historique de contrats et la vraie date d'entree partent du meme point.
    const dateDebutContrat = dateArrivee || today;
    const agenceSaisie = agenceSet.has(contrat) ? agence.trim() : "";
    const r = await appelApiPersonnel("create", {
      nom: nom.trim(), prenom: prenom.trim(), sexe, matricule, numero_badge: badge,
      equipe_id: eq, atelier_id: at, type_contrat: contrat,
      agence_interim: agenceSaisie,
      date_arrivee: dateArrivee || today,
      date_debut: dateDebutContrat,
      date_livret_accueil: livret, pointure,
    });
    creationEnCours.current = false;
    setCreant(false);
    // Échec : le message reste DANS la modale (avant : 4 s dans l'en-tête, derrière
    // la modale — « rien ne se passe », l'utilisateur recommençait).
    if (!r.ok) { setErreurCreation(r.message); return; }
    const j = r.data;
    if (!j.row) { setErreurCreation("Réponse du serveur incomplète : rechargez la page avant de recréer la fiche."); return; }
    // Fiche COMPLÈTE : l'API ne renvoie qu'une partie des colonnes, les autres
    // valent leur défaut de création (pas de TP, pas de poste fixe, pas de départ).
    const created: Row = {
      ...(j.row as Row), atelier_id: at || null, regroupement: null, sexe: sexe || null, numero_badge: badge || null,
      agence_interim: agenceSaisie || null,
      date_livret_accueil: livret || null,
      date_arrivee: dateArrivee || today,
      date_debut: dateDebutContrat, contrat_debut: dateDebutContrat,
      hasContrat: true,
      agenceManquante: agenceSet.has(contrat) && !agenceSaisie,
      commentaire: null, temps_partiel: false, tp_type: null, tp_config: null,
      date_depart_prevu: null, motif_depart: null, poste_fixe_id: null,
      accueils: {},
    };
    setRows((rs) => [...rs, created].sort(sortRows));
    setNom(""); setPrenom(""); setSexe(""); setMatricule(""); setBadge("");
    setEq(""); setAt(""); setContrat(codeDefautContrat); setAgence(""); setLivret(""); setPointure(""); setDateArrivee(todayStr());
    setShowCreate(false);
    // La fiche créée doit se VOIR (2026-10-20, revu 2026-12-10) : rangée au
    // milieu de ~400 lignes, ou écartée par un filtre actif (service, équipe,
    // recherche, statut « Actif » pour une arrivée future…), elle passait pour
    // absente jusqu'au F5. Les filtres qui la masquent sont levés ICI, de façon
    // synchrone (avant : dans un effet relisant une valeur du rendu précédent,
    // et qui effaçait aussi le tri de l'URL) ; l'effet sur `nouveauId` la fait
    // défiler jusqu'à l'écran et la surligne ; une annonce dit ce qui s'est passé.
    const masquee = !passeFiltres(created);
    if (masquee) {
      if (searchTimer.current) clearTimeout(searchTimer.current);
      setStatutFilter(""); setContratFilter(""); setAtelierFilter(""); setEquipeFilter(""); setIncompletFilter(false); setGq("");
      pushUrl({ service: "", equipe: "", search: "", statut: "", fiche: false });
    }
    setAnnonce(`Fiche créée : ${created.nom} ${created.prenom}${masquee ? " — filtres levés pour l'afficher" : ""}.`);
    setNouveauId(created.id);
    // Plus de router.refresh() : la ligne est déjà dans l'état (useState(initial)
    // ne serait pas remplacé) et toute navigation relit la page (aucun cache de
    // navigation côté navigateur) — le refresh relisait tout pour rien.
  }

  function add() {
    if (!nom.trim() || !prenom.trim()) return;
    const key = normName(`${nom} ${prenom}`);
    const matches = rows.filter((r) => normName(`${r.nom} ${r.prenom}`) === key);
    if (matches.length) { setDup(matches); return; } // doublon -> on demande confirmation
    doCreate();
  }

  // Valeur de tri d'une cellule : ce que l'écran AFFICHE (libellé du contrat, nom
  // d'équipe, service…), dates en AAAA-MM-JJ (ordre chronologique).
  function valeurTri(ligne: Row, key: string): ValeurTri {
    const r = figees[ligne.id] ?? ligne;
    switch (key) {
      case "type_contrat": return libelleContrat(r.type_contrat);
      case "matricule": return r.matricule;
      case "numero_badge": return r.numero_badge;
      case "nom": return r.nom;
      case "prenom": return r.prenom;
      case "sexe": return r.sexe;
      case "equipe": return equipeNom(r.equipe_id);
      case "atelier": return libelleService(r);
      case "date_livret_accueil": return r.date_livret_accueil;
      case "alerte": return alerte18(r, today)?.dateFin ?? null;
      case "pointure": return r.pointure;
      case "tp": return r.temps_partiel;
      case "statut": return RANG_STATUT[statutALaDate(r, today)] ?? null;
      case "commentaire": return r.commentaire;
      default: return null;
    }
  }
  const departage = (a: Row, b: Row) => departagerFigees(figees, a, b);
  const visibles = rows.filter(passeFiltres);
  // Tri choisi au clic sur un en-tête ; sans tri, l'ordre alphabétique d'origine.
  // L'impression (tableau affiché) et l'Excel suivent cet ordre.
  const filtered = tri ? trierAvecVidesEnFin(visibles, (r) => valeurTri(r, tri.col), tri.sens, departage) : visibles;

  // Fiche tout juste créée (cf. doCreate, qui a déjà levé les filtres qui la
  // masquaient) : défilement jusqu'à elle une fois la liste redessinée, surlignage
  // 4 s, annonce effacée après 8 s.
  useEffect(() => {
    if (!nouveauId) return;
    const id = nouveauId;
    const tDefil = setTimeout(() => document.getElementById(ligneId(id))?.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
    const tFin = setTimeout(() => setNouveauId(null), 4000);
    return () => { clearTimeout(tDefil); clearTimeout(tFin); };
  }, [nouveauId]);
  useEffect(() => {
    if (!annonce) return;
    const t = setTimeout(() => setAnnonce(null), 8000);
    return () => clearTimeout(t);
  }, [annonce]);

  // Services / équipes RÉELLEMENT présents dans l'effectif : on n'offre pas un
  // filtre qui ne remonterait personne. (ateliers déjà bornés aux actifs côté page.)
  const ateliersPresents = ateliers.filter((a) => rows.some((r) => r.atelier_id === a.id));
  const equipesPresentes = equipes.filter((e) => rows.some((r) => r.equipe_id === e.id));

  const saveLabel =
    save === "saving" ? "Enregistrement…" : save === "saved" ? "Enregistré ✓" : save === "error" ? (saveMsg ?? "Échec d'enregistrement") : "";
  const saveColor = save === "error" ? "var(--danger)" : save === "saved" ? "var(--ok)" : "var(--muted)";
  const interimStyle = (t: string) => (agenceSet.has(t) ? { background: "#fde68a", color: "#92400e", fontWeight: 600 } : {});

  const cols = colonnes(accueils.length);
  const Cols = () => (
    <colgroup>
      {cols.map((c) => <col key={c.key} className={`pc-${c.key}`} style={{ width: `${c.w}%` }} />)}
      {(canEdit || canRgpd) && <col className="pers-col-actions" style={{ width: "5.5%" }} />}
    </colgroup>
  );
  // Impression : cadre du tableau et rappel des filtres en tête de page.
  const cadreImpression = useRef<HTMLDivElement>(null);
  const filtresImprimes = (enRecherche ? [] : [
    statutFilter === "" ? "Tous statuts" : lireListe(statutFilter).map((v) => libelleStatut(v as StatutPersonne)).join(", "),
    incompletFilter ? "Fiches incomplètes" : "",
    contratFilter ? `Contrat ${lireListe(contratFilter).map((c) => types.find((t) => t.code === c)?.libelle ?? c).join(", ")}` : "",
    atelierFilter ? `Service ${lireListe(atelierFilter).map((id) => ateliers.find((a) => a.id === id)?.nom ?? "").join(", ")}` : "Tous services",
    equipeFilter ? `Équipe ${lireListe(equipeFilter).map((id) => equipes.find((e) => e.id === id)?.nom ?? "").join(", ")}` : "",
  ]).concat([
    gq ? `Recherche « ${gq} » (tout le personnel)` : "",
    tri ? `Tri ${cols.find((c) => c.key === tri.col)?.label ?? tri.col} ${tri.sens === "asc" ? "croissant" : "décroissant"}` : "",
  ]).filter(Boolean).join(" · ");
  // Filtres en veille pendant une recherche : grisés, toujours cliquables.
  const veille: React.CSSProperties = enRecherche ? { opacity: 0.4 } : {};
  const titreVeille = enRecherche ? "Ignoré pendant la recherche : effacez la recherche pour l'appliquer de nouveau" : undefined;

  // Extraction Excel (2026-12-10) : MÊMES lignes (filtres + tri) et mêmes colonnes
  // que l'impression. Les boutons / pastilles deviennent du texte : Abs. → départ
  // prévu, ⚠ 18m → date de fin des 18 mois, Accueil → une colonne par accueil
  // (date du OK). Dates en vraies dates Excel.
  function celluleExcel(r: Row, key: ColKey): CelluleXlsx {
    switch (key) {
      case "type_contrat": return libelleContrat(r.type_contrat);
      case "matricule": return r.matricule || null;
      case "numero_badge": return r.numero_badge || null;
      case "nom": return r.nom;
      case "prenom": return r.prenom;
      case "sexe": return r.sexe || null;
      case "equipe": return equipeNom(r.equipe_id) || null;
      case "atelier": return libelleService(r) || null;
      case "date_livret_accueil": return r.date_livret_accueil ? { date: r.date_livret_accueil } : null;
      case "absences":
        return r.date_depart_prevu ? `${fmtDate(r.date_depart_prevu)}${r.motif_depart ? ` (${r.motif_depart})` : ""}` : null;
      case "alerte": {
        const a = alerte18(r, today);
        return a ? { date: a.dateFin } : null;
      }
      case "pointure": return r.pointure || null;
      case "tp": return r.temps_partiel ? "TP" : null;
      case "statut": return libelleStatut(statutALaDate(r, today));
      case "commentaire": return r.commentaire || null;
      default: return null;
    }
  }
  function exporterExcel() {
    const colonnesX: { titre: string; largeur?: number }[] = [];
    const valeurs: ((r: Row) => CelluleXlsx)[] = [];
    for (const c of cols) {
      if (c.key === "accueil") {
        for (const a of accueils) {
          colonnesX.push({ titre: `Accueil ${a.libelle}`, largeur: 14 });
          valeurs.push((r) => {
            const d = r.accueils ? r.accueils[a.id] : undefined;
            return d ? { date: d } : null;
          });
        }
        continue;
      }
      const titre = c.key === "absences" ? "Départ prévu" : c.key === "alerte" ? "Fin des 18 mois" : c.label;
      colonnesX.push({ titre, largeur: LARGEUR_XLSX[c.key] ?? 10 });
      const key = c.key;
      valeurs.push((r) => celluleExcel(r, key));
    }
    const maintenant = new Date();
    const heure = maintenant.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    const octets = classeurXlsx({
      nom: "Personnel",
      titres: [
        `Personnel — ${filtered.length} personne${filtered.length > 1 ? "s" : ""}`,
        filtresImprimes,
        `Extrait le ${maintenant.toLocaleDateString("fr-FR")} à ${heure}`,
      ],
      colonnes: colonnesX,
      lignes: filtered.map((r) => valeurs.map((v) => v(r))),
    });
    telechargerFichier(octets, `${nomFichierSur(`Personnel ${today} ${heure.replace(":", "h")}`)}.xlsx`, TYPE_XLSX);
  }
  const tableStyle: React.CSSProperties = { width: "100%", tableLayout: "fixed", margin: 0, borderCollapse: "collapse" };

  // Actions passées à chaque ligne. Perf (React Compiler, 2026-09-28) : leur
  // IDENTITÉ doit rester la même d'un rendu à l'autre, sans quoi toutes les lignes
  // se redessinent à chaque frappe. Motif « dernière version » : l'objet est créé
  // une fois ; chaque action appelle l'implémentation courante (mise à jour après
  // chaque rendu), jamais une version périmée.
  const implRef = useRef<ActionsLigne | null>(null);
  useLayoutEffect(() => {
    implRef.current = {
      field,
      setService,
      ouvrirCycle: (r) => setCycleFor(r),
      ouvrirAbsences: (r) => setAbsFor(r),
      ouvrirTp: (r) => setTpFor(r),
      ouvrirFiche: (r) => setDetailFor(r),
      basculerSel: toggleSel,
      basculerAccueil: (id, aid, ok) => void basculerAccueil(id, aid, ok),
    };
  });
  // `useState` à initialiseur (et non `useMemo(…, [])`) : identité garantie
  // pour toute la vie du composant, et le React Compiler l'accepte tel quel.
  const [actions] = useState<ActionsLigne>(() => ({
    field: (id, key, value, instant) => implRef.current?.field(id, key, value, instant),
    setService: (id, raw) => implRef.current?.setService(id, raw),
    ouvrirCycle: (r) => implRef.current?.ouvrirCycle(r),
    ouvrirAbsences: (r) => implRef.current?.ouvrirAbsences(r),
    ouvrirTp: (r) => implRef.current?.ouvrirTp(r),
    ouvrirFiche: (r) => implRef.current?.ouvrirFiche(r),
    basculerSel: (id) => implRef.current?.basculerSel(id),
    basculerAccueil: (id, aid, ok) => implRef.current?.basculerAccueil(id, aid, ok),
  }));

  // Nombre de fiches incompletes parmi les ACTIVES (les A_VENIR peuvent
  // legitimement etre incompletes, on ne les compte pas ici).
  const nbIncompletActifs = rows.filter(
    (r) => statutALaDate(r, today) === "ACTIF" && ficheIncomplete(r),
  ).length;

  return (
    <>
      {erreur && (
        <div className="headband noprint" style={{ paddingTop: 12, paddingBottom: 0 }}>
          <BandeauErreur message={erreur} />
        </div>
      )}
      {/* En-tete en deux lignes, commun a Personnel / Matrice / Habilitations.
          Ligne 1 : titre · recherche · nombre de personnes.
          Ligne 2 : actions a gauche · filtres Statut et Contrat a droite. */}
      <div className="headband headband-top noprint">
        <div className="hb-l1">
          <PageTitle module="personnel">Personnel</PageTitle>
          <span className="hb-search">
            <input
              value={gq}
              onChange={(e) => chooseSearch(e.target.value)}
              placeholder="🔍 Rechercher : nom, matricule, badge, équipe…"
            />
            {gq !== "" && (
              <button type="button" className="clear" onClick={() => chooseSearch("")} title="Effacer la recherche">✕</button>
            )}
          </span>
          <CompteurResultats affiches={filtered.length} total={rows.length} />
          <span className="hb-fin">
            {nbIncompletActifs > 0 && !incompletFilter && (
              <button
                type="button"
                onClick={() => chooseFiche(true)}
                title="Voir les fiches actives à compléter"
                style={{
                  width: "auto",
                  margin: 0,
                  padding: "3px 10px",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#78350f",
                  background: "#fef3c7",
                  border: "1px solid #fcd34d",
                  borderRadius: 999,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                ⚠ {nbIncompletActifs} à compléter
              </button>
            )}
            <span style={{ minWidth: 92, textAlign: "right", fontSize: 12, fontWeight: 600, color: saveColor }}>{saveLabel}</span>
          </span>
        </div>

        <div className="hb-l2">
          {canEdit && (
            <button type="button" className="btn-sm" style={{ width: "auto", margin: 0, whiteSpace: "nowrap" }} onClick={() => { setErreurCreation(null); setShowCreate(true); }} title="Ajouter une personne">
              ＋ Ajouter
            </button>
          )}
          {canEdit && sel.size === 2 && (
            <button type="button" className="btn-sm btn-ghost" style={{ width: "auto", margin: 0, whiteSpace: "nowrap" }} onClick={openMerge} title="Fusionner les 2 personnes sélectionnées">
              🔗 Fusionner
            </button>
          )}
          {annonce && (
            <span role="status" style={{ padding: "3px 10px", fontSize: 12, fontWeight: 700, color: "#166534", background: "#dcfce7", border: "1px solid #86efac", borderRadius: 999, whiteSpace: "nowrap" }}>
              ✓ {annonce}
            </span>
          )}
          {enRecherche && (
            <span role="status" style={{ padding: "3px 10px", fontSize: 12, fontWeight: 600, color: "#1e3a8a", background: "#dbeafe", border: "1px solid #93c5fd", borderRadius: 999, whiteSpace: "nowrap" }}>
              Recherche sur tout le personnel — filtres en veille
            </span>
          )}
          <span className="hb-fin">
            <span style={{ display: "flex", alignItems: "center", gap: 8, ...veille }} title={titreVeille}>
              <span className="muted" style={{ fontWeight: 600, fontSize: 13 }}>Statut</span>
              <div className="segments">
                <button type="button" className={statutFilter === "" ? "seg active" : "seg"} onClick={() => chooseStatut("")}>Tous</button>
                <button type="button" className={estChoisi(statutFilter, "A_VENIR") ? "seg active" : "seg"} onClick={(e) => chooseStatut(bascule(statutFilter, "A_VENIR", e))} title="Ctrl+clic : sélection multiple">À venir</button>
                <button type="button" className={estChoisi(statutFilter, "ACTIF") ? "seg active" : "seg"} onClick={(e) => chooseStatut(bascule(statutFilter, "ACTIF", e))} title="Ctrl+clic : sélection multiple">Actif</button>
                <button type="button" className={estChoisi(statutFilter, "PARTI") ? "seg active" : "seg"} onClick={(e) => chooseStatut(bascule(statutFilter, "PARTI", e))} title="Ctrl+clic : sélection multiple">Parti</button>
              </div>
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 8, ...veille }} title={titreVeille}>
              <span className="muted" style={{ fontWeight: 600, fontSize: 13 }}>Fiche</span>
              <div className="segments">
                <button type="button" className={!incompletFilter ? "seg active" : "seg"} onClick={() => chooseFiche(false)}>Toutes</button>
                <button
                  type="button"
                  className={incompletFilter ? "seg active" : "seg"}
                  onClick={() => chooseFiche(true)}
                  title="Fiches sans contrat dans l'Historique"
                >
                  ⚠ Incomplètes
                </button>
              </div>
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 8, ...veille }} title={titreVeille}>
              <span className="muted" style={{ fontWeight: 600, fontSize: 13 }}>Contrat</span>
              <div className="segments">
                <button type="button" className={contratFilter === "" ? "seg active" : "seg"} onClick={() => setContratFilter("")}>Tous</button>
                {types.map((c) => (
                  <button key={c.code} type="button" className={estChoisi(contratFilter, c.code) ? "seg active" : "seg"} onClick={(e) => setContratFilter(bascule(contratFilter, c.code, e))} title="Ctrl+clic : sélection multiple">
                    {c.libelle}
                  </button>
                ))}
              </div>
            </span>
          </span>
        </div>

        {/* 2e ligne de filtres : Service (atelier) et Équipe ; à gauche, sous
            « Ajouter », l'imprimante (tableau tel qu'il est filtré). */}
        <div className="hb-l2">
          <span style={{ display: "inline-flex", gap: 6 }}>
            <ImpressionPersonnel cadre={cadreImpression} />
            <button
              type="button"
              onClick={exporterExcel}
              title="Extraire en Excel le tableau tel qu'il est filtré et trié"
              aria-label="Extraire en Excel"
              style={{
                width: 30, height: 30, boxSizing: "border-box", flex: "none",
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                margin: 0, padding: 0, lineHeight: 1,
                border: "1px solid var(--border)", borderRadius: 8, background: "#fff", color: "#107c41", cursor: "pointer",
              }}
            >
              <ExcelIcon size={18} />
            </button>
          </span>
          <span className="hb-fin">
            <span style={{ display: "flex", alignItems: "center", gap: 8, ...veille }} title={titreVeille}>
              <span className="muted" style={{ fontWeight: 600, fontSize: 13 }}>Service</span>
              <div className="segments">
                <button type="button" className={atelierFilter === "" ? "seg active" : "seg"} onClick={() => chooseAtelier("")}>Tous</button>
                {ateliersPresents.map((a) => (
                  <button key={a.id} type="button" className={estChoisi(atelierFilter, a.id) ? "seg active" : "seg"} onClick={(e) => chooseAtelier(bascule(atelierFilter, a.id, e))} title="Ctrl+clic : sélection multiple">{a.nom}</button>
                ))}
              </div>
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 8, ...veille }} title={titreVeille}>
              <span className="muted" style={{ fontWeight: 600, fontSize: 13 }}>Équipe</span>
              <div className="segments">
                <button type="button" className={equipeFilter === "" ? "seg active" : "seg"} onClick={() => chooseEquipe("")}>Toutes</button>
                {equipesPresentes.map((e) => (
                  <button key={e.id} type="button" className={estChoisi(equipeFilter, e.id) ? "seg active" : "seg"} onClick={(ev) => chooseEquipe(bascule(equipeFilter, e.id, ev))} title="Ctrl+clic : sélection multiple">
                    <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: e.couleur ?? "#cbd5e1", marginRight: 6, verticalAlign: "middle" }} />
                    {e.nom}
                  </button>
                ))}
              </div>
            </span>
          </span>
        </div>
      </div>

      {/* La grille occupe toute la largeur de la fenêtre. À l'impression : titre
          avec les filtres, tableau en petit et à la ligne (ImpressionPersonnel). */}
      <div className="gridband pers-impr print-flow" ref={cadreImpression}>
      <div className="printonly pp-titre">
        <strong>Personnel</strong> — {filtresImprimes} — {filtered.length} personne{filtered.length > 1 ? "s" : ""}
        <span className="pp-edition" style={{ float: "right" }} />
      </div>
      {/* Tableau 1 (fixe) : entetes + recherche + creation */}
      <div className="card pers-entete" style={{ padding: "6px 10px", overflowY: "auto", scrollbarGutter: "stable" }}>
        <table className="pers-table" style={tableStyle}>
          <Cols />
          <thead>
            <tr>
              {cols.map((c) => c.key === "accueil" ? (
                <th key={c.key} style={{ ...tightPad, lineHeight: 1.15, verticalAlign: "bottom" }} title={`Accueil des nouveaux : ${accueils.map((a) => a.libelle).join(", ")}`}>
                  <div style={{ textAlign: "center", fontSize: 9, fontWeight: 500 }}>Accueil</div>
                  <div style={{ display: "flex", gap: 3, justifyContent: "center", textTransform: "none", letterSpacing: 0 }}>
                    {accueils.map((a) => <span key={a.id} style={{ width: 30, fontSize: 9, textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.libelle}</span>)}
                  </div>
                </th>
              ) : COLS_TRIABLES.includes(c.key) ? (
                <th
                  key={c.key}
                  onClick={() => chooseTri(c.key)}
                  aria-sort={tri?.col === c.key ? (tri.sens === "asc" ? "ascending" : "descending") : "none"}
                  title={`Trier par ${c.label}${tri?.col === c.key ? (tri.sens === "asc" ? " (décroissant au prochain clic)" : " (croissant au prochain clic)") : ""}`}
                  style={{ whiteSpace: "nowrap", cursor: "pointer", userSelect: "none", ...(TIGHT.has(c.key) ? tightPad : {}), ...(tri?.col === c.key ? { color: "#1d4ed8" } : {}) }}
                >
                  {c.label}
                  {tri?.col === c.key && <span aria-hidden="true" style={{ fontSize: 9, marginLeft: 3 }}>{tri.sens === "asc" ? "▲" : "▼"}</span>}
                </th>
              ) : <th key={c.key} style={{ whiteSpace: "nowrap", ...(TIGHT.has(c.key) ? tightPad : {}) }}>{c.label}</th>)}
              {(canEdit || canRgpd) && <th className="pers-col-actions" />}
            </tr>
          </thead>
        </table>
      </div>

      {/* Tableau 2 (scrollable) : liste des personnes */}
      <div className="card grow" style={{ marginTop: 8, padding: "0 10px", overflowY: "auto", scrollbarGutter: "stable" }}>
        <table className="pers-table" style={tableStyle}>
          <Cols />
          <tbody>
            {filtered.map((r) => (
              <LignePersonne
                key={r.id}
                r={r}
                today={today}
                canEdit={canEdit}
                canRgpd={canRgpd}
                selected={sel.has(r.id)}
                selPlein={sel.size >= 2}
                equipes={equipes}
                ateliers={ateliers}
                regroupementsParAtelier={regroupementsParAtelier}
                agenceSet={agenceSet}
                types={types}
                actions={actions}
                accueils={accueils}
                nouveau={r.id === nouveauId}
              />
            ))}
            {filtered.length === 0 && (
              <tr><td colSpan={(canEdit || canRgpd) ? cols.length + 1 : cols.length} className="muted" style={{ padding: 10 }}>Aucun résultat.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      </div>

      {tpFor && (
        <TempsPartielModal
          personne={{ id: tpFor.id, label: `${tpFor.nom} ${tpFor.prenom}`, temps_partiel: tpFor.temps_partiel, tp_type: tpFor.tp_type, tp_config: tpFor.tp_config }}
          equipe={equipes.find((e) => e.id === tpFor.equipe_id) ?? null}
          quarts={quarts}
          rotationRefs={rotationRefs}
          onClose={() => setTpFor(null)}
          onSaved={(u) => { setRow(tpFor.id, (r) => ({ ...r, ...u })); setTpFor(null); }}
        />
      )}
      {absFor && (
        <AbsencesModal
          personne={{ id: absFor.id, label: `${absFor.nom} ${absFor.prenom}` }}
          motifs={motifs}
          canEdit={canEditAbsence}
          onClose={() => setAbsFor(null)}
        />
      )}

      {cycleFor && (
        <CycleDeVieModal
          personne={{
            id: cycleFor.id,
            label: `${cycleFor.nom} ${cycleFor.prenom}`,
            date_arrivee: cycleFor.date_arrivee,
            date_depart_prevu: cycleFor.date_depart_prevu,
            motif_depart: cycleFor.motif_depart,
            statut: cycleFor.statut,
          }}
          canEdit={canEdit}
          onClose={() => setCycleFor(null)}
          onSync={(u) =>
            setRows((rs) =>
              rs.map((r) =>
                r.id === cycleFor.id
                  ? {
                      ...r,
                      ...(u.date_arrivee !== undefined ? { date_arrivee: u.date_arrivee } : {}),
                      ...(u.date_depart_prevu !== undefined ? { date_depart_prevu: u.date_depart_prevu } : {}),
                      ...(u.motif_depart !== undefined ? { motif_depart: u.motif_depart } : {}),
                      ...(u.statut !== undefined ? { statut: u.statut } : {}),
                      ...(u.type_contrat !== undefined ? { type_contrat: u.type_contrat } : {}),
                      ...(u.date_fin !== undefined ? { date_fin: u.date_fin } : {}),
                      ...(u.contrat_debut !== undefined ? { contrat_debut: u.contrat_debut } : {}),
                      hasContrat: true, // un onSync = un contrat existe
                    }
                  : r,
              ),
            )
          }
        />
      )}

      {/* Modale « fiche » unique (bouton engrenage) : Informations + RGPD regroupées. */}
      {detailFor && (
        <ModaleDeplacable onClose={() => setDetailFor(null)} largeur={640}>
            <div className="mdd-drag" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, cursor: "grab" }}>
              <h2 style={{ margin: 0, fontSize: 19 }}>{detailFor.nom} {detailFor.prenom}</h2>
              <button type="button" onClick={() => setDetailFor(null)} title="Fermer" style={{ width: "auto", margin: 0, padding: "2px 10px", fontSize: 16 }}>✕</button>
            </div>

            <label htmlFor="pers-commentaire" style={{ fontWeight: 600 }}>Commentaire</label>
            <textarea
              id="pers-commentaire"
              value={rows.find((r) => r.id === detailFor.id)?.commentaire ?? ""}
              onChange={(e) => field(detailFor.id, "commentaire", e.target.value)}
              readOnly={!canEdit}
              rows={4}
              style={{ width: "100%", fontSize: 13, padding: "6px 8px", marginTop: 4 }}
            />
            <p className="muted" style={{ marginTop: 6, marginBottom: 14, fontSize: 12 }}>
              Ne pas saisir d&apos;information médicale. Enregistrement automatique.
            </p>

            <label htmlFor="pers-poste-fixe" style={{ fontWeight: 600 }}>Poste fixe</label>
            <select
              id="pers-poste-fixe"
              value={rows.find((r) => r.id === detailFor.id)?.poste_fixe_id ?? ""}
              onChange={(e) => field(detailFor.id, "poste_fixe_id", e.target.value, true)}
              disabled={!canEdit}
              style={{ width: "100%", fontSize: 13, padding: "6px 8px", marginTop: 4 }}
            >
              <option value="">— Aucun (pas de poste fixe)</option>
              {postes.map((p) => (
                <option key={p.id} value={p.id}>{p.nom} · {p.atelierNom}</option>
              ))}
            </select>
            <p className="muted" style={{ marginTop: 6, fontSize: 12 }}>
              Si renseigné, la personne est placée par défaut sur ce poste via le bouton
              « Pré-remplir postes fixes » du planning (sauf absence).
            </p>

            {canRgpd && (
              <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--border)" }}>
                <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>RGPD</h3>
                <div className="toolbar" style={{ alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <a href={`/api/personnel/${detailFor.id}/export`} className="btn-sm btn-ghost" style={{ textDecoration: "none" }}>
                    Exporter les données (JSON)
                  </a>
                  <ConfirmForm
                    action={anonymiserPersonne}
                    hidden={{ id: detailFor.id }}
                    label="Anonymiser"
                    confirm="Anonymiser cette personne ? Le nom est remplacé, l'historique de placement est conservé."
                  />
                  <SupprimerPersonne id={detailFor.id} />
                </div>
                <p className="muted" style={{ marginTop: 8 }}>
                  Anonymiser conserve l&apos;historique (bilans) en retirant l&apos;identité. Supprimer efface définitivement la personne et ses données liées.
                </p>
              </div>
            )}
        </ModaleDeplacable>
      )}

      {/* Modale de fusion de deux personnes. */}
      {merge && (
        <ModaleDeplacable onClose={() => { if (!merging) setMerge(null); }} largeur={560}>
            <div className="toolbar mdd-drag" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 6, cursor: "grab" }}>
              <h2 style={{ margin: 0 }}>Fusionner deux personnes</h2>
              <button type="button" className="btn-sm btn-ghost" disabled={merging} onClick={() => setMerge(null)} style={{ width: "auto" }}>✕</button>
            </div>
            <p className="muted" style={{ marginTop: 0 }}>
              Choisis la fiche à <strong>conserver</strong>. L&apos;autre sera supprimée après transfert de tous
              ses rattachements (planning, matrice, habilitations, contrats, absences, horaires).
            </p>
            {[merge.a, merge.b].map((r) => (
              <label key={r.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 8px", border: "1px solid var(--border)", borderRadius: 8, marginBottom: 6, cursor: "pointer", background: keepId === r.id ? "#eff6ff" : undefined }}>
                <input type="radio" name="keep" checked={keepId === r.id} onChange={() => setKeepId(r.id)} style={{ width: "auto" }} />
                <span>
                  <strong>{r.nom} {r.prenom}</strong> — {r.type_contrat === "INTERIM" ? "Intérim" : r.type_contrat} · {r.statut === "ACTIF" ? "Actif" : "Parti"}
                  {r.matricule ? <span className="muted"> · mat. {r.matricule}</span> : null}
                  {r.numero_badge ? <span className="muted"> · badge {r.numero_badge}</span> : null}
                </span>
              </label>
            ))}
            <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "8px 10px", fontSize: 13, color: "#78350f" }}>
              Fusion <strong>irréversible</strong>. En cas de doublon d&apos;affectation (même jour/poste/formation), la valeur
              de la fiche conservée est gardée ; ses champs vides sont complétés par l&apos;autre.
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>
              <button type="button" className="btn-sm btn-ghost" disabled={merging} onClick={() => setMerge(null)} style={{ width: "auto" }}>Annuler</button>
              <button type="button" className="btn-sm" disabled={merging} onClick={doMerge} style={{ width: "auto" }}>{merging ? "Fusion…" : "Fusionner"}</button>
            </div>
        </ModaleDeplacable>
      )}

      {/* Modale de création d'une nouvelle personne (centrée). */}
      {canEdit && showCreate && (
        <ModaleDeplacable onClose={() => setShowCreate(false)} largeur={640}>
            <div className="toolbar mdd-drag" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 8, cursor: "grab" }}>
              <h2 style={{ margin: 0 }}>Nouvelle personne</h2>
              <button type="button" className="btn-sm btn-ghost" onClick={() => setShowCreate(false)} style={{ width: "auto" }}>✕</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10 }}>
              <div className="field">
                <span>Contrat</span>
                <select value={contrat} onChange={(e) => setContrat(e.target.value)} style={interimStyle(contrat)}>
                  {types.map((c) => (<option key={c.code} value={c.code}>{c.libelle}</option>))}
                </select>
              </div>
              {/* Agence : uniquement pour un contrat piloté par agence (0072).
                  Saisie libre + suggestions des agences paramétrées (Param RH). */}
              {agenceSet.has(contrat) && (
                <div className="field">
                  <span>Agence d&apos;intérim</span>
                  <input
                    value={agence}
                    onChange={(e) => setAgence(e.target.value)}
                    list="agences-create"
                    placeholder="Agence"
                  />
                  <datalist id="agences-create">
                    {agences.map((a) => (<option key={a} value={a} />))}
                  </datalist>
                </div>
              )}
              <div className="field">
                <span>Matricule</span>
                <input value={matricule} onChange={(e) => setMatricule(e.target.value)} placeholder="auto (intérim)" />
              </div>
              <div className="field">
                <span>Badge</span>
                <input value={badge} onChange={(e) => setBadge(e.target.value)} placeholder="badge" />
              </div>
              {/* Casse normalisee des la sortie du champ (« GAUTREAU Jean-François »).
                  L'API la reapplique de toute facon : ici c'est pour que la saisie
                  montre tout de suite ce qui sera enregistre. */}
              <div className="field">
                <span>Nom *</span>
                <input value={nom} onChange={(e) => setNom(e.target.value)} onBlur={() => setNom(normaliseNom)} placeholder="Nom" />
              </div>
              <div className="field">
                <span>Prénom *</span>
                <input value={prenom} onChange={(e) => setPrenom(e.target.value)} onBlur={() => setPrenom(normalisePrenom)} placeholder="Prénom" />
              </div>
              <div className="field">
                <span>H/F</span>
                <select value={sexe} onChange={(e) => setSexe(e.target.value)} style={{ background: sexeBg(sexe || null), color: sexeFg(sexe || null), fontWeight: 600 }}>
                  <option value="">-</option><option value="H">H</option><option value="F">F</option>
                </select>
              </div>
              <div className="field">
                <span>Équipe</span>
                <select value={eq} onChange={(e) => setEq(e.target.value)} style={eqStyle(eq || null)}>
                  <option value="">-</option>{equipes.map((x) => (<option key={x.id} value={x.id}>{x.nom}</option>))}
                </select>
              </div>
              <div className="field">
                <span>Service</span>
                <select value={at} onChange={(e) => setAt(e.target.value)}>
                  <option value="">-</option>{ateliers.map((x) => (<option key={x.id} value={x.id}>{x.nom}</option>))}
                </select>
              </div>
              <div className="field">
                <span>Date d&apos;arrivée</span>
                <input type="date" value={dateArrivee} onChange={(e) => setDateArrivee(e.target.value)} title="Date d'entrée dans l'effectif. Peut être dans le futur (À venir jusqu'au jour J)." />
              </div>
              <div className="field">
                <span>Livret accueil</span>
                <input type="date" value={livret} onChange={(e) => setLivret(e.target.value)} />
              </div>
              <div className="field">
                <span>Pointure</span>
                <input value={pointure} maxLength={5} onChange={(e) => setPointure(e.target.value)} placeholder="42" />
              </div>
            </div>
            {erreurCreation && (
              <div role="alert" style={{ marginTop: 12, background: "#fef2f2", border: "1px solid #fca5a5", borderRadius: 8, padding: "8px 10px", fontSize: 13, color: "#991b1b" }}>
                <strong>Fiche non créée.</strong> {erreurCreation}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
              <button type="button" className="btn-sm btn-ghost" onClick={() => setShowCreate(false)} disabled={creant} style={{ width: "auto" }}>Annuler</button>
              <button type="button" onClick={add} disabled={creant || !nom.trim() || !prenom.trim()} className="btn-sm" style={{ width: "auto" }} title="Créer la personne">{creant ? "Création…" : "＋ Créer"}</button>
            </div>
        </ModaleDeplacable>
      )}

      {dup && (
        <ModaleDeplacable onClose={() => setDup(null)} largeur={540}>
            <div className="toolbar mdd-drag" style={{ justifyContent: "space-between", alignItems: "center", marginBottom: 6, cursor: "grab" }}>
              <h2 style={{ margin: 0, color: "#92400e" }}>⚠ Doublon possible</h2>
              <button type="button" className="btn-sm btn-ghost" onClick={() => setDup(null)} style={{ width: "auto" }}>✕</button>
            </div>
            <p style={{ marginTop: 0 }}>
              Une personne nommée <strong>{nom.trim()} {prenom.trim()}</strong> existe déjà&nbsp;:
            </p>
            <ul style={{ margin: "4px 0 10px", paddingLeft: 18 }}>
              {dup.map((m) => (
                <li key={m.id} style={{ marginBottom: 4 }}>
                  <Link href={`/personnel/${m.id}`} prefetch={false}>{m.nom} {m.prenom}</Link>
                  {" — "}{m.type_contrat === "INTERIM" ? "Intérim" : m.type_contrat}
                  {" — "}<span className={m.statut === "ACTIF" ? "tag" : "tag tag-off"}>{m.statut === "ACTIF" ? "Actif" : "Parti"}</span>
                  {m.matricule ? <span className="muted" style={{ fontSize: 12 }}> · mat. {m.matricule}</span> : null}
                </li>
              ))}
            </ul>
            <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, padding: "8px 10px", fontSize: 13, color: "#78350f" }}>
              <strong>Règle&nbsp;:</strong>{" "}
              on réactive l&apos;ancien profil (pastille <em>Statut</em> de sa ligne, qui ouvre{" "}
              son <em>Historique</em> : nouveau contrat) plutôt que de créer deux fois la même personne. Cela évite les
              doublons et conserve l&apos;historique, la matrice de polyvalence et le planning.
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 12 }}>
              <button type="button" className="btn-sm" onClick={() => setDup(null)} style={{ width: "auto" }}>Annuler (recommandé)</button>
              <button type="button" className="btn-sm btn-ghost" onClick={doCreate} disabled={creant} style={{ width: "auto" }}>Créer quand même</button>
            </div>
        </ModaleDeplacable>
      )}
    </>
  );
}
