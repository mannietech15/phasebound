import * as THREE from "three";
import { BotBrain } from "./bots/bot";
import { CHARACTERS, characterById, type CharacterDef, defaultLoadout, type Loadout, POWER_LIST } from "./characters";
import {
  AIM_ASSIST, CAMERA, DEMO_MAX_SKIP, DEMO_MAX_SPEED, DROP, DROP_VIEW, LOBBY, MAX_FRAME_TIME, QUALITY, SIM_STEP, TOUCH, VEHICLE, VEHICLE_VIEW,
} from "./config";
import { AimAssist, type Lock } from "./input/aim-assist";
import { Input, lockPointer } from "./input/input";
import { prefersTouch, TouchControls } from "./input/touch";
import { MAPS, type MapDef } from "./maps";
import type { Navigator } from "./nav/navigator";
import type { Fighter } from "./sim/fighter";
import { Game, type GameEvent } from "./sim/game";
import { islandFor } from "./sim/island";
import type { Physics } from "./sim/physics";
import { createRng } from "./sim/rng";
import { setUpInstall } from "./ui/install";
import { Hud, vehicleState } from "./ui/hud";
import { exclusive } from "./ui/exclusive";
import { Loader } from "./ui/loader";
import { Lobby } from "./ui/lobby";
import { DebugOverlay } from "./view/debug-overlay";
import { type BodyModel, loadBodyModel } from "./view/body-model";
import { GameView } from "./view/game-view";
import { LobbyView } from "./view/lobby-view";
import { chooseQuality, qualityNames, saveQuality } from "./view/quality";
import { weaponById } from "./weapons";

/**
 * `?demo=kael` starts a match straight away with a bot playing your fighter. It's an attract
 * mode, and it's also how the game is played automatically in tests and screenshots.
 * `&map=verge` picks the island, `&seed=5` repeats a match, `&skip=30` jumps ahead,
 * `&speed=4` plays faster, `&debug=1` shows performance numbers,
 * `&quality=low|medium|high` picks the graphics preset, `&touch=1` shows the phone controls,
 * `&gun=longwatch&power=heal` picks the demo fighter's loadout, `&drive=1` puts the demo
 * fighter at the wheel of the nearest car once they land.
 */
const params = new URLSearchParams(location.search);
const demoId = params.get("demo");
const demoMap = MAPS.find((m) => m.id === params.get("map")) ?? null;
const seedParam = Number(params.get("seed"));
/** Demo only: still waiting to put the fighter in a car (`&drive=1`). */
let demoDrive = false;
const speed = demoId ? Math.min(Math.max(Number(params.get("speed")) || 1, 1), DEMO_MAX_SPEED) : 1;
/** Phones and tablets get on-screen controls and start on the Low preset. */
const touchMode = prefersTouch(params);
document.body.classList.toggle("touch", touchMode);
const qualityName = chooseQuality(params, touchMode ? "low" : "medium");
const quality = QUALITY[qualityName];

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing #${id} in index.html`);
  return found;
}

const canvas = element("game", HTMLCanvasElement);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias });
renderer.shadowMap.enabled = quality.shadowMapSize > 0;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Film-like tone mapping keeps the bright sky and sunlit ground from washing out to white.
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
const input = new Input(canvas);
const hud = new Hud();
const touch = touchMode ? new TouchControls(element("touch", HTMLElement)) : null;
const raycaster = new THREE.Raycaster();
const debug = params.get("debug") === "1" ? new DebugOverlay(element("debug", HTMLElement), renderer, quality.label) : null;

let game: Game | null = null;
let view: GameView | null = null;
let lobby: Lobby | null = null;
let lobbyView: LobbyView | null = null;
let brains = new Map<Fighter, BotBrain>();
let cameraYaw = 0;
let cameraPitch: number = CAMERA.startPitch;
/** Real time not yet simulated. The rules always step by exactly SIM_STEP. */
let accumulator = 0;
/** Set once the physics engine has loaded (it's a separate download, see boot()). */
let createPhysics: (() => Physics) | null = null;
/** Loads an island's navigation mesh, once the navigation library has loaded. */
let loadNavigator: ((bytes: Uint8Array) => Navigator) | null = null;
const navigators = new Map<string, Navigator | null>();
/** Human body models by name. A fighter whose model is missing is drawn with simple shapes. */
const bodies = new Map<string, BodyModel>();
/** What the player last deployed with, for "Play again". */
let lastPick: { fighter: CharacterDef; map: MapDef; loadout: Loadout } | null = null;

