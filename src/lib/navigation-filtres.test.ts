import { describe, expect, it } from "vitest";
import { jourValide, lundiDe, jourDansSemaine, traduireJour, lienAvec, lienCockpit, lienMenu, ECRANS } from "./navigation-filtres";

const qs = (s: string) => new URLSearchParams(s);

describe("dates entre Planning, Placement et Ordonnancement", () => {
  it("jourValide refuse un format ou une date impossible", () => {
    expect(jourValide("2026-12-10")).toBe("2026-12-10");
    expect(jourValide("2026-02-30")).toBe("");
    expect(jourValide("10/12/2026")).toBe("");
    expect(jourValide(null)).toBe("");
  });
  it("lundiDe recale sur le lundi", () => {
    expect(lundiDe("2026-12-10")).toBe("2026-12-07"); // jeudi
    expect(lundiDe("2026-12-07")).toBe("2026-12-07");
    expect(lundiDe("2026-12-13")).toBe("2026-12-07"); // dimanche
    expect(lundiDe("2027-01-01")).toBe("2026-12-28"); // à cheval sur l'année
    expect(lundiDe("x")).toBe("");
  });
  it("Placement : aujourd'hui si dans la semaine, sinon le lundi", () => {
    expect(jourDansSemaine("2026-12-07", "2026-12-10")).toBe("2026-12-10");
    expect(jourDansSemaine("2026-12-14", "2026-12-10")).toBe("2026-12-14");
    expect(jourDansSemaine("2026-11-30", "2026-12-10")).toBe("2026-11-30");
    expect(jourDansSemaine("2026-12-07", "")).toBe("2026-12-07");
    expect(jourDansSemaine("", "2026-12-10")).toBe("");
  });
  it("traduireJour selon la destination", () => {
    expect(traduireJour("2026-12-10", "semaine", "2026-12-10")).toBe("2026-12-07");
    expect(traduireJour("2026-12-10", "debut", "2026-12-10")).toBe("2026-12-07");
    expect(traduireJour("2026-12-07", "date", "2026-12-10")).toBe("2026-12-10");
  });
});

