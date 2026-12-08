import { CHARACTERS, type CharacterDef, type Loadout, type Power, POWER_LIST, type PowerKind } from "../characters";
import { LOBBY } from "../config";
import { MAPS, type MapDef } from "../maps";
import { drawIslandMap } from "../view/island-map";
import type { LobbyView } from "../view/lobby-view";
import { WEAPONS, type WeaponDef, weaponById, weaponDps, type WeaponId } from "../weapons";
import { gunIcon, lineIcon, POWER_ICONS } from "./icons";

const FIGHTER_KEY = "phasebound.fighter";
const MAP_KEY = "phasebound.map";
const WEAPON_KEY = "phasebound.weapon";
const POWER_KEY = "phasebound.power";
const TABS = ["fighter", "arsenal", "power", "island"] as const;
type Tab = (typeof TABS)[number];

function el<T extends HTMLElement = HTMLElement>(id: string): T {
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

function save(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Without storage the choice still holds for this visit.
  }
}

function isTab(value: string | undefined): value is Tab {
  return TABS.some((t) => t === value);
}

function radio(className: string, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.setAttribute("role", "radio");
  button.setAttribute("aria-label", label);
  return button;
}

function text(tag: string, content: string, className?: string): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  return node;
}

/**
 * The lobby's HTML: four tabs (fighter, gun, power, island), the arrows that turn the 3D
 * turntable, and the loadout card with the Deploy button. The fighters themselves are drawn in
 * 3D by `LobbyView`, and the one at the front holds the gun you pick.
 *
 * The gun and power follow the fighter's signature loadout until you pick your own; "Equip
 * signature" goes back to following it.
 */
export class Lobby {
  private fighterIndex: number;
  private map: MapDef;
  private customWeapon: WeaponId | null;
  private customPower: PowerKind | null;
  private tab: Tab = "fighter";
  private readonly section = el("lobby");
  private readonly islandButtons: HTMLButtonElement[] = [];
  private readonly weaponButtons: HTMLButtonElement[] = [];
  private readonly powerButtons: HTMLButtonElement[] = [];
  /** Big island maps, drawn once each the first time they're shown. */
  private readonly maps = new Map<string, HTMLCanvasElement>();
  /** The best value of each stat, so the meters compare fairly. */
  private readonly best = {
    health: Math.max(...CHARACTERS.map((c) => c.maxHealth)),
    speed: Math.max(...CHARACTERS.map((c) => c.speed)),
    damage: Math.max(...WEAPONS.map((w) => w.damage)),
    rate: Math.max(...WEAPONS.map((w) => 1 / w.fireInterval)),
    range: Math.max(...WEAPONS.map((w) => w.range)),
  };

  constructor(private readonly view: LobbyView, private readonly onDeploy: () => void) {
    const savedFighter = CHARACTERS.findIndex((c) => c.id === load(FIGHTER_KEY));
    this.fighterIndex = Math.max(0, savedFighter);
    this.map = MAPS.find((m) => m.id === load(MAP_KEY)) ?? MAPS[0]!;
    this.customWeapon = weaponById(load(WEAPON_KEY) ?? "")?.id ?? null;
    this.customPower = POWER_LIST.find((p) => p.kind === load(POWER_KEY))?.kind ?? null;

    const dots = el("fighter-dots");
    for (let i = 0; i < CHARACTERS.length; i++) dots.append(document.createElement("i"));
    el("previous").addEventListener("click", () => this.turn(-1));
    el("next").addEventListener("click", () => this.turn(1));
    el("play").addEventListener("click", () => this.onDeploy());
    el("use-signature").addEventListener("click", () => {
      this.customWeapon = null;
      this.customPower = null;
      save(WEAPON_KEY, null);
      save(POWER_KEY, null);
      this.refresh();
    });
    for (const button of this.section.querySelectorAll<HTMLButtonElement>(".summary button")) {
      button.addEventListener("click", () => {
        const tab = button.dataset.tab;
        if (isTab(tab)) this.showTab(tab, true);
      });
    }
    this.buildTabs();
    this.buildWeapons();
    this.buildPowers();
    this.buildIslands();
    window.addEventListener("keydown", (e) => {
      if (this.section.hidden || e.target instanceof HTMLSelectElement) return;
      // Arrow keys inside a list or the tabs move within it; elsewhere they turn the turntable.
      const inGroup = e.target instanceof HTMLElement && e.target.closest("[role=radiogroup], [role=tablist]") !== null;
      if (!inGroup && (e.code === "ArrowLeft" || e.code === "KeyA")) this.turn(-1);
      if (!inGroup && (e.code === "ArrowRight" || e.code === "KeyD")) this.turn(1);
      // Enter deploys like the button, so it too waits while a match is loading.
      if (e.code === "Enter" && !(e.target instanceof HTMLButtonElement) && !el<HTMLButtonElement>("play").disabled) this.onDeploy();
    });
    this.view.select(this.fighterIndex, true);
    this.showTab("fighter", false);
    this.refresh();
  }

