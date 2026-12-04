/** Every tuning number in one place, so balancing the game never means hunting through code. */
export const ARENA_HALF_SIZE = 60;
export const BOT_COUNT = 7;
export const FIGHTER_RADIUS = 0.6;
export const FIGHTER_HEIGHT = 1.9;

export const BULLET_SPEED = 70;
export const BULLET_DAMAGE = 9;
export const BULLET_LIFETIME = 0.9;
export const PLAYER_FIRE_INTERVAL = 0.2;
/** Bots fire slower and less accurately than you, so a fair player can win. */
export const BOT_FIRE_INTERVAL = 0.36;
export const BOT_AIM_SPREAD = 0.07;

export const DASH_DISTANCE = 10;
export const DASH_DURATION = 0.18;
export const WALL_HALF_LENGTH = 3;
export const WALL_LIFETIME = 6;
export const NOVA_RADIUS = 6.5;
export const NOVA_DAMAGE = 40;
export const NOVA_KNOCKBACK = 3.5;

/** The safe zone shrinks in phases: wait, then shrink to the next radius. */
export const ZONE_PHASES: readonly { wait: number; shrink: number; radius: number; dps: number }[] = [
  { wait: 12, shrink: 15, radius: 40, dps: 3 },
  { wait: 10, shrink: 12, radius: 24, dps: 5 },
  { wait: 8, shrink: 10, radius: 12, dps: 8 },
  { wait: 8, shrink: 10, radius: 0, dps: 14 }, // closes fully, so every match ends
];
export const ZONE_START_RADIUS = 58;
/** How far a bot can spot an enemy, and how far apart fighters start. */
export const BOT_SIGHT = 25;
export const SPAWN_RING = 48;