describe("lienMenu", () => {
  const AUJ = "2026-12-10";
  it("Planning → Placement : jour de la semaine regardée", () => {
    expect(lienMenu({ pathname: "/planning", href: "/placement", params: qs("semaine=2026-12-07&quart=matin"), aujourdhui: AUJ })).toBe(
      "/placement?quart=matin&date=2026-12-10",
    );
    expect(lienMenu({ pathname: "/planning", href: "/placement", params: qs("semaine=2026-12-14"), aujourdhui: AUJ })).toBe(
      "/placement?date=2026-12-14",
    );
  });
  it("Placement → Planning et Ordonnancement : le lundi", () => {
    expect(lienMenu({ pathname: "/placement", href: "/planning", params: qs("date=2026-12-17"), aujourdhui: AUJ })).toBe(
      "/planning?semaine=2026-12-14",
    );
    expect(lienMenu({ pathname: "/placement", href: "/ordonnancement", params: qs("date=2026-12-17&atelier=a1&quart=matin") })).toBe(
      "/ordonnancement?debut=2026-12-14",
    );
  });
  it("Ordonnancement → Planning / Placement", () => {
    expect(lienMenu({ pathname: "/ordonnancement", href: "/planning", params: qs("debut=2026-12-21"), aujourdhui: AUJ })).toBe(
      "/planning?semaine=2026-12-21",
    );
    expect(lienMenu({ pathname: "/ordonnancement", href: "/placement", params: qs("debut=2026-12-07"), aujourdhui: AUJ })).toBe(
      "/placement?date=2026-12-10",
    );
  });
  it("sans date à la source : rien n'est posé", () => {
    expect(lienMenu({ pathname: "/planning", href: "/ordonnancement", params: qs("quart=matin"), aujourdhui: AUJ })).toBe("/ordonnancement");
    expect(lienMenu({ pathname: "/planning", href: "/placement", params: qs("semaine=n'importe"), aujourdhui: AUJ })).toBe("/placement");
  });
  it("même écran : lien nu", () => {
    expect(lienMenu({ pathname: "/planning", href: "/planning", params: qs("semaine=2026-12-07") })).toBe("/planning");
  });
  it("multi-sélection : la liste entière vers un écran multi, la première valeur vers le Placement", () => {
    expect(lienMenu({ pathname: "/planning", href: "/personnel", params: qs("atelier=a,b&equipe=e1,e2") })).toBe(
      "/personnel?equipe=e1%2Ce2&service=a%2Cb",
    );
    expect(lienMenu({ pathname: "/matrice", href: "/placement", params: qs("atelier=a,b&equipe=e1,e2") })).toBe(
      "/placement?equipe=e1&atelier=a",
    );
  });
  it("Absences et Visites reçoivent l'équipe (dialecte simple)", () => {
    expect(ECRANS["/absences-specifiques"].equipe).toBe("simple");
    expect(lienMenu({ pathname: "/planning", href: "/absences-specifiques", params: qs("equipe=e1&atelier=a1&search=Dup") })).toBe(
      "/absences-specifiques?search=Dup&equipe=e1&atelier=a1",
    );
    expect(lienMenu({ pathname: "/personnel", href: "/visites", params: qs("equipe=e1&service=a1&search=Dup") })).toBe(
      "/visites?search=Dup&equipe=e1&atelier=a1",
    );
    // « all » (Planning) = toutes : rien en dialecte simple.
    expect(lienMenu({ pathname: "/planning", href: "/visites", params: qs("equipe=all") })).toBe("/visites");
  });
  it("Bilans : équipe reportée, quart de session seulement si la source porte un quart", () => {
    expect(lienMenu({ pathname: "/personnel", href: "/bilans", params: qs("equipe=e1&service=a1"), quartSession: "matin" })).toBe(
      "/bilans?equipe=e1&atelier=a1",
    );
    expect(lienMenu({ pathname: "/planning", href: "/bilans", params: qs("atelier=a1"), quartSession: "matin" })).toBe(
      "/bilans?atelier=a1&quart=matin",
    );
    expect(lienMenu({ pathname: "/placement", href: "/bilans", params: qs("quart=nuit"), quartSession: "matin" })).toBe("/bilans?quart=nuit");
  });
  it("Planning garde le quart de session depuis un écran sans quart", () => {
    expect(lienMenu({ pathname: "/personnel", href: "/planning", params: qs(""), quartSession: "matin" })).toBe("/planning?quart=matin");
  });
  it("d'un rapport vers le Cockpit : service, quart, équipe du rapport", () => {
    expect(lienMenu({ pathname: "/bilans/polyvalence", href: "/bilans", params: qs("atelier=a1&equipe=e1&x=1"), quartSession: "matin" })).toBe(
      "/bilans?atelier=a1&equipe=e1",
    );
    expect(lienMenu({ pathname: "/bilans", href: "/bilans", params: qs("atelier=a1") })).toBe("/bilans");
  });
  it("d'un rapport vers un autre écran : l'équipe du rapport suit", () => {
    expect(lienMenu({ pathname: "/bilans/recyclages", href: "/matrice", params: qs("atelier=a1&equipe=e1") })).toBe(
      "/matrice?equipe=e1&atelier=a1",
    );
  });
});

describe("lienAvec", () => {
  it("n'ajoute que les valeurs non vides", () => {
    expect(lienAvec("/matrice/bilan", { atelier: "a1", equipe: "" })).toBe("/matrice/bilan?atelier=a1");
    expect(lienAvec("/matrice", { atelier: undefined, equipe: null })).toBe("/matrice");
    expect(lienAvec("/matrice", { atelier: "a1", equipe: "e 1" })).toBe("/matrice?atelier=a1&equipe=e+1");
  });
});

describe("lienCockpit", () => {
  it("ne garde que service, quart, équipe", () => {
    expect(lienCockpit(qs("atelier=a1&quart=matin&equipe=e1&horizon=90"))).toBe("/bilans?atelier=a1&quart=matin&equipe=e1");
    expect(lienCockpit(qs("horizon=90"))).toBe("/bilans");
  });
});
