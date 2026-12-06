/**
 * The guns. Five families with clearly different jobs (docs/02-art-direction.md#weapons):
 * names, looks and numbers are this game's own. Their models are in src/view/weapon-model.ts. Every number here is a tuning value, checked
 * with `npm run sim -- 300`, which reports a win rate per weapon.
 */

export type WeaponId = "lynx" | "hornet" | "talon" | "breaker" | "longwatch";

export interface WeaponDef {
  readonly id: WeaponId;
  readonly name: string;
  /** What kind of gun it is, shown in the lobby. */
  readonly family: string;
  readonly blurb: string;
  /** Damage per bullet (per pellet for the shotgun), before headshots. */
  readonly damage: number;
  /** Seconds between shots for a player. Bots fire slower (BOT_FIRE_SLOWDOWN). */
  readonly fireInterval: number;
  /** Bullets per shot: 1, or a spray of pellets. */
  readonly pellets: number;
  /** Random spread of each bullet around the aim line (radians). */
  readonly spread: number;
  /** Bullet speed (m/s) and how far a bullet flies before it's spent (m). */
  readonly bulletSpeed: number;
  readonly range: number;
  /** Run speed multiplier while carrying it: light guns are quicker. */
  readonly mobility: number;
  /** Bots open fire inside this distance (m), so each gun is used at its own range. */
  readonly engageRange: number;
}

export const WEAPONS: readonly WeaponDef[] = [
  {
    id: "talon",
    name: "Talon",
    family: "Assault rifle",
    blurb: "Steady, accurate and good at any range. The one to learn first.",
    damage: 9.5,
    fireInterval: 0.2,
    pellets: 1,
    spread: 0.012,
    bulletSpeed: 70,
    range: 63,
    mobility: 1,
    engageRange: 40,
  },
  {
    id: "hornet",
    name: "Hornet",
    family: "SMG",
    blurb: "Sprays fast and runs quick. Deadly inside buildings, weak across a field.",
    damage: 6,
    fireInterval: 0.095,
    pellets: 1,
    spread: 0.04,
    bulletSpeed: 60,
    range: 34,
    mobility: 1.07,
    engageRange: 26,
  },
  {
    id: "breaker",
    name: "Breaker",
    family: "Shotgun",
    blurb: "Seven pellets in a wide burst. Ends fights up close; useless far away.",
    damage: 6.5,
    fireInterval: 0.8,
    pellets: 7,
    spread: 0.075,
    bulletSpeed: 55,
    range: 26,
    mobility: 1.05,
    engageRange: 20,
  },
  {
    id: "longwatch",
    name: "Longwatch",
    family: "Marksman rifle",
    blurb: "Hits hard and flies far and true. Slow between shots, so make each one count.",
    damage: 25,
    fireInterval: 0.95,
    pellets: 1,
    spread: 0,
    bulletSpeed: 120,
    range: 115,
    mobility: 0.95,
    engageRange: 55,
  },
  {
    id: "lynx",
    name: "Lynx",
    family: "Sidearm",
    blurb: "A heavy pistol. Light in the hand, so you move fastest with it.",
    damage: 12,
    fireInterval: 0.28,
    pellets: 1,
    spread: 0.02,
    bulletSpeed: 75,
    range: 50,
    mobility: 1.1,
    engageRange: 32,
  },
];

export function weaponById(id: string): WeaponDef | undefined {
  return WEAPONS.find((w) => w.id === id);
}

/** Damage per second for a player who hits every bullet (pellets included). */
export function weaponDps(weapon: WeaponDef): number {
  return (weapon.damage * weapon.pellets) / weapon.fireInterval;
}
