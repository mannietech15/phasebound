import * as THREE from "three";
import { BotBrain } from "./bots/bot";
import { CHARACTERS, characterById, type CharacterDef } from "./characters";
import { CAMERA, DEMO_MAX_SKIP, DEMO_MAX_SPEED, LOBBY, MAX_FRAME_TIME, QUALITY, SIM_STEP } from "./config";
import { Input } from "./input/input";
import { MAPS, type MapDef } from "./maps";
import type { Navigator } from "./nav/navigator";
import type { Fighter } from "./sim/fighter";
import { Game } from "./sim/game";
import { islandFor } from "./sim/island";
import type { Physics } from "./sim/physics";
import { createRng } from "./sim/rng";
import { Hud } from "./ui/hud";
import { Lobby } from "./ui/lobby";
import { DebugOverlay } from "./view/debug-overlay";
import { type BodyModel, loadBodyModel } from "./view/body-model";
import { GameView } from "./view/game-view";
import { LobbyView } from "./view/lobby-view";
import { chooseQuality, qualityNames, saveQuality } from "./view/quality";

/**
 * `?demo=kael` starts a match straight away with a bot playing your fighter. It's an attract
 * mode, and it's also how the game is played automatically in tests and screenshots.
 * `&map=verge` picks the island, `&seed=5` repeats a match, `&skip=30` jumps ahead,
 * `&speed=4` plays faster, `&debug=1` shows performance numbers,
 * `&quality=low|medium|high` picks the graphics preset.
 */
const params = new URLSearchParams(location.search);
const demoId = params.get("demo");
const demoMap = MAPS.find((m) => m.id === params.get("map")) ?? null;
const seedParam = Number(params.get("seed"));
const speed = demoId ? Math.min(Math.max(Number(params.get("speed")) || 1, 1), DEMO_MAX_SPEED) : 1;
const qualityName = chooseQuality(params);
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
let lastPick: { fighter: CharacterDef; map: MapDef } | null = null;

// ── The intro screen, also used while loading ──────────────────────────────────────────────
const intro = element("intro", HTMLElement);

function showStatus(message: string, progress: number): void {
  intro.hidden = false;
  intro.classList.remove("leaving");
  element("loading-status", HTMLElement).textContent = message;
  element("loading-bar", HTMLElement).style.width = `${Math.round(progress * 100)}%`;
}

function hideIntro(): void {
  intro.classList.add("leaving");
  setTimeout(() => {
    if (intro.classList.contains("leaving")) intro.hidden = true;
  }, 650);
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

async function startMatch(fighter: CharacterDef, map: MapDef): Promise<void> {
  if (!createPhysics) return;
  lastPick = { fighter, map };
  lobby?.setBusy(true);
  hud.hideAll();
  showStatus(`Deploying to ${map.name}`, 0.2);
  await nextPaint();
  const nav = await navigatorFor(map);
  showStatus(`Deploying to ${map.name}`, 0.5);
  await nextPaint();

  view?.dispose();
  game?.dispose();
  view = null;
  const seed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 1e9);
  const current = new Game(fighter, seed, createPhysics(), islandFor(map));
  game = current;
  const botRng = createRng(seed ^ 0x5eed);
  brains = new Map();
  for (const f of current.fighters) {
    if (!f.isPlayer || demoId) brains.set(f, new BotBrain(f, botRng, nav));
  }
  cameraYaw = current.player.yaw;
  cameraPitch = CAMERA.startPitch;
  accumulator = 0;
  // Demo only: `&skip=30` simulates the first 30 seconds instantly (for screenshots).
  const skip = demoId ? Math.min(Number(params.get("skip")) || 0, DEMO_MAX_SKIP) : 0;
  for (let t = 0; t < skip && !current.isOver; t += SIM_STEP) stepOnce(current);
  showStatus(`Deploying to ${map.name}`, 0.8);
  await nextPaint();
  // Created after the skip, so the skipped seconds don't leave a pile of sparks and flashes.
  view = new GameView(current, quality, bodies, renderer);
  view.setViewport(renderer.domElement.height, CAMERA.fov);
  renderer.toneMappingExposure = map.sky.exposure;
  lobby?.hide();
  hud.startMatch(current);
  hideIntro();
  input.active = true;
  if (!demoId) void canvas.requestPointerLock();
}

