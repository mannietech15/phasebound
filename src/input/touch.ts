import { TOUCH } from "../config";
import type { PowerKind } from "../characters";
import { LINE_ICONS, lineIcon, POWER_ICONS } from "../ui/icons";

/**
 * On-screen controls for phones and tablets, laid out like a mobile shooter:
 * - a floating joystick: touch anywhere on the left and it appears under your thumb;
 * - drag anywhere on the right to look around;
 * - round buttons: a big fire button (keep dragging on it to aim while you shoot), a second
 *   fire button on the left, jump, the power with its recharge ring, and auto-fire.
 * It uses pointer events, so several fingers work at once and each is tracked on its own.
 */

const SVG = "http://www.w3.org/2000/svg";

const ICONS = { ...LINE_ICONS, ...POWER_ICONS } as const;
const icon = lineIcon;

function button(className: string, label: string, path: string): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `tbtn ${className}`;
  b.setAttribute("aria-label", label);
  b.append(icon(path));
  return b;
}

const AUTO_FIRE_KEY = "phasebound.autofire";

export class TouchControls {
  /** Where the stick points: x to the right, y forwards, length 0 to 1. */
  readonly move = { x: 0, y: 0 };
  private lookX = 0;
  private lookY = 0;
  private firing = new Set<number>();
  private jumpPressed = false;
  private powerPressed = false;
  private interactPressed = false;
  private stickPointer: number | null = null;
  private readonly stickCentre = { x: 0, y: 0 };
  private readonly lastLook = new Map<number, { x: number; y: number }>();
  private readonly root: HTMLElement;
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly power: HTMLButtonElement;
  private readonly ring: SVGCircleElement;
  private readonly autoButton: HTMLButtonElement;
  private readonly jumpButton: HTMLButtonElement;
  private readonly driveButton: HTMLButtonElement;
  private readonly driveLabel: HTMLSpanElement;
  private skyShown: string | null = null;
  private vehicleShown: "near" | "driving" | null = null;
  autoFire: boolean;

  constructor(root: HTMLElement) {
    this.root = root;
    this.autoFire = readFlag(AUTO_FIRE_KEY, true);

    const stickZone = document.createElement("div");
    stickZone.className = "stick-zone";
    this.stick = document.createElement("div");
    this.stick.className = "stick";
    this.knob = document.createElement("div");
    this.knob.className = "knob";
    this.stick.append(this.knob);
    stickZone.append(this.stick);

    const lookZone = document.createElement("div");
    lookZone.className = "look-zone";

    const fire = button("fire", "Fire", ICONS.fire);
    const fireLeft = button("fire left-fire", "Fire", ICONS.fire);
    const jump = button("jump", "Jump", ICONS.jump);
    this.jumpButton = jump;
    this.power = button("ability", "Power", ICONS.dash);
    // The recharge ring: a circle whose visible arc grows as the power comes back.
    const ringSvg = document.createElementNS(SVG, "svg");
    ringSvg.setAttribute("viewBox", "0 0 100 100");
    ringSvg.classList.add("ring");
    this.ring = document.createElementNS(SVG, "circle");
    this.ring.setAttribute("cx", "50");
    this.ring.setAttribute("cy", "50");
    this.ring.setAttribute("r", "46");
    this.ring.setAttribute("pathLength", "100");
    ringSvg.append(this.ring);
    this.power.append(ringSvg);
    this.autoButton = document.createElement("button");
    this.autoButton.type = "button";
    this.autoButton.className = "tbtn auto";
    this.autoButton.textContent = "Auto";
    this.autoButton.setAttribute("aria-label", "Auto-fire");
    this.showAutoFire();

    // Get in and out of cars: it only shows beside a free car, or while you drive.
    this.driveButton = button("drive", "Drive", ICONS.drive);
    this.driveLabel = document.createElement("span");
    this.driveLabel.textContent = "Drive";
    this.driveButton.append(this.driveLabel);
    this.driveButton.hidden = true;

    root.replaceChildren(stickZone, lookZone, fireLeft, jump, this.power, fire, this.autoButton, this.driveButton);

    this.trackStick(stickZone);
    this.trackLook(lookZone);
    for (const b of [fire, fireLeft]) this.trackFire(b);
    this.tap(jump, () => (this.jumpPressed = true));
    this.tap(this.power, () => (this.powerPressed = true));
    this.tap(this.driveButton, () => (this.interactPressed = true));
    this.tap(this.autoButton, () => {
      this.autoFire = !this.autoFire;
      writeFlag(AUTO_FIRE_KEY, this.autoFire);
      this.showAutoFire();
    });
  }

