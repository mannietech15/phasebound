import { describe, expect, it } from "vitest";
import { uprightBox } from "../src/sim/boxes";
import { BoxGrid } from "../src/sim/physics";

describe("box grid", () => {
  it("forgets a removed wall entirely, however many come and go", () => {
    const grid = new BoxGrid();
    for (let i = 0; i < 50; i++) grid.add(0, uprightBox("stone", i * 10, 0, 0, 1, 1, 2));
    for (let owner = 1; owner <= 200; owner++) {
      grid.add(owner, uprightBox("ward", 500, 0, 500, 2, 0.5, 3));
      grid.remove(owner);
    }
    expect(grid.size).toBe(50);
    expect(grid.near(498, 502, 498, 502, 0, 3)).toBe(false);
  });

  it("still finds the boxes that remain, and a wall until it is removed", () => {
    const grid = new BoxGrid();
    grid.add(0, uprightBox("stone", 0, 0, 0, 1, 1, 2));
    grid.add(7, uprightBox("ward", 20, 0, 0, 2, 0.5, 3));
    expect(grid.near(19, 21, -1, 1, 0, 3)).toBe(true);
    grid.remove(7);
    expect(grid.near(19, 21, -1, 1, 0, 3)).toBe(false);
    expect(grid.near(-0.5, 0.5, -0.5, 0.5, 0, 1)).toBe(true);
    // Owner 0 means "for the whole match": removing it does nothing.
    grid.remove(0);
    expect(grid.near(-0.5, 0.5, -0.5, 0.5, 0, 1)).toBe(true);
  });
});
