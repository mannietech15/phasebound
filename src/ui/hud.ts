import type { Game, KillEvent } from "../sim/game";

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

/** The HTML drawn over a match: health, power, the zone timer, the kill feed, the end screen. */
export class Hud {
  private readonly hud = el("hud");
  private readonly end = el("end");
  private shownKills = 0;

  /** Hides the end screen and the in-game HUD (back to the lobby). */
  hideAll(): void {
    this.end.hidden = true;
    this.hud.hidden = true;
  }

  startMatch(game: Game): void {
    this.end.hidden = true;
    this.hud.hidden = false;
    this.shownKills = 0;
    el("feed").replaceChildren();
    el("who").textContent = `${game.player.def.name}, ${game.player.def.element}`;
    el("power-name").textContent = game.player.def.power.name;
    el("map-name").textContent = game.island.def.name;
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
    el("end-map").textContent = game.island.def.name;
    this.end.classList.toggle("won", won);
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
