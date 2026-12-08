import { describe, expect, it } from "vitest";
import { lockPointer } from "../src/input/input";

describe("pointer lock", () => {
  it("a refused pointer lock is ignored, not left as an unhandled rejection", async () => {
    const refusing = {
      requestPointerLock: (): Promise<void> => Promise.reject(new DOMException("Not after Esc so soon", "SecurityError")),
    };
    await expect(lockPointer(refusing)).resolves.toBeUndefined();
  });
});
