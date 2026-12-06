/**
 * The islands you can fight on. Pure data, like `characters.ts`: the shape of the land, its
 * towns and buildings, what grows there, the sky and the weather. `sim/island.ts` turns one
 * of these into solid ground and buildings; `view/` paints it. Every place and name here is
 * invented for this game.
 */

export type MapId = "verge" | "greenhollow" | "saltglass" | "frostmere" | "cinder" | "tidebreak";
export type TreeKind = "pine" | "broadleaf" | "palm" | "dead" | "cactus";
export type Weather = "none" | "snow" | "ash" | "dust";
export type WallLook = "glass" | "concrete" | "brick" | "plaster" | "white" | "sandstone" | "wood" | "metal" | "stone";

export interface BuildingStyle {
  /** Storeys, inclusive range. */
  readonly floors: readonly [number, number];
  /** Storeys you can walk up to by the stairs; above them the tower is solid. */
  readonly climbable: number;
  readonly width: readonly [number, number];
  readonly depth: readonly [number, number];
  readonly floorHeight: number;
  /** "windows": open window holes. "glass": solid curtain walls (doors on the ground floor only). */
  readonly facade: "windows" | "glass";
  readonly wall: WallLook;
  /** Tints of the wall colour, one picked per building. */
  readonly tints: readonly number[];
  /** "flat": a walkable roof with a low wall round it. "pitched": a gable roof you can't reach. */
  readonly roof: "flat" | "pitched" | "none";
  /** Share of wall pieces missing (ruins). */
  readonly ruin: number;
}

export const BUILDING_STYLES = {
  tower: {
    floors: [18, 34], climbable: 4, width: [20, 26], depth: [20, 26], floorHeight: 3.6,
    facade: "glass", wall: "glass", tints: [0x9fb8c8, 0x7f9fb3, 0xb7c4cc, 0x6f8796], roof: "flat", ruin: 0,
  },
  midrise: {
    floors: [7, 11], climbable: 99, width: [15, 19], depth: [14, 17], floorHeight: 3.5,
    facade: "glass", wall: "glass", tints: [0x8ea7b4, 0xa9b9c2, 0x7d8f9c], roof: "flat", ruin: 0,
  },
  apartment: {
    floors: [3, 6], climbable: 99, width: [12, 17], depth: [10, 13], floorHeight: 3.3,
    facade: "windows", wall: "brick", tints: [0xa45a44, 0x8c4f3f, 0xb07a5c, 0x7a6a60], roof: "flat", ruin: 0,
  },
  concrete: {
    floors: [3, 5], climbable: 99, width: [13, 18], depth: [10, 13], floorHeight: 3.3,
    facade: "windows", wall: "concrete", tints: [0xb9b6ae, 0x9d9a93, 0xc8c2b4], roof: "flat", ruin: 0,
  },
  house: {
    floors: [1, 2], climbable: 99, width: [11, 13], depth: [9.8, 11], floorHeight: 3.2,
    facade: "windows", wall: "plaster", tints: [0xe6dcc6, 0xd9c9a6, 0xcdd5d0, 0xe0c8b8], roof: "pitched", ruin: 0,
  },
  villa: {
    floors: [2, 3], climbable: 99, width: [13, 17], depth: [10, 13], floorHeight: 3.4,
    facade: "windows", wall: "white", tints: [0xf2efe8, 0xe9e2d4, 0xdfe6e8], roof: "flat", ruin: 0,
  },
  adobe: {
    floors: [1, 3], climbable: 99, width: [11, 15], depth: [9.8, 12], floorHeight: 3.2,
    facade: "windows", wall: "sandstone", tints: [0xd2a774, 0xc4935f, 0xdcb68a, 0xb98656], roof: "flat", ruin: 0,
  },
  cabin: {
    floors: [1, 2], climbable: 99, width: [11, 12], depth: [9.8, 10.5], floorHeight: 3.1,
    facade: "windows", wall: "wood", tints: [0x7a5538, 0x8b6a48, 0x5f4632], roof: "pitched", ruin: 0,
  },
  station: {
    floors: [2, 3], climbable: 99, width: [14, 19], depth: [10, 13], floorHeight: 3.4,
    facade: "windows", wall: "metal", tints: [0xc9cdd0, 0xd8823a, 0x9aa3a8, 0xc0392b], roof: "flat", ruin: 0,
  },
  warehouse: {
    floors: [1, 1], climbable: 99, width: [18, 26], depth: [14, 19], floorHeight: 6,
    facade: "windows", wall: "metal", tints: [0x8a8f93, 0x6d7a6e, 0x9b6b4a, 0x5d6870], roof: "flat", ruin: 0,
  },
  ruin: {
    floors: [1, 2], climbable: 99, width: [11, 15], depth: [9.8, 12], floorHeight: 3.3,
    facade: "windows", wall: "stone", tints: [0x9a948a, 0x847e74, 0xa8a196], roof: "none", ruin: 0.32,
  },
} as const satisfies Record<string, BuildingStyle>;

