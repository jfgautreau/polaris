import { describe, it, expect } from "vitest";
import { departsDeLaSemaine, type ContratFin } from "./fins-contrat";

const c = (personne_id: string, date_debut: string | null, date_fin: string | null, type_contrat = "INTERIM", motif_fin: string | null = null): ContratFin => ({
  personne_id, type_contrat, date_debut, date_fin, motif_fin,
});

const L = "2026-12-15", D = "2026-12-21";

describe("departsDeLaSemaine", () => {
  it("garde une fin sans suite dans la semaine", () => {
    const r = departsDeLaSemaine([c("a", "2026-10-01", "2026-12-17", "CDD", "Fin de CDD")], L, D);
    expect(r).toEqual([{ personne_id: "a", type_contrat: "CDD", date_fin: "2026-12-17", motif_fin: "Fin de CDD" }]);
  });
  it("ignore une fin hors de la semaine", () => {
    expect(departsDeLaSemaine([c("a", "2026-10-01", "2026-12-14"), c("b", "2026-10-01", "2026-12-22")], L, D)).toEqual([]);
  });
  it("écarte un renouvellement (reprise le lundi après une fin le vendredi)", () => {
    expect(departsDeLaSemaine([c("a", "2026-10-01", "2026-12-19"), c("a", "2026-12-22", null)], L, D)).toEqual([]);
  });
  it("écarte un contrat qui chevauche et va plus loin", () => {
    expect(departsDeLaSemaine([c("a", "2026-10-01", "2026-12-17"), c("a", "2026-12-01", "2027-03-01")], L, D)).toEqual([]);
  });
  it("garde le départ si la reprise est lointaine", () => {
    const r = departsDeLaSemaine([c("a", "2026-10-01", "2026-12-17"), c("a", "2027-02-01", null)], L, D);
    expect(r.map((x) => x.personne_id)).toEqual(["a"]);
  });
  it("une seule ligne par personne (fin la plus tardive), triée par date", () => {
    const r = departsDeLaSemaine([c("b", "2026-12-01", "2026-12-16"), c("a", "2026-12-01", "2026-12-18"), c("a", "2026-12-01", "2026-12-20")], L, D);
    expect(r.map((x) => [x.personne_id, x.date_fin])).toEqual([["b", "2026-12-16"], ["a", "2026-12-20"]]);
  });
});
