import { mondayOf, weekDays, type Jour } from "@/lib/week";

// Jours de l'Affichage (écran TV / couloir, son impression, et Affichage par
// poste), 2026-12-10 : TOUJOURS la semaine de la date de référence, lundi →
// vendredi ; samedi et dimanche seulement si l'ordo y a activé un quart
// (jour_quart, 2026-12-11 — avant : s'ils portaient une affectation). La fenêtre relative / absolue de Param. RH
// (`parametre_affichage`) n'est plus lue par ces vues.

/** Les 7 jours (lundi → dimanche) de la semaine qui contient `pivot`. */
export function semaineDe(pivot: Date): Jour[] {
  return weekDays(mondayOf(pivot));
}

/**
 * Jours à afficher : lundi → vendredi toujours, samedi / dimanche seulement
 * s'ils figurent dans `joursAvecAffectation` (iso : jours où l'ordo a activé un quart). `semaine` = sortie de
 * `semaineDe` (lundi en premier).
 */
export function joursAffiches(semaine: Jour[], joursAvecAffectation: ReadonlySet<string>): Jour[] {
  return semaine.filter((d, i) => i < 5 || joursAvecAffectation.has(d.iso));
}

/** Date du jour (aaaa-mm-jj) dans le fuseau du site — pas celui du serveur (UTC). */
export function aujourdhuiDans(fuseau: string, maintenant: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).format(maintenant);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(maintenant);
  }
}
