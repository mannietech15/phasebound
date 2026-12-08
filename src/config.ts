/** Every tuning number in one place, so balancing the game never means hunting through code. */

// ── Simulation clock ────────────────────────────────────────────────────────────────────────
/** The rules always advance in steps of exactly this many seconds (60 Hz). */
export const SIM_STEP = 1 / 60;
/** Longest real frame we catch up on; a hidden tab coming back doesn't run minutes of game. */
export const MAX_FRAME_TIME = 0.25;

// ── Island and match ────────────────────────────────────────────────────────────────────────
/** Fighters in a match: you and the bots (docs/06-decisions.md, D3). */
export const FIGHTER_COUNT = 20;
export const BOT_COUNT = FIGHTER_COUNT - 1;

export const ISLAND = {
  /** The simulated ground: a square this wide (metres), centred on the island. */
  groundSize: 960,
  /** Grid cells along each side: 2.5 m apart. */
  groundCells: 384,
  /** The sea's surface. */
  waterLevel: 0,
  /** How deep the sea floor drops away from the coast. */
  seaDepth: 9,
  /** From the beach to deep water (metres). */
  shelf: 46,
  /** Fighters may wade in water up to this deep; an invisible wall stands where it gets deeper. */
  wadeDepth: 0.8,
  edgeWallHeight: 10,
  edgeSegments: 200,
  /** Land rises from the beach to full hills over this distance inland (metres). */
  inlandRise: 90,
  /** A town stands on flat ground that blends back into the land over this distance. */
  townBlend: 30,
  /** Towns never sit lower than this above the sea. */
  townMinHeight: 1.4,
  /** Streets: block size (lot plus street) and street width, metres. */
  blockSize: 34,
  streetWidth: 11,
  /** Space kept clear around each building. */
  buildingGap: 4,
  /** Spawns: at least this far apart (relaxed if the island can't fit everyone). */
  spawnGap: 45,
  /** Fighters who fall this far below the sea's surface are out (a safety net). */
  fallOut: 30,
} as const;

/**
 * Buildings: every piece in metres. Doors and stair lanes are 2.4 m wide: the bots' navigation
 * mesh shrinks every edge by a fighter's radius, and narrower ones close up.
 */
export const BUILDING = {
  wallThickness: 0.3,
  slabThickness: 0.3,
  doorWidth: 2.4,
  doorHeight: 2.7,
  windowWidth: 1.4,
  windowSill: 1.05,
  windowTop: 2.5,
  windowSpacing: 4.2,
  /** Stairs: each flight is a ramp in one of two lanes along the back wall, switching back. */
  stairWidth: 2.4,
  stairRun: 6.2,
  stairLanding: 1.7,
  stairThickness: 0.25,
  /** The low wall round a flat roof. */
  parapet: 1.1,
  /** Pitched roofs rise at this angle (radians). */
  roofPitch: 0.5,
  /** A table or counter on each floor, as cover indoors. */
  furniture: { length: 2.2, depth: 0.9, height: 1.05 },
} as const;

/** Loose cover scattered across the island. */
export const COVER = {
  /** Crates come in a few colours (view only). */
  crateVariants: 3,
  crateSize: [0.9, 1.7],
  crateHeight: [1.6, 2.8],
  wallLength: [3, 6],
  wallHeight: [1.6, 2.6],
  car: { length: 4.4, width: 1.9, height: 1.5 },
  container: { length: 6.1, width: 2.45, height: 2.6 },
} as const;
/**
 * Drivable cars (docs/07-match-flow.md#4--battle). Every island turns some of its parked cars
 * into cars you can drive; the rest stay as cover. Sizes in metres, speeds in m/s.
 */
export const VEHICLE = {
  /** About this many drivable cars per island, picked from its parked cars. */
  perIsland: 12,
  /** The car's footprint and its solid body: from `clearance` above the ground to `bodyTop`. */
  length: 4.5,
  width: 2.0,
  clearance: 0.32,
  bodyTop: 1.05,
  /** Distance between the front and rear axles: sets how tightly the car turns. */
  wheelbase: 2.75,
  /** Top speed forwards and in reverse, and how quickly it gets there or stops. */
  maxSpeed: 27,
  reverseSpeed: 9,
  acceleration: 11,
  braking: 24,
  /** Slowing down with no throttle (rolling and air drag together, m/s per second). */
  coastDrag: 3.5,
  /** Most the front wheels turn (radians), and the speed at which that halves (stability at speed). */
  maxSteer: 0.6,
  steerHalfSpeed: 16,
  /** How fast the wheels turn towards where you steer (radians per second). */
  steerRate: 3.2,
  /** Asking to go more than this far round (radians) from where the car points means reverse. */
  reverseAngle: 2.1,
  /** Steepest ground it climbs (metres up per metre along). It never drives into the sea. */
  maxClimb: 0.75,
  /** Pitch and roll ease towards the ground's slope at this rate (per second). */
  tiltRate: 8,
  /** Running into something: the share of the speed kept, bouncing back. */
  crashBounce: -0.2,
  /** Get in within this distance of the car's side (from its outline). */
  enterReach: 2.2,
  /** Getting out: how far beside the car the fighter is put down. */
  exitGap: 1.1,
  /** The driver's feet sit this far above the ground (below the body top: only the head shows). */
  seatHeight: -0.4,
  /** The seat, from the car's middle: to the left of the heading, and forwards. */
  seatSide: 0.42,
  seatForward: -0.25,
  /** Hitting a fighter: above this speed it hurts, damage per m/s of speed, and the throw. */
  hitSpeed: 6,
  hitDamagePerSpeed: 3.2,
  hitThrow: 3.5,
  /** One fighter can't be hit again by the same car for this long (s). */
  hitCooldown: 0.8,
  /** The share of its speed a car keeps after hitting a fighter. */
  hitSlowdown: 0.8,
  /** Stick pushes shorter than this (0 to 1) are ignored: the car coasts. */
  deadZone: 0.1,
  /** Wheel radius (for the wheels' spin in the view). */
  wheelRadius: 0.38,
  /** Paint variants (view): the body colour picks from VEHICLE_PAINT. */
  variants: 4,
} as const;

