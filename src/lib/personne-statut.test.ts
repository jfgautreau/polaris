import { describe, it, expect } from "vitest";
import {
  statutALaDate,
  estActifLe,
  contratCouvreLe,
  estAuTravailLe,
  libelleStatut,
  deriverArriveeDepart,
  motifInactivite,
  dateReprise,
} from "./personne-statut";

describe("statutALaDate", () => {
  it("A_VENIR avant la date d'arrivee", () => {
    expect(statutALaDate({ date_arrivee: "2026-09-01", date_depart_prevu: null }, "2026-08-15")).toBe("A_VENIR");
  });

  it("ACTIF entre arrivee et depart", () => {
    expect(statutALaDate({ date_arrivee: "2026-01-01", date_depart_prevu: "2026-12-31" }, "2026-06-15")).toBe("ACTIF");
  });

  it("ACTIF sans depart prevu, apres l'arrivee", () => {
    expect(statutALaDate({ date_arrivee: "2020-01-01", date_depart_prevu: null }, "2026-08-20")).toBe("ACTIF");
  });

  it("PARTI apres la date de depart", () => {
    expect(statutALaDate({ date_arrivee: "2020-01-01", date_depart_prevu: "2026-06-30" }, "2026-08-01")).toBe("PARTI");
  });

  it("ACTIF le jour meme du depart (borne inclusive)", () => {
    expect(statutALaDate({ date_arrivee: "2020-01-01", date_depart_prevu: "2026-06-30" }, "2026-06-30")).toBe("ACTIF");
  });

  it("ACTIF le jour meme de l'arrivee (borne inclusive)", () => {
    expect(statutALaDate({ date_arrivee: "2026-09-01", date_depart_prevu: null }, "2026-09-01")).toBe("ACTIF");
  });

  it("filet : arrivee nulle -> ACTIF", () => {
    // Ne devrait pas arriver apres backfill, mais le calcul doit rester defini.
    expect(statutALaDate({ date_arrivee: null, date_depart_prevu: null }, "2026-08-20")).toBe("ACTIF");
  });
});

describe("estActifLe", () => {
  it("alias direct de statutALaDate === 'ACTIF'", () => {
    expect(estActifLe({ date_arrivee: "2026-01-01", date_depart_prevu: null }, "2026-08-01")).toBe(true);
    expect(estActifLe({ date_arrivee: "2026-09-01", date_depart_prevu: null }, "2026-08-01")).toBe(false);
  });
});

describe("contratCouvreLe", () => {
  it("vrai si au moins un contrat couvre la date", () => {
    const c = [
      { date_debut: "2026-01-01", date_fin: "2026-06-30" },
      { date_debut: "2026-07-15", date_fin: null }, // CDI ouvert
    ];
    expect(contratCouvreLe(c, "2026-03-15")).toBe(true);
    expect(contratCouvreLe(c, "2026-08-01")).toBe(true);
  });

  it("faux dans un trou entre deux contrats", () => {
    const c = [
      { date_debut: "2026-01-01", date_fin: "2026-06-30" },
      { date_debut: "2026-07-15", date_fin: "2026-12-31" },
    ];
    expect(contratCouvreLe(c, "2026-07-01")).toBe(false);
    expect(contratCouvreLe(c, "2026-07-10")).toBe(false);
    expect(contratCouvreLe(c, "2026-07-14")).toBe(false);
    expect(contratCouvreLe(c, "2026-07-15")).toBe(true);
  });

  it("ignore les contrats sans date_debut", () => {
    const c = [{ date_debut: null, date_fin: "2026-12-31" }];
    expect(contratCouvreLe(c, "2026-06-15")).toBe(false);
  });

  it("faux sur liste vide", () => {
    expect(contratCouvreLe([], "2026-06-15")).toBe(false);
  });

  it("bornes inclusives des deux cotes", () => {
    const c = [{ date_debut: "2026-06-01", date_fin: "2026-06-30" }];
    expect(contratCouvreLe(c, "2026-06-01")).toBe(true);
    expect(contratCouvreLe(c, "2026-06-30")).toBe(true);
    expect(contratCouvreLe(c, "2026-05-31")).toBe(false);
    expect(contratCouvreLe(c, "2026-07-01")).toBe(false);
  });
});

