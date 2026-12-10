import { describe, expect, it } from "vitest";
import { basculerSelection, ecrireListe, lireListe, MAX_VALEURS_FILTRE, premiereValeur } from "./planning-filtres";
import { fondInterimPlanning, INTERIM_FEMME_BG } from "./planning-interim";
import { INTERIM_BG } from "./interim";

describe("filtres multi-valeurs du Planning", () => {
  it("lecture : vide, doublons, espaces", () => {
    expect(lireListe("")).toEqual([]);
    expect(lireListe(undefined)).toEqual([]);
    expect(lireListe("a, b,,a")).toEqual(["a", "b"]);
  });
  it("lecture bornée", () => {
    const v = Array.from({ length: 30 }, (_, i) => `x${i}`).join(",");
    expect(lireListe(v)).toHaveLength(MAX_VALEURS_FILTRE);
  });
  it("clic simple = une seule valeur", () => {
    expect(basculerSelection(["a", "b"], "c", false)).toEqual(["c"]);
    expect(basculerSelection(["a"], "a", false)).toEqual(["a"]);
  });
  it("Ctrl+clic ajoute puis retire", () => {
    expect(basculerSelection(["a"], "b", true)).toEqual(["a", "b"]);
    expect(basculerSelection(["a", "b"], "a", true)).toEqual(["b"]);
    expect(basculerSelection(["a"], "a", true)).toEqual([]);
  });
  it("écriture et première valeur", () => {
    expect(ecrireListe(["a", "b"])).toBe("a,b");
    expect(premiereValeur("a,b")).toBe("a");
    expect(premiereValeur("all")).toBe("all");
    expect(premiereValeur("")).toBe("");
  });
});

describe("fond du nom d'un intérimaire au Planning", () => {
  it("femme = gris, homme ou non renseigné = jaune, non intérimaire = rien", () => {
    expect(fondInterimPlanning(true, "F")).toBe(INTERIM_FEMME_BG);
    expect(fondInterimPlanning(true, "H")).toBe(INTERIM_BG);
    expect(fondInterimPlanning(true, null)).toBe(INTERIM_BG);
    expect(fondInterimPlanning(false, "F")).toBeUndefined();
  });
});