/** Car paint, by variant (view only): the body, and the livery's stripes, hoops and calipers. */
export const VEHICLE_PAINT = [
  { body: 0x141017, trim: 0xe0243a }, // gloss black, PhaseBound red
  { body: 0xb3121f, trim: 0x141017 }, // crimson, black
  { body: 0xe7e2e4, trim: 0xe0243a }, // pearl, red
  { body: 0x343a44, trim: 0xff3b50 }, // gunmetal, hot red
] as const;

/** The car model's shape and finish (view only; see view/vehicle-model.ts). */
export const VEHICLE_LOOK = {
  /** Wheel hubs from the middle, sideways (the tyres' outer faces sit flush with the body). */
  track: 0.85,
  tyreWidth: 0.3,
  rimRadius: 0.27,
  /** Space between a tyre and its wheel arch. */
  archGap: 0.07,
  /** How much the sides lean in towards the top (a share of the width). */
  tumblehome: 0.2,
  /** Light colours: the tail bar, and the strip and pool of light underneath. */
  tail: 0xff1830,
  underglow: 0xff2a44,
  /** How bright the pool of light under the car is (0 to 1). */
  poolOpacity: 0.5,
  /** Paint: metalness, roughness, and the clear coat's strength. */
  metalness: 0.45,
  roughness: 0.32,
  clearcoat: 0.8,
  /** The canopy's smoked glass: how see-through it is (the driver shows as a silhouette). */
  glassOpacity: 0.78,
} as const;

// ── Fighter body ────────────────────────────────────────────────────────────────────────────
export const FIGHTER_RADIUS = 0.6;
export const FIGHTER_HEIGHT = 1.9;
/** Gravity on fighters, stronger than Earth's so falls don't float (docs/03). */
export const GRAVITY = 22;
/** Jump apex in metres (docs/03). The take-off speed follows from it and GRAVITY. */
export const JUMP_HEIGHT = 1.1;
export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
/** A jump still works this long after walking off an edge ("coyote time"), in seconds. */
export const JUMP_COYOTE_TIME = 0.1;
/** A jump pressed this long before landing still happens on landing, in seconds. */
export const JUMP_BUFFER_TIME = 0.1;
/** Gap the physics keeps between a fighter and walls, so it never sticks inside them. */
export const CONTROLLER_SKIN = 0.02;
/** Keeps fighters glued to the ground walking down slopes and stairs (metres it may drop). */
export const SNAP_TO_GROUND = 0.45;
export const MAX_SLOPE_DEGREES = 45;
/** An island's boxes are grouped into one physics shape per square this wide (metres). */
export const PHYSICS_CELL = 96;
/**
 * The fast path for walking on open ground: when no box is within this margin of a grounded
 * fighter's move, the physics follows the ground's triangles directly instead of sweeping the
 * capsule (the full sweep costs many times more, and open ground is most of an island).
 */
export const OPEN_GROUND_MARGIN = 0.6;
/** Grid cell (metres) of the lookup that finds boxes near a fighter. */
export const BOX_GRID_CELL = 8;
/** Ground cells entirely deeper than this aren't given to the physics: nobody can reach them. */
export const PHYSICS_GROUND_SKIP_BELOW = -3;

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
// Each gun's damage, fire rate, spread and range live in src/weapons.ts.
/** Bots fire slower and less accurately than you, so a fair player can win. */
export const BOT_FIRE_SLOWDOWN = 1.8;
export const BOT_AIM_SPREAD = 0.07;
/** Where bullets leave the gun: ahead of the fighter, to the right, at chest height. */
export const MUZZLE = { forward: 0.85, right: 0.4, height: 1.2 } as const;

// ── Powers ──────────────────────────────────────────────────────────────────────────────────
/**
 * Mira's Tidemend: health restored, spread evenly over the duration (seconds). Taking damage
 * stops it, so it's for after a fight, not a way to win one standing still.
 */