export type BuildingStyleId = keyof typeof BUILDING_STYLES;

export interface TownDef {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Styles to pick from, with how often each comes up. */
  readonly styles: readonly (readonly [BuildingStyleId, number])[];
  /** "grid": city blocks along streets. "scatter": buildings dotted about at odd angles. */
  readonly layout: "grid" | "scatter";
  readonly buildings: number;
  /** Ground the town stands on. */
  readonly paving: "asphalt" | "cobble" | "sand" | "snow" | "basalt" | "deck";
  /** Taller styles near the middle (cities). */
  readonly tallCentre?: boolean;
}

export interface PeakDef {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  /** A crater this wide at the top (volcanoes). */
  readonly crater?: number;
}

export interface MapDef {
  readonly id: MapId;
  readonly name: string;
  readonly tagline: string;
  readonly blurb: string;
  /** The island's layout never changes between matches: this seeds its shape once. */
  readonly layoutSeed: number;
  readonly island: {
    /** Average distance from the centre to the coast (metres). */
    readonly radius: number;
    /** How much the coastline wanders in and out, as a share of the radius. */
    readonly coastWander: number;
    /** Height of the land just behind the beach. */
    readonly beachHeight: number;
    readonly hillHeight: number;
    readonly hillScale: number;
    /** Flat-topped steps in the hills (desert mesas), 0 for none. */
    readonly terrace: number;
    readonly peaks: readonly PeakDef[];
    /** A shallow lagoon (or a frozen lake) in the middle: radius and depth below sea level. */
    readonly lagoon?: { readonly radius: number; readonly depth: number; readonly ice: boolean };
  };
  readonly towns: readonly TownDef[];
  /** Loose cover across the island: crates, low walls, cars, shipping containers, barriers. */
  readonly cover: { readonly crates: number; readonly walls: number; readonly cars: number; readonly containers: number };
  readonly ground: {
    readonly grass: number;
    readonly dryGrass: number;
    readonly rock: number;
    readonly sand: number;
    readonly snow: number;
    /** Height above which snow lies (metres), high for no snow. */
    readonly snowLine: number;
    readonly seabed: number;
  };
  readonly water: { readonly colour: number; readonly opacity: number; readonly glow: number };
  readonly trees: { readonly kinds: readonly TreeKind[]; readonly density: number; readonly leaf: readonly number[] };
  /** Grass tuft colour, or null for none (desert, snow, lava rock). */
  readonly grassColour: number | null;
  readonly sky: {
    readonly sunElevation: number;
    readonly sunAzimuth: number;
    readonly turbidity: number;
    readonly rayleigh: number;
    readonly sunColour: number;
    readonly sunIntensity: number;
    readonly hemisphereSky: number;
    readonly hemisphereGround: number;
    readonly hemisphereIntensity: number;
    readonly environmentIntensity: number;
    readonly exposure: number;
    readonly fogColour: number;
    readonly fogDensity: number;
  };
  readonly weather: Weather;
  /**
   * The cloud layer seen from the dropship: how many clouds (1 is normal), the colour of their
   * sunlit tops and of their shaded undersides.
   */
  readonly clouds: { readonly cover: number; readonly lit: number; readonly shade: number };
  /** Lit windows at night or dusk (0 none, 1 bright). */
  readonly windowGlow: number;
  /** Lobby card colour and the colour of this island's thumbnail frame. */
  readonly accent: number;
}

