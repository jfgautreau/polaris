import { describe, expect, it } from "vitest";
import { finSuggeree } from "./pendule-fin";

describe("finSuggeree", () => {
  it("garde la durée de la référence", () => {
    expect(finSuggeree("06:00", "05:00", "13:00")).toBe("14:00");
    expect(finSuggeree("05:30", "05:00", "12:15")).toBe("12:45");
  });
  it("passe minuit (nuit)", () => {
    expect(finSuggeree("22:00", "21:00", "05:00")).toBe("06:00");
    expect(finSuggeree("20:00", "13:00", "21:00")).toBe("04:00");
  });
  it("rien sans référence complète ou début lisible", () => {
    expect(finSuggeree("06:00", "", "13:00")).toBeNull();
    expect(finSuggeree("06:00", "05:00", undefined)).toBeNull();
    expect(finSuggeree("", "05:00", "13:00")).toBeNull();
    expect(finSuggeree("6:00", "05:00", "13:00")).toBeNull();
  });
  it("rien pour une durée nulle", () => {
    expect(finSuggeree("06:00", "05:00", "05:00")).toBeNull();
  });
});