export const HEAL_AMOUNT = 16;
export const HEAL_DURATION = 3;
export const DASH_DISTANCE = 10;
export const DASH_DURATION = 0.18;
export const WALL_HALF_LENGTH = 3;
export const WALL_HALF_THICKNESS = 0.45;
export const WALL_HEIGHT = 2.6;
/** How far in front of Nyra the wall rises. */
export const WALL_DISTANCE = 2.6;
/** Share of FIGHTER_RADIUS used to test that a spot is clear, so touching a wall still counts as clear. */
export const CLEAR_CHECK_SHRINK = 0.9;
export const WALL_LIFETIME = 6;
/** The wall starts this far below Nyra's feet, so it meets sloping ground without a gap. */
export const WALL_SINK_DEPTH = 0.6;
/** The wall rises out of the ground, and sinks back at the end (seconds). */
export const WALL_RISE_TIME = 0.15;
export const WALL_SINK_TIME = 0.3;
export const NOVA_RADIUS = 6.5;
export const NOVA_DAMAGE = 34;
/** At the edge of the ring the nova deals this share less than at its centre. */
export const NOVA_EDGE_FALLOFF = 0.4;
export const NOVA_KNOCKBACK = 3.5;

// ── Zone ────────────────────────────────────────────────────────────────────────────────────
/**
 * The safe zone shrinks in phases: wait, then shrink to the next radius, given as a share of
 * the island's starting circle so the same plan fits any island.
 */
export const ZONE_PHASES: readonly { wait: number; shrink: number; share: number; dps: number }[] = [
  { wait: 45, shrink: 40, share: 0.62, dps: 2 },
  { wait: 35, shrink: 35, share: 0.38, dps: 3 },
  { wait: 30, shrink: 30, share: 0.22, dps: 5 },
  { wait: 25, shrink: 25, share: 0.11, dps: 8 },
  { wait: 20, shrink: 20, share: 0.045, dps: 12 },
  { wait: 15, shrink: 20, share: 0, dps: 18 }, // closes fully, so every match ends
];
/** The next circle's centre is placed within this share of the room it has. */
export const ZONE_SHIFT = 0.8;
/** Tries at finding a zone centre on land before accepting one over water. */
export const ZONE_CENTRE_TRIES = 24;

// ── Bots ────────────────────────────────────────────────────────────────────────────────────
export const BOT = {
  /** How far a bot can spot an enemy. */
  sight: 40,
  /** Enemies this close are hunted even when hidden behind cover. */
  hearing: 14,
  /** Seconds between target choices. */
  thinkInterval: 0.3,
  /** Pause after spotting someone before shooting, in seconds. */
  reaction: { min: 0.35, max: 0.8 },
  /** Seconds between strafe direction changes. */
  strafeSwitch: { min: 0.8, max: 2.2 },
  strafeWeight: 0.8,
  /** Preferred fighting distance as a share of the gun's engage range, and when to back off. */
  keepShare: 0.38,
  backOffDistance: 7,
  /** Vex rushes in for Ember Nova when the power is nearly ready and the target is close. */
  rushDistance: 4,
  rushStartDistance: 12,
  rushCooldownBelow: 1,
  /** Height bots aim at on the target, and how much of the spread applies vertically. */
  aimHeight: 1.1,
  /** A driver's body is behind the car's doors: bots aim at the head (HITBOX 1.5 to 1.9) instead. */
  driverAimHeight: 1.7,
  aimVerticalSpread: 0.5,
  /** Nyra raises a wall when hurt below this share of health and the target is far enough. */
  wallBelowHealth: 0.85,
  /** Mira heals once she has lost this share of her health. */
  healBelowHealth: 0.6,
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
  /**
   * Cars: a bot more than `driveFrom` metres from the zone's middle, with no enemy in sight,
   * takes a free car within `carSearch` metres and drives in early, as a player would. It gets
   * out `driveTo` metres from the middle (or `carExitInside` metres inside a smaller zone's
   * edge), or when the car has been stuck (slower than `carStuckSpeed` m/s for `carStuckAfter` s).
   */
  driveFrom: 150,
  driveTo: 60,
  carSearch: 45,
  carExitInside: 15,
  carStuckSpeed: 1.5,
  carStuckAfter: 1.2,
  /** Share of wander goals that are a building's upper floor or roof (with a navigation mesh). */
  climbChance: 0.3,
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
  /** In the drop: share of bots that aim for a town, and the distance (m) at which they ease off steering. */
  townLandingChance: 0.75,
  landingEase: 25,
} as const;

// ── Bot navigation (docs/06-decisions.md, D6) ───────────────────────────────────────────────
/**
 * The navigation mesh: the walkable surface the bots plan paths over, built ahead of time by
 * `npm run build-navmesh`. Cells of 0.2 m: at 0.3 m, stairs in buildings standing at odd
 * angles rasterised too roughly and some flights lost their connection (measured).
 */
