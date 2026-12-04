"use client";

import { useEffect, useRef, useState } from "react";
import ModaleDeplacable from "@/components/ModaleDeplacable";
import ToggleSwitch from "@/components/ToggleSwitch";
import CouleurLigne from "./CouleurLigne";
import ChoixCouleur from "./ChoixCouleur";
import { SERVICE_COULEURS, couleurDeService } from "@/lib/service-couleurs";
import { parseNumeros, NUMERO_ROTATION_MAX } from "@/lib/numeros-rotation";

// Info-bulle du N° rot : montre le découpage réel en places, pour qu'un nom
// mal séparé (« Aide palettisation » attendu, deux places obtenues) se voie.
function titreNumeros(v: string | null): string {
  const places = parseNumeros(v);
  const aide = "Un numéro ou un nom de place par position tenue, séparés par des virgules (ex. « 12, 13 », « Ailes, Aide palettisation »). Un nom de place se garde stable : le renommer détache les affectations déjà posées.";
  return places.length ? `${places.length} place${places.length > 1 ? "s" : ""} : ${places.join(" · ")}\n\n${aide}` : aide;
}

type Poste = {
  id: string;
  nom: string;
  nom_court: string | null;
  categorie: string;
  effectif_requis: number;
  difficulte_formation: number | null;
  niveau_min_requis: number;
  ordre_affichage: number;
  numero_rotation: string | null;
  remplacable: boolean;
  imprimable: boolean;
  // Zone d'attente (0077) : pré-affectation à répartir (vue Par poste du Planning).
  zone_attente?: boolean;
  actif: boolean;
};
type Ligne = { id: string; nom: string; actif: boolean; ordre_affichage: number; regroupement: string | null; couleur: string | null; poste: Poste[] };
type Atelier = { id: string; nom: string; actif: boolean; ordre_affichage: number; couleur: string | null; ligne: Ligne[] };
type Quart = { code: string; libelle: string };
type Comp = { id: string; nom: string; a_recycler: boolean };

const CATEGORIES: { value: string; label: string }[] = [
  { value: "manager", label: "Manager" },
  { value: "conducteur", label: "Conducteur" },
  { value: "operateur", label: "Opérateur" },
];

const byNom = <T extends { nom: string }>(a: T, b: T) => a.nom.localeCompare(b.nom);

// Bouton bleu plein « + Ajouter … », pousse a droite du titre de son bloc.
const ADD_BTN: React.CSSProperties = {
  width: "auto",
  margin: 0,
  marginLeft: "auto",
  padding: "5px 14px",
  fontSize: 13,
  fontWeight: 700,
  background: "#1d4ed8",
  color: "#fff",
  border: "1px solid #1d4ed8",
  borderRadius: 8,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

// Cellule « Habil. requises » : bouton blanc portant les pastilles des habilitations
// exigees. `color` explicite car le style global des boutons impose du texte blanc.
const REQ_BTN: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 4,
  width: "100%",
  // `minWidth: 0` et non une largeur plancher : la colonne est figee par le
  // colgroup, le bouton s'empile sur plusieurs rangees plutot que de l'elargir.
  minWidth: 0,
  margin: 0,
  padding: "3px 6px",
  background: "#fff",
  color: "var(--text)",
  border: "1px solid var(--border)",
  borderRadius: 6,
  fontSize: 12,
  cursor: "pointer",
  textAlign: "left",
};
const REQ_TAG: React.CSSProperties = {
  padding: "1px 7px",
  borderRadius: 999,
  background: "#dbeafe",
  color: "#1d4ed8",
  fontWeight: 700,
  fontSize: 11,
  // Un nom d'habilitation trop long se replie au lieu de deborder de la colonne
  // (« PRPO conditionnement ss atm modif » ne tient pas sur une rangee).
  whiteSpace: "normal",
  maxWidth: "100%",
  overflowWrap: "anywhere",
  lineHeight: 1.35,
};

type Titulaire = { id: string; label: string };
type Validite = { date_ouverture: string | null; date_fermeture: string | null };

// « YYYY-MM-DD » -> « JJ/MM/AAAA » (badge de fermeture prévue).
const fmtFr = (iso: string | null): string => (iso ? iso.split("-").reverse().join("/") : "");

// Petit champ date compact pour ouverture / fermeture.
const DATE_IN: React.CSSProperties = { width: 128, fontSize: 12 };

// En-tête des colonnes d'effectif par quart, en abrégé pour tenir sur l'écran
// (2026-12-04) : « Journée » → « Jour », « Matin » → « Mat. », « Après-midi » →
// « AM ». Repéré par LIBELLÉ (jamais par code de quart) ; un libellé inconnu et
// long est tronqué à 4 lettres. Le libellé complet reste dans l'info-bulle.
const ABREGES: Record<string, string> = { "journée": "Jour", "journee": "Jour", "matin": "Mat.", "après-midi": "AM", "apres-midi": "AM", "aprem": "AM", "nuit": "Nuit" };
function libelleCourtQuart(libelle: string): string {
  const cle = libelle.trim().toLowerCase();
  if (ABREGES[cle]) return ABREGES[cle];
  return libelle.length <= 5 ? libelle : `${libelle.slice(0, 4)}.`;
}

