import { CHARACTERS, type CharacterDef } from "../characters";
import type { Game, KillEvent } from "../sim/game";

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

/** Everything drawn in HTML on top of the 3D view: menus, health, the kill feed. */
export class Hud {
  private readonly hud = el("hud");
  private readonly menu = el("menu");
  private readonly end = el("end");
  private readonly loading = el("loading");
  private shownKills = 0;

  /** The start-up screen, also used to explain why the game can't start. */
  showLoading(message: string): void {
    el("loading-status").textContent = message;
    this.loading.hidden = false;
    this.menu.hidden = true;
    this.end.hidden = true;
    this.hud.hidden = true;
  }

  /** Builds the character cards and calls `onPick` when one is chosen. */
  buildRoster(selected: CharacterDef, onPick: (def: CharacterDef) => void): void {
    const roster = el("roster");
    roster.replaceChildren();
    for (const def of CHARACTERS) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "fighter-card";
      card.style.setProperty("--swatch", `#${def.color.toString(16).padStart(6, "0")}`);
      card.setAttribute("aria-pressed", String(def === selected));
      const title = document.createElement("h2");
      title.textContent = def.name;
      const element = document.createElement("span");
      element.className = "element";
      element.textContent = `${def.element} fighter`;
      const powerTitle = document.createElement("p");
      powerTitle.className = "power-title";
      powerTitle.textContent = `${def.power.name} (${def.power.cooldown} s)`;
      const description = document.createElement("p");
      description.textContent = def.power.description;
      const stats = document.createElement("p");
      stats.className = "stats";
      stats.textContent = `Health ${def.maxHealth}  Speed ${def.speed}`;
      card.append(title, element, powerTitle, description, stats);
      card.addEventListener("click", () => {
        for (const other of roster.children) other.setAttribute("aria-pressed", "false");
        card.setAttribute("aria-pressed", "true");
        onPick(def);
      });
      roster.append(card);
    }
  }

  showMenu(): void {
    this.loading.hidden = true;
    this.menu.hidden = false;
    this.end.hidden = true;
    this.hud.hidden = true;
  }

  startMatch(game: Game): void {
    this.loading.hidden = true;
    this.menu.hidden = true;
    this.end.hidden = true;
    this.hud.hidden = false;
    this.shownKills = 0;
    el("feed").replaceChildren();
    el("who").textContent = `${game.player.def.name}, ${game.player.def.element}`;
    el("power-name").textContent = game.player.def.power.name;
  }

  update(game: Game, pointerLocked: boolean): void {
    const { player, zone } = game;
    el("alive").textContent = `${game.aliveCount} alive`;
    const status = zone.status();
    el("zone").textContent = status.seconds > 0 ? `${status.label} ${Math.ceil(status.seconds)} s` : status.label;
    el("health").style.width = `${(player.health / player.def.maxHealth) * 100}%`;
    const cooldown = player.def.power.cooldown;
    el("power-ready").style.width = `${(1 - player.powerCooldown / cooldown) * 100}%`;
    el("hint").hidden = pointerLocked;
    el("zone-warning").hidden = !player.alive || zone.contains(player.position.x, player.position.z);
    while (this.shownKills < game.kills.length) this.addKill(game.kills[this.shownKills++]!);
  }

  showEnd(game: Game): void {
    const won = game.player.alive;
    const place = game.placementOf(game.player);
    const draw = game.aliveCount === 0 && place <= 2;
    el("end-title").textContent = won ? "Last one standing" : draw ? "Draw" : "Eliminated";
    const kills = `${game.player.kills} ${game.player.kills === 1 ? "kill" : "kills"}`;
    el("end-detail").textContent = won
      ? `You beat ${game.fighters.length - 1} fighters with ${kills}.`
      : `You placed #${place} of ${game.fighters.length} with ${kills}.`;
    this.end.hidden = false;
    this.hud.hidden = true;
  }

  private addKill(kill: KillEvent): void {
    const item = document.createElement("li");
    const killer = document.createElement("b");
    killer.textContent = kill.killer && kill.killer !== kill.victim ? kill.killer.name : "Zone";
    item.append(killer, ` took out ${kill.victim.name}`);
    const feed = el("feed");
    feed.prepend(item);
    while (feed.children.length > 5) feed.lastElementChild?.remove();
  }
}