  get fighter(): CharacterDef {
    return CHARACTERS[this.fighterIndex]!;
  }

  get island(): MapDef {
    return this.map;
  }

  get weapon(): WeaponDef {
    return weaponById(this.customWeapon ?? this.fighter.weapon) ?? WEAPONS[0]!;
  }

  get power(): Power {
    return POWER_LIST.find((p) => p.kind === this.customPower) ?? this.fighter.power;
  }

  get loadout(): Loadout {
    return { weapon: this.weapon, power: this.power };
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
    const before = this.fighter;
    this.view.arm(this.fighterIndex, before.weapon);
    this.fighterIndex = index;
    save(FIGHTER_KEY, this.fighter.id);
    this.view.select(index);
    this.refresh();
  }

  /** Shows everything that depends on the choices. */
  private refresh(): void {
    this.view.arm(this.fighterIndex, this.weapon.id);
    this.showFighter();
    this.showWeapon();
    this.showPower();
    this.showIsland();
    this.showSummary();
  }

  // ── Tabs ──────────────────────────────────────────────────────────────────────────────────

  private buildTabs(): void {
    const buttons = TABS.map((tab) => el<HTMLButtonElement>(`tab-${tab}`));
    buttons.forEach((button, i) => {
      button.addEventListener("click", () => this.showTab(TABS[i]!, false));
      button.addEventListener("keydown", (e) => {
        if (e.code !== "ArrowLeft" && e.code !== "ArrowRight") return;
        e.preventDefault();
        const next = (i + (e.code === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
        this.showTab(TABS[next]!, true);
      });
    });
  }

  private showTab(tab: Tab, focus: boolean): void {
    this.tab = tab;
    for (const name of TABS) {
      const button = el(`tab-${name}`);
      const on = name === tab;
      button.setAttribute("aria-selected", String(on));
      button.tabIndex = on ? 0 : -1;
      el(`pane-${name}`).hidden = !on;
      if (on && focus) button.focus();
    }
    this.section.dataset.tab = tab;
    this.view.showGun(tab === "arsenal");
    if (tab === "island") this.drawBigMap();
  }

  // ── Fighter ───────────────────────────────────────────────────────────────────────────────

  private showFighter(): void {
    const def = this.fighter;
    const count = String(CHARACTERS.length).padStart(2, "0");
    el("fighter-count").textContent = `${String(this.fighterIndex + 1).padStart(2, "0")} / ${count}`;
    el("fighter-name").textContent = def.name;
    el("fighter-role").textContent = def.role;
    el("fighter-element").textContent = `${def.element}`;
    el("fighter-bio").textContent = def.bio;
    const emblem = el("fighter-emblem");
    emblem.replaceChildren(lineIcon(POWER_ICONS[def.power.kind]));
    this.section.style.setProperty("--accent", `#${def.accent.toString(16).padStart(6, "0")}`);
    this.meter("health", def.maxHealth / this.best.health, String(def.maxHealth));
    this.meter("speed", def.speed / this.best.speed, `${def.speed} m/s`);
    const signature = weaponById(def.weapon);
    el("signature-text").textContent = `${signature?.name ?? "?"} ${signature?.family.toLowerCase() ?? ""} · ${def.power.name}`;
    const onSignature = this.weapon.id === def.weapon && this.power.kind === def.power.kind;
    el<HTMLButtonElement>("use-signature").hidden = onSignature;
    [...el("fighter-dots").children].forEach((dot, i) => dot.classList.toggle("on", i === this.fighterIndex));
  }

  private meter(id: string, share: number, value: string): void {
    el(`stat-${id}`).style.width = `${Math.round(Math.max(0.04, Math.min(1, share)) * 100)}%`;
    el(`value-${id}`).textContent = value;
  }

  // ── Guns ──────────────────────────────────────────────────────────────────────────────────

  private buildWeapons(): void {
    const list = el("weapon-list");
    for (const weapon of WEAPONS) {
      const button = radio("choice weapon", weapon.name);
      const name = document.createElement("span");
      name.className = "name";
      name.append(text("b", weapon.name), text("small", weapon.family));
      button.append(gunIcon(weapon.id), name, text("em", "Signature", "signature-tag"));
      button.addEventListener("click", () => {
        this.customWeapon = weapon.id;
        save(WEAPON_KEY, weapon.id);
        this.refresh();
      });
      this.arrowKeys(button, this.weaponButtons);
      list.append(button);
      this.weaponButtons.push(button);
    }
  }

  private showWeapon(): void {
    const weapon = this.weapon;
    WEAPONS.forEach((w, i) => {
      const button = this.weaponButtons[i];
      if (!button) return;
      button.setAttribute("aria-checked", String(w === weapon));
      button.tabIndex = w === weapon ? 0 : -1;
      button.classList.toggle("is-signature", w.id === this.fighter.weapon);
    });
    el("weapon-blurb").textContent = weapon.blurb;
    this.meter("damage", weapon.damage / this.best.damage, String(weapon.damage));
    const rate = 1 / weapon.fireInterval;
    this.meter("rate", rate / this.best.rate, `${rate.toFixed(1)}/s`);
    this.meter("range", weapon.range / this.best.range, `${weapon.range} m`);
    const handling = Math.round((weapon.mobility - 1) * 100);
    this.meter("handling", 0.5 + (weapon.mobility - 1) * 4, handling === 0 ? "±0%" : `${handling > 0 ? "+" : ""}${handling}%`);
    el("value-damage").title = `${Math.round(weaponDps(weapon))} damage per second if every shot hits`;
  }

  // ── Powers ────────────────────────────────────────────────────────────────────────────────

  private buildPowers(): void {
    const list = el("power-list");
    for (const power of POWER_LIST) {
      const button = radio("choice power", power.name);
      const icon = document.createElement("span");
      icon.className = "power-icon";
      icon.append(lineIcon(POWER_ICONS[power.kind]));
      const body = document.createElement("span");
      body.className = "name";
      body.append(text("b", power.name), text("small", `${power.cooldown} s recharge`), text("span", power.description, "text"));
      button.append(icon, body, text("em", "Signature", "signature-tag"));
      button.addEventListener("click", () => {
        this.customPower = power.kind;
        save(POWER_KEY, power.kind);
        this.refresh();
      });
      this.arrowKeys(button, this.powerButtons);
      list.append(button);
      this.powerButtons.push(button);
    }
  }

  private showPower(): void {
    const power = this.power;
    POWER_LIST.forEach((p, i) => {
      const button = this.powerButtons[i];
      if (!button) return;
      button.setAttribute("aria-checked", String(p.kind === power.kind));
      button.tabIndex = p.kind === power.kind ? 0 : -1;
      button.classList.toggle("is-signature", p.kind === this.fighter.power.kind);
    });
  }

  // ── Islands ───────────────────────────────────────────────────────────────────────────────

  private buildIslands(): void {
    const list = el("island-list");
    el("island-count").textContent = `${MAPS.length} islands`;
    for (const def of MAPS) {
      const button = radio("island", def.name);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = LOBBY.thumbnailSize;
      const name = document.createElement("span");
      name.textContent = def.name;
      button.append(canvas, name);
      button.addEventListener("click", () => {
        this.map = def;
        save(MAP_KEY, def.id);
        this.refresh();
        this.drawBigMap();
      });
      this.arrowKeys(button, this.islandButtons);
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

  /** The big map of the chosen island, with its towns named. */
  private drawBigMap(): void {
    if (this.tab !== "island") return;
    const target = el<HTMLCanvasElement>("island-map");
    let picture = this.maps.get(this.map.id);
    if (!picture) {
      picture = document.createElement("canvas");
      picture.width = target.width;
      picture.height = target.height;
      drawIslandMap(picture, this.map, true);
      this.maps.set(this.map.id, picture);
    }
    const ctx = target.getContext("2d");
    ctx?.clearRect(0, 0, target.width, target.height);
    ctx?.drawImage(picture, 0, 0);
  }

  private showIsland(): void {
    MAPS.forEach((def, i) => {
      const button = this.islandButtons[i];
      button?.setAttribute("aria-checked", String(def === this.map));
      if (button) button.tabIndex = def === this.map ? 0 : -1;
    });
    el("island-name").textContent = `${this.map.name} · ${this.map.tagline}`;
    el("island-blurb").textContent = this.map.blurb;
  }

  // ── The loadout card ──────────────────────────────────────────────────────────────────────

  private showSummary(): void {
    const def = this.fighter;
    el("sum-fighter").textContent = def.name;
    el("sum-fighter-note").textContent = `${def.element} · ${def.role}`;
    el("sum-weapon").textContent = this.weapon.name;
    el("sum-weapon-note").textContent = this.weapon.family;
    el("sum-power").textContent = this.power.name;
    el("sum-power-note").textContent = `${this.power.cooldown} s recharge`;
    el("sum-island").textContent = this.map.name;
    el("sum-island-note").textContent = this.map.tagline;
  }

  /** Arrow keys move the choice within a radio group, as in any radio group. */
  private arrowKeys(button: HTMLButtonElement, group: HTMLButtonElement[]): void {
    button.addEventListener("keydown", (e) => {
      const forward = e.code === "ArrowDown" || e.code === "ArrowRight";
      if (!forward && e.code !== "ArrowUp" && e.code !== "ArrowLeft") return;
      e.preventDefault();
      const i = group.indexOf(button) + (forward ? 1 : -1);
      const next = group[(i + group.length) % group.length];
      next?.click();
      next?.focus();
    });
  }
}
