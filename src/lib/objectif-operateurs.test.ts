import { describe, expect, it } from "vitest";
import { cleObjectif, lireNombreObjectif, objectifTotal } from "./objectif-operateurs";

describe("lireNombreObjectif", () => {
  it("vide ou null = retour au Référentiel", () => {
    expect(lireNombreObjectif("")).toBeNull();
    expect(lireNombreObjectif("  ")).toBeNull();
    expect(lireNombreObjectif(null)).toBeNull();
    expect(lireNombreObjectif(undefined)).toBeNull();
  });
  it("entiers de 0 à 999", () => {
    expect(lireNombreObjectif("0")).toBe(0);
    expect(lireNombreObjectif(" 12 ")).toBe(12);
    expect(lireNombreObjectif(7)).toBe(7);
    expect(lireNombreObjectif("999")).toBe(999);
  });
  it("refuse le reste", () => {
    expect(lireNombreObjectif("-1")).toBeUndefined();
    expect(lireNombreObjectif("1,5")).toBeUndefined();
    expect(lireNombreObjectif("abc")).toBeUndefined();
    expect(lireNombreObjectif("1000")).toBeUndefined();
  });
});

describe("objectifTotal", () => {
  const saisi: Record<string, number> = { condi: 12 };
  const ref: Record<string, number> = { condi: 9, fab: 4 };
  it("saisie de la production prioritaire sur le Référentiel", () => {
    expect(objectifTotal(["condi"], (a) => saisi[a], (a) => ref[a] ?? 0)).toEqual({ valeur: 12, source: "saisi" });
  });
  it("service sans saisie = Référentiel", () => {
    expect(objectifTotal(["fab"], (a) => saisi[a], (a) => ref[a] ?? 0)).toEqual({ valeur: 4, source: "referentiel" });
  });
  it("plusieurs services : somme, source mixte", () => {
    expect(objectifTotal(["condi", "fab"], (a) => saisi[a], (a) => ref[a] ?? 0)).toEqual({ valeur: 16, source: "mixte" });
  });
  it("un objectif saisi à 0 reste une saisie", () => {
    expect(objectifTotal(["condi"], () => 0, () => 9)).toEqual({ valeur: 0, source: "saisi" });
  });
  it("aucun service", () => {
    expect(objectifTotal([], () => undefined, () => 0)).toEqual({ valeur: 0, source: "referentiel" });
  });
});

describe("cleObjectif", () => {
  it("service × jour × quart", () => {
    expect(cleObjectif("a1", "2026-12-14", "matin")).toBe("a1|2026-12-14|matin");
  });
});
