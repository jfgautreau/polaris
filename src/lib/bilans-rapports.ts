// Source unique des rapports détaillés du menu Bilans.
//
// Lue par le Cockpit (`/bilans`, qui rend les navcards) ET par l'écran
// plateforme (`/platform/[id]`, qui pilote leur masquage par site). Chaque
// rapport peut être masqué site par site — même mécanisme que les menus
// (table `site_module`, présence d'une ligne = masqué), mais avec des clés
// dédiées préfixées `bilan:` pour ne pas collisionner avec `MODULE_KEYS`.
//
// `garde` = le module de permission que la page du rapport exige en lecture
// (la plupart `bilans`, deux exceptions historiques sur `matrice`, les
// recyclages et la campagne de formation sur `habilitations` : qui consulte les habilitations voit leurs échéances). Le
// masquage par rapport est une couche AU-DESSUS de ce droit et du masquage
// du menu Bilans lui-même : indépendant, jamais un contournement.

export type RapportBilan = {
  key: string; // clé site_module, ex. "bilan:absenteisme"
  slug: string; // dernier segment de l'URL
  href: string;
  ic: string;
  t: string;
  d: string;
  garde: "bilans" | "matrice" | "habilitations" | "gpec";
  /** Le rapport lit `?equipe=` : le Cockpit lui transmet l'équipe reprise. */
  equipe?: boolean;
};

export const RAPPORTS_BILAN: RapportBilan[] = [
  { key: "bilan:syntheses", slug: "syntheses", href: "/bilans/syntheses", ic: "📋", t: "Synthèses hebdomadaires", d: "Absences de la semaine (hors intérim) et planning prévisionnel des intérimaires par agence — exports PDF.", garde: "bilans" },
  { key: "bilan:personnel", slug: "personnel", href: "/bilans/personnel", ic: "👥", t: "Personnel", d: "Effectif, contrats, absentéisme, mouvements.", garde: "bilans" },
  { key: "bilan:absenteisme", slug: "absenteisme", href: "/bilans/absenteisme", ic: "🌡️", t: "Absentéisme", d: "Tendance 12 mois planifié / non planifié, facteur de Bradford (absences courtes répétées), taux par équipe.", garde: "bilans" },
  { key: "bilan:polyvalence", slug: "polyvalence", href: "/bilans/polyvalence", ic: "🎯", t: "Polyvalence & compétences", d: "Constat → risque → action : polyvalence par service, postes critiques/fragiles (relève opérationnelle), départs & habilitations à échéance, plan de formation prioritaire.", garde: "matrice", equipe: true },
  { key: "bilan:couverture", slug: "couverture", href: "/bilans/couverture", ic: "🛡️", t: "Adéquation Charge / capacité", d: "Besoin d'après l'ordonnancement vs présents, par quart et par service.", garde: "bilans" },
  { key: "bilan:assez-competences", slug: "assez-competences", href: "/bilans/assez-competences", ic: "🧑‍🏭", t: "Assez de compétences ?", d: "Aide à la validation des congés : par service et par jour sur 2 semaines, les postes tenables une fois les absences, temps partiels et fins de contrat déduits — sans compter deux fois un polyvalent.", garde: "bilans" },
  { key: "bilan:recyclages", slug: "recyclages", href: "/bilans/recyclages", ic: "🔁", t: "Recyclages à prévoir", d: "Par formation, les personnes actives dont l'habilitation expire (ou a expiré) : dernier passage, date d'expiration, jours restants. Réglementaires ou internes, horizon au choix, fins de contrat signalées — extraction Excel.", garde: "habilitations", equipe: true },
  { key: "bilan:campagne-formation", slug: "campagne-formation", href: "/bilans/campagne-formation", ic: "🎓", t: "Campagne de formation", d: "Pour une formation et une date de session : les personnes formées (à recycler, à recycler de préférence, valides) et le vivier des non formées — déjà formées autrefois, absentes ou en temps partiel ce jour-là. Intérimaires au choix — extraction Excel.", garde: "habilitations", equipe: true },
  { key: "bilan:feuille-route", slug: "feuille-route", href: "/bilans/feuille-route", ic: "🗺️", t: "Projection de compétences — feuille de route", d: "Sur 24 semaines : par service et catégorie, nombre de personnes au niveau MAX (Niv 1..N) et Total opérationnel titulaires / intérim (tiennent ≥ 1 poste : niveau ≥ min). Besoin actualisé par l'ordonnancement (semaine initialisée), Total titulaires vert/rouge selon le besoin. Absences pleine semaine, expirations d'habilitation et fins de contrat déduites. Navigation temporelle ; bascule habilitations strictes / ignorées.", garde: "matrice" },
  { key: "bilan:projection-effectifs", slug: "projection-effectifs", href: "/bilans/projection-effectifs", ic: "🔭", t: "Projection des effectifs (GPEC)", d: "Pour l'année à venir : volumes → saturation des lignes → besoin en postes → besoin réel absences comprises, comparé aux titulaires. Postes en déficit, à former depuis le vivier interne, à recruter, départs prévus — extraction Excel.", garde: "gpec" },
];

export const CLES_RAPPORTS_BILAN: string[] = RAPPORTS_BILAN.map((r) => r.key);

// Clé de masquage d'un rapport à partir de son slug d'URL (segment de route).
export function cleRapport(slug: string): string {
  return `bilan:${slug}`;
}
