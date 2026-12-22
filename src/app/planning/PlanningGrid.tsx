"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { dowMon } from "@/lib/week";
import { habValable } from "@/lib/habilitations";
import { INTERIM_BG } from "@/lib/interim";
import { CATEGORIES_POSTE, compteurCategories } from "@/lib/categories-poste";
import { LIBELLE_SOURCE, objectifTotal } from "@/lib/objectif-operateurs";
import ModaleDeplacable from "@/components/ModaleDeplacable";
import { FillIcon } from "@/components/icons";
import { confirmerPrefill, chargerSemaine } from "@/lib/prefill-semaine";
import { texteSurCouleur } from "./QuartBandeau";
import { planRecopie, compteRendu, estPoste, estRecopiable, estAbsence, type CaseCible } from "@/lib/planning-recopie";
import { postesProposes, type OptionPosteFormation } from "@/lib/formation-poste";
import { finSuggeree } from "@/lib/pendule-fin";
import LegendePlanning from "./LegendePlanning";
import PopoverHoraire from "./PopoverHoraire";
import { CHANGEMENT_QUART_VIDE, optionsQuart, type ChangementQuart } from "@/lib/changement-quart";
import { defautsAvecVoisins, hmDe, jourLong, periode, phraseCoupure, type DefautCoupure, type Periode, type VoisinsCoupure } from "@/lib/coupure";

// `wi` : index de la semaine affichée (0..2) ; `quart` : quart affiché ce jour-là —
// le même partout en « Suivre le quart », celui de l'équipe en « Suivre l'équipe ».
// closed = semaine non initialisée (colonne fusionnée « Jour sans production ») ;
// ferme = quart fermé par l'ordo (2026-12-16) : colonne saisissable, postes déjà posés « à réaffecter ».
// Fond d'une colonne de quart fermé par l'ordo (hachures grises).
const FOND_FERME = "repeating-linear-gradient(135deg, #f8fafc 0 6px, #e8edf3 6px 12px)";
type TypeSurlignage = "hc" | "over" | "coupure" | "ferme";
type Jour = { iso: string; nom: string; num: string; firstOfWeek: boolean; closed?: boolean; ferme?: boolean; wi: number; quart: string };
// `quart` : pastille de la semaine, posée seulement en « Suivre l'équipe ».
type WeekBlock = { num: number; span: number; year: number; isCurrent: boolean; monday: string; initialisee?: boolean; quart?: { libelle: string; couleur: string | null } };
type Poste = { id: string; nom: string; niveauMin: number; effectif: number; categorie?: string };

const CAT_BILANS: { key: string; label: string }[] = CATEGORIES_POSTE.map((c) => ({ key: c.key, label: c.pluriel }));
// Rangs des lignes figées du bilan sous les catégories (poste au choix, alertes).
const RANG_CHOIX = CAT_BILANS.length;
const RANG_ALERTES = CAT_BILANS.length + 1;
type Group = { ligneNom: string; ligneId: string; atelierId?: string | null; atelierNom?: string; postes: Poste[] };

