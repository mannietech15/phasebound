import { describe, expect, it } from "vitest";
import { killerLabel } from "../src/ui/hud";

// Only the name is read, so plain objects stand in for fighters.
const ash = { name: "Ash" };
const bo = { name: "Bo" };

describe("kill feed", () => {
  it("names the fighter who made the kill", () => {
    expect(killerLabel({ killer: ash, victim: bo, cause: "a shot" })).toBe("Ash");
  });

  it("names the cause when nobody made the kill", () => {
    expect(killerLabel({ killer: null, victim: bo, cause: "the zone" })).toBe("The zone");
    expect(killerLabel({ killer: null, victim: bo, cause: "the sea" })).toBe("The sea");
    expect(killerLabel({ killer: null, victim: bo, cause: "a car" })).toBe("A car");
  });

  it("names the cause when someone took themselves out", () => {
    expect(killerLabel({ killer: bo, victim: bo, cause: "Ember Nova" })).toBe("Ember Nova");
  });
});
