"use client";

import { basculerSelection, correspond, ecrireListe, lireListe } from "@/lib/planning-filtres";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { texteSur } from "@/lib/couleur-texte";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import ModaleDeplacable from "@/components/ModaleDeplacable";
import DateRangePicker from "@/components/DateRangePicker";
import { libellePeriode } from "@/lib/absences-periodes";
import { SaveIcon, TrashIcon, EditIcon, PrintIcon } from "@/components/icons";

type Personne = { id: string; nom: string; prenom: string; atelier_id: string | null };
type Atelier = { id: string; nom: string };
type Motif = { id: string; code_court: string; libelle: string; couleur: string; couleur_texte?: string | null };

// Période affichée : reconstruite server-side depuis les jours (cf. page.tsx).
// `absence_id` non nul = période déclarée (éditable en place) ; null = jours
// saisis au planning (le crayon la re-déclare, la corbeille les libère).
// Temps partiel (2026-12-15) : les jours « TP » du Planning (placement.tp) sont
// listés comme une période de motif `MOTIF_TP`, en LECTURE SEULE. Ce n'est pas
// un motif de Param. RH : il n'existe que dans cet écran (filtre, puce) et n'est
// jamais proposé à la saisie d'une absence.
export const MOTIF_TP = "TP";
const MOTIF_TP_VUE: Motif = { id: MOTIF_TP, code_court: "TP", libelle: "Temps partiel", couleur: "#e0e7ff", couleur_texte: "#3730a3" };

export type PeriodeVue = {
  key: string;
  personne_id: string;
  label: string;
  atelier_id: string | null;
  equipe_id: string | null;
  type_contrat: string | null;
  motif_absence_id: string;
  debut: string;
  fin: string;
  jours: number;
  absence_id: string | null;
  commentaire: string;
  declaree: boolean;
};

// Etat d'edition d'une ligne — brouillon (« + Declarer ») ou modification (crayon).
type Edition = {
  mode: "new" | "existing";
  absence_id?: string;
  personne_id: string;
  motif_absence_id: string;
  debut: string;
  fin: string;
  commentaire: string;
};