// ─── Appels réseau (niveau module) ────────────────────────────────────────────
// Sortis du composant (2026-09-28) : le React Compiler ne sait pas encore traiter
// un `throw` ni des opérateurs conditionnels DANS un `try/catch`, et renonçait
// alors à toute la grille. Ces fonctions ne lèvent JAMAIS : elles rendent un
// résultat que le composant interprète. Comportement identique à l'ancien code.
//
// Le poste exige des habilitations que la personne n'a pas (ou plus) : l'API
// répond 428 en les nommant → `manquantes`, pour demander confirmation au lieu
// de faire revenir la case en silence. `manquantes: null` = autre échec.
//
// Le module Visites medicales peut par ailleurs demander une confirmation, SANS
// jamais dire pourquoi : `alertes` porte alors un message generique. Les deux
// arrivent par le meme 428 et la meme modale — une seule confirmation suffit.
type Refus = { manquantes: string[]; alertes: string[] };
// `message` : refus expliqué par le serveur (422 : coupure de 11 h, hors contrat,
// hors cycle…), affiché tel quel ; `coupure` = refus pour la coupure de 11 h, avec
// son `detail` (période qui aurait été appliquée, veille et lendemain) : la
// pendule de la case se rouvre, préremplie, et contrôle l'horaire à la frappe.
type DetailCoupure = { defauts: DefautCoupure[]; periode: Periode | null; voisins: VoisinsCoupure };
type ResultatEcriture = { ok: true } | { ok: false; refus: Refus | null; message?: string; coupure?: boolean; detail?: DetailCoupure };
async function lireMessage(res: Response): Promise<ResultatEcriture> {
  const j = (await res.json().catch(() => ({}))) as { error?: string; coupure?: unknown; periode?: unknown; voisins?: unknown };
  const coupure = Array.isArray(j.coupure);
  const detail: DetailCoupure | undefined =
    coupure && j.voisins && typeof j.voisins === "object"
      ? { defauts: j.coupure as DefautCoupure[], periode: (j.periode as Periode | null) ?? null, voisins: j.voisins as VoisinsCoupure }
      : undefined;
  return {
    ok: false,
    refus: null,
    // 422 : refus expliqué ; 400 / 403 portent aussi un message lisible.
    message: typeof j.error === "string" && j.error ? j.error : undefined,
    coupure,
    detail,
  };
}
async function lireRefus(res: Response): Promise<Refus> {
  const j = (await res.json().catch(() => ({}))) as { manquantes?: string[]; alertesRh?: string[] };
  return {
    manquantes: Array.isArray(j.manquantes) ? j.manquantes : [],
    alertes: Array.isArray(j.alertesRh) ? j.alertesRh : [],
  };
}
async function envoyerCase(body: Record<string, unknown>): Promise<ResultatEcriture> {
  try {
    const res = await fetch("/api/placement/cell", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    if (res.status === 428) return { ok: false, refus: await lireRefus(res) };
    return await lireMessage(res);
  } catch {
    return { ok: false, refus: null };
  }
}
async function envoyerDeplacement(body: Record<string, unknown>): Promise<ResultatEcriture> {
  try {
    const res = await fetch("/api/placement/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    if (res.status === 428) return { ok: false, refus: await lireRefus(res) };
    return await lireMessage(res);
  } catch {
    return { ok: false, refus: null };
  }
}
// `texte` : couleur du texte sur le fond du motif (calculée par la page, cf. couleur-texte.ts).
// `formationPoste` : motif « Formation sur poste » (0100) — la pendule propose un poste.
type Motif = { id: string; code: string; couleur: string; texte?: string; libelle?: string; formationPoste?: boolean };
// `fondNom` : fond du nom d'un intérimaire au Planning (jaune, gris pour une
// femme — src/lib/planning-interim.ts) ; absent = jaune commun.
type Personne = { id: string; label: string; equipe_id: string | null; editable: boolean; color?: string; interim?: boolean; fondNom?: string };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// ─── Ligne de la grille (perf, React Compiler — 2026-09-28) ──────────────────
// Composant SÉPARÉ et mémoïsé : un clic, une saisie ou un survol de glisser-
// déposer ne redessine plus que la (ou les) ligne(s) concernée(s), pas les
// centaines de lignes × 15 jours. Condition : des props STABLES pour une ligne
// non touchée —
//   - ses valeurs de cases et ses sureffectifs passent en CHAÎNES (`valsSig`,
//     `overSig`) : égales d'un rendu à l'autre tant que la ligne ne change pas ;
//   - la case sélectionnée / survolée / dont la pendule est ouverte n'est passée
//     qu'à SA ligne (`selIso`, `overIso`, `excAtIso`, `draft`), `null` ailleurs ;
//   - les données de référence (matrice, habilitations, TP…) sont regroupées dans
//     `ctx`, et les gestionnaires dans `actions` : deux objets d'identité stable.
// `poste` : poste de la formation (0100), "" = aucun ; seulement pour un motif « Formation sur poste ».
// `finTouchee` : la Fin a été modifiée à la main dans la fenêtre ; elle ne suit plus le Début (cf. finSuggeree).
type Brouillon = { debut: string; fin: string; motif: string; poste: string; finTouchee: boolean };
type Exception = { debut: string; fin: string; motif: string; poste?: string };
type ContexteGrille = {
  matrice: Record<string, number>;
  niveauMin: Record<string, number>;
  effectif: Record<string, number>;
  habPoste: Record<string, string[]>;
  habComp: Record<string, string>;
  habPers: Record<string, string>;
  motifColor: Record<string, string>;
  motifTexte: Record<string, string>;
  motifs: Motif[];
  tpBlocked: Record<string, boolean>;
  horsEffectif: Record<string, boolean>;
  otherByCell: Record<string, string>;
  otherPosteByCell: Record<string, string>;
  quartLabel: Record<string, string>;
  horaireStd: Record<string, { debut: string; fin: string }>;
  horaireApresNuit: Record<string, { debut: string; fin: string }>;
  horaireCase: Record<string, { debut: string; fin: string }>;
  /** Coupure de 11 h non respectée (calcul serveur) : « pid:iso » -> valeur de la case au chargement + texte. */
  coupure: Record<string, { v: string; texte: string }>;
  formationMotifId: string | null;
  /** « m:<motif> » -> motif coché « Formation sur poste » (0100). */
  motifFP: Record<string, boolean>;
  /** Postes proposés par la pendule d'une formation sur poste, et leur index. */
  postesFormation: OptionPosteFormation[];
  posteFormation: Record<string, OptionPosteFormation>;
  posteLabel: Record<string, string>;
  posteLabelAll: Record<string, string>;
  posteTitreAll: Record<string, string>;
};
type ActionsPlanning = {
  survol: (k: string) => void;
  quitterSurvol: (k: string) => void;
  deposer: (from: string, toPid: string, toIso: string) => void;
  demarrerGlisser: (k: string) => void;
  finGlisser: () => void;
  clicCase: (pers: Personne, iso: string, r: DOMRect) => void;
  recopier: (pers: Personne, dayIndex: number) => void;
  ouvrirHoraire: (pid: string, iso: string) => void;
  fermerHoraire: () => void;
  majBrouillon: (patch: Partial<Brouillon>) => void;
  enregistrerHoraire: (pid: string, iso: string) => void;
  effacerHoraire: (pid: string, iso: string) => void;
  recopierHoraire: (pid: string, iso: string) => void;
};

const key = (pid: string, iso: string) => `${pid}:${iso}`;
const excKey = key;
// "TP" = temps partiel matérialisé (jeton, comme "X"/"m:") : ni poste ni absence.
const isPoste = (v: string) => v !== "" && v !== "X" && v !== "TP" && !v.startsWith("m:");
// Horaire du poste ce jour-là : la variante « après une nuit » (0087, calculée
// côté serveur par date) l'emporte sur l'horaire standard du jour de semaine.
// Une place (n° de rotation) qui a son propre horaire (0088) passe avant tout.
const horaireDuPoste = (ctx: ContexteGrille, quart: string, poste: string, iso: string, pid: string) =>
  ctx.horaireCase[`${pid}:${iso}`] ??
  ctx.horaireApresNuit[`${quart}:${poste}:${iso}`] ??
  ctx.horaireStd[`${quart}:${poste}:${dowMon(iso)}`];
// Horaire spécifique affiché : une borne non saisie reprend celle de l'horaire
// standard du poste (module Horaires) — même règle que src/lib/horaires.ts.
const excLabel = (e: { debut: string; fin: string }, std?: { debut: string; fin: string }) =>
  `${e.debut || std?.debut || "?"}-${e.fin || std?.fin || "?"}`;
const sep = (d: Jour): React.CSSProperties => (d.firstOfWeek ? { borderLeft: "3px solid #94a3b8" } : {});
// Partie « jour » d'une clé « pid:iso » si elle concerne cette personne, sinon null.
const isoDeLaLigne = (k: string | null, pid: string) => (k && k.startsWith(`${pid}:`) ? k.slice(pid.length + 1) : null);
// Motif "Formation" : la pendule reste active pour saisir horaires / sujet (commentaire).
// Motif « Formation sur poste » (0100) : la pendule propose en plus un poste.
const estFormation = (ctx: ContexteGrille, v: string) => (!!ctx.formationMotifId && v === `m:${ctx.formationMotifId}`) || !!ctx.motifFP[v];
const horsComp = (ctx: ContexteGrille, pid: string, v: string) =>
  isPoste(v) && (ctx.matrice[`${pid}:${v}`] ?? 0) < (ctx.niveauMin[v] ?? 0);
// Habilitations exigées par le poste occupé que la personne n'a pas (ou plus).
// Recalculé à l'affichage, comme au Placement : le rouge s'efface de lui-même
// dès la régularisation, et revient si l'habilitation expire.
const habManque = (ctx: ContexteGrille, pid: string, v: string): string[] =>
  !isPoste(v)
    ? []
    : (ctx.habPoste[v] ?? [])
        .filter((cid) => {
          const e = ctx.habPers[`${pid}:${cid}`];
          return !habValable(e === undefined ? null : { expiration: e === "" ? null : e });
        })
        .map((cid) => ctx.habComp[cid] ?? "habilitation");
// Libellé compact de la valeur d'une case (poste / motif / NT / vide).
const valueLabel = (ctx: ContexteGrille, v: string) =>
  v === "" ? "—"
  : v === "X" ? "NT"
  : v === "TP" ? "TP"
  : v.startsWith("m:") ? (ctx.motifs.find((mo) => `m:${mo.id}` === v)?.code ?? "?")
  : (ctx.posteLabel[v] ?? ctx.posteLabelAll[v] ?? "?");
// Libellé COMPLET de la valeur d'une case, pour l'info-bulle : le code de 6
// caractères (poste) ou le code court (motif) ne parle pas à tout le monde.
const valueTitre = (ctx: ContexteGrille, v: string) =>
  v === "" ? ""
  : v === "X" ? "Non travaillé"
  : v === "TP" ? "Temps partiel"
  : v.startsWith("m:") ? (ctx.motifs.find((mo) => `m:${mo.id}` === v)?.libelle ?? "")
  : (ctx.posteTitreAll[v] ?? "");
const BROUILLON_VIDE: Brouillon = { debut: "", fin: "", motif: "", poste: "", finTouchee: false };
// Horaire saisi dans la pendule rouverte après un refus de coupure.
type HoraireSaisi = { debut: string; fin: string };
// Refus de coupure en attente : case visée (saisie) ou déplacement (glisser-déposer).
type AskCoupure = {
  pid: string;
  iso: string;
  eq: string | null;
  value: string;
  depuis: { pid: string; iso: string } | null;
  detail: DetailCoupure;
  message: string;
  debut: string;
  fin: string;
  /** Horaire proposé à l'ouverture : sa durée sert à pré-saisir la Fin (finSuggeree). */
  refDebut: string;
  refFin: string;
  /** Fin modifiée à la main : elle ne suit plus le Début. */
  finTouchee: boolean;
  /** Nouveau refus du serveur sur l'horaire saisi. */
  erreur: string;
};

// Patch du Début saisi (pendule, fenêtre de coupure) : la Fin suit avec la durée
// de la référence, tant qu'elle n'a pas été modifiée à la main.
function patchDebut(debut: string, finTouchee: boolean, refDebut: string | null | undefined, refFin: string | null | undefined): { debut: string; fin?: string } {
  const fin = finTouchee ? null : finSuggeree(debut, refDebut, refFin);
  return fin ? { debut, fin } : { debut };
}

// Verdict de l'horaire saisi dans la pendule de la coupure (calcul pur, hors
// composant) : complet, et 11 h de repos avec la veille et le lendemain.
function verdictHoraireCoupure(a: AskCoupure | null, nom: string): { ok: boolean; texte: string } {
  if (!a) return { ok: false, texte: "" };
  const p = periode(a.iso, a.debut, a.fin);
  if (!p || a.debut === a.fin) return { ok: false, texte: "Saisissez une heure de début et une heure de fin." };
  const defauts = defautsAvecVoisins(a.iso, p, a.detail.voisins);
  if (defauts.length) return { ok: false, texte: defauts.map((d) => phraseCoupure(nom, p, d, a.detail.voisins)).join(" · ") };
  return { ok: true, texte: "✓ Repos de 11 h respecté avec la veille et le lendemain." };
}

const LignePlanning = memo(function LignePlanning({
  pers,
  days,
  fusion,
  valsSig,
  overSig,
  selIso,
  overIso,
  excAtIso,
  draft,
  highlight,
  exc,
  todayIso,
  ctx,
  actions,
}: {
  pers: Personne;
  days: Jour[];
  /** Hauteur de fusion des colonnes « jour sans production » : nombre de lignes
   *  affichées pour la 1re ligne, 0 pour les suivantes (couvertes par la fusion). */
  fusion: number;
  valsSig: string;
  overSig: string;
  selIso: string | null;
  overIso: string | null;
  excAtIso: string | null;
  draft: Brouillon | null;
  highlight: { iso: string; type: TypeSurlignage } | null;
  exc: Record<string, Exception>;
  todayIso: string;
  ctx: ContexteGrille;
  actions: ActionsPlanning;
}) {
  "use memo"; // React Compiler (mode opt-in, cf. next.config.ts)
  const valeurs = valsSig.split("|");
  const surEff = overSig.split("|");
  const brouillon = draft ?? BROUILLON_VIDE;
  return (
    <tr>
      <td style={{ background: "#fff", whiteSpace: "nowrap" }}>
        <span
          style={{
            display: "inline-block",
            width: 11,
            height: 11,
            borderRadius: "50%",
            background: pers.color ?? "#fff",
            boxShadow: "0 0 0 1px rgba(0,0,0,0.25)",
            marginRight: 7,
            verticalAlign: "middle",
          }}
        />
        <span style={pers.interim ? { background: pers.fondNom ?? INTERIM_BG, borderRadius: 3, padding: "0 4px" } : undefined}>{pers.label}</span>
        {!pers.editable && <span className="muted"> (lecture)</span>}
      </td>
      {days.map((d, i) => {
        // Jour fermé (aucune ligne ouverte / semaine non initialisée) : une
        // seule cellule fusionnée sur toute la colonne (rowSpan) porte le
        // message. Rendue à la 1re ligne ; les suivantes n'émettent rien
        // dans cette colonne (la fusion les couvre) → alignement préservé.
        if (d.closed) {
          if (fusion === 0) return null;
          return (
            <td
              key={d.iso}
              rowSpan={fusion}
              style={{ background: "#f8fafc", verticalAlign: "top", textAlign: "center", ...sep(d) }}
            >
              <div style={{ color: "#64748b", fontSize: 12, lineHeight: 1.5, padding: "10px 8px" }}>
                Jour sans production
                <br />
                <span style={{ fontSize: 11 }}>pour l&apos;activer, contacter l&apos;ordo</span>
              </div>
            </td>
          );
        }
        const v = valeurs[i] ?? "";
        const alert = horsComp(ctx, pers.id, v);
        // Quart fermé par l'ordo : un poste déjà posé est « à réaffecter ».
        const aReaffecter = !!d.ferme && isPoste(v);
        // Placement force : habilitation exigee manquante ou perimee.
        const manque = habManque(ctx, pers.id, v);
        const overN = surEff[i] ?? "";
        const over = overN !== "";
        // Restriction (medicale/physique) : niveau -1 dans la matrice pour ce poste.
        const restricted = isPoste(v) && ctx.matrice[key(pers.id, v)] === -1;
        // Bouton de recopie aussi sur une case vide : permet de propager le
        // « non-affecte » sur la semaine. Masque seulement si placee sur un autre quart.
        const tpb = !!ctx.tpBlocked[key(pers.id, d.iso)];
        const hors = !!ctx.horsEffectif[key(pers.id, d.iso)];
        // Case bloquee : soit temps partiel (sans motif d'absence), soit
        // hors effectif ce jour-la. Quand le TP coexiste avec un motif
        // d'absence, le motif prime : la case reste modifiable et affiche
        // la couleur du motif au lieu de « TP ».
        const tpAbsence = tpb && !!ctx.motifColor[v];
        // TP materialise (jeton "TP") : vraie ligne, deplacable, effacable.
        const vTP = v === "TP";
        const bloque = (tpb && !tpAbsence) || hors;
        // » : sur une case qui se recopie (poste, NT, absence depuis le 2026-11-27)
        // ou vide (vide la suite) — jamais sur un TP (cf. src/lib/planning-recopie.ts).
        const showFill = pers.editable && !ctx.otherByCell[key(pers.id, d.iso)] && !bloque && (v === "" || estRecopiable(v) || estAbsence(v));
        const other = v === "" ? ctx.otherByCell[key(pers.id, d.iso)] : undefined;
        // Glisser-deposer. Source draggable : poste, NT ou TP reel (jamais
        // une absence, jamais le vide). Cible d'un depot : case VIDE,
        // editable, non bloquee (ni hors-effectif, ni TP calcule, ni « autre
        // quart »). On ne lache jamais sur une case occupee.
        const kCell = key(pers.id, d.iso);
        const dragSource = pers.editable && (isPoste(v) || v === "X" || vTP);
        const dropTarget = pers.editable && v === "" && !hors && !(tpb && !tpAbsence) && !other;
        const isOver = overIso === d.iso && dropTarget;
        // Horaire spécifique + commentaire du jour (saisis via la pendule) :
        // remontés dans le title de TOUTE la case — pas seulement de la
        // pendule — pour qu'ils s'affichent au survol de la cellule entière.
        const exCell = exc[excKey(pers.id, d.iso)];
        const stdCell = isPoste(v) ? horaireDuPoste(ctx, d.quart, v, d.iso, pers.id) : undefined;
        // Formation sur poste (0100) : poste choisi dans la pendule, si le motif du jour l'est encore.
        const posteForm = exCell && exCell.poste && ctx.motifFP[v] ? ctx.posteFormation[exCell.poste] : undefined;
        const excInfo = exCell
          ? [
              exCell.debut || exCell.fin ? `Horaire : ${excLabel(exCell, stdCell)}` : "",
              exCell.motif ? `Commentaire : ${exCell.motif}` : "",
              posteForm ? `Formation sur poste : ${posteForm.libelle} (${posteForm.groupe})` : "",
            ].filter(Boolean)
          : [];
        // Surlignage : cette case correspond-elle au type d'anomalie selectionne ce jour-la ?
        const hiActive = highlight?.iso === d.iso;
        // Coupure de 11 h : repérée au chargement ; tant que la case garde sa valeur.
        const coupureCase = ctx.coupure[kCell];
        const coupure = coupureCase && coupureCase.v === v ? coupureCase.texte : "";
        const matchHi = !!hiActive && ((highlight!.type === "hc" && alert) || (highlight!.type === "over" && over) || (highlight!.type === "coupure" && coupure !== "") || (highlight!.type === "ferme" && aReaffecter));
        const dimHi = !!hiActive && !matchHi;
        // Info-bulle de la case, calculée hors JSX : le React Compiler ne sait pas
        // (encore) analyser une expression « [ternaires…].join() || undefined ».
        const infoCompetence = restricted ? "⛔ Restriction médicale/physique sur ce poste" : alert ? "Hors compétence" : "";
        const titreCase = [
          hors ? "" : valueTitre(ctx, v),
          hors ? "Hors effectif ce jour-là (avant arrivée, après départ ou entre deux contrats)" : "",
          infoCompetence,
          manque.length ? `⚠ Placement forcé — habilitation manquante : ${manque.join(", ")}` : "",
          over ? `Sur-effectif (${overN}/${ctx.effectif[`${d.quart}:${v}`] ?? 0})` : "",
          coupure ? `⚠ Coupure de 11 h non respectée : ${coupure}` : "",
          aReaffecter ? "⛔ Quart fermé par l'ordo ce jour-là : à réaffecter (retirer ou déplacer)" : d.ferme ? "Quart fermé par l'ordo : absence, NT ou TP possibles, pas de poste" : "",
          ...excInfo,
        ].filter(Boolean).join(" · ");
        return (
          <td
            key={d.iso}
            className={`pcell${alert ? " hc" : ""}${over ? " over" : ""}${manque.length ? " forced" : ""}${matchHi ? " hi" : ""}${dimHi ? " dim" : ""}`}
            style={{
              textAlign: "center",
              // Priorite des fonds, alignee sur le Placement :
              // hors effectif > temps partiel > motif d'absence >
              // rouge (competence ou habilitation) > jaune (sureffectif)
              // > aujourd'hui.
              background: hors
                ? "#f1f5f9"
                : vTP
                ? "#e0e7ff"
                : tpb && !tpAbsence
                ? "#e0e7ff"
                : ctx.motifColor[v]
                ? ctx.motifColor[v]
                : aReaffecter
                ? "#ffedd5"
                : alert || manque.length
                ? "#fef2f2"
                : over
                ? "#fffbeb"
                : d.ferme
                ? FOND_FERME
                : d.iso === todayIso
                ? "#eff6ff"
                : undefined,
              // Texte lisible sur le fond du motif (noir sur noir sinon).
              color: !hors && !vTP && !(tpb && !tpAbsence) && ctx.motifTexte[v] ? ctx.motifTexte[v] : undefined,
              padding: 0,
              position: "relative",
              outline: isOver ? "2px dashed #4f46e5" : aReaffecter ? "2px dashed #ea580c" : undefined,
              outlineOffset: isOver || aReaffecter ? -2 : undefined,
              // Coupure de 11 h non respectée : encadré orange intérieur.
              boxShadow: coupure ? "inset 0 0 0 2px #ea580c" : undefined,
              ...sep(d),
            }}
            title={titreCase === "" ? undefined : titreCase}
            onDragOver={dropTarget ? (e) => { e.preventDefault(); if (overIso !== d.iso) actions.survol(kCell); } : undefined}
            onDragLeave={dropTarget ? () => actions.quitterSurvol(kCell) : undefined}
            onDrop={dropTarget ? (e) => {
              e.preventDefault();
              actions.deposer(e.dataTransfer.getData("text/plain"), pers.id, d.iso);
            } : undefined}
          >
            {hors ? (
              // Case grisee, aucun label : la personne n'est pas dans
              // l'effectif ce jour-la. Distincte du TP (fond violet).
              <div className="cell-other" style={{ color: "#94a3b8" }} aria-hidden="true">·</div>
            ) : tpb && !tpAbsence && !vTP ? (
              // TP CALCULÉ (virtuel) : aperçu non déplaçable. Un TP RÉEL
              // (vTP) passe par le bouton ci-dessous, donc reste draggable.
              // Le survol dit pourquoi il ne se déplace pas (2026-12-04).
              <div
                className="cell-other"
                style={{ color: "#3730a3", cursor: "help" }}
                title={"Temps partiel — jour non travaillé (calculé)\nNon déplaçable : semaine non initialisée.\nCliquez « TP + pré-affectation » sur cette semaine pour poser les TP ; ils pourront ensuite être glissés vers un jour vide."}
              >
                TP
              </div>
            ) : other ? (
              <div
                className="cell-other"
                title={
                  `Déjà placé sur le quart ${ctx.quartLabel[other] ?? other} ce jour-là` +
                  (ctx.otherPosteByCell[key(pers.id, d.iso)]
                    ? `\nPoste : ${ctx.otherPosteByCell[key(pers.id, d.iso)]}`
                    : "")
                }
              >
                &rarr; {ctx.quartLabel[other] ?? other}
              </div>
            ) : (
            <button
              type="button"
              className={`cellbtn${isPoste(v) ? " poste" : ""}${selIso === d.iso ? " sel" : ""}`}
              disabled={!pers.editable}
              draggable={dragSource}
              onDragStart={dragSource ? (e) => {
                e.dataTransfer.setData("text/plain", kCell);
                e.dataTransfer.effectAllowed = "move";
                actions.demarrerGlisser(kCell);
              } : undefined}
              onDragEnd={() => actions.finGlisser()}
              onClick={(e) => actions.clicCase(pers, d.iso, e.currentTarget.getBoundingClientRect())}
            >
              {valueLabel(ctx, v)}
            </button>
            )}
            {showFill && (
              <button
                type="button"
                className="fillw"
                title={
                  v === ""
                    ? dowMon(d.iso) < 4
                      ? "Vider la fin de cette semaine (absences et TP conservés)"
                      : "Vider la semaine suivante (absences et TP conservés)"
                    : dowMon(d.iso) < 4
                      ? `Recopier ${estAbsence(v) ? "cette absence " : ""}jusqu'à la fin de cette semaine (remplace les affectations, garde les autres absences et les TP)`
                      : `Recopier ${estAbsence(v) ? "cette absence " : ""}sur la semaine suivante (remplace les affectations, garde les autres absences et les TP)`
                }
                onClick={() => actions.recopier(pers, i)}
              >
                &raquo;
              </button>
            )}
            {posteForm && (
              // Poste de la formation, en petit sous le code, centré (hauteur de rangée inchangée).
              <span
                aria-hidden="true"
                style={{ position: "absolute", left: 14, right: 14, bottom: 1, fontSize: 8, lineHeight: 1, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", textAlign: "center", pointerEvents: "none", opacity: 0.85 }}
              >
                → {posteForm.court}
              </span>
            )}
            {restricted && (
              <span
                title="Restriction médicale/physique sur ce poste"
                style={{ position: "absolute", left: 1, top: 0, fontSize: 11, fontWeight: 800, color: "#dc2626", lineHeight: 1, pointerEvents: "none" }}
              >
                ✕
              </span>
            )}
            {(() => {
              const ek = excKey(pers.id, d.iso);
              const e = exc[ek];
              // Editable si la case est affectee, ou si une exception subsiste (pour
              // pouvoir la modifier / l'effacer meme apres suppression de l'affectation).
              const canEditExc = pers.editable && (isPoste(v) || estFormation(ctx, v) || !!e);
              if (!e && !canEditExc) return null;
              // Horaire par defaut (standard du poste pour ce quart / jour de semaine).
              const std = isPoste(v) ? horaireDuPoste(ctx, d.quart, v, d.iso, pers.id) : undefined;
              const stdTxt = std && (std.debut || std.fin) ? `${std.debut || "?"}-${std.fin || "?"}` : "";
              // Info-bulle de la pendule, hors JSX (même contrainte du React Compiler
              // que `titreCase` ci-dessus : pas de « [ternaires…].join() || … »).
              const detailExc = e
                ? [(e.debut || e.fin) ? `Horaire : ${excLabel(e, std)}` : "", e.motif ? `Commentaire : ${e.motif}` : ""].filter(Boolean).join(" · ")
                : "";
              const titrePendule = e
                ? (detailExc !== "" ? detailExc : "Horaire spécifique")
                : stdTxt
                  ? `Horaire par défaut : ${stdTxt} · Définir un horaire spécifique`
                  : "Définir un horaire spécifique";
              const brouillonVide = !brouillon.debut && !brouillon.fin && !brouillon.motif && !brouillon.poste;
              // Formation sur poste (0100) : liste des postes ouverts ce jour, seulement pendule ouverte.
              const avecPoste = !!ctx.motifFP[v];
              const groupesPostes = avecPoste && excAtIso === d.iso ? postesProposes(ctx.postesFormation, d.iso, brouillon.poste) : [];
              return (
                <>
                  {canEditExc ? (
                    <button
                      type="button"
                      className={`horx${e ? " has" : ""}`}
                      title={titrePendule}
                      onClick={() => actions.ouvrirHoraire(pers.id, d.iso)}
                    >
                      🕐
                    </button>
                  ) : (
                    e && <span className="horx has" title={`Horaire spécifique : ${excLabel(e, std)}`}>🕐</span>
                  )}
                  {excAtIso === d.iso && (
                    <PopoverHoraire onClose={actions.fermerHoraire}>
                      {/* Croix de fermeture en haut à droite de la fenêtre. */}
                      <button
                        type="button"
                        onClick={() => actions.fermerHoraire()}
                        title="Fermer"
                        aria-label="Fermer"
                        style={{ position: "absolute", top: 4, right: 4, width: 18, height: 18, margin: 0, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", lineHeight: 1, fontSize: 13, border: "none", background: "transparent", color: "var(--muted)", cursor: "pointer" }}
                      >
                        ✕
                      </button>
                      {/* » : recopie l'horaire saisi sur les jours suivants (mêmes
                          jours cibles que le » de la case). */}
                      <button
                        type="button"
                        onClick={() => actions.recopierHoraire(pers.id, d.iso)}
                        disabled={brouillonVide}
                        title={
                          brouillonVide
                            ? "Saisir un horaire ou un commentaire pour le recopier"
                            : dowMon(d.iso) < 4
                              ? "Enregistrer et recopier jusqu'à la fin de cette semaine"
                              : "Enregistrer et recopier sur la semaine suivante"
                        }
                        aria-label="Recopier sur la semaine"
                        style={{ position: "absolute", top: 4, right: 24, width: 18, height: 18, boxSizing: "border-box", margin: 0, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", lineHeight: 1, fontSize: 14, fontWeight: 700, border: "none", background: "transparent", color: "#4f46e5", opacity: brouillonVide ? 0.35 : 1, cursor: brouillonVide ? "default" : "pointer" }}
                      >
                        &raquo;
                      </button>
                      <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 4, paddingRight: 36 }}>Horaire spécifique</div>
                      {stdTxt && (
                        <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>Par défaut : {stdTxt}</div>
                      )}
                      {/* Deux colonnes étiquetées : à 168 px, les deux
                          champs `time` se chevauchaient et le champ Fin,
                          rogné, restait souvent incomplet (heure sans
                          minutes) — donc vide, donc non enregistré. */}
                      <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                        <label style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2, fontSize: 10, color: "var(--muted)" }}>
                          Début
                          <input type="time" value={brouillon.debut} onChange={(ev) => actions.majBrouillon(patchDebut(ev.target.value, brouillon.finTouchee, std?.debut, std?.fin))} style={{ fontSize: 12, padding: "2px 3px", width: "100%" }} />
                        </label>
                        <label style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2, fontSize: 10, color: "var(--muted)" }}>
                          Fin
                          <input type="time" value={brouillon.fin} onChange={(ev) => actions.majBrouillon({ fin: ev.target.value, finTouchee: true })} style={{ fontSize: 12, padding: "2px 3px", width: "100%" }} />
                        </label>
                      </div>
                      <input
                        placeholder="commentaire (affiché à la TV)"
                        value={brouillon.motif}
                        onChange={(ev) => actions.majBrouillon({ motif: ev.target.value })}
                        style={{ width: "100%", fontSize: 12, padding: "2px 3px", marginBottom: 6 }}
                      />
                      {avecPoste && (
                        <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10, color: "var(--muted)", marginBottom: 6 }}>
                          Poste de la formation
                          <select
                            value={brouillon.poste}
                            onChange={(ev) => actions.majBrouillon({ poste: ev.target.value })}
                            style={{ width: "100%", fontSize: 12, padding: "2px 3px", margin: 0 }}
                          >
                            <option value="">— aucun —</option>
                            {groupesPostes.map((g) => (
                              <optgroup key={g.groupe} label={g.groupe}>
                                {g.postes.map((p) => (
                                  <option key={p.id} value={p.id}>{p.libelle}</option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </label>
                      )}
                      <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
                        <button type="button" className="btn-sm" style={{ padding: "2px 8px" }} onClick={() => actions.enregistrerHoraire(pers.id, d.iso)}>OK</button>
                        {e && (
                          <button type="button" className="btn-sm btn-ghost" style={{ padding: "2px 8px" }} onClick={() => actions.effacerHoraire(pers.id, d.iso)}>Effacer</button>
                        )}
                      </div>
                    </PopoverHoraire>
                  )}
                </>
              );
            })()}
          </td>
        );
      })}
    </tr>
  );
});

export default function PlanningGrid({
  days,
  weekBlocks = [],
  canPrefill = false,
  todayIso = "",
  personnes = [],
  equipeSelectionnee = "",
  equipeSelectionneeNom = "",
  displayedIds = null,
  statIds = [],
  groups = [],
  allGroups = [],
  openByIso = {},
  openAllByIso = {},
  objectifOp = {},
  motifs = [],
  initial = {},
  matrice = {},
  habPoste = {},
  habComp = {},
  habPers = {},
  otherByCell: otherByCellInit = {},
  otherPosteByCell: otherPosteByCellInit = {},
  changementQuart = CHANGEMENT_QUART_VIDE,
  tpBlocked = {},
  horsEffectif = {},
  quartLabel = {},
  posteLabelAll = {},
  posteTitreAll = {},
  exceptions = {},
  horaireStd = {},
  horaireApresNuit = {},
  horaireCase = {},
  coupure = {},
  formationMotifId = null,
  postesFormation = [],
  initialSearch,
  actions = null,
  gauche = null,
}: {
  days: Jour[];
  weekBlocks?: WeekBlock[];
  // Droit d'utiliser le bouton « remplir » (pré-remplissage postes fixes) dans
  // l'entête de chaque semaine. Réservé à l'écriture complète (hors chef).
  canPrefill?: boolean;
  todayIso?: string;
  personnes?: Personne[];
  // Équipe choisie dans le filtre (vide en AUTO / Toutes) : le » d'un jour ne
  // copie que ses membres, et n'apparaît pas sans équipe choisie.
  equipeSelectionnee?: string;
  equipeSelectionneeNom?: string;
  // Sous-ensemble affiche par defaut (filtre equipe/atelier serveur). `null` =
  // toutes les personnes. La recherche par nom (client) filtre dans le TOTAL,
  // ce qui permet de retrouver quelqu'un hors filtre courant.
  displayedIds?: string[] | null;
  statIds?: string[];
  // Lignes et postes affichés, UN JEU PAR SEMAINE (index = `Jour.wi`) : ceux qui
  // tournent sur le quart de la semaine, effectif requis sur ce quart.
  groups?: Group[][];
  // Tous les ateliers (indépendant du filtre atelier) : le panneau d'affectation
  // propose toute l'usine, pas seulement l'atelier filtré. Un jeu par semaine.
  allGroups?: Group[][];
  openByIso?: Record<string, string[]>;
  // Ouverture des lignes de TOUS les ateliers (pour le panneau d'affectation).
  openAllByIso?: Record<string, string[]>;
  // Objectif opérateurs saisi à l’Ordonnancement (0103), clé « service|jour »,
  // pour le quart affiché ce jour. Absent = besoin du Référentiel.
  objectifOp?: Record<string, number>;
  motifs?: Motif[];
  initial?: Record<string, string>;
  matrice?: Record<string, number>;
  habPoste?: Record<string, string[]>; // poste -> habilitations exigees
  habComp?: Record<string, string>; // habilitation -> nom
  habPers?: Record<string, string>; // `${personne}:${habilitation}` -> echeance ("" = sans echeance)
  otherByCell?: Record<string, string>;
  otherPosteByCell?: Record<string, string>; // nom complet du poste occupe sur cet autre quart
  /** Changer le quart d'une affectation depuis le panneau de la case (2026-12-16). */
  changementQuart?: ChangementQuart;
  tpBlocked?: Record<string, boolean>;
  // Case ou la personne n'est pas dans l'effectif ce jour-la (avant arrivee,
  // apres depart, trou entre deux contrats — cf. cycle de vie 0049/0050).
  // Meme desactivation que tpBlocked, mais rendu vide (pas de « TP »).
  horsEffectif?: Record<string, boolean>;
  quartLabel?: Record<string, string>;
  posteLabelAll?: Record<string, string>;
  posteTitreAll?: Record<string, string>; // poste -> « nom complet — ligne » (info-bulle des cases)
  exceptions?: Record<string, Exception>;
  horaireStd?: Record<string, { debut: string; fin: string }>; // `${quart}:${poste}:${dow}` -> horaire par defaut
  horaireApresNuit?: Record<string, { debut: string; fin: string }>; // `${quart}:${poste}:${iso}` -> après une nuit (0087)
  horaireCase?: Record<string, { debut: string; fin: string }>; // `${personne}:${iso}` -> horaire de la place occupée (0088)
  // Coupure de 11 h non respectée (2026-12-08, src/lib/coupure.ts) : `${personne}:${iso}` -> valeur de la case + texte.
  coupure?: Record<string, { v: string; texte: string }>;
  formationMotifId?: string | null; // motif "Formation" -> pendule active (horaires + sujet)
  // Formation sur poste (0100) : postes proposés par la pendule (tout le site).
  postesFormation?: OptionPosteFormation[];
  /** Recherche initiale (portee par l'URL, pour survivre a la navigation). */
  initialSearch?: string;
  /** Boutons d'action rendus à droite de la barre de recherche (2026-09-10) :
   *  raccourci TV, Conducteurs. */
  actions?: React.ReactNode;
  /** Rendu à GAUCHE de la recherche : bascule Par nom / Par poste. */
  gauche?: React.ReactNode;
}) {
  "use memo"; // React Compiler (mode opt-in, cf. next.config.ts)
  const [vals, setVals] = useState<Record<string, string>>(initial);
  // Placés sur un autre quart ce jour-là : état local, mis à jour par « Changer de quart ».
  const [otherByCell, setOtherByCell] = useState<Record<string, string>>(otherByCellInit);
  const [otherPosteByCell, setOtherPosteByCell] = useState<Record<string, string>>(otherPosteByCellInit);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // Compte rendu bref de la dernière recopie (» d'une personne ou d'un jour).
  // (Bouton » d'un jour : visible dès qu'une personne affichée est modifiable.)
  const [recopieTxt, setRecopieTxt] = useState("");
  // Semaine (lundi) dont le pré-remplissage « postes fixes » est en cours.
  const [prefillWk, setPrefillWk] = useState<string | null>(null);
  // Surlignage d'un type d'anomalie pour un jour donne (clic sur une puce d'en-tete).
  const [highlight, setHighlight] = useState<{ iso: string; type: TypeSurlignage } | null>(null);
  const toggleHi = (iso: string, type: TypeSurlignage) =>
    setHighlight((h) => (h && h.iso === iso && h.type === type ? null : { iso, type }));

  // Horaires specifiques (exceptions) : etat local + popover d'edition par case.
  // Affichage du bilan : persiste dans localStorage car la grille est remontee
  // (prop `key`) a chaque changement de filtre -> sinon l'etat serait reinitialise.
  // Le bilan est REPLIE au chargement : c'est une synthese que l'on consulte au
  // besoin, pas la raison d'ouvrir le planning — deplie, il mange la hauteur utile
  // de la grille. Qui le deplie le retrouve deplie (localStorage), mais un nouvel
  // arrivant part replie.
  const [showInd, setShowInd] = useState(false);
  useEffect(() => {
    if (typeof window !== "undefined" && window.localStorage.getItem("planning.showBilan") === "1") setShowInd(true);
  }, []);
  // Ligne « poste au choix » du bilan (2026-11-05) : un poste choisi dans la liste
  // (CDT…), compté comme les catégories — présents / requis par jour sur le quart.
  // Mémorisé dans ce navigateur, comme le dépliage du bilan.
  const [bilanPoste, setBilanPoste] = useState("");
  useEffect(() => {
    if (typeof window !== "undefined") setBilanPoste(window.localStorage.getItem("planning.bilanPoste") ?? "");
  }, []);
  const choisirBilanPoste = (id: string) => {
    setBilanPoste(id);
    if (typeof window !== "undefined") window.localStorage.setItem("planning.bilanPoste", id);
  };
  const toggleInd = () =>
    setShowInd((s) => {
      const next = !s;
      if (typeof window !== "undefined") window.localStorage.setItem("planning.showBilan", next ? "1" : "0");
      return next;
    });
  // Panneau d'affectation : à CHAQUE ouverture, on repart sur « postes compétents »
  // (niveau >= min, hors restriction) — l'état n'est PAS mémorisé d'un clic à
  // l'autre (demande utilisateur). La bascule « Voir tous » élargit à toute
  // l'usine pour un forçage, mais seulement le temps que le panneau reste ouvert.
  // Repli automatique : si aucun poste compétent, on affiche tout avec un bandeau.
  const [showAllPostes, setShowAllPostes] = useState(false);
  const togglePostes = () => setShowAllPostes((s) => !s);
  // Selection d'une case (contour) pour la touche Suppr, et panneau d'affectation.
  const [selected, setSelected] = useState<string | null>(null);
  const [pick, setPick] = useState<{ pid: string; iso: string; eq: string | null; left: number; right: number; top: number; bottom: number } | null>(null);
  // Demande de forcage en attente : le poste vise exige une habilitation absente.
  const [askHab, setAskHab] = useState<{ pid: string; iso: string; eq: string | null; value: string; refus: Refus; horaire?: HoraireSaisi } | null>(null);
  // Glisser-deposer : demande de forcage sur un DEPLACEMENT (poste deplace sur une
  // personne non habilitee), case source/cible en cours de drag/survol.
  const [askMove, setAskMove] = useState<{ fromPid: string; fromIso: string; toPid: string; toIso: string; value: string; refus: Refus; horaire?: HoraireSaisi } | null>(null);
  // Coupure de 11 h (2026-12-10) : affectation (ou déplacement) refusée. La
  // pendule de la case se rouvre, préremplie avec l'horaire qui aurait été
  // appliqué ; un horaire qui respecte les 11 h est enregistré PUIS l'affectation
  // posée (même requête), Annuler n'écrit rien.
  const [askCoupure, setAskCoupure] = useState<AskCoupure | null>(null);
  const [coupureEnvoi, setCoupureEnvoi] = useState(false);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  // Recherche par nom : filtre uniquement les lignes affichees (indicateurs inchanges).
  // Cas particulier : la recherche IGNORE les filtres equipe/atelier (elle balaie
  // l'effectif complet passe en prop) pour toujours retrouver quelqu'un ; hors
  // recherche, on se limite au sous-ensemble `displayedIds` calcule par le serveur.
  const [search, setSearchRaw] = useState(initialSearch ?? "");
  const router = useRouter();
  const pathname = usePathname();
  const urlParams = useSearchParams();

  // Synchronise la recherche vers l'URL (debounce 400 ms) pour qu'elle survive
  // a la navigation (changement de semaine / mois). On remplace l'URL sans
  // navigation — pas de push, pas de revalidation serveur.
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setSearch = useCallback((v: string) => {
    setSearchRaw(v);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      const p = new URLSearchParams(urlParams.toString());
      if (v.trim()) p.set("search", v.trim());
      else p.delete("search");
      const qs = p.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }, 400);
  }, [router, pathname, urlParams]);

  // Restauration du scroll vertical : sauvegardé dans sessionStorage avant
  // chaque navigation, restauré après le montage.
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const SCROLL_KEY = "planning.scrollTop";
  useEffect(() => {
    const saved = sessionStorage.getItem(SCROLL_KEY);
    if (saved && gridScrollRef.current) {
      gridScrollRef.current.scrollTop = Number(saved);
      sessionStorage.removeItem(SCROLL_KEY);
    }
  }, []);
  // Sauvegarde continue du scroll pour que la prochaine navigation la retrouve.
  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const handler = () => sessionStorage.setItem(SCROLL_KEY, String(el.scrollTop));
    el.addEventListener("scroll", handler, { passive: true });
    return () => el.removeEventListener("scroll", handler);
  }, []);

  // Croix de navigation (surlignage ligne + colonne au survol), comme la Matrice
  // et l'Ordonnancement. La LIGNE est peinte en CSS (.planning-cross tr:hover) ;
  // la COLONNE l'est ici en écrivant directement le fond du <col> partagé par les
  // DEUX tables (en-têtes + corps), sans re-render React — gratuit sur des
  // milliers de cellules.
  const headTableRef = useRef<HTMLTableElement>(null);
  const bodyTableRef = useRef<HTMLTableElement>(null);
  const hoverCol = useRef(-1);
  const paintCol = useCallback((index: number, on: boolean) => {
    for (const t of [headTableRef.current, bodyTableRef.current]) {
      const col = t?.querySelector("colgroup")?.children[index] as HTMLElement | undefined;
      if (col) col.style.background = on ? "rgba(37,99,235,0.07)" : "";
    }
  }, []);
  const onCellOver = useCallback((e: React.MouseEvent) => {
    const td = (e.target as HTMLElement).closest("td");
    if (!td) return;
    const idx = td.cellIndex; // 0 = colonne des noms, puis une colonne par jour
    if (idx === hoverCol.current) return;
    if (hoverCol.current > 0) paintCol(hoverCol.current, false);
    hoverCol.current = idx;
    if (idx > 0) paintCol(idx, true);
  }, [paintCol]);
  const onCellLeave = useCallback(() => {
    if (hoverCol.current > 0) paintCol(hoverCol.current, false);
    hoverCol.current = -1;
  }, [paintCol]);

  const displayedSet = useMemo(
    () => (displayedIds ? new Set(displayedIds) : null),
    [displayedIds],
  );
  const shown = useMemo(() => {
    if (search.trim()) return personnes.filter((p) => norm(p.label).includes(norm(search)));
    if (!displayedSet) return personnes;
    return personnes.filter((p) => displayedSet.has(p.id));
  }, [personnes, search, displayedSet]);
  // » d'un jour : réservé à une équipe choisie (en AUTO, la liste mêle des
  // personnes d'autres équipes placées sur ce quart).
  const membresEquipe = useMemo(
    () => (equipeSelectionnee ? shown.filter((p) => p.equipe_id === equipeSelectionnee) : []),
    [shown, equipeSelectionnee],
  );
  const peutCopierJour = membresEquipe.some((p) => p.editable);
  const [exc, setExc] = useState(exceptions);
  const [excAt, setExcAt] = useState<string | null>(null); // cle "pid:iso"
  const [draft, setDraft] = useState<Brouillon>(BROUILLON_VIDE);
  function openExc(pid: string, iso: string) {
    const e: Exception = exc[excKey(pid, iso)] ?? { debut: "", fin: "", motif: "" };
    setDraft({ debut: e.debut, fin: e.fin, motif: e.motif, poste: e.poste ?? "", finTouchee: false });
    setExcAt(excKey(pid, iso));
  }
  // Bandeau de compte rendu (recopie, refus expliqués). Déclaré avant ses
  // utilisateurs (React Compiler : pas de fonction utilisée avant sa déclaration).
  function annoncer(txt: string, duree = 5000) {
    setRecopieTxt(txt);
    setTimeout(() => setRecopieTxt((x) => (x === txt ? "" : x)), duree);
  }
  // Compte rendu d'une recopie, avec les cases refusées pour la coupure de 11 h.
  const avecCoupures = (txt: string, coupures: string[]) =>
    coupures.length ? `${txt} · ${coupures.length} refus pour la coupure de 11 h : ${coupures.join(", ")}` : txt;
  // Pendule refusée (coupure de 11 h…) : le message du serveur, jamais un échec muet.
  async function refusPendule(res: Response) {
    const j = (await res.json().catch(() => null)) as { error?: string } | null;
    annoncer(j?.error ?? `Horaire non enregistré (erreur ${res.status}).`, 9000);
  }
  async function saveExc(pid: string, iso: string) {
    const k = excKey(pid, iso);
    const res = await fetch("/api/horaire-exception", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "save", personne_id: pid, jour: iso, debut: draft.debut, fin: draft.fin, motif: draft.motif, poste_id: draft.poste }),
    });
    if (res.ok) {
      // Poste retenu par le serveur (vide si le motif du jour n'est pas « Formation sur poste »).
      const j = (await res.json().catch(() => null)) as { poste_id?: string | null } | null;
      const poste = j?.poste_id ?? "";
      setExc((s) => {
        const n = { ...s };
        if (!draft.debut && !draft.fin && !draft.motif && !poste) delete n[k];
        else n[k] = { debut: draft.debut, fin: draft.fin, motif: draft.motif, poste };
        return n;
      });
      setExcAt(null);
    } else await refusPendule(res);
  }
  async function clearExc(pid: string, iso: string) {
    const res = await fetch("/api/horaire-exception", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "delete", personne_id: pid, jour: iso }),
    });
    if (res.ok) {
      setExc((s) => {
        const n = { ...s };
        delete n[excKey(pid, iso)];
        return n;
      });
      setExcAt(null);
    } else await refusPendule(res);
  }

  // Motif "Formation" : la pendule reste active pour saisir horaires / sujet (commentaire).
  // … et les motifs « Formation sur poste » (0100), dont la pendule propose un poste.
  const motifFP = useMemo(() => {
    const m: Record<string, boolean> = {};
    for (const x of motifs) if (x.formationPoste) m[`m:${x.id}`] = true;
    return m;
  }, [motifs]);
  const posteFormation = useMemo(() => {
    const m: Record<string, OptionPosteFormation> = {};
    for (const p of postesFormation) m[p.id] = p;
    return m;
  }, [postesFormation]);
  const isFormation = (v: string) => (!!formationMotifId && v === `m:${formationMotifId}`) || !!motifFP[v];
  const motifColor = useMemo(() => {
    const m: Record<string, string> = {};
    for (const x of motifs) m[`m:${x.id}`] = x.couleur;
    return m;
  }, [motifs]);
  const motifTexte = useMemo(() => {
    const m: Record<string, string> = {};
    for (const x of motifs) if (x.texte) m[`m:${x.id}`] = x.texte;
    return m;
  }, [motifs]);

  // Index de semaine par colonne (pour le remplissage de semaine)
  const weekIdx = useMemo(() => {
    // Boucle `for` (et non `forEach` + `w++` dans la lambda) : forme que le React
    // Compiler sait traiter.
    const arr: number[] = [];
    let w = -1;
    for (let i = 0; i < days.length; i++) {
      if (days[i].firstOfWeek) w++;
      arr[i] = w;
    }
    return arr;
  }, [days]);

  // Quart de chaque semaine (index `Jour.wi`), et quart d'un jour donné.
  const { quartDeSemaine, quartParIso } = useMemo(() => {
    const qs: string[] = [];
    const qi: Record<string, string> = {};
    for (const d of days) {
      qs[d.wi] = d.quart;
      qi[d.iso] = d.quart;
    }
    return { quartDeSemaine: qs, quartParIso: qi };
  }, [days]);

  // Effectif requis par « quart:poste » (il dépend du quart) ; le reste est propre
  // au poste, donc lu sur l'union des semaines.
  const { niveauMin, effectif } = useMemo(() => {
    const nm: Record<string, number> = {};
    const ef: Record<string, number> = {};
    // Niveau minimum : sur tous les postes du site (allGroups), pas seulement ceux
    // du service filtré — une personne affichée peut être placée ailleurs, et son
    // « hors compétence » ne doit pas dépendre du filtre (bug du 2026-10-09).
    for (const sem of allGroups) for (const g of sem) for (const p of g.postes) nm[p.id] = p.niveauMin;
    for (let wi = 0; wi < groups.length; wi++)
      for (const g of groups[wi])
        for (const p of g.postes) {
          nm[p.id] = p.niveauMin;
          ef[`${quartDeSemaine[wi]}:${p.id}`] = p.effectif;
        }
    return { niveauMin: nm, effectif: ef };
  }, [groups, allGroups, quartDeSemaine]);

  const { posteLigne, posteLabel, posteCat, allLigneIds } = useMemo(() => {
    const pl: Record<string, string> = {};
    const lab: Record<string, string> = {};
    const cat: Record<string, string> = {};
    const ids = new Set<string>();
    for (const gs of groups)
      for (const g of gs) {
        ids.add(g.ligneId);
        for (const p of g.postes) {
          pl[p.id] = g.ligneId;
          lab[p.id] = p.nom;
          cat[p.id] = p.categorie ?? "operateur";
        }
      }
    return { posteLigne: pl, posteLabel: lab, posteCat: cat, allLigneIds: [...ids] };
  }, [groups]);
  // Postes proposés à la ligne « poste au choix » : ceux de la grille (filtre de
  // service compris), une fois chacun, rangés par ligne de production.
  const optionsBilanPoste = useMemo(() => {
    const parLigne = new Map<string, { ligneNom: string; postes: Map<string, string> }>();
    for (const gs of groups)
      for (const g of gs) {
        const e = parLigne.get(g.ligneId) ?? parLigne.set(g.ligneId, { ligneNom: g.ligneNom, postes: new Map() }).get(g.ligneId)!;
        for (const p of g.postes) e.postes.set(p.id, p.nom);
      }
    return [...parLigne.values()].map((l) => ({ ligneNom: l.ligneNom, postes: [...l.postes].map(([id, nom]) => ({ id, nom })) }));
  }, [groups]);

  // Données du panneau d'affectation, calculées sur TOUS les ateliers (allGroups).
  // Le panneau propose toute l'usine ; il n'est plus borné au filtre atelier.
  // Repli sur `groups` si allGroups n'est pas fourni.
  const pickSource = allGroups.length ? allGroups : groups;
  // `postesTournant[wi]` : postes (toute l'usine) qui tournent sur le quart de la
  // semaine — la recopie ne pose jamais un poste sur un quart où il ne tourne pas.
  const { pickPosteLigne, pickAllLigneIds, postesTournant } = useMemo(() => {
    const pl: Record<string, string> = {};
    const ids = new Set<string>();
    const tournant: Set<string>[] = [];
    for (let wi = 0; wi < pickSource.length; wi++) {
      const t = new Set<string>();
      for (const g of pickSource[wi]) {
        ids.add(g.ligneId);
        for (const p of g.postes) {
          pl[p.id] = g.ligneId;
          t.add(p.id);
        }
      }
      tournant[wi] = t;
    }
    return { pickPosteLigne: pl, pickAllLigneIds: [...ids], postesTournant: tournant };
  }, [pickSource]);
  // Compétence d'une personne sur un poste, à partir de l'objet poste (niveauMin
  // porté par le poste) : pas besoin d'une table niveauMin couvrant toute l'usine.
  const compPoste = (pid: string, po: Poste): "ok" | "restrict" | "low" => {
    const n = matrice[`${pid}:${po.id}`] ?? 0;
    if (n === -1) return "restrict";
    return n >= po.niveauMin ? "ok" : "low";
  };

  const horsComp = (pid: string, v: string) =>
    isPoste(v) && (matrice[`${pid}:${v}`] ?? 0) < (niveauMin[v] ?? 0);

  // (Habilitations manquantes et libellé d'une case : calculés par la ligne,
  // cf. `habManque` / `valueLabel` au niveau du module.)
  const persById = useMemo(() => new Map(personnes.map((p) => [p.id, p])), [personnes]);


  // Fermer le panneau au clic en dehors.
  useEffect(() => {
    if (!pick) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest(".cellpick") || t.closest(".cellbtn")) return;
      setPick(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [pick]);

  // Indicateurs comptes sur TOUTES les personnes du quart (statIds), pas seulement
  // l'equipe affichee : le besoin et le present concernent l'ensemble du quart.
  const indicIds = statIds.length ? statIds : personnes.map((p) => p.id);
  const perDay = days.map((d) => {
    const counts: Record<string, number> = {};
    const catPresent: Record<string, number> = compteurCategories();
    let present = 0;
    let alerts = 0;
    let coupures = 0;
    let aReaffecter = 0;
    for (const pid of indicIds) {
      const v = vals[key(pid, d.iso)] ?? "";
      if (d.ferme && isPoste(v)) aReaffecter++;
      // Coupure de 11 h (calcul serveur), tant que la case garde sa valeur.
      const cp = coupure[key(pid, d.iso)];
      if (v !== "" && cp && cp.v === v) coupures++;
      // On ne compte que les placements sur un poste affiche (cadre l'atelier filtre).
      if (isPoste(v) && posteLigne[v] !== undefined) {
        present++;
        counts[v] = (counts[v] ?? 0) + 1;
        const c = posteCat[v];
        if (c && c in catPresent) catPresent[c]++;
        if (horsComp(pid, v)) alerts++;
      }
    }
    let overCount = 0;
    for (const [pid, c] of Object.entries(counts)) if (c > (effectif[`${d.quart}:${pid}`] ?? 0)) overCount++;
    // Besoin par categorie = effectifs requis des postes sur les lignes ouvertes ce jour.
    const openLines = new Set(openByIso[d.iso] ?? allLigneIds);
    const catRequis: Record<string, number> = compteurCategories();
    // Besoin du Référentiel en opérateurs, par service (repli de l’objectif).
    const refOpService: Record<string, number> = {};
    for (const g of groups[d.wi] ?? []) {
      const aid = g.atelierId ?? "";
      if (!(aid in refOpService)) refOpService[aid] = 0;
      if (openLines.has(g.ligneId))
        for (const p of g.postes) {
          const c = p.categorie ?? "operateur";
          if (c in catRequis) catRequis[c] += p.effectif ?? 0;
          if (c === "operateur") refOpService[aid] += p.effectif ?? 0;
        }
    }
    // Opérateurs : objectif saisi par la production pour chaque service affiché,
    // à défaut le Référentiel ; plusieurs services = somme.
    const objOp = objectifTotal(Object.keys(refOpService), (aid) => objectifOp[`${aid}|${d.iso}`], (aid) => refOpService[aid] ?? 0);
    catRequis.operateur = objOp.valeur;
    const sourceOp = objOp.source;
    // Poste au choix : présents (comptés plus haut) / effectif requis du poste sur
    // le quart du jour, si sa ligne est ouverte.
    const choixPresent = bilanPoste ? counts[bilanPoste] ?? 0 : 0;
    const choixRequis = bilanPoste && openLines.has(posteLigne[bilanPoste] ?? "") ? effectif[`${d.quart}:${bilanPoste}`] ?? 0 : 0;
    return { counts, present, alerts, coupures, aReaffecter, overCount, catPresent, catRequis, sourceOp, choixPresent, choixRequis };
  });


  // ⚠️ Ne jamais ajouter `numero` ici : son ABSENCE indique a l'API que l'appel
  // vient du Planning, qui n'a pas de cases numerotees, et qu'elle doit prendre
  // la premiere place libre (cf. /api/placement/cell).
  // Le quart envoyé est celui du JOUR (il change d'une semaine à l'autre en
  // « Suivre l'équipe »).
  // `lot` (recopie) : jours de la personne écrits par la même opération, que le
  // serveur juge sur la valeur recopiée pour la coupure de 11 h.
  // `horaire` : horaire spécifique saisi après un refus de coupure, enregistré
  // par le serveur avec l'affectation.
  function postCell(pid: string, iso: string, equipe_id: string | null, value: string, forcer = false, lot?: string[], horaire?: HoraireSaisi) {
    return envoyerCase({ personne_id: pid, jour: iso, equipe_id, value, quart: quartParIso[iso], ...(forcer ? { forcer: true } : {}), ...(lot ? { lot } : {}), ...(horaire ? { horaire } : {}) });
  }

  // Refus pour la coupure de 11 h : rouvre la pendule de la case (préremplie
  // avec l'horaire qui aurait été appliqué), ou y affiche le nouveau refus si
  // l'horaire saisi ne convient toujours pas.
  function ouvrirCoupure(o: { pid: string; iso: string; eq: string | null; value: string; depuis: { pid: string; iso: string } | null }, detail: DetailCoupure, message: string, horaire?: HoraireSaisi) {
    const p = detail.periode;
    const refDebut = p ? hmDe(p.debut) : "";
    const refFin = p ? hmDe(p.fin) : "";
    setAskCoupure({
      ...o,
      detail,
      message,
      debut: horaire ? horaire.debut : refDebut,
      fin: horaire ? horaire.fin : refFin,
      refDebut,
      refFin,
      finTouchee: false,
      erreur: horaire ? message : "",
    });
  }
  // Horaire enregistré avec l'affectation : la pendule de la case le montre
  // (commentaire déjà saisi conservé, comme côté serveur).
  function retenirHoraire(pid: string, iso: string, horaire: HoraireSaisi) {
    const k = excKey(pid, iso);
    setExc((s) => ({ ...s, [k]: { ...s[k], debut: horaire.debut, fin: horaire.fin, motif: s[k]?.motif ?? "" } }));
  }

  // Pré-remplissage des postes fixes d'UNE semaine (bouton dans l'entête, à la
  // manière du « Initialiser » d'Ordonnancement). Place chaque personne à poste
  // fixe sur son poste, au quart de son équipe, sans écraser les cases remplies.
  // La grille garde son état local (useState) et ignore router.refresh() : on
  // recharge la vue au succès pour voir les nouvelles cases.
  async function prefillWeek(monday: string, label: string) {
    if (prefillWk) return;
    if (!confirmerPrefill(label)) return;
    setPrefillWk(monday);
    setSaving("saving");
    const res = await chargerSemaine(monday, label);
    if (res === "charge") {
      window.location.reload();
      return;
    }
    setPrefillWk(null);
    setSaving(res === "rien" ? "saved" : "error");
    setTimeout(() => setSaving("idle"), res === "rien" ? 2000 : 3000);
  }

  async function change(pid: string, iso: string, equipe_id: string | null, value: string, forcer = false, horaire?: HoraireSaisi) {
    const k = key(pid, iso);
    const prev = vals[k] ?? "";
    setVals((s) => ({ ...s, [k]: value }));
    setSaving("saving");
    const r = await postCell(pid, iso, equipe_id, value, forcer, undefined, horaire);
    if (r.ok) {
      setSaving("saved");
      if (horaire) {
        retenirHoraire(pid, iso, horaire);
        setAskCoupure(null);
      }
    } else {
      setVals((s) => ({ ...s, [k]: prev })); // refus serveur : on annule le changement
      if (r.refus) {
        // Meme comportement qu'au Placement : on propose de forcer, en nommant
        // ce qui manque. Sans cette fenetre, le Planning refusait sans rien dire.
        setSaving("idle");
        setAskCoupure(null);
        setAskHab({ pid, iso, eq: equipe_id, value, refus: r.refus, horaire });
        return;
      }
      if (r.detail) {
        // Coupure de 11 h : pendule rouverte (cf. `askCoupure`), jamais un refus muet.
        setSaving("idle");
        ouvrirCoupure({ pid, iso, eq: equipe_id, value, depuis: null }, r.detail, r.message ?? "", horaire);
        return;
      }
      if (horaire) setAskCoupure(null);
      if (r.message) {
        // Refus expliqué (coupure de 11 h…) : on le dit, au lieu d'un « Échec » muet.
        setSaving("idle");
        annoncer(r.message, 9000);
        return;
      }
      setSaving("error");
    }
    setTimeout(() => setSaving("idle"), 1200);
  }

  // Changer de quart (2026-12-16) : même poste, même jour, autre quart, en UNE
  // écriture (`remplacer: true`, cf. /api/placement/cell). La case passe « en
  // <quart> » (grisée) ; refus serveur (cycle, quart fermé, coupure 11 h…) = retour
  // à l'état d'avant + message. Pas de `numero` : 1re place libre sur le quart visé.
  async function changerQuart(pid: string, iso: string, equipe_id: string | null, poste: string, cible: string, libelle: string) {
    const k = key(pid, iso);
    const prevAutre = otherByCell[k];
    const prevPoste = otherPosteByCell[k];
    setVals((s) => ({ ...s, [k]: "" }));
    setOtherByCell((s) => ({ ...s, [k]: cible }));
    setOtherPosteByCell((s) => ({ ...s, [k]: posteTitreAll[poste] ?? posteLabelAll[poste] ?? "" }));
    setSaving("saving");
    const r = await envoyerCase({ personne_id: pid, jour: iso, equipe_id, value: poste, quart: cible, remplacer: true });
    if (r.ok) {
      setSaving("saved");
      annoncer(`${persById.get(pid)?.label ?? "La personne"} passe en ${libelle} le ${jourLong(iso)}, poste gardé.`, 6000);
    } else {
      setVals((s) => ({ ...s, [k]: poste }));
      setOtherByCell((s) => {
        const c = { ...s };
        if (prevAutre) c[k] = prevAutre;
        else delete c[k];
        return c;
      });
      setOtherPosteByCell((s) => {
        const c = { ...s };
        if (prevPoste) c[k] = prevPoste;
        else delete c[k];
        return c;
      });
      setSaving("idle");
      const msg = r.refus
        ? `Changement de quart refusé : habilitation manquante sur ce poste (${r.refus.manquantes.join(", ")}).`
        : r.message
          ? `Changement de quart refusé : ${r.message}`
          : "Changement de quart impossible : rien n'a été enregistré.";
      annoncer(msg, 9000);
      return;
    }
    setTimeout(() => setSaving("idle"), 1200);
  }

  // Glisser-deposer : DEPLACE la valeur d'une case (poste / NT / TP) vers une case
  // VIDE (entre jours et/ou entre personnes). Les absences ne sont pas deplacables
  // (source non draggable) ; on ne lache jamais sur une case occupee (cible refusee
  // cote client, et 409 cote serveur). Un poste deplace sur une autre personne
  // re-verifie ses habilitations -> 428 -> modale de forcage `askMove`.
  async function moveCell(fromPid: string, fromIso: string, toPid: string, toIso: string, forcer = false, horaire?: HoraireSaisi) {
    const fromK = key(fromPid, fromIso);
    const toK = key(toPid, toIso);
    if (fromK === toK) return;
    const value = vals[fromK] ?? "";
    if (!value) return;
    const toPers = persById.get(toPid);
    if (!toPers?.editable) return;
    const prevTo = vals[toK] ?? "";
    setVals((s) => ({ ...s, [toK]: value, [fromK]: "" }));
    setSaving("saving");
    const r = await envoyerDeplacement({
      from: { personne_id: fromPid, jour: fromIso },
      to: { personne_id: toPid, jour: toIso },
      equipe_id: toPers.equipe_id,
      quart: quartParIso[toIso],
      ...(forcer ? { forcer: true } : {}),
      ...(horaire ? { horaire } : {}),
    });
    if (r.ok) {
      setSaving("saved");
      if (horaire) {
        retenirHoraire(toPid, toIso, horaire);
        setAskCoupure(null);
      }
    } else if (r.refus) {
      setVals((s) => ({ ...s, [toK]: prevTo, [fromK]: value })); // annule l'optimiste
      setSaving("idle");
      setAskCoupure(null);
      setAskMove({ fromPid, fromIso, toPid, toIso, value, refus: r.refus, horaire });
      return;
    } else {
      setVals((s) => ({ ...s, [toK]: prevTo, [fromK]: value })); // rollback complet
      if (r.detail) {
        setSaving("idle");
        ouvrirCoupure({ pid: toPid, iso: toIso, eq: toPers.equipe_id, value, depuis: { pid: fromPid, iso: fromIso } }, r.detail, r.message ?? "", horaire);
        return;
      }
      if (horaire) setAskCoupure(null);
      if (r.message) {
        setSaving("idle");
        annoncer(r.message, 9000);
        return;
      }
      setSaving("error");
    }
    setTimeout(() => setSaving("idle"), 1200);
  }

  // Recopie (règles pures et testées : src/lib/planning-recopie.ts, décision du
  // 2026-10-09). Jours cibles depuis le jour `dayIndex` : du lundi au jeudi, la fin
  // de la semaine en cours ; à partir du vendredi, la semaine SUIVANTE affichée
  // (le week-end en cours n'est pas touché). Chaque jour est écrit sur SON quart :
  // en « Suivre l'équipe », un poste qui ne tourne pas ce jour-là est sauté.
  function joursCibles(dayIndex: number) {
    const wk = weekIdx[dayIndex];
    const avantVendredi = dowMon(days[dayIndex].iso) < 4; // 0 = lundi .. 4 = vendredi
    return days
      .filter((_, j) => (avantVendredi ? j > dayIndex && weekIdx[j] === wk : weekIdx[j] === wk + 1))
      .filter((t) => !t.closed);
  }
  // Case cible : bloquée si la personne est sur un autre quart, en TP calculé
  // (sans motif d'absence) ou hors contrat ce jour-là.
  function ciblesDe(pid: string, source: string, jours: Jour[]): CaseCible[] {
    return jours.map((t) => {
      const k = key(pid, t.iso);
      const v = vals[k] ?? "";
      return {
        iso: t.iso,
        valeur: v,
        bloquee: !!otherByCell[k] || (!!tpBlocked[k] && !v.startsWith("m:")) || !!horsEffectif[k],
        horsCycle: estPoste(source) && !postesTournant[t.wi]?.has(source),
      };
    });
  }
  // Écrit un lot de cases (affichage immédiat, puis serveur) ; une case refusée
  // (hors contrat, poste hors cycle…) revient à sa valeur enregistrée. Rend le
  // nombre de refus.
  async function appliquerRecopie(ecritures: { pid: string; equipe: string | null; iso: string; valeur: string }[]): Promise<{ refus: number; coupures: string[] }> {
    if (ecritures.length === 0) return { refus: 0, coupures: [] };
    // Jours écrits par personne et par valeur (coupure de 11 h, cf. postCell).
    const lots = new Map<string, string[]>();
    for (const e of ecritures) (lots.get(`${e.pid}|${e.valeur}`) ?? lots.set(`${e.pid}|${e.valeur}`, []).get(`${e.pid}|${e.valeur}`)!).push(e.iso);
    const avant = ecritures.map((e) => vals[key(e.pid, e.iso)] ?? "");
    setVals((s) => {
      const next = { ...s };
      for (const e of ecritures) next[key(e.pid, e.iso)] = e.valeur;
      return next;
    });
    setSaving("saving");
    // `forcer` : la recopie duplique une affectation DÉJÀ à l'écran, donc déjà
    // acceptée (au besoin en la forçant). Chaque ligne reste tracée, et le rouge
    // se recalcule à l'affichage.
    const resultats = await Promise.all(
      ecritures.map((e) => postCell(e.pid, e.iso, e.equipe, e.valeur, true, estPoste(e.valeur) ? lots.get(`${e.pid}|${e.valeur}`) : undefined)),
    );
    const refus = resultats.filter((r) => !r.ok).length;
    // Refus pour la coupure de 11 h : nommés dans le compte rendu (« Dupont mar. 09/12 »).
    const coupures: string[] = [];
    ecritures.forEach((e, j) => {
      const r = resultats[j];
      if (!r.ok && r.coupure) {
        const d = days.find((x) => x.iso === e.iso);
        coupures.push(`${persById.get(e.pid)?.label ?? "?"} ${d ? `${d.nom} ${d.num}` : e.iso}`);
      }
    });
    if (refus > 0)
      setVals((s) => {
        const next = { ...s };
        ecritures.forEach((e, j) => {
          if (!resultats[j].ok) next[key(e.pid, e.iso)] = avant[j];
        });
        return next;
      });
    setSaving(refus === 0 ? "saved" : "error");
    setTimeout(() => setSaving("idle"), 1200);
    return { refus, coupures };
  }

  // » d'une personne : recopie un poste, un NT ou une absence en écrasant les affectations
  // (postes, NT — confirmation si une est remplacée), jamais une absence ni un
  // TP ; une case vide recopiée vide la suite (postes et NT, après confirmation).
  async function fillWeek(pers: Personne, dayIndex: number) {
    const source = vals[key(pers.id, days[dayIndex].iso)] ?? "";
    const vider = source === "";
    // Absence comprise (2026-11-27) : seulement ici, pas dans le » d'un jour.
    const plan = planRecopie(source, ciblesDe(pers.id, source, joursCibles(dayIndex)), true, true);
    if (plan.ecrire.length === 0) {
      annoncer(compteRendu(0, plan.laissees, plan.horsCycle, 0, vider));
      return;
    }
    if (vider && !window.confirm(`Vider ${plan.ecrire.length} case(s) de ${pers.label} sur la suite ?
Les absences et les temps partiels sont conservés.`)) return;
    const libSource = source === "X" ? "NT" : estAbsence(source) ? (motifs.find((mo) => `m:${mo.id}` === source)?.code ?? "l'absence") : (posteLabel[source] ?? posteLabelAll[source] ?? "le poste");
    if (!vider && plan.remplacees > 0 && !window.confirm(`Recopier ${libSource} sur ${plan.ecrire.length} case(s) de ${pers.label} ?
${plan.remplacees} affectation(s) déjà posée(s) seront remplacée(s). Les absences et les temps partiels sont conservés.`)) return;
    const { refus, coupures } = await appliquerRecopie(plan.ecrire.map((e) => ({ pid: pers.id, equipe: pers.equipe_id, ...e })));
    annoncer(avecCoupures(compteRendu(plan.ecrire.length - refus, plan.laissees, plan.horsCycle, refus - coupures.length, vider, plan.remplacees), coupures), coupures.length ? 12000 : 5000);
  }

  // » d'un jour (en-tête) : recopie ce jour, pour les membres affichés et
  // modifiables de l'ÉQUIPE CHOISIE, sur les jours suivants (même règle que ») —
  // postes et NT seulement, écrase les affectations, jamais une absence ni un TP,
  // jamais de propagation du vide.
  async function fillDay(dayIndex: number) {
    const jours = joursCibles(dayIndex);
    if (jours.length === 0) return;
    const iso = days[dayIndex].iso;
    let laissees = 0;
    let horsCycle = 0;
    let remplacees = 0;
    const ecritures: { pid: string; equipe: string | null; iso: string; valeur: string }[] = [];
    for (const p of membresEquipe) {
      if (!p.editable || otherByCell[key(p.id, iso)]) continue;
      const source = vals[key(p.id, iso)] ?? "";
      if (!estRecopiable(source)) continue;
      const plan = planRecopie(source, ciblesDe(p.id, source, jours), false);
      laissees += plan.laissees;
      horsCycle += plan.horsCycle;
      remplacees += plan.remplacees;
      for (const e of plan.ecrire) ecritures.push({ pid: p.id, equipe: p.equipe_id, ...e });
    }
    const nomEquipe = equipeSelectionneeNom || "choisie";
    const nomJour = `${days[dayIndex].nom} ${days[dayIndex].num}`;
    const jusqua = `${jours[0].nom} ${jours[0].num}${jours.length > 1 ? ` → ${jours[jours.length - 1].nom} ${jours[jours.length - 1].num}` : ""}`;
    if (ecritures.length === 0) {
      annoncer(`Copie du ${nomJour} : rien à remplir. ${compteRendu(0, laissees, horsCycle, 0)}`);
      return;
    }
    if (
      !window.confirm(
        `Copier le ${nomJour} sur ${jusqua} pour l'équipe ${nomEquipe} ?

${ecritures.length} case(s) seront écrites (postes et NT)${remplacees ? `, dont ${remplacees} affectation(s) déjà posée(s) remplacée(s)` : ""}. Les absences et les TP ne sont pas touchés.`,
      )
    )
      return;
    const { refus, coupures } = await appliquerRecopie(ecritures);
    annoncer(avecCoupures(`Copie du ${nomJour} : ${compteRendu(ecritures.length - refus, laissees, horsCycle, refus - coupures.length, false, remplacees)}`, coupures), coupures.length ? 12000 : 5000);
  }

  // » de la pendule : enregistre l'horaire / le commentaire saisis sur ce jour et
  // les recopie sur les jours suivants de la personne (mêmes jours cibles que »).
  // Seulement les jours de même nature : un jour posté vers les jours postés, une
  // Formation vers les Formations. Cases bloquées (autre quart, TP, hors contrat)
  // jamais touchées. Un horaire spécifique déjà saisi est remplacé, après confirmation.
  async function recopierExc(pid: string, iso: string) {
    const dayIndex = days.findIndex((d) => d.iso === iso);
    if (dayIndex < 0 || (!draft.debut && !draft.fin && !draft.motif && !draft.poste)) return;
    const formation = isFormation(vals[key(pid, iso)] ?? "");
    const cibles = joursCibles(dayIndex).filter((t) => {
      const k = key(pid, t.iso);
      const v = vals[k] ?? "";
      if (otherByCell[k] || horsEffectif[k] || (tpBlocked[k] && !v.startsWith("m:"))) return false;
      return formation ? isFormation(v) : isPoste(v);
    });
    if (cibles.length === 0) {
      annoncer(formation ? "Aucune autre Formation à suivre : rien à recopier." : "Aucun autre jour posté à suivre : rien à recopier.");
      return;
    }
    const remplaces = cibles.filter((t) => {
      const e = exc[excKey(pid, t.iso)];
      return e && (e.debut !== draft.debut || e.fin !== draft.fin || e.motif !== draft.motif || (e.poste ?? "") !== draft.poste);
    }).length;
    const posteTxt = draft.poste && posteFormation[draft.poste] ? `→ ${posteFormation[draft.poste].libelle}` : "";
    const txt = [draft.debut || draft.fin ? `${draft.debut || "?"}-${draft.fin || "?"}` : "", draft.motif ? `« ${draft.motif} »` : "", posteTxt].filter(Boolean).join(" ");
    if (
      !window.confirm(
        `Appliquer ${txt} à ${cibles.length} autre(s) jour(s) (${cibles[0].nom} ${cibles[0].num}${cibles.length > 1 ? ` → ${cibles[cibles.length - 1].nom} ${cibles[cibles.length - 1].num}` : ""}) ?` +
          (remplaces ? `\n\n${remplaces} horaire(s) spécifique(s) déjà saisi(s) seront remplacé(s).` : ""),
      )
    )
      return;
    const jours = [iso, ...cibles.map((t) => t.iso)];
    setSaving("saving");
    const res = await fetch("/api/horaire-exception", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op: "save-many", personne_id: pid, jour: iso, jours, debut: draft.debut, fin: draft.fin, motif: draft.motif, poste_id: draft.poste }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      setSaving("idle");
      annoncer(`Recopie de l'horaire refusée : ${j?.error ?? `erreur ${res.status}`}`, 9000);
      return;
    }
    // Poste par jour retenu par le serveur (vide là où le motif n'est pas « Formation sur poste »).
    const reponse = (await res.json().catch(() => null)) as { postes?: Record<string, string | null> } | null;
    setExc((s) => {
      const n = { ...s };
      for (const j of jours) n[excKey(pid, j)] = { debut: draft.debut, fin: draft.fin, motif: draft.motif, poste: reponse?.postes?.[j] ?? "" };
      return n;
    });
    setExcAt(null);
    setSaving("idle");
    annoncer(`Horaire recopié sur ${cibles.length} jour(s)${remplaces ? ` (${remplaces} remplacé(s))` : ""}`);
  }

  // Clavier : Suppr/Retour efface la case selectionnee ; Echap ferme.
  // `change` passe par une référence « dernière version » (mise à jour après
  // chaque rendu) au lieu d'un eslint-disable, qui empêchait le React Compiler de
  // traiter tout le composant. Même comportement : l'écouteur n'est réinstallé
  // qu'au changement de sélection.
  const effacerCaseRef = useRef<(pid: string, iso: string, equipeId: string | null) => void>(() => {});
  useLayoutEffect(() => {
    effacerCaseRef.current = (pid, iso, equipeId) => { change(pid, iso, equipeId, ""); };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "Escape") { setPick(null); setSelected(null); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && selected) {
        const [pid, iso] = selected.split(":");
        const p = persById.get(pid);
        if (p && p.editable) {
          e.preventDefault();
          effacerCaseRef.current(pid, iso, p.equipe_id);
        }
        setPick(null); // referme le panneau d'affectation des l'appui sur Suppr
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selected, persById]);

  const isToday = (d: Jour) => d.iso === todayIso;
  // En-tetes figes : les lignes d'indicateurs (Besoin..Alertes) restent collees sous
  // les en-tetes de jours quand on descend. Offsets cumulables (a recalibrer si besoin).
  // « Suivre l'équipe » : une bande de quart par semaine coiffe l'en-tête (alignée
  // sur les colonnes de la semaine) ; les lignes figées en dessous descendent d'autant.
  const avecBandeQuart = weekBlocks.some((w) => !!w.quart);
  const BANDE_H = avecBandeQuart ? 34 : 0;
  const HEAD_H = 60 + BANDE_H; // hauteur des lignes d'en-tete (bande de quart + semaine + jours)
  const IND_H = 21; // hauteur d'une ligne d'indicateur
  const STICK_TOP = (rowIdx: number) => HEAD_H + rowIdx * IND_H;
  const indCellStyle = (rowIdx: number, bg: string): React.CSSProperties => ({
    position: "sticky",
    top: STICK_TOP(rowIdx),
    zIndex: 14,
    background: bg,
  });
  const indLeftStyle = (rowIdx: number, bg: string): React.CSSProperties => ({
    position: "sticky",
    left: 0,
    top: STICK_TOP(rowIdx),
    zIndex: 16,
    background: bg,
    fontWeight: 600,
    padding: "1px 8px",
  });

  // Colonne noms adaptative (px), partagee par les 2 tables -> colonnes alignees.
  // Largeur calee sur le nom le plus long (noms complets, jamais tronques).
  const nameW = Math.min(480, Math.max(160, personnes.reduce((m, p) => Math.max(m, p.label.length), 0) * 8 + 46));
  const Cols = () => (
    <colgroup>
      <col style={{ width: nameW }} />
      {days.map((d) => <col key={d.iso} />)}
    </colgroup>
  );
  // margin 0 : la règle globale `table { margin-top: 8px }` laissait un blanc au-dessus de la
  // bande de quart et du premier nom (2026-12-11, gain de hauteur).
  const tStyle: React.CSSProperties = { borderCollapse: "collapse", width: "100%", tableLayout: "fixed", margin: 0 };

  // Données de référence des lignes (perf, 2026-09-28) : un seul objet, recréé
  // seulement si l'une d'elles change (jamais pendant la saisie).
  const ctx = useMemo<ContexteGrille>(
    () => ({
      matrice, niveauMin, effectif, habPoste, habComp, habPers, motifColor, motifTexte, motifs,
      tpBlocked, horsEffectif, otherByCell, otherPosteByCell, quartLabel, horaireStd, horaireApresNuit, horaireCase, coupure,
      formationMotifId, motifFP, postesFormation, posteFormation, posteLabel, posteLabelAll, posteTitreAll,
    }),
    [matrice, niveauMin, effectif, habPoste, habComp, habPers, motifColor, motifTexte, motifs,
     tpBlocked, horsEffectif, otherByCell, otherPosteByCell, quartLabel, horaireStd, horaireApresNuit, horaireCase, coupure,
     formationMotifId, motifFP, postesFormation, posteFormation, posteLabel, posteLabelAll, posteTitreAll],
  );

  // Gestionnaires passés aux lignes (`actionsLigne` — `actions` est déjà la prop
  // des boutons du bandeau) : objet d'IDENTITÉ constante (sinon toutes les
  // lignes se redessinent à chaque rendu). Motif « dernière version », comme au
  // Personnel : chaque action appelle l'implémentation du dernier rendu, qui voit
  // donc toujours l'état courant (sélection, panneau, glisser en cours…).
  const implRef = useRef<ActionsPlanning | null>(null);
  useLayoutEffect(() => {
    implRef.current = {
      survol: (k) => setOverKey(k),
      quitterSurvol: (k) => setOverKey((o) => (o === k ? null : o)),
      deposer: (fromData, toPid, toIso) => {
        const from = fromData || dragKey;
        setOverKey(null);
        setDragKey(null);
        if (from) {
          const [fp, fi] = from.split(":");
          if (fp && fi) moveCell(fp, fi, toPid, toIso);
        }
      },
      demarrerGlisser: (k) => setDragKey(k),
      finGlisser: () => {
        setDragKey(null);
        setOverKey(null);
      },
      clicCase: (pers, iso, r) => {
        setSelected(key(pers.id, iso));
        if (pick && pick.pid === pers.id && pick.iso === iso) {
          setPick(null);
          return;
        }
        setShowAllPostes(false); // chaque ouverture repart sur « compétents »
        setPick({ pid: pers.id, iso, eq: pers.equipe_id, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      },
      recopier: (pers, dayIndex) => fillWeek(pers, dayIndex),
      ouvrirHoraire: (pid, iso) => openExc(pid, iso),
      fermerHoraire: () => setExcAt(null),
      majBrouillon: (patch) => setDraft((d) => ({ ...d, ...patch })),
      enregistrerHoraire: (pid, iso) => saveExc(pid, iso),
      effacerHoraire: (pid, iso) => clearExc(pid, iso),
      recopierHoraire: (pid, iso) => recopierExc(pid, iso),
    };
  });
  const [actionsLigne] = useState<ActionsPlanning>(() => ({
    survol: (k) => implRef.current?.survol(k),
    quitterSurvol: (k) => implRef.current?.quitterSurvol(k),
    deposer: (from, toPid, toIso) => implRef.current?.deposer(from, toPid, toIso),
    demarrerGlisser: (k) => implRef.current?.demarrerGlisser(k),
    finGlisser: () => implRef.current?.finGlisser(),
    clicCase: (pers, iso, r) => implRef.current?.clicCase(pers, iso, r),
    recopier: (pers, dayIndex) => implRef.current?.recopier(pers, dayIndex),
    ouvrirHoraire: (pid, iso) => implRef.current?.ouvrirHoraire(pid, iso),
    fermerHoraire: () => implRef.current?.fermerHoraire(),
    majBrouillon: (patch) => implRef.current?.majBrouillon(patch),
    enregistrerHoraire: (pid, iso) => implRef.current?.enregistrerHoraire(pid, iso),
    effacerHoraire: (pid, iso) => implRef.current?.effacerHoraire(pid, iso),
    recopierHoraire: (pid, iso) => implRef.current?.recopierHoraire(pid, iso),
  }));

  // Pendule de la coupure : phrases du refus, verdict de l'horaire saisi (règles
  // pures de src/lib/coupure.ts, mêmes que le serveur, qui revérifie).
  const nomCoupure = askCoupure ? persById.get(askCoupure.pid)?.label ?? "Cette personne" : "";
  const periodeRefusee = askCoupure ? askCoupure.detail.periode : null;
  const phrasesCoupure: string[] = !askCoupure
    ? []
    : periodeRefusee
      ? askCoupure.detail.defauts.map((d) => phraseCoupure(nomCoupure, periodeRefusee, d, askCoupure.detail.voisins))
      : [askCoupure.message];
  const verdictCoupure = verdictHoraireCoupure(askCoupure, nomCoupure);
  const majCoupure = (patch: Partial<HoraireSaisi> & { finTouchee?: boolean }) => setAskCoupure((a) => (a ? { ...a, ...patch, erreur: "" } : a));
  async function validerCoupure() {
    const a = askCoupure;
    if (!a || !verdictHoraireCoupure(a, nomCoupure).ok) return;
    const horaire = { debut: a.debut, fin: a.fin };
    setCoupureEnvoi(true);
    if (a.depuis) await moveCell(a.depuis.pid, a.depuis.iso, a.pid, a.iso, false, horaire);
    else await change(a.pid, a.iso, a.eq, a.value, false, horaire);
    setCoupureEnvoi(false);
  }

  return (
    <>
      {/* Ligne « recherche + actions » (entre les filtres et la grille).
          2026-09-10 : la recherche est CENTRÉE sur la largeur utile ; les 4
          boutons (TV, Horaires, Absences, Conducteurs) sont posés en HORIZONTAL
          à sa DROITE, sortis de la colonne du bandeau. `position: relative` +
          actions en position absolue à droite pour que la recherche reste
          centrée quel que soit le nombre de boutons. */}
      <div style={{ margin: "2px 0 6px", position: "relative", display: "flex", justifyContent: "center", alignItems: "center", minHeight: 34 }}>
        {gauche && <div style={{ position: "absolute", left: 0, top: "50%", transform: "translateY(-50%)" }}>{gauche}</div>}
        <span style={{ position: "relative", display: "inline-block", width: "100%", maxWidth: 320 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="🔍 Rechercher un nom…"
            style={{ width: "100%", padding: "6px 26px 6px 12px", borderRadius: 999, border: "1px solid var(--border)", fontSize: 13 }}
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} title="Effacer" style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", width: "auto", margin: 0, padding: 0, border: "none", background: "transparent", cursor: "pointer", color: "var(--muted)", fontSize: 13 }}>✕</button>
          )}
        </span>
        {actions && (
          <div style={{ position: "absolute", right: 0, top: "50%", transform: "translateY(-50%)", display: "flex", alignItems: "center", gap: 6 }}>
            {actions}
          </div>
        )}
      </div>

      {/* Tableau 1 : en-tetes (dates) + bilan/alertes retractable (fixe) */}
      <div className="card" style={{ overflowX: "hidden", overflowY: "auto", scrollbarGutter: "stable", position: "relative", padding: "0 12px" }}>
        {/* État d'enregistrement. ⚠️ z-index + fond : sans eux, ce repère (et
            tout refus expliqué qui s'y affichait) restait CACHÉ sous les en-têtes
            figés de la grille (position sticky, z-index 20 à 25) — d'où des refus
            « silencieux », coupure de 11 h comprise (corrigé le 2026-12-10). */}
        {saving !== "idle" && (
          <div style={{ position: "absolute", top: 4, right: 12, zIndex: 30, background: "#fff", borderRadius: 6, padding: "2px 8px", boxShadow: "0 1px 4px rgba(0,0,0,0.12)", fontSize: 12, fontWeight: 600, color: saving === "error" ? "var(--danger)" : saving === "saved" ? "var(--ok)" : "var(--muted)" }}>
            {saving === "saving" ? "Enregistrement..." : saving === "saved" ? "Enregistré" : "Échec"}
          </div>
        )}

      <table ref={headTableRef} className="matrix" style={tStyle} onMouseOver={onCellOver} onMouseLeave={onCellLeave}>
        <Cols />
        <thead>
          {avecBandeQuart && (
            <tr>
              <th style={{ position: "sticky", left: 0, top: 0, zIndex: 25, background: "#fff", height: BANDE_H, padding: 0 }} />
              {weekBlocks.map((w, i) => {
                const c = w.quart?.couleur || "#e5e7eb";
                return (
                  <th
                    key={i}
                    colSpan={w.span}
                    title={`Quart affiché en semaine ${w.num}`}
                    style={{
                      position: "sticky",
                      top: 0,
                      zIndex: 20,
                      height: BANDE_H,
                      padding: "0 8px",
                      borderLeft: "3px solid #94a3b8",
                      background: c,
                      color: texteSurCouleur(c),
                      textAlign: "center",
                      fontSize: 17,
                      fontWeight: 800,
                      letterSpacing: 0.6,
                      textTransform: "uppercase",
                    }}
                  >
                    {w.quart?.libelle ?? ""}
                  </th>
                );
              })}
            </tr>
          )}
          <tr>
            <th style={{ position: "sticky", left: 0, top: BANDE_H, zIndex: 25, background: "#fff", textAlign: "center", padding: "2px 6px" }} rowSpan={2}>
              <button
                type="button"
                onClick={toggleInd}
                title={showInd ? "Masquer le bilan & alertes" : "Afficher le bilan & alertes"}
                style={{ width: "auto", margin: 0, padding: "5px 14px", fontSize: 14, fontWeight: 700, lineHeight: 1.4, border: "1px solid #e11d48", borderRadius: 6, background: "#e11d48", color: "#fff", cursor: "pointer" }}
              >
                {showInd ? "− Bilan" : "+ Bilan"}
              </button>
            </th>
            {weekBlocks.map((w, i) => (
              <th
                key={i}
                colSpan={w.span}
                style={{
                  textAlign: "center",
                  padding: "2px 8px",
                  position: "sticky",
                  top: BANDE_H,
                  zIndex: 20,
                  borderLeft: "3px solid #94a3b8",
                  background: w.isCurrent ? "#dbeafe" : "#f8fafc",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: w.isCurrent ? 700 : undefined }}>
                  {w.year} · Semaine {w.num}
                  {w.isCurrent && <span className="muted" style={{ fontWeight: 400 }}>(en cours)</span>}
                  {canPrefill && w.initialisee && (
                    <span
                      className="muted"
                      title="Semaine déjà initialisée (TP + pré-affectation) : elle ne peut l'être qu'une fois. Placez à la main les personnes restantes."
                      style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px", fontSize: 12, fontWeight: 600, lineHeight: 1.2, border: "1px dashed var(--border)", borderRadius: 6, background: "#f1f5f9", cursor: "default" }}
                    >
                      <FillIcon size={14} /> Semaine initialisée
                    </span>
                  )}
                  {canPrefill && !w.initialisee && (
                    <button
                      type="button"
                      onClick={() => prefillWeek(w.monday, `S${w.num}`)}
                      disabled={prefillWk === w.monday}
                      title="Charger cette semaine : poser les TP (déplaçables ensuite) puis pré-remplir les postes fixes, sans écraser les cases remplies"
                      style={{ display: "inline-flex", alignItems: "center", gap: 4, width: "auto", margin: 0, padding: "2px 8px", fontSize: 12, fontWeight: 600, lineHeight: 1.2, border: "1px solid var(--border)", borderRadius: 6, background: "#fff", color: "var(--text)", cursor: prefillWk === w.monday ? "default" : "pointer", opacity: prefillWk === w.monday ? 0.6 : 1 }}
                    >
                      <FillIcon size={14} /> {prefillWk === w.monday ? "…" : "TP + pré-affectation"}
                    </button>
                  )}
                </span>
              </th>
            ))}
          </tr>
          <tr>
            {days.map((d) => (
              <th key={d.iso} style={{ textAlign: "center", padding: "2px 2px", position: "sticky", top: BANDE_H + 26, zIndex: 20, ...sep(d), borderBottom: "2px solid #94a3b8", background: d.closed ? "#f1f5f9" : d.ferme ? FOND_FERME : isToday(d) ? "#dbeafe" : "#fff", color: d.closed ? "#94a3b8" : undefined }} title={d.ferme ? "Quart fermé par l'ordo ce jour-là" : undefined}>
                {d.nom.slice(0, 2)}
                <br />
                <span className="muted" style={{ fontWeight: 400 }}>{d.num}</span>
                {d.ferme && (perDay[days.indexOf(d)]?.aReaffecter ?? 0) > 0 && (
                  <button
                    type="button"
                    className={`alert-pill ferme noprint${highlight?.iso === d.iso && highlight.type === "ferme" ? " active" : ""}`}
                    onClick={() => toggleHi(d.iso, "ferme")}
                    title={`Quart fermé par l'ordo : ${perDay[days.indexOf(d)].aReaffecter} à réaffecter — cliquer pour surligner`}
                    style={{ verticalAlign: "middle", padding: "0 5px", lineHeight: 1.3, fontSize: 10 }}
                  >
                    ⛔ {perDay[days.indexOf(d)].aReaffecter}
                  </button>
                )}
                {/* En ligne avec la date : l'en-tête garde sa hauteur (HEAD_H). */}
                {!d.closed && !d.ferme && peutCopierJour && (
                  <button
                    type="button"
                    className="noprint"
                    onClick={() => void fillDay(days.indexOf(d))}
                    title={`Équipe ${equipeSelectionneeNom} : ${dowMon(d.iso) < 4 ? "copier ce jour sur les jours suivants de la semaine" : "copier ce jour sur la semaine suivante"} (postes et NT, remplace les affectations, garde absences et TP)`}
                    aria-label="Copier ce jour sur les jours suivants"
                    style={{ display: "inline-block", verticalAlign: "middle", margin: "0 0 0 2px", width: 14, height: 13, padding: 0, lineHeight: "11px", fontSize: 10, fontWeight: 700, color: "#4f46e5", background: "#eef2ff", border: "1px solid #c7d2fe", borderRadius: 3, cursor: "pointer" }}
                  >
                    &raquo;
                  </button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {showInd && (
          <>
          {/* Bilans par categorie : presents / requis par jour (quart affiche) */}
          {CAT_BILANS.map((cat, j) => {
            const rowIdx = j;
            return (
              <tr key={cat.key}>
                <td style={{ ...indLeftStyle(rowIdx, "#f8fafc"), whiteSpace: "nowrap", fontWeight: 400 }}>{cat.label}</td>
                {days.map((d, i) => {
                  const pres = perDay[i].catPresent[cat.key] ?? 0;
                  const req = perDay[i].catRequis[cat.key] ?? 0;
                  const manque = req > 0 && pres < req;
                  const bg = manque ? "#fee2e2" : isToday(d) ? "#eef2ff" : "#f8fafc";
                  return (
                    <td
                      key={d.iso}
                      style={{ ...indCellStyle(rowIdx, bg), textAlign: "center", fontWeight: 700, padding: "1px 4px", color: manque ? "#7f1d1d" : "var(--text)", ...sep(d) }}
                      title={cat.key === "operateur" ? `${cat.label} : ${pres} présents / ${req} — ${LIBELLE_SOURCE[perDay[i].sourceOp]}` : `${cat.label} : ${pres} présents / ${req} requis`}
                    >
                      {pres}
                      <span style={{ fontWeight: cat.key === "operateur" && perDay[i].sourceOp !== "referentiel" ? 700 : 400, fontSize: 11, opacity: 0.7 }}>/{req}</span>
                    </td>
                  );
                })}
              </tr>
            );
          })}

          {/* Poste au choix (menu déroulant), même lecture que les catégories. */}
          <tr>
            <td style={{ ...indLeftStyle(RANG_CHOIX, "#f8fafc"), whiteSpace: "nowrap", fontWeight: 400, padding: "0 4px" }}>
              <select
                id="bilan-poste"
                value={posteLigne[bilanPoste] !== undefined ? bilanPoste : ""}
                onChange={(e) => choisirBilanPoste(e.target.value)}
                title="Poste compté sur cette ligne du bilan (présents / requis)"
                aria-label="Poste compté sur cette ligne du bilan"
                style={{ height: 19, padding: "0 2px", margin: 0, fontSize: 11, maxWidth: "100%", width: "100%" }}
              >
                <option value="">Poste au choix…</option>
                {optionsBilanPoste.map((l) => (
                  <optgroup key={l.ligneNom} label={l.ligneNom}>
                    {l.postes.map((p) => (
                      <option key={p.id} value={p.id}>{p.nom}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </td>
            {days.map((d, i) => {
              const actif = posteLigne[bilanPoste] !== undefined;
              const pres = perDay[i].choixPresent;
              const req = perDay[i].choixRequis;
              const manque = actif && req > 0 && pres < req;
              const bg = manque ? "#fee2e2" : isToday(d) ? "#eef2ff" : "#f8fafc";
              return (
                <td
                  key={d.iso}
                  style={{ ...indCellStyle(RANG_CHOIX, bg), textAlign: "center", fontWeight: 700, padding: "1px 4px", color: manque ? "#7f1d1d" : "var(--text)", ...sep(d) }}
                  title={actif ? `${posteLabel[bilanPoste]} : ${pres} présents / ${req} requis` : "Choisissez un poste dans la liste"}
                >
                  {actif ? (
                    <>
                      {pres}
                      <span style={{ fontWeight: 400, fontSize: 11, opacity: 0.7 }}>/{req}</span>
                    </>
                  ) : (
                    <span className="muted">·</span>
                  )}
                </td>
              );
            })}
          </tr>

          {/* Ligne d'alertes : puces cliquables (hors-competence / sur-effectif) */}
          <tr>
            <td style={indLeftStyle(RANG_ALERTES, "#f8fafc")}>Alertes</td>
            {days.map((d, i) => {
              const hc = perDay[i].alerts;
              const ov = perDay[i].overCount;
              const cp = perDay[i].coupures;
              const fe = perDay[i].aReaffecter;
              const feOn = highlight?.iso === d.iso && highlight.type === "ferme";
              const cpOn = highlight?.iso === d.iso && highlight.type === "coupure";
              const hcOn = highlight?.iso === d.iso && highlight.type === "hc";
              const ovOn = highlight?.iso === d.iso && highlight.type === "over";
              return (
                <td key={d.iso} style={{ ...indCellStyle(RANG_ALERTES, isToday(d) ? "#eef2ff" : "#f8fafc"), textAlign: "center", padding: "2px 2px", ...sep(d) }}>
                  {hc > 0 && (
                    <button
                      type="button"
                      className={`alert-pill hc${hcOn ? " active" : ""}`}
                      onClick={() => toggleHi(d.iso, "hc")}
                      title="Hors compétence — cliquer pour surligner"
                    >
                      {hc}
                    </button>
                  )}
                  {ov > 0 && (
                    <button
                      type="button"
                      className={`alert-pill over${ovOn ? " active" : ""}`}
                      onClick={() => toggleHi(d.iso, "over")}
                      title="Postes en sur-effectif — cliquer pour surligner"
                    >
                      {ov}
                    </button>
                  )}
                  {cp > 0 && (
                    <button
                      type="button"
                      className={`alert-pill coupure${cpOn ? " active" : ""}`}
                      onClick={() => toggleHi(d.iso, "coupure")}
                      title="Coupure de 11 h non respectée — cliquer pour surligner"
                    >
                      {cp}
                    </button>
                  )}
                  {fe > 0 && (
                    <button
                      type="button"
                      className={`alert-pill ferme${feOn ? " active" : ""}`}
                      onClick={() => toggleHi(d.iso, "ferme")}
                      title="Quart fermé par l'ordo : personnes à réaffecter — cliquer pour surligner"
                    >
                      ⛔ {fe} à réaffecter
                    </button>
                  )}
                  {hc === 0 && ov === 0 && cp === 0 && fe === 0 && <span className="muted">·</span>}
                </td>
              );
            })}
          </tr>
          </>
          )}
        </tbody>
      </table>
      </div>

      {/* Tableau 2 : noms (defile, remplit le reste de la fenetre) */}
      <div ref={gridScrollRef} className="card" style={{ marginTop: 8, overflowX: "hidden", overflowY: "auto", scrollbarGutter: "stable", flex: 1, minHeight: 0, padding: "0 12px" }}>
      <table ref={bodyTableRef} className="matrix planning-cross" style={tStyle} onMouseOver={onCellOver} onMouseLeave={onCellLeave}>
        <Cols />
        <tbody>
          {shown.map((pers, rowIndex) => (
            <LignePlanning
              key={pers.id}
              pers={pers}
              days={days}
              fusion={rowIndex === 0 ? shown.length : 0}
              valsSig={days.map((d) => vals[key(pers.id, d.iso)] ?? "").join("|")}
              overSig={days
                .map((d, i) => {
                  const v = vals[key(pers.id, d.iso)] ?? "";
                  const n = isPoste(v) ? perDay[i].counts[v] ?? 0 : 0;
                  return isPoste(v) && n > (effectif[`${d.quart}:${v}`] ?? 0) ? String(n) : "";
                })
                .join("|")}
              selIso={isoDeLaLigne(selected, pers.id)}
              overIso={isoDeLaLigne(overKey, pers.id)}
              excAtIso={isoDeLaLigne(excAt, pers.id)}
              draft={isoDeLaLigne(excAt, pers.id) ? draft : null}
              highlight={highlight}
              exc={exc}
              todayIso={todayIso}
              ctx={ctx}
              actions={actionsLigne}
            />
          ))}
          {shown.length === 0 && (
            <tr>
              <td colSpan={days.length + 1} className="muted">
                {personnes.length === 0
                  ? "Aucune personne."
                  : search.trim()
                    ? "Aucun résultat pour cette recherche."
                    : "Aucune personne dans le filtre courant (bascule sur « Toutes » ou une autre équipe, ou tape un nom)."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>

      <LegendePlanning />

      {/* Habilitation manquante : confirmer ou renoncer. Meme geste qu'au Placement —
          sans cette fenetre, le Planning refusait le placement sans rien expliquer. */}
      {askHab && (
        <ModaleDeplacable onClose={() => setAskHab(null)} largeur={440} zIndex={90}>
            <h2 className="mdd-drag" style={{ margin: "0 0 8px", fontSize: 18, color: "#b91c1c", cursor: "grab" }}>
              ⚠ {askHab.refus.manquantes.length ? "Habilitation manquante" : "À vérifier avec les RH"}
            </h2>
            <p style={{ margin: "0 0 6px", fontSize: 14 }}>
              <strong>{persById.get(askHab.pid)?.label ?? ""}</strong>
              {askHab.refus.manquantes.length ? " n'est pas habilité(e) pour le poste " : " — poste "}
              <strong>{posteLabel[askHab.value] ?? posteLabelAll[askHab.value] ?? "?"}</strong>.
            </p>
            {askHab.refus.manquantes.length > 0 && (
              <p style={{ margin: "0 0 14px", fontSize: 14 }}>
                Manque : <strong style={{ color: "#b91c1c" }}>{askHab.refus.manquantes.join(", ")}</strong>
              </p>
            )}
            {askHab.refus.alertes.map((a, i) => (
              <p key={i} style={{ margin: "0 0 10px", fontSize: 14 }}>{a}</p>
            ))}
            <p className="muted" style={{ margin: "0 0 14px", fontSize: 12 }}>
              {askHab.refus.manquantes.length
                ? "Un placement forcé est tracé (auteur et date) et s'affiche en rouge tant que l'habilitation n'est pas régularisée."
                : "Le placement reste possible : confirmez si vous avez vérifié auprès des RH."}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn-sm btn-ghost" onClick={() => setAskHab(null)}>
                Non
              </button>
              <button
                type="button"
                className="btn-sm"
                style={{ background: "#dc2626", color: "#fff", border: "1px solid #dc2626", fontWeight: 700 }}
                onClick={() => {
                  const a = askHab;
                  setAskHab(null);
                  change(a.pid, a.iso, a.eq, a.value, true, a.horaire);
                }}
              >
                Oui, je force
              </button>
            </div>
        </ModaleDeplacable>
      )}

      {/* Deplacement (glisser-deposer) vers une personne non habilitee : meme geste
          de forcage que la saisie, mais sur le DEPLACEMENT. */}
      {askMove && (
        <ModaleDeplacable onClose={() => setAskMove(null)} largeur={440} zIndex={90}>
            <h2 className="mdd-drag" style={{ margin: "0 0 8px", fontSize: 18, color: "#b91c1c", cursor: "grab" }}>
              ⚠ {askMove.refus.manquantes.length ? "Habilitation manquante" : "À vérifier avec les RH"}
            </h2>
            <p style={{ margin: "0 0 6px", fontSize: 14 }}>
              <strong>{persById.get(askMove.toPid)?.label ?? ""}</strong>
              {askMove.refus.manquantes.length ? " n'est pas habilité(e) pour le poste " : " — poste "}
              <strong>{posteLabel[askMove.value] ?? posteLabelAll[askMove.value] ?? "?"}</strong>.
            </p>
            {askMove.refus.manquantes.length > 0 && (
              <p style={{ margin: "0 0 14px", fontSize: 14 }}>
                Manque : <strong style={{ color: "#b91c1c" }}>{askMove.refus.manquantes.join(", ")}</strong>
              </p>
            )}
            {askMove.refus.alertes.map((a, i) => (
              <p key={i} style={{ margin: "0 0 10px", fontSize: 14 }}>{a}</p>
            ))}
            <p className="muted" style={{ margin: "0 0 14px", fontSize: 12 }}>
              {askMove.refus.manquantes.length
                ? "Un placement forcé est tracé (auteur et date) et s'affiche en rouge tant que l'habilitation n'est pas régularisée."
                : "Le placement reste possible : confirmez si vous avez vérifié auprès des RH."}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn-sm btn-ghost" onClick={() => setAskMove(null)}>
                Non
              </button>
              <button
                type="button"
                className="btn-sm"
                style={{ background: "#dc2626", color: "#fff", border: "1px solid #dc2626", fontWeight: 700 }}
                onClick={() => {
                  const a = askMove;
                  setAskMove(null);
                  moveCell(a.fromPid, a.fromIso, a.toPid, a.toIso, true, a.horaire);
                }}
              >
                Oui, je force
              </button>
            </div>
        </ModaleDeplacable>
      )}

      {/* Compte rendu (recopie) et refus expliqués : bandeau FIXE en bas, au-dessus
          de tout — jamais sous les en-têtes figés de la grille. Clic = fermer. */}
      {recopieTxt && (
        <div
          role="status"
          onClick={() => setRecopieTxt("")}
          title="Cliquer pour fermer"
          style={{ position: "fixed", left: "50%", bottom: 20, transform: "translateX(-50%)", zIndex: 120, maxWidth: "min(760px, calc(100vw - 32px))", padding: "10px 16px", borderRadius: 8, background: "#1e293b", color: "#fff", fontSize: 13, lineHeight: 1.4, boxShadow: "0 6px 20px rgba(0,0,0,0.25)", cursor: "pointer" }}
        >
          {recopieTxt}
        </div>
      )}

      {/* Coupure de 11 h : refus expliqué + pendule de la case visée, préremplie
          avec l'horaire qui aurait été appliqué et contrôlée à la frappe. Valider
          = horaire enregistré PUIS affectation posée (une seule requête) ;
          Annuler = rien n'est écrit. */}
      {askCoupure && (
        <ModaleDeplacable onClose={() => setAskCoupure(null)} largeur={500} zIndex={95}>
          <h2 className="mdd-drag" style={{ margin: "0 0 8px", fontSize: 18, color: "#c2410c", cursor: "grab" }}>
            🕐 Coupure de 11 h non respectée
          </h2>
          {phrasesCoupure.map((t, i) => (
            <p key={i} style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 600 }}>{t}</p>
          ))}
          <p className="muted" style={{ margin: "0 0 12px", fontSize: 12 }}>
            {askCoupure.depuis ? "Déplacement" : "Affectation"} sur <strong>{posteLabel[askCoupure.value] ?? posteLabelAll[askCoupure.value] ?? "?"}</strong> le {jourLong(askCoupure.iso)}.
            Saisissez un horaire spécifique qui respecte les 11 h : il sera enregistré, puis l&apos;affectation posée. Annuler n&apos;écrit rien.
          </p>
          <div style={{ display: "flex", gap: 10, marginBottom: 8 }}>
            <label style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2, fontSize: 12, color: "var(--muted)" }}>
              Début
              <input type="time" value={askCoupure.debut} onChange={(ev) => majCoupure(patchDebut(ev.target.value, askCoupure.finTouchee, askCoupure.refDebut, askCoupure.refFin))} style={{ fontSize: 14, padding: "4px 6px" }} />
            </label>
            <label style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2, fontSize: 12, color: "var(--muted)" }}>
              Fin
              <input type="time" value={askCoupure.fin} onChange={(ev) => majCoupure({ fin: ev.target.value, finTouchee: true })} style={{ fontSize: 14, padding: "4px 6px" }} />
            </label>
          </div>
          <p style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 600, color: verdictCoupure.ok ? "var(--ok)" : "#b91c1c" }}>
            {verdictCoupure.texte}
          </p>
          {askCoupure.erreur !== "" && (
            <p style={{ margin: "0 0 10px", fontSize: 12, color: "#b91c1c" }}>{askCoupure.erreur}</p>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button type="button" className="btn-sm btn-ghost" style={{ margin: 0 }} onClick={() => setAskCoupure(null)}>
              Annuler
            </button>
            <button
              type="button"
              className="btn-sm"
              style={{ margin: 0, fontWeight: 700, opacity: verdictCoupure.ok && !coupureEnvoi ? 1 : 0.5 }}
              disabled={!verdictCoupure.ok || coupureEnvoi}
              onClick={() => void validerCoupure()}
            >
              {coupureEnvoi ? "Enregistrement…" : "Enregistrer l'horaire et affecter"}
            </button>
          </div>
        </ModaleDeplacable>
      )}

      {/* Panneau d'affectation (rendu une seule fois, position fixe -> pas de clipping). */}
      {pick && (() => {
        const cur = vals[key(pick.pid, pick.iso)] ?? "";
        // Panneau = TOUTE l'usine (indépendant du filtre atelier) : lignes ouvertes
        // tous ateliers ce jour-là.
        const oset = new Set(openAllByIso[pick.iso] ?? pickAllLigneIds);
        // Postes du quart de la semaine de la case (il change en « Suivre l'équipe »).
        const pwi = days.find((d) => d.iso === pick.iso)?.wi ?? 0;
        const og = (pickSource[pwi] ?? []).filter((g) => oset.has(g.ligneId));
        // Comptage global (postes competents / total) pour afficher la bascule.
        // On garde toujours le poste actuellement occupe visible, meme s'il ne
        // passe pas le filtre : sinon on ne pourrait plus le distinguer.
        const totalPostes = og.reduce((n, g) => n + g.postes.length, 0);
        const totalOK = og.reduce(
          (n, g) => n + g.postes.filter((po) => compPoste(pick.pid, po) === "ok").length,
          0,
        );
        const forceAll = !showAllPostes && totalPostes > 0 && totalOK === 0;
        const effShowAll = showAllPostes || forceAll;
        const ogVisible: Group[] = og
          .map((g) => ({
            ...g,
            postes: g.postes.filter(
              (po) => effShowAll || cur === po.id || compPoste(pick.pid, po) === "ok",
            ),
          }))
          .filter((g) => g.postes.length > 0);
        const ats: { nom: string; gs: Group[] }[] = [];
        for (const g of ogVisible) {
          const nom = g.atelierNom ?? "";
          let a = ats.find((x) => x.nom === nom);
          if (!a) { a = { nom, gs: [] }; ats.push(a); }
          a.gs.push(g);
        }
        const editable = !!persById.get(pick.pid)?.editable;
        const choose = (value: string) => {
          const pid = pick.pid, iso = pick.iso;
          if (editable) change(pid, iso, pick.eq, value);
          setPick(null);
          // Formation : ouvrir la pendule pour saisir le sujet (commentaire) / les horaires.
          if (editable && isFormation(value)) openExc(pid, iso);
        };
        const curClosed = isPoste(cur) && !oset.has(pickPosteLigne[cur] ?? "");
        // Changer de quart (2026-12-16) : seulement pour un poste déjà posé.
        const quartCase = quartParIso[pick.iso];
        const optQuarts = editable && isPoste(cur) && changementQuart.quartsChoix.length > 1 ? optionsQuart(changementQuart, cur, pick.iso, quartCase) : [];
        const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
        const vh = typeof window !== "undefined" ? window.innerHeight : 800;
        // Le panneau s'ancre sur la case, mais il doit tenir EN ENTIER dans la
        // fenetre. Sans filtre atelier il est large (tous les ateliers cote a
        // cote) : ancre sur une case du milieu, il n'avait qu'une demi-fenetre et
        // debordait. On mesure la place de chaque cote et, si aucun n'est assez
        // large, on l'etale sur toute la fenetre plutot que de le rogner.
        const MARGE = 8;
        const LARGE = 720; // largeur en dessous de laquelle le panneau est a l'etroit
        const dispoDroite = vw - pick.left - MARGE;
        const dispoGauche = pick.right - MARGE;
        const hstyle: React.CSSProperties =
          dispoDroite >= LARGE
            ? { left: Math.max(MARGE, pick.left), maxWidth: dispoDroite }
            : dispoGauche >= LARGE
            ? { right: Math.max(MARGE, vw - pick.right), maxWidth: dispoGauche }
            : { left: MARGE, right: MARGE };

        const spaceBelow = vh - pick.bottom;
        // Ouvre vers le haut si peu de place dessous (case en bas de l'ecran).
        const openUp = spaceBelow < 280 && pick.top > spaceBelow;
        // Hauteur bornee a la place disponible + defilement interne : un panneau
        // plus haut que la fenetre etait tronque, sans moyen d'atteindre le bas.
        const vstyle: React.CSSProperties = openUp
          ? { bottom: vh - pick.top + 2, maxHeight: pick.top - 2 - MARGE, overflowY: "auto" }
          : { top: pick.bottom + 2, maxHeight: spaceBelow - 2 - MARGE, overflowY: "auto" };
        return (
          <div
            className="cellpick"
            style={{ ...hstyle, ...vstyle }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="cellpick-head">
              {optQuarts.length > 0 && (
                <span className="cellpick-quarts" role="group" aria-label="Changer de quart">
                  <span className="cellpick-quarts-lib">Quart</span>
                  {optQuarts.map((o) => (
                    <button
                      key={o.code}
                      type="button"
                      className={`cellpick-quart${o.actuel ? " on" : ""}`}
                      disabled={o.actuel || !!o.raison}
                      title={o.actuel ? "Quart actuel" : o.raison ? `${o.libelle} : ${o.raison}` : `Passer en ${o.libelle} ce jour-là, même poste`}
                      onClick={() => {
                        const pid = pick.pid, iso = pick.iso;
                        setPick(null);
                        void changerQuart(pid, iso, pick.eq, cur, o.code, o.libelle);
                      }}
                    >
                      {o.actuel ? "● " : ""}
                      {o.libelle}
                    </button>
                  ))}
                </span>
              )}
              {totalPostes > 0 && totalOK > 0 && (
                <button
                  type="button"
                  className="cellpick-filter"
                  onClick={togglePostes}
                  title={
                    effShowAll
                      ? "Masquer les postes hors compétence"
                      : "Afficher aussi les postes hors compétence (pour un forçage)"
                  }
                >
                  {effShowAll ? `Voir compétents (${totalOK})` : `Voir tous (${totalPostes})`}
                </button>
              )}
              {forceAll && (
                <span className="cellpick-forced" title="Aucun poste compétent pour cette personne sur les lignes ouvertes ce jour">
                  ⚠ Aucun poste compétent — tous affichés
                </span>
              )}
              <button type="button" className="cellpick-clear" onClick={() => choose("")}>✕ Effacer</button>
            </div>
            <div className="cellpick-body">
              {curClosed && (
                <div className="cellpick-at-block">
                  <div className="cellpick-at">Actuel</div>
                  <span className="pick-chips"><button type="button" className="pick-chip on" onClick={() => setPick(null)}>{posteLabel[cur] ?? posteLabelAll[cur] ?? "?"}</button></span>
                </div>
              )}
              {ats.map((a) => {
                // Ateliers longs (ex. CONDI, ~13 lignes) répartis sur plusieurs colonnes
                // (jusqu'à 3) pour éviter un panneau trop haut / un ascenseur.
                const cols = Math.min(3, Math.max(1, Math.ceil(a.gs.length / 6)));
                return (
                  <div key={a.nom || "—"} className="cellpick-at-block" style={cols > 1 ? { width: cols * 150 + (cols - 1) * 14 } : undefined}>
                    {a.nom && <div className="cellpick-at">{a.nom}</div>}
                    <div className="cellpick-at-lignes" style={{ columnCount: cols }}>
                      {a.gs.map((g) => (
                        <div key={g.ligneId} className="cellpick-ligne">
                          <span className="cellpick-lg" title={g.ligneNom}>{g.ligneNom}</span>
                          <span className="pick-chips">
                            {g.postes.map((po) => {
                              const cs = compPoste(pick.pid, po);
                              const niv = matrice[`${pick.pid}:${po.id}`] ?? 0;
                              return (
                                <button
                                  key={po.id}
                                  type="button"
                                  className={`pick-chip comp-${cs}${cur === po.id ? " on" : ""}`}
                                  title={`${po.nom} — ${cs === "ok" ? "Compétent" : cs === "restrict" ? "Restriction !" : "Compétence insuffisante"} · niv. ${niv} / min ${po.niveauMin}`}
                                  onClick={() => choose(po.id)}
                                >
                                  {po.nom}
                                </button>
                              );
                            })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              {og.length === 0 && <div className="muted" style={{ padding: "2px 0" }}>Aucune ligne ouverte ce jour.</div>}
              <div className="cellpick-abs">
                  <div className="cellpick-at">Absences</div>
                  <span className="pick-chips">
                    {motifs.map((mo) => {
                      const on = cur === `m:${mo.id}`;
                      return (
                        <button
                          key={mo.id}
                          type="button"
                          className={`pick-chip${on ? " on" : ""}`}
                          style={{ borderColor: mo.couleur, background: on ? mo.couleur : undefined, color: on ? (mo.texte ?? "#fff") : undefined }}
                          onClick={() => choose(`m:${mo.id}`)}
                        >
                          {mo.code}
                        </button>
                      );
                    })}
                    {/* Temps partiel posé à la main (2026-12-15) : même jour « TP » que
                        l'initialisation (placement.tp), PAS un motif de Param. RH. Sert à
                        rétablir un TP effacé par erreur sur une semaine déjà initialisée. */}
                    <button
                      type="button"
                      className={`pick-chip${cur === "TP" ? " on" : ""}`}
                      title="Temps partiel"
                      style={{ borderColor: "#6366f1", background: cur === "TP" ? "#6366f1" : "#e0e7ff", color: cur === "TP" ? "#fff" : "#3730a3" }}
                      onClick={() => choose("TP")}
                    >
                      TP
                    </button>
                  </span>
                </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