describe("estAuTravailLe", () => {
  it("actif + contrat qui couvre = au travail", () => {
    const p = { date_arrivee: "2026-01-01", date_depart_prevu: null };
    const c = [{ date_debut: "2026-01-01", date_fin: null }];
    expect(estAuTravailLe(p, c, "2026-06-15")).toBe(true);
  });

  it("actif mais dans un trou = pas au travail", () => {
    const p = { date_arrivee: "2026-01-01", date_depart_prevu: null };
    const c = [
      { date_debut: "2026-01-01", date_fin: "2026-06-30" },
      { date_debut: "2026-07-15", date_fin: null },
    ];
    expect(estAuTravailLe(p, c, "2026-07-05")).toBe(false);
  });

  it("A_VENIR = jamais au travail", () => {
    const p = { date_arrivee: "2026-09-01", date_depart_prevu: null };
    const c = [{ date_debut: "2026-09-01", date_fin: null }];
    expect(estAuTravailLe(p, c, "2026-08-15")).toBe(false);
  });

  it("PARTI = jamais au travail", () => {
    const p = { date_arrivee: "2020-01-01", date_depart_prevu: "2026-06-30" };
    const c = [{ date_debut: "2020-01-01", date_fin: null }];
    expect(estAuTravailLe(p, c, "2026-08-15")).toBe(false);
  });

  it("aucun contrat renseigne = on fait confiance au statut", () => {
    // Cas legacy : donnees importees sans contrat_periode.
    const p = { date_arrivee: "2020-01-01", date_depart_prevu: null };
    expect(estAuTravailLe(p, [], "2026-06-15")).toBe(true);
  });
});

describe("libelleStatut", () => {
  it("libelles FR", () => {
    expect(libelleStatut("A_VENIR")).toBe("À venir");
    expect(libelleStatut("ACTIF")).toBe("Actif");
    expect(libelleStatut("PARTI")).toBe("Parti");
  });
});

describe("deriverArriveeDepart", () => {
  it("un seul CDI ouvert -> arrivee = date_debut, depart = null", () => {
    expect(deriverArriveeDepart([{ date_debut: "2026-01-01", date_fin: null }])).toEqual({
      date_arrivee: "2026-01-01",
      date_depart_prevu: null,
    });
  });

  it("un seul CDD ferme -> arrivee et depart aux bornes", () => {
    expect(deriverArriveeDepart([{ date_debut: "2026-01-01", date_fin: "2026-06-30" }])).toEqual({
      date_arrivee: "2026-01-01",
      date_depart_prevu: "2026-06-30",
    });
  });

  it("deux CDD successifs -> arrivee au plus ancien, depart au plus recent", () => {
    expect(
      deriverArriveeDepart([
        { date_debut: "2026-01-01", date_fin: "2026-06-30" },
        { date_debut: "2026-07-15", date_fin: "2026-12-31" },
      ]),
    ).toEqual({ date_arrivee: "2026-01-01", date_depart_prevu: "2026-12-31" });
  });

  it("CDD suivi d'un CDI -> depart = null (contrat ouvert)", () => {
    expect(
      deriverArriveeDepart([
        { date_debut: "2026-01-01", date_fin: "2026-06-30" },
        { date_debut: "2026-07-15", date_fin: null },
      ]),
    ).toEqual({ date_arrivee: "2026-01-01", date_depart_prevu: null });
  });

  it("liste vide -> les deux dates a null", () => {
    expect(deriverArriveeDepart([])).toEqual({ date_arrivee: null, date_depart_prevu: null });
  });

  it("ignore les periodes sans date_debut", () => {
    expect(
      deriverArriveeDepart([
        { date_debut: null, date_fin: "2026-12-31" },
        { date_debut: "2026-01-01", date_fin: "2026-06-30" },
      ]),
    ).toEqual({ date_arrivee: "2026-01-01", date_depart_prevu: "2026-06-30" });
  });
});

