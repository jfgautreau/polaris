"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { isoDate, addDays, dowMon } from "@/lib/week";
import { confirmerPrefillJour, chargerJour } from "@/lib/prefill-semaine";
import { habValable, habManqueTxt } from "@/lib/habilitations";
import { parseNumeros, libellePlace } from "@/lib/numeros-rotation";
import { styleInterim, estAvecAgence } from "@/lib/interim";
import SlideSwitch from "@/components/SlideSwitch";
import ModaleDeplacable from "@/components/ModaleDeplacable";
import { PrintIcon, OperateurIcon, FillIcon } from "@/components/icons";
import { couleurDeLigne } from "@/lib/ligne-couleurs";
import { GRILLE, feuille, hauteursDisponibles, pdfDuMode, placerPostes, type Bloc, type MiseEnPage, type PdfPlacement } from "@/lib/mise-en-page-pdf";
import JourNav from "./JourNav";
import s from "./placement.module.css";

type Atelier = { id: string; nom: string };
type Equipe = { id: string; nom: string; couleur: string | null };
type Quart = { code: string; libelle: string };
type Poste = { id: string; nom: string; nomCourt: string | null; effectifRequis: number; niveauMin: number; numeroRotation: string | null; imprimable: boolean; attente?: boolean; manager?: boolean };
// `fermee` = ligne fermée dans Ordonnancement (`ouverture_quart.ouverte = false`).
// Depuis 2026-09-09, la ligne reste affichée et plaçable, mais son BESOIN vaut 0 :
// le compteur des tuiles devient « X/0 » et la couverture globale n'en tient plus
// compte. La fermeture ne bloque plus la saisie (l'ordo pilote un besoin, pas une
// visibilité). Optionnel : `undefined` = ligne ouverte (rétro-compatibilité).
type Group = { ligneId: string; ligneNom: string; postes: Poste[]; fermee?: boolean; couleur?: string | null };
type Personne = { id: string; nom: string; prenom: string; equipe_id: string | null; atelier_id: string | null; type_contrat: string; couleur: string | null; editable: boolean };
// `operateurs` (0083) : motif montré sur le « PDF pour Affich. » (choix des RH).
type Motif = { id: string; code: string; libelle: string; couleur: string; texte?: string; operateurs?: boolean };

// Pseudo-atelier de la vue Absences (valeur du parametre ?atelier=).
const VUE_ABSENCES = "absences";

const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Affichage compact : NOM P.
// Nom + prénom complet (2026-11-05, ex-« NOM P. ») : trop long pour la case, le
// prénom passe à la ligne d’un bloc — jamais rogné (cf. NomPrenom).
const label = (p: { nom: string; prenom: string }) => (p.prenom ? `${p.nom} ${p.prenom}` : p.nom);
function NomPrenom({ p }: { p: { nom: string; prenom: string } }) {
  return (
    <>
      {p.nom}
      {p.prenom ? <> <span style={{ whiteSpace: "nowrap" }}>{p.prenom}</span></> : null}
    </>
  );
}
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const jourLabel = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${JOURS[(dt.getDay() + 6) % 7]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
};
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
// Date en toutes lettres pour l'en-tête des PDF : ["Lundi", "7 octobre 2026"]
// (le jour de la semaine est mis en gras à part).
const jourLong = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return [JOURS[(dt.getDay() + 6) % 7], `${d} ${MOIS[m - 1]} ${y}`];
};

