/**
 * The loading bar on the intro screen. The real progress jumps in steps (physics loaded,
 * navigation loaded, …); the bar and the percentage glide towards each step instead of
 * jumping, and `finish()` waits until they have visibly reached 100%.
 */

/** Share of the remaining gap closed per second: high enough to keep up, low enough to glide. */
const GLIDE_RATE = 5;
/** The bar always moves at least this fast (share per second) while behind, so it never stalls. */
const MIN_SPEED = 0.35;

export class Loader {
  private shown = 0;
  private target = 0;
  private frame = 0;
  private last = 0;
  private waiting: (() => void)[] = [];
  private readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private readonly root: HTMLElement,
    private readonly fill: HTMLElement,
    private readonly percent: HTMLElement,
    private readonly label: HTMLElement,
  ) {}

  /** Real progress, 0 to 1. Going backwards (a new load) starts the bar again from there. */
  set(progress: number): void {
    const p = Math.max(0, Math.min(1, progress));
    this.root.classList.remove("failed");
    this.label.textContent = "Loading";
    if (p < this.target) this.shown = p;
    this.target = p;
    this.run();
  }

  /** Fills the bar to 100% and resolves once it shows there. */
  finish(): Promise<void> {
    this.set(1);
    if (this.shown >= 1) return Promise.resolve();
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  /** Something went wrong: say so in place of "Loading" (the one time the words change). */
  fail(message: string): void {
    this.root.classList.add("failed");
    this.label.textContent = message;
  }

  private run(): void {
    if (this.frame) return;
    this.last = performance.now();
    const tick = (now: number): void => {
      // A frame's timestamp can be earlier than the moment we started waiting: never go back.
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      const gap = this.target - this.shown;
      if (this.reducedMotion || gap <= 0.0005) {
        this.shown = this.target;
      } else {
        this.shown += Math.min(gap, Math.max(gap * GLIDE_RATE * dt, MIN_SPEED * dt));
      }
      this.draw();
      if (this.shown < this.target) {
        this.frame = requestAnimationFrame(tick);
        return;
      }
      this.frame = 0;
      if (this.shown >= 1) {
        for (const resolve of this.waiting.splice(0)) resolve();
      }
    };
    this.frame = requestAnimationFrame(tick);
  }

  private draw(): void {
    const share = this.shown;
    this.fill.style.width = `${(share * 100).toFixed(2)}%`;
    const whole = Math.floor(share * 100);
    this.percent.textContent = String(whole).padStart(3, "0");
    this.root.setAttribute("aria-valuenow", String(whole));
    this.root.classList.toggle("complete", share >= 1);
  }
}
