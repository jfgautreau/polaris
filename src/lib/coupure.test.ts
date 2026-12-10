import { describe, expect, it } from "vitest";
import { decalerIso, defautsAvecVoisins, defautsDuJour, defautsPersonne, hmDe, isoDe, jourLong, libelleJour, libelleRepos, messageRefusCoupure, periode, phraseCoupure, type Periode } from "./coupure";

const P = (iso: string, d: string, f: string) => periode(iso, d, f)!;

describe("periode", () => {
  it("borne manquante = pas de période", () => {
    expect(periode("2026-12-08", "05:00", null)).toBeNull();
    expect(periode("2026-12-08", "", "13:00")).toBeNull();
  });
  it("une nuit finit le lendemain", () => {
    const n = P("2026-12-08", "21:00", "05:00");
    expect(n.fin - n.debut).toBe(8 * 60);
  });
  it("accepte les secondes (HH:MM:SS)", () => {
    expect(P("2026-12-08", "05:00:00", "13:00:00").fin - P("2026-12-08", "05:00", "13:00").debut).toBe(8 * 60);
  });
});

describe("defautsDuJour", () => {
  const avec = (m: Record<string, Periode>) => (iso: string) => m[iso];

  it("après-midi puis matin : 8 h de repos -> défaut avec la veille", () => {
    const d = defautsDuJour("2026-12-09", P("2026-12-09", "05:00", "13:00"), avec({ "2026-12-08": P("2026-12-08", "13:00", "21:00") }));
    expect(d).toEqual([{ avec: "2026-12-08", sens: "veille", reposMin: 8 * 60 }]);
  });
  it("exactement 11 h : conforme", () => {
    const d = defautsDuJour("2026-12-09", P("2026-12-09", "08:00", "16:00"), avec({ "2026-12-08": P("2026-12-08", "13:00", "21:00") }));
    expect(d).toEqual([]);
  });
  it("le lendemain est contrôlé aussi", () => {
    const d = defautsDuJour("2026-12-08", P("2026-12-08", "13:00", "21:00"), avec({ "2026-12-09": P("2026-12-09", "05:00", "13:00") }));
    expect(d).toEqual([{ avec: "2026-12-09", sens: "lendemain", reposMin: 8 * 60 }]);
  });
  it("nuit la veille (21:00-05:00) puis journée à 13:00 : 8 h", () => {
    const d = defautsDuJour("2026-12-09", P("2026-12-09", "13:00", "21:00"), avec({ "2026-12-08": P("2026-12-08", "21:00", "05:00") }));
    expect(d[0].reposMin).toBe(8 * 60);
  });
  it("vendredi soir -> lundi matin : le week-end compte, aucun défaut", () => {
    // Vendredi 11/12 13:00-21:00, lundi 14/12 05:00 : rien samedi ni dimanche.
    const m = new Map<string, Periode>([
      ["2026-12-11", P("2026-12-11", "13:00", "21:00")],
      ["2026-12-14", P("2026-12-14", "05:00", "13:00")],
    ]);
    expect(defautsPersonne(m).size).toBe(0);
  });
  it("dimanche travaillé puis lundi matin : contrôlé à cheval sur deux semaines", () => {
    const m = new Map<string, Periode>([
      ["2026-12-13", P("2026-12-13", "14:00", "22:00")],
      ["2026-12-14", P("2026-12-14", "05:00", "13:00")],
    ]);
    const d = defautsPersonne(m);
    expect(d.get("2026-12-14")?.[0]).toMatchObject({ sens: "veille", reposMin: 7 * 60 });
    expect(d.get("2026-12-13")?.[0]).toMatchObject({ sens: "lendemain", reposMin: 7 * 60 });
  });
});

describe("refus détaillé (Planning)", () => {
  const veille = P("2026-12-08", "13:00", "21:00");
  it("heures et jours d'un instant, nuit comprise", () => {
    const n = P("2026-12-08", "21:00", "05:00");
    expect(hmDe(n.debut)).toBe("21:00");
    expect(hmDe(n.fin)).toBe("05:00");
    expect(isoDe(n.debut)).toBe("2026-12-08");
    expect(isoDe(n.fin)).toBe("2026-12-09");
    expect(jourLong("2026-12-09")).toBe("mercredi 09/12");
  });
  it("phrase avec la veille", () => {
    const p = P("2026-12-09", "05:00", "13:00");
    const v = { veille, lendemain: null };
    const [d] = defautsAvecVoisins("2026-12-09", p, v);
    expect(phraseCoupure("Paul", p, d, v)).toBe(
      "Paul finit à 21:00 mardi 08/12, ne peut pas commencer à 05:00 mercredi 09/12 : 8 h de repos au lieu de 11 h",
    );
  });
  it("phrase avec le lendemain", () => {
    const p = P("2026-12-08", "13:00", "21:00");
    const v = { veille: null, lendemain: P("2026-12-09", "05:00", "13:00") };
    const [d] = defautsAvecVoisins("2026-12-08", p, v);
    expect(phraseCoupure("Paul", p, d, v)).toBe(
      "Paul commence à 05:00 mercredi 09/12, ne peut pas finir à 21:00 mardi 08/12 : 8 h de repos au lieu de 11 h",
    );
  });
  it("un horaire corrigé respecte les 11 h", () => {
    const v = { veille, lendemain: null };
    expect(defautsAvecVoisins("2026-12-09", P("2026-12-09", "08:00", "16:00"), v)).toEqual([]);
    expect(defautsAvecVoisins("2026-12-09", P("2026-12-09", "07:59", "16:00"), v)).toHaveLength(1);
  });
});

describe("libellés", () => {
  it("repos", () => {
    expect(libelleRepos(480)).toBe("8 h");
    expect(libelleRepos(510)).toBe("8 h 30");
    expect(libelleRepos(-30)).toBe("0 h");
  });
  it("jour et décalage", () => {
    expect(libelleJour("2026-12-08")).toBe("mar. 08/12");
    expect(decalerIso("2026-12-31", 1)).toBe("2027-01-01");
  });
  it("message de refus", () => {
    expect(messageRefusCoupure("2026-12-09", [{ avec: "2026-12-08", sens: "veille", reposMin: 480 }])).toContain(
      "repos de 8 h avec la veille (mar. 08/12)",
    );
  });
});
