/** The one-shot presses a fighter can make: jump (or dive and open the parachute), power, get in or out of a car. */
export type TapName = "jump" | "power" | "interact";

/**
 * One-shot presses, held until the game takes them. The keyboard and the touch buttons each
 * keep one. `clear` drops presses that land outside a match (in the lobby, or as the controls
 * hide), so they can't fire on the first frame of the next match.
 */
export class Taps {
  private readonly pressed = new Set<TapName>();

  press(name: TapName): void {
    this.pressed.add(name);
  }

  /** True once per press. */
  take(name: TapName): boolean {
    return this.pressed.delete(name);
  }

  clear(): void {
    this.pressed.clear();
  }
}
