import { describe, expect, it } from "vitest";
import { filtresRetour, lienPlanning, avecRetour } from "./retour-planning";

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
