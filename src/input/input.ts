import { Taps } from "./taps";

/**
 * Asks for pointer lock and ignores a refusal. The browser refuses when the request isn't from a
 * click, when the page isn't focused, or within about a second of leaving the lock with Esc;
 * that is normal (the player clicks again), not an error. Older browsers return nothing, so
 * the result is wrapped in a promise either way.
 */
export function lockPointer(element: Pick<Element, "requestPointerLock">): Promise<void> {
  return Promise.resolve(element.requestPointerLock()).catch(() => undefined);
}

/** Keyboard and mouse state. Aiming uses pointer lock, so the mouse never leaves the game. */
export class Input {
  private readonly keys = new Set<string>();
  private mouseDown = false;
  private readonly taps = new Taps();
  private dx = 0;
  private dy = 0;
  private isActive = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      this.keys.add(e.code);
      // Presses only count in a match: Q, E or Space in the lobby mustn't fire on its first frame.
      if (this.isActive && e.code === "KeyQ" && !e.repeat) this.taps.press("power");
      if (this.isActive && e.code === "KeyE" && !e.repeat) this.taps.press("interact");
      if (e.code === "Space") {
        // Otherwise Space also "clicks" the focused menu button and restarts the match.
        if (this.locked) e.preventDefault();
        if (this.isActive && !e.repeat) this.taps.press("jump");
      }
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.mouseDown = false;
    });
    canvas.addEventListener("mousedown", (e) => {
      if (e.button !== 0 || !this.isActive) return;
      if (!this.locked) void lockPointer(canvas);
      else this.mouseDown = true;
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    window.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    });
  }

  /** Off in the lobby, so clicking the stage picks a fighter instead of grabbing the mouse. */
  get active(): boolean {
    return this.isActive;
  }

  /** Switching on (a match starting) or off forgets any press left over from before. */
  set active(on: boolean) {
    this.isActive = on;
    this.taps.clear();
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  /**
   * The left button, or F held down. F is there for laptops: many touchpads ignore clicks
   * while a key is held ("disable while typing"), which stops you shooting while you run.
   */
  get shooting(): boolean {
    return (this.mouseDown || this.keys.has("KeyF")) && this.locked;
  }

  /** True once per Q press. */
  takePower(): boolean {
    return this.taps.take("power");
  }

  /** True once per Space press. */
  takeJump(): boolean {
    return this.taps.take("jump");
  }

  /** True once per E press: get into a car, or out of it. */
  takeInteract(): boolean {
    return this.taps.take("interact");
  }

  /** Mouse movement since the last call. */
  takeMouseDelta(): { x: number; y: number } {
    const delta = { x: this.dx, y: this.dy };
    this.dx = 0;
    this.dy = 0;
    return delta;
  }

  unlock(): void {
    if (this.locked) document.exitPointerLock();
    this.mouseDown = false;
  }
}