// ── The intro screen, also used while loading ──────────────────────────────────────────────
const intro = element("intro", HTMLElement);
const loader = new Loader(element("loader", HTMLElement), element("loading-bar", HTMLElement),
  element("loading-percent", HTMLElement), element("loading-status", HTMLElement));

/** Shows the intro screen with the loading bar at `progress` (0 to 1). It only ever says "Loading". */
function showStatus(progress: number): void {
  intro.hidden = false;
  intro.classList.remove("leaving");
  loader.set(progress);
}

/** Fills the bar to 100%, then fades the intro screen out. */
function hideIntro(): void {
  void loader.finish().then(() => {
    intro.classList.add("leaving");
    setTimeout(() => {
      if (intro.classList.contains("leaving")) intro.hidden = true;
    }, 650);
  });
}

/** Lets the browser paint (the status text) before a long piece of work. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// ── Matches ─────────────────────────────────────────────────────────────────────────────────

/** The island's navigation mesh (built by `npm run build-navmesh`), or null without one. */
async function navigatorFor(map: MapDef): Promise<Navigator | null> {
  if (navigators.has(map.id)) return navigators.get(map.id) ?? null;
  let nav: Navigator | null = null;
  try {
    const response = await fetch(`assets/navmesh/${map.id}.bin`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (loadNavigator) nav = loadNavigator(new Uint8Array(await response.arrayBuffer()));
  } catch (error) {
    // The bots still play, walking straight at things; run `npm run build-navmesh` to fix.
    console.warn(`No navigation mesh for ${map.name}:`, error);
  }
  navigators.set(map.id, nav);
  return nav;
}

/** Builds and starts a match. One at a time: a second deploy while this one loads is ignored. */
const startMatch = exclusive(startMatchNow);

async function startMatchNow(fighter: CharacterDef, map: MapDef, loadout: Loadout): Promise<void> {
  if (!createPhysics) return;
  // Must run straight from the tap, before any waiting, or the browser refuses.
  if (touchMode && !demoId) void goFullscreenLandscape();
  lastPick = { fighter, map, loadout };
  lobby?.setBusy(true);
  hud.hideAll();
  showStatus(0.05);
  await nextPaint();
  const nav = await navigatorFor(map);
  showStatus(0.5);
  await nextPaint();

  view?.dispose();
  game?.dispose();
  view = null;
  const seed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 1e9);
  const current = new Game(fighter, seed, createPhysics(), islandFor(map), { loadout });
  game = current;
  const botRng = createRng(seed ^ 0x5eed);
  brains = new Map();
  for (const f of current.fighters) {
    if (!f.isPlayer || demoId) brains.set(f, new BotBrain(f, botRng, nav));
  }
  cameraYaw = current.player.yaw;
  cameraPitch = CAMERA.startPitch;
  cameraMode = null;
  aimAssist.reset();
  currentLock = null;
  demoDrive = demoId !== null && params.get("drive") === "1";
  accumulator = 0;
  buzzedKills = 0;
  // Demo only: `&skip=30` simulates the first 30 seconds instantly (for screenshots).
  const skip = demoId ? Math.min(Number(params.get("skip")) || 0, DEMO_MAX_SKIP) : 0;
  for (let t = 0; t < skip && !current.isOver; t += SIM_STEP) stepOnce(current);
  // Skipped past the jump: look down as a diver would.
  if (current.player.sky === "dive" || current.player.sky === "chute") cameraPitch = DROP_VIEW.jumpPitch;
  showStatus(0.8);
  await nextPaint();
  // Created after the skip, so the skipped seconds don't leave a pile of sparks and flashes.
  view = new GameView(current, quality, bodies, renderer);
  camera.fov = CAMERA.fov;
  camera.updateProjectionMatrix();
  cameraBlend = 1;
  view.setViewport(renderer.domElement.height, CAMERA.fov);
  renderer.toneMappingExposure = map.sky.exposure;
  const drawEvent = current.onEvent;
  current.onEvent = (event) => {
    drawEvent?.(event);
    buzz(current, event);
    followDrop(current, event);
  };
  lobby?.hide();
  hud.startMatch(current);
  touch?.setPower(current.player.power.kind);
  // In demo mode a bot plays; `&touch=1` still shows the controls, to look at them.
  touch?.show(!demoId || params.get("touch") === "1");
  document.body.classList.add("playing");
  hideIntro();
  input.active = true;
  if (!demoId && !touchMode) void lockPointer(canvas);
}