export const NAVMESH = {
  cellSize: 0.2,
  cellHeight: 0.2,
  tileSize: 96,
  /** Slopes steeper than this aren't walked (the physics allows MAX_SLOPE_DEGREES). */
  maxSlope: 40,
  /** Highest step a bot walks up without jumping (metres). */
  maxClimb: 0.4,
  maxSimplificationError: 1.3,
  detailSampleDist: 6,
  detailSampleMaxError: 1,
  /** Ground cells entirely deeper than this under the sea aren't handed to the builder. */
  skipBelow: -2.5,
} as const;

export const NAV = {
  /** How far from a point (metres, each way) to look for the navigation mesh. */
  searchX: 3,
  searchY: 6,
  maxPathPolys: 2048,
  maxPathPoints: 512,
  /** A path corner counts as reached this close (flat distance) and within this height. */
  cornerReach: 0.9,
  cornerHeight: 2.2,
  /** Plan a new path this often while following one (seconds). */
  repathEvery: 2.5,
  /** While chasing a moving target, re-plan this often. */
  chaseRepathEvery: 0.8,
} as const;

// ── The flight and the drop (docs/07-match-flow.md) ──────────────────────────────────────────
export const DROP = {
  /** The dropship flies this high (m) and this fast (m/s). */
  altitude: 260,
  shipSpeed: 35,
  /**
   * The route: the ship comes in over the sea this far beyond the coast, and flies across the
   * whole island through a point within `routeReach` × the island's radius of the middle.
   */
  entryMargin: 80,
  routeReach: 0.35,
  /** The doors open this many seconds after the match starts; from then on, jump any time. */
  doorsOpenAfter: 3,
  /**
   * Anyone still aboard is dropped when the ship has gone this share of the way from the
   * route's middle to the far coast, so nobody is carried out to sea.
   */
  lastCall: 0.7,
  /** Fighters leave from spots spread along the hull (m), and a little to each side. */
  hullSpread: 50,
  sideSpread: 6,
  /** Diving: top fall speed (m/s), top steering speed and how quickly steering builds (m/s²). */
  diveFallSpeed: 42,
  diveSteerSpeed: 18,
  diveSteerAccel: 14,
  /** Under the canopy: fall speed, steering speed, and how long the canopy takes to open (s). */
  chuteFallSpeed: 6.5,
  chuteSteerSpeed: 11,
  chuteSteerAccel: 8,
  chuteOpenTime: 0.7,
  /** The parachute opens by itself this high above whatever is below (ground or roof). */
  autoOpenHeight: 75,
  /** A fall stopped this long (s) on something too steep to stand on counts as landing. */
  landStall: 0.25,
  /** Nobody can steer closer than this to the edge wall while in the air. */
  edgeMargin: 25,
  /** Bots choose a landing spot within this distance of the route, and jump this far before it. */
  botLandingReach: 160,
  botJumpLead: 25,
  /** Share of bots that open their parachute early, and the height range they do it at. */
  botEarlyChute: 0.3,
  botEarlyHeight: { min: 110, max: 190 },
} as const;

// ── Camera and controls (browser only) ──────────────────────────────────────────────────────
export const CAMERA = {
  fov: 70,
  near: 0.1,
  far: 1800,
  /** Over the right shoulder: pivot height and offset, and distance behind. */
  pivotHeight: 1.7,
  shoulderOffset: 0.9,
  distance: 5.5,
  /** When a wall is behind you the camera moves in, keeping this gap, but no nearer than this. */
  wallGap: 0.3,
  minDistance: 1.2,
  startPitch: 0.12,
  minPitch: -0.6,
  maxPitch: 0.9,
  mouseSensitivity: 0.0025,
  /** How fast the demo camera turns to follow the bot (share per frame). */
  demoFollow: 0.08,
  /** Aim at this distance when the crosshair points at the sky. */
  aimFallbackDistance: 80,
} as const;

/** The chase camera while you drive (view only). */
export const VEHICLE_VIEW = {
  /** Distance behind and height of the point the camera looks over. */
  distance: 8,
  pivotHeight: 1.9,
  /** Looking down over the car when you get in (radians; negative is down). */
  pitch: -0.16,
  /** A wider lens at top speed, to feel it. */
  fastFov: 80,
  /** How quickly the camera swings round behind the car (per second), once you stop looking around. */
  follow: 2.5,
  /** Seconds after you last moved the camera before it swings back behind the car. */
  lookHold: 1.2,
  /** The car's own length, which the wall check starts behind. */
  wallStart: 3,
} as const;