// Badge « ⏳ Ferme le … » (ambre) affiché quand une fermeture est prévue.
const PLAN_BADGE: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 5,
  fontSize: 11,
  fontWeight: 600,
  color: "#b45309",
  background: "#fef3c7",
  border: "1px solid #f5d99a",
  padding: "2px 8px",
  borderRadius: 8,
  whiteSpace: "nowrap",
};

export default function ReferentielEditor({
  initial,
  quarts = [],
  pq = {},
  ligneVal = {},
  posteVal = {},
  comps = [],
  pcr = [],
  persons = [],
  titulaires = {},
  nbNiveaux = 4,
  regroupements = [],
}: {
  initial: Atelier[];
  quarts?: Quart[];
  pq?: Record<string, { actif: boolean; effectif: number | null }>;
  ligneVal?: Record<string, Validite>;
  posteVal?: Record<string, Validite>;
  comps?: Comp[];
  pcr?: string[];
  persons?: Titulaire[];
  titulaires?: Record<string, Titulaire[]>;
  nbNiveaux?: number;
  regroupements?: string[];
}) {
  const [tree, setTree] = useState<Atelier[]>(initial);
  // Titulaire(s) par poste (poste fixe). Modifiable ici comme dans la fiche
  // Personnel — même donnée (personne.poste_fixe_id). Un poste peut avoir
  // plusieurs titulaires ; une personne n'a qu'UN poste fixe.
  const [titu, setTitu] = useState<Record<string, Titulaire[]>>(titulaires);
  // Poste dont on édite les titulaires (modale à cases à cocher, comme les
  // habilitations requises) + recherche (des centaines de personnes possibles).
  const [tituFor, setTituFor] = useState<{ id: string; nom: string } | null>(null);
  const [tituSearch, setTituSearch] = useState("");
  // Effectif par quart (cle `${poste}:${quart}`). Trois états : absent = repli sur
  // l'effectif par défaut du poste ; { actif:false } = « – » (ne tourne pas) ;
  // { actif:true, effectif } = tourne à N (0 ou N). Cf. src/lib/poste-quart.ts.
  const [pqState, setPqState] = useState<Record<string, { actif: boolean; effectif: number | null }>>(pq);
  // Ouverture / fermeture datées (migration 0071), par ligne et par poste. Vide
  // = pas de date. Repli sur `actif` quand les deux dates sont nulles.
  const [ligneValSt, setLigneValSt] = useState<Record<string, Validite>>(ligneVal);
  const [posteValSt, setPosteValSt] = useState<Record<string, Validite>>(posteVal);
  // Habilitations requises (cle `${poste}:${competence}`). Presente = exigee.
  const [req, setReq] = useState<Set<string>>(new Set(pcr));
  // Poste dont on edite les habilitations requises (modale).
  const [reqFor, setReqFor] = useState<{ id: string; nom: string } | null>(null);
  const [save, setSave] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // Message d'erreur circonstancié (409 unicité, 400, etc.) : affiché à côté de
  // l'indicateur global. Réinitialisé au succès suivant.
  const [saveMsg, setSaveMsg] = useState<string>("");
  // Bannière d'erreur PERSISTANTE (ne s'efface qu'au prochain succès ou à la
  // fermeture manuelle). L'indicateur global disparaissait en 4 s, en haut à
  // droite, loin du champ édité → un nom en doublon était rejeté « en silence »
  // (le nom réapparaissait à l'identique au rechargement, sans explication).
  const [banniere, setBanniere] = useState<string | null>(null);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Toast d'erreur : auto-fermeture après 6 s (filet en plus du ✕ et de
  // l'effacement au prochain succès). Le timer est relancé à chaque nouveau message.
  useEffect(() => {
    if (!banniere) return;
    const t = setTimeout(() => setBanniere(null), 6000);
    return () => clearTimeout(t);
  }, [banniere]);

  async function post(op: string, payload: Record<string, unknown>) {
    setSave("saving");
    try {
      const res = await fetch("/api/referentiel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op, ...payload }),
      });
      const j = await res.json().catch(() => ({} as { error?: string; ok?: boolean; row?: unknown }));
      if (!res.ok) {
        const msg = typeof j.error === "string" ? j.error : "Échec de l'enregistrement.";
        setSaveMsg(msg);
        setBanniere(msg);
        throw new Error();
      }
      setSave("saved");
      setSaveMsg("");
      setBanniere(null);
      return j as { ok?: boolean; row?: unknown };
    } catch {
      setSave("error");
      return null;
    } finally {
      if (savedTimer.current) clearTimeout(savedTimer.current);
      // On garde un peu plus longtemps un message d'erreur : sinon le message
      // d'unicité disparaît avant que l'utilisateur ait pu le lire.
      savedTimer.current = setTimeout(() => setSave("idle"), 4000);
    }
  }
  function schedule(key: string, fn: () => void, delay: number) {
    if (timers.current[key]) clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(fn, delay);
  }

  // -- mutateurs d'etat immuables --
  const setAtelier = (aid: string, fn: (a: Atelier) => Atelier) =>
    setTree((t) => t.map((a) => (a.id === aid ? fn(a) : a)));
  const setLigne = (aid: string, lid: string, fn: (l: Ligne) => Ligne) =>
    setAtelier(aid, (a) => ({ ...a, ligne: a.ligne.map((l) => (l.id === lid ? fn(l) : l)) }));
  const setPoste = (aid: string, lid: string, pid: string, fn: (p: Poste) => Poste) =>
    setLigne(aid, lid, (l) => ({ ...l, poste: l.poste.map((p) => (p.id === pid ? fn(p) : p)) }));

  // -- Titulaire (poste fixe) : cases à cocher, comme les habilitations --
  const estTitulaire = (posteId: string, personneId: string) =>
    (titu[posteId] ?? []).some((t) => t.id === personneId);
  function toggleTitulaire(posteId: string, personneId: string, on: boolean) {
    const pers = persons.find((p) => p.id === personneId);
    if (!pers) return;
    setTitu((t) => {
      const next: Record<string, Titulaire[]> = {};
      // Une personne n'a qu'UN poste fixe : on la retire de tout autre poste
      // (cocher ici la détache de son poste fixe précédent).
      for (const [pid, list] of Object.entries(t)) {
        const filtered = list.filter((x) => x.id !== personneId);
        if (filtered.length) next[pid] = filtered;
      }
      if (on) next[posteId] = [...(next[posteId] ?? []), pers].sort((a, b) => a.label.localeCompare(b.label));
      return next;
    });
    post("toggle-titulaire", { poste_id: posteId, personne_id: personneId, actif: on });
  }

  // -- Atelier --
  function renameAtelier(aid: string, nom: string) {
    setAtelier(aid, (a) => ({ ...a, nom }));
    schedule(`a:${aid}`, () => post("update-atelier", { id: aid, nom }), 500);
  }
  // N° d'affichage du service (0085) : ordre des services sur tous les écrans.
  function atelierOrdre(aid: string, ordre_affichage: number) {
    setAtelier(aid, (a) => ({ ...a, ordre_affichage }));
    schedule(`a:${aid}:ordre`, () => post("update-atelier", { id: aid, ordre_affichage }), 500);
  }
  function toggleAtelier(aid: string, actif: boolean) {
    setAtelier(aid, (a) => ({ ...a, actif }));
    post("toggle", { entity: "atelier", id: aid, actif });
  }
  async function addAtelier(nom: string) {
    const j = await post("create-atelier", { nom });
    if (j?.row) setTree((t) => [...t, j.row as Atelier]);
  }

  // -- Ligne --
  function renameLigne(aid: string, lid: string, nom: string) {
    setLigne(aid, lid, (l) => ({ ...l, nom }));
    schedule(`l:${lid}`, () => post("update-ligne", { id: lid, nom }), 500);
  }
  function ligneOrdre(aid: string, lid: string, ordre_affichage: number) {
    setLigne(aid, lid, (l) => ({ ...l, ordre_affichage }));
    schedule(`l:${lid}:ordre`, () => post("update-ligne", { id: lid, ordre_affichage }), 500);
  }
  // Regroupement (0069) : étiquette de reporting. Auto-enregistrée, réutilisée
  // via l'autocomplétion (datalist) — figée « de facto » par le vocabulaire déjà
  // saisi sur le site. Vide = pas de regroupement.
  function renameRegroupement(aid: string, lid: string, regroupement: string) {
    setLigne(aid, lid, (l) => ({ ...l, regroupement }));
    schedule(`l:${lid}:reg`, () => post("update-ligne", { id: lid, regroupement }), 500);
  }
  // Couleur des PDF du Placement (0082) : enregistrée aussitôt ; refus -> retour
  // à la valeur précédente (le message s'affiche dans le bandeau).
  // Couleur pastel du service (Excel intérim, 0093) ; refus serveur = retour à l'ancienne.
  async function couleurService(aid: string, couleur: string | null, avant: string | null) {
    setAtelier(aid, (a) => ({ ...a, couleur }));
    const j = await post("update-atelier", { id: aid, couleur });
    if (!j) setAtelier(aid, (a) => ({ ...a, couleur: avant }));
  }
  async function couleurLigne(aid: string, lid: string, couleur: string, avant: string | null) {
    setLigne(aid, lid, (l) => ({ ...l, couleur }));
    const j = await post("update-ligne", { id: lid, couleur });
    if (!j) setLigne(aid, lid, (l) => ({ ...l, couleur: avant }));
  }
  function toggleLigne(aid: string, lid: string, actif: boolean) {
    setLigne(aid, lid, (l) => ({ ...l, actif }));
    post("toggle", { entity: "ligne", id: lid, actif });
  }
  // Ouverture / fermeture datées (0071). Vide = pas de date. Auto-enregistré.
  const valDe = (rec: Record<string, Validite>, id: string): Validite => rec[id] ?? { date_ouverture: null, date_fermeture: null };
  function setLigneDate(lid: string, champ: "date_ouverture" | "date_fermeture", val: string) {
    const v = val || null;
    setLigneValSt((s) => ({ ...s, [lid]: { ...valDe(s, lid), [champ]: v } }));
    schedule(`l:${lid}:${champ}`, () => post("update-ligne", { id: lid, [champ]: v ?? "" }), 500);
  }
  function setPosteDate(pid: string, champ: "date_ouverture" | "date_fermeture", val: string) {
    const v = val || null;
    setPosteValSt((s) => ({ ...s, [pid]: { ...valDe(s, pid), [champ]: v } }));
    schedule(`p:${pid}:${champ}`, () => post("update-poste", { id: pid, patch: { [champ]: v ?? "" } }), 500);
  }
  async function addLigne(aid: string, nom: string) {
    const j = await post("create-ligne", { atelier_id: aid, nom });
    if (j?.row) setAtelier(aid, (a) => ({ ...a, ligne: [...a.ligne, j.row as Ligne].sort(byNom) }));
  }

  // -- Poste --
  function posteField(aid: string, lid: string, pid: string, key: keyof Poste, value: unknown) {
    setPoste(aid, lid, pid, (p) => ({ ...p, [key]: value }));
    const delay = key === "nom" || key === "nom_court" || key === "effectif_requis" || key === "ordre_affichage" ? 500 : 0;
    schedule(`p:${pid}:${key}`, () => post("update-poste", { id: pid, patch: { [key]: value } }), delay);
  }
  function togglePoste(aid: string, lid: string, pid: string, actif: boolean) {
    // ⚠️ Passe par l'op `toggle` (comme atelier/ligne), PAS par `update-poste` :
    // le whitelist `posteValue` de la route ignore la colonne `actif`, donc
    // `posteField(..., "actif", …)` était silencieusement écarté et le poste
    // restait actif en base — il continuait d'apparaître dans la Matrice et
    // partout où l'on filtre `poste.actif`. L'op `toggle` gère déjà l'entité
    // « poste » (et le site_id).
    setPoste(aid, lid, pid, (p) => ({ ...p, actif }));
    post("toggle", { entity: "poste", id: pid, actif });
  }
  // Effectif par quart — valeur affichée dans la case : "" si le poste ne tourne
  // pas (« – »), sinon l'effectif (0 ou N). Repli sur l'effectif par défaut du
  // poste tant qu'aucune ligne n'existe pour ce quart.
  function quartVal(p: Poste, q: string): string {
    const r = pqState[`${p.id}:${q}`];
    if (r === undefined) return String(num(p.effectif_requis)); // repli défaut
    if (!r.actif) return ""; // « – » : ne tourne pas
    return String(r.effectif ?? num(p.effectif_requis));
  }
  function setQuart(p: Poste, q: string, raw: string) {
    const k = `${p.id}:${q}`;
    const t = raw.trim();
    const tourne = t !== "";
    const effectif = tourne ? Math.max(0, Math.floor(Number(t) || 0)) : null;
    setPqState((s) => ({ ...s, [k]: { actif: tourne, effectif } }));
    schedule(`pq:${k}`, () => post("poste-quart", { poste_id: p.id, quart_code: q, effectif: tourne ? effectif : "" }), 500);
  }
  // Habilitations exigees par un poste. Presente = requise : on insere / supprime.
  const compRequise = (pid: string, cid: string) => req.has(`${pid}:${cid}`);
  function toggleCompRequise(pid: string, cid: string, on: boolean) {
    setReq((s) => {
      const n = new Set(s);
      const k = `${pid}:${cid}`;
      if (on) n.add(k);
      else n.delete(k);
      return n;
    });
    post("poste-competence", { poste_id: pid, competence_id: cid, requis: on });
  }
  const compsRequisesDe = (pid: string) => comps.filter((c) => compRequise(pid, c.id));

  async function addPoste(aid: string, lid: string, nom: string) {
    const j = await post("create-poste", { ligne_id: lid, nom });
    if (j?.row) setLigne(aid, lid, (l) => ({ ...l, poste: [...l.poste, j.row as Poste].sort(byNom) }));
  }

  const saveLabel =
    save === "saving"
      ? "Enregistrement…"
      : save === "saved"
        ? "Enregistré ✓"
        : save === "error"
          ? saveMsg || "Échec d'enregistrement"
          : "";
  const saveColor = save === "error" ? "var(--danger)" : save === "saved" ? "var(--ok)" : "var(--muted)";

  const num = (v: number) => (Number.isFinite(v) ? v : 0);

  // Valeurs proposées à l'autocomplétion du champ Regroupement : union du
  // vocabulaire chargé (prop, SSR) et de ce qui est saisi dans l'état courant
  // (une valeur tapée sur une ligne apparaît aussitôt sur les autres).
  const regroupementOptions = Array.from(
    new Set([
      ...regroupements,
      ...tree.flatMap((a) => a.ligne.map((l) => (l.regroupement ?? "").trim()).filter(Boolean)),
    ])
  ).sort((x, y) => x.localeCompare(y));

  return (
    <div>
      <datalist id="ref-regroupements">
        {regroupementOptions.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <div
        style={{
          position: "sticky",
          top: 0,
          zIndex: 5,
          display: "flex",
          justifyContent: "flex-end",
          minHeight: 18,
          fontSize: 12,
          fontWeight: 600,
          color: saveColor,
          marginBottom: 6,
        }}
      >
        {saveLabel}
      </div>

      {/* Toast d'erreur FIXE bas-centre : toujours visible quel que soit le scroll
          (la page Référentiel défile en entier, et l'ancienne bannière en haut
          passait hors écran quand on éditait un poste en bas). */}
      {banniere && (
        <div
          role="alert"
          className="ref-toast"
          style={{
            position: "fixed",
            left: "50%",
            bottom: 16,
            transform: "translateX(-50%)",
            zIndex: 200,
            display: "flex",
            alignItems: "center",
            gap: 10,
            width: "min(560px, calc(100vw - 32px))",
            padding: "11px 14px",
            borderRadius: 10,
            background: "#fef2f2",
            color: "#991b1b",
            border: "1px solid #fecaca",
            boxShadow: "0 8px 24px rgba(0,0,0,.18)",
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <span aria-hidden="true">⚠</span>
          <span style={{ flex: 1 }}>{banniere}</span>
          <button
            type="button"
            onClick={() => setBanniere(null)}
            title="Fermer"
            style={{ background: "transparent", border: "none", color: "#991b1b", cursor: "pointer", width: "auto", margin: 0, padding: 0, fontSize: 16, lineHeight: 1 }}
          >
            ✕
          </button>
        </div>
      )}
      <style>{`
        @keyframes ref-toast-in { from { opacity: 0; transform: translate(-50%, 12px); } to { opacity: 1; transform: translate(-50%, 0); } }
        .ref-toast { animation: ref-toast-in .18s ease-out; }
        @media (prefers-reduced-motion: reduce) { .ref-toast { animation: none; } }
      `}</style>

      <div style={{ display: "flex", marginBottom: 12 }}>
        <button type="button" style={ADD_BTN} onClick={() => addAtelier("")} title="Ajouter un service (à compléter ensuite)">
          ＋ Ajouter un service
        </button>
      </div>

      {tree.map((a) => (
        <div key={a.id} className="card section" style={{ opacity: a.actif ? 1 : 0.55 }}>
          {/* Atelier */}
          <div className="toolbar refhead" style={{ alignItems: "center" }}>
            <input
              value={a.nom}
              placeholder="Nom du service"
              onChange={(e) => renameAtelier(a.id, e.target.value)}
              style={{ fontSize: 16, fontWeight: 700, width: 260 }}
            />
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--muted)" }} title="N° d'affichage du service : ordre des services dans les filtres, le Placement, la TV et les bilans (croissant)">
              N° aff.
              <input
                type="number"
                min={0}
                value={num(a.ordre_affichage)}
                onChange={(e) => atelierOrdre(a.id, Number(e.target.value))}
                style={{ width: 60 }}
              />
            </label>
            <ChoixCouleur
              libelle="Couleur"
              titre="Couleur du service dans l'Excel intérim des Synthèses"
              palette={SERVICE_COULEURS}
              actuelle={couleurDeService(a.couleur)}
              aucune
              onChange={(c) => void couleurService(a.id, c, a.couleur)}
            />
            <ToggleSwitch on={a.actif} onChange={(v) => toggleAtelier(a.id, v)} title="Activer / désactiver le service" />
            <button type="button" style={ADD_BTN} onClick={() => addLigne(a.id, "")} title="Ajouter une ligne (à compléter ensuite)">
              ＋ Ajouter une ligne
            </button>
          </div>

          {/* Lignes */}
          {a.ligne.map((l, iLigne) => (
            <div key={l.id} className="section" style={{ marginLeft: 16, borderLeft: "2px solid #eee", paddingLeft: 16, opacity: l.actif ? 1 : 0.6 }}>
              <div className="toolbar refhead" style={{ alignItems: "center" }}>
                <input
                  value={l.nom}
                  placeholder="Nom de la ligne"
                  onChange={(e) => renameLigne(a.id, l.id, e.target.value)}
                  style={{ fontWeight: 600, width: 220 }}
                />
                <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--muted)" }} title="N° d'affichage de la ligne sur les TV / PDF (croissant)">
                  N° aff.
                  <input
                    type="number"
                    min={0}
                    value={num(l.ordre_affichage)}
                    onChange={(e) => ligneOrdre(a.id, l.id, Number(e.target.value))}
                    style={{ width: 60 }}
                  />
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--muted)" }} title="Regroupement de lignes pour les bilans (étiquette libre). Réutilisez une valeur existante dans la liste. Sert aussi de choix « Service » dans le Personnel.">
                  Regroup.
                  <input
                    list="ref-regroupements"
                    value={l.regroupement ?? ""}
                    placeholder="—"
                    onChange={(e) => renameRegroupement(a.id, l.id, e.target.value)}
                    style={{ width: 150 }}
                  />
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--muted)" }} title="Date d'ouverture prévue de la ligne. Avant cette date, la ligne n'apparaît pas dans le planning. Vide = ouverte.">
                  Ouvre le
                  <input type="date" value={valDe(ligneValSt, l.id).date_ouverture ?? ""} onChange={(e) => setLigneDate(l.id, "date_ouverture", e.target.value)} style={DATE_IN} />
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--muted)" }} title="Date de fermeture prévue de la ligne. À partir de cette date, la ligne disparaît du planning. Vide = pas de fermeture prévue.">
                  Ferme le
                  <input type="date" value={valDe(ligneValSt, l.id).date_fermeture ?? ""} onChange={(e) => setLigneDate(l.id, "date_fermeture", e.target.value)} style={DATE_IN} />
                </label>
                {valDe(ligneValSt, l.id).date_fermeture && (
                  <span style={PLAN_BADGE} title="Cette ligne fermera à cette date (elle reste visible jusque-là).">⏳ Ferme le {fmtFr(valDe(ligneValSt, l.id).date_fermeture)}</span>
                )}
                <CouleurLigne couleur={l.couleur} rang={iLigne} onChange={(c) => void couleurLigne(a.id, l.id, c, l.couleur)} />
                <ToggleSwitch on={l.actif} onChange={(v) => toggleLigne(a.id, l.id, v)} title="Activer / désactiver la ligne" />
                <button type="button" style={ADD_BTN} onClick={() => addPoste(a.id, l.id, "")} title="Ajouter un poste (à compléter ensuite)">
                  ＋ Ajouter un poste
                </button>
              </div>

              {/* Postes.
                  ⚠️ Il y a UN tableau par ligne. En largeur automatique, chacun
                  dimensionne ses colonnes sur son propre contenu : une ligne dont
                  les postes exigent des habilitations elargissait sa colonne et
                  decalait tout, tableau par tableau. `table-layout: fixed` + un
                  colgroup identique partout les remettent d'aplomb, et la cellule
                  des habilitations se replie sur plusieurs rangees. */}
              {/* Écran étroit : le tableau défile dans sa carte au lieu d'être coupé. */}
              <div style={{ overflowX: "auto" }}>
              <table className="rowh refpostes" style={{ width: "100%", tableLayout: "fixed" }}>
                <colgroup>
                  <col style={{ width: 180 }} />{/* Poste */}
                  <col style={{ width: 92 }} />{/* Code */}
                  <col style={{ width: 96 }} />{/* Categorie */}
                  <col style={{ width: 80 }} />{/* Rempl. (PTR/PTNR) */}
                  <col style={{ width: 74 }} />{/* Impr. (feuille de placement) */}
                  <col style={{ width: 74 }} />{/* Attente (zone d'attente, 0077) */}
                  <col style={{ width: 62 }} />{/* Diff. */}
                  <col style={{ width: 74 }} />{/* Niv. min */}
                  <col style={{ width: 72 }} />{/* N° aff. */}
                  <col style={{ width: 80 }} />{/* N° Rot (noms de place admis) */}
                  <col style={{ width: 170 }} />{/* Habil. requises */}
                  <col style={{ width: 140 }} />{/* Titulaire */}
                  <col style={{ width: 118 }} />{/* Ferme le */}
                  {quarts.map((q) => (
                    <col key={q.code} style={{ width: 40 }} />
                  ))}
                  <col style={{ width: 56 }} />{/* Actif */}
                </colgroup>
                <thead>
                  <tr>
                    <th>Poste</th>
                    <th>Code</th>
                    <th>Catégorie</th>
                    <th title="PTR = remplaçable. PTNR = Position de Travail Non Remplaçable (un seul titulaire par conception). Un PTNR est exclu des rapports de fragilité/relève et isolé dans les compétences critiques.">Rempl.</th>
                    <th title="Le poste figure-t-il sur les feuilles de placement imprimées (PDF / PDF Manager) ? « Non » masque à l'impression les postes qui ne servent qu'à construire le planning ; ils restent utilisables à l'écran.">Impr.</th>
                    <th title="Zone d'attente : poste de pré-affectation (ex. CDT) où le pré-remplissage range les opérateurs d'un service avant que les chefs d'équipe les répartissent. Dans la vue « Par poste » du Planning, il s'affiche replié « N à répartir » et ses occupants sont proposés en tête. Hors de la matrice de compétences et des bilans de compétence.">Attente</th>
                    <th>Diff.</th>
                    <th>Niv. min</th>
                    <th title="N° d'affichage du poste sur les TV / PDF (croissant)">N° aff.</th>
                    <th title="N° de rotation, libre. Un poste à plusieurs positions porte plusieurs numéros (ex. « 12, 13 »).">N° Rot</th>
                    <th title="Habilitations exigées pour tenir ce poste">Habil. requises</th>
                    <th title="Titulaire(s) du poste (poste fixe). Cocher une ou plusieurs personnes, comme les habilitations requises. Même donnée que le sélecteur « Poste fixe » de la fiche Personnel : chaque titulaire est pré-rempli sur ce poste dans le planning.">Titulaire</th>
                    <th title="Date de fermeture prévue du poste. À partir de cette date, le poste disparaît du planning. Vide = pas de fermeture prévue.">Ferme le</th>
                    {quarts.map((q) => (
                      <th key={q.code} title={`Effectif requis en ${q.libelle} — « – » (vide) = ne tourne pas, 0 = tourne à 0, N = N personnes`} style={{ fontSize: 11 }}>
                        {libelleCourtQuart(q.libelle)}
                      </th>
                    ))}
                    <th>Actif</th>
                  </tr>
                </thead>
                <tbody>
                  {l.poste.map((p) => (
                    <tr key={p.id} style={{ opacity: p.actif ? 1 : 0.5 }}>
                      <td>
                        {/* minWidth: 0 — la colonne est figee, un plancher la ferait deborder. */}
                        <input value={p.nom} placeholder="Nouveau poste" onChange={(e) => posteField(a.id, l.id, p.id, "nom", e.target.value)} style={{ width: "100%", minWidth: 0 }} />
                      </td>
                      <td>
                        <input
                          value={p.nom_court ?? ""}
                          maxLength={6}
                          onChange={(e) => posteField(a.id, l.id, p.id, "nom_court", e.target.value)}
                          style={{ width: "100%", minWidth: 0 }}
                        />
                      </td>
                      <td>
                        <select
                          value={p.categorie ?? "operateur"}
                          onChange={(e) => posteField(a.id, l.id, p.id, "categorie", e.target.value)}
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c.value} value={c.value}>{c.label}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select
                          value={p.remplacable ? "1" : "0"}
                          onChange={(e) => posteField(a.id, l.id, p.id, "remplacable", e.target.value === "1")}
                          title={p.remplacable ? "Remplaçable (compté dans les rapports de relève)" : "Non remplaçable : exclu des rapports de fragilité, isolé dans les compétences critiques"}
                          style={{ color: p.remplacable ? undefined : "#b45309", fontWeight: p.remplacable ? 400 : 600 }}
                        >
                          <option value="1">PTR</option>
                          <option value="0">PTNR</option>
                        </select>
                      </td>
                      <td>
                        <select
                          value={p.imprimable ? "1" : "0"}
                          onChange={(e) => posteField(a.id, l.id, p.id, "imprimable", e.target.value === "1")}
                          title={p.imprimable ? "S'imprime sur les feuilles de placement (PDF / PDF Manager)" : "Masqué à l'impression : ne sert qu'à construire le planning (reste visible à l'écran)"}
                          style={{ color: p.imprimable ? undefined : "#b45309", fontWeight: p.imprimable ? 400 : 600 }}
                        >
                          <option value="1">Oui</option>
                          <option value="0">Non</option>
                        </select>
                      </td>
                      <td>
                        <select
                          value={p.zone_attente ? "1" : "0"}
                          onChange={(e) => posteField(a.id, l.id, p.id, "zone_attente", e.target.value === "1")}
                          title={p.zone_attente ? "Zone d'attente : replié « N à répartir » dans la vue Par poste du Planning" : "Poste ordinaire"}
                          style={{ color: p.zone_attente ? "#6d28d9" : undefined, fontWeight: p.zone_attente ? 600 : 400 }}
                        >
                          <option value="0">Non</option>
                          <option value="1">Oui</option>
                        </select>
                      </td>
                      <td>
                        <select
                          value={p.difficulte_formation?.toString() ?? ""}
                          onChange={(e) => posteField(a.id, l.id, p.id, "difficulte_formation", e.target.value === "" ? null : Number(e.target.value))}
                        >
                          <option value="">-</option>
                          <option value="1">1</option>
                          <option value="2">2</option>
                          <option value="3">3</option>
                        </select>
                      </td>
                      <td>
                        <select
                          value={p.niveau_min_requis.toString()}
                          onChange={(e) => posteField(a.id, l.id, p.id, "niveau_min_requis", Number(e.target.value))}
                        >
                          {Array.from({ length: nbNiveaux + 1 }, (_, n) => n).map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          value={num(p.ordre_affichage)}
                          onChange={(e) => posteField(a.id, l.id, p.id, "ordre_affichage", Number(e.target.value))}
                          style={{ width: "100%", minWidth: 0 }}
                        />
                      </td>
                      <td>
                        <input
                          value={p.numero_rotation ?? ""}
                          placeholder="12, 13"
                          maxLength={NUMERO_ROTATION_MAX}
                          onChange={(e) => posteField(a.id, l.id, p.id, "numero_rotation", e.target.value)}
                          style={{ width: "100%" }}
                          title={titreNumeros(p.numero_rotation)}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => setReqFor({ id: p.id, nom: p.nom })}
                          title="Choisir les habilitations exigées pour ce poste"
                          style={REQ_BTN}
                        >
                          {compsRequisesDe(p.id).length === 0 ? (
                            <span className="muted" style={{ fontWeight: 500 }}>＋ aucune</span>
                          ) : (
                            compsRequisesDe(p.id).map((c) => (
                              <span key={c.id} style={REQ_TAG}>{c.nom}</span>
                            ))
                          )}
                        </button>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => { setTituSearch(""); setTituFor({ id: p.id, nom: p.nom }); }}
                          title="Choisir le(s) titulaire(s) (poste fixe) de ce poste"
                          style={REQ_BTN}
                        >
                          {(titu[p.id]?.length ?? 0) === 0 ? (
                            <span className="muted" style={{ fontWeight: 500 }}>＋ définir</span>
                          ) : (
                            titu[p.id].map((t) => (
                              <span key={t.id} style={{ ...REQ_TAG, background: "#ede9fe", color: "#5b21b6" }}>{t.label}</span>
                            ))
                          )}
                        </button>
                      </td>
                      <td>
                        <input
                          type="date"
                          value={valDe(posteValSt, p.id).date_fermeture ?? ""}
                          onChange={(e) => setPosteDate(p.id, "date_fermeture", e.target.value)}
                          style={{ width: "100%", minWidth: 0, fontSize: 12 }}
                          title="Date de fermeture prévue du poste — à partir de cette date, il disparaît du planning. Vide = pas de fermeture."
                        />
                      </td>
                      {quarts.map((q) => (
                        <td key={q.code} style={{ textAlign: "center" }}>
                          <input
                            type="number"
                            min={0}
                            value={quartVal(p, q.code)}
                            placeholder="–"
                            onChange={(e) => setQuart(p, q.code, e.target.value)}
                            style={{ width: "100%", textAlign: "center", minWidth: 0, padding: "2px 0" }}
                            title={`Effectif requis en ${q.libelle} — vide « – » = ne tourne pas, 0 = tourne à 0, N = N personnes`}
                          />
                        </td>
                      ))}
                      <td style={{ textAlign: "center" }}>
                        <input
                          type="checkbox"
                          checked={p.actif}
                          onChange={(e) => togglePoste(a.id, l.id, p.id, e.target.checked)}
                          style={{ width: "auto" }}
                        />
                      </td>
                    </tr>
                  ))}
                  {l.poste.length === 0 && (
                    <tr>
                      <td colSpan={14 + quarts.length} className="muted">Aucun poste.</td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
            </div>
          ))}
        </div>
      ))}

      {tree.length === 0 && <p className="muted">Aucun service. Ajoutez-en un ci-dessus.</p>}

      {/* Modale : habilitations exigees par un poste (enregistrement immediat) */}
      {reqFor && (
        <ModaleDeplacable onClose={() => setReqFor(null)} largeur={460} zIndex={80}>
              <div className="mdd-drag" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4, cursor: "grab" }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Habilitations requises</h2>
                <button type="button" onClick={() => setReqFor(null)} title="Fermer" style={{ width: "auto", margin: 0, padding: "2px 10px", fontSize: 16 }}>
                  ✕
                </button>
              </div>
              <p className="muted" style={{ marginTop: 0, marginBottom: 10, fontSize: 13 }}>
                Poste <strong>{reqFor.nom || "(sans nom)"}</strong>. Placer une personne qui n&apos;a
                pas (ou plus) l&apos;une de ces habilitations demandera une confirmation.
              </p>
              {comps.length === 0 ? (
                <p className="muted">Aucune compétence active.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: "50vh", overflow: "auto" }}>
                  {comps.map((c) => (
                    <label key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 6px", borderRadius: 6, cursor: "pointer", fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={compRequise(reqFor.id, c.id)}
                        onChange={(e) => toggleCompRequise(reqFor.id, c.id, e.target.checked)}
                        style={{ width: "auto" }}
                      />
                      <span style={{ flex: 1 }}>{c.nom}</span>
                      {c.a_recycler && (
                        <span className="muted" style={{ fontSize: 11 }} title="Habilitation à recycler : son échéance est contrôlée">
                          à recycler
                        </span>
                      )}
                    </label>
                  ))}
                </div>
              )}
        </ModaleDeplacable>
      )}

      {/* Modale : titulaire(s) du poste (poste fixe) — cases à cocher */}
      {tituFor && (() => {
        // Poste fixe courant de chaque personne (pour signaler un déplacement).
        const posteDe: Record<string, string> = {};
        for (const [pid, list] of Object.entries(titu)) for (const t of list) posteDe[t.id] = pid;
        const posteNom: Record<string, string> = {};
        for (const a of tree) for (const l of a.ligne) for (const p of l.poste) posteNom[p.id] = p.nom;
        const q = tituSearch.trim().toLowerCase();
        const liste = q ? persons.filter((p) => p.label.toLowerCase().includes(q)) : persons;
        return (
          <ModaleDeplacable onClose={() => setTituFor(null)} largeur={460} zIndex={80}>
            <div className="mdd-drag" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4, cursor: "grab" }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Titulaire(s) du poste</h2>
              <button type="button" onClick={() => setTituFor(null)} title="Fermer" style={{ width: "auto", margin: 0, padding: "2px 10px", fontSize: 16 }}>
                ✕
              </button>
            </div>
            <p className="muted" style={{ marginTop: 0, marginBottom: 8, fontSize: 13 }}>
              Poste <strong>{tituFor.nom || "(sans nom)"}</strong>. Les titulaires sont pré-remplis sur
              ce poste dans le planning. Une personne n&apos;a qu&apos;un seul poste fixe : la cocher ici
              la détache de son poste fixe précédent.
            </p>
            <input
              value={tituSearch}
              onChange={(e) => setTituSearch(e.target.value)}
              placeholder="Rechercher une personne…"
              style={{ width: "100%", marginBottom: 8 }}
            />
            {persons.length === 0 ? (
              <p className="muted">Aucune personne.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: "50vh", overflow: "auto" }}>
                {liste.map((pp) => {
                  const autre = posteDe[pp.id] && posteDe[pp.id] !== tituFor.id ? posteNom[posteDe[pp.id]] : null;
                  return (
                    <label key={pp.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 6px", borderRadius: 6, cursor: "pointer", fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={estTitulaire(tituFor.id, pp.id)}
                        onChange={(e) => toggleTitulaire(tituFor.id, pp.id, e.target.checked)}
                        style={{ width: "auto" }}
                      />
                      <span style={{ flex: 1 }}>{pp.label}</span>
                      {autre && (
                        <span className="muted" style={{ fontSize: 11 }} title={`Actuellement titulaire de « ${autre} » — cocher le déplacera ici`}>
                          titulaire de {autre}
                        </span>
                      )}
                    </label>
                  );
                })}
                {liste.length === 0 && <p className="muted" style={{ margin: "4px 6px" }}>Aucun résultat.</p>}
              </div>
            )}
          </ModaleDeplacable>
        );
      })()}
    </div>
  );
}
