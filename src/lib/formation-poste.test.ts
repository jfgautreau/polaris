import { describe, expect, it } from "vitest";
import {
  optionsPostesFormation,
  postesProposes,
  posteAEnregistrer,
  formationsSurPoste,
  quartDeLEquipe,
  quartsDeLaFormation,
  formationSurQuart,
} from "./formation-poste";

const lignes = [
  {
    id: "L3", nom: "Ligne 3", actif: true, ordre_affichage: 2, atelier_id: "A1",
    poste: [
      { id: "p-cond", nom: "Conducteur", actif: true, ordre_affichage: 1 },
      { id: "p-att", nom: "CDT", actif: true, ordre_affichage: 0, zone_attente: true },
      { id: "p-off", nom: "Ancien", actif: false, ordre_affichage: 2 },
    ],
  },
  {
    id: "L1", nom: "Ligne 1", actif: true, ordre_affichage: 1, atelier_id: "A1",
    poste: [{ id: "p-emb", nom: "Emballeur", actif: true, ordre_affichage: 1 }],
  },
  { id: "LX", nom: "Ligne fermée", actif: false, ordre_affichage: 0, atelier_id: "A1", poste: [{ id: "p-x", nom: "X", actif: true, ordre_affichage: 0 }] },
  { id: "L9", nom: "Ligne B", actif: true, ordre_affichage: 0, atelier_id: "A0", poste: [{ id: "p-b", nom: "B", actif: true, ordre_affichage: 0 }] },
];
const ateliers = [
  { id: "A1", nom: "Fabrication", ordre_affichage: 2 },
  { id: "A0", nom: "Abattage", ordre_affichage: 1 },
];

describe("optionsPostesFormation", () => {
  it("classe par service, ligne puis poste ; écarte inactifs et zone d'attente", () => {
    const o = optionsPostesFormation(lignes, ateliers, new Map(), new Map());
    expect(o.map((x) => x.id)).toEqual(["p-b", "p-emb", "p-cond"]);
    expect(o[1].groupe).toBe("Fabrication · Ligne 1");
  });
  it("combine les dates de la ligne et du poste", () => {
    const o = optionsPostesFormation(
      lignes,
      ateliers,
      new Map([["L3", { date_ouverture: "2026-01-01", date_fermeture: "2026-12-31" }]]),
      new Map([["p-cond", { date_ouverture: "2026-03-01", date_fermeture: null }]]),
    );
    const c = o.find((x) => x.id === "p-cond")!;
    expect(c.ouvre).toBe("2026-03-01");
    expect(c.ferme).toBe("2026-12-31");
  });
});

describe("postesProposes", () => {
  const o = optionsPostesFormation(lignes, ateliers, new Map(), new Map([["p-emb", { date_ouverture: null, date_fermeture: "2026-06-30" }]]));
  it("filtre les postes fermés ce jour et groupe", () => {
    const g = postesProposes(o, "2026-12-10");
    expect(g.map((x) => x.groupe)).toEqual(["Abattage · Ligne B", "Fabrication · Ligne 3"]);
  });
  it("garde le poste déjà choisi même fermé", () => {
    const g = postesProposes(o, "2026-12-10", "p-emb");
    expect(g.flatMap((x) => x.postes.map((p) => p.id))).toContain("p-emb");
  });
});

describe("posteAEnregistrer", () => {
  const fp = new Set(["m-fa"]);
  it("garde le poste pour un motif Formation sur poste", () => {
    expect(posteAEnregistrer("m-fa", fp, "p1")).toBe("p1");
  });
  it("remet à vide pour un autre motif ou un jour posté", () => {
    expect(posteAEnregistrer("m-cp", fp, "p1")).toBeNull();
    expect(posteAEnregistrer(null, fp, "p1")).toBeNull();
    expect(posteAEnregistrer("m-fa", fp, "")).toBeNull();
  });
});

describe("formationsSurPoste", () => {
  const fp = new Set(["m-fa"]);
  it("exige le motif ET le poste de la pendule", () => {
    const m = formationsSurPoste(
      [
        { personne_id: "a", jour: "2026-12-10", motif_absence_id: "m-fa" },
        { personne_id: "b", jour: "2026-12-10", motif_absence_id: "m-cp" },
        { personne_id: "c", jour: "2026-12-10", motif_absence_id: "m-fa" },
      ],
      [
        { personne_id: "a", jour: "2026-12-10", poste_id: "p1" },
        { personne_id: "b", jour: "2026-12-10", poste_id: "p1" }, // motif changé : ignoré
        { personne_id: "c", jour: "2026-12-10", poste_id: null },
      ],
      fp,
    );
    expect([...m]).toEqual([["a:2026-12-10", "p1"]]);
  });
});

describe("quart de la formation", () => {
  it("quart fixe puis rotation", () => {
    const fixes = new Map<string, string | null>([["E1", "nuit"], ["E2", null]]);
    expect(quartDeLEquipe("E1", fixes, { E1: "matin" })).toBe("nuit");
    expect(quartDeLEquipe("E2", fixes, { E2: "aprem" })).toBe("aprem");
    expect(quartDeLEquipe(null, fixes, {})).toBeNull();
  });
  it("quart de l'équipe s'il est dans le cycle du poste, sinon tous les quarts du poste", () => {
    expect(quartsDeLaFormation("matin", ["matin", "aprem"])).toEqual(["matin"]);
    expect(quartsDeLaFormation("nuit", ["matin", "aprem"])).toEqual(["matin", "aprem"]);
    expect(quartsDeLaFormation(null, ["journee"])).toEqual(["journee"]);
    expect(formationSurQuart("aprem", "matin", ["matin", "aprem"])).toBe(false);
    expect(formationSurQuart("aprem", null, ["matin", "aprem"])).toBe(true);
  });
});