/** Full screen and sideways, as a phone game should be. Browsers that can't, simply don't. */
async function goFullscreenLandscape(): Promise<void> {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    const orientation: unknown = screen.orientation;
    if (typeof orientation === "object" && orientation !== null && "lock" in orientation && typeof orientation.lock === "function") {
      await orientation.lock.call(orientation, "landscape");
    }
  } catch {
    // iPhones have no fullscreen for pages; the "turn your phone" hint covers it.
  }
}

/** A short vibration when you're hit, and a pattern when you take someone out (phones only). */
function buzz(current: Game, event: GameEvent): void {
  if (!touchMode || !("vibrate" in navigator)) return;
  if (event.kind === "hurt" && event.target === current.player) navigator.vibrate(TOUCH.hurtBuzz);
}

/** Tips the camera down to the ground when you jump, and level again when you land. */
function followDrop(current: Game, event: GameEvent): void {
  if (event.kind === "jump" && event.fighter === current.player) cameraPitch = DROP_VIEW.jumpPitch;
  if (event.kind === "land" && event.fighter === current.player) cameraPitch = CAMERA.startPitch;
}

function backToLobby(): void {
  view?.dispose();
  game?.dispose();
  view = null;
  game = null;
  input.active = false;
  input.unlock();
  touch?.show(false);
  document.body.classList.remove("playing");
  hud.hideAll();
  renderer.toneMappingExposure = 1;
  lobby?.show();
}

function stepOnce(current: Game): void {
  for (const [fighter, brain] of brains) if (fighter.alive) brain.think(current, SIM_STEP);
  current.step(SIM_STEP);
}

const rayStart = new THREE.Vector3();
const aimPoint = new THREE.Vector3();
const toLock = new THREE.Vector3();
const SCREEN_CENTRE = new THREE.Vector2(0, 0);
const aimAssist = new AimAssist();
/** The enemy the crosshair is locked onto this frame, if any. */
let currentLock: Lock | null = null;

/** Turns keyboard and mouse into the player's controls, relative to where the camera looks. */
function readPlayerControls(current: Game, currentView: GameView, frameTime: number): void {
  const { player } = current;
  const mouse = input.takeMouseDelta();
  const finger = touch?.takeLook() ?? { x: 0, y: 0 };
  cameraYaw -= mouse.x * CAMERA.mouseSensitivity + finger.x * TOUCH.lookSensitivity;
  cameraPitch = THREE.MathUtils.clamp(
    cameraPitch - mouse.y * CAMERA.mouseSensitivity - finger.y * TOUCH.lookSensitivity, minPitch(player), CAMERA.maxPitch);

  const forward = new THREE.Vector2(Math.sin(cameraYaw), Math.cos(cameraYaw));
  const right = new THREE.Vector2(-forward.y, forward.x);
  const move = new THREE.Vector2();
  if (input.isDown("KeyW")) move.add(forward);
  if (input.isDown("KeyS")) move.sub(forward);
  if (input.isDown("KeyD")) move.add(right);
  if (input.isDown("KeyA")) move.sub(right);
  if (move.lengthSq() > 0) move.normalize();
  // The stick is analog: a small push walks, a full push runs.
  if (touch) move.addScaledVector(forward, touch.move.y).addScaledVector(right, touch.move.x);
  player.controls.move.copy(move.lengthSq() > 1 ? move.normalize() : move);
  // Kept until a simulation step uses it: at high refresh rates some frames run no step.
  player.controls.power = player.controls.power || input.takePower() || (touch?.takePower() ?? false);
  // The rules clear this themselves when a step reads it, so a press is never lost.
  if (input.takeJump() || touch?.takeJump()) player.controls.jump = true;
  if (input.takeInteract() || touch?.takeInteract()) player.controls.interact = true;

  // Aim at whatever is under the crosshair. The camera sits behind the player, so the ray
  // starts level with the player: otherwise a wall behind you becomes the aim point and you
  // turn and shoot backwards.
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const { ray } = raycaster;
  const near = Math.max(0, player.position.clone().sub(ray.origin).dot(ray.direction));
  ray.at(near, rayStart);
  // The world (ground, buildings, cover) through the physics engine, which is far faster
  // than testing every triangle of the island's meshes.
  const far = CAMERA.far * 0.5;
  const worldHit = current.physics.raycast(rayStart, ray.direction, far);
  raycaster.near = near;
  raycaster.far = near + (worldHit ?? far);
  const enemyHit = raycaster.intersectObjects(currentView.enemyAimTargets(), false)[0];
  if (enemyHit) aimPoint.copy(enemyHit.point);
  else if (worldHit !== null) ray.at(near + worldHit, aimPoint);
  else ray.at(CAMERA.aimFallbackDistance, aimPoint);
  // Lock-on: when the crosshair is already close to an enemy, the shot goes to them.
  currentLock = aimAssist.find(current, ray.origin, ray.direction, touch !== null);
  if (currentLock) aimPoint.copy(currentLock.aim);
  player.controls.aimPoint.copy(aimPoint);
  // Auto-fire (phones): shoot while the crosshair rests on, or is locked onto, an enemy in range.
  const onEnemy = currentLock !== null || (enemyHit !== undefined && enemyHit.distance - near < TOUCH.autoFireRange);
  const autoFire = touch !== null && touch.autoFire && onEnemy
    && (currentLock === null || currentLock.aim.distanceTo(player.position) < TOUCH.autoFireRange);
  const firing = input.shooting || (touch?.shooting ?? false) || autoFire;
  player.controls.shoot = firing;
  if (currentLock) pullCamera(currentLock, firing, frameTime);
}

