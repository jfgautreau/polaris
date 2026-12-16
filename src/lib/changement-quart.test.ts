import { describe, expect, it } from "vitest";
import { optionsQuart, raisonQuartIndisponible, type ChangementQuart } from "./changement-quart";

const c: ChangementQuart = {
  quartsChoix: [
    { code: "matin", libelle: "Matin" },
    { code: "aprem", libelle: "Après-midi" },
    { code: "nuit", libelle: "Nuit" },
  ],
  etatQuart: { "2026-12-16|matin": true, "2026-12-16|aprem": true, "2026-12-16|nuit": false },
  cycleQuarts: { p1: ["matin", "aprem", "nuit"], p2: ["matin"] },
};

describe("changement de quart", () => {
  it("propose un quart ouvert où le poste tourne", () => {
    expect(raisonQuartIndisponible(c, "p1", "2026-12-16", "aprem")).toBeNull();
  });
  it("grise un quart où le poste ne tourne pas", () => {
    expect(raisonQuartIndisponible(c, "p2", "2026-12-16", "aprem")).toMatch(/ne tourne pas/);
  });
  it("grise un quart fermé par l'ordo", () => {
    expect(raisonQuartIndisponible(c, "p1", "2026-12-16", "nuit")).toMatch(/fermé par l'ordo/);
  });
  it("grise un quart non initialisé ce jour-là", () => {
    expect(raisonQuartIndisponible(c, "p1", "2026-12-17", "aprem")).toMatch(/pas de production/);
  });
  it("marque le quart actuel sans raison", () => {
    const o = optionsQuart(c, "p1", "2026-12-16", "matin");
    expect(o.map((x) => [x.code, x.actuel, x.raison === null])).toEqual([
      ["matin", true, true],
      ["aprem", false, true],
      ["nuit", false, false],
    ]);
  });
});