/** Cameras and effects for the flight and the drop (view only). */
export const DROP_VIEW = {
  /** Riding the dropship: the camera is above and behind it, looking down over the island. */
  shipDistance: 82,
  shipPitch: -0.6,
  /** Behind the diver, and further back under the parachute so the canopy fits in view. */
  diveDistance: 8.5,
  chuteDistance: 13,
  chutePivot: 3,
  /** Looking down is allowed further in the air, and the camera tips down when you jump. */
  minPitch: -1.35,
  jumpPitch: -0.8,
  /** A wider lens while diving makes the speed felt. */
  diveFov: 84,
  /** How fast the camera eases between ship, dive, canopy and ground (per second). */
  blendRate: 2.5,
  /** The ship flies on after the jump; stop drawing it after this long (s). */
  shipLinger: 40,
  /**
   * The island's fog thins at altitude so the island shows from the sky: the share left at
   * `clearAbove`. Fog grows with the square of distance, so this barely touches the island
   * 300 m below but must still hide the sea's edge at the camera's far limit (1800 m) on the
   * least foggy island (density 0.0017): 0.65 does.
   */
  highFog: 0.65,
  clearAbove: 200,
  fullFogBelow: 50,
  /** How much of the zone wall fades away seen from high up. */
  zoneHighFade: 0.85,
  /** Wind streaks rushing past a diver: faint, short, and never right in front of the lens. */
  streaks: 40,
  streakRadius: 7,
  streakNearest: 2.5,
  streakLength: 1.6,
  streakOpacity: 0.14,
} as const;

/** The dropship, the Cindral (view only): a seed-pod hull with three floating rings. */
export const DROPSHIP = {
  length: 70,
  radius: 7.5,
  /** Height over width of the hull's cross-section: a little flattened. */
  squash: 0.78,
  hull: 0x2b272b,
  seam: 0xff3326,
  /** Distance of each ring from the middle (towards the tail, m) and its turn speed (rad/s). */
  rings: [
    { at: -6, spin: 0.5 },
    { at: -17, spin: -0.7 },
    { at: -27, spin: 0.9 },
  ],
  ringGap: 3.2,
  /** The rings glow harder in the moments after the doors open (seconds of thrust). */
  thrustTime: 4,
} as const;

/** The cloud layer (view only). Counts per quality preset are in QUALITY. */
export const CLOUDS = {
  /** Cloud bases and tops (m). The dropship flies at DROP.altitude, through them. */
  low: 175,
  high: 330,
  /** Clouds cover a square this many island radii across from the middle. */
  spread: 1.7,
  /** Share of the cloud banks placed along the flight path, so the ship flies through them. */
  onRoute: 0.3,
  /** Puffs per bank, and a puff's size range (m). */
  puffs: [5, 10],
  size: [50, 130],
  /** A puff fades out as the camera comes within this distance, so you fly through softly. */
  fadeNear: 45,
  /** Self-shadowing in the texture: higher is darker undersides. */
  shadow: 2.6,
  textureSize: 256,
} as const;

/**
 * Lock-on aim assist for the player (browser only, src/input/aim-assist.ts). An enemy locks
 * when the crosshair passes within BOTH the angle (radians) and the distance (metres) of their
 * chest or head, inside the gun's range and in plain sight. Thumbs get a wider cone than a mouse.
 */
export const AIM_ASSIST = {
  mouseAngle: 0.05,
  mouseMiss: 1.1,
  touchAngle: 0.1,
  touchMiss: 1.9,
  /** A locked target stays locked inside a cone this much wider, so it doesn't flicker. */
  keepScale: 1.6,
  /** Where on a fighter the shot goes (above their feet), and the player's eye for sight checks. */
  chestHeight: 1.15,
  headHeight: 1.62,
  eyeHeight: 1.5,
  /** How fast the camera eases onto a locked target (share of the gap per second). */
  mouseFiringPull: 2.5,
  touchPull: 3,
  touchFiringPull: 7,
} as const;

/** Phone and tablet controls (browser only). Sizes in CSS pixels. */
export const TOUCH = {
  /** How far the joystick knob can travel from its centre. */
  stickRadius: 58,
  /** Below this share of the radius the stick counts as centred. */
  stickDeadZone: 0.12,
  /** Camera turn per pixel dragged (radians), before the player's sensitivity setting. */
  lookSensitivity: 0.0058,
  /** Auto-fire shoots when the crosshair is on (or locked onto) an enemy this close (metres). */
  autoFireRange: 45,
  /** Vibration (milliseconds) when you're hit and when you take someone out. */
  hurtBuzz: 25,
  killBuzz: [30, 40, 60],
} as const;

/** Demo mode limits: `&speed=` steps per frame and `&skip=` seconds. */
export const DEMO_MAX_SPEED = 50;
export const DEMO_MAX_SKIP = 240;

// ── Graphics quality presets (browser only, docs/02-art-direction.md) ───────────────────────
/**
 * `terrainStride` 1 draws every ground sample (2.5 m apart), 2 every other one. `shadowArea`
 * is the half-width of the sun's shadow box, which follows the camera.
 */
