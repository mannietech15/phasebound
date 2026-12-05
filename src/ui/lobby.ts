import { CHARACTERS, type CharacterDef } from "../characters";
import { LOBBY } from "../config";
import { MAPS, type MapDef } from "../maps";
import { drawIslandMap } from "../view/island-map";
import type { LobbyView } from "../view/lobby-view";

const FIGHTER_KEY = "phasebound.fighter";
const MAP_KEY = "phasebound.map";

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked: start from the defaults
  }
}

function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Without storage the choice still holds for this visit.
  }
}

/**
 * The lobby's HTML: the chosen fighter's details, the arrows that turn the 3D turntable, and
 * the island picker. The fighters themselves are drawn in 3D by `LobbyView`.
 */
export class Lobby {
  private fighterIndex: number;
  private map: MapDef;
  private readonly section = el("lobby");
  private readonly islandButtons: HTMLButtonElement[] = [];
  /** The best value of each stat among the fighters, so the meters compare fairly. */
  private readonly best = {
    health: Math.max(...CHARACTERS.map((c) => c.maxHealth)),
    speed: Math.max(...CHARACTERS.map((c) => c.speed)),
    recharge: Math.max(...CHARACTERS.map((c) => c.power.cooldown)),
  };

  constructor(private readonly view: LobbyView, private readonly onDeploy: () => void) {
    const savedFighter = CHARACTERS.findIndex((c) => c.id === load(FIGHTER_KEY));
    this.fighterIndex = Math.max(0, savedFighter);
    this.map = MAPS.find((m) => m.id === load(MAP_KEY)) ?? MAPS[0]!;

    const dots = el("fighter-dots");
    for (let i = 0; i < CHARACTERS.length; i++) dots.append(document.createElement("i"));
    el("previous").addEventListener("click", () => this.turn(-1));
    el("next").addEventListener("click", () => this.turn(1));
    el("play").addEventListener("click", () => this.onDeploy());
    window.addEventListener("keydown", (e) => {
      if (this.section.hidden || e.target instanceof HTMLSelectElement) return;
      if (e.code === "ArrowLeft" || e.code === "KeyA") this.turn(-1);
      if (e.code === "ArrowRight" || e.code === "KeyD") this.turn(1);
      if (e.code === "Enter" && !(e.target instanceof HTMLButtonElement)) this.onDeploy();
    });
    this.buildIslands();
    this.view.select(this.fighterIndex, true);
    this.showFighter();
    this.showIsland();
  }

  get fighter(): CharacterDef {
    return CHARACTERS[this.fighterIndex]!;
  }

  get island(): MapDef {
    return this.map;
  }

  show(): void {
    this.section.hidden = false;
    this.setBusy(false);
  }

  hide(): void {
    this.section.hidden = true;
  }

  get visible(): boolean {
    return !this.section.hidden;
  }

  /** While an island is being built the Deploy button says so and can't be pressed again. */
  setBusy(busy: boolean): void {
    const play = el<HTMLButtonElement>("play");
    play.disabled = busy;
    play.textContent = busy ? "Deploying…" : "Deploy";
  }

  /** A click on the 3D stage: pick the fighter that was clicked. Returns true if one was. */
  clickStage(x: number, y: number): boolean {
    const index = this.view.pick(x, y);
    if (index < 0) return false;
    this.choose(index);
    return true;
  }

  private turn(by: number): void {
    this.choose((this.fighterIndex + by + CHARACTERS.length) % CHARACTERS.length);
  }

  private choose(index: number): void {
    this.fighterIndex = index;
    save(FIGHTER_KEY, this.fighter.id);
    this.view.select(index);
    this.showFighter();
  }

  private showFighter(): void {
    const def = this.fighter;
    const count = String(CHARACTERS.length).padStart(2, "0");
    el("fighter-count").textContent = `${String(this.fighterIndex + 1).padStart(2, "0")} / ${count}`;
    el("fighter-name").textContent = def.name;
    el("fighter-element").textContent = `${def.element} fighter`;
    const meter = (id: string, share: number, value: string): void => {
      el(`stat-${id}`).style.width = `${Math.round(share * 100)}%`;
      el(`value-${id}`).textContent = value;
    };
    meter("health", def.maxHealth / this.best.health, String(def.maxHealth));
    meter("speed", def.speed / this.best.speed, `${def.speed} m/s`);
    // A short recharge is good, so the meter is fuller the quicker the power comes back.
    meter("recharge", 1 - (def.power.cooldown / this.best.recharge) * 0.8, `${def.power.cooldown} s`);
    el("power-title").textContent = def.power.name;
    el("power-text").textContent = def.power.description;
    [...el("fighter-dots").children].forEach((dot, i) => dot.classList.toggle("on", i === this.fighterIndex));
  }

  private buildIslands(): void {
    const list = el("island-list");
    for (const def of MAPS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "island";
      button.setAttribute("role", "radio");
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = LOBBY.thumbnailSize;
      const name = document.createElement("span");
      name.textContent = def.name;
      const tagline = document.createElement("small");
      tagline.textContent = def.tagline;
      button.append(canvas, name, tagline);
      button.addEventListener("click", () => {
        this.map = def;
        save(MAP_KEY, def.id);
        this.showIsland();
      });
      button.addEventListener("keydown", (e) => {
        // Arrow keys move between islands, as in any radio group.
        if (e.code !== "ArrowUp" && e.code !== "ArrowDown") return;
        e.preventDefault();
        const i = MAPS.indexOf(def) + (e.code === "ArrowDown" ? 1 : -1);
        this.islandButtons[(i + MAPS.length) % MAPS.length]?.click();
        this.islandButtons[(i + MAPS.length) % MAPS.length]?.focus();
      });
      list.append(button);
      this.islandButtons.push(button);
    }
    // Each thumbnail builds its island's layout, so draw them one at a time after the lobby
    // shows, instead of holding up the page.
    let next = 0;
    const drawNext = (): void => {
      const def = MAPS[next];
      const button = this.islandButtons[next];
      if (!def || !button) return;
      const canvas = button.querySelector("canvas");
      if (canvas) drawIslandMap(canvas, def);
      next++;
      setTimeout(drawNext, 30);
    };
    setTimeout(drawNext, 200);
  }

  private showIsland(): void {
    MAPS.forEach((def, i) => {
      const button = this.islandButtons[i];
      button?.setAttribute("aria-checked", String(def === this.map));
      if (button) button.tabIndex = def === this.map ? 0 : -1;
    });
    el("island-name").textContent = this.map.name;
    el("island-blurb").textContent = this.map.blurb;
  }
}