export const MAPS: readonly MapDef[] = [
  {
    id: "verge",
    name: "Neon Verge",
    tagline: "Skyline city at dusk",
    blurb: "Glass towers, avenues and rooftops. Fight floor by floor up the midrises, or hold the harbour cranes.",
    layoutSeed: 7101,
    island: { radius: 355, coastWander: 0.1, beachHeight: 1.6, hillHeight: 10, hillScale: 140, terrace: 0, peaks: [
      { x: 230, z: -210, radius: 120, height: 34 },
    ] },
    towns: [
      { name: "Downtown", x: 0, z: 10, radius: 150, layout: "grid", buildings: 40, paving: "asphalt", tallCentre: true,
        styles: [["tower", 3], ["midrise", 4], ["apartment", 2], ["concrete", 2]] },
      { name: "Harbour Row", x: -175, z: 215, radius: 70, layout: "grid", buildings: 9, paving: "asphalt",
        styles: [["warehouse", 3], ["concrete", 1]] },
      { name: "Old Quarter", x: -215, z: -150, radius: 72, layout: "grid", buildings: 12, paving: "cobble",
        styles: [["apartment", 3], ["house", 1]] },
      { name: "Bayview", x: 205, z: 175, radius: 62, layout: "scatter", buildings: 8, paving: "asphalt",
        styles: [["villa", 3], ["midrise", 1]] },
    ],
    cover: { crates: 60, walls: 20, cars: 90, containers: 30 },
    ground: { grass: 0x4f6a3a, dryGrass: 0x6d7448, rock: 0x6a6660, sand: 0xc9b48c, snow: 0xeef2f5, snowLine: 999, seabed: 0x6b6450 },
    water: { colour: 0x1d4a66, opacity: 0.9, glow: 0 },
    trees: { kinds: ["broadleaf", "pine"], density: 0.45, leaf: [0x46703a, 0x557d3c, 0x3d6334] },
    grassColour: 0x5a7a3c,
    sky: {
      sunElevation: 5, sunAzimuth: 250, turbidity: 9, rayleigh: 2.6, sunColour: 0xffa864, sunIntensity: 2.2,
      hemisphereSky: 0x8f8fd8, hemisphereGround: 0x3a2f3a, hemisphereIntensity: 0.55, environmentIntensity: 0.35,
      exposure: 0.75, fogColour: 0x8a7a92, fogDensity: 0.0024,
    },
    weather: "none",
    clouds: { cover: 0.8, lit: 0xffbf94, shade: 0x5c5572 },
    windowGlow: 1,
    accent: 0xe0243a,
  },
  {
    id: "greenhollow",
    name: "Greenhollow",
    tagline: "Meadows, farms and an old fort",
    blurb: "Rolling hills, pine woods and farm villages under a bright sky, with a ruined fort on the central hill.",
    layoutSeed: 2207,
    island: { radius: 365, coastWander: 0.14, beachHeight: 1.4, hillHeight: 26, hillScale: 120, terrace: 0, peaks: [
      { x: -60, z: -250, radius: 150, height: 70 },
      { x: 170, z: -230, radius: 110, height: 48 },
    ] },
    towns: [
      { name: "Millbrook", x: -150, z: 110, radius: 70, layout: "scatter", buildings: 11, paving: "cobble",
        styles: [["house", 4], ["warehouse", 1], ["apartment", 1]] },
      { name: "Fort Aldren", x: 20, z: -30, radius: 60, layout: "scatter", buildings: 8, paving: "cobble",
        styles: [["ruin", 3], ["house", 1]] },
      { name: "Ashby Farm", x: 190, z: 90, radius: 55, layout: "scatter", buildings: 6, paving: "cobble",
        styles: [["warehouse", 2], ["house", 2]] },
      { name: "Larkfield", x: -40, z: 230, radius: 60, layout: "scatter", buildings: 9, paving: "cobble",
        styles: [["house", 3], ["villa", 1]] },
      { name: "Hollow Watch", x: -230, z: -80, radius: 45, layout: "scatter", buildings: 5, paving: "cobble",
        styles: [["ruin", 2], ["cabin", 1]] },
    ],
    cover: { crates: 110, walls: 70, cars: 20, containers: 6 },
    ground: { grass: 0x5d7a3a, dryGrass: 0x8a8a4c, rock: 0x6c6862, sand: 0xc8b68e, snow: 0xeef2f5, snowLine: 62, seabed: 0x7a6e52 },
    water: { colour: 0x2f6f80, opacity: 0.88, glow: 0 },
    trees: { kinds: ["pine", "broadleaf"], density: 1, leaf: [0x3c6b35, 0x4e7d3a, 0x2f5a30, 0x5c8a40] },
    grassColour: 0x6b8f3e,
    sky: {
      sunElevation: 38, sunAzimuth: 205, turbidity: 5, rayleigh: 1.4, sunColour: 0xfff0dc, sunIntensity: 2.6,
      hemisphereSky: 0xdfe8f0, hemisphereGround: 0x5a5236, hemisphereIntensity: 0.45, environmentIntensity: 0.22,
      exposure: 0.8, fogColour: 0xc4d0d8, fogDensity: 0.0019,
    },
    weather: "none",
    clouds: { cover: 1, lit: 0xffffff, shade: 0x97a5b8 },
    windowGlow: 0,
    accent: 0x58a14a,
  },
  {
    id: "saltglass",
    name: "Saltglass",
    tagline: "Desert mesas and a sandstone town",
    blurb: "Wind-cut mesas, an oasis of palms and a maze of flat-roofed sandstone houses baking in the sun.",
    layoutSeed: 3313,
    island: { radius: 360, coastWander: 0.12, beachHeight: 1.8, hillHeight: 30, hillScale: 95, terrace: 7, peaks: [
      { x: 200, z: -150, radius: 90, height: 40 },
      { x: -230, z: -120, radius: 80, height: 34 },
    ] },
    towns: [
      { name: "Qasr Dune", x: -20, z: 40, radius: 105, layout: "grid", buildings: 26, paving: "sand",
        styles: [["adobe", 5], ["concrete", 1]] },
      { name: "Oasis Camp", x: 190, z: 170, radius: 55, layout: "scatter", buildings: 6, paving: "sand",
        styles: [["adobe", 2], ["station", 1]] },
      { name: "Salt Works", x: -190, z: 190, radius: 60, layout: "grid", buildings: 7, paving: "sand",
        styles: [["warehouse", 2], ["station", 1]] },
      { name: "Rimstone", x: 40, z: -230, radius: 50, layout: "scatter", buildings: 6, paving: "sand",
        styles: [["ruin", 2], ["adobe", 1]] },
    ],
    cover: { crates: 70, walls: 60, cars: 35, containers: 12 },
    ground: { grass: 0xc9a66b, dryGrass: 0xd8b77c, rock: 0xa86e45, sand: 0xe3c896, snow: 0xeef2f5, snowLine: 999, seabed: 0xd8c597 },
    water: { colour: 0x1f8f9a, opacity: 0.82, glow: 0 },
    trees: { kinds: ["palm", "cactus", "dead"], density: 0.35, leaf: [0x6b8a3a, 0x5b7a34, 0x7a9440] },
    grassColour: null,
    sky: {
      sunElevation: 55, sunAzimuth: 160, turbidity: 8, rayleigh: 1.1, sunColour: 0xfff1d6, sunIntensity: 3,
      hemisphereSky: 0xe8e1d2, hemisphereGround: 0x9a7650, hemisphereIntensity: 0.5, environmentIntensity: 0.22,
      exposure: 0.72, fogColour: 0xe2cfa8, fogDensity: 0.0021,
    },
    weather: "dust",
    clouds: { cover: 0.45, lit: 0xfff3e0, shade: 0xb5a68e },
    windowGlow: 0,
    accent: 0xd99a4e,
  },
  {
    id: "frostmere",
    name: "Frostmere",
    tagline: "Frozen lake and polar stations",
    blurb: "Snowbound pine forest round a frozen lake. Research stations and timber cabins give the only shelter.",
    layoutSeed: 4421,
    island: { radius: 360, coastWander: 0.13, beachHeight: 1.5, hillHeight: 24, hillScale: 110, terrace: 0,
      peaks: [{ x: 150, z: -220, radius: 140, height: 80 }, { x: -230, z: 60, radius: 90, height: 40 }],
      lagoon: { radius: 70, depth: -0.05, ice: true } },
    towns: [
      { name: "Station Kel", x: 150, z: 110, radius: 65, layout: "grid", buildings: 9, paving: "snow",
        styles: [["station", 3], ["warehouse", 1]] },
      { name: "Pinecrest", x: -150, z: -130, radius: 60, layout: "scatter", buildings: 9, paving: "snow",
        styles: [["cabin", 4], ["house", 1]] },
      { name: "Lakeside", x: -40, z: 140, radius: 55, layout: "scatter", buildings: 7, paving: "snow",
        styles: [["cabin", 2], ["station", 1]] },
      { name: "Icebreak Yard", x: 230, z: -60, radius: 50, layout: "grid", buildings: 6, paving: "snow",
        styles: [["warehouse", 2], ["concrete", 1]] },
    ],
    cover: { crates: 90, walls: 30, cars: 20, containers: 25 },
    ground: { grass: 0xe9eef2, dryGrass: 0xdfe6ec, rock: 0x5d6168, sand: 0xd9dde0, snow: 0xf4f7fa, snowLine: 0, seabed: 0x50606a },
    water: { colour: 0x22475e, opacity: 0.92, glow: 0 },
    trees: { kinds: ["pine"], density: 1.1, leaf: [0x2f4f3c, 0x3a5a44, 0x284536] },
    grassColour: null,
    sky: {
      sunElevation: 14, sunAzimuth: 190, turbidity: 3, rayleigh: 2, sunColour: 0xffe4c8, sunIntensity: 2.2,
      hemisphereSky: 0xcfe0f0, hemisphereGround: 0x8a96a6, hemisphereIntensity: 0.6, environmentIntensity: 0.3,
      exposure: 0.7, fogColour: 0xc8d6e2, fogDensity: 0.0032,
    },
    weather: "snow",
    clouds: { cover: 1.2, lit: 0xfff0e8, shade: 0x8d9ab0 },
    windowGlow: 0.35,
    accent: 0x7fb6d9,
  },
  {
    id: "cinder",
    name: "Cinder Isle",
    tagline: "A volcano in a sea of fire",
    blurb: "Black basalt, a smouldering volcano and a geothermal plant, ringed by a glowing sea of lava.",
    layoutSeed: 5531,
    island: { radius: 350, coastWander: 0.16, beachHeight: 2.2, hillHeight: 18, hillScale: 90, terrace: 0, peaks: [
      { x: 30, z: -40, radius: 130, height: 95, crater: 38 },
    ] },
    towns: [
      { name: "Vent Works", x: 190, z: 150, radius: 75, layout: "grid", buildings: 12, paving: "basalt",
        styles: [["warehouse", 3], ["station", 2], ["concrete", 1]] },
      { name: "Ashfall", x: -200, z: 120, radius: 62, layout: "scatter", buildings: 9, paving: "basalt",
        styles: [["ruin", 2], ["concrete", 1]] },
      { name: "Obsidian Dock", x: -60, z: 255, radius: 55, layout: "grid", buildings: 7, paving: "basalt",
        styles: [["warehouse", 2], ["station", 1]] },
      { name: "Ember Rise", x: -220, z: -170, radius: 50, layout: "scatter", buildings: 6, paving: "basalt",
        styles: [["station", 1], ["ruin", 1]] },
    ],
    cover: { crates: 70, walls: 60, cars: 15, containers: 40 },
    ground: { grass: 0x3a3330, dryGrass: 0x4a3f38, rock: 0x241f1e, sand: 0x2c2624, snow: 0x5a4a44, snowLine: 999, seabed: 0x1a1210 },
    water: { colour: 0xff5a14, opacity: 1, glow: 1.6 },
    trees: { kinds: ["dead"], density: 0.35, leaf: [0x2a2220] },
    grassColour: null,
    sky: {
      sunElevation: 9, sunAzimuth: 300, turbidity: 16, rayleigh: 3.5, sunColour: 0xff7a48, sunIntensity: 1.9,
      hemisphereSky: 0xb85a48, hemisphereGround: 0x3a1a12, hemisphereIntensity: 0.6, environmentIntensity: 0.3,
      exposure: 0.8, fogColour: 0x5a2a22, fogDensity: 0.0034,
    },
    weather: "ash",
    clouds: { cover: 1.1, lit: 0xc8684a, shade: 0x34221f },
    windowGlow: 0.6,
    accent: 0xff4a1c,
  },
  {
    id: "tidebreak",
    name: "Tidebreak Atoll",
    tagline: "White sand round a shallow lagoon",
    blurb: "A ring of beach and palm around a knee-deep lagoon. Villas, a harbour and nowhere to hide on the sand.",
    layoutSeed: 6643,
    island: { radius: 360, coastWander: 0.1, beachHeight: 1.2, hillHeight: 9, hillScale: 80, terrace: 0, peaks: [
      { x: -260, z: -150, radius: 70, height: 22 },
    ], lagoon: { radius: 190, depth: 0.55, ice: false } },
    towns: [
      { name: "Coral Quay", x: 250, z: 70, radius: 70, layout: "grid", buildings: 10, paving: "deck",
        styles: [["warehouse", 2], ["villa", 2], ["concrete", 1]] },
      { name: "Palm Reach", x: -150, z: 230, radius: 62, layout: "scatter", buildings: 9, paving: "sand",
        styles: [["villa", 3], ["cabin", 1]] },
      { name: "Driftwood", x: -270, z: -20, radius: 50, layout: "scatter", buildings: 7, paving: "sand",
        styles: [["cabin", 3], ["villa", 1]] },
      { name: "Lantern Point", x: 90, z: -265, radius: 55, layout: "scatter", buildings: 7, paving: "deck",
        styles: [["villa", 2], ["station", 1]] },
    ],
    cover: { crates: 80, walls: 40, cars: 15, containers: 20 },
    ground: { grass: 0x6f9a44, dryGrass: 0xb9b27a, rock: 0x8a8378, sand: 0xf0e2bc, snow: 0xeef2f5, snowLine: 999, seabed: 0xe8d8ae },
    water: { colour: 0x14a0b0, opacity: 0.7, glow: 0 },
    trees: { kinds: ["palm", "broadleaf"], density: 0.6, leaf: [0x4f8a3a, 0x5d9a40, 0x3f7a34] },
    grassColour: 0x7da347,
    sky: {
      sunElevation: 48, sunAzimuth: 140, turbidity: 4, rayleigh: 1.2, sunColour: 0xfff4e0, sunIntensity: 2.8,
      hemisphereSky: 0xd8ecf5, hemisphereGround: 0xb8a878, hemisphereIntensity: 0.5, environmentIntensity: 0.24,
      exposure: 0.74, fogColour: 0xbfdbe6, fogDensity: 0.0017,
    },
    weather: "none",
    clouds: { cover: 0.9, lit: 0xffffff, shade: 0xa3b4c6 },
    windowGlow: 0,
    accent: 0x2fb8c4,
  },
];

export function mapById(id: string): MapDef | undefined {
  return MAPS.find((m) => m.id === id);
}