  show(visible: boolean): void {
    this.root.hidden = !visible;
    if (!visible) this.release();
  }

  /** Picks the power button's icon for the fighter in play. */
  setPower(kind: PowerKind): void {
    this.power.querySelector("svg:not(.ring)")?.replaceWith(icon(ICONS[kind]));
  }

  /**
   * In the air the jump button opens the parachute, and its icon says so; the fire and power
   * buttons hide (CSS, from the body's `in-sky` class).
   */
  setSky(sky: "ship" | "dive" | "chute" | null): void {
    if (sky === this.skyShown) return;
    this.skyShown = sky;
    const diving = sky === "dive";
    this.jumpButton.querySelector("svg")?.replaceWith(icon(diving ? ICONS.chute : ICONS.jump));
    this.jumpButton.setAttribute("aria-label", diving ? "Open parachute" : "Jump");
    this.jumpButton.classList.toggle("chute", diving);
  }

  /** Shows Drive beside a free car and Exit while driving; hides the button otherwise. */
  setVehicle(state: "near" | "driving" | null): void {
    if (state === this.vehicleShown) return;
    this.vehicleShown = state;
    this.driveButton.hidden = state === null;
    const driving = state === "driving";
    const label = driving ? "Exit" : "Drive";
    this.driveButton.querySelector("svg")?.replaceWith(icon(driving ? ICONS.exit : ICONS.drive));
    this.driveButton.setAttribute("aria-label", driving ? "Get out of the car" : "Drive the car");
    this.driveLabel.textContent = label;
    this.driveButton.classList.toggle("driving", driving);
  }

  /** 0 just used, 1 ready. */
  setPowerReady(share: number): void {
    this.ring.style.strokeDasharray = `${Math.max(0, Math.min(1, share)) * 100} 100`;
    this.power.classList.toggle("ready", share >= 1);
  }

  get shooting(): boolean {
    return this.firing.size > 0;
  }

  /** Finger movement for the camera since the last call, in pixels. */
  takeLook(): { x: number; y: number } {
    const delta = { x: this.lookX, y: this.lookY };
    this.lookX = 0;
    this.lookY = 0;
    return delta;
  }

  takeJump(): boolean {
    const pressed = this.jumpPressed;
    this.jumpPressed = false;
    return pressed;
  }

  takePower(): boolean {
    const pressed = this.powerPressed;
    this.powerPressed = false;
    return pressed;
  }

  takeInteract(): boolean {
    const pressed = this.interactPressed;
    this.interactPressed = false;
    return pressed;
  }

  /** Lets go of everything (the match ended, or the controls were hidden). */
  release(): void {
    this.firing.clear();
    this.lastLook.clear();
    this.stickPointer = null;
    this.move.x = 0;
    this.move.y = 0;
    this.stick.classList.remove("active");
    this.knob.style.transform = "";
    for (const b of this.root.querySelectorAll(".pressed")) b.classList.remove("pressed");
  }

  private showAutoFire(): void {
    this.autoButton.setAttribute("aria-pressed", String(this.autoFire));
  }

