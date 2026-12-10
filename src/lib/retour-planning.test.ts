import { describe, expect, it } from "vitest";
import { filtresRetour, lienPlanning, avecRetour, preselectionAffichage } from "./retour-planning";

describe("retour au Planning depuis l'Affichage", () => {
  it("ne garde que les filtres connus du Planning", () => {
    expect(filtresRetour("quart=matin&atelier=a1&semaine=2026-11-30&next=https://x.example&pend=1")).toBe(
      "semaine=2026-11-30&atelier=a1&quart=matin&pend=1",
    );
  });
  it("vide ou absent : pas de retour", () => {
    expect(filtresRetour(undefined)).toBe("");
    expect(filtresRetour("")).toBe("");
    expect(filtresRetour("x=1")).toBe("");
  });
  it("borne la longueur des valeurs", () => {
    expect(filtresRetour(`search=${"a".repeat(300)}`)).toBe(`search=${"a".repeat(100)}`);
  });
  it("le lien de retour reste toujours /planning", () => {
    expect(lienPlanning("")).toBe("/planning");
    expect(lienPlanning("quart=matin")).toBe("/planning?quart=matin");
  });
  it("ajoute le paramètre retour avec ou sans « ? »", () => {
    expect(avecRetour("/affichage", "")).toBe("/affichage");
    expect(avecRetour("/affichage", "quart=matin&pend=1")).toBe("/affichage?retour=quart%3Dmatin%26pend%3D1");
    expect(avecRetour("/affichage/impression?atelier=a1", "quart=matin")).toBe("/affichage/impression?atelier=a1&retour=quart%3Dmatin");
  });
});

describe("filtresRetour — listes (multi-sélection)", () => {
  it("garde plusieurs services entiers, au-delà de 100 caractères", () => {
    const ids = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333"];
    expect(new URLSearchParams(filtresRetour(`atelier=${ids.join(",")}&mgr=1`)).get("atelier")).toBe(ids.join(","));
    expect(new URLSearchParams(filtresRetour("mgr=1")).get("mgr")).toBe("1");
  });
});

describe("preselectionAffichage (bouton TV du Planning)", () => {
  const ids = ["a1", "a2", "a3"];
  it("sans retour : rien de coché, date du jour", () => {
    expect(preselectionAffichage("", ids, "2026-12-10")).toEqual({ coches: [], date: "2026-12-10" });
  });
  it("coche tous les services existants du filtre, dans l'ordre de la liste", () => {
    expect(preselectionAffichage("atelier=a3,inconnu,a1", ids, "2026-12-10").coches).toEqual(["a1", "a3"]);
  });
  it("date : aujourd'hui dans la semaine regardée, sinon son lundi", () => {
    expect(preselectionAffichage("semaine=2026-12-07", ids, "2026-12-10").date).toBe("2026-12-10");
    expect(preselectionAffichage("semaine=2026-12-21", ids, "2026-12-10").date).toBe("2026-12-21");
    expect(preselectionAffichage("quart=matin", ids, "2026-12-10").date).toBe("2026-12-10");
  });
});