export const QUALITY = {
  low: {
    label: "Low", maxPixelRatio: 1, renderScale: 0.75, antialias: false, shadowMapSize: 0, shadowArea: 0,
    trees: 900, grass: 0, rocks: 160, terrainStride: 2, weather: 600, buildingShadows: false, clouds: 90,
  },
  medium: {
    label: "Medium", maxPixelRatio: 1.5, renderScale: 1, antialias: true, shadowMapSize: 2048, shadowArea: 70,
    trees: 1800, grass: 12000, rocks: 320, terrainStride: 1, weather: 1500, buildingShadows: true, clouds: 190,
  },
  high: {
    label: "High", maxPixelRatio: 2, renderScale: 1, antialias: true, shadowMapSize: 4096, shadowArea: 110,
    trees: 3800, grass: 30000, rocks: 520, terrainStride: 1, weather: 3000, buildingShadows: true, clouds: 280,
  },
} as const;

// ---------------------------------------------------------------------------------------------
// What grows on the islands, the sky and the weather (view only: the rules never see any of it).
// Each island's colours and light live in src/maps.ts.
// ---------------------------------------------------------------------------------------------

export const SCENERY = {
  /** Trees only grow below this height and on gentle enough slopes (0 flat, 1 vertical). */
  treeLine: 85,
  treeMaxSlope: 0.45,
  /** Leaf colours are multiplied by this (the vertex colours darken them). */
  leafBrightness: 1.35,
  /** Grass is planted in a circle around the camera and re-planted after moving this far. */
  grassRadius: 45,
  grassReplant: 15,
  grassMaxSlope: 0.4,
  /** No grass within this distance of cover. */
  grassCoverGap: 0.6,
  grassHeight: 0.28,
  /** Wind on grass: sway (metres at the tip) and speed. */
  windSway: 0.08,
  windSpeed: 1.6,
  /** Roads are laid as ribbons sampled this often (metres), lifted this far above the ground. */
  roadStep: 3,
  roadLift: 0.06,
  /** Town paving sits this far above the ground so it never flickers into it. */
  pavingLift: 0.03,
  /** How many metres one copy of the paving texture covers. */
  pavingTile: 6,
  /** Ripple drift on water (texture repeats per second) and ripple tile size (metres). */
  waterFlow: 0.012,
  waterTile: 24,
  /** The sea reaches this far from the island's centre. */
  seaSize: 6000,
} as const;

/** Sky shader constants shared by every island (the per-island sky is in src/maps.ts). */
export const SKY_SHADER = { mieCoefficient: 0.004, mieDirectionalG: 0.82, sunDistance: 220 } as const;

/** Falling snow, ash or blowing dust: a box of particles that travels with the camera. */
export const WEATHER = {
  /** Half-width and height of the box (metres). */
  reach: 40,
  height: 30,
  snow: { colour: 0xffffff, size: 0.16, fall: 1.6, drift: 0.6, opacity: 0.9 },
  ash: { colour: 0x6b6460, size: 0.12, fall: 0.9, drift: 0.8, opacity: 0.8 },
  dust: { colour: 0xd8b98a, size: 0.1, fall: -0.1, drift: 5, opacity: 0.5 },
} as const;

/** The lobby's stage (browser only). Distances in metres. */
export const LOBBY = {
  /** How long the intro image shows before the lobby (seconds). */
  introSeconds: 3,
  /** The room: a deep wine-black, lighter than pure black so the stage reads as a space. */
  background: 0x1a0b10,
  fogNear: 12,
  fogFar: 44,
  floor: 0x241418,
  panel: 0x3a252b,
  /** The red light wall behind the panels. */
  backGlow: 0x8a1424,
  fov: 34,
  /** The camera, a little to the right so the info panel on the left doesn't cover anyone. */
  cameraX: -0.45,
  cameraHeight: 1.9,
  cameraDistance: 8.2,
  lookHeight: 1.15,
  /** On an upright phone: further back, aimed higher, so the fighter sits below the info panel. */
  portraitDistance: 10.5,
  portraitLookHeight: 1.85,
  /** The fighters stand round a turntable of this radius; the chosen one at the front. */
  ringRadius: 4.6,
  /** How quickly the turntable swings round (share per second). */
  turnSpeed: 5,
  platformRadius: 0.95,
  floorSize: 80,
  gridCell: 2,
  sparks: 260,
  sparkHeight: 7,
  /** Bloom only on what is brighter than the lit room: the red strips and glowing edges. */
  bloomStrength: 0.5,
  bloomRadius: 0.4,
  bloomThreshold: 0.9,
  /** Glow of the floor grid. */
  gridGlow: 0.35,
  /** Light: the soft environment, sky/ground fill, the warm key, the red rims, the stage spot. */
  environment: 0.55,
  ambient: 1.3,
  keyLight: 1.3,
  rimLight: 1.8,
  spotLight: 70,
  /** How far the front fighter turns (radians) to show the gun side-on in the Arsenal tab. */
  gunProfileTurn: 1.15,
  /** Island thumbnails, in pixels. */
  thumbnailSize: 112,
} as const;

/** The zone wall's height (metres): taller than every tower, so it is never hidden. */
export const ZONE_WALL_HEIGHT = 400;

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
  knuckles: [0.78, 1.52, -0.05],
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