function backToLobby(): void {
  view?.dispose();
  game?.dispose();
  view = null;
  game = null;
  input.active = false;
  input.unlock();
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

/** Turns keyboard and mouse into the player's controls, relative to where the camera looks. */
function readPlayerControls(current: Game, currentView: GameView): void {
  const { player } = current;
  const mouse = input.takeMouseDelta();
  cameraYaw -= mouse.x * CAMERA.mouseSensitivity;
  cameraPitch = THREE.MathUtils.clamp(cameraPitch - mouse.y * CAMERA.mouseSensitivity, CAMERA.minPitch, CAMERA.maxPitch);

  const forward = new THREE.Vector2(Math.sin(cameraYaw), Math.cos(cameraYaw));
  const right = new THREE.Vector2(-forward.y, forward.x);
  const move = new THREE.Vector2();
  if (input.isDown("KeyW")) move.add(forward);
  if (input.isDown("KeyS")) move.sub(forward);
  if (input.isDown("KeyD")) move.add(right);
  if (input.isDown("KeyA")) move.sub(right);
  player.controls.move.copy(move.lengthSq() > 0 ? move.normalize() : move);
  player.controls.shoot = input.shooting;
  // Kept until a simulation step uses it: at high refresh rates some frames run no step.
  player.controls.power = player.controls.power || input.takePower();
  // The rules clear this themselves when a step reads it, so a press is never lost.
  if (input.takeJump()) player.controls.jump = true;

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
  player.controls.aimPoint.copy(aimPoint);
}

const pivot = new THREE.Vector3();
const look = new THREE.Vector3();
const back = new THREE.Vector3();

/** Over the right shoulder, looking where the mouse points. `at` is the player's drawn position. */
function placeCamera(current: Game, at: THREE.Vector3): void {
  if (demoId) {
    // In demo mode the camera follows the bot's facing, smoothed so it doesn't jitter.
    const { yaw } = current.player;
    const diff = Math.atan2(Math.sin(yaw - cameraYaw), Math.cos(yaw - cameraYaw));
    cameraYaw += diff * CAMERA.demoFollow;
  }
  look.set(Math.sin(cameraYaw) * Math.cos(cameraPitch), Math.sin(cameraPitch), Math.cos(cameraYaw) * Math.cos(cameraPitch));
  const right = new THREE.Vector3(-Math.cos(cameraYaw), 0, Math.sin(cameraYaw));
  pivot.copy(at).add(new THREE.Vector3(0, CAMERA.pivotHeight, 0)).addScaledVector(right, CAMERA.shoulderOffset);
  // Pull the camera in when a wall or ceiling is between it and the player, so you never
  // look at the inside of a wall.
  back.copy(look).negate();
  const blocked = current.physics.raycast(pivot, back, CAMERA.distance + CAMERA.wallGap);
  const distance = blocked === null ? CAMERA.distance : Math.max(CAMERA.minDistance, blocked - CAMERA.wallGap);
  camera.position.copy(pivot).addScaledVector(back, distance);
  camera.lookAt(pivot.add(look));
}

function resize(): void {
  const { innerWidth: width, innerHeight: height } = window;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.maxPixelRatio) * quality.renderScale);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  lobbyView?.resize();
  // Particle sizes are in metres, which depends on the canvas height in pixels.
  view?.setViewport(renderer.domElement.height, CAMERA.fov);
}

const clock = new THREE.Clock();
const drawnPlayer = new THREE.Vector3();
let endShown = false;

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
    if (!demoId && current.player.alive) readPlayerControls(current, view);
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
    hud.showEnd(current);
    if (demoId) {
      // Read by automated runs (headless Chrome dumps the title); harmless for people.
      const winner = current.fighters.find((f) => f.alive)?.name ?? "nobody";
      document.title = `PhaseBound: ${winner} won after ${Math.round(current.time)} s`;
    }
  }
  const alpha = Math.min(1, accumulator / SIM_STEP);
  drawnPlayer.lerpVectors(current.player.previousPosition, current.player.position, alpha);
  placeCamera(current, drawnPlayer);
  view.sync(alpha, frameTime, camera);
  hud.update(current, input.locked || demoId !== null);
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
  const lobbyUi = new Lobby(lobbyView, () => void startMatch(lobbyUi.fighter, lobbyUi.island));
  lobby = lobbyUi;
  canvas.addEventListener("click", (e) => {
    if (!lobbyUi.visible) return;
    lobbyUi.clickStage((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  });
  setUpQualityPicker();
}

async function boot(): Promise<void> {
  window.addEventListener("resize", resize);
  resize();
  // The intro shows for a fixed time while everything loads behind it.
  const introShown = new Promise((resolve) => setTimeout(resolve, demoId ? 0 : LOBBY.introSeconds * 1000));
  showStatus("Loading the physics engine", 0.1);
  try {
    // Separate downloads, so the page and the intro appear first.
    const physics = await import("./sim/physics");
    await physics.initPhysics();
    createPhysics = () => new physics.RapierPhysics();
    showStatus("Loading navigation", 0.4);
    const navigation = await import("./nav/navigator");
    await navigation.initNavigation();
    loadNavigator = (bytes) => navigation.Navigator.fromBytes(bytes);
    showStatus("Loading the fighters", 0.6);
    for (const name of new Set(CHARACTERS.map((def) => def.model))) {
      const model = await loadBodyModel(name);
      if (model) bodies.set(name, model);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    showStatus(`The game couldn't start in this browser (${reason}).`, 0);
    return;
  }
  element("again", HTMLButtonElement).addEventListener("click", () => {
    if (lastPick) void startMatch(lastPick.fighter, lastPick.map);
  });
  element("change", HTMLButtonElement).addEventListener("click", backToLobby);
  renderer.setAnimationLoop(frame);

  if (demoId) {
    const fighter = characterById(demoId) ?? CHARACTERS[0]!;
    await startMatch(fighter, demoMap ?? MAPS[0]!);
    return;
  }
  showStatus("Ready", 1);
  setUpLobby();
  await introShown;
  lobby?.show();
  hideIntro();
}

void boot();
