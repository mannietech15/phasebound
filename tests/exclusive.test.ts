import { describe, expect, it } from "vitest";
import { exclusive } from "../src/ui/exclusive";

describe("exclusive jobs", () => {
  it("ignores a second start while the first is still running", async () => {
    let runs = 0;
    let finish = (): void => undefined;
    const start = exclusive(async (): Promise<void> => {
      runs++;
      await new Promise<void>((resolve) => (finish = resolve));
    });
    const first = start();
    await start(); // pressed again while the first is busy
    expect(runs).toBe(1);
    finish();
    await first;
    // Once it has finished, it can be started again.
    const third = start();
    expect(runs).toBe(2);
    finish();
    await third;
  });

  it("can start again after a run that failed", async () => {
    let runs = 0;
    const start = exclusive(async (): Promise<void> => {
      runs++;
      throw new Error("the island failed to load");
    });
    await expect(start()).rejects.toThrow("failed to load");
    await expect(start()).rejects.toThrow("failed to load");
    expect(runs).toBe(2);
  });
});
