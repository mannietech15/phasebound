/** Every tuning number in one place, so balancing the game never means hunting through code. */

// ── Simulation clock ────────────────────────────────────────────────────────────────────────
/** The rules always advance in steps of exactly this many seconds (60 Hz). */
export const SIM_STEP = 1 / 60;
/** Longest real frame we catch up on; a hidden tab coming back doesn't run minutes of game. */
export const MAX_FRAME_TIME = 0.25;

// ── Arena and match ─────────────────────────────────────────────────────────────────────────
export const ARENA_HALF_SIZE = 60;
export const BOT_COUNT = 7;
/** Cover pieces scattered on the map, and how much of the centre is kept open. */
export const COVER_COUNT = 46;
export const COVER_SPREAD = 55;
export const COVER_CLEAR_CENTRE = 6;
/** Share of cover that is crates; the rest are long, low stone walls. */
export const CRATE_SHARE = 0.65;
export const FENCE_HEIGHT = 1;
/** How far apart fighters start, and how far from that spot a spawn may wander. */
export const SPAWN_RING = 48;
export const SPAWN_SCATTER = 6;

// ── Fighter body ────────────────────────────────────────────────────────────────────────────
export const FIGHTER_RADIUS = 0.6;
export const FIGHTER_HEIGHT = 1.9;
/** Gravity on fighters, stronger than Earth's so falls don't float (docs/03). */
export const GRAVITY = 22;
/** Gap the physics keeps between a fighter and walls, so it never sticks inside them. */
export const CONTROLLER_SKIN = 0.02;
/**
 * Keeps fighters glued to the ground when walking down slopes and stairs. Off (0) while the
 * arena is flat: it nearly doubles the cost of every move. P1 turns it on with the stairs.
 */
export const SNAP_TO_GROUND = 0;
export const MAX_SLOPE_DEGREES = 45;

/**
 * Hitboxes for a standing fighter, in metres above the feet: three upright cylinders stacked
 * into the same 0.6 m × 1.9 m cylinder the game has always used. The head is the top 0.4 m.
 * They get human proportions with the human models in P2 (docs/04-architecture.md).
 */
export const HITBOX = {
  radius: FIGHTER_RADIUS,
  top: FIGHTER_HEIGHT,
  headBottom: 1.5,
  torsoBottom: 0.9,
} as const;
export const HEADSHOT_MULTIPLIER = 1.75;

// ── Shooting ────────────────────────────────────────────────────────────────────────────────
export const BULLET_SPEED = 70;
export const BULLET_DAMAGE = 9;
export const BULLET_LIFETIME = 0.9;
export const PLAYER_FIRE_INTERVAL = 0.2;
/** Bots fire slower and less accurately than you, so a fair player can win. */
export const BOT_FIRE_INTERVAL = 0.36;
export const BOT_AIM_SPREAD = 0.07;
/** Where bullets leave the gun: ahead of the fighter, to the right, at chest height. */
export const MUZZLE = { forward: 0.85, right: 0.4, height: 1.2 } as const;

// ── Powers ──────────────────────────────────────────────────────────────────────────────────
export const DASH_DISTANCE = 10;
export const DASH_DURATION = 0.18;
export const WALL_HALF_LENGTH = 3;
export const WALL_HALF_THICKNESS = 0.45;
export const WALL_HEIGHT = 2.6;
/** How far in front of Nyra the wall rises. */
export const WALL_DISTANCE = 2.6;
export const WALL_LIFETIME = 6;
/** The wall rises out of the ground, and sinks back at the end (seconds). */
export const WALL_RISE_TIME = 0.15;
export const WALL_SINK_TIME = 0.3;
export const NOVA_RADIUS = 6.5;
export const NOVA_DAMAGE = 40;
/** At the edge of the ring the nova deals this share less than at its centre. */
export const NOVA_EDGE_FALLOFF = 0.4;
export const NOVA_KNOCKBACK = 3.5;

