import { describe, expect, it } from "vitest";
import { libellePlage, moisFrise, rangSousFenetre, semainesFrise } from "./frise-semaines";

describe("frise des semaines", () => {
  const lundi = new Date(2026, 11, 14); // S51

  it("liste les semaines autour du pivot, pivot au rang `avant`", () => {
    const s = semainesFrise(lundi, 2, 3);
    expect(s).toHaveLength(6);
    expect(s[2]).toEqual({ iso: "2026-12-14", num: 51, date: "14/12", annee: 2026 });
    expect(s.map((x) => x.num)).toEqual([49, 50, 51, 52, 53, 1]);
  });

  it("range chaque semaine sous le mois de son jeudi, janvier avec l'année", () => {
    // S49 (30/11 -> jeudi 3/12) est en décembre ; S1 2027 (04/01) en janvier 2027.
    const m = moisFrise(semainesFrise(lundi, 2, 3));
    expect(m.map((x) => [x.libelle, x.nb])).toEqual([
      ["Déc", 5],
      ["Janv 2027", 1],
    ]);
    expect(m[1].janvier).toBe(true);
  });

  it("borne le rang sous la fenêtre", () => {
    expect(rangSousFenetre(-50, 44, 10)).toBe(0);
    expect(rangSousFenetre(44 * 4 + 20, 44, 10)).toBe(4);
    expect(rangSousFenetre(44 * 4 + 23, 44, 10)).toBe(5);
    expect(rangSousFenetre(44 * 50, 44, 10)).toBe(7);
    // Fenêtre de 2 semaines (Ordonnancement) : la dernière place est la 8e.
    expect(rangSousFenetre(44 * 50, 44, 10, 2)).toBe(8);
  });

  it("écrit toujours l'année dans la plage, deux fois à cheval sur deux années", () => {
    const s = semainesFrise(lundi, 0, 3); // S51, S52, S53 (2026), S1 2027
    expect(s.map((x) => x.annee)).toEqual([2026, 2026, 2026, 2027]);
    expect(libellePlage(s[0], s[2])).toBe("S51 → S53 2026");
    expect(libellePlage(s[1], s[3])).toBe("S52 2026 → S1 2027");
  });
});
