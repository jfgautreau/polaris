import { describe, expect, it } from "vitest";
import { lireTri, trierAvecVidesEnFin, triSuivant } from "./personnel-tri";

type P = { id: string; nom: string; livret: string | null };
const dep = (a: P, b: P) => a.nom.localeCompare(b.nom) || a.id.localeCompare(b.id);
const gens: P[] = [
  { id: "1", nom: "MARTIN", livret: "2026-03-01" },
  { id: "2", nom: "DUPONT", livret: null },
  { id: "3", nom: "ÉLIE", livret: "2025-12-31" },
  { id: "4", nom: "BERNARD", livret: "2026-11-15" },
  { id: "5", nom: "ABEL", livret: "" },
];

describe("trierAvecVidesEnFin", () => {
  it("dates en ordre chronologique, vides en fin (croissant)", () => {
    const r = trierAvecVidesEnFin(gens, (p) => p.livret, "asc", dep).map((p) => p.id);
    expect(r).toEqual(["3", "1", "4", "5", "2"]);
  });
  it("décroissant : vides toujours en fin", () => {
    const r = trierAvecVidesEnFin(gens, (p) => p.livret, "desc", dep).map((p) => p.id);
    expect(r).toEqual(["4", "1", "3", "5", "2"]);
  });
  it("texte sans accents ni casse", () => {
    const r = trierAvecVidesEnFin(gens, (p) => p.nom, "asc", dep).map((p) => p.nom);
    expect(r).toEqual(["ABEL", "BERNARD", "DUPONT", "ÉLIE", "MARTIN"]);
  });
  it("nombres dans le texte en ordre naturel", () => {
    const xs = [{ id: "a", v: "10" }, { id: "b", v: "9" }, { id: "c", v: "42" }];
    const r = trierAvecVidesEnFin(xs, (x) => x.v, "asc", (a, b) => a.id.localeCompare(b.id)).map((x) => x.v);
    expect(r).toEqual(["9", "10", "42"]);
  });
  it("ne modifie pas la liste d'origine", () => {
    const copie = [...gens];
    trierAvecVidesEnFin(gens, (p) => p.nom, "desc", dep);
    expect(gens).toEqual(copie);
  });
});

describe("triSuivant / lireTri", () => {
  it("1er clic croissant, 2e décroissant, autre colonne = croissant", () => {
    const t1 = triSuivant(null, "nom");
    expect(t1).toEqual({ col: "nom", sens: "asc" });
    const t2 = triSuivant(t1, "nom");
    expect(t2).toEqual({ col: "nom", sens: "desc" });
    expect(triSuivant(t2, "nom")).toEqual({ col: "nom", sens: "asc" });
    expect(triSuivant(t2, "prenom")).toEqual({ col: "prenom", sens: "asc" });
  });
  it("lit l'URL, ignore une colonne inconnue", () => {
    expect(lireTri("nom", "desc", ["nom"])).toEqual({ col: "nom", sens: "desc" });
    expect(lireTri("nom", null, ["nom"])).toEqual({ col: "nom", sens: "asc" });
    expect(lireTri("pirate", "desc", ["nom"])).toBeNull();
    expect(lireTri(null, null, ["nom"])).toBeNull();
  });
});