// ── Zone ────────────────────────────────────────────────────────────────────────────────────
/** The safe zone shrinks in phases: wait, then shrink to the next radius. */
export const ZONE_PHASES: readonly { wait: number; shrink: number; radius: number; dps: number }[] = [
  { wait: 12, shrink: 15, radius: 40, dps: 3 },
  { wait: 10, shrink: 12, radius: 24, dps: 5 },
  { wait: 8, shrink: 10, radius: 12, dps: 8 },
  { wait: 8, shrink: 10, radius: 0, dps: 14 }, // closes fully, so every match ends
];
export const ZONE_START_RADIUS = 58;
/** The next circle's centre is placed within this share of the room it has. */
export const ZONE_SHIFT = 0.8;

// ── Bots ────────────────────────────────────────────────────────────────────────────────────
export const BOT = {
  /** How far a bot can spot an enemy. */
  sight: 25,
  /** Enemies this close are hunted even when hidden behind cover. */
  hearing: 14,
  /** Bots shoot only at targets nearer than this. */
  fireRange: 38,
  /** Seconds between target choices. */
  thinkInterval: 0.3,
  /** Pause after spotting someone before shooting, in seconds. */
  reaction: { min: 0.35, max: 0.8 },
  /** Seconds between strafe direction changes. */
  strafeSwitch: { min: 0.8, max: 2.2 },
  strafeWeight: 0.8,
  /** Preferred fighting distance, and when to back off. */
  keepDistance: 15,
  backOffDistance: 7,
  /** Vex rushes in for Ember Nova when the power is nearly ready and the target is close. */
  rushDistance: 4,
  rushStartDistance: 12,
  rushCooldownBelow: 1,
  /** Height bots aim at on the target, and how much of the spread applies vertically. */
  aimHeight: 1.1,
  aimVerticalSpread: 0.5,
  /** Nyra raises a wall when hurt below this share of health and the target is far enough. */
  wallBelowHealth: 0.85,
  wallMinDistance: 6,
  /** Kael dashes away when hurt below this share and the threat is near. */
  escapeBelowHealth: 0.4,
  escapeDistance: 18,
  /** Kael sometimes dashes in to close a long gap. */
  closeGapDistance: 20,
  closeGapChance: 0.01,
  /** The zone takes over near its edge: run for the middle. */
  zoneMargin: 4,
  zoneRunWeight: 1.5,
  /** Wander targets are picked within this share of the zone radius. */
  wanderShare: 0.6,
  wanderMinRadius: 2,
  wanderArrive: 2,
  /** Considered stuck after this many seconds of barely moving. */
  stuckAfter: 1,
  sidestepAfter: 0.6,
  stuckMoveShare: 0.2,
  /** Eye height used for line-of-sight checks. */
  eyeHeight: 1.4,
  /** While wandering, look this far ahead along the path. */
  wanderLookAhead: 10,
  /** Vex triggers Ember Nova when the target is this far inside its edge. */
  novaMargin: 0.5,
  /** Only counts as stuck while asking to move at least this hard (0 to 1). */
  stuckMinInput: 0.5,
} as const;

// ── Camera and controls (browser only) ──────────────────────────────────────────────────────
export const CAMERA = {
  fov: 70,
  near: 0.1,
  far: 400,
  /** Over the right shoulder: pivot height and offset, and distance behind. */
  pivotHeight: 1.7,
  shoulderOffset: 0.9,
  distance: 5.5,
  minHeight: 0.4,
  startPitch: 0.12,
  minPitch: -0.6,
  maxPitch: 0.9,
  mouseSensitivity: 0.0025,
  /** How fast the demo camera turns to follow the bot (share per frame). */
  demoFollow: 0.08,
  /** Aim at this distance when the crosshair points at the sky. */
  aimFallbackDistance: 80,
} as const;

/** Demo mode limits: `&speed=` steps per frame and `&skip=` seconds. */
export const DEMO_MAX_SPEED = 50;
export const DEMO_MAX_SKIP = 240;

