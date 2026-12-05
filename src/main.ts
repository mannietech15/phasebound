import * as THREE from "three";
import { BotBrain } from "./bots/bot";
import { CHARACTERS, characterById, type CharacterDef } from "./characters";
import { CAMERA, DEMO_MAX_SKIP, DEMO_MAX_SPEED, MAX_FRAME_TIME, QUALITY, SIM_STEP, SKY } from "./config";
import { Input } from "./input/input";
import type { Fighter } from "./sim/fighter";
import { Game } from "./sim/game";
import type { Physics } from "./sim/physics";
import { createRng } from "./sim/rng";
import { Hud } from "./ui/hud";
import { DebugOverlay } from "./view/debug-overlay";
import { type BodyModel, loadBodyModel } from "./view/body-model";
import { GameView } from "./view/game-view";
import { chooseQuality, qualityNames, saveQuality } from "./view/quality";

/**
 * `?demo=kael` starts a match straight away with a bot playing your fighter. It's an attract
 * mode, and it's also how the game is played automatically in tests and screenshots.
 * `&seed=5` repeats a match, `&skip=30` jumps ahead, `&speed=4` plays faster, `&debug=1`
 * shows performance numbers, `&quality=low|medium|high` picks the graphics preset.
 */
const params = new URLSearchParams(location.search);
const demoId = params.get("demo");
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
renderer.toneMappingExposure = SKY.exposure;
const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
const input = new Input(canvas);
const hud = new Hud();
const raycaster = new THREE.Raycaster();
const debug = params.get("debug") === "1" ? new DebugOverlay(element("debug", HTMLElement), renderer, quality.label) : null;

let selected: CharacterDef = (demoId && characterById(demoId)) || CHARACTERS[0]!;
let game: Game | null = null;
let view: GameView | null = null;
let brains = new Map<Fighter, BotBrain>();
let cameraYaw = 0;
let cameraPitch: number = CAMERA.startPitch;
/** Real time not yet simulated. The rules always step by exactly SIM_STEP. */
let accumulator = 0;
/** Set once the physics engine has loaded (it's a separate download, see boot()). */
let createPhysics: (() => Physics) | null = null;
/** Human body models by name. A fighter whose model is missing is drawn with simple shapes. */
const bodies = new Map<string, BodyModel>();

function startMatch(): void {
  if (!createPhysics) return;
  view?.dispose();
  game?.dispose();
  const seed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 1e9);
  const current = new Game(selected, seed, createPhysics());
  game = current;
  const botRng = createRng(seed ^ 0x5eed);
  brains = new Map();
  for (const fighter of current.fighters) {
    if (!fighter.isPlayer || demoId) brains.set(fighter, new BotBrain(fighter, botRng));
  }
  cameraYaw = current.player.yaw;
  cameraPitch = CAMERA.startPitch;
  accumulator = 0;
  hud.startMatch(current);
  // Demo only: `&skip=30` simulates the first 30 seconds instantly (for screenshots).
  const skip = demoId ? Math.min(Number(params.get("skip")) || 0, DEMO_MAX_SKIP) : 0;
  for (let t = 0; t < skip && !current.isOver; t += SIM_STEP) stepOnce(current);
  // Created after the skip, so the skipped seconds don't leave a pile of sparks and flashes.
  view = new GameView(current, quality, bodies, renderer);
  view.setViewport(renderer.domElement.height, CAMERA.fov);
  if (!demoId) void canvas.requestPointerLock();
}

function stepOnce(current: Game): void {
  for (const [fighter, brain] of brains) if (fighter.alive) brain.think(current, SIM_STEP);
  current.step(SIM_STEP);
}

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

  // Aim at whatever is under the crosshair: the camera ray's first hit, or far away.
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  // The camera sits behind the player, so ignore anything nearer than the player along the
  // ray. Otherwise a crate behind you becomes the aim point and you turn and shoot backwards.
  raycaster.near = Math.max(0, player.position.clone().sub(raycaster.ray.origin).dot(raycaster.ray.direction));
  const hit = raycaster.intersectObjects(currentView.aimTargets(), true)[0];
  player.controls.aimPoint.copy(hit ? hit.point : raycaster.ray.at(CAMERA.aimFallbackDistance, new THREE.Vector3()));
}

/** Over the right shoulder, looking where the mouse points. `at` is the player's drawn position. */
function placeCamera(current: Game, at: THREE.Vector3): void {
  if (demoId) {
    // In demo mode the camera follows the bot's facing, smoothed so it doesn't jitter.
    const { yaw } = current.player;
    const diff = Math.atan2(Math.sin(yaw - cameraYaw), Math.cos(yaw - cameraYaw));
    cameraYaw += diff * CAMERA.demoFollow;
  }
  const look = new THREE.Vector3(
    Math.sin(cameraYaw) * Math.cos(cameraPitch),
    Math.sin(cameraPitch),
    Math.cos(cameraYaw) * Math.cos(cameraPitch),
  );
  const right = new THREE.Vector3(-Math.cos(cameraYaw), 0, Math.sin(cameraYaw));
  const pivot = at.clone().add(new THREE.Vector3(0, CAMERA.pivotHeight, 0)).addScaledVector(right, CAMERA.shoulderOffset);
  camera.position.copy(pivot).addScaledVector(look, -CAMERA.distance);
  camera.position.y = Math.max(camera.position.y, CAMERA.minHeight);
  camera.lookAt(pivot.add(look));
}

function resize(): void {
  const { innerWidth: width, innerHeight: height } = window;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.maxPixelRatio) * quality.renderScale);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  // Particle sizes are in metres, which depends on the canvas height in pixels.
  view?.setViewport(renderer.domElement.height, CAMERA.fov);
}

const clock = new THREE.Clock();
const drawnPlayer = new THREE.Vector3();
let endShown = false;

function frame(): void {
  // Clamp so a hidden tab coming back doesn't simulate minutes at once.
  const frameTime = Math.min(clock.getDelta(), MAX_FRAME_TIME);
  if (!game || !view) return;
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
      document.title = `Ember Arena: ${winner} won after ${Math.round(current.time)} s`;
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

async function boot(): Promise<void> {
  window.addEventListener("resize", resize);
  resize();
  hud.showLoading("Loading the physics engine…");
  try {
    // A separate download (about 1.7 MB compressed), so the page and this message appear first.
    const physics = await import("./sim/physics");
    await physics.initPhysics();
    createPhysics = () => new physics.RapierPhysics();
    hud.showLoading("Loading the fighters…");
    for (const name of new Set(CHARACTERS.map((def) => def.model))) {
      const model = await loadBodyModel(name);
      if (model) bodies.set(name, model);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    hud.showLoading(`The physics engine couldn't start, so the game can't run in this browser (${reason}).`);
    return;
  }
  hud.buildRoster(selected, (def) => (selected = def));
  setUpQualityPicker();
  element("play", HTMLButtonElement).addEventListener("click", startMatch);
  element("again", HTMLButtonElement).addEventListener("click", startMatch);
  element("change", HTMLButtonElement).addEventListener("click", () => hud.showMenu());
  renderer.setAnimationLoop(frame);
  if (demoId) startMatch();
  else hud.showMenu();
}

void boot();
