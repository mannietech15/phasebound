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
