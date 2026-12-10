import { describe, expect, it } from "vitest";
import { calculerComplementFusion, messageDoublonPersonne } from "./fusion-personnes";

const COLS = ["matricule", "numero_badge", "equipe_id", "commentaire"];

describe("calculerComplementFusion", () => {
  it("le matricule du doublon n'entre jamais dans le complément envoyé avant suppression", () => {
    const k = { matricule: null, numero_badge: "", equipe_id: "e1", commentaire: null };
    const d = { matricule: "1234", numero_badge: "B7", equipe_id: "e2", commentaire: "ancien" };
    const { patch, apres } = calculerComplementFusion(k, d, COLS);
    expect(patch).toEqual({ numero_badge: "B7", commentaire: "ancien" });
    expect(apres).toEqual({ matricule: "1234" });
  });
  it("rien à reporter si la fiche gardée a déjà son matricule", () => {
    const { patch, apres } = calculerComplementFusion({ matricule: "1" }, { matricule: "2" }, COLS);
    expect(patch).toEqual({});
    expect(apres).toEqual({});
  });
});

describe("messageDoublonPersonne", () => {
  it("nomme le matricule en double", () => {
    const m = messageDoublonPersonne({
      code: "23505",
      message: 'duplicate key value violates unique constraint "personne_site_matricule_unique"',
      details: "Key (site_id, matricule)=(5b1c0e3a-0000-0000-0000-000000000000, 1234) already exists.",
    });
    expect(m).toContain("« 1234 »");
    expect(m).toContain("matricule");
  });
  it("décrit un autre conflit d'unicité", () => {
    const m = messageDoublonPersonne({
      code: "23505",
      message: 'duplicate key value violates unique constraint "placement_personne_id_jour_key"',
      details: "Key (personne_id, jour)=(abc, 2026-12-10) already exists.",
    });
    expect(m).toContain("jour = 2026-12-10");
    expect(m).toContain("placement_personne_id_jour_key");
  });
  it("null hors conflit d'unicité", () => {
    expect(messageDoublonPersonne({ code: "23503", message: "fk" })).toBeNull();
    expect(messageDoublonPersonne(null)).toBeNull();
  });
});