/** Points on the rifle (its origin is the pistol grip, +z down the barrel), metres. */
export const RIFLE = {
  muzzle: [0, 0.07, 0.65],
  /** Where the right wrist sits when the hand holds the grip. */
  rightWrist: [-0.01, -0.03, -0.07],
  /** Where the left wrist sits when the hand cups the handguard from below. */
  leftWrist: [0.035, -0.04, 0.27],
} as const satisfies Record<string, Point3>;

/**
 * Every gun's muzzle and support-hand point, in the gun's own space (origin at the pistol grip,
 * +z down the barrel). The right hand always holds the grip, so `RIFLE.rightWrist` serves all.
 */
export const WEAPON_HOLD = {
  talon: { muzzle: RIFLE.muzzle, leftWrist: RIFLE.leftWrist },
  hornet: { muzzle: [0, 0.06, 0.4], leftWrist: [0.01, -0.1, 0.2] },
  breaker: { muzzle: [0, 0.075, 0.74], leftWrist: [0.03, -0.035, 0.38] },
  longwatch: { muzzle: [0, 0.07, 0.92], leftWrist: [0.035, -0.04, 0.33] },
  lynx: { muzzle: [0, 0.075, 0.19], leftWrist: [0.035, -0.075, 0.03] },
} as const satisfies Record<string, { muzzle: Point3; leftWrist: Point3 }>;

/**
 * How the rifle is held, in the body's space (+z forward, +x the character's left). The arms
 * aren't animated directly: the hands are placed on the rifle and the elbows worked out from
 * there (two-bone inverse kinematics), so the grip always looks right.
 */
export const RIFLE_HOLD = {
  /** The pistol grip when aiming level. */
  grip: [-0.13, 1.37, 0.3],
  /** The rifle turns around this point to aim up and down (about the right shoulder). */
  pivot: [-0.12, 1.45, 0],
  /** Upper body turned to the right, as shooters stand side-on, so the left hand reaches. */
  torsoTwist: -0.42,
  /** Most the rifle tilts up or down to follow the aim (radians). */
  maxPitch: 0.8,
  /** Share of the aim pitch taken by bending the spine; the rest is the arms and rifle. */
  spinePitch: 0.35,
  /** Which way each elbow points, from its shoulder. */
  rightElbowPole: [-0.7, -0.6, -0.2],
  leftElbowPole: [0.4, -0.9, 0],
  /** Finger curl around the grip and handguard (radians). */
  fingerCurl: 1.35,
  /**
   * Hand directions on the rifle, in the rifle's space: where the fingers point and where the
   * palm faces. Right: palm against the grip's side. Left: palm up under the handguard.
   */
  rightFingers: [0.1, -0.55, 1],
  rightPalm: [1, 0, 0],
  leftFingers: [-0.55, 0.1, 0.85],
  leftPalm: [0, 1, 0],
  /** How far a shot kicks the rifle back (metres) and how fast it settles (per second). */
  recoil: 0.06,
  recoilRecovery: 14,
} as const;

/**
 * The body in the air (view only). Directions are in the body's own space before the dive
 * tips it forward: +x is the fighter's left, +y up, +z forward. Angles in radians.
 */
export const SKY_POSE = {
  /** Diving belly to the ground: the body tips forward around the hips by `diveTilt`. */
  pivot: 1.0,
  diveTilt: 1.35,
  tiltRate: 4,
  dive: {
    upperArm: [0.8, 0.5, 0.15],
    foreArm: [0.1, 1, 0.25],
    palm: [0, 0, 1],
    thigh: -0.3,
    knee: 1.25,
    toes: 0.7,
    legSway: 0.05,
    arch: -0.25,
    look: -0.55,
    hair: 1.1,
    fingerCurl: 0.15,
  },
  chute: {
    upperArm: [0.3, 0.92, 0.12],
    foreArm: [0.05, 1, 0.1],
    palm: [-1, 0, 0.2],
    thigh: 0.18,
    knee: 0.35,
    toes: 0.45,
    legSway: 0.14,
    arch: 0.05,
    look: 0.15,
    hair: 0.5,
    fingerCurl: 1.4,
  },
  /** Wind on the limbs: a fast small flutter, and a slow sway of the legs. */
  flutter: 0.035,
  flutterRate: 11,
  swayRate: 1.4,
  /** Where the gun rides on the back, and its tilt. */
  slung: [0.02, 1.22, -0.19],
  slungTilt: [-Math.PI / 2, 0, 0.55],
} as const satisfies { dive: SkyLimbs; chute: SkyLimbs; slung: Point3; slungTilt: Point3 } & Record<string, unknown>;

/** Sitting at the wheel (view only): the same limb settings as the sky poses. */
export const DRIVE_POSE = {
  upperArm: [0.12, -0.45, 1],
  foreArm: [-0.25, 0.15, 1],
  palm: [-1, 0, 0],
  thigh: 1.45,
  knee: 1.35,
  toes: 0.35,
  legSway: 0,
  arch: -0.12,
  look: 0.05,
  hair: 0.35,
  fingerCurl: 1.4,
} as const satisfies SkyLimbs;