/**
 * Eases the camera towards the locked target, so the crosshair follows them. A mouse is
 * precise, so it only gets a gentle pull while firing; a thumb gets help all the time.
 */
function pullCamera(lock: Lock, firing: boolean, frameTime: number): void {
  const strength = touch
    ? (firing ? AIM_ASSIST.touchFiringPull : AIM_ASSIST.touchPull)
    : (firing ? AIM_ASSIST.mouseFiringPull : 0);
  if (strength === 0) return;
  toLock.subVectors(lock.aim, camera.position);
  const distance = toLock.length();
  if (distance < 0.5) return;
  const yaw = Math.atan2(toLock.x, toLock.z);
  const pitch = Math.asin(toLock.y / distance);
  const t = Math.min(1, strength * frameTime);
  cameraYaw += Math.atan2(Math.sin(yaw - cameraYaw), Math.cos(yaw - cameraYaw)) * t;
  cameraPitch += (THREE.MathUtils.clamp(pitch, CAMERA.minPitch, CAMERA.maxPitch) - cameraPitch) * t;
}

const lockFeet = new THREE.Vector3();
const lockTop = new THREE.Vector3();

/** Frames the locked enemy on screen with corner brackets (or hides them). */
function showLock(): void {
  const enemy = currentLock?.enemy;
  if (!enemy) {
    hud.showLock(null);
    return;
  }
  lockFeet.copy(enemy.position).project(camera);
  lockTop.set(enemy.position.x, enemy.position.y + AIM_ASSIST.headHeight + 0.25, enemy.position.z).project(camera);
  if (lockFeet.z > 1 || lockTop.z > 1) {
    hud.showLock(null);
    return;
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const top = (1 - lockTop.y) * 0.5 * height;
  const bottom = (1 - lockFeet.y) * 0.5 * height;
  const tall = Math.max(18, bottom - top);
  hud.showLock({ x: (lockFeet.x + 1) * 0.5 * width, y: top + tall / 2, width: tall * 0.62, height: tall });
}

const pivot = new THREE.Vector3();
const look = new THREE.Vector3();
const back = new THREE.Vector3();
const shipAt = new THREE.Vector3();

/** In the air you may look further down, to pick a landing spot. */
function minPitch(fighter: Fighter): number {
  return fighter.inSky ? DROP_VIEW.minPitch : CAMERA.minPitch;
}

type CameraMode = "ship" | "dive" | "chute" | "ground" | "car";
let cameraMode: CameraMode | null = null;
/** When the camera changes mode it glides from where it was: 0 just changed, 1 arrived. */
let cameraBlend = 1;
const blendFromPosition = new THREE.Vector3();
const blendFromQuaternion = new THREE.Quaternion();
/** The camera's turn after the last frame, and how long since the player last turned it. */
let placedYaw = 0;
let lookIdle = 0;
const carAt = new THREE.Vector3();

/**
 * Aboard the dropship the camera rides above and behind it, looking down over the island.
 * Diving and under the parachute it follows the player from further back. On the ground it's
 * over the right shoulder, looking where the mouse points. `at` is the player's drawn position.
 */
function placeCamera(current: Game, currentView: GameView, at: THREE.Vector3, alpha: number, frameTime: number): void {
  const fighter = current.player;
  if (demoId) {
    // In demo mode the camera follows the bot's facing, smoothed so it doesn't jitter.
    const { yaw } = fighter;
    const diff = Math.atan2(Math.sin(yaw - cameraYaw), Math.cos(yaw - cameraYaw));
    cameraYaw += diff * CAMERA.demoFollow;
  }
  const ship = fighter.sky === "ship" ? currentView.shipPosition(alpha, shipAt) : null;
  const car = fighter.alive ? fighter.vehicle : null;
  const mode: CameraMode = ship ? "ship" : car ? "car" : fighter.alive && fighter.sky ? (fighter.sky === "dive" ? "dive" : "chute") : "ground";
  // Driving: a chase camera. Look around freely; let go and it swings back behind the car.
  lookIdle = cameraYaw === placedYaw ? lookIdle + frameTime : 0;
  if (car && lookIdle > VEHICLE_VIEW.lookHold) {
    const carYaw = car.previousYaw + Math.atan2(Math.sin(car.yaw - car.previousYaw), Math.cos(car.yaw - car.previousYaw)) * alpha;
    const diff = Math.atan2(Math.sin(carYaw - cameraYaw), Math.cos(carYaw - cameraYaw));
    cameraYaw += diff * Math.min(1, VEHICLE_VIEW.follow * frameTime);
  }
  placedYaw = cameraYaw;
  if (cameraMode !== null && mode !== cameraMode) {
    blendFromPosition.copy(camera.position);
    blendFromQuaternion.copy(camera.quaternion);
    cameraBlend = 0;
    // Getting in: look down over the car from a little above; getting out: level again.
    if (mode === "car") cameraPitch = VEHICLE_VIEW.pitch;
    else if (cameraMode === "car") cameraPitch = CAMERA.startPitch;
  }
  cameraMode = mode;
  cameraPitch = THREE.MathUtils.clamp(cameraPitch, minPitch(fighter), CAMERA.maxPitch);

  if (ship) {
    look.set(Math.sin(cameraYaw) * Math.cos(DROP_VIEW.shipPitch), Math.sin(DROP_VIEW.shipPitch), Math.cos(cameraYaw) * Math.cos(DROP_VIEW.shipPitch));
    camera.position.copy(ship).addScaledVector(look, -DROP_VIEW.shipDistance);
    // Aim a little past the ship, so it sits low in the picture with the island ahead.
    camera.lookAt(pivot.copy(ship).addScaledVector(look, 30));
  } else {
    look.set(Math.sin(cameraYaw) * Math.cos(cameraPitch), Math.sin(cameraPitch), Math.cos(cameraYaw) * Math.cos(cameraPitch));
    back.copy(look).negate();
    if (car) {
      carAt.lerpVectors(car.previousPosition, car.position, alpha);
      pivot.copy(carAt).setY(carAt.y + VEHICLE_VIEW.pivotHeight);
      // The wall check starts behind the car, so the car itself never pulls the camera in.
      const start = rayStart.copy(pivot).addScaledVector(back, VEHICLE_VIEW.wallStart);
      const reach = VEHICLE_VIEW.distance - VEHICLE_VIEW.wallStart;
      const blocked = current.physics.raycast(start, back, reach + CAMERA.wallGap);
      const distance = blocked === null ? VEHICLE_VIEW.distance : VEHICLE_VIEW.wallStart + Math.max(0, blocked - CAMERA.wallGap);
      camera.position.copy(pivot).addScaledVector(back, distance);
    } else if (mode === "ground") {
      const right = new THREE.Vector3(-Math.cos(cameraYaw), 0, Math.sin(cameraYaw));
      pivot.copy(at).add(new THREE.Vector3(0, CAMERA.pivotHeight, 0)).addScaledVector(right, CAMERA.shoulderOffset);
      // Pull the camera in when a wall or ceiling is between it and the player, so you never
      // look at the inside of a wall.
      const blocked = current.physics.raycast(pivot, back, CAMERA.distance + CAMERA.wallGap);
      const distance = blocked === null ? CAMERA.distance : Math.max(CAMERA.minDistance, blocked - CAMERA.wallGap);
      camera.position.copy(pivot).addScaledVector(back, distance);
    } else {
      // In open air there's nothing to pull in for: a fixed distance, centred on the body.
      pivot.copy(at).add(new THREE.Vector3(0, mode === "chute" ? DROP_VIEW.chutePivot : CAMERA.pivotHeight, 0));
      camera.position.copy(pivot).addScaledVector(back, mode === "chute" ? DROP_VIEW.chuteDistance : DROP_VIEW.diveDistance);
    }
    camera.lookAt(pivot.add(look));
  }

  if (cameraBlend < 1) {
    cameraBlend = Math.min(1, cameraBlend + frameTime * DROP_VIEW.blendRate);
    const t = cameraBlend * cameraBlend * (3 - 2 * cameraBlend);
    camera.position.lerpVectors(blendFromPosition, camera.position, t);
    camera.quaternion.slerpQuaternions(blendFromQuaternion, camera.quaternion, t);
  }
  // A wider lens in freefall makes the speed felt.
  const fast = car ? Math.min(1, Math.abs(car.speed) / VEHICLE.maxSpeed) : 0;
  const fov = mode === "dive" ? DROP_VIEW.diveFov : THREE.MathUtils.lerp(CAMERA.fov, VEHICLE_VIEW.fastFov, fast);
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * Math.min(1, frameTime * DROP_VIEW.blendRate);
    camera.updateProjectionMatrix();
    currentView.setViewport(renderer.domElement.height, camera.fov);
  }
}

