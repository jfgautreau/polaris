import { describe, expect, it } from "vitest";
import { lireHoraireAffectation } from "./coupure-horaire";

describe("lireHoraireAffectation", () => {
  it("absent", () => {
    expect(lireHoraireAffectation(undefined)).toBeUndefined();
    expect(lireHoraireAffectation(null)).toBeUndefined();
  });
  it("valide (secondes tolérées)", () => {
    expect(lireHoraireAffectation({ debut: "08:00", fin: "16:00" })).toEqual({ debut: "08:00", fin: "16:00" });
    expect(lireHoraireAffectation({ debut: "21:00:00", fin: "05:00:00" })).toEqual({ debut: "21:00", fin: "05:00" });
  });
  it("invalide : borne manquante, mal formée ou égale", () => {
    expect(lireHoraireAffectation({ debut: "08:00" })).toBeNull();
    expect(lireHoraireAffectation({ debut: "8h", fin: "16:00" })).toBeNull();
    expect(lireHoraireAffectation({ debut: "24:00", fin: "16:00" })).toBeNull();
    expect(lireHoraireAffectation({ debut: "08:00", fin: "08:00" })).toBeNull();
    expect(lireHoraireAffectation("08:00-16:00")).toBeNull();
  });
});
