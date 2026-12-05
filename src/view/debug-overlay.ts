import type * as THREE from "three";

/** How often the numbers refresh, so they can be read instead of flickering. */
const REFRESH_SECONDS = 0.5;

/**
 * `?debug=1` shows live performance numbers, measured from the real renderer, so the
 * budgets in docs/02-art-direction.md are checked against facts, not guesses.
 */
export class DebugOverlay {
  private frames = 0;
  private steps = 0;
  private elapsed = 0;
  private worstFrame = 0;

  constructor(private readonly element: HTMLElement, private readonly renderer: THREE.WebGLRenderer,
    private readonly qualityLabel: string) {
    element.hidden = false;
    element.textContent = "measuring…";
  }

  /** Call once per frame, after rendering. `steps` is how many simulation steps ran this frame. */
  frame(frameTime: number, steps: number, extra: Record<string, number>): void {
    this.frames++;
    this.steps += steps;
    this.elapsed += frameTime;
    this.worstFrame = Math.max(this.worstFrame, frameTime);
    if (this.elapsed < REFRESH_SECONDS) return;
    const { render, memory } = this.renderer.info;
    const lines = [
      `${(this.frames / this.elapsed).toFixed(0)} fps, worst frame ${(this.worstFrame * 1000).toFixed(1)} ms`,
      `sim ${(this.steps / this.elapsed).toFixed(0)} steps/s`,
      `draw calls ${render.calls}, triangles ${render.triangles.toLocaleString()}`,
      `geometries ${memory.geometries}, textures ${memory.textures}`,
      `quality ${this.qualityLabel}`,
      ...Object.entries(extra).map(([name, value]) => `${name} ${value}`),
    ];
    this.element.textContent = lines.join("\n");
    this.frames = 0;
    this.steps = 0;
    this.elapsed = 0;
    this.worstFrame = 0;
  }
}