interface SkyLimbs {
  upperArm: Point3;
  foreArm: Point3;
  palm: Point3;
  thigh: number;
  knee: number;
  toes: number;
  legSway: number;
  arch: number;
  look: number;
  hair: number;
  fingerCurl: number;
}

/** The parachute: a ram-air wing of cells in red and black with glowing seams (view only). */
export const CANOPY = {
  /** Width across the arc, depth front to back, thickness (m). */
  span: 7.2,
  chord: 2.7,
  thickness: 0.32,
  cells: 9,
  /** How much the wing bends down at the tips (radians across the whole span). */
  arc: 1.3,
  /** Height of the middle of the wing above the feet, and how far forward it flies. */
  height: 6.2,
  forward: 0.35,
  /** Where the lines meet the harness, either side of the chest (mirrored for the right). */
  harness: [0.2, 1.45, 0],
  cloth: 0xb3141f,
  dark: 0x18131a,
} as const;

/** The run cycle, played from how far the fighter actually moved. */
export const RUN_CYCLE = {
  /**
   * Metres covered by one full cycle (two steps). Matched to `legSwing` so a planted foot moves
   * back about as fast as the ground passes under it (otherwise the feet slide).
   */
  strideLength: 3.2,
  /** Thigh swing forward and back at full speed (radians). */
  legSwing: 0.9,
  /** Knee bend at its deepest, while the leg swings forward (radians). */
  kneeBend: 1.6,
  /** The slight bend of the leg on the ground, which absorbs each landing (radians). */
  stanceBend: 0.2,
  /** Shifts the deepest knee bend early in the forward swing, as in a real stride (radians). */
  kneeLead: 0.5,
  /** Forward lean of the upper body at full speed (radians). */
  lean: 0.12,
  /** How far the hips dip at each step (metres). */
  hipBob: 0.06,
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
 * Jumping (radians). Rising: one knee driven up, the other leg trailing. Falling: both legs
 * reaching down for the ground. Landing: a dip through the knees that springs back.
 */
export const JUMP_POSE = {
  leadThigh: 1.0,
  leadKnee: 1.5,
  trailThigh: -0.35,
  trailKnee: 0.7,
  fallThigh: 0.35,
  fallKnee: 0.55,
  blendRate: 12,
  /** Landing dip: how far the hips drop (metres) and how long it lasts (seconds). */
  landDrop: 0.16,
  landTime: 0.28,
} as const;

/** Walking (slow) blends into running (full speed); these are the walk's gentler numbers. */
export const WALK_CYCLE = { legSwing: 0.45, kneeBend: 0.9, lean: 0.03, hipBob: 0.03 } as const;

/** Feet: toes drop as the leg swings through, and the foot rolls from heel to toe (radians). */
export const FOOT_ROLL = { swingToes: 0.5, push: 0.35 } as const;

/**
 * Mira's figure, made from the shared model until she has her own: narrower shoulders and
 * waist, wider hips, a bust, a little shorter, and long hair tied back.
 */
export const FEMALE_FIGURE = {
  height: 0.95,
  shoulders: 0.9,
  shoulderBand: [1.32, 1.62],
  waist: 0.84,
  waistBand: [1.0, 1.24],
  hips: 1.1,
  hipBand: [0.78, 1.0],
  bust: 0.05,
  bustHeight: 1.34,
  bustSpread: 0.09,
  hairColour: 0x2a1d27,
  ponytailLength: 0.5,
} as const;

/**
 * The suit colour of fighters who don't have their own model yet. Pixels whose hue is near
 * `fromHue` (Kael's teal) are shifted to the fighter's colour; skin and hair are left alone.
 */
export const SUIT_RECOLOUR = { fromHue: 175, hueWidth: 40, minSaturation: 0.18 } as const;

/** Particle and effect sizes (view only). */
export const EFFECTS = {
  /** Pool sizes: the oldest particle is reused when a pool is full. */
  glowParticles: 6000,
  smokeParticles: 2500,
  flashSize: 0.9,
  flashSizeFire: 1.4,
  flashLife: 0.06,
  sparkSpeed: 9,
  /**
   * Sparks at the muzzle fly out sideways, slowly and briefly: sparks flying forward at speed
   * looked like several bullets leaving the gun, when every shot is one bullet.
   */
  muzzleSparks: 3,
  muzzleSparksFire: 5,
  muzzleSparkSpeed: 2.2,
  /** Particles per second trailing each fireball. */
  fireballTrailRate: 160,
  fireballSize: 0.9,
  explosionFire: 150,
  explosionFlames: 60,
  explosionEmbers: 120,
  explosionSmoke: 45,
  scorchLife: 6,
  healRate: 60,
  /** Tracers: the glowing streak drawn behind each bullet (metres). */
  tracerLength: 3.2,
  tracerWidth: 0.05,
  tracerGlowWidth: 0.22,
} as const;
