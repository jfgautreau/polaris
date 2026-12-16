// Pré-remplissage côté navigateur, autour de /api/placement/prefill :
//  - Planning : « TP + pré-affectation » d'une SEMAINE (tout le site) ;
//  - Placement : « Pré-affectation » du JOUR affiché, pour le service et le quart
//    affichés seulement (2026-11-27) ; au premier jour initialisé d'une semaine,
//    les TP de toute la semaine sont posés aussi.
// Mêmes messages (non placés, sans numéro) dans les deux cas.
// Aucune de ces fonctions ne lève (le React Compiler renonce sur un try/finally
// ou un throw dans un composant : le réseau reste ici, hors composant).

type NonPlace = { personne: string; poste: string; semaine: string; raison: string };
type ReponsePrefill = {
  crees?: number;
  tp?: number;
  fixe?: number;
  nonPlaces?: NonPlace[];
  completes?: number;
  sansNumero?: NonPlace[];
  coupures?: NonPlace[];
  quartsFermes?: { jour: string; quart: string; n: number }[];
  site?: string;
  marqueur?: string;
  error?: string;
};

// Titulaires que le pré-remplissage n'a PAS placés : le cycle du poste (quarts
// où il tourne) ne contient pas le quart de leur équipe (cf. quartPourPosteFixe).
const texteNonPlaces = (np: NonPlace[] | undefined): string =>
  np && np.length
    ? "\n\nNon placé(s) — le poste ne tourne pas sur le quart de l'équipe, à placer à la main ou à corriger au Référentiel :\n" +
      np.map((n) => `• ${n.personne} — ${n.poste} : ${n.raison}`).join("\n")
    : "";
// Titulaires posés sans place numérotée (plus de titulaires que de numéros libres).
const texteSansNumero = (sn: NonPlace[] | undefined): string =>
  sn && sn.length
    ? "\n\nSans numéro de rotation (toutes les places du poste sont prises) :\n" +
      sn.map((n) => `• ${n.personne} — ${n.poste} : ${n.raison}`).join("\n")
    : "";

// Titulaires non placés un jour : la coupure de 11 h avec la veille ou le lendemain
// ne serait pas respectée (2026-12-08).
const texteCoupures = (c: NonPlace[] | undefined): string =>
  c && c.length
    ? "\n\nNon placé(s) — coupure de 11 h non respectée :\n" + c.map((n) => `• ${n.personne} — ${n.poste} : ${n.raison}`).join("\n")
    : "";

// Postes fixes non posés : le quart était fermé ce jour-là par l'ordo (2026-12-16).
const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const texteQuartsFermes = (qf: ReponsePrefill["quartsFermes"]): string =>
  qf && qf.length
    ? "\n\nNon placé(s) — quart fermé par l'ordo ce jour-là :\n" +
      qf
        .map((x) => {
          const d = new Date(`${x.jour}T00:00:00`);
          return `• ${JOURS[d.getDay()]} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} — ${x.quart} : ${x.n} titulaire(s)`;
        })
        .join("\n")
    : "";

// `reseau` : la requête n'a pas abouti (exception) ; sinon `ok` + corps décodé.
async function envoyerPrefill(corps: Record<string, unknown>): Promise<{ reseau: true } | { reseau: false; ok: boolean; j: ReponsePrefill }> {
  try {
    const r = await fetch("/api/placement/prefill", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    });
    const j = (await r.json().catch(() => ({}))) as ReponsePrefill;
    return { reseau: false, ok: r.ok, j };
  } catch {
    return { reseau: true };
  }
}

/** Question posée avant de charger la semaine `label` (« S49 »). */
export function confirmerPrefill(label: string): boolean {
  return window.confirm(
    `Charger la semaine ${label} ?\n\n1. Temps partiel : les jours de TP sont posés (déplaçables ensuite au glisser-déposer).\n2. Postes fixes : chaque personne à poste fixe est placée sur son poste, au quart de son équipe, sur une place numérotée (son dernier numéro s'il est libre).\n\nLes cases déjà remplies (absence, autre poste) ne sont jamais écrasées.\n\n⚠ Une semaine ne s'initialise qu'UNE fois : ensuite, les personnes laissées vides se placent à la main.`,
  );
}

/**
 * Charge la semaine du lundi `monday` et dit ce qui s'est passé (messages compris) :
 *  - `erreur` : rien n'a été écrit (réseau ou refus du serveur, déjà expliqué) ;
 *  - `rien`   : tout était déjà rempli, l'écran est à jour ;
 *  - `charge` : des affectations ont été créées ou complétées — l'écran appelant
 *               doit se recharger pour les montrer.
 */
export async function chargerSemaine(monday: string, label: string): Promise<"erreur" | "rien" | "charge"> {
  return traiterReponse(await envoyerPrefill({ semaines: [monday] }), `Semaine ${label}`, false);
}

/** Question posée avant de pré-affecter le jour affiché au Placement. */
export function confirmerPrefillJour(label: string): boolean {
  return window.confirm(
    `Pré-affecter ${label} ?\n\nChaque personne à poste fixe de ce service, dont l'équipe est sur ce quart ce jour-là, est placée sur son poste (place numérotée : son dernier numéro s'il est libre).\n\nSi la semaine n'a pas encore été chargée, les temps partiels de toute la semaine sont posés au passage (déplaçables ensuite).

Aucun autre poste fixe n'est placé : ni les autres jours, ni les autres services, ni les autres quarts. Les cases déjà remplies (absence, temps partiel, autre poste) ne sont jamais écrasées.`,
  );
}

/** Pré-affecte le seul jour `jour`, pour le service et le quart affichés (mêmes retours que `chargerSemaine`). */
export async function chargerJour(jour: string, atelierId: string, quart: string, label: string): Promise<"erreur" | "rien" | "charge"> {
  return traiterReponse(await envoyerPrefill({ jour, atelierId, quart }), label, true);
}

type Envoi = Awaited<ReturnType<typeof envoyerPrefill>>;
function traiterReponse(r: Envoi, sujet: string, jourSeul: boolean): "erreur" | "rien" | "charge" {
  if (r.reseau) {
    window.alert("Chargement impossible : le serveur n'a pas répondu. Réessayez.");
    return "erreur";
  }
  const j = r.j;
  if (!r.ok) {
    window.alert(`Chargement impossible : ${j.error ?? "erreur inconnue"}`);
    return "erreur";
  }
  const alertes = texteNonPlaces(j.nonPlaces) + texteQuartsFermes(j.quartsFermes) + texteCoupures(j.coupures) + texteSansNumero(j.sansNumero);
  const completes = j.completes ?? 0;
  if ((j.crees ?? 0) === 0 && completes === 0) {
    // Rien créé : on explique pourquoi (souvent : cases déjà remplies).
    window.alert(
      jourSeul
        ? `${sujet} : personne à pré-affecter (aucun titulaire de ce service sur ce quart ce jour-là, ou cases déjà remplies).${alertes}`
        : `${sujet} : rien à créer (TP ${j.tp ?? 0}, postes fixes ${j.fixe ?? 0}). Cases déjà remplies non écrasées. Marqueur TP : ${j.marqueur ?? "?"}.${alertes}`,
    );
    return "rien";
  }
  // Des titulaires non placés : on le dit AVANT le rechargement de la vue.
  if (alertes !== "" || completes > 0)
    window.alert(
      `${sujet} : ${jourSeul ? "pré-affectation faite" : "chargée"}.${completes > 0 ? `\n\n${completes} affectation(s) déjà posée(s) complétée(s) d'un numéro de rotation.` : ""}${alertes}`,
    );
  return "charge";
}