describe("motifInactivite — blocage des affectations (2026-09-28)", () => {
  const contrat = [{ date_debut: "2026-01-01", date_fin: "2026-09-30" }];
  it("sous contrat ce jour → autorisé, même si le statut est PARTI (correction d'historique)", () => {
    expect(motifInactivite("PARTI", contrat, "2026-09-15")).toBeNull();
    expect(motifInactivite("ACTIF", contrat, "2026-09-30")).toBeNull();
  });
  it("après le départ → refusé, « personne partie »", () => {
    expect(motifInactivite("PARTI", contrat, "2026-10-05")).toContain("partie");
  });
  it("avant l'arrivée / entre deux contrats → refusé, « hors effectif »", () => {
    expect(motifInactivite("A_VENIR", [{ date_debut: "2026-11-01", date_fin: null }], "2026-10-05")).toContain("hors effectif");
    const deux = [{ date_debut: "2026-01-01", date_fin: "2026-03-31" }, { date_debut: "2026-06-01", date_fin: null }];
    expect(motifInactivite("ACTIF", deux, "2026-04-15")).toContain("hors effectif");
    expect(motifInactivite("ACTIF", deux, "2026-07-01")).toBeNull();
  });
  it("sans contrat : seul le statut PARTI bloque", () => {
    expect(motifInactivite("PARTI", [], "2026-10-05")).toContain("partie");
    expect(motifInactivite("ACTIF", [], "2026-10-05")).toBeNull();
  });
});

describe("dateReprise (intérimaire qui revient)", () => {
  const c = (d: string | null, f: string | null) => ({ date_debut: d, date_fin: f });
  it("entre deux missions, contrat à venir : date du prochain contrat", () => {
    expect(dateReprise([c("2026-07-08", "2026-08-20"), c("2026-11-13", "2026-11-29"), c("2026-12-28", "2026-12-31")], "2026-12-15")).toBe("2026-12-28");
  });
  it("un contrat couvre aujourd'hui : null", () => {
    expect(dateReprise([c("2026-12-01", "2026-12-20"), c("2026-12-28", null)], "2026-12-15")).toBeNull();
    expect(dateReprise([c("2020-01-01", null)], "2026-12-15")).toBeNull();
  });
  it("jamais venue (premier contrat à venir) : null, c'est déjà « À venir » par l'arrivée", () => {
    expect(dateReprise([c("2026-12-28", "2026-12-31")], "2026-12-15")).toBeNull();
  });
  it("aucun contrat à venir : null", () => {
    expect(dateReprise([c("2026-11-13", "2026-11-29")], "2026-12-15")).toBeNull();
  });
  it("week-end entre deux contrats (≤ 3 jours d'écart) : reste Active", () => {
    expect(dateReprise([c("2026-12-07", "2026-12-11"), c("2026-12-14", "2026-12-18")], "2026-12-12")).toBeNull();
    expect(dateReprise([c("2026-12-07", "2026-12-10"), c("2026-12-14", "2026-12-18")], "2026-12-12")).toBeNull();
    expect(dateReprise([c("2026-12-07", "2026-12-09"), c("2026-12-14", "2026-12-18")], "2026-12-12")).toBe("2026-12-14");
  });
  it("statutALaDate en tient compte", () => {
    expect(statutALaDate({ date_arrivee: "2026-07-08", date_depart_prevu: "2026-12-31", date_reprise: "2026-12-28" }, "2026-12-15")).toBe("A_VENIR");
    expect(statutALaDate({ date_arrivee: "2026-07-08", date_depart_prevu: "2026-12-31", date_reprise: null }, "2026-12-15")).toBe("ACTIF");
  });
});
