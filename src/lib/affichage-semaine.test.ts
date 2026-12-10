import { describe, it, expect } from "vitest";
import { semaineDe, joursAffiches, aujourdhuiDans } from "./affichage-semaine";

describe("semaineDe", () => {
  it("un mardi donne la semaine du lundi au dimanche", () => {
    const s = semaineDe(new Date(2026, 11, 8)); // mardi 8 décembre 2026
    expect(s.map((d) => d.iso)).toEqual([
      "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13",
    ]);
    expect(s[0].nom).toBe("Lundi");
  });
  it("un dimanche reste dans sa semaine (lundi précédent)", () => {
    expect(semaineDe(new Date(2026, 11, 13))[0].iso).toBe("2026-12-07");
  });
});

describe("joursAffiches", () => {
  const s = semaineDe(new Date(2026, 11, 9));
  it("lundi → vendredi sans affectation le week-end", () => {
    expect(joursAffiches(s, new Set()).map((d) => d.iso)).toEqual([
      "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11",
    ]);
  });
  it("lundi → vendredi même sans aucune affectation en semaine", () => {
    expect(joursAffiches(s, new Set(["2026-12-08"]))).toHaveLength(5);
  });
  it("samedi seul s'il porte une affectation", () => {
    expect(joursAffiches(s, new Set(["2026-12-12"])).map((d) => d.iso).slice(-1)).toEqual(["2026-12-12"]);
    expect(joursAffiches(s, new Set(["2026-12-12"]))).toHaveLength(6);
  });
  it("dimanche seul, sans samedi", () => {
    const j = joursAffiches(s, new Set(["2026-12-13"])).map((d) => d.iso);
    expect(j).toHaveLength(6);
    expect(j).not.toContain("2026-12-12");
    expect(j).toContain("2026-12-13");
  });
  it("samedi et dimanche", () => {
    expect(joursAffiches(s, new Set(["2026-12-12", "2026-12-13"]))).toHaveLength(7);
  });
  it("une affectation hors de la semaine n'ajoute rien", () => {
    expect(joursAffiches(s, new Set(["2026-12-19"]))).toHaveLength(5);
  });
});

describe("aujourdhuiDans", () => {
  it("prend la date du fuseau du site, pas celle d'UTC", () => {
    // 23 h 30 UTC le 9 = 0 h 30 le 10 à Paris (hiver, UTC+1).
    expect(aujourdhuiDans("Europe/Paris", new Date(Date.UTC(2026, 11, 9, 23, 30)))).toBe("2026-12-10");
  });
  it("fuseau invalide : repli sur Paris", () => {
    expect(aujourdhuiDans("Pas/Un_Fuseau", new Date(Date.UTC(2026, 11, 9, 23, 30)))).toBe("2026-12-10");
  });
});