const fmtDate = (d: string) => (d ? d.split("-").reverse().join("/") : "—");
const nbJours = (a: string, b: string) => (a && b ? Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1) : 0);
const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Éditeur unifié « Absences » du menu Planning : même UX que la modale Personnel
// (ligne inline avec palette motif + mini calendrier + commentaire, crayon +
// corbeille sur chaque ligne, vérification de conflit avant enregistrement),
// enrichi de la sélection de la personne et de filtres nom / atelier / période.
//
// La liste vient reconstruite du serveur (`initial`) et on ne fait pas de mise à
// jour optimiste : après chaque écriture on `router.refresh()`, le serveur
// re-regroupe les jours et repasse la liste à jour. Le rendu lit donc `initial`
// directement (pas de copie en état local qui se désynchroniserait).
export default function AbsencesEditor({
  personnes,
  motifs,
  ateliers,
  initial,
  atelierInit = "",
  nomInit = "",
  motifInit = [],
  equipes = [],
  equipeInit = "",
  contrats = [],
  contratInit = "",
  limite = null,
  canEdit,
}: {
  personnes: Personne[];
  motifs: Motif[];
  ateliers: Atelier[];
  initial: PeriodeVue[];
  // Valeurs initiales des filtres, transmises par l'URL depuis le Planning
  // (bouton « 🤒 »). Vides = aucun filtre — comportement historique.
  atelierInit?: string;
  nomInit?: string;
  motifInit?: string[];
  equipes?: { id: string; nom: string }[];
  equipeInit?: string;
  // Types de contrat du site (CDI, intérim…) et filtre initial (?contrat=<code>).
  contrats?: { code: string; libelle: string }[];
  contratInit?: string;
  // Historique chargé (2026-10-16) : date limite des périodes affichées (celles
  // qui se terminent à partir de cette date), ou null = tout l'historique.
  limite?: string | null;
  // Droit « absences: write » (calculé serveur). En lecture seule, on masque
  // toute la saisie : « + Déclarer », crayon et corbeille. Sans ce garde, un
  // titulaire de `absences: read` (ordo, rh, codir…) voyait les boutons et
  // chaque enregistrement échouait en « Échec » (403 côté API).
  canEdit: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [edit, setEdit] = useState<Edition | null>(null);
  const [ouvertPop, setOuvertPop] = useState<null | "motif" | "cal" | "personne">(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [conflit, setConflit] = useState<{ jours: string[]; poursuivre: () => void } | null>(null);
  const [rechPers, setRechPers] = useState("");

  // Filtres nom + atelier : SYNCHRONISÉS À L'URL (?search= / ?atelier=). État
  // local pour la réactivité de la frappe ; à chaque modif, on répercute dans
  // l'URL (sans historique, cf. `syncUrl`). Sans ça, un `router.refresh()`
  // ultérieur (déclenché par une écriture ailleurs, ou par un router.push interne)
  // ré-appelait le server component qui relisait `?search=` inchangé → le nom
  // effacé localement « revenait » à l'écran. Le lien « ← Planning » lit ces
  // mêmes params, donc le retour reste cohérent avec l'état visible.
  const [fNom, _setFNom] = useState(nomInit);
  const [fAtelier, _setFAtelier] = useState(atelierInit);
  // Motifs : plusieurs à la fois (ex. maladie + accident du travail), ?motif=a,b.
  // Motifs du filtre et des puces : ceux de Param. RH + le temps partiel (lecture seule).
  const motifsVue = useMemo(() => [...motifs, MOTIF_TP_VUE], [motifs]);
  const [fMotifs, _setFMotifs] = useState<string[]>(() => motifInit.filter((id) => id === MOTIF_TP || motifs.some((m) => m.id === id)));
  const [fDu, setFDu] = useState("");
  const [fAu, setFAu] = useState("");
  const [fEquipe, _setFEquipe] = useState(equipeInit);
  const [fContrat, _setFContrat] = useState(contratInit);
  // 2026-10-16 (journaux Supabase) : `window.history.replaceState` et non plus
  // `router.replace`, qui relançait TOUT le chargement serveur à chaque frappe
  // (7 rechargements en 5 s pour un nom tapé) alors que les filtres s'appliquent
  // ici, dans le navigateur. Next.js synchronise son routeur sur l'historique
  // natif : `useSearchParams` suit, et un `router.refresh()` ultérieur repart
  // bien de l'URL à jour (même garantie qu'avant, sans aller-retour).
  const syncUrl = (patch: Partial<{ search: string; atelier: string; motif: string; equipe: string; contrat: string }>) => {
    const p = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const qs = p.toString();
    window.history.replaceState(null, "", qs ? `/absences-specifiques?${qs}` : "/absences-specifiques");
  };
  const setFNom = (v: string) => { _setFNom(v); syncUrl({ search: v }); };
  const setFAtelier = (v: string) => { _setFAtelier(v); syncUrl({ atelier: v }); };
  const setFMotifs = (v: string[]) => { _setFMotifs(v); syncUrl({ motif: v.join(",") }); };
  const setFEquipe = (v: string) => { _setFEquipe(v); syncUrl({ equipe: v }); };
  const setFContrat = (v: string) => { _setFContrat(v); syncUrl({ contrat: v }); };
  // Service / Équipe / Contrat (2026-12-11) : clic = cette valeur seule (un 2e clic
  // la retire), Ctrl+clic = ajout / retrait ; « a,b » dans l'URL.
  const choix = (actuel: string, v: string, e: React.MouseEvent) => {
    const l = lireListe(actuel);
    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl && l.length === 1 && l[0] === v) return "";
    return ecrireListe(basculerSelection(l, v, ctrl));
  };
  const estChoisi = (actuel: string, v: string) => lireListe(actuel).includes(v);
  const basculerMotif = (id: string) => setFMotifs(fMotifs.includes(id) ? fMotifs.filter((x) => x !== id) : [...fMotifs, id]);
  // Lien de retour Planning : lit l'URL LIVE (pas nomInit qui reste figé à
  // l'initialisation) → l'utilisateur revient avec les filtres qu'il vient
  // d'ajuster, pas ceux d'arrivée.
  const retourHref = (() => {
    const p = new URLSearchParams();
    if (fNom) p.set("search", fNom);
    if (fAtelier) p.set("atelier", fAtelier);
    if (fEquipe) p.set("equipe", fEquipe);
    const qs = p.toString();
    return qs ? `/planning?${qs}` : "/planning";
  })();
  // Bascule 12 mois / tout l'historique : garde les filtres LIVE de l'URL.
  const historiqueHref = (() => {
    const p = new URLSearchParams(searchParams?.toString() ?? "");
    if (limite) p.set("historique", "tout");
    else p.delete("historique");
    const qs = p.toString();
    return qs ? `/absences-specifiques?${qs}` : "/absences-specifiques";
  })();

  const popRef = useRef<HTMLDivElement>(null);
  // Popover ancré au bouton en `position: fixed` : dans une carte `overflow:auto`,
  // un popover `absolute` est ROGNÉ et déclenche un ascenseur (cf. InfoBulle,
  // tasks/lessons.md L9). On mesure le bouton au clic, on place le menu juste
  // dessous, et on borne la gauche pour ne pas déborder de l'écran.
  const [popAnchor, setPopAnchor] = useState<{ top: number; left: number; width: number } | null>(null);
  const persById = useMemo(() => new Map(personnes.map((p) => [p.id, p])), [personnes]);
  const motifById = useMemo(() => new Map(motifsVue.map((m) => [m.id, m])), [motifsVue]);

  const openPop = (type: "personne" | "motif" | "cal", e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPopAnchor({ top: r.bottom + 4, left: r.left, width: r.width });
    setOuvertPop((cur) => (cur === type ? null : type));
  };
  const popStyle = (w: number): React.CSSProperties => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const left = popAnchor ? Math.max(8, Math.min(popAnchor.left, vw - w - 8)) : 0;
    return { position: "fixed", top: popAnchor?.top ?? 0, left, width: w, zIndex: 300 };
  };

  useEffect(() => {
    if (!ouvertPop) return;
    function onDoc(e: MouseEvent) {
      if (!popRef.current) return;
      if (!popRef.current.contains(e.target as Node)) setOuvertPop(null);
    }
    // On ferme au scroll EXTÉRIEUR (le popover fixed ne suivrait pas), mais PAS
    // quand on fait défiler la liste elle-même (sinon impossible de dérouler).
    const onScrollResize = (e?: Event) => {
      if (e && e.type === "scroll" && popRef.current && e.target instanceof Node && popRef.current.contains(e.target)) return;
      setOuvertPop(null);
    };
    setTimeout(() => document.addEventListener("mousedown", onDoc), 0);
    window.addEventListener("scroll", onScrollResize, true);
    window.addEventListener("resize", onScrollResize);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("scroll", onScrollResize, true);
      window.removeEventListener("resize", onScrollResize);
    };
  }, [ouvertPop]);

  function commencerNouveau() {
    if (!canEdit) return;
    setErreur(null);
    setEdit({ mode: "new", personne_id: "", motif_absence_id: "", debut: "", fin: "", commentaire: "" });
  }
  function commencerEdition(p: PeriodeVue) {
    if (!canEdit) return;
    setErreur(null);
    if (p.absence_id) {
      setEdit({ mode: "existing", absence_id: p.absence_id, personne_id: p.personne_id, motif_absence_id: p.motif_absence_id, debut: p.debut, fin: p.fin, commentaire: p.commentaire });
    } else {
      // Période reconstruite depuis des jours saisis au planning : re-déclarée
      // (op save → creer_absence upserte les placements existants).
      setEdit({ mode: "new", personne_id: p.personne_id, motif_absence_id: p.motif_absence_id, debut: p.debut, fin: p.fin, commentaire: "" });
    }
  }
  function annulerEdition() {
    setEdit(null);
    setOuvertPop(null);
    setErreur(null);
  }

  async function verifierEtEnregistrer() {
    if (!edit) return;
    if (!edit.personne_id || !edit.motif_absence_id || !edit.debut || !edit.fin) {
      setErreur("Personne, motif, date de début et date de fin sont requis.");
      return;
    }
    setErreur(null);
    try {
      const res = await fetch("/api/absence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "conflits",
          personne_id: edit.personne_id,
          date_debut: edit.debut,
          date_fin: edit.fin,
          exclure_absence_id: edit.mode === "existing" ? edit.absence_id : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? "Vérification impossible.");
      const jours: string[] = json.jours ?? [];
      if (jours.length > 0) {
        setConflit({ jours, poursuivre: () => { setConflit(null); enregistrer(); } });
        return;
      }
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Vérification impossible.");
      return;
    }
    enregistrer();
  }

  async function enregistrer() {
    if (!edit) return;
    setEnCours(true);
    setErreur(null);
    try {
      const body = edit.mode === "existing"
        ? { op: "update", id: edit.absence_id, motif_absence_id: edit.motif_absence_id, date_debut: edit.debut, date_fin: edit.fin, commentaire: edit.commentaire }
        : { op: "save", personne_id: edit.personne_id, motif_absence_id: edit.motif_absence_id, date_debut: edit.debut, date_fin: edit.fin, commentaire: edit.commentaire };
      const res = await fetch("/api/absence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? "Enregistrement refusé.");
      setEdit(null);
      setOuvertPop(null);
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Enregistrement refusé.");
    }
    setEnCours(false);
  }

  async function supprimer(p: PeriodeVue) {
    if (!window.confirm(`Supprimer l'absence de ${p.label} (${fmtDate(p.debut)}${p.debut !== p.fin ? ` → ${fmtDate(p.fin)}` : ""}) ?\nLes jours seront libérés dans le planning.`)) return;
    setErreur(null);
    try {
      const body = p.absence_id
        ? { op: "delete", id: p.absence_id }
        : { op: "delete-jours", personne_id: p.personne_id, date_debut: p.debut, date_fin: p.fin, motif_absence_id: p.motif_absence_id };
      const res = await fetch("/api/absence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as { error?: string }).error ?? "Suppression refusée.");
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Suppression refusée.");
    }
  }

  // Filtrage — nom (contient), service (via personne.atelier_id), période
  // d'intersection (fDu et/ou fAu ; une absence apparaît dès qu'elle recouvre la
  // fenêtre, même partiellement), puis motif(s). Les compteurs des boutons se
  // calculent AVANT le filtre de leur propre dimension : chaque bouton dit
  // combien il afficherait.
  const horsMotif = useMemo(() => {
    const q = norm(fNom.trim());
    return initial.filter((a) => {
      if (q && !norm(a.label).includes(q)) return false;
      if (fDu && a.fin < fDu) return false;
      if (fAu && a.debut > fAu) return false;
      return true;
    });
  }, [initial, fNom, fDu, fAu]);
  const okService = (a: PeriodeVue) => correspond(fAtelier, a.atelier_id);
  const okEquipe = (a: PeriodeVue) => correspond(fEquipe, a.equipe_id);
  const okMotif = (a: PeriodeVue) => !fMotifs.length || fMotifs.includes(a.motif_absence_id);
  const okContrat = (a: PeriodeVue) => correspond(fContrat, a.type_contrat);
  const compter = (lignes: PeriodeVue[], cle: (a: PeriodeVue) => string) => {
    const c = new Map<string, number>();
    for (const a of lignes) c.set(cle(a), (c.get(cle(a)) ?? 0) + 1);
    return c;
  };
  const parService = compter(horsMotif.filter((a) => okEquipe(a) && okContrat(a) && okMotif(a)), (a) => a.atelier_id ?? "");
  const parEquipe = compter(horsMotif.filter((a) => okService(a) && okContrat(a) && okMotif(a)), (a) => a.equipe_id ?? "");
  const parContrat = compter(horsMotif.filter((a) => okService(a) && okEquipe(a) && okMotif(a)), (a) => a.type_contrat ?? "");
  const parMotif = compter(horsMotif.filter((a) => okService(a) && okEquipe(a) && okContrat(a)), (a) => a.motif_absence_id);
  const filtered = horsMotif.filter((a) => okService(a) && okEquipe(a) && okContrat(a) && okMotif(a));

  const cellStyle: React.CSSProperties = { padding: "4px 6px", borderBottom: "1px solid #f1f5f9" };

  const persOptions = useMemo(() => {
    const q = norm(rechPers.trim());
    const tri = [...personnes].sort((a, b) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`));
    return q ? tri.filter((p) => norm(`${p.nom} ${p.prenom}`).includes(q)) : tri;
  }, [personnes, rechPers]);

  const MotifChip = ({ id }: { id: string }) => {
    const m = motifById.get(id);
    if (!m) return <span className="muted">—</span>;
    return (
      <span className="sexe-pill" style={{ background: m.couleur || "#e5e7eb", color: texteSur(m.couleur || "#e5e7eb", m.couleur_texte), fontWeight: 600 }} title={m.libelle}>
        {m.code_court}
      </span>
    );
  };

  // ⚠️ Rendu inline (`{LigneEdition()}`) et non `<LigneEdition />` : un composant
  // défini dans le parent est recréé à chaque render, React démonte/remonte
  // l'input et le focus saute à chaque touche (cf. CLAUDE.md).
  function LigneEdition() {
    if (!edit) return null;
    const pers = edit.personne_id ? persById.get(edit.personne_id) : null;
    const m = edit.motif_absence_id ? motifById.get(edit.motif_absence_id) : null;
    const periodeTxt = edit.debut && edit.fin
      ? libellePeriode({ motif_absence_id: null, debut: edit.debut, fin: edit.fin, jours: 0, declaree: false, absence_id: null })
      : "—";
    // Popovers en `position: fixed` ancrés au bouton (cf. openPop / popStyle).
    const trig: React.CSSProperties = { width: "100%", margin: 0, padding: "4px 8px", fontSize: 13, border: "1px solid var(--border)", borderRadius: 7, textAlign: "left", cursor: "pointer" };
    return (
      <tr style={{ background: "#fefce8" }}>
        <td style={cellStyle}>
          {edit.mode === "existing" ? (
            <span title="Personne non modifiable après création — supprimer et recréer si besoin.">
              <strong>{pers ? `${pers.nom} ${pers.prenom}` : "?"}</strong>
            </span>
          ) : (
            <>
              <button type="button" onClick={(e) => openPop("personne", e)} onMouseDown={(e) => e.stopPropagation()}
                style={{ ...trig, background: "#fff", color: "#1f2937" }} title="Choisir la personne">
                {pers ? `${pers.nom} ${pers.prenom}` : <span style={{ color: "#94a3b8" }}>Choisir une personne…</span>} ▾
              </button>
              {ouvertPop === "personne" && (
                <div ref={popRef} style={popStyle(280)}>
                  <div style={{ border: "1px solid var(--border)", borderRadius: 8, background: "#fff", boxShadow: "0 8px 24px rgba(15,23,42,.18)", padding: 6 }}>
                    <input autoFocus value={rechPers} onChange={(e) => setRechPers(e.target.value)}
                      placeholder="🔍 rechercher un nom" style={{ width: "100%", fontSize: 13, padding: "5px 8px", marginBottom: 6 }} />
                    <div className="picklist" style={{ border: "none" }}>
                      {persOptions.map((p) => (
                        <button key={p.id} type="button" className="picklist-item"
                          onClick={() => { setEdit((s) => s ? { ...s, personne_id: p.id } : s); setOuvertPop(null); setRechPers(""); }}>
                          {p.nom} {p.prenom}
                        </button>
                      ))}
                      {persOptions.length === 0 && <p className="muted" style={{ padding: 8, fontSize: 12, margin: 0 }}>Aucun nom.</p>}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </td>
        <td style={cellStyle}>
          <button type="button" onClick={(e) => openPop("motif", e)} onMouseDown={(e) => e.stopPropagation()}
            style={{ ...trig, background: m?.couleur ?? "#f1f5f9", color: texteSur(m?.couleur ?? "#f1f5f9", m?.couleur_texte), fontWeight: 600 }} title="Choisir le motif">
            {m ? <><strong>{m.code_court}</strong> · {m.libelle}</> : <span style={{ color: "#94a3b8" }}>Motif…</span>} ▾
          </button>
          {ouvertPop === "motif" && (
            <div ref={popRef} style={popStyle(280)}>
              <div className="picklist" style={{ boxShadow: "0 8px 24px rgba(15,23,42,.18)" }}>
                {motifs.map((mo) => (
                  <button key={mo.id} type="button" className="picklist-item"
                    onClick={() => { setEdit((s) => s ? { ...s, motif_absence_id: mo.id } : s); setOuvertPop(null); }}>
                    <span style={{ width: 12, height: 12, borderRadius: 3, background: mo.couleur || "#cbd5e1", border: "1px solid #cbd5e1", flex: "0 0 auto" }} />
                    <strong style={{ minWidth: 44 }}>{mo.code_court}</strong>
                    <span>{mo.libelle}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </td>
        <td style={cellStyle}>
          <button type="button" onClick={(e) => openPop("cal", e)} onMouseDown={(e) => e.stopPropagation()}
            style={{ ...trig, background: "#fff", color: "#1f2937", whiteSpace: "nowrap" }} title="Choisir la période">
            {edit.debut && edit.fin ? periodeTxt : <span style={{ color: "#94a3b8" }}>Dates…</span>} 📅
          </button>
          {ouvertPop === "cal" && (
            <div ref={popRef} style={{ ...popStyle(544), boxShadow: "0 8px 24px rgba(15,23,42,.18)", borderRadius: 10 }}>
              <DateRangePicker
                mois={2}
                value={{ debut: edit.debut || null, fin: edit.fin || null }}
                onChange={(p) => {
                  setEdit((s) => s ? { ...s, debut: p.debut ?? "", fin: p.fin ?? "" } : s);
                  if (p.debut && p.fin) setOuvertPop(null);
                }}
              />
            </div>
          )}
        </td>
        <td style={{ ...cellStyle, textAlign: "right" }}>
          {edit.debut && edit.fin ? nbJours(edit.debut, edit.fin) : "—"}
        </td>
        <td style={cellStyle}>
          <input
            value={edit.commentaire}
            onChange={(e) => setEdit((s) => s ? { ...s, commentaire: e.target.value } : s)}
            placeholder="Commentaire"
            style={{ width: "100%", fontSize: 13, padding: "2px 6px" }}
          />
        </td>
        <td style={{ ...cellStyle, textAlign: "right", whiteSpace: "nowrap" }}>
          <button type="button" className="iconbtn save" disabled={enCours} onClick={verifierEtEnregistrer} title="Enregistrer">
            {enCours ? "…" : <SaveIcon />}
          </button>
          <button type="button" className="iconbtn ghost" onClick={annulerEdition} title="Annuler">✕</button>
        </td>
      </tr>
    );
  }

  // Impression (2026-12-11) : le tableau tel qu'il est filtré, avec les filtres
  // en tête ; filtres, boutons et colonne d'actions masqués sur papier.
  const noms = <T,>(valeur: string, liste: T[], cle: (x: T) => string, lib: (x: T) => string) =>
    lireListe(valeur).map((v) => { const x = liste.find((y) => cle(y) === v); return x ? lib(x) : v; }).join(", ");
  const filtresImprimes = [
    fNom ? `Nom « ${fNom} »` : "",
    fAtelier ? `Service ${noms(fAtelier, ateliers, (a) => a.id, (a) => a.nom)}` : "Tous services",
    fEquipe ? `Équipe ${noms(fEquipe, equipes, (e) => e.id, (e) => e.nom)}` : "",
    fContrat ? `Contrat ${noms(fContrat, contrats, (c) => c.code, (c) => c.libelle)}` : "",
    fMotifs.length ? `Motif ${noms(ecrireListe(fMotifs), motifsVue, (m) => m.id, (m) => m.libelle)}` : "",
    fDu || fAu ? `Période ${fDu ? fmtDate(fDu) : "…"} → ${fAu ? fmtDate(fAu) : "…"}` : "",
  ].filter(Boolean).join(" · ");
  const editionImpr = new Date().toLocaleDateString("fr-FR");
  // A4 PORTRAIT : page nommée posée sur <body> le temps de l'impression (comme le
  // Placement), `afterprint` la retire.
  const imprimer = () => {
    document.body.classList.add("print-abs");
    const fin = () => { document.body.classList.remove("print-abs"); window.removeEventListener("afterprint", fin); };
    window.addEventListener("afterprint", fin);
    window.print();
  };

  return (
    // `print-flow` : le tableau se scinde d'une page à l'autre (sinon le
    // `break-inside: avoid` des .card le rejetait en page 2 → page blanche en tête).
    <div className="print-flow abs-impr">
      <div className="printonly" style={{ fontSize: 12, marginBottom: 8 }}>
        <strong>Absences</strong> — {filtresImprimes} — {filtered.length} absence{filtered.length > 1 ? "s" : ""}
        <span style={{ float: "right", fontSize: 10, color: "#475569" }}>Édité le {editionImpr}</span>
      </div>
      {/* --- Filtres --- */}
      <div className="card noprint" style={{ marginBottom: 12 }}>
        <div className="toolbar" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
          <div className="field" style={{ flex: "1 1 220px" }}>
            <span>Nom</span>
            <input value={fNom} onChange={(e) => setFNom(e.target.value)} placeholder="🔍 rechercher un nom" />
          </div>
          <div className="field" style={{ flex: "0 0 160px" }}>
            <span>Période — du</span>
            <input type="date" value={fDu} onChange={(e) => setFDu(e.target.value)} />
          </div>
          <div className="field" style={{ flex: "0 0 160px" }}>
            <span>… au</span>
            <input type="date" value={fAu} onChange={(e) => setFAu(e.target.value)} />
          </div>
          {(fNom || fAtelier || fEquipe || fMotifs.length > 0 || fDu || fAu) && (
            <button type="button" className="btn-sm btn-ghost" style={{ width: "auto", padding: "6px 12px", marginBottom: 2 }} onClick={() => { setFNom(""); setFAtelier(""); setFEquipe(""); setFMotifs([]); setFDu(""); setFAu(""); }}>
              Réinitialiser
            </button>
          )}
          <span className="muted" style={{ marginLeft: "auto", fontSize: 12, fontWeight: 600 }}>
            {filtered.length === initial.length ? `${initial.length} absence${initial.length > 1 ? "s" : ""}` : `${filtered.length} / ${initial.length}`}
          </span>
          {/* Retour Planning avec les filtres LIVE (URL-syncés). Reste dans le
              client component : un lien côté serveur serait figé à l'arrivée. */}
          <Link href={retourHref} className="navlink" style={{ marginLeft: 12 }}>
            &larr; Planning
          </Link>
        </div>

        <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
          {limite
            ? `Périodes terminées depuis le ${limite.split("-").reverse().join("/")} ou à venir (12 derniers mois).`
            : "Tout l'historique des absences."}{" "}
          <Link href={historiqueHref} prefetch={false}>
            {limite ? "Afficher tout l'historique" : "Revenir aux 12 derniers mois"}
          </Link>
        </div>

        {/* Service : un clic, avec le nombre d'absences de chacun. */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          <span className="muted" style={{ fontSize: 13, minWidth: 54 }}>Service</span>
          <div className="segments" style={{ flexWrap: "wrap" }}>
            <button type="button" className={fAtelier === "" ? "seg active" : "seg"} onClick={() => setFAtelier("")}>
              Tous
            </button>
            {ateliers.map((a) => (
              <button key={a.id} type="button" className={estChoisi(fAtelier, a.id) ? "seg active" : "seg"} onClick={(e) => setFAtelier(choix(fAtelier, a.id, e))} title="Ctrl+clic : sélection multiple">
                {a.nom} <span style={{ opacity: 0.7 }}>({parService.get(a.id) ?? 0})</span>
              </button>
            ))}
          </div>
        </div>

        {/* Équipe : un clic, avec le nombre d'absences de chacune. */}
        {equipes.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <span className="muted" style={{ fontSize: 13, minWidth: 54 }}>Équipe</span>
            <div className="segments" style={{ flexWrap: "wrap" }}>
              <button type="button" className={fEquipe === "" ? "seg active" : "seg"} onClick={() => setFEquipe("")}>
                Toutes
              </button>
              {equipes.map((e) => (
                <button key={e.id} type="button" className={estChoisi(fEquipe, e.id) ? "seg active" : "seg"} onClick={(ev) => setFEquipe(choix(fEquipe, e.id, ev))} title="Ctrl+clic : sélection multiple">
                  {e.nom} <span style={{ opacity: 0.7 }}>({parEquipe.get(e.id) ?? 0})</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Type de contrat (CDI, intérim…) : un clic, avec le nombre d'absences de chacun. */}
        {contrats.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <span className="muted" style={{ fontSize: 13, minWidth: 54 }}>Contrat</span>
            <div className="segments" style={{ flexWrap: "wrap" }}>
              <button type="button" className={fContrat === "" ? "seg active" : "seg"} onClick={() => setFContrat("")}>
                Tous
              </button>
              {contrats.map((c) => (
                <button key={c.code} type="button" className={estChoisi(fContrat, c.code) ? "seg active" : "seg"} onClick={(e) => setFContrat(choix(fContrat, c.code, e))} title="Ctrl+clic : sélection multiple">
                  {c.libelle} <span style={{ opacity: 0.7 }}>({parContrat.get(c.code) ?? 0})</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Motifs : pastilles de leur couleur, plusieurs à la fois. */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          <span className="muted" style={{ fontSize: 13, minWidth: 54 }}>Motif</span>
          {motifsVue
            .filter((m) => (parMotif.get(m.id) ?? 0) > 0 || fMotifs.includes(m.id))
            .map((m) => {
              const actif = fMotifs.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={actif}
                  onClick={() => basculerMotif(m.id)}
                  title={m.libelle}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    width: "auto",
                    margin: 0,
                    padding: "3px 10px",
                    borderRadius: 999,
                    fontSize: 12.5,
                    cursor: "pointer",
                    color: "var(--text)",
                    background: actif ? "#eef2ff" : "#fff",
                    border: `1px solid ${actif ? "var(--primary)" : "var(--border)"}`,
                    boxShadow: actif ? "inset 0 0 0 1px var(--primary)" : "none",
                    fontWeight: actif ? 700 : 500,
                  }}
                >
                  <span aria-hidden style={{ width: 10, height: 10, borderRadius: 3, background: m.couleur, border: "1px solid rgba(0,0,0,.15)" }} />
                  {m.libelle} <span style={{ opacity: 0.7 }}>({parMotif.get(m.id) ?? 0})</span>
                </button>
              );
            })}
          {fMotifs.length > 0 && (
            <button type="button" className="btn-sm btn-ghost" style={{ width: "auto", margin: 0, color: "var(--text)" }} onClick={() => setFMotifs([])}>
              Tous les motifs
            </button>
          )}
        </div>
      </div>

      {erreur && (
        <div role="alert" className="noprint" style={{ margin: "0 0 10px", padding: "8px 12px", borderRadius: 8, background: "#fef2f2", color: "#991b1b", border: "1px solid #fecaca", fontSize: 13, fontWeight: 600 }}>
          {erreur}
          <button type="button" onClick={() => setErreur(null)} style={{ float: "right", background: "transparent", border: "none", color: "#991b1b", cursor: "pointer", width: "auto", margin: 0, padding: 0, fontSize: 14 }}>✕</button>
        </div>
      )}

      <div className="noprint" style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 8 }}>
        {canEdit && !edit && (
          <button type="button" className="btn-sm" onClick={commencerNouveau} style={{ width: "auto", margin: 0 }}>
            + Déclarer une absence
          </button>
        )}
        {/* Imprimante à droite de la ligne (2026-12-11). */}
        <span style={{ marginLeft: "auto" }} />
        <button
          type="button"
          onClick={imprimer}
          title="Imprimer le tableau tel qu'il est filtré (A4 portrait)"
          aria-label="Imprimer le tableau"
          style={{
            width: 30, height: 30, boxSizing: "border-box", flex: "none",
            display: "inline-flex", alignItems: "center", justifyContent: "center",
            margin: 0, padding: 0, lineHeight: 1,
            border: "1px solid var(--border)", borderRadius: 8, background: "#fff", color: "#1d4ed8", cursor: "pointer",
          }}
        >
          <PrintIcon size={18} />
        </button>
      </div>

      {/* --- Table --- */}
      <div className="card">
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left", padding: "6px" }}>Personne</th>
              <th style={{ textAlign: "left", padding: "6px" }}>Motif</th>
              <th style={{ textAlign: "left", padding: "6px" }}>Période</th>
              <th style={{ textAlign: "right", padding: "6px", width: 60 }}>Jours</th>
              <th className="abs-cmt" style={{ textAlign: "left", padding: "6px" }}>Commentaire</th>
              <th className="noprint" style={{ padding: "6px", width: 110 }}></th>
            </tr>
          </thead>
          <tbody>
            {edit && edit.mode === "new" && LigneEdition()}
            {filtered.map((a) => {
              const enEdition = edit?.mode === "existing" && edit.absence_id === a.absence_id && a.absence_id != null;
              if (enEdition) return <React.Fragment key={`edit-${a.key}`}>{LigneEdition()}</React.Fragment>;
              return (
                <tr key={a.key}>
                  <td style={cellStyle}>{a.label}</td>
                  <td style={cellStyle}><MotifChip id={a.motif_absence_id} /></td>
                  <td style={{ ...cellStyle, whiteSpace: "nowrap" }} title={a.motif_absence_id === MOTIF_TP ? "Temps partiel posé au Planning (à modifier au Planning)" : a.declaree ? "Période déclarée" : "Saisie au planning, jour par jour"}>
                    {a.debut === a.fin ? fmtDate(a.debut) : `${fmtDate(a.debut)} → ${fmtDate(a.fin)}`}
                  </td>
                  <td style={{ ...cellStyle, textAlign: "right" }}>{a.jours}</td>
                  <td style={cellStyle} className={a.commentaire ? "abs-cmt" : "abs-cmt muted"} title={a.commentaire || undefined}>
                    {a.commentaire || (a.declaree ? "—" : "")}
                  </td>
                  <td className="noprint" style={{ ...cellStyle, textAlign: "right", whiteSpace: "nowrap" }}>
                    {canEdit && a.motif_absence_id !== MOTIF_TP && (
                      <>
                        <button type="button" className="iconbtn edit" onClick={() => commencerEdition(a)} title={a.absence_id ? "Modifier" : "Modifier (re-déclare la période)"}><EditIcon /></button>
                        <button type="button" className="iconbtn del" onClick={() => supprimer(a)} title="Supprimer"><TrashIcon /></button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && !edit && (
              <tr>
                <td colSpan={6} className="muted" style={{ padding: 10 }}>
                  {initial.length === 0 ? "Aucune absence enregistrée." : "Aucun résultat pour ces filtres."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* --- Conflit --- */}
      {conflit && (
        <ModaleDeplacable onClose={() => setConflit(null)} largeur={440} zIndex={200}>
            <h3 className="mdd-drag" style={{ margin: "0 0 8px", color: "#b91c1c", cursor: "grab" }}>⚠ Affectations existantes</h3>
            <p style={{ marginTop: 0, fontSize: 13 }}>
              La personne a déjà des affectations sur poste pour{" "}
              <strong>{conflit.jours.length} jour{conflit.jours.length > 1 ? "s" : ""}</strong>{" "}
              de la période :
            </p>
            <div style={{ maxHeight: 140, overflow: "auto", fontSize: 12, padding: 8, background: "#f8fafc", borderRadius: 6, marginBottom: 12 }}>
              {conflit.jours.map((j) => (<div key={j}>{fmtDate(j)}</div>))}
            </div>
            <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
              Écraser remplace les affectations par l&apos;absence. Annuler ne change rien.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn-sm btn-ghost" onClick={() => setConflit(null)} style={{ width: "auto" }}>Annuler</button>
              <button type="button" className="btn-sm" onClick={conflit.poursuivre} style={{ width: "auto", background: "#dc2626", border: "1px solid #dc2626" }}>Écraser</button>
            </div>
        </ModaleDeplacable>
      )}
    </div>
  );
}