const DOWN = new THREE.Vector3(0, -1, 0);

/** The player's height above whatever is under them (m), or null on the ground. */
function altitude(current: Game, at: THREE.Vector3): number | null {
  if (!current.player.inSky) return null;
  return current.physics.raycast(at, DOWN, DROP.altitude * 2) ?? at.y;
}

function resize(): void {
  const { innerWidth: width, innerHeight: height } = window;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.maxPixelRatio) * quality.renderScale);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  lobbyView?.resize();
  // Particle sizes are in metres, which depends on the canvas height in pixels.
  view?.setViewport(renderer.domElement.height, camera.fov);
}

const clock = new THREE.Clock();
const drawnPlayer = new THREE.Vector3();
let endShown = false;
/** The player's kills already celebrated with a vibration. */
let buzzedKills = 0;

function frame(): void {
  // Clamp so a hidden tab coming back doesn't simulate minutes at once.
  const frameTime = Math.min(clock.getDelta(), MAX_FRAME_TIME);
  if (!game || !view) {
    if (lobbyView && lobby?.visible) lobbyView.render(frameTime);
    return;
  }
  const current = game;
  let steps = 0;
  if (!current.isOver) {
    if (!demoId && current.player.alive) {
      readPlayerControls(current, view, frameTime);
    } else if (demoId) {
      // Demo: the bot aims for itself, but the lock is still shown, as a player would see it.
      raycaster.setFromCamera(SCREEN_CENTRE, camera);
      currentLock = aimAssist.find(current, raycaster.ray.origin, raycaster.ray.direction, touch !== null);
    } else {
      currentLock = null;
    }
    if (demoDrive && current.player.alive && !current.player.inSky) {
      demoDrive = false;
      const nearest = [...current.vehicles.list].sort((a, b) =>
        a.position.distanceToSquared(current.player.position) - b.position.distanceToSquared(current.player.position))[0];
      if (nearest) current.vehicles.board(current.player, nearest);
    }
    if (touch) {
      touch.setVehicle(vehicleState(current));
      touch.setPowerReady(1 - current.player.powerCooldown / current.player.power.cooldown);
      touch.setSky(current.player.alive ? current.player.sky : null);
    }
    if (current.player.kills > buzzedKills) {
      buzzedKills = current.player.kills;
      if (touchMode && "vibrate" in navigator) navigator.vibrate([...TOUCH.killBuzz]);
    }
    accumulator += frameTime * speed;
    while (accumulator >= SIM_STEP && !current.isOver) {
      stepOnce(current);
      accumulator -= SIM_STEP;
      steps++;
    }
    if (steps > 0) current.player.controls.power = false;
    endShown = false;
  } else if (!endShown) {
    endShown = true;
    accumulator = SIM_STEP; // show the final state, not a blend toward it
    input.unlock();
    touch?.show(false);
    document.body.classList.remove("playing");
    hud.showEnd(current);
    if (demoId) {
      // Read by automated runs (headless Chrome dumps the title); harmless for people.
      const winner = current.fighters.find((f) => f.alive)?.name ?? "nobody";
      document.title = `PhaseBound: ${winner} won after ${Math.round(current.time)} s`;
    }
  }
  const alpha = Math.min(1, accumulator / SIM_STEP);
  drawnPlayer.lerpVectors(current.player.previousPosition, current.player.position, alpha);
  placeCamera(current, view, drawnPlayer, alpha, frameTime);
  showLock();
  view.sync(alpha, frameTime, camera);
  hud.update(current, input.locked || demoId !== null || touchMode, altitude(current, drawnPlayer), touchMode);
  renderer.render(view.scene, camera);
  debug?.frame(frameTime, steps, { bullets: current.bullets.length, alive: current.aliveCount });
}