  private trackStick(zone: HTMLElement): void {
    zone.addEventListener("pointerdown", (e) => {
      if (this.stickPointer !== null) return;
      e.preventDefault();
      zone.setPointerCapture(e.pointerId);
      this.stickPointer = e.pointerId;
      // The stick appears where the thumb lands, so you never have to find it.
      const box = zone.getBoundingClientRect();
      this.stickCentre.x = e.clientX;
      this.stickCentre.y = e.clientY;
      this.stick.style.left = `${e.clientX - box.left}px`;
      this.stick.style.top = `${e.clientY - box.top}px`;
      this.stick.classList.add("active");
      this.moveStick(e.clientX, e.clientY);
    });
    zone.addEventListener("pointermove", (e) => {
      if (e.pointerId === this.stickPointer) this.moveStick(e.clientX, e.clientY);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== this.stickPointer) return;
      this.stickPointer = null;
      this.move.x = 0;
      this.move.y = 0;
      this.knob.style.transform = "";
      // Back to its resting place, where it waits faintly for the next touch.
      this.stick.style.left = "";
      this.stick.style.top = "";
      this.stick.classList.remove("active", "full");
    };
    zone.addEventListener("pointerup", end);
    zone.addEventListener("pointercancel", end);
  }

  private moveStick(x: number, y: number): void {
    const r = TOUCH.stickRadius;
    let dx = x - this.stickCentre.x;
    let dy = y - this.stickCentre.y;
    const length = Math.hypot(dx, dy);
    if (length > r) {
      dx *= r / length;
      dy *= r / length;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const share = Math.min(1, length / r);
    const live = share < TOUCH.stickDeadZone ? 0 : (share - TOUCH.stickDeadZone) / (1 - TOUCH.stickDeadZone);
    const scale = length > 0 ? live / Math.min(length, r) : 0;
    this.move.x = dx * scale;
    this.move.y = -dy * scale;
    this.stick.classList.toggle("full", share > 0.95);
  }

  /** A drag that turns the camera. */
  private trackLook(element: HTMLElement): void {
    element.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      element.setPointerCapture(e.pointerId);
      this.lastLook.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    element.addEventListener("pointermove", (e) => this.look(e));
    const end = (e: PointerEvent): void => {
      this.lastLook.delete(e.pointerId);
    };
    element.addEventListener("pointerup", end);
    element.addEventListener("pointercancel", end);
  }

  private look(e: PointerEvent): void {
    const last = this.lastLook.get(e.pointerId);
    if (!last) return;
    this.lookX += e.clientX - last.x;
    this.lookY += e.clientY - last.y;
    last.x = e.clientX;
    last.y = e.clientY;
  }

  /** Fire while held, and aim by dragging the same finger. */
  private trackFire(b: HTMLButtonElement): void {
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      this.firing.add(e.pointerId);
      this.lastLook.set(e.pointerId, { x: e.clientX, y: e.clientY });
      b.classList.add("pressed");
    });
    b.addEventListener("pointermove", (e) => this.look(e));
    const end = (e: PointerEvent): void => {
      this.firing.delete(e.pointerId);
      this.lastLook.delete(e.pointerId);
      b.classList.remove("pressed");
    };
    b.addEventListener("pointerup", end);
    b.addEventListener("pointercancel", end);
  }

  private tap(b: HTMLButtonElement, action: () => void): void {
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      b.classList.add("pressed");
      action();
    });
    const end = (): void => b.classList.remove("pressed");
    b.addEventListener("pointerup", end);
    b.addEventListener("pointercancel", end);
    b.addEventListener("pointerleave", end);
  }
}

/** True on phones and tablets (no mouse), or with `?touch=1` to try the controls on a laptop. */
export function prefersTouch(params: URLSearchParams): boolean {
  if (params.get("touch") === "1") return true;
  if (params.get("touch") === "0") return false;
  return matchMedia("(pointer: coarse)").matches && matchMedia("(hover: none)").matches;
}

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : saved === "1";
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // The choice still holds for this visit.
  }
}
