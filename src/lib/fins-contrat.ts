// Fins de contrat d'une semaine (Cockpit des Bilans, 2026-12-15) : seuls les
// VRAIS départs. Un contrat qui finit dans la semaine compte si aucun autre
// contrat de la personne ne prend le relais : un contrat qui va plus loin et
// commence au plus tard TOLERANCE_REPRISE_JOURS jours après cette fin
// (renouvellement, avenant, chevauchement) l'efface. Une reprise plus tardive
// reste un départ (la personne passe « À venir », cf. dateReprise).
import { TOLERANCE_REPRISE_JOURS } from "./personne-statut";

export type ContratFin = {
  personne_id: string;
  type_contrat: string;
  date_debut: string | null;
  date_fin: string | null;
  motif_fin: string | null;
};

export type DepartSemaine = { personne_id: string; type_contrat: string; date_fin: string; motif_fin: string | null };

function plusJours(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Départs dont la fin tombe entre `lundi` et `dimanche` (inclus), un par
 *  personne (la fin la plus tardive), triés par date. */
export function departsDeLaSemaine(contrats: ContratFin[], lundi: string, dimanche: string): DepartSemaine[] {
  const parPersonne = new Map<string, ContratFin[]>();
  for (const c of contrats) (parPersonne.get(c.personne_id) ?? parPersonne.set(c.personne_id, []).get(c.personne_id)!).push(c);
  const res: DepartSemaine[] = [];
  for (const [pid, liste] of parPersonne) {
    let retenu: ContratFin | null = null;
    for (const c of liste) {
      const fin = c.date_fin;
      if (!fin || fin < lundi || fin > dimanche) continue;
      const limite = plusJours(fin, TOLERANCE_REPRISE_JOURS + 1);
      const relais = liste.some(
        (o) => o !== c && o.date_debut != null && o.date_debut <= limite && (o.date_fin == null || o.date_fin > fin)
      );
      if (relais) continue;
      if (!retenu || fin > (retenu.date_fin ?? "")) retenu = c;
    }
    if (retenu) res.push({ personne_id: pid, type_contrat: retenu.type_contrat, date_fin: retenu.date_fin!, motif_fin: retenu.motif_fin });
  }
  return res.sort((a, b) => a.date_fin.localeCompare(b.date_fin));
}