function setUpQualityPicker(): void {
  const picker = element("quality", HTMLSelectElement);
  for (const name of qualityNames()) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = QUALITY[name].label;
    option.selected = name === qualityName;
    picker.append(option);
  }
  picker.addEventListener("change", () => {
    const chosen = qualityNames().find((name) => name === picker.value);
    if (chosen && chosen !== qualityName) saveQuality(chosen);
  });
}

function setUpLobby(): void {
  lobbyView = new LobbyView(renderer, CHARACTERS, bodies, quality);
  const lobbyUi = new Lobby(lobbyView, () => void startMatch(lobbyUi.fighter, lobbyUi.island, lobbyUi.loadout));
  lobby = lobbyUi;
  canvas.addEventListener("click", (e) => {
    if (!lobbyUi.visible) return;
    lobbyUi.clickStage((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  });
  setUpQualityPicker();
}

async function boot(): Promise<void> {
  // Installable as an app, and starts offline once visited (production builds only, so the
  // dev server never serves stale files).
  if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("sw.js").catch(() => undefined);
  setUpInstall(element("install", HTMLButtonElement));
  window.addEventListener("resize", resize);
  resize();
  // The intro shows for a fixed time while everything loads behind it.
  const introShown = new Promise((resolve) => setTimeout(resolve, demoId ? 0 : LOBBY.introSeconds * 1000));
  showStatus(0.08);
  try {
    // Separate downloads, so the page and the intro appear first.
    const physics = await import("./sim/physics");
    await physics.initPhysics();
    createPhysics = () => new physics.RapierPhysics();
    showStatus(0.4);
    const navigation = await import("./nav/navigator");
    await navigation.initNavigation();
    loadNavigator = (bytes) => navigation.Navigator.fromBytes(bytes);
    showStatus(0.6);
    for (const name of new Set(CHARACTERS.map((def) => def.model))) {
      const model = await loadBodyModel(name);
      if (model) bodies.set(name, model);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    loader.fail(`The game couldn't start in this browser (${reason}).`);
    return;
  }
  element("again", HTMLButtonElement).addEventListener("click", () => {
    if (lastPick) void startMatch(lastPick.fighter, lastPick.map, lastPick.loadout);
  });
  element("change", HTMLButtonElement).addEventListener("click", backToLobby);
  renderer.setAnimationLoop(frame);

  if (demoId) {
    const fighter = characterById(demoId) ?? CHARACTERS[0]!;
    const signature = defaultLoadout(fighter);
    const loadout: Loadout = {
      weapon: weaponById(params.get("gun") ?? "") ?? signature.weapon,
      power: POWER_LIST.find((p) => p.kind === params.get("power")) ?? signature.power,
    };
    await startMatch(fighter, demoMap ?? MAPS[0]!, loadout);
    return;
  }
  showStatus(1);
  setUpLobby();
  await introShown;
  lobby?.show();
  hideIntro();
}

void boot();