export default function PlacementBoard({
  title,
  jour,
  quart,
  atelierId,
  ateliers,
  equipes,
  quarts,
  quartLib,
  groups,
  personnes,
  placeInit,
  autreQuart: autreQuartInit,
  matrice,
  motifs,
  equipesParQuart = {},
  habPoste = {},
  habComp = {},
  habPers = {},
  vueAbsences = false,
  numeroInit = {},
  commentaires = {},
  heures = {},
  coupures = {},
  quartOuvert = true,
  siteNom = "",
  misesEnPage = {},
  tpIds = [],
  horsPlan = {},
  openDays = [],
  winStart,
  winEnd,
  conducteurIds = [],
  agenceCodes = ["INTERIM"],
  quartBandeau,
  canPrefill = false,
  formations = {},
}: {
  title?: ReactNode;
  jour: string;
  quart: string;
  atelierId: string;
  ateliers: Atelier[];
  equipes: Equipe[];
  quarts: Quart[];
  quartLib: Record<string, string>;
  groups: Group[];
  personnes: Personne[];
  placeInit: Record<string, string>;
  autreQuart: Record<string, string>;
  matrice: Record<string, number>;
  motifs: Motif[];
  // Équipes travaillant chaque quart ce jour-là (quart fixe + rotation datée).
  equipesParQuart?: Record<string, string[]>;
  habPoste?: Record<string, string[]>; // poste -> habilitations exigees
  habComp?: Record<string, string>; // habilitation -> nom
  habPers?: Record<string, string>; // `${personne}:${habilitation}` -> echeance ("" = sans echeance)
  vueAbsences?: boolean; // pseudo-atelier « Absences » : photo transverse, pas de plan
  numeroInit?: Record<string, string>; // personne -> numero de rotation occupe
  // Commentaire du jour par personne (horaire_exception.motif) : affiché à côté
  // du nom dans les PDF (« PDF pour Affich. » et « PDF Manager »).
  commentaires?: Record<string, string>;
  // Heures de chacun au poste ce jour-là (« 05:00-12:30 »), pour le « PDF pour Affich. + heures ».
  heures?: Record<string, string>;
  // Coupure de 11 h non respectée (2026-12-08, calcul serveur) : personne -> valeur
  // de sa case au chargement + texte. Affichée tant que la case garde cette valeur.
  coupures?: Record<string, { v: string; texte: string }>;
  quartOuvert?: boolean; // le quart est-il ouvert ce jour-la (Ordonnancement) ?
  siteNom?: string; // multi-tenant : nom d'usine dans le pied de page du PDF
  // Mises en page enregistrées de ce service, par PDF (écran « Mise en page PDF », 0094).
  misesEnPage?: Partial<Record<PdfPlacement, MiseEnPage>>;
  tpIds?: string[]; // personnes en temps partiel (indisponibles) ce jour-la
  // Placés sur ce quart sur un poste qu'aucun plan ne dessine (ne tourne pas sur ce
  // quart, désactivé, fermé) : personne -> { poste, libellé }. Jamais masqués.
  horsPlan?: Record<string, { posteId: string; libelle: string }>;
  openDays?: string[]; // jours (iso) avec au moins une ligne ouverte (quart courant)
  winStart?: string; // borne basse de la fenêtre d'ouverture (calendrier)
  winEnd?: string; // borne haute
  // Personnes ayant AU MOINS UNE compétence (niveau ≥ 1) sur AU MOINS UN poste
  // `categorie = 'conducteur'` actif — calcul serveur. Utilisé par la bascule
  // « Conducteurs » du filtre : quand elle est active, on ne montre que ces
  // personnes. La recherche par nom passe outre, comme pour équipe/atelier.
  conducteurIds?: string[];
  // Codes de contrat pilotés par agence (drapeau avec_agence, 0072) : surlignés
  // en jaune (intérim + CDI intérimaire…).
  agenceCodes?: string[];
  // Bandeau plein-largeur de rappel du QUART en cours d'édition (même composant
  // que le Planning, cf. src/app/planning/QuartBandeau.tsx) : couleur = quart.couleur
  // (migration 0068). Rendu pré-calculé côté serveur et passé en prop, comme le
  // Planning — le board ne lit pas quart.couleur lui-même.
  quartBandeau?: ReactNode;
  // Écriture complète (droit Planning ou Placement, jamais le chef d'équipe) :
  // affiche le bouton « Pré-affectation » du jour, du service et du quart affichés.
  canPrefill?: boolean;
  // Formation sur poste (0100) : poste -> personnes en formation dessus ce jour,
  // sur ce quart (calcul serveur, src/lib/formation-poste.ts). Affichées dans la
  // tuile, hors effectif, sans numéro, non déplaçables.
  formations?: Record<string, { pid: string; motifId: string }[]>;
}) {
  const router = useRouter();
  const [place, setPlace] = useState<Record<string, string>>(placeInit);
  // Numero de rotation occupe par chaque personne (cle absente = poste sans numero).
  const [numero, setNumero] = useState<Record<string, string>>(numeroInit);
  const [autreQuart, setAutreQuart] = useState<Record<string, string>>(autreQuartInit);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  // « Pré-affectation » de la VUE affichée (2026-11-27) : ce jour, ce service, ce
  // quart seulement — les titulaires d'un poste fixe y sont placés ; au premier
  // jour initialisé d'une semaine, ses TP sont posés en entier (cf. src/lib/prefill-semaine.ts).
  const [prefillEnCours, setPrefillEnCours] = useState(false);
  // Comme la semaine du Planning : du lundi au vendredi.
  const jourOuvre = dowMon(jour) <= 4;
  const vueLabel = `${ateliers.find((a) => a.id === atelierId)?.nom ?? "ce service"} · ${quartLib[quart] ?? quart} · ${jour.split("-").reverse().join("/")}`;
  async function preAffecterLeJour() {
    if (prefillEnCours) return;
    if (!confirmerPrefillJour(vueLabel)) return;
    setPrefillEnCours(true);
    const res = await chargerJour(jour, atelierId, quart, vueLabel);
    // Le board garde son état local (useState des props) : on recharge la page
    // pour montrer les affectations créées.
    if (res === "charge") window.location.reload();
    else setPrefillEnCours(false);
  }
  // Recherche et equipe PORTEES PAR L'URL (?search= / ?equipe=, 2026-09-28) : elles
  // survivent au changement de jour / quart / plan (le board est remonte, cf. `key`
  // dans page.tsx) et voyagent avec le menu (report contextuel, cf. MainNav).
  const urlParams = useSearchParams();
  const [search, setSearchState] = useState(() => urlParams.get("search") ?? "");
  // Pre-filtre des noms. Deux formes de valeur :
  //   ""            -> tout le monde
  //   "q:<code>"    -> les equipes qui travaillent ce quart ce jour (fixe + rotation)
  //   "<equipe_id>" -> une equipe precise
  // Par defaut : le quart affiche, donc « Fixe matin + A » plutot qu'une seule
  // des deux equipes comme auparavant.
  // En URL, meme dialecte que le Planning : absent = equipes du quart (defaut),
  // `all` = toutes, sinon un id d'equipe.
  const [fEquipe, setFEquipeState] = useState(() => {
    const e = urlParams.get("equipe") ?? "";
    if (e === "all") return "";
    if (e && equipes.some((x) => x.id === e)) return e;
    return `q:${quart}`;
  });
  const equipeUrl = (v: string) => (v === "" ? "all" : v.startsWith("q:") ? "" : v);
  // Ecriture dans l'URL SANS aller-retour serveur : history.replaceState est
  // synchronise par Next avec useSearchParams (le menu voit la valeur a jour).
  const ecrireUrl = (patch: Record<string, string>) => {
    const p = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const qs = p.toString();
    window.history.replaceState(null, "", qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  };
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setSearch = (v: string) => {
    setSearchState(v);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => ecrireUrl({ search: v.trim() }), 400);
  };
  const setFEquipe = (v: string) => {
    setFEquipeState(v);
    ecrireUrl({ equipe: equipeUrl(v) });
  };
  // Plan (service) et quart resolus cote serveur — eventuellement depuis la
  // memoire de session — reportes dans l'URL : le menu les transmet alors aux
  // autres ecrans, et le dernier plan vu est memorise (cookie, cf. MainNav).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if ((atelierId && p.get("atelier") !== atelierId) || p.get("quart") !== quart) {
      ecrireUrl({ atelier: atelierId, quart });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atelierId, quart]);
  // Pre-filtre atelier : celui du plan affiche (elargissable pour aller chercher un renfort).
  const [fAtelier, setFAtelier] = useState(atelierId);
  const [hidePlaced, setHidePlaced] = useState(true);
  // Bascule « Conducteurs » : ne montre que les personnes de `conducteurIds`
  // (au moins une compétence sur un poste conducteur actif). Intersection avec
  // les autres filtres ; la recherche par nom la court-circuite.
  const [onlyCond, setOnlyCond] = useState(false);
  const condSet = useMemo(() => new Set(conducteurIds), [conducteurIds]);
  const agenceSet = useMemo(() => new Set(agenceCodes), [agenceCodes]);
  // Filtre visuel : quand une personne est active (glissee/selectionnee),
  // n'afficher que les postes ou elle est competente (niveau >= min, hors
  // restriction). On garde toujours visibles les postes deja occupes pour
  // permettre de deposer/retirer sans changer de mode. Persistance en
  // localStorage, comme la bascule equivalente du Planning.
  const [hideIncomp, setHideIncomp] = useState(false);
  useEffect(() => {
    if (typeof window !== "undefined" && window.localStorage.getItem("placement.hideIncomp") === "1") setHideIncomp(true);
  }, []);
  const toggleHideIncomp = (v: boolean) => {
    setHideIncomp(v);
    if (typeof window !== "undefined") window.localStorage.setItem("placement.hideIncomp", v ? "1" : "0");
  };
  const [copying, setCopying] = useState(false);
  // Modale de copie : jour source -> jour destination (meme quart).
  const [showCopy, setShowCopy] = useState(false);
  const [copySrc, setCopySrc] = useState("");
  const [copyDst, setCopyDst] = useState("");
  const [drag, setDrag] = useState<string | null>(null); // personne en cours de glissement
  const [sel, setSel] = useState<string | null>(null); // mode clic : personne selectionnee
  const [over, setOver] = useState<string | null>(null); // cible de depot survolee
  // Demande de forcage en attente : habilitation manquante sur le poste vise.
  const [ask, setAsk] = useState<{ persId: string; posteId: string; manque: string[]; numero: string | null } | null>(null);
  // Personne deja placee sur un poste d'un AUTRE quart ce jour-la (409 renvoye
  // par /api/placement/cell). On propose de la retirer de l'autre quart puis de
  // la placer ici, au lieu d'un echec muet (P1c).
  const [askAutreQuart, setAskAutreQuart] = useState<{ persId: string; value: string; num: string | null; forcer: boolean } | null>(null);
  // Visites medicales : le serveur demande une confirmation SANS dire pourquoi
  // (cf. src/lib/visites-placement.ts). Le chef confirme, ou renonce et voit les RH.
  const [askRh, setAskRh] = useState<{ persId: string; value: string; num: string | null; alertes: string[] } | null>(null);
  // Personne ABSENTE ce jour (motif d'absence ou non travaillé) posée sur un poste :
  // le poste remplacerait l'absence de la journée, on demande d'abord (2026-10-20).
  const [askAbsence, setAskAbsence] = useState<{ persId: string; value: string; num: string | null; absence: string } | null>(null);

  const printRef = useRef<HTMLDivElement>(null);
  // En-tête de la feuille (service, équipe, quart, date) : HORS de printInner,
  // donc jamais réduit par `ajusterFeuille()` — un plan dense ne le rapetisse pas.
  const printHeadRef = useRef<HTMLDivElement>(null);
  // La feuille n'est montee QU'AU moment d'imprimer : la garder en permanence
  // doublerait le cout de rendu du plan, deja l'ecran le plus lourd.
  // Deux modes d'impression :
  //  - "ce"    : « PDF Manager » (couleurs + colonne Absents / TP à droite) ;
  //  - "simple": version courte (plan seul, pas de colonne à droite) — utilisée
  //              pour un affichage passé de main en main où la liste des
  //              absents n'a pas d'intérêt et volerait de la place au plan.
  const [prepImpression, setPrepImpression] = useState<false | "ce" | "simple" | "heures">(false);

  const persById = useMemo(() => new Map(personnes.map((p) => [p.id, p])), [personnes]);
  const posteNom = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of groups) for (const po of g.postes) m.set(po.id, po.nom);
    return m;
  }, [groups]);
  const motifById = useMemo(() => new Map(motifs.map((mo) => [mo.id, mo])), [motifs]);

  // `vue` porte la bascule Plan / Absences : l'atelier reste selectionne dans les
  // deux cas, c'est lui qui filtre les absences affichees.
  const go = (patch: Partial<{ atelier: string; date: string; quart: string; vue: string }>) => {
    const params = new URLSearchParams({
      atelier: patch.atelier ?? atelierId,
      date: patch.date ?? jour,
      quart: patch.quart ?? quart,
    });
    const vue = patch.vue !== undefined ? patch.vue : vueAbsences ? VUE_ABSENCES : "";
    if (vue) params.set("vue", vue);
    // Filtres de la colonne des noms : conserves d'un jour / quart / plan a l'autre.
    if (search.trim()) params.set("search", search.trim());
    const eq = equipeUrl(fEquipe);
    if (eq) params.set("equipe", eq);
    router.push(`/placement?${params.toString()}`);
  };

  // Personne "active" (glissee ou selectionnee) -> aide a la competence sur les postes.
  const active = drag ?? sel;
  const niveau = (persId: string, posteId: string) => matrice[`${persId}:${posteId}`] ?? 0;
  const compState = (persId: string, po: Poste): "ok" | "restrict" | "low" => {
    const n = niveau(persId, po.id);
    if (n === -1) return "restrict";
    return n >= po.niveauMin ? "ok" : "low";
  };

  const occupants = (posteId: string) => personnes.filter((p) => place[p.id] === posteId);
  // Occupants d'un numero precis / du poste hors numero.
  const occupantsNum = (posteId: string, num: string) => occupants(posteId).filter((p) => numero[p.id] === num);
  const occupantsSansNum = (posteId: string) => occupants(posteId).filter((p) => !numero[p.id]);

  // Personnes en formation sur ce poste, tant que leur case porte encore le motif
  // (un changement fait à l'écran les retire aussitôt). Jamais comptées.
  const enFormation = (posteId: string) =>
    (formations[posteId] ?? []).flatMap((f) => {
      const p = persById.get(f.pid);
      return p && place[f.pid] === `m:${f.motifId}` ? [{ p, mo: motifById.get(f.motifId) }] : [];
    });
  const chipFormation = ({ p, mo }: { p: Personne; mo: Motif | undefined }) => (
    <span
      key={`f:${p.id}`}
      className={s.chip}
      onClick={(e) => e.stopPropagation()}
      style={{ borderStyle: "dashed", borderColor: mo?.couleur ?? "#94a3b8", cursor: "default", opacity: 0.9 }}
      title={`${p.nom} ${p.prenom} — en formation sur ce poste (${mo?.libelle ?? "formation"}), hors effectif`}
    >
      <span style={{ fontSize: 9, fontWeight: 700, padding: "0 3px", borderRadius: 3, background: mo?.couleur ?? "#e2e8f0", color: mo?.texte ?? "#111827" }}>form.</span>
      <span style={{ fontStyle: "italic" }}><NomPrenom p={p} /></span>
    </span>
  );

  // Numeros du poste (« 12, 15-17 » -> 4 cases). Memorise : parse a chaque cellule
  // serait du gaspillage sur un plan de 80 postes.
  const numerosParPoste = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const g of groups) for (const po of g.postes) m.set(po.id, parseNumeros(po.numeroRotation));
    return m;
  }, [groups]);
  const numerosDe = (po: Poste) => numerosParPoste.get(po.id) ?? [];
  // Places de l'effectif non couvertes par un numero (0 si le poste est assez numerote).
  const placesSansNum = (po: Poste) => Math.max(0, po.effectifRequis - numerosDe(po).length);

  // Pastille d'une personne posee sur un poste. Deux alertes cumulables :
  //   • competence insuffisante (niveau < minimum du poste, restriction incluse)
  //     -> fond rouge ;
  //   • habilitation manquante ou perimee -> fond rouge ET encadre rouge, pour
  //     rester distinguable du simple manque de niveau.
  const chip = (p: Personne, po: Poste) => {
    const mq = habManque(p.id, po.id);
    const cs = compState(p.id, po);
    const sousNiveau = cs !== "ok";
    const alerte = mq.length > 0 || sousNiveau;
    const cp = coupureDe(p.id);
    const raisons = [
      cs === "restrict" ? "restriction sur ce poste" : cs === "low" ? `niveau ${niveau(p.id, po.id)} < ${po.niveauMin} requis` : "",
      mq.length ? `manque : ${mq.join(", ")}` : "",
      cp ? `coupure de 11 h non respectée : ${cp}` : "",
    ].filter(Boolean);
    return (
      <span
        key={p.id}
        className={`${s.chip} ${alerte ? s.alerte : ""} ${mq.length ? s.forced : ""}`}
        draggable={p.editable}
        onDragStart={onDragStartName(p.id)}
        onDragEnd={() => setDrag(null)}
        onClick={(e) => { e.stopPropagation(); clickName(p.id); }}
        style={{ borderColor: mq.length ? "#dc2626" : alerte ? "#fca5a5" : p.couleur ?? "#cbd5e1", outline: sel === p.id ? "2px solid #4f46e5" : undefined, boxShadow: cp ? "inset 0 0 0 2px #ea580c" : undefined }}
        title={raisons.length ? `${p.nom} ${p.prenom}\n⚠ ${raisons.join("\n⚠ ")}` : `${p.nom} ${p.prenom}`}
      >
        <span className={s.dot} style={{ background: p.couleur ?? "#e5e7eb" }} />
        <span style={{ ...styleInterim(p.type_contrat, agenceSet), padding: estAvecAgence(p.type_contrat, agenceSet) ? "0 3px" : 0, boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}><NomPrenom p={p} /></span>
      </span>
    );
  };

  // Habilitations exigees par le poste que la personne n'a pas (ou plus). Recalcule
  // a chaque rendu : un placement force redevient normal des la regularisation.
  const habManque = (persId: string, posteId: string): string[] =>
    (habPoste[posteId] ?? [])
      .filter((cid) => !habValable(habDetenue(persId, cid)))
      .map((cid) => habManqueTxt(habComp[cid] ?? "habilitation", habDetenue(persId, cid)));
  // Coupure de 11 h de la personne ce jour-là ("" = rien), tant que sa case n'a pas changé.
  const coupureDe = (persId: string): string => {
    const c = coupures[persId];
    return c && c.v === (place[persId] ?? "") ? c.texte : "";
  };
  function habDetenue(persId: string, compId: string) {
    const e = habPers[`${persId}:${compId}`];
    return e === undefined ? null : { expiration: e === "" ? null : e };
  }

  // `remplacer` : la personne est placée sur un AUTRE quart ce jour-là ; le serveur
  // remplace cette ligne en UNE écriture (avant le 2026-12-08, on la retirait
  // d'abord : un refus ensuite — coupure de 11 h — lui faisait perdre les deux).
  async function post(persId: string, value: string, forcer = false, num: string | null = null, remplacer = false) {
    const p = persById.get(persId);
    const res = await fetch("/api/placement/cell", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ personne_id: persId, jour, equipe_id: p?.equipe_id ?? null, value, quart, forcer, numero: num, ...(remplacer ? { remplacer: true } : {}) }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      const err = new Error(j.error ?? "Échec de l'enregistrement.") as Error & { autreQuart?: boolean; alertes?: string[] };
      // 409 sur /api/placement/cell = « déjà placée sur un autre quart ce jour-là ».
      if (res.status === 409) err.autreQuart = true;
      // 428 avec `alertesRh` = point a verifier avec les RH, sans detail.
      if (res.status === 428 && Array.isArray(j.alertesRh) && j.alertesRh.length) err.alertes = j.alertesRh as string[];
      throw err;
    }
  }

  const flash = (m: string) => {
    setMsg(m);
    setSaving("error");
    setTimeout(() => {
      setMsg(null);
      setSaving("idle");
    }, 3000);
  };

  async function assign(persId: string, value: string, forcer = false, num: string | null = null, absenceOk = false, remplacer = false) {
    const p = persById.get(persId);
    if (!p?.editable) {
      flash("Vous ne pouvez pas modifier cette personne (hors de votre équipe).");
      return;
    }
    const isPoste = value !== "" && value !== "X" && !value.startsWith("m:");
    // Absente ce jour-là : confirmer avant que le poste ne remplace l'absence. Passé
    // en premier ; les confirmations suivantes (habilitation, RH) rappellent assign
    // avec `forcer`, qui ne redemande donc pas. Changer de motif ou désaffecter ne
    // demande rien : seul un poste efface l'absence.
    const actuel = place[persId] ?? "";
    if (isPoste && !forcer && !absenceOk && (actuel === "X" || actuel.startsWith("m:"))) {
      const absence = actuel === "X" ? "Non travaillé" : motifById.get(actuel.slice(2))?.libelle ?? "absence";
      setAskAbsence({ persId, value, num, absence });
      return;
    }
    // Habilitation manquante : on demande confirmation avant d'ecrire quoi que ce soit.
    if (isPoste && !forcer) {
      const manque = habManque(persId, value);
      if (manque.length) {
        setAsk({ persId, posteId: value, manque, numero: num });
        return;
      }
    }
    const prev = place[persId] ?? "";
    const prevNum = numero[persId];
    const prevAutre = autreQuart[persId];
    setPlace((s2) => ({ ...s2, [persId]: value }));
    setNumero((n) => {
      const c = { ...n };
      if (isPoste && num) c[persId] = num;
      else delete c[persId];
      return c;
    });
    setSaving("saving");
    setMsg(null);
    try {
      // Deja sur un autre quart : le serveur remplace cette affectation (une écriture).
      await post(persId, value, forcer, num, isPoste && (remplacer || !!prevAutre));
      setAutreQuart((a) => {
        const n2 = { ...a };
        delete n2[persId];
        return n2;
      });
      setSaving("saved");
      setTimeout(() => setSaving("idle"), 1000);
    } catch (e) {
      setPlace((s2) => ({ ...s2, [persId]: prev })); // rollback
      setNumero((n) => {
        const c = { ...n };
        if (prevNum) c[persId] = prevNum;
        else delete c[persId];
        return c;
      });
      // Déjà placée sur un autre quart : au lieu d'un échec muet, on propose de la
      // retirer de l'autre quart puis de la poser ici (P1c).
      if ((e as { autreQuart?: boolean }).autreQuart) {
        setSaving("idle");
        setAskAutreQuart({ persId, value, num, forcer });
        return;
      }
      const alertes = (e as { alertes?: string[] }).alertes;
      if (alertes?.length) {
        setSaving("idle");
        setAskRh({ persId, value, num, alertes });
        return;
      }
      setSaving("error");
      setMsg(e instanceof Error ? e.message : "Échec.");
      setTimeout(() => {
        setSaving("idle");
        setMsg(null);
      }, 3500);
    }
  }

  // Confirmation « retirer de l'autre quart » : on repasse par le chemin normal
  // (assign re-vérifie l'habilitation et gère l'optimiste / le rollback) en
  // demandant au serveur de REMPLACER l'affectation de l'autre quart, en une seule
  // écriture : si elle est refusée (coupure de 11 h…), rien n'est perdu.
  async function confirmerAutreQuart() {
    const a = askAutreQuart;
    if (!a) return;
    setAskAutreQuart(null);
    await assign(a.persId, a.value, a.forcer, a.num, false, true);
  }

  // Copier les affectations poste d'un jour vers un autre (meme quart). La destination
  // n'est pas forcement le jour affiche : dans ce cas on y navigue pour montrer le resultat.
  // Impression : la feuille doit tenir sur UNE page A4 paysage (1123 x 794 px a
  // 96 dpi, moins les marges de 8 mm du @page). Aucune regle CSS ne sait « faire
  // rentrer » un contenu : on mesure, puis on met a l'echelle.
  //
  // `transform: scale()` et non `zoom` : zoom refait la mise en page, si bien que
  // la hauteur ne diminue pas proportionnellement — mesure faite, un plan de
  // 96 postes reduit a 53 % occupait encore 802 px de haut, soit toujours deux
  // pages. Une transformation, elle, reduit exactement ce qu'on a mesure.
  //
  // On essaie plusieurs largeurs de feuille : une feuille plus large range les
  // postes sur moins de rangees et autorise une echelle plus grande (sur un plan
  // de 96 postes, 1600 px a 66 % au lieu de 1060 px a 53 %) ; une feuille plus
  // etroite qu'une page permet a l'inverse d'AGRANDIR un petit plan pour qu'il
  // remplisse la feuille au lieu de se tasser dans le coin superieur gauche.
  const LARGEURS_ESSAI = [700, 820, 940, 1060, 1300, 1600, 1900, 2200];
  // Largeurs d'essai pour la sortie A3 (bouton « PDF pour Affich. », mode "simple") : une feuille
  // A3 paysage est bien plus large qu'une A4, on autorise donc des rangées plus
  // larges pour éviter de tasser un plan dense dans le coin supérieur gauche.
  const LARGEURS_ESSAI_A3 = [1000, 1200, 1480, 1800, 2200, 2600, 3000];
  // A4 paysage avec marges 8mm (cf. @page globals.css) = ~1061 × 733 px @ 96dpi.
  // On garde ~7 % de marge de sécurité (1020 × 680) : l'aperçu Chrome/Edge rogne
  // dès que le rendu déborde d'un pixel, et un `scale()` calé au ras du max fait
  // sortir la dernière ligne de la zone imprimable. La version « simple » (plan
  // seul, sans la colonne des absents) exigeait une hauteur plus courte que la
  // version CE au ras des 700 px — on aligne les deux modes sur 680 pour ne pas
  // avoir à distinguer par mode. `.printSheet` recadre en conséquence.
  const PAGE_L = 1020;
  // A3 paysage @ 96dpi avec marges 8mm = ~1527 × 1062 px. Même logique de marge de
  // sécurité que l'A4 : feuille 1480 × 980 (cf. `.printSheet[data-mode="simple"]`),
  // contenu mis à l'échelle sur une cible plus courte (920) → ~60 px de marge
  // interne (cf. L42, ne PAS aligner la cible sur la hauteur de feuille).
  const PAGE_L_A3 = 1480;
  const PAGE_H_A3 = 920;
  // Cible de HAUTEUR pour la mise à l'échelle. ⚠️ VOLONTAIREMENT plus courte que
  // la hauteur de `.printSheet` (650) : le contenu mis à l'échelle (≤ 600) laisse
  // ~50 px de marge INTERNE dans la feuille. Sans cet écart, le rendu imprimé —
  // toujours un peu plus haut que la mesure faite en media screen — débordait la
  // feuille (overflow:hidden) et rognait la dernière ligne des plans denses.
  const PAGE_H = 600;
  // PDF Manager en A4 PORTRAIT (zone imprimable ~733 × 1062 px) : feuille
  // 700 × 990, cible de hauteur 930 — même marge de sécurité que les autres.
  // Retenu quand il donne une plus grande échelle que le paysage (service aux
  // lignes peu nombreuses mais longues, colonne des absents chargée…).
  const PAGE_L_P = 700;
  const PAGE_H_P = 930;
  const LARGEURS_ESSAI_P = [460, 560, 660, 760, 880, 1000, 1200];
  // PDF pour Affich. en A3 PORTRAIT (zone imprimable ~1062 × 1527 px) : feuille
  // 1020 × 1480, cible de hauteur 1420. Même règle : retenu s'il imprime plus grand.
  const PAGE_L_A3P = 1020;
  const PAGE_H_A3P = 1420;
  const LARGEURS_ESSAI_A3P = [700, 820, 1000, 1200, 1480, 1800, 2200];
  // Borne haute de l'agrandissement : au-dela, un plan de deux lignes donne des
  // pavés demesurés pour rien.
  const ECHELLE_MAX = 1.6;

  // Meilleure largeur d'essai pour une page donnée : échelle la plus grande.
  function meilleureLargeur(pageL: number, pageHBrute: number, largeurs: number[]) {
    const el = printRef.current!;
    // L'en-tête, à taille fixe au-dessus du plan, prend sa part de la hauteur.
    const pageH = pageHBrute - (printHeadRef.current?.offsetHeight ?? 0);
    let meilleur = { f: 0, w: pageL };
    for (const w of largeurs) {
      el.style.width = `${w}px`;
      const f = Math.min(ECHELLE_MAX, pageL / w, pageH / el.scrollHeight);
      if (f > meilleur.f) meilleur = { f, w };
    }
    return meilleur;
  }

  // Mesure le plan en paysage ET en portrait (A4 pour le Manager, A3 pour le
  // PDF pour Affich.) et retient l'orientation qui imprime le plus grand.
  function ajusterFeuille(a3: boolean): "paysage" | "portrait" {
    const el = printRef.current;
    const feuille = el?.parentElement;
    if (!el || !feuille) return "paysage";
    el.style.transform = "none";
    delete feuille.dataset.orient;
    const paysage = a3
      ? meilleureLargeur(PAGE_L_A3, PAGE_H_A3, LARGEURS_ESSAI_A3)
      : meilleureLargeur(PAGE_L, PAGE_H, LARGEURS_ESSAI);
    feuille.dataset.orient = "portrait"; // l'en-tête se mesure à la largeur portrait
    const portrait = a3
      ? meilleureLargeur(PAGE_L_A3P, PAGE_H_A3P, LARGEURS_ESSAI_A3P)
      : meilleureLargeur(PAGE_L_P, PAGE_H_P, LARGEURS_ESSAI_P);
    // Le portrait doit apporter un vrai gain (> 5 %) pour l'emporter.
    let orient: "paysage" | "portrait" = "portrait";
    let meilleur = portrait;
    if (!(portrait.f > paysage.f * 1.05)) {
      orient = "paysage";
      meilleur = paysage;
      delete feuille.dataset.orient;
    }
    el.style.width = `${meilleur.w}px`;
    el.style.transform = `scale(${meilleur.f})`;
    return orient;
  }

  // Mise en page enregistrée (grille de 15 × 15) : la feuille garde ses
  // proportions ; si un bloc reçoit plus de contenu que sa place, TOUTE la page
  // rétrécit. On agrandit la zone d'un facteur k (le texte garde sa taille, il a
  // donc proportionnellement plus de place), puis on la ramène à la feuille par
  // scale(1/k). k part de 1 et suit le bloc le plus à l'étroit ; il peut descendre
  // jusqu'à 1/ECHELLE_MAX quand tout est large (texte agrandi).
  function ajusterGrille(mep: MiseEnPage) {
    const el = printRef.current;
    if (!el) return;
    const { l, utileH } = feuille(mep.format, mep.orientation);
    let k = 1;
    const mesurer = () => {
      let r = 0;
      el.querySelectorAll<HTMLElement>("[data-mep-bloc]").forEach((b) => {
        const c = b.querySelector<HTMLElement>("[data-mep-contenu]") ?? (b.firstElementChild as HTMLElement | null);
        if (!c || !b.clientHeight || !b.clientWidth) return;
        // Bas du contenu (retrait haut compris) rapporté à la hauteur de sa case.
        r = Math.max(r, (c.offsetTop + c.offsetHeight + 2) / b.clientHeight, c.scrollWidth / b.clientWidth);
      });
      // Lignes imprimées sous la grille : la zone entière ne doit pas déborder.
      r = Math.max(r, el.scrollHeight / el.clientHeight);
      return r || 1;
    };
    const poser = () => {
      el.style.transform = "none";
      el.style.width = `${l * k}px`;
      el.style.height = `${utileH * k}px`;
    };
    // 1) Tout est large : on agrandit (une fois), sans dépasser ECHELLE_MAX.
    poser();
    const r0 = mesurer();
    if (r0 < 1) {
      k = Math.max(1 / ECHELLE_MAX, r0);
      poser();
    }
    // 2) Puis on élargit la zone tant qu'un bloc déborde (k ne fait que croître).
    for (let i = 0; i < 10; i++) {
      const r = mesurer();
      if (r <= 1) break;
      k *= r * 1.01;
      poser();
    }
    el.style.transform = `scale(${1 / k})`;
  }

  // La feuille doit etre montee (donc mesurable) avant d'ouvrir la boite d'impression.
  // Le bouton « PDF pour Affich. » (mode "simple") imprime en A3 : on pose `print-a3` sur <body>
  // (bascule la page nommée `plcA3` de globals.css) le temps de l'impression, puis
  // on retire la classe. Le « PDF Manager » (mode "ce") reste en A4.
  useEffect(() => {
    if (!prepImpression) return;
    // « PDF pour Affich. + heures » = même feuille (A3) avec l'horaire de chacun.
    const a3 = prepImpression !== "ce";
    const mep = misesEnPage[pdfDuMode(prepImpression)];
    let classe: string | null;
    if (mep) {
      // Mise en page enregistrée : format et orientation imposés par elle.
      ajusterGrille(mep);
      classe = feuille(mep.format, mep.orientation).classe;
    } else {
      // Paysage ou portrait selon ce qui imprime le plus grand ; la classe posée
      // sur <body> choisit la page nommée de globals.css (format papier réel).
      const portrait = ajusterFeuille(a3) === "portrait";
      classe = a3 ? (portrait ? "print-a3p" : "print-a3") : portrait ? "print-a4p" : null;
    }
    if (classe) document.body.classList.add(classe);
    window.print();
    if (classe) document.body.classList.remove(classe);
    setPrepImpression(false);
  });

  const imprimer = (mode: "ce" | "simple" | "heures" = "ce") => setPrepImpression(mode);

  const copyImpossible = copying || !copySrc || !copyDst || copySrc === copyDst;

  async function copyDates(src: string, dst: string, mode: "ecraser" | "completer") {
    if (!src || !dst || src === dst) {
      flash("Choisissez deux dates différentes.");
      return;
    }
    setCopying(true);
    setSaving("saving");
    setMsg(null);
    try {
      const res = await fetch("/api/placement/copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: src, cible: dst, quart, mode }),
      });
      const j = (await res.json().catch(() => ({}))) as { rows?: { personne_id: string; poste_id: string }[]; copied?: number; absencesConservees?: number; dejaPlacees?: number; horsCycle?: number; inactives?: number; coupures?: { personne_id: string; texte: string }[]; error?: string };
      if (!res.ok) throw new Error(j.error ?? "Échec de la copie.");
      setShowCopy(false);
      // Non recopiés pour la coupure de 11 h : nommés (avant une éventuelle navigation).
      const coupures = j.coupures ?? [];
      if (coupures.length) {
        const nom = (pid: string) => {
          const p = persById.get(pid);
          return p ? `${p.nom} ${p.prenom}` : "?";
        };
        window.alert(
          `${coupures.length} affectation(s) non recopiée(s) : coupure de 11 h non respectée.` +
            coupures.map((c) => `\n• ${nom(c.personne_id)} : ${c.texte}`).join(""),
        );
      }
      if (dst !== jour) {
        go({ date: dst });
        return;
      }
      setPlace((p) => {
        const n = { ...p };
        for (const r of j.rows ?? []) n[r.personne_id] = r.poste_id;
        return n;
      });
      setAutreQuart((a) => {
        const n = { ...a };
        for (const r of j.rows ?? []) delete n[r.personne_id];
        return n;
      });
      setSaving("saved");
      setMsg(
        `${j.copied ?? 0} affectation(s) copiée(s).` +
          (j.absencesConservees ? ` ${j.absencesConservees} absence(s) conservée(s).` : "") +
          (j.dejaPlacees ? ` ${j.dejaPlacees} déjà placée(s) conservée(s).` : "") +
          (j.horsCycle ? ` ${j.horsCycle} non recopiée(s) : poste ne tournant pas sur ce quart.` : "") +
          (j.inactives ? ` ${j.inactives} non recopiée(s) : personne partie ou hors effectif ce jour.` : "")
      );
      setTimeout(() => {
        setSaving("idle");
        setMsg(null);
      }, 2500);
    } catch (e) {
      setSaving("error");
      setMsg(e instanceof Error ? e.message : "Échec.");
      setTimeout(() => {
        setSaving("idle");
        setMsg(null);
      }, 3000);
    } finally {
      setCopying(false);
    }
  }

  // Couverture : positions pourvues / requises (un poste en surnombre ne compte pas double).
  // Une ligne fermée par Ordonnancement compte pour 0 dans le besoin (les personnes
  // déjà placées dessus restent visibles dans leurs tuiles, mais ne comptent pas non
  // plus dans « pourvues » — sinon la couverture pourrait dépasser 100 %).
  const coverage = useMemo(() => {
    let req = 0;
    let cov = 0;
    for (const g of groups) {
      if (g.fermee) continue;
      for (const po of g.postes) {
        req += po.effectifRequis;
        const n = personnes.filter((p) => place[p.id] === po.id).length;
        cov += Math.min(n, po.effectifRequis);
      }
    }
    return { req, cov };
  }, [groups, personnes, place]);

  // Clic (secours tactile / accessibilite) : selectionner un nom puis cliquer une cible.
  function clickName(persId: string) {
    const p = persById.get(persId);
    if (!p?.editable) return;
    setSel((c) => (c === persId ? null : persId));
  }
  function clickTarget(value: string, num: string | null = null) {
    if (!sel) return;
    assign(sel, value, false, num);
    setSel(null);
  }

  // --- Drag & drop natif ---
  const onDragStartName = (persId: string) => (e: React.DragEvent) => {
    const p = persById.get(persId);
    if (!p?.editable) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData("text/plain", persId);
    e.dataTransfer.effectAllowed = "move";
    setDrag(persId);
  };
  const onDrop = (value: string, num: string | null) => (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation(); // une case numerotee est imbriquee dans la tuile du poste
    const persId = e.dataTransfer.getData("text/plain") || drag;
    setOver(null);
    setDrag(null);
    if (persId) assign(persId, value, false, num);
  };
  const overProps = (key: string, value: string, num: string | null = null) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (over !== key) setOver(key);
    },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: onDrop(value, num),
  });

  const isAbsent = (persId: string) => {
    const v = place[persId];
    return v === "X" || (!!v && v.startsWith("m:"));
  };
  // Une personne SANS ÉQUIPE est toujours retenue : intérimaires, renforts et
  // nouveaux arrivants n'ont pas de rattachement, et les filtrer par équipe les
  // faisait disparaître de l'écran alors qu'ils sont précisément ceux qu'on
  // cherche à placer.
  const equipeOk = (p: Personne) => {
    if (!p.equipe_id) return true;
    if (!fEquipe) return true;
    if (fEquipe.startsWith("q:")) return (equipesParQuart[fEquipe.slice(2)] ?? []).includes(p.equipe_id);
    return p.equipe_id === fEquipe;
  };

  // Même règle que la liste : le filtre équipe est court-circuité pour les
  // sans-équipe (equipeOk le fait), mais le filtre atelier porte sur le
  // rattachement RÉEL (atelier_id). Ainsi un intérimaire rattaché à aucun
  // atelier reste visible partout, mais un sans-équipe affecté à un AUTRE
  // atelier ne pollue plus la vue de l'atelier courant.
  const inScope = (p: Personne) =>
    equipeOk(p) && (!p.atelier_id || !fAtelier || p.atelier_id === fAtelier);

  // Set des personnes TP ce jour-là (indisponibles). Calculé une fois pour être
  // partagé par le filtre « à placer » (les TP en sont retirés) et par la carte
  // « Temps partiel » du volet Absences (où ils apparaissent regroupés).
  const tpSetPourListe = useMemo(() => new Set(tpIds), [tpIds]);
  // Placé hors plan : vrai tant que la personne occupe ENCORE le poste repéré par le
  // serveur (un retrait ✕ ou un déplacement vers un poste du plan l'efface).
  const estHorsPlan = (pid: string) => !!horsPlan[pid] && place[pid] === horsPlan[pid].posteId;
  const nbHorsPlan = personnes.filter((p) => estHorsPlan(p.id)).length;

  // Liste des noms filtree + regroupee : a placer -> absents -> sur poste -> autre quart.
  // Une recherche cherche dans TOUT l'effectif : les pre-filtres equipe/atelier ne sont
  // qu'un confort de depart, ils ne doivent pas cacher le nom qu'on tape.
  const shown = useMemo(() => {
    const q = norm(search.trim());
    const list = personnes.filter((p) => {
      // Placé hors plan : JAMAIS masqué (ni par les pré-filtres, ni par « Masquer
      // les placés ») — sinon la personne n'apparaît nulle part.
      const hp = estHorsPlan(p.id);
      if (q) {
        if (!norm(`${p.nom} ${p.prenom}`).includes(q)) return false;
      } else if (hp) {
        return true;
      } else {
        if (!equipeOk(p)) return false;
        if (p.atelier_id && fAtelier && p.atelier_id !== fAtelier) return false;
        // Bascule Conducteurs : intersection avec équipe/atelier. La recherche
        // par nom (q) court-circuite ce filtre, cohérent avec les autres.
        if (onlyCond && !condSet.has(p.id)) return false;
        // TP du jour SANS placement : indisponible → invisible dans « à placer »
        // (elle apparaît dans la carte « Temps partiel » du volet Absences).
        // Un TP DÉJÀ placé reste visible pour permettre le retrait (rank=2).
        if (tpSetPourListe.has(p.id) && !place[p.id] && !autreQuart[p.id]) return false;
      }
      // « Masquer les placés » ne s'applique PAS pendant une recherche : chercher un
      // nom doit le trouver, qu'il soit placé ou non (son statut dit où il est).
      if (hidePlaced && !q && (place[p.id] || autreQuart[p.id]) && !hp) return false;
      return true;
    });
    const rank = (p: Personne) => {
      if (estHorsPlan(p.id)) return -1; // en tête : à traiter
      const v = place[p.id];
      if (v && v !== "X" && !v.startsWith("m:")) return 2; // sur poste
      if (v === "X" || v?.startsWith("m:")) return 1; // absent
      if (autreQuart[p.id]) return 3; // autre quart
      return 0; // a placer
    };
    return [...list].sort((a, b) => rank(a) - rank(b) || `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`));
  }, [personnes, search, fEquipe, fAtelier, place, autreQuart, hidePlaced, onlyCond, condSet, tpSetPourListe, horsPlan]);

  // Vue Absences : une carte par motif d'absence, plus « Non travaillé ».
  // Restreinte a l'atelier affiche. Les personnes dont l'atelier n'est pas
  // renseigne sont TOUJOURS montrees : une absence ne doit pas disparaitre du
  // point du matin a cause d'une fiche incomplete.
  // Absents de l'atelier pour la FEUILLE IMPRIMEE : calcules quelle que soit la vue
  // a l'ecran (on imprime aussi bien depuis le plan), et motifs vides ecartes pour
  // ne pas gaspiller la colonne.
  const absPrint = useMemo(() => {
    const tri = (a: Personne, b: Personne) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`);
    const dansAtelier = (p: Personne) => !atelierId || !p.atelier_id || p.atelier_id === atelierId;
    const gensDe = (v: string) => personnes.filter((p) => place[p.id] === v && dansAtelier(p)).sort(tri);
    // Temps partiel : personnes indisponibles ce jour-là NON déjà placées ou
    // marquées absentes (celles-ci figurent déjà dans le plan ou sous leur motif).
    const gensTp = personnes.filter((p) => tpSetPourListe.has(p.id) && dansAtelier(p) && !place[p.id]).sort(tri);
    return [
      ...motifs.map((mo) => ({ key: mo.id, titre: mo.libelle, gens: gensDe(`m:${mo.id}`) })),
      { key: "X", titre: "Non travaillé", gens: gensDe("X") },
      { key: "TP", titre: "Temps partiel", gens: gensTp },
    ].filter((c) => c.gens.length > 0);
  }, [motifs, personnes, place, atelierId, tpSetPourListe]);
  // PDF pour Affich. (avec ou sans heures) : seulement les motifs cochés par
  // les RH dans Param. RH (0083) ; ni « Non travaillé », ni temps partiel.
  // Formation (même repérage par libellé qu'au Planning, où la pendule reste
  // active pour en saisir le sujet) : le commentaire du jour s'imprime sous le
  // nom. Les autres motifs n'impriment jamais de commentaire (il peut être
  // personnel).
  const absPrintOp = useMemo(() => {
    const visibles = new Set(motifs.filter((mo) => mo.operateurs).map((mo) => mo.id));
    const formation = new Set(motifs.filter((mo) => mo.libelle.toLowerCase().includes("formation")).map((mo) => mo.id));
    return absPrint.filter((c) => visibles.has(c.key)).map((c) => ({ ...c, avecCommentaire: formation.has(c.key) }));
  }, [absPrint, motifs]);

  const absCartes = useMemo(() => {
    if (!vueAbsences) return [];
    const tri = (a: Personne, b: Personne) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`);
    const dansAtelier = (p: Personne) => !atelierId || !p.atelier_id || p.atelier_id === atelierId;
    const gensDe = (v: string) => personnes.filter((p) => place[p.id] === v && dansAtelier(p)).sort(tri);
    const cartes: { key: string; titre: string; couleur: string; gens: Personne[]; drop?: string }[] = motifs.map((mo) => ({
      key: mo.id,
      titre: mo.libelle,
      couleur: mo.couleur,
      drop: `m:${mo.id}`,
      gens: gensDe(`m:${mo.id}`),
    }));
    cartes.push({ key: "X", titre: "Non travaillé", couleur: "#6b7280", drop: "X", gens: gensDe("X") });
    // Carte « Temps partiel » (2026-09-09) : personnes TP du jour NON déjà placées
    // ni absentes — mêmes règles que la feuille imprimée. Pas de `drop` (le TP
    // est calculé automatiquement selon `tp_config` + rotation datée, on ne
    // dépose pas manuellement dessus). Couleur violette, cohérente avec le
    // marqueur TP du Planning.
    const gensTp = personnes.filter((p) => tpSetPourListe.has(p.id) && dansAtelier(p) && !place[p.id]).sort(tri);
    cartes.push({ key: "TP", titre: "Temps partiel", couleur: "#7c3aed", gens: gensTp });
    return cartes;
  }, [vueAbsences, motifs, personnes, place, atelierId, tpSetPourListe]);

  const searching = !!search.trim();
  const nbAplacer = personnes.filter((p) => inScope(p) && !place[p.id] && !autreQuart[p.id]).length;
  const nbAbsents = personnes.filter((p) => inScope(p) && isAbsent(p.id)).length;

  const statutOf = (p: Personne): { txt: string; color: string } => {
    if (estHorsPlan(p.id)) return { txt: `⚠ ${horsPlan[p.id].libelle}`, color: "#b45309" };
    const v = place[p.id];
    if (v && v !== "X" && !v.startsWith("m:"))
      return coupureDe(p.id)
        ? { txt: `→ ${posteNom.get(v) ?? "poste"} · ⚠ coupure 11 h`, color: "#c2410c" }
        : { txt: `→ ${posteNom.get(v) ?? "poste"}`, color: "#0d9488" };
    if (v?.startsWith("m:")) return { txt: motifById.get(v.slice(2))?.code ?? "absent", color: "#b45309" };
    if (v === "X") return { txt: "Non travaillé", color: "#6b7280" };
    if (autreQuart[p.id]) return { txt: `sur ${quartLib[autreQuart[p.id]] ?? autreQuart[p.id]}`, color: "#9ca3af" };
    return { txt: "à placer", color: "#dc2626" };
  };

  const saveTxt = saving === "saving" ? "Enregistrement…" : saving === "saved" ? "Enregistré ✓" : saving === "error" ? "Échec" : "";
  const saveColor = saving === "error" ? "var(--danger)" : saving === "saved" ? "var(--ok)" : "var(--muted)";

  // Filtre visuel du plan quand une personne est active + case cochee. On garde
  // toujours visibles les postes deja occupes (par n'importe qui) pour ne pas
  // masquer les erreurs d'affectation existantes.
  const groupsAffiches: Group[] =
    active && hideIncomp
      ? groups
          .map((g) => ({
            ...g,
            postes: g.postes.filter(
              (po) => compState(active, po) === "ok" || occupants(po.id).length > 0,
            ),
          }))
          .filter((g) => g.postes.length > 0)
      : groups;
  // Postes « zone d'attente » (0077, ex. CDT) : hors du plan, dans la colonne
  // « À répartir » entre le plan et les noms — un réservoir de gens pré-affectés que
  // l'on répartit par glisser-déposer. Les feuilles imprimées n'en tiennent pas
  // compte (`groupsImpr` part de `groups` : la colonne « Impr. » seule décide).
  const groupsPlan = groupsAffiches
    .map((g) => ({ ...g, postes: g.postes.filter((po) => !po.attente) }))
    .filter((g) => g.postes.length > 0);
  const postesAttente = groups.flatMap((g) => g.postes.filter((po) => po.attente));
  const filtreVide = active && hideIncomp && groups.length > 0 && groupsPlan.length === 0;

  // Feuille imprimée : on ne garde que les postes marqués « imprimables » au
  // Référentiel (les postes de construction du planning en sont exclus), et on
  // retire les lignes qui n'ont plus aucun poste imprimable. L'écran, lui, montre
  // TOUS les postes (`groups`) — ce filtre ne concerne que le PDF / PDF Manager.
  // Une ligne « tourne » dès qu'une personne est placée sur l'un de ses postes
  // (imprimable ou non). Couleur : celle du Référentiel (0082), à défaut son rang.
  const groupsImpr = groups
    .map((g, i) => ({
      ...g,
      postes: g.postes.filter((po) => po.imprimable),
      tourne: g.postes.some((po) => occupants(po.id).length > 0),
      // Ligne d'encadrement (que des postes manager) : jamais « à l'arrêt ».
      encadrement: g.postes.filter((po) => po.imprimable).every((po) => po.manager),
      couleur: couleurDeLigne(g.couleur, i),
    }))
    .filter((g) => g.postes.length > 0);

  return (
    <div className={s.board}>
      {/* Filtres */}
      <div className={s.filters}>
        {title && <div style={{ alignSelf: "center", marginRight: 4 }}>{title}</div>}
        <div className={s.fitem}>
          <span>Service</span>
          <div className="segments">
            {ateliers.map((a) => (
              <button key={a.id} type="button" className={atelierId === a.id ? "seg active" : "seg"} onClick={() => go({ atelier: a.id })}>
                {a.nom}
              </button>
            ))}
          </div>
        </div>
        <div className={s.fitem}>
          <span>Quart</span>
          <div className="segments">
            {quarts.map((qq) => (
              <button key={qq.code} type="button" className={quart === qq.code ? "seg active" : "seg"} onClick={() => go({ quart: qq.code })}>
                {qq.libelle}
              </button>
            ))}
          </div>
        </div>
        <div className={s.fitem}>
          <span>Jour</span>
          <JourNav
            jour={jour}
            openDays={openDays}
            winStart={winStart ?? isoDate(addDays(new Date(jour + "T00:00"), -90))}
            winEnd={winEnd ?? isoDate(addDays(new Date(jour + "T00:00"), 150))}
            onPick={(d) => go({ date: d })}
          />
        </div>
        <div className={s.fitem}>
          <span>Affichage</span>
          <SlideSwitch
            on={vueAbsences}
            onChange={(v) => go({ vue: v ? VUE_ABSENCES : "" })}
            offLabel="Plan"
            onLabel="Absences"
            offColor="#4f46e5"
            onColor="#b45309"
            width={168}
            title={vueAbsences ? "Revenir au plan du service" : "Voir les absences de ce service"}
          />
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <span title="Positions pourvues / requises sur les postes affichés" style={{ fontSize: 13 }}>
            <strong style={{ color: coverage.cov >= coverage.req ? "var(--ok)" : "#b91c1c" }}>{coverage.cov}/{coverage.req}</strong>
          </span>
          <button
            type="button"
            className={s.navbtn}
            disabled={copying}
            onClick={() => { setCopySrc(isoDate(addDays(new Date(jour + "T00:00"), -1))); setCopyDst(jour); setShowCopy(true); }}
            title="Copier les affectations d'un jour vers un autre (même quart)"
          >
            Copier…
          </button>
          {canPrefill && !vueAbsences && (
            <button
              type="button"
              className={s.navbtn}
              disabled={prefillEnCours || !jourOuvre}
              onClick={preAffecterLeJour}
              title={jourOuvre ? `Placer sur leur poste fixe les titulaires de ${vueLabel} — ce jour, ce service et ce quart seulement, sans écraser ce qui est déjà saisi. Au premier jour initialisé d'une semaine, les temps partiels de toute la semaine sont posés aussi.` : "La pré-affectation se fait du lundi au vendredi"}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, opacity: prefillEnCours || !jourOuvre ? 0.6 : 1 }}
            >
              <FillIcon size={15} /> {prefillEnCours ? "…" : "Pré-affectation du jour"}
            </button>
          )}
          <button
            type="button"
            className={s.navbtn}
            onClick={() => imprimer("ce")}
            title="PDF Manager : plan avec surnombre et hors compétence en couleur, sans couleur de ligne, + colonne « Absents / TP » à droite (1 page A4 paysage)"
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <PrintIcon size={15} /> PDF Manager
          </button>
          <button
            type="button"
            className={s.navbtn}
            onClick={() => imprimer("simple")}
            title="PDF pour Affich. : plan, couleur des lignes qui tournent, et absents des seuls motifs cochés dans Param. RH (1 page A3 paysage)"
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <PrintIcon size={15} /> PDF pour Affich.
          </button>
          <button
            type="button"
            className={s.navbtn}
            onClick={() => imprimer("heures")}
            title="PDF pour Affich. avec l'horaire de chacun au poste (horaire spécifique du jour, sinon temps partiel, sinon horaire du poste) — 1 page A3 paysage"
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <PrintIcon size={15} /> PDF pour Affich. + heures
          </button>
          <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            <input type="checkbox" checked={hidePlaced} onChange={(e) => setHidePlaced(e.target.checked)} style={{ width: "auto" }} />
            Masquer les placés
          </label>
          <label
            style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 600, cursor: "pointer" }}
            title="N'afficher que les personnes compétentes (niveau ≥ 1) sur au moins un poste conducteur"
          >
            <input type="checkbox" checked={onlyCond} onChange={(e) => setOnlyCond(e.target.checked)} style={{ width: "auto" }} />
            <OperateurIcon size={16} /> Conducteurs
          </label>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              opacity: active ? 1 : 0.55,
            }}
            title={
              active
                ? "N'afficher que les postes où la personne active est compétente"
                : "Sélectionnez ou glissez une personne pour activer ce filtre"
            }
          >
            <input
              type="checkbox"
              checked={hideIncomp}
              onChange={(e) => toggleHideIncomp(e.target.checked)}
              style={{ width: "auto" }}
            />
            Masquer non-compétents
          </label>
          <span style={{ fontSize: 12, fontWeight: 700, minWidth: 90, textAlign: "right", color: saveColor }}>{msg ?? saveTxt}</span>
        </div>
      </div>

      {/* Rappel du quart en cours d'édition (couleur du quart, migration 0068) */}
      {quartBandeau && <div style={{ flex: "0 0 auto", padding: "0 16px" }}>{quartBandeau}</div>}

      {/* Corps : plan (gauche) + noms (droite) */}
      <div className={s.body}>
        <div className={s.plan}>
          {vueAbsences ? (
            <div className={s.absGrid}>
              {absCartes.map((c) => (
                <div
                  key={c.key}
                  className={`${s.absCard} ${c.drop && over === `abs:${c.key}` ? s.over : ""}`}
                  style={{ borderTopColor: c.couleur }}
                  {...(c.drop ? overProps(`abs:${c.key}`, c.drop) : {})}
                  onClick={c.drop ? () => clickTarget(c.drop!) : undefined}
                >
                  <div className={s.absHead}>
                    <span className={s.absTitre}>
                      <span className={s.dot} style={{ background: c.couleur }} />
                      {c.titre}
                    </span>
                    <span className={s.absNb} style={{ color: c.couleur }}>{c.gens.length}</span>
                  </div>
                  <div className={s.absList}>
                    {c.gens.map((p) => (
                      <div
                        key={p.id}
                        className={`${s.absItem} ${!p.editable ? s.locked : ""} ${sel === p.id ? s.selName : ""}`}
                        draggable={p.editable}
                        onDragStart={onDragStartName(p.id)}
                        onDragEnd={() => setDrag(null)}
                        onClick={(e) => { e.stopPropagation(); clickName(p.id); }}
                        title={`${p.nom} ${p.prenom}`}
                      >
                        <span className={s.dot} style={{ background: p.couleur ?? "#e5e7eb" }} />
                        <span className={s.absNom} style={{ ...styleInterim(p.type_contrat, agenceSet), padding: estAvecAgence(p.type_contrat, agenceSet) ? "0 4px" : 0 }}>{p.nom} {p.prenom}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : groups.length === 0 ? (
            <div style={{ padding: 12 }}>
              {!quartOuvert ? (
                <>
                  <p style={{ margin: "0 0 6px", fontWeight: 600 }}>
                    Aucune ligne ouverte sur le quart {quartLib[quart] ?? quart} ce jour-là.
                  </p>
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                    Les lignes s&apos;ouvrent dans <strong>Ordonnancement</strong> : tant que la semaine
                    n&apos;y a pas été initialisée, aucun poste n&apos;est à pourvoir.
                  </p>
                </>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  Aucun poste ouvert pour ce quart dans ce service (lignes fermées dans
                  l&apos;Ordonnancement, ou postes désactivés sur ce quart).
                </p>
              )}
            </div>
          ) : filtreVide ? (
            <div style={{ padding: 12 }}>
              <p style={{ margin: 0, fontWeight: 600, color: "#b45309" }}>
                ⚠ Aucun poste compétent pour cette personne ici.
              </p>
              <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
                Décochez « Masquer non-compétents » pour forcer un placement hors compétence.
              </p>
            </div>
          ) : (
            groupsPlan.map((g) => (
              <div key={g.ligneId} className={s.ligne}>
                <div className={s.ligneNom}>
                  {g.ligneNom}
                  {g.fermee && (
                    <span className="muted" style={{ fontWeight: 400, fontSize: 12, marginLeft: 8 }} title="Ligne fermée dans Ordonnancement : besoin à 0. Placement autorisé quand même.">
                      · fermée par ordo
                    </span>
                  )}
                </div>
                <div className={s.postes}>
                  {g.postes.map((po) => {
                    const occ = occupants(po.id);
                    // Ligne fermée dans Ordonnancement -> besoin effectif = 0
                    // (compteur « X/0 »). Le placement reste autorisé ; les cases
                    // pré-existantes restent draggables et supprimables comme avant.
                    const effReq = g.fermee ? 0 : po.effectifRequis;
                    const complet = occ.length >= effReq && effReq > 0;
                    const manque = occ.length < effReq;
                    // Sureffectif : plus de monde que l'abaque ne demande (3/2, ou
                    // 1/0 sur une ligne fermée par ordo alors que des personnes y
                    // restent affectées — décision 2026-09-10, la fermeture ne
                    // désaffecte plus). C'est désormais le SEUL signal visuel de
                    // cette anomalie, il doit peindre le liseré orange.
                    const surEffectif = occ.length > effReq;
                    const cs = active ? compState(active, po) : null;
                    const isOver = over === `po:${po.id}`;
                    const nums = numerosDe(po);
                    const sansNum = occupantsSansNum(po.id);
                    // Rangée de dépôt : visible s'il reste des places sans numéro NON
                    // encore occupées (placesSansNum compte les places hors numéro, pas
                    // les libres — on retranche les occupants), ou si un poste non
                    // numéroté est totalement vide (pour garder une cible de dépôt).
                    const dropRow = placesSansNum(po) - sansNum.length > 0 || (nums.length === 0 && sansNum.length === 0);
                    // Colonnes de rangs : chaque numéro ET chaque occupant sans numéro
                    // compte pour UNE ligne (« les noms »), plafonné à 10 lignes par
                    // colonne et 3 colonnes. C'est ce qui répartit un poste chargé sur
                    // 2-3 colonnes plutôt qu'une longue liste verticale.
                    const nbRangs = nums.length + sansNum.length + (dropRow ? 1 : 0);
                    const nCols = Math.min(3, Math.max(1, Math.ceil(nbRangs / 10)));
                    return (
                      <div
                        key={po.id}
                        className={`${s.poste} ${surEffectif ? s.surEffectif : ""} ${cs ? s[cs] : ""} ${isOver ? s.over : ""}`}
                        style={{ ["--cols" as string]: nCols } as CSSProperties}
                        {...overProps(`po:${po.id}`, po.id)}
                        onClick={() => clickTarget(po.id)}
                        title={active ? `${cs === "ok" ? "Compétent" : cs === "restrict" ? "Restriction !" : "Compétence insuffisante"} · niv. ${niveau(active, po.id)} / min ${po.niveauMin}` : po.nom}
                      >
                        <div className={s.posteHead}>
                          <span className={s.posteNom}>{po.nom}</span>
                          <span
                            className={s.eff}
                            style={{ color: surEffectif ? "#b45309" : complet ? "var(--ok)" : manque ? "#b91c1c" : "var(--muted)" }}
                            title={surEffectif ? `Sureffectif : ${occ.length} personnes pour ${effReq} place(s)` : g.fermee ? "Ligne fermée dans Ordonnancement — besoin 0" : undefined}
                          >
                            {occ.length}/{effReq}
                          </span>
                        </div>
                        {/* Une case par numero de rotation, puis les places restantes
                            de l'effectif, puis le surnombre eventuel. */}
                        <div className={s.slots}>
                          {nums.map((n) => (
                            <div
                              key={n}
                              className={`${s.slot} ${over === `po:${po.id}#${n}` ? s.over : ""}`}
                              {...overProps(`po:${po.id}#${n}`, po.id, n)}
                              onClick={(e) => { e.stopPropagation(); clickTarget(po.id, n); }}
                              title={`${libellePlace(n)} — ${po.nom}`}
                            >
                              <span className={s.slotNum}>{n}</span>
                              <span className={s.slotBody}>
                                {occupantsNum(po.id, n).map((p) => chip(p, po))}
                                {occupantsNum(po.id, n).length === 0 && <span className={s.emptyHint}>libre</span>}
                              </span>
                            </div>
                          ))}
                          {/* Sans numéro : UNE rangée par occupant (chaque nom = une
                              ligne, d'où la répartition en colonnes de 10), puis, tant
                              qu'il reste de la place — ou si le poste non numéroté est
                              vide —, une rangée de dépôt. */}
                          {sansNum.map((p) => (
                            <div
                              key={p.id}
                              className={`${s.slot} ${s.slotLibre} ${over === `po:${po.id}` ? s.over : ""}`}
                              {...overProps(`po:${po.id}`, po.id, null)}
                              onClick={(e) => { e.stopPropagation(); clickTarget(po.id, null); }}
                              title={nums.length ? `${po.nom} — sans numéro` : po.nom}
                            >
                              {nums.length > 0 && <span className={s.slotNum} style={{ opacity: 0.5 }}>—</span>}
                              <span className={s.slotBody}>{chip(p, po)}</span>
                            </div>
                          ))}
                          {dropRow && (
                            <div
                              className={`${s.slot} ${s.slotLibre} ${over === `po:${po.id}` ? s.over : ""}`}
                              {...overProps(`po:${po.id}`, po.id, null)}
                              onClick={(e) => { e.stopPropagation(); clickTarget(po.id, null); }}
                              title={nums.length ? `${po.nom} — sans numéro` : po.nom}
                            >
                              {nums.length > 0 && <span className={s.slotNum} style={{ opacity: 0.5 }}>—</span>}
                              <span className={s.slotBody}><span className={s.emptyHint}>{nums.length ? "sans n°" : "déposer ici"}</span></span>
                            </div>
                          )}
                        </div>
                        {/* Formation sur poste (0100) : hors effectif, non numérotée, non déplaçable. */}
                        {enFormation(po.id).length > 0 && (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 2 }}>{enFormation(po.id).map(chipFormation)}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Colonne « À répartir » : postes zone d'attente (déposer = y remettre). */}
        {postesAttente.length > 0 && (
          <div className={s.attenteCol}>
            {postesAttente.map((po) => {
              const occ = occupants(po.id);
              return (
                <div
                  key={po.id}
                  className={`${s.attenteBloc} ${over === `po:${po.id}` ? s.over : ""}`}
                  {...overProps(`po:${po.id}`, po.id, null)}
                  onClick={() => clickTarget(po.id, null)}
                  title={`${po.nom} — zone d'attente : déposer ici pour pré-affecter, glisser vers un poste du plan pour répartir`}
                >
                  <div className={s.attenteHead}>
                    <span>À répartir · {po.nomCourt || po.nom}</span>
                    <span className={s.attenteNb}>{occ.length}</span>
                  </div>
                  <div className={s.attenteListe}>
                    {occ.map((p) => chip(p, po))}
                    {occ.length === 0 && <span className={s.emptyHint}>Tout le monde est réparti</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Colonne des noms (drop = retirer du poste) */}
        <div className={s.names} {...overProps("names", "")}>
          <div className={s.namesHead}>
            <span className={s.searchWrap}>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔍 Rechercher un nom" className={s.search} />
              {search && (
                <button type="button" className={s.searchClear} title="Effacer la recherche" onClick={() => setSearch("")}>
                  ✕
                </button>
              )}
            </span>
            {/* Pendant une recherche les filtres sont ignores : on grise pour le dire. */}
            <div className={s.namesFilters} style={searching ? { opacity: 0.45 } : undefined} title={searching ? "Ignorés pendant une recherche" : undefined}>
              <select
                value={fEquipe}
                onChange={(e) => setFEquipe(e.target.value)}
                title="Les personnes sans équipe restent toujours affichées."
              >
                <option value="">Toutes équipes</option>
                <optgroup label="Par quart (rotation du jour)">
                  {quarts.map((qq) => {
                    const ids = equipesParQuart[qq.code] ?? [];
                    const noms = ids.map((id) => equipes.find((e) => e.id === id)?.nom).filter(Boolean);
                    return (
                      <option key={qq.code} value={`q:${qq.code}`}>
                        {qq.libelle}
                        {noms.length ? ` — ${noms.join(" + ")}` : " — aucune équipe"}
                      </option>
                    );
                  })}
                </optgroup>
                <optgroup label="Une équipe précise">
                  {equipes.map((e) => (
                    <option key={e.id} value={e.id}>{e.nom}</option>
                  ))}
                </optgroup>
              </select>
              <select value={fAtelier} onChange={(e) => setFAtelier(e.target.value)}>
                <option value="">Tous services</option>
                {ateliers.map((a) => (
                  <option key={a.id} value={a.id}>{a.nom}</option>
                ))}
              </select>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              {searching ? (
                <span style={{ fontSize: 12, fontWeight: 600, color: "#4f46e5" }}>
                  Recherche dans tout l&apos;effectif — {shown.length} résultat{shown.length > 1 ? "s" : ""}
                </span>
              ) : (
                <>
                  <span className={s.aPlacer}>{nbAplacer} à placer</span>
                  {nbAbsents > 0 && <span style={{ fontSize: 12, fontWeight: 700, color: "#b45309" }}>{nbAbsents} absent(s)</span>}
                </>
              )}
            </div>
          </div>
          {nbHorsPlan > 0 && (
            <div
              role="status"
              style={{ margin: "6px 0", padding: "6px 8px", borderRadius: 6, background: "#fff7ed", border: "1px solid #fdba74", color: "#9a3412", fontSize: 12, fontWeight: 600 }}
              title="Le poste occupé n'apparaît dans aucun plan : il ne tourne pas sur ce quart (Référentiel), ou il est désactivé / fermé. Retirez la personne (✕) ou glissez-la sur un poste du plan."
            >
              ⚠ {nbHorsPlan} personne{nbHorsPlan > 1 ? "s" : ""} placée{nbHorsPlan > 1 ? "s" : ""} sur un poste absent du plan — en tête de liste
            </div>
          )}
          <div className={s.namesList}>
            {shown.map((p) => {
              const st = statutOf(p);
              const placed = !!place[p.id] || !!autreQuart[p.id];
              return (
                <div
                  key={p.id}
                  className={`${s.nameItem} ${!p.editable ? s.locked : ""} ${placed ? s.placed : ""} ${sel === p.id ? s.selName : ""}`}
                  draggable={p.editable}
                  onDragStart={onDragStartName(p.id)}
                  onDragEnd={() => setDrag(null)}
                  onClick={() => clickName(p.id)}
                >
                  <span className={s.dot} style={{ background: p.couleur ?? "#e5e7eb" }} />
                  <span
                    className={s.nm}
                    title={`${p.nom} ${p.prenom}`}
                    style={{ ...styleInterim(p.type_contrat, agenceSet), padding: estAvecAgence(p.type_contrat, agenceSet) ? "0 4px" : 0 }}
                  >
                    {p.nom} {p.prenom}
                  </span>
                  <span className={s.stat} style={{ color: st.color }}>{st.txt}</span>
                  {p.editable && place[p.id] && (
                    <button
                      type="button"
                      className={s.unassign}
                      title="Désaffecter (retirer du poste / de l'absence)"
                      onClick={(e) => { e.stopPropagation(); assign(p.id, ""); }}
                    >
                      ✕
                    </button>
                  )}
                </div>
              );
            })}
            {shown.length === 0 && <p className="muted" style={{ padding: 10 }}>Aucun nom.</p>}
          </div>
        </div>
      </div>

      {/* Bas : absences + non travaille (zones de depot) */}
      <div className={s.bottom}>
        <span className={s.bottomLabel}>Glisser vers :</span>
        {motifs.map((mo) => {
          const isOver = over === `m:${mo.id}`;
          return (
            <button
              key={mo.id}
              type="button"
              className={`${s.motif} ${isOver ? s.over : ""}`}
              style={{ borderColor: mo.couleur }}
              {...overProps(`m:${mo.id}`, `m:${mo.id}`)}
              onClick={() => clickTarget(`m:${mo.id}`)}
              title={mo.libelle}
            >
              <span className={s.dot} style={{ background: mo.couleur }} />
              {mo.code}
            </button>
          );
        })}
        {/* Plus de bouton « Non travaillé » en dur : il doublonnait le motif JNT
            paramétré dans Param. RH. Seuls les motifs de la table sont proposés. */}
        {sel && (
          <span className={s.selHint}>
            {(() => { const p = persById.get(sel); return p ? label(p) : ""; })()} sélectionné — cliquez un poste ou une absence
            <button type="button" className={s.cancelSel} onClick={() => setSel(null)}>annuler</button>
          </span>
        )}
      </div>

      {/* ------------------------------------------------------------------
          Feuille imprimable : rendue hors ecran, seule visible a l'impression.
          Montee uniquement pendant l'impression (cf. `prepImpression`), mais bien
          MONTEE : `ajusterFeuille()` doit pouvoir la mesurer avant window.print().
          Plan a gauche, absents du jour a droite ; tous les postes y figurent,
          meme non pourvus.
          ------------------------------------------------------------------ */}
      {prepImpression && (() => {
        // Mise en page enregistrée pour ce service et ce PDF (écran « Mise en page
        // PDF », 0094) : blocs posés sur une grille de 15 × 15 ; sinon la
        // disposition automatique (plan à gauche, absents à droite).
        const mep = misesEnPage[pdfDuMode(prepImpression)] ?? null;
        const dims = mep ? feuille(mep.format, mep.orientation) : null;

        // En-tête : service à gauche, quart en pastille au centre, date à droite.
        const entete = (enBloc: boolean) => (
          <div className={s.printHead} ref={enBloc ? undefined : printHeadRef} style={enBloc ? { margin: 0, paddingBottom: 4 } : undefined}>
            <strong className={s.printTitre}>{ateliers.find((a) => a.id === atelierId)?.nom ?? "Service"}</strong>
            <span className={s.printQuart}>{quartLib[quart] ?? quart}</span>
            <span className={s.printDate}>
              <strong>{jourLong(jour)[0]}</strong> {jourLong(jour)[1]}
            </span>
          </div>
        );

        // Tuile d'un poste : compteur, places numérotées, occupants, commentaires.
        const tuile = (g: (typeof groupsImpr)[number], po: (typeof groupsImpr)[number]["postes"][number]) => {
          const occ = occupants(po.id);
          // Impression : même règle que la tuile écran (besoin 0 sur ligne fermée).
          const effReq = g.fermee ? 0 : po.effectifRequis;
          const sur = occ.length > effReq;
          const trou = occ.length < effReq;
          const nums = numerosDe(po);
          // Formation sur poste (0100) : sous les occupants, « (formation) », hors comptage.
          const form = enFormation(po.id);
          const lignesFormation = form.map(({ p }) => (
            <div key={`f:${p.id}`} className={s.printNom} style={{ fontStyle: "italic" }}>
              <NomPrenom p={p} /> (formation)
            </div>
          ));
          // Ligne d'un occupant imprimé : badge (n° de rotation) + NOM Prénom +
          // éventuel commentaire du jour (horaire_exception.motif).
          const ligneOcc = (p: Personne, badge: ReactNode) => {
            const alerte = habManque(p.id, po.id).length > 0 || compState(p.id, po) !== "ok";
            // Toutes les feuilles : nom (et heure) sur la 1re ligne, commentaire
            // du jour en dessous, sur toute la largeur de la tuile.
            return (
              <div key={p.id} className={`${s.printNom} ${alerte ? s.printAlerte : ""}`}>
                <div className={s.printNomLigne}>
                  <span>
                    {badge}
                    <NomPrenom p={p} />
                  </span>
                  {prepImpression === "heures" && heures[p.id] && <span className={s.printHeure}>{heures[p.id]}</span>}
                  {/* PDF Manager : code d'alerte de la coupure de 11 h (pas sur les PDF pour Affich.). */}
                  {prepImpression === "ce" && coupureDe(p.id) && <span style={{ fontWeight: 700, color: "#c2410c", whiteSpace: "nowrap", marginLeft: 4 }}>⚠ 11 h</span>}
                </div>
                {commentaires[p.id] && <div className={s.printCommentBloc}>{commentaires[p.id]}</div>}
              </div>
            );
          };
          return (
            <div key={po.id} className={`${s.printPoste} ${sur ? s.printSur : ""} ${po.manager ? s.printManager : ""}`}>
              <div className={s.printPosteHead}>
                <span className={s.printPosteNom}>{po.nom}</span>
                <span className={trou ? s.printTrou : sur ? s.printSurNb : s.printOk}>
                  {occ.length}/{effReq}
                </span>
              </div>
              {nums.length === 0 ? (
                // Poste sans numéro de rotation : liste des occupants (ou —).
                occ.length === 0 && form.length === 0 ? (
                  <div className={s.printVide}>—</div>
                ) : (
                  occ.map((p) => ligneOcc(p, numero[p.id] ? <span className={s.printNum}>{numero[p.id]}</span> : null))
                )
              ) : (
                // Poste numéroté : UNE ligne par numéro, même vide (« libre »),
                // pour que le n° de rotation figure toujours sur la feuille.
                <>
                  {nums.map((n) => {
                    const gens = occupantsNum(po.id, n);
                    const badge = <span className={s.printNum}>{n}</span>;
                    return gens.length === 0 ? (
                      <div key={n} className={s.printNom}>
                        {badge}
                        <span className={s.printVide}>libre</span>
                      </div>
                    ) : (
                      gens.map((p) => ligneOcc(p, badge))
                    );
                  })}
                  {/* Occupants sans numéro (surnombre non numéroté). */}
                  {occupantsSansNum(po.id).map((p) => ligneOcc(p, null))}
                </>
              )}
              {lignesFormation}
            </div>
          );
        };
        // PDF Manager : pas de couleur de ligne, pour que le surnombre (fond orangé)
        // et le hors compétence (rouge) ressortent seuls. Ligne à l'arrêt : grisée partout.
        const classeLigne = (g: (typeof groupsImpr)[number]) =>
          `${s.printLigne} ${!g.tourne ? (g.encadrement ? "" : s.printLigneOff) : prepImpression !== "ce" ? s.printLigneOn : ""}`;
        const varsLigne = (g: (typeof groupsImpr)[number]) => ({ "--lc": g.couleur.lc, "--lc-pale": g.couleur.pale, "--lc-dark": g.couleur.dark }) as CSSProperties;
        const nomLigne = (g: (typeof groupsImpr)[number]) => (
          <div className={s.printLigneNom}>
            {g.ligneNom}
            {!g.tourne && !g.encadrement && <span className={s.printArret}>à l'arrêt</span>}
          </div>
        );
        const ligneFlux = (g: (typeof groupsImpr)[number]) => (
          <div key={g.ligneId} className={classeLigne(g)} style={varsLigne(g)}>
            {nomLigne(g)}
            <div className={s.printPostes}>{g.postes.map((po) => tuile(g, po))}</div>
          </div>
        );

        // Absents du jour : ceux des motifs « PDF pour Affich. » sur les feuilles
        // du couloir, tous les absents + TP sur le PDF Manager.
        const absents = (enBloc: boolean) =>
          prepImpression !== "ce" ? (
            absPrintOp.length > 0 || enBloc ? (
              <div className={s.printAbs} style={enBloc ? { flexBasis: "auto", width: "100%" } : undefined}>
                <div className={s.printAbsTitre}>Absents du jour</div>
                {absPrintOp.map((c) => (
                  <div key={c.key} className={s.printAbsBloc}>
                    <div className={s.printAbsMotif}>
                      {c.titre} <span className={s.printAbsNb}>({c.gens.length})</span>
                    </div>
                    {c.gens.map((p) => (
                      <div key={p.id} className={s.printAbsNom}>
                        <NomPrenom p={p} />
                        {c.avecCommentaire && commentaires[p.id] && <div className={s.printCommentBloc}>{commentaires[p.id]}</div>}
                      </div>
                    ))}
                  </div>
                ))}
                {absPrintOp.length === 0 && <div className={s.printVide}>Aucun absent.</div>}
              </div>
            ) : null
          ) : (
            <div className={s.printAbs} style={enBloc ? { flexBasis: "auto", width: "100%" } : undefined}>
              <div className={s.printAbsTitre}>Absents / TP du jour</div>
              {absPrint.map((c) => (
                <div key={c.key} className={s.printAbsBloc}>
                  <div className={s.printAbsMotif}>
                    {c.titre} <span className={s.printAbsNb}>({c.gens.length})</span>
                  </div>
                  {c.gens.map((p) => (
                    <div key={p.id} className={s.printAbsNom}>
                      <NomPrenom p={p} />
                    </div>
                  ))}
                </div>
              ))}
              {absPrint.length === 0 && <div className={s.printVide}>Aucun absent ni TP.</div>}
            </div>
          );

        // Légende : ce que veulent dire les marques de CE PDF.
        const legende =
          prepImpression === "ce"
            ? "X/Y = placés / requis (rouge : il manque du monde, orange : surnombre) · fond orangé = poste en surnombre · nom sur fond rose = compétence ou habilitation manquante · « ⚠ 11 h » = coupure de 11 h non respectée · « libre » = place non pourvue · ligne grisée = à l'arrêt"
            : "X/Y = placés / requis · « libre » = place non pourvue · ligne en couleur = ligne qui tourne · ligne grisée = à l'arrêt";

        // Grille : chaque bloc en pourcentage de la zone ; le contenu de chaque
        // bloc est mesuré par ajusterGrille() (data-mep-bloc / data-mep-contenu).
        const placees = new Set((mep?.blocs ?? []).filter((b) => b.type === "ligne").map((b) => b.ligne_id));
        const groupeParLigne = new Map(groupsImpr.map((g) => [g.ligneId, g]));
        // Lignes du jour absentes de la mise en page : imprimées sous la grille si elles tournent.
        const nonPlacees = mep ? groupsImpr.filter((g) => !placees.has(g.ligneId) && g.tourne) : [];
        // Cases des postes du jour dans chaque cadre : celles de la mise en page,
        // puis la 1re case libre pour un poste sans case ; un cadre plein envoie ses
        // postes restants sous la grille (dans le cadre de leur ligne, en flux).
        const casesParLigne = new Map<string, { places: NonNullable<Bloc["places"]>; dispo: Map<string, number> }>();
        for (const b of mep?.blocs ?? []) {
          if (b.type !== "ligne") continue;
          const g = groupeParLigne.get(b.ligne_id ?? "");
          if (!g) continue;
          const { places, sansPlace } = placerPostes(b, g.postes.map((po) => po.id));
          casesParLigne.set(g.ligneId, { places, dispo: hauteursDisponibles(places, b.h) });
          if (sansPlace.length) {
            const reste = new Set(sansPlace);
            nonPlacees.push({ ...g, postes: g.postes.filter((po) => reste.has(po.id)) });
          }
        }
        const blocGrille = (b: Bloc) => {
          const pos: CSSProperties = {
            position: "absolute",
            left: `${(b.x / GRILLE) * 100}%`,
            top: `${(b.y / GRILLE) * 100}%`,
            width: `${(b.w / GRILLE) * 100}%`,
            height: `${(b.h / GRILLE) * 100}%`,
            padding: 2,
            boxSizing: "border-box",
            overflow: "hidden",
          };
          const cle = b.type === "ligne" ? `l:${b.ligne_id}` : b.type;
          if (b.type === "ligne") {
            const g = groupeParLigne.get(b.ligne_id ?? "");
            const cases = casesParLigne.get(b.ligne_id ?? "");
            // Ligne qui ne figure pas ce jour-là (aucun poste sur ce quart) : place vide.
            if (!g || !cases) return <div key={cle} style={pos} />;
            const posteParId = new Map(g.postes.map((po) => [po.id, po]));
            // Cadre de la ligne, nom sur son bord haut ; chaque poste à sa case, qui
            // peut s'étirer sur les cases vides sous elle (hauteursDisponibles).
            return (
              <div key={cle} className={`${classeLigne(g)} ${s.mepCadre}`} style={{ ...pos, ...varsLigne(g), padding: 0, overflow: "visible" }}>
                <div className={s.mepCadreNom}>
                  {g.ligneNom}
                  {!g.tourne && !g.encadrement && <span className={s.printArret}> à l'arrêt</span>}
                </div>
                {cases.places.map((p) => {
                  const po = posteParId.get(p.poste_id);
                  if (!po) return null;
                  const dispo = cases.dispo.get(p.poste_id) ?? p.h;
                  return (
                    <div
                      key={p.poste_id}
                      className={s.mepCase}
                      data-mep-bloc="1"
                      style={{
                        left: `${(p.x / b.w) * 100}%`,
                        top: `${(p.y / b.h) * 100}%`,
                        width: `${(p.w / b.w) * 100}%`,
                        height: `${(dispo / b.h) * 100}%`,
                        paddingTop: p.y === 0 ? "0.9em" : undefined,
                        ["--mep-min" as string]: `${(p.h / dispo) * 100}%`,
                      }}
                    >
                      {tuile(g, po)}
                    </div>
                  );
                })}
              </div>
            );
          }
          return (
            <div key={cle} style={pos} data-mep-bloc="1">
              <div data-mep-contenu="1">
                {b.type === "entete" ? entete(true) : b.type === "absents" ? absents(true) : <div style={{ fontSize: "0.9em", color: "#334155", lineHeight: 1.3 }}>{legende}</div>}
              </div>
            </div>
          );
        };

        return (
          <div
            className={s.printSheet}
            data-mode={prepImpression === "heures" ? "simple" : prepImpression}
            data-heures={prepImpression === "heures" ? "1" : undefined}
            style={dims ? { width: dims.l, height: dims.h } : undefined}
            aria-hidden="true"
          >
            {mep && dims ? (
              <div className={s.printInner} ref={printRef} style={{ display: "flex", flexDirection: "column", width: dims.l, height: dims.utileH }}>
                <div style={{ position: "relative", flex: "1 1 auto", minHeight: 0, marginTop: 8 }}>{mep.blocs.map(blocGrille)}</div>
                {nonPlacees.length > 0 && <div style={{ flex: "0 0 auto", paddingTop: 6 }}>{nonPlacees.map(ligneFlux)}</div>}
              </div>
            ) : (
              <>
                {/* Mention « Couverture X/Y » retirée du PDF le 2026-09-10 : les
                    compteurs par poste (X/Y en tête de chaque tuile) portent déjà
                    l'information au bon niveau de détail. */}
                {entete(false)}
                {/* Cadre exterieur = une page exactement ; ce bloc interieur porte le
                    contenu et la mise a l'echelle (cf. placement.module.css). */}
                <div className={s.printInner} ref={printRef}>
                  <div className={s.printBody}>
                    <div className={s.printPlan}>
                      {groupsImpr.map(ligneFlux)}
                      {groupsImpr.length === 0 && <p className={s.printVide}>Aucun poste imprimable ce jour-là sur ce quart.</p>}
                    </div>
                    {absents(false)}
                  </div>
                </div>
              </>
            )}
            {siteNom && (
              // Multi-tenant : le nom d'usine paraît en pied de page pour qu'une
              // feuille imprimée d'un site ne puisse pas être confondue avec celle
              // d'un autre. Positionné en ABSOLU dans .printSheet (le cadre),
              // hors de printInner qui est mis à l'échelle.
              <div
                style={{
                  position: "absolute",
                  bottom: 4,
                  right: 10,
                  fontSize: 10,
                  color: "#6b7280",
                  pointerEvents: "none",
                }}
              >
                {siteNom}
              </div>
            )}
          </div>
        );
      })()}

      {/* Copie des affectations d'un jour vers un autre (meme quart) */}
      {showCopy && (
        <div className={s.overlay} onClick={() => setShowCopy(false)}>
          <div className="card" onClick={(e) => e.stopPropagation()} style={{ margin: 0, width: "100%", maxWidth: 420 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Copier des affectations</h2>
              <button type="button" onClick={() => setShowCopy(false)} title="Fermer" style={{ width: "auto", margin: 0, padding: "2px 10px", fontSize: 16 }}>
                ✕
              </button>
            </div>
            <p className="muted" style={{ marginTop: 0, marginBottom: 12, fontSize: 13 }}>
              Recopie les affectations sur poste du quart <strong>{quartLib[quart] ?? quart}</strong>.
              Les absences ne sont ni copiées, ni jamais écrasées (absence, NT ou TP du jour de destination conservés).
            </p>
            <div className="field">
              <span>Jour à copier</span>
              <input type="date" value={copySrc} onChange={(e) => setCopySrc(e.target.value)} />
            </div>
            <div style={{ display: "flex", gap: 6, margin: "6px 0 10px" }}>
              {([["Veille", -1], ["Semaine passée", -7]] as const).map(([lbl, d]) => (
                <button
                  key={lbl}
                  type="button"
                  className={s.navbtn}
                  style={{ fontSize: 12 }}
                  onClick={() => setCopySrc(isoDate(addDays(new Date(copyDst + "T00:00"), d)))}
                  title={`Choisir ${lbl.toLowerCase()} de la destination`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="field">
              <span>Vers le jour</span>
              <input type="date" value={copyDst} onChange={(e) => setCopyDst(e.target.value)} />
            </div>
            <p style={{ fontSize: 13, margin: "12px 0" }}>
              {copySrc && copyDst && copySrc !== copyDst ? (
                <>
                  <strong>{jourLabel(copySrc)}</strong> → <strong>{jourLabel(copyDst)}</strong>
                </>
              ) : (
                <span className="muted">Choisissez deux dates différentes.</span>
              )}
            </p>
            {/* Deux facons de copier : l'une refait la journee, l'autre ne fait que
                la completer. Chacune son bouton, pour qu'on lise ce qu'on declenche. */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                disabled={copyImpossible}
                style={{ width: "100%", margin: 0, padding: "9px 16px", fontSize: 13, fontWeight: 700, borderRadius: 8, cursor: "pointer", textAlign: "left" }}
                onClick={() => copyDates(copySrc, copyDst, "completer")}
              >
                {copying ? "Copie…" : "Compléter sans rien écraser"}
                <span style={{ display: "block", fontWeight: 500, fontSize: 11.5, opacity: 0.85 }}>
                  Ne touche à aucune personne déjà saisie ce jour-là, poste comme absence.
                </span>
              </button>
              <button
                type="button"
                disabled={copyImpossible}
                style={{ width: "100%", margin: 0, padding: "9px 16px", fontSize: 13, fontWeight: 700, borderRadius: 8, cursor: "pointer", textAlign: "left", background: "#b45309", border: "1px solid #b45309" }}
                onClick={() => copyDates(copySrc, copyDst, "ecraser")}
              >
                {copying ? "Copie…" : "Écraser les affectations"}
                <span style={{ display: "block", fontWeight: 500, fontSize: 11.5, opacity: 0.9 }}>
                  Les postes du jour source remplacent ceux déjà en place. Absences conservées, personne n&apos;est retiré.
                </span>
              </button>
              <button type="button" className={s.cancelSel} style={{ padding: "7px 16px", fontSize: 13, alignSelf: "flex-end" }} onClick={() => setShowCopy(false)}>
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Habilitation manquante : confirmer ou renoncer au placement */}
      {ask && (
        <div className={s.overlay} onClick={() => setAsk(null)}>
          <div className="card" onClick={(e) => e.stopPropagation()} style={{ margin: 0, width: "100%", maxWidth: 440 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18, color: "#b91c1c" }}>⚠ Habilitation manquante</h2>
            <p style={{ margin: "0 0 6px", fontSize: 14 }}>
              <strong>{(() => { const p = persById.get(ask.persId); return p ? `${p.nom} ${p.prenom}` : ""; })()}</strong>{" "}
              n&apos;est pas habilitée pour le poste <strong>{posteNom.get(ask.posteId) ?? "?"}</strong>.
            </p>
            <p style={{ margin: "0 0 14px", fontSize: 14 }}>
              Manque : <strong style={{ color: "#b91c1c" }}>{ask.manque.join(", ")}</strong>
            </p>
            <p className="muted" style={{ margin: "0 0 14px", fontSize: 12 }}>
              Un placement forcé est tracé (auteur et date) et s&apos;affiche en rouge tant que
              l&apos;habilitation n&apos;est pas régularisée.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className={s.cancelSel} style={{ padding: "7px 16px", fontSize: 13 }} onClick={() => setAsk(null)}>
                Non
              </button>
              <button
                type="button"
                style={{ width: "auto", margin: 0, padding: "7px 16px", fontSize: 13, fontWeight: 700, background: "#dc2626", border: "1px solid #dc2626", borderRadius: 8, cursor: "pointer" }}
                onClick={() => {
                  const a = ask;
                  setAsk(null);
                  setSel(null);
                  assign(a.persId, a.posteId, true, a.numero);
                }}
              >
                Oui, je force
              </button>
            </div>
          </div>
        </div>
      )}

      {askAbsence && (
        <ModaleDeplacable onClose={() => setAskAbsence(null)} largeur={460}>
          <h2 className="mdd-drag" style={{ margin: "0 0 8px", fontSize: 18, color: "#b45309", cursor: "grab" }}>⚠ Absence ce jour-là</h2>
          <p style={{ margin: "0 0 10px", fontSize: 14 }}>
            Attention : <strong>{(() => { const p = persById.get(askAbsence.persId); return p ? `${p.nom} ${p.prenom}` : ""; })()}</strong>{" "}
            a un motif d&apos;absence sur cette journée (<strong>{askAbsence.absence}</strong>).
          </p>
          <p style={{ margin: "0 0 10px", fontSize: 14 }}>
            Êtes-vous sûr de vouloir la placer sur le poste <strong>{posteNom.get(askAbsence.value) ?? "?"}</strong> ?
          </p>
          <p className="muted" style={{ margin: "0 0 14px", fontSize: 12 }}>
            Le poste remplace l&apos;absence pour cette journée seulement.
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button type="button" className={s.cancelSel} style={{ padding: "7px 16px", fontSize: 13 }} onClick={() => setAskAbsence(null)}>
              Non
            </button>
            <button
              type="button"
              style={{ width: "auto", margin: 0, padding: "7px 16px", fontSize: 13, fontWeight: 700, background: "#b45309", border: "1px solid #b45309", borderRadius: 8, cursor: "pointer" }}
              onClick={() => {
                const a = askAbsence;
                setAskAbsence(null);
                setSel(null);
                void assign(a.persId, a.value, false, a.num, true);
              }}
            >
              Oui, placer
            </button>
          </div>
        </ModaleDeplacable>
      )}

      {askRh && (
        <div className={s.overlay} onClick={() => setAskRh(null)}>
          <div className="card" onClick={(e) => e.stopPropagation()} style={{ margin: 0, width: "100%", maxWidth: 460 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18, color: "#b45309" }}>À vérifier avec les RH</h2>
            <p style={{ margin: "0 0 10px", fontSize: 14 }}>
              <strong>{(() => { const p = persById.get(askRh.persId); return p ? `${p.nom} ${p.prenom}` : ""; })()}</strong>{" "}
              sur <strong>{posteNom.get(askRh.value) ?? "ce poste"}</strong> :
            </p>
            {askRh.alertes.map((a, i) => (
              <p key={i} style={{ margin: "0 0 10px", fontSize: 14 }}>{a}</p>
            ))}
            <p className="muted" style={{ margin: "0 0 14px", fontSize: 12 }}>
              Le placement reste possible : confirmez si vous avez vérifié auprès des RH.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className={s.cancelSel} style={{ padding: "7px 16px", fontSize: 13 }} onClick={() => setAskRh(null)}>
                Annuler
              </button>
              <button
                type="button"
                style={{ width: "auto", margin: 0, padding: "7px 16px", fontSize: 13, fontWeight: 700, background: "#b45309", border: "1px solid #b45309", borderRadius: 8, cursor: "pointer" }}
                onClick={() => {
                  const a = askRh;
                  setAskRh(null);
                  void assign(a.persId, a.value, true, a.num);
                }}
              >
                Placer quand même
              </button>
            </div>
          </div>
        </div>
      )}

      {askAutreQuart && (
        <div className={s.overlay} onClick={() => setAskAutreQuart(null)}>
          <div className="card" onClick={(e) => e.stopPropagation()} style={{ margin: 0, width: "100%", maxWidth: 460 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 18, color: "#b45309" }}>Déjà placé sur un autre quart</h2>
            <p style={{ margin: "0 0 14px", fontSize: 14 }}>
              <strong>{(() => { const p = persById.get(askAutreQuart.persId); return p ? `${p.nom} ${p.prenom}` : ""; })()}</strong>{" "}
              est déjà placé(e) sur un poste d&apos;un autre quart ce jour-là. Voulez-vous le/la retirer
              de l&apos;autre quart et le/la placer sur <strong>{posteNom.get(askAutreQuart.value) ?? "ce poste"}</strong> ?
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className={s.cancelSel} style={{ padding: "7px 16px", fontSize: 13 }} onClick={() => setAskAutreQuart(null)}>
                Annuler
              </button>
              <button
                type="button"
                style={{ width: "auto", margin: 0, padding: "7px 16px", fontSize: 13, fontWeight: 700, background: "#b45309", border: "1px solid #b45309", borderRadius: 8, cursor: "pointer" }}
                onClick={confirmerAutreQuart}
              >
                Placer quand même (retirer de l&apos;autre quart)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
