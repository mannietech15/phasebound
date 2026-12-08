import { describe, expect, it } from "vitest";
import { Taps } from "../src/input/taps";

describe("one-shot presses", () => {
  it("a press is taken once", () => {
    const taps = new Taps();
    taps.press("jump");
    expect(taps.take("jump")).toBe(true);
    expect(taps.take("jump")).toBe(false);
    expect(taps.take("power")).toBe(false);
  });

  it("presses left over from the lobby or a hidden control are forgotten", () => {
    const taps = new Taps();
    taps.press("jump");
    taps.press("power");
    taps.press("interact");
    taps.clear();
    expect(taps.take("jump")).toBe(false);
    expect(taps.take("power")).toBe(false);
    expect(taps.take("interact")).toBe(false);
  });
});
