/** The fighters. All original: names, powers and colours are this game's own. */
export type PowerKind = "dash" | "wall" | "nova";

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
  power: Power;
  /** The body model, by file name in public/assets/characters/. */
  model: string;
  /**
   * Recolours the suit for fighters sharing another fighter's model: target hue in degrees
   * and a saturation multiplier. Null keeps the model's own colours.
   */
  suit: { hue: number; saturation: number } | null;
}

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: "kael",
    name: "Kael",
    element: "Wind",
    color: 0x3f8f86,
    accent: 0xd8f3ee,
    maxHealth: 90,
    speed: 9.5,
    model: "kael",
    suit: null,
    power: {
      kind: "dash",
      name: "Gale Step",
      description: "Burst 10 m in the direction you're moving. Bullets pass through you mid-dash.",
      cooldown: 6,
    },
  },
  {
    id: "nyra",
    name: "Nyra",
    element: "Stone",
    color: 0x8a6a4a,
    accent: 0xe9d7b8,
    maxHealth: 120,
    speed: 8,
    model: "kael", // until Nyra has her own model
    suit: { hue: 32, saturation: 0.75 },
    power: {
      kind: "wall",
      name: "Stone Ward",
      description: "Raise a 6 m wall where you aim. It stops every bullet for 6 seconds.",
      cooldown: 9,
    },
  },
  {
    id: "vex",
    name: "Vex",
    element: "Fire",
    color: 0xb4432c,
    accent: 0xffc59a,
    maxHealth: 110,
    speed: 9.2,
    model: "kael", // until Vex has their own model
    suit: { hue: 4, saturation: 1.1 },
    power: {
      kind: "nova",
      name: "Ember Nova",
      description: "Explode in a 6.5 m ring of fire: up to 40 damage, and it throws enemies back.",
      cooldown: 7,
    },
  },
];

export function characterById(id: string): CharacterDef | undefined {
  return CHARACTERS.find((c) => c.id === id);
}
