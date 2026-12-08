import { describe, expect, it } from "vitest";
import { setHidden, setStyle, setText } from "../src/ui/dom-write";

/** A stand-in element property that counts how often it is written. */
function counting<T>(initial: T): { value: T; writes: number } {
  let value = initial;
  const box = {
    writes: 0,
    get value(): T {
      return value;
    },
    set value(next: T) {
      value = next;
      box.writes++;
    },
  };
  return box;
}

describe("HUD writes", () => {
  it("text is only written when it changes", () => {
    const text = counting<string | null>("12 alive");
    const target = {
      get textContent(): string | null {
        return text.value;
      },
      set textContent(next: string | null) {
        text.value = next;
      },
    };
    setText(target, "12 alive");
    expect(text.writes).toBe(0);
    setText(target, "11 alive");
    expect(text.writes).toBe(1);
    expect(target.textContent).toBe("11 alive");
  });

  it("a style is only written when it changes, even if the browser reads it back rounded", () => {
    const width = counting("");
    const style = {
      get width(): string {
        // What a browser does: the value read back is not exactly what was written.
        return width.value.replace(/(\.\d{2})\d+/, "$1");
      },
      set width(next: string) {
        width.value = next;
      },
    };
    setStyle(style, "width", "33.333333%");
    setStyle(style, "width", "33.333333%");
    expect(width.writes).toBe(1);
    setStyle(style, "width", "50%");
    expect(width.writes).toBe(2);
  });

  it("hidden is only written when it changes", () => {
    const hidden = counting(true);
    const target = {
      get hidden(): boolean {
        return hidden.value;
      },
      set hidden(next: boolean) {
        hidden.value = next;
      },
    };
    setHidden(target, true);
    expect(hidden.writes).toBe(0);
    setHidden(target, false);
    expect(hidden.writes).toBe(1);
  });
});
