import { DROP } from "../config";
import type { Game, KillEvent } from "../sim/game";
import { setHidden, setStyle, setText } from "./dom-write";

/** Whether you're at a car's wheel, beside a free one, or neither. */
export function vehicleState(game: Game): "driving" | "near" | null {
  const { player } = game;
  if (!player.alive) return null;
  if (player.vehicle) return "driving";
  return game.vehicles.enterable(player) ? "near" : null;
}

/**
 * Who the kill feed names for a kill: the fighter who made it, or else what did it, with a
 * capital ("The sea", "A car", "The zone"), so a drowning isn't blamed on the zone.
 */
export function killerLabel(kill: {
  readonly killer: { readonly name: string } | null;
  readonly victim: object;
  readonly cause: string;
}): string {
  if (kill.killer && kill.killer !== kill.victim) return kill.killer.name;
  return kill.cause.charAt(0).toUpperCase() + kill.cause.slice(1);
}

/** HUD elements by id, looked up once: they live for the whole page. */
const elements = new Map<string, HTMLElement>();

function el<T extends HTMLElement>(id: string): T {
  let found = elements.get(id) ?? null;
  if (!found) {
    found = document.getElementById(id);
    if (!found) throw new Error(`Missing #${id} in index.html`);
    elements.set(id, found);
  }
  return found as T;
}

/** The HTML drawn over a match: health, power, the zone timer, the kill feed, the end screen. */
export class Hud {
  private readonly hud = el("hud");
  private readonly end = el("end");
  private shownKills = 0;

  /**
   * Corner brackets around the enemy the crosshair is locked onto (centre and size in CSS
   * pixels), and a red crosshair; null hides them.
   */
  showLock(box: { x: number; y: number; width: number; height: number } | null): void {
    const lock = el("lock");
    setHidden(lock, box === null);
    el("crosshair").classList.toggle("locked", box !== null);
    if (!box) return;
    setStyle(lock.style, "transform", `translate(${box.x - box.width / 2}px, ${box.y - box.height / 2}px)`);
    setStyle(lock.style, "width", `${box.width}px`);
    setStyle(lock.style, "height", `${box.height}px`);
  }

  /** Hides the end screen and the in-game HUD (back to the lobby). */
  hideAll(): void {
    this.end.hidden = true;
    this.hud.hidden = true;
    document.body.classList.remove("in-sky", "driving");
  }

  startMatch(game: Game): void {
    this.end.hidden = true;
    this.hud.hidden = false;
    this.shownKills = 0;
    el("feed").replaceChildren();
    setText(el("who"), `${game.player.def.name} · ${game.player.weapon.name}`);
    setText(el("power-name"), game.player.power.name);
    setText(el("map-name"), game.island.def.name);
  }

  /**
   * `altitude` is the player's height above the ground while in the air (null on the ground);
   * `touch` picks the wording of the drop hints.
   */
  update(game: Game, pointerLocked: boolean, altitude: number | null, touch: boolean): void {
    const { player, zone } = game;
    setText(el("alive"), `${game.aliveCount} alive`);
    const status = zone.status();
    setText(el("zone"), status.seconds > 0 ? `${status.label} ${Math.ceil(status.seconds)} s` : status.label);
    setStyle(el("health").style, "width", `${(player.health / player.def.maxHealth) * 100}%`);
    const cooldown = player.power.cooldown;
    setStyle(el("power-ready").style, "width", `${(1 - player.powerCooldown / cooldown) * 100}%`);
    setHidden(el("hint"), pointerLocked);
    setHidden(el("zone-warning"), !outsideZoneWarning(game));
    while (this.shownKills < game.kills.length) this.addKill(game.kills[this.shownKills++]!);
    this.updateDrop(game, altitude, touch);
    this.updateVehicle(game, touch);
  }

  /** "[E] Drive" beside a free car, "[E] Exit" at the wheel; no crosshair while driving. */
  private updateVehicle(game: Game, touch: boolean): void {
    const state = vehicleState(game);
    document.body.classList.toggle("driving", state === "driving");
    const prompt = el("interact");
    // Phones have the Drive button instead.
    setHidden(prompt, state === null || touch);
    setText(el("interact-label"), state === "driving" ? "Exit" : "Drive");
  }

  /** The countdown aboard the dropship, then the altimeter and parachute hints on the way down. */
  private updateDrop(game: Game, altitude: number | null, touch: boolean): void {
    const { player, flight } = game;
    const sky = player.alive ? player.sky : null;
    const drop = el("drop");
    document.body.classList.toggle("in-sky", sky !== null);
    setHidden(drop, sky === null);
    if (sky === null) return;
    drop.dataset.stage = sky;
    let title: string;
    let detail: string;
    if (sky === "ship") {
      const aboard = game.fighters.filter((f) => f.sky === "ship").length;
      if (!game.doorsOpen) {
        title = `Doors open in ${Math.max(1, Math.ceil((flight?.doorsOpen ?? 0) - game.time))}`;
        detail = `${aboard} fighters aboard the Cindral`;
      } else {
        const lastCall = Math.max(0, Math.ceil((flight?.lastCall ?? 0) - game.time));
        title = touch ? "Tap jump to dive" : "Press Space to dive";
        detail = `Jump over the spot you want. ${aboard} still aboard · everyone out in ${lastCall} s`;
      }
    } else if (sky === "dive") {
      title = "Freefall";
      const open = touch ? "Tap the parachute button" : "Press Space";
      detail = `${open} to open your parachute. It opens by itself at ${DROP.autoOpenHeight} m.`;
    } else {
      title = "Parachute open";
      detail = touch ? "Steer with the stick to where you want to land." : "Steer with W A S D to where you want to land.";
    }
    setText(el("drop-title"), title);
    setText(el("drop-detail"), detail);
    const height = Math.max(0, Math.round(altitude ?? DROP.altitude));
    setText(el("altitude"), `${height} m`);
    setStyle(el("altitude-fill").style, "height", `${Math.min(100, (height / DROP.altitude) * 100)}%`);
    setStyle(el("altitude-open").style, "bottom", `${(DROP.autoOpenHeight / DROP.altitude) * 100}%`);
  }

  showEnd(game: Game): void {
    const won = game.player.alive;
    const place = game.placementOf(game.player);
    const draw = game.aliveCount === 0 && place <= 2;
    setText(el("end-title"), won ? "Last one standing" : draw ? "Draw" : "Eliminated");
    const kills = `${game.player.kills} ${game.player.kills === 1 ? "kill" : "kills"}`;
    el("end-detail").textContent = won
      ? `You beat ${game.fighters.length - 1} fighters with ${kills}.`
      : `You placed #${place} of ${game.fighters.length} with ${kills}.`;
    setText(el("end-map"), game.island.def.name);
    this.end.classList.toggle("won", won);
    this.end.hidden = false;
    this.hud.hidden = true;
    document.body.classList.remove("in-sky", "driving");
  }

  private addKill(kill: KillEvent): void {
    const item = document.createElement("li");
    const killer = document.createElement("b");
    killer.textContent = killerLabel(kill);
    item.append(killer, ` took out ${kill.victim.name}`);
    const feed = el("feed");
    feed.prepend(item);
    while (feed.children.length > 5) feed.lastElementChild?.remove();
  }
}

/**
 * True when the "Outside the zone" warning should show: only for a living fighter on the
 * island, since the zone can't hurt anyone aboard the ship or in the air.
 */
export function outsideZoneWarning(game: Pick<Game, "player" | "zone">): boolean {
  const { player, zone } = game;
  return player.alive && !player.inSky && !zone.contains(player.position.x, player.position.z);
}
