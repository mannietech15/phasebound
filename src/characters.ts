import { weaponById, WEAPONS, type WeaponDef, type WeaponId } from "./weapons";

/** The fighters and the powers. All original: names, powers and colours are this game's own. */

export type PowerKind = "dash" | "wall" | "nova" | "heal";

export interface Power {
  kind: PowerKind;
  name: string;
  description: string;
  /** Seconds before the power can be used again. */
  cooldown: number;
}

export interface CharacterDef {
  id: string;
  name: string;
  element: string;
  /** Body colour and accent colour, as hex numbers for three.js. */
  color: number;
  accent: number;
  maxHealth: number;
  /** Run speed in metres per second. */
  speed: number;
  /** Their signature power: the default in the lobby. Any fighter can take any power. */
  power: Power;
  /** The gun they start with in the lobby. Any fighter can take any gun. */
  weapon: WeaponId;
  /** How they like to fight, and one line about them, for the lobby. */
  role: string;
  bio: string;
  /** The body model, by file name in public/assets/characters/. */
  model: string;
  /**
   * Recolours the suit for fighters sharing another fighter's model: target hue in degrees
   * and a saturation multiplier. Null keeps the model's own colours.
   */
  suit: { hue: number; saturation: number } | null;
  /**
   * Body shape and hair drawn over the shared model (view only): "male" keeps the model as it
   * is; "female" reshapes it and adds long hair, until this fighter has her own model.
   */
  figure: "male" | "female";
  /** How this fighter's shots look (view only; every shot plays by the same rules). */
  bullets: "tracer" | "fireball";
}

export const POWERS: Readonly<Record<PowerKind, Power>> = {
  dash: {
    kind: "dash",
    name: "Gale Step",
    description: "Burst 10 m in the direction you're moving. Bullets pass through you mid-dash.",
    cooldown: 5,
  },
  wall: {
    kind: "wall",
    name: "Stone Ward",
    description: "Raise a 6 m wall where you aim. It stops every bullet for 6 seconds.",
    cooldown: 9,
  },
  nova: {
    kind: "nova",
    name: "Ember Nova",
    description: "Explode in a 6.5 m ring of fire: up to 34 damage, and it throws enemies back.",
    cooldown: 7,
  },
  heal: {
    kind: "heal",
    name: "Tidemend",
    description: "Call the tide back into you: heal 25 health over 3 seconds. Taking damage breaks it.",
    cooldown: 24,
  },
};

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: "kael",
    weapon: "hornet",
    role: "Skirmisher",
    bio: "A wind-runner who wins fights by never standing where the bullets land.",
    name: "Kael",
    element: "Wind",
    color: 0x3f8f86,
    accent: 0xd8f3ee,
    maxHealth: 108,
    speed: 9.5,
    model: "kael",
    suit: null,
    figure: "male",
    bullets: "tracer",
    power: POWERS.dash,
  },
  {
    id: "nyra",
    weapon: "talon",
    role: "Anchor",
    bio: "Patient and hard to move. She raises the ground itself between her and you.",
    name: "Nyra",
    element: "Stone",
    color: 0x8a6a4a,
    accent: 0xe9d7b8,
    maxHealth: 132,
    speed: 8,
    model: "kael", // until Nyra has her own model
    suit: { hue: 32, saturation: 0.75 },
    figure: "male",
    bullets: "tracer",
    power: POWERS.wall,
  },
  {
    id: "vex",
    weapon: "breaker",
    role: "Brawler",
    bio: "Closes the gap and burns the room down. Fights best a step away from you.",
    name: "Vex",
    element: "Fire",
    color: 0xb4432c,
    accent: 0xffc59a,
    maxHealth: 104,
    speed: 9.2,
    model: "kael", // until Vex has their own model
    suit: { hue: 4, saturation: 1.1 },
    figure: "male",
    bullets: "fireball",
    power: POWERS.nova,
  },
  {
    id: "mira",
    weapon: "longwatch",
    role: "Medic",
    bio: "Fragile up close, lethal from a ridge. Pulls the tide back into her wounds.",
    name: "Mira",
    element: "Tide",
    color: 0x6b5bd6,
    accent: 0xd9d2ff,
    maxHealth: 94,
    speed: 9.3,
    model: "kael", // reshaped as a woman until Mira has her own model
    suit: { hue: 262, saturation: 0.9 },
    figure: "female",
    bullets: "tracer",
    power: POWERS.heal,
  },
];

export function characterById(id: string): CharacterDef | undefined {
  return CHARACTERS.find((c) => c.id === id);
}

/** What a fighter takes into a match: a gun and a power. */
export interface Loadout {
  readonly weapon: WeaponDef;
  readonly power: Power;
}

/** A fighter's own gun and signature power. */
export function defaultLoadout(def: CharacterDef): Loadout {
  return { weapon: weaponById(def.weapon) ?? WEAPONS[0]!, power: def.power };
}

export const POWER_LIST: readonly Power[] = Object.values(POWERS);