// ── Graphics quality presets (browser only, docs/02-art-direction.md) ───────────────────────
export const QUALITY = {
  low: { label: "Low", maxPixelRatio: 1, renderScale: 0.75, antialias: false, shadowMapSize: 0, trees: 40 },
  medium: { label: "Medium", maxPixelRatio: 1.5, renderScale: 1, antialias: true, shadowMapSize: 1024, trees: 90 },
  high: { label: "High", maxPixelRatio: 2, renderScale: 1, antialias: true, shadowMapSize: 2048, trees: 140 },
} as const;

// ---------------------------------------------------------------------------------------------
// Human body (view only). The model has no skeleton, so the game builds one when it loads.
// Joint positions were measured on the T-posed mesh: metres, feet at y = 0, facing +z, the
// character's left side towards +x (right-side joints are the mirror image).
// ---------------------------------------------------------------------------------------------

export type Point3 = readonly [number, number, number];

export const BODY_RIG = {
  hips: [0, 0.95, -0.02],
  spine: [0, 1.15, -0.01],
  chest: [0, 1.35, 0],
  neck: [0, 1.58, -0.02],
  head: [0, 1.68, 0],
  headTop: [0, 1.9, 0],
  shoulder: [0.17, 1.52, -0.05],
  elbow: [0.44, 1.52, -0.05],
  wrist: [0.68, 1.52, -0.05],
  fingertip: [0.9, 1.52, -0.05],
  hip: [0.11, 0.9, -0.02],
  knee: [0.23, 0.5, -0.04],
  ankle: [0.33, 0.1, -0.05],
  toe: [0.38, 0, 0.1],
} as const satisfies Record<string, Point3>;

/** Where each body part's skin starts, so an arm vertex can't be pulled by a leg bone. */
export const BODY_REGIONS = {
  /** Below this height a vertex belongs to a leg (or blends with the hips up to `legBlendTop`). */
  legTop: 0.88,
  legBlendTop: 1.0,
  /** Further out than this and above `armBottom`: an arm. Between it and `shoulderInner`: shoulder. */
  armInner: 0.21,
  shoulderInner: 0.12,
  armBottom: 1.38,
  /** Above this, near the middle: neck and head. */
  headBottom: 1.6,
} as const;

/** How sharply skin weights fall off with distance from a bone (higher = stiffer joints). */
export const SKIN_FALLOFF = 4;

/**
 * Directions the arms point while holding the rifle, in the body's space (+z forward, +x the
 * character's left). The right hand holds the grip, the left supports the barrel.
 */
export const RIFLE_POSE = {
  rightUpperArm: [-0.25, -0.85, 0.45],
  rightForearm: [0.25, 0.15, 1],
  leftUpperArm: [0.15, -0.7, 0.7],
  leftForearm: [-0.55, 0.05, 1],
  /** The gun's centre, from the right hand, in body space. */
  gunFromHand: [0.04, 0.03, 0.25],
} as const satisfies Record<string, Point3>;

/** The run cycle, played from how far the fighter actually moved. */
export const RUN_CYCLE = {
  /** Metres covered by one full cycle (two steps). */
  strideLength: 2.2,
  /** Leg swing forward and back at full speed (radians). */
  legSwing: 0.65,
  kneeBend: 1.1,
  /** How far the hips dip at each step (metres). */
  hipBob: 0.05,
  /** Shoulders twist against the legs (radians). */
  torsoTwist: 0.12,
  /** How fast the cycle fades in and out when starting and stopping (per second). */
  blendRate: 8,
  /** Feet apart when standing, as a sideways tilt of each leg (radians). */
  stance: 0.06,
  /** Breathing while idle: chest rise (radians) and breaths per second. */
  breath: 0.025,
  breathRate: 0.35,
} as const;

/**
 * The suit colour of fighters who don't have their own model yet. Pixels whose hue is near
 * `fromHue` (Kael's teal) are shifted to the fighter's colour; skin and hair are left alone.
 */
export const SUIT_RECOLOUR = { fromHue: 175, hueWidth: 40, minSaturation: 0.18 } as const;
