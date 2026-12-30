import { describe, expect, it } from "vitest";
import { genderRule } from "../src/index.js";

describe("Genus-Faustregeln", () => {
  it("nennt die passende Endung", () => {
    expect(genderRule("Zeitung", "f")?.suffix).toBe("ung");
    expect(genderRule("Freiheit", "f")?.suffix).toBe("heit");
    expect(genderRule("Mädchen", "n")?.suffix).toBe("chen");
    expect(genderRule("Museum", "n")?.suffix).toBe("um");
    expect(genderRule("Lehrer", "m")?.suffix).toBe("er");
    expect(genderRule("Lampe", "f")?.suffix).toBe("e");
    expect(genderRule("Tourismus", "m")?.suffix).toBe("ismus");
  });

  it("schweigt bei Ausnahmen und zu kurzen Wörtern", () => {
    expect(genderRule("Kuchen", "m")).toBeNull();
    expect(genderRule("Baum", "m")).toBeNull();
    expect(genderRule("Fenster", "n")).toBeNull();
    expect(genderRule("Junge", "m")).toBeNull();
    expect(genderRule("Ei", "n")).toBeNull();
    expect(genderRule("Tisch", "m")).toBeNull();
  });
});
