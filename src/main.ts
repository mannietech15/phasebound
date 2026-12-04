import * as THREE from "three";
import { BotBrain } from "./bot";
import { CHARACTERS, characterById, type CharacterDef } from "./characters";
import type { Fighter } from "./fighter";
import { Game } from "./game";
import { Hud } from "./hud";
import { Input } from "./input";
import { createRng } from "./rng";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 400);
const input = new Input(canvas);
const hud = new Hud();
const raycaster = new THREE.Raycaster();

/**
 * `?demo=kael` starts a match straight away with a bot playing your fighter. It's an attract
 * mode, and it's also how the game is played automatically in tests and screenshots.
 */
const params = new URLSearchParams(location.search);
const demoId = params.get("demo");
const seedParam = Number(params.get("seed"));
/** Demo only: simulation steps per frame, to fast-forward a whole match in tests. */
const speed = demoId ? Math.min(Math.max(Number(params.get("speed")) || 1, 1), 50) : 1;

let selected: CharacterDef = (demoId && characterById(demoId)) || CHARACTERS[0]!;
let game: Game | null = null;
let brains = new Map<Fighter, BotBrain>();
let cameraYaw = 0;
let cameraPitch = 0.12;

function startMatch(): void {
  if (game) disposeScene(game.scene);
  const seed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : Math.floor(Math.random() * 1e9);
  game = new Game(selected, seed);
  const botRng = createRng(seed ^ 0x5eed);
  brains = new Map();
  for (const fighter of game.fighters) {
    if (!fighter.isPlayer || demoId) brains.set(fighter, new BotBrain(fighter, botRng));
  }
  cameraYaw = game.player.yaw;
  cameraPitch = 0.12;
  hud.startMatch(game);
  // Demo only: `&skip=30` simulates the first 30 seconds instantly (for screenshots).
  const skip = demoId ? Math.min(Number(params.get("skip")) || 0, 240) : 0;
  for (let t = 0; t < skip && !game.isOver; t += 1 / 60) {
    for (const [fighter, brain] of brains) if (fighter.alive) brain.think(game, 1 / 60);
    game.step(1 / 60);
  }
  if (!demoId) void canvas.requestPointerLock();
}

function disposeScene(scene: THREE.Scene): void {
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) object.geometry.dispose();
  });
}

/** Turns keyboard and mouse into the player's controls, relative to where the camera looks. */
function readPlayerControls(current: Game): void {
  const { player } = current;
  const mouse = input.takeMouseDelta();
  cameraYaw -= mouse.x * 0.0025;
  cameraPitch = THREE.MathUtils.clamp(cameraPitch - mouse.y * 0.0025, -0.6, 0.9);

  const forward = new THREE.Vector2(Math.sin(cameraYaw), Math.cos(cameraYaw));
  const right = new THREE.Vector2(-forward.y, forward.x);
  const move = new THREE.Vector2();
  if (input.isDown("KeyW")) move.add(forward);
  if (input.isDown("KeyS")) move.sub(forward);
  if (input.isDown("KeyD")) move.add(right);
  if (input.isDown("KeyA")) move.sub(right);
  player.controls.move.copy(move.lengthSq() > 0 ? move.normalize() : move);
  player.controls.shoot = input.shooting;
  player.controls.power = input.takePower();

  // Aim at whatever is under the crosshair: the camera ray's first hit, or far away.
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  // The camera sits behind the player, so ignore anything nearer than the player along the
  // ray. Otherwise a crate behind you becomes the aim point and you turn and shoot backwards.
  raycaster.near = Math.max(0, player.position.clone().sub(raycaster.ray.origin).dot(raycaster.ray.direction));
  const enemies = current.fighters.filter((f) => !f.isPlayer && f.alive).map((f) => f.group);
  const targets = [...current.world.solidMeshes, ...enemies];
  const hit = raycaster.intersectObjects(targets, true)[0];
  player.controls.aimPoint.copy(hit ? hit.point : raycaster.ray.at(80, new THREE.Vector3()));
}

/** Over the right shoulder, looking where the mouse points. */
function placeCamera(current: Game): void {
  const { player } = current;
  if (demoId) {
    // In demo mode the camera follows the bot's facing, smoothed so it doesn't jitter.
    const diff = Math.atan2(Math.sin(player.yaw - cameraYaw), Math.cos(player.yaw - cameraYaw));
    cameraYaw += diff * 0.08;
  }
  const look = new THREE.Vector3(
    Math.sin(cameraYaw) * Math.cos(cameraPitch),
    Math.sin(cameraPitch),
    Math.cos(cameraYaw) * Math.cos(cameraPitch),
  );
  const right = new THREE.Vector3(-Math.cos(cameraYaw), 0, Math.sin(cameraYaw));
  const pivot = player.position.clone().add(new THREE.Vector3(0, 1.7, 0)).addScaledVector(right, 0.9);
  camera.position.copy(pivot).addScaledVector(look, -5.5);
  camera.position.y = Math.max(camera.position.y, 0.4);
  camera.lookAt(pivot.add(look));
}

function resize(): void {
  const { innerWidth: width, innerHeight: height } = window;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

const clock = new THREE.Clock();
let endShown = false;
renderer.setAnimationLoop(() => {
  // Clamp the step so a hidden tab coming back doesn't teleport everyone.
  const dt = Math.min(clock.getDelta(), 1 / 20);
  if (!game) return;
  const current = game;
  if (!current.isOver) {
    if (!demoId && current.player.alive) readPlayerControls(current);
    for (let i = 0; i < speed && !current.isOver; i++) {
      for (const [fighter, brain] of brains) if (fighter.alive) brain.think(current, speed > 1 ? 1 / 60 : dt);
      current.step(speed > 1 ? 1 / 60 : dt);
    }
    endShown = false;
  } else if (!endShown) {
    endShown = true;
    input.unlock();
    hud.showEnd(current);
    if (demoId) {
      // Read by automated runs (headless Chrome dumps the title); harmless for people.
      const winner = current.fighters.find((f) => f.alive)?.name ?? "nobody";
      document.title = `Ember Arena: ${winner} won after ${Math.round(current.time)} s`;
    }
  }
  placeCamera(current);
  for (const fighter of current.fighters) fighter.syncVisuals(dt, camera);
  hud.update(current, input.locked || demoId !== null);
  renderer.render(current.scene, camera);
});

window.addEventListener("resize", resize);
resize();
hud.buildRoster(selected, (def) => (selected = def));
document.getElementById("play")?.addEventListener("click", startMatch);
document.getElementById("again")?.addEventListener("click", startMatch);
document.getElementById("change")?.addEventListener("click", () => hud.showMenu());
if (demoId) startMatch();
else hud.showMenu();
