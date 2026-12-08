import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CharacterDef } from "../characters";
import {
  BODY_REGIONS, BODY_RIG, DRIVE_POSE, FEMALE_FIGURE, FOOT_ROLL, JUMP_POSE, JUMP_SPEED, type Point3, RIFLE, RIFLE_HOLD, RUN_CYCLE, SKY_POSE,
  SKIN_FALLOFF, SUIT_RECOLOUR, WALK_CYCLE,
} from "../config";
import { createWeapon, type WeaponModel } from "./weapon-model";
import type { WeaponId } from "../weapons";

/**
 * A human body model, loaded once and shared by every fighter that uses it.
 *
 * The generated model is a statue: a mesh with no skeleton. Instead of waiting for a rigging
 * tool, the game rigs it on load: bones go at joint positions measured on the T-posed mesh
 * (BODY_RIG), and each vertex is tied to the bones nearest to it. That's crude next to a rig
 * made by hand, but at game distance it reads as a person running with a rifle. When a proper
 * rig and animation clips arrive (docs/05-asset-pipeline.md), this file is what gets replaced.
 */
export interface BodyModel {
  /** Rest-pose geometry with skin weights added. */
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
}

type Side = "L" | "R";
type BoneName =
  | "hips" | "spine" | "chest" | "neck" | "head"
  | `upperArm${Side}` | `foreArm${Side}` | `hand${Side}` | `fingers${Side}`
  | `thigh${Side}` | `shin${Side}` | `foot${Side}`;

interface BoneSpec {
  name: BoneName;
  parent: BoneName | null;
  /** The bone runs from `start` to `end`; skin is weighted by distance to that segment. */
  start: THREE.Vector3;
  end: THREE.Vector3;
}

function point([x, y, z]: Point3, side: 1 | -1 = 1): THREE.Vector3 {
  return new THREE.Vector3(x * side, y, z);
}

/** The skeleton, parents before children. The right side mirrors the left across x = 0. */
function boneSpecs(): BoneSpec[] {
  const r = BODY_RIG;
  const specs: BoneSpec[] = [
    { name: "hips", parent: null, start: point(r.hips), end: point(r.spine) },
    { name: "spine", parent: "hips", start: point(r.spine), end: point(r.chest) },
    { name: "chest", parent: "spine", start: point(r.chest), end: point(r.neck) },
    { name: "neck", parent: "chest", start: point(r.neck), end: point(r.head) },
    { name: "head", parent: "neck", start: point(r.head), end: point(r.headTop) },
  ];
  for (const [side, sign] of [["L", 1], ["R", -1]] as const) {
    specs.push(
      { name: `upperArm${side}`, parent: "chest", start: point(r.shoulder, sign), end: point(r.elbow, sign) },
      { name: `foreArm${side}`, parent: `upperArm${side}`, start: point(r.elbow, sign), end: point(r.wrist, sign) },
      { name: `hand${side}`, parent: `foreArm${side}`, start: point(r.wrist, sign), end: point(r.knuckles, sign) },
      { name: `fingers${side}`, parent: `hand${side}`, start: point(r.knuckles, sign), end: point(r.fingertip, sign) },
      { name: `thigh${side}`, parent: "hips", start: point(r.hip, sign), end: point(r.knee, sign) },
      { name: `shin${side}`, parent: `thigh${side}`, start: point(r.knee, sign), end: point(r.ankle, sign) },
      { name: `foot${side}`, parent: `shin${side}`, start: point(r.ankle, sign), end: point(r.toe, sign) },
    );
  }
  return specs;
}

const SPECS = boneSpecs();
const BONE_INDEX = new Map(SPECS.map((spec, i) => [spec.name, i]));

function index(name: BoneName): number {
  const i = BONE_INDEX.get(name);
  if (i === undefined) throw new Error(`No bone ${name}`);
  return i;
}

/** Which bones may move a vertex, by where on the body it sits. */
function candidates(v: THREE.Vector3): BoneName[] {
  const g = BODY_REGIONS;
  const side: Side = v.x >= 0 ? "L" : "R";
  const ax = Math.abs(v.x);
  if (v.y < g.legTop) return [`thigh${side}`, `shin${side}`, `foot${side}`];
  if (v.y < g.legBlendTop) return ["hips", "spine", `thigh${side}`];
  if (v.y > g.armBottom && ax > g.armInner) return ["chest", `upperArm${side}`, `foreArm${side}`, `hand${side}`, `fingers${side}`];
  if (v.y > g.armBottom && ax > g.shoulderInner) return ["chest", "neck", `upperArm${side}`];
  if (v.y > g.headBottom) return ["neck", "head"];
  return ["hips", "spine", "chest", "neck"];
}

const segment = new THREE.Line3();
const closest = new THREE.Vector3();

/** Adds skinIndex/skinWeight: each vertex follows its nearest allowed bones, blended at joints. */
function addSkinWeights(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute("position");
  const skinIndex = new Uint16Array(position.count * 4);
  const skinWeight = new Float32Array(position.count * 4);
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const scored = candidates(v).map((name) => {
      const spec = SPECS[index(name)]!;
      segment.set(spec.start, spec.end).closestPointToPoint(v, true, closest);
      // Inverse distance to a power: near a joint two bones share the vertex, elsewhere
      // the nearest bone dominates. The small constant avoids dividing by zero.
      return { bone: index(name), weight: 1 / (closest.distanceTo(v) ** SKIN_FALLOFF + 1e-6) };
    }).sort((a, b) => b.weight - a.weight).slice(0, 4);
    const total = scored.reduce((sum, s) => sum + s.weight, 0);
    scored.forEach((s, slot) => {
      skinIndex[i * 4 + slot] = s.bone;
      skinWeight[i * 4 + slot] = s.weight / total;
    });
  }
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
}

/**
 * Loads a character model from public/assets/characters/. Resolves to null if the file isn't
 * there (it's kept out of git until its licence is confirmed), so the game can fall back to
 * the simple shapes instead of failing.
 */
export async function loadBodyModel(name: string): Promise<BodyModel | null> {
  // Relative to the page, so the game also works when hosted in a sub-folder.
  const url = `assets/characters/${name}.glb`;
  let gltf;
  try {
    gltf = await new GLTFLoader().loadAsync(url);
  } catch {
    return null;
  }
  const meshes: THREE.Mesh[] = [];
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.Mesh) meshes.push(object);
  });
  const mesh = meshes[0];
  if (meshes.length !== 1 || !mesh || !(mesh.material instanceof THREE.MeshStandardMaterial)) return null;
  const geometry = mesh.geometry;
  addSkinWeights(geometry);
  // The model's own material is double-sided; the body is closed, so one side is enough.
  mesh.material.side = THREE.FrontSide;
  return { geometry, material: mesh.material };
}

/** Shifts teal pixels of the colour map to another hue (see SUIT_RECOLOUR). */
function recolour(material: THREE.MeshStandardMaterial, suit: { hue: number; saturation: number }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.suitHue = { value: suit.hue / 360 };
    shader.uniforms.suitSaturation = { value: suit.saturation };
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `
uniform float suitHue;
uniform float suitSaturation;
vec3 rgbToHsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 hsvToRgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
void main() {`)
      .replace("#include <map_fragment>", `
#include <map_fragment>
{
  vec3 hsv = rgbToHsv(diffuseColor.rgb);
  float away = abs(fract(hsv.x - ${(SUIT_RECOLOUR.fromHue / 360).toFixed(4)} + 0.5) - 0.5) * 360.0;
  float mask = (1.0 - smoothstep(${(SUIT_RECOLOUR.hueWidth / 2).toFixed(1)}, ${SUIT_RECOLOUR.hueWidth.toFixed(1)}, away))
    * smoothstep(${SUIT_RECOLOUR.minSaturation.toFixed(2)}, ${(SUIT_RECOLOUR.minSaturation * 2).toFixed(2)}, hsv.y);
  vec3 shifted = hsvToRgb(vec3(suitHue, clamp(hsv.y * suitSaturation, 0.0, 1.0), hsv.z));
  diffuseColor.rgb = mix(diffuseColor.rgb, shifted, mask);
}`);
  };
  // Tells three.js the recoloured variants are different programs, so each gets its own.
  material.customProgramCacheKey = () => `suit-${suit.hue}-${suit.saturation}`;
}

/** What the body needs to know each frame to pose itself. */
export interface PoseInput {
  /** How far the fighter moved since the last frame, in the body's own space (+z forward). */
  moved: THREE.Vector3;
  frameTime: number;
  /** The fighter's run speed (m/s): moving this fast plays the full run. */
  maxSpeed: number;
  airborne: boolean;
  /** Up is positive (m/s). */
  verticalSpeed: number;
  /** How far up (positive) or down the fighter aims (radians). */
  aimPitch: number;
  /**
   * Diving, hanging under the parachute or sitting at a car's wheel: the arms leave the gun
   * (slung on the back) for these poses.
   */
  sky: "dive" | "chute" | "drive" | null;
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const OUT_L = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const slungTilt = new THREE.Euler(...SKY_POSE.slungTilt);
const OUT_R = new THREE.Vector3(-1, 0, 0);
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const qSwing = new THREE.Quaternion();
const qKnee = new THREE.Quaternion();
const swingAxis = new THREE.Vector3();
const toModel = new THREE.Matrix4();
const meshQuat = new THREE.Quaternion();
const chestQuat = new THREE.Quaternion();
const p1 = new THREE.Vector3();
const p2 = new THREE.Vector3();
const p3 = new THREE.Vector3();
const basisA = new THREE.Matrix4();
const basisB = new THREE.Matrix4();
/** The T-pose palms face down. */
const REST_PALM = new THREE.Vector3(0, -1, 0);

/**
 * The rotation that turns a limb's rest frame (pointing `restDir`, palm towards `restPalm`)
 * into one pointing `dir` with its palm as close to `palm` as the direction allows. Unlike a
 * plain "point this way" rotation it also sets the twist, so wrists don't snap round.
 */
function frame(restDir: THREE.Vector3, restPalm: THREE.Vector3, dir: THREE.Vector3, palm: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const basis = (x: THREE.Vector3, hint: THREE.Vector3, m: THREE.Matrix4): THREE.Matrix4 => {
    const a = x.clone().normalize();
    const b = hint.clone().addScaledVector(a, -hint.dot(a));
    if (b.lengthSq() < 1e-8) b.set(0, 0, 1).addScaledVector(a, -a.z);
    b.normalize();
    return m.makeBasis(a, b, a.clone().cross(b));
  };
  basis(restDir, restPalm, basisA);
  basis(dir, palm, basisB);
  return out.setFromRotationMatrix(basisB.multiply(basisA.transpose()));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** 1 inside the band [low, high] of heights, easing to 0 over 6 cm at each end. */
function band(y: number, [low, high]: readonly [number, number]): number {
  return smooth(low, low + 0.06, y) * (1 - smooth(high - 0.06, high, y));
}

/**
 * Reshapes the shared body as a woman's (FEMALE_FIGURE). Only the torso changes, where the
 * bones run down the middle, so the skeleton still fits.
 */
function femaleGeometry(base: THREE.BufferGeometry): THREE.BufferGeometry {
  const f = FEMALE_FIGURE;
  const geometry = base.clone();
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    let x = position.getX(i);
    const y = position.getY(i);
    let z = position.getZ(i);
    const ax = Math.abs(x);
    const sign = Math.sign(x);
    const shoulder = band(y, f.shoulderBand);
    // Narrower shoulders: the torso scales in, the arms slide in by the same amount.
    if (ax < 0.25) x *= lerp(1, f.shoulders, shoulder);
    else x -= sign * 0.25 * (1 - f.shoulders) * shoulder;
    if (ax < 0.3) {
      const waist = band(y, f.waistBand);
      x *= lerp(1, f.waist, waist);
      z *= lerp(1, f.waist, waist);
      x *= lerp(1, f.hips, band(y, f.hipBand));
    }
    if (z > 0) {
      const bump = Math.exp(-(((y - f.bustHeight) / 0.07) ** 2)) * Math.exp(-(((ax - f.bustSpread) / 0.075) ** 2));
      z += f.bust * bump;
    }
    position.setXYZ(i, x, y, z);
  }
  return geometry;
}

/** Long hair tied back: a cap over the head and a ponytail of tapering beads. */
function hair(): { cap: THREE.Mesh; ponytail: THREE.Group } {
  const material = new THREE.MeshStandardMaterial({ color: FEMALE_FIGURE.hairColour, roughness: 0.55 });
  const headRest = point(BODY_RIG.head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), material);
  cap.scale.set(1.02, 0.98, 1.12);
  cap.rotation.x = -0.45; // the front edge sits at the hairline, the back covers the nape
  cap.position.set(0, 1.79 - headRest.y, -0.02);
  cap.castShadow = true;
  const ponytail = new THREE.Group();
  ponytail.position.set(0, 1.86 - headRest.y, -0.13); // tied high at the back of the head
  const length = FEMALE_FIGURE.ponytailLength;
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const bead = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), material);
    const r = lerp(0.05, 0.022, t);
    bead.scale.set(r, r * 1.6, r);
    bead.position.set(0, -t * length, -0.05 - Math.sin(t * Math.PI * 0.6) * 0.06);
    bead.castShadow = true;
    ponytail.add(bead);
  }
  return { cap, ponytail };
}

/** Female bodies, made once per model and shared by every fighter that uses them. */
const femaleBodies = new WeakMap<BodyModel, THREE.BufferGeometry>();

/** One fighter's posable body: its own skeleton, material and rifle over the shared geometry. */
export class Body {
  readonly mesh: THREE.SkinnedMesh;
  readonly material: THREE.MeshStandardMaterial;
  private readonly bones: THREE.Bone[];
  private weapon: WeaponModel;
  private readonly accent: number;
  /** Turns each leg segment from its T-pose angle to hanging straight down. */
  private readonly align: Record<`${"thigh" | "shin"}${Side}`, THREE.Quaternion>;
  private readonly ponytail: THREE.Group | null = null;
  private readonly upperArm: number;
  private readonly foreArm: number;
  private runPhase = 0;
  private move = 0;
  private air = 0;
  private rising = 0;
  private landTimer = 0;
  private wasAirborne = false;
  private pitch = 0;
  private recoil = 0;
  private time = 0;

  constructor(model: BodyModel, def: CharacterDef, weapon: WeaponId) {
    this.material = model.material.clone();
    if (def.suit) recolour(this.material, def.suit);
    let geometry = model.geometry;
    if (def.figure === "female") {
      geometry = femaleBodies.get(model) ?? femaleGeometry(model.geometry);
      femaleBodies.set(model, geometry);
    }
    this.bones = SPECS.map((spec) => {
      const bone = new THREE.Bone();
      bone.name = spec.name;
      return bone;
    });
    SPECS.forEach((spec, i) => {
      const bone = this.bones[i]!;
      if (spec.parent) {
        bone.position.subVectors(spec.start, SPECS[index(spec.parent)]!.start);
        this.bones[index(spec.parent)]!.add(bone);
      } else {
        bone.position.copy(spec.start);
      }
    });
    this.mesh = new THREE.SkinnedMesh(geometry, this.material);
    this.mesh.add(this.bones[index("hips")]!);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh.castShadow = true;
    // The geometry belongs to the shared model, so clearing a match mustn't free it.
    this.mesh.userData.sharedGeometry = true;
    if (def.figure === "female") {
      this.mesh.scale.setScalar(FEMALE_FIGURE.height);
      const { cap, ponytail } = hair();
      this.bone("head").add(cap, ponytail);
      this.ponytail = ponytail;
    }

    const r = BODY_RIG;
    const restDir = (from: Point3, to: Point3, sign: 1 | -1): THREE.Vector3 => point(to, sign).sub(point(from, sign)).normalize();
    const standing = (sign: 1 | -1): THREE.Vector3 => new THREE.Vector3(Math.sin(RUN_CYCLE.stance) * sign, -1, 0).normalize();
    this.align = {
      thighL: new THREE.Quaternion().setFromUnitVectors(restDir(r.hip, r.knee, 1), standing(1)),
      thighR: new THREE.Quaternion().setFromUnitVectors(restDir(r.hip, r.knee, -1), standing(-1)),
      shinL: new THREE.Quaternion().setFromUnitVectors(restDir(r.knee, r.ankle, 1), standing(1)),
      shinR: new THREE.Quaternion().setFromUnitVectors(restDir(r.knee, r.ankle, -1), standing(-1)),
    };
    this.upperArm = point(r.shoulder).distanceTo(point(r.elbow));
    this.foreArm = point(r.elbow).distanceTo(point(r.wrist));

    this.accent = def.accent;
    this.weapon = createWeapon(weapon, def.accent);
    this.mesh.add(this.weapon.group);
  }

  /** Swaps the gun in the hands (the lobby does this as you pick one). */
  setWeapon(id: WeaponId): void {
    this.mesh.remove(this.weapon.group);
    this.weapon.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const material = o.material;
        for (const m of Array.isArray(material) ? material : [material]) m.dispose();
      }
    });
    this.weapon = createWeapon(id, this.accent);
    this.mesh.add(this.weapon.group);
  }

  bone(name: BoneName): THREE.Bone {
    return this.bones[index(name)]!;
  }

  /** Kicks the rifle back: call when this fighter fires. */
  kick(): void {
    this.recoil = RIFLE_HOLD.recoil;
  }

  /** The gun's muzzle in world space, for the flash. */
  muzzle(out: THREE.Vector3): THREE.Vector3 {
    return this.weapon.group.localToWorld(out.copy(this.weapon.muzzle));
  }

  pose(input: PoseInput): void {
    const dt = input.frameTime;
    this.time += dt;
    const blendTo = (current: number, target: number, rate: number): number => current + (target - current) * Math.min(1, rate * dt);
    if (input.sky) {
      this.poseSky(input.sky);
      this.wasAirborne = true;
      return;
    }
    const distance = Math.hypot(input.moved.x, input.moved.z);
    const speed = dt > 0 ? distance / dt : 0;
    this.move = blendTo(this.move, input.airborne ? this.move : Math.min(1, speed / input.maxSpeed), RUN_CYCLE.blendRate);
    this.air = blendTo(this.air, input.airborne ? 1 : 0, JUMP_POSE.blendRate);
    this.rising = blendTo(this.rising, Math.max(0, Math.min(1, input.verticalSpeed / JUMP_SPEED)) > 0.15 ? 1 : 0, JUMP_POSE.blendRate);
    if (this.wasAirborne && !input.airborne) this.landTimer = JUMP_POSE.landTime;
    this.wasAirborne = input.airborne;
    this.landTimer = Math.max(0, this.landTimer - dt);
    if (!input.airborne) this.runPhase = (this.runPhase + (distance / RUN_CYCLE.strideLength) * Math.PI * 2) % (Math.PI * 2);
    this.pitch = blendTo(this.pitch, Math.max(-RIFLE_HOLD.maxPitch, Math.min(RIFLE_HOLD.maxPitch, input.aimPitch)), 12);
    this.recoil = blendTo(this.recoil, 0, RIFLE_HOLD.recoilRecovery);

    const move = this.move;
    const air = this.air;
    // Walking and running are one cycle with different strengths: slow is gentle, fast is full.
    const legSwing = lerp(WALK_CYCLE.legSwing, RUN_CYCLE.legSwing, move) * move;
    const kneeBend = lerp(WALK_CYCLE.kneeBend, RUN_CYCLE.kneeBend, move) * move;
    const lean = lerp(WALK_CYCLE.lean, RUN_CYCLE.lean, move) * move;
    const bob = lerp(WALK_CYCLE.hipBob, RUN_CYCLE.hipBob, move) * move * Math.abs(Math.cos(this.runPhase));
    // Landing: a dip that eases in and springs back out.
    const land = this.landTimer > 0 ? Math.sin(Math.PI * (1 - this.landTimer / JUMP_POSE.landTime)) : 0;

    if (distance > 1e-5 && !input.airborne) swingAxis.set(input.moved.z, 0, -input.moved.x).normalize();
    else if (input.airborne) swingAxis.copy(X_AXIS);
    for (const [side, offset, lead] of [["L", 0, true], ["R", Math.PI, false]] as const) {
      const phase = this.runPhase + offset;
      const swinging = Math.max(0, Math.cos(phase + RUN_CYCLE.kneeLead));
      const groundThigh = Math.sin(phase) * legSwing;
      const groundKnee = swinging * kneeBend + RUN_CYCLE.stanceBend * Math.max(move, 0.3);
      const riseThigh = lead ? JUMP_POSE.leadThigh : JUMP_POSE.trailThigh;
      const riseKnee = lead ? JUMP_POSE.leadKnee : JUMP_POSE.trailKnee;
      const airThigh = lerp(JUMP_POSE.fallThigh, riseThigh, this.rising);
      const airKnee = lerp(JUMP_POSE.fallKnee, riseKnee, this.rising);
      const thighForward = lerp(groundThigh, airThigh, air) + land * 0.45;
      const knee = lerp(groundKnee, airKnee, air) + land * 0.9;
      // Toes drop as the leg swings through and as the back foot pushes off.
      const pushing = Math.max(0, -Math.sin(phase)) * (1 - swinging);
      const toes = (swinging * FOOT_ROLL.swingToes + pushing * FOOT_ROLL.push) * move * (1 - air) + 0.35 * air;

      // World-space rotations for each segment, built from the leg hanging straight down:
      // knee bend first (always straight back), then the swing in the direction of travel.
      qSwing.setFromAxisAngle(swingAxis, -thighForward);
      qKnee.setFromAxisAngle(X_AXIS, knee);
      const thighWorld = q1.copy(qSwing).multiply(this.align[`thigh${side}`]);
      const shinWorld = q2.copy(qSwing).multiply(qKnee).multiply(this.align[`shin${side}`]);
      const thigh = this.bone(`thigh${side}`);
      const shin = this.bone(`shin${side}`);
      thigh.quaternion.copy(thighWorld);
      shin.quaternion.copy(thighWorld).invert().multiply(shinWorld);
      // The foot ends level (or toes down by `toes`), whatever the leg above it did.
      this.bone(`foot${side}`).quaternion.copy(shinWorld).invert().multiply(qKnee.setFromAxisAngle(X_AXIS, toes));
    }

    // Upper body: lean into the run, twist against the legs, stand side-on to shoot, and bend
    // the spine part of the way towards where the aim points.
    const hips = this.bone("hips");
    hips.position.y = BODY_RIG.hips[1] - bob - land * JUMP_POSE.landDrop;
    const aimBend = -this.pitch * RIFLE_HOLD.spinePitch;
    const twist = Math.sin(this.runPhase) * RUN_CYCLE.torsoTwist * move;
    const breathing = Math.sin(this.time * RUN_CYCLE.breathRate * Math.PI * 2) * RUN_CYCLE.breath * (1 - move);
    this.bone("spine").rotation.set(lean + aimBend * 0.5 + air * 0.1, twist + RIFLE_HOLD.torsoTwist * 0.5, 0);
    this.bone("chest").rotation.set(aimBend * 0.5 - breathing, RIFLE_HOLD.torsoTwist * 0.5 - twist, 0);
    // The head stays facing the target while the shoulders turn.
    this.bone("neck").rotation.set(-(lean + aimBend) * 0.6, -RIFLE_HOLD.torsoTwist, 0);
    this.bone("head").rotation.set(-this.pitch * 0.4, 0, 0);
    if (this.ponytail) {
      this.ponytail.rotation.x = 0.25 * move + Math.sin(this.runPhase * 2) * 0.12 * move - 0.5 * air * this.rising + land * 0.3;
      this.ponytail.rotation.z = Math.sin(this.runPhase) * 0.15 * move;
    }

    this.poseRifleAndArms(bob + land * JUMP_POSE.landDrop, move);
  }

  /**
   * In the air the gun is slung across the back and the limbs take a skydiver's shape. Diving:
   * belly to the ground, arms out and bent forward, knees bent (the "box" position; FighterView
   * tips the whole body forward). Under the canopy: upright, hands up on the steering toggles,
   * legs hanging and swaying.
   */
  private poseSky(sky: "dive" | "chute" | "drive"): void {
    const pose = sky === "dive" ? SKY_POSE.dive : sky === "chute" ? SKY_POSE.chute : DRIVE_POSE;
    const t = this.time;
    // The wind flutters the limbs in the air; at the wheel they stay put.
    const flutter = sky === "drive" ? 0 : Math.sin(t * SKY_POSE.flutterRate) * SKY_POSE.flutter;
    for (const [side, phase] of [["L", 0], ["R", 2]] as const) {
      const sway = Math.sin(t * SKY_POSE.swayRate + phase) * pose.legSway;
      qSwing.setFromAxisAngle(X_AXIS, -(pose.thigh + sway + flutter));
      qKnee.setFromAxisAngle(X_AXIS, pose.knee - sway * 0.5);
      const thighWorld = q1.copy(qSwing).multiply(this.align[`thigh${side}`]);
      const shinWorld = q2.copy(qSwing).multiply(qKnee).multiply(this.align[`shin${side}`]);
      this.bone(`thigh${side}`).quaternion.copy(thighWorld);
      this.bone(`shin${side}`).quaternion.copy(thighWorld).invert().multiply(shinWorld);
      this.bone(`foot${side}`).quaternion.copy(shinWorld).invert().multiply(qKnee.setFromAxisAngle(X_AXIS, pose.toes));
    }
    this.bone("hips").position.y = BODY_RIG.hips[1];
    this.bone("spine").rotation.set(pose.arch, 0, 0);
    this.bone("chest").rotation.set(pose.arch * 0.5, 0, 0);
    this.bone("neck").rotation.set(pose.look, 0, 0);
    this.bone("head").rotation.set(pose.look * 0.6, 0, 0);
    if (this.ponytail) this.ponytail.rotation.set(pose.hair + flutter * 4, 0, flutter * 3);

    this.weapon.group.position.set(...SKY_POSE.slung);
    this.weapon.group.quaternion.setFromEuler(slungTilt);

    this.mesh.updateMatrixWorld(true);
    this.mesh.getWorldQuaternion(meshQuat).invert();
    this.bone("chest").getWorldQuaternion(chestQuat).premultiply(meshQuat);
    for (const side of ["L", "R"] as const) {
      const m = side === "L" ? 1 : -1;
      const mirror = (v: Point3): THREE.Vector3 => new THREE.Vector3(v[0] * m, v[1], v[2]);
      const out = side === "L" ? OUT_L : OUT_R;
      const palm = mirror(pose.palm);
      const upperWorld = frame(out, REST_PALM, mirror(pose.upperArm), palm, new THREE.Quaternion());
      const foreWorld = frame(out, REST_PALM, mirror(pose.foreArm).addScaledVector(Y_AXIS, flutter), palm, new THREE.Quaternion());
      this.bone(`upperArm${side}`).quaternion.copy(chestQuat).invert().multiply(upperWorld);
      this.bone(`foreArm${side}`).quaternion.copy(upperWorld).invert().multiply(foreWorld);
      this.bone(`hand${side}`).quaternion.identity();
      this.bone(`fingers${side}`).rotation.set(0, 0, (side === "L" ? -1 : 1) * pose.fingerCurl);
    }
  }

  /**
   * Places the rifle where the aim points, then reaches each hand to it: the right hand to the
   * grip, the left under the handguard. The elbows follow from the arm lengths.
   */
  private poseRifleAndArms(drop: number, move: number): void {
    // The rifle turns about the shoulder to aim up and down, and rides the body's bob.
    const pivot = p1.set(...RIFLE_HOLD.pivot);
    const aim = q1.setFromAxisAngle(X_AXIS, -this.pitch);
    const grip = p2.set(...RIFLE_HOLD.grip).sub(pivot).applyQuaternion(aim).add(pivot);
    grip.y -= drop - Math.sin(this.runPhase * 2) * 0.012 * move;
    grip.addScaledVector(p3.set(0, 0, -1).applyQuaternion(aim), this.recoil);
    this.weapon.group.position.copy(grip);
    this.weapon.group.quaternion.copy(aim);

    this.mesh.updateMatrixWorld(true);
    toModel.copy(this.mesh.matrixWorld).invert();
    this.mesh.getWorldQuaternion(meshQuat).invert();
    this.bone("chest").getWorldQuaternion(chestQuat).premultiply(meshQuat); // chest, in model space
    for (const side of ["L", "R"] as const) {
      const fingers = new THREE.Vector3(...(side === "R" ? RIFLE_HOLD.rightFingers : RIFLE_HOLD.leftFingers)).applyQuaternion(aim);
      const palm = new THREE.Vector3(...(side === "R" ? RIFLE_HOLD.rightPalm : RIFLE_HOLD.leftPalm)).applyQuaternion(aim);
      const upper = this.bone(`upperArm${side}`);
      const shoulder = upper.getWorldPosition(new THREE.Vector3()).applyMatrix4(toModel);
      // The right hand always holds the grip; the left hand's place depends on the gun.
      const wrist = (side === "R" ? new THREE.Vector3(...RIFLE.rightWrist) : this.weapon.leftWrist.clone()).applyQuaternion(aim).add(grip);
      const pole = new THREE.Vector3(...(side === "R" ? RIFLE_HOLD.rightElbowPole : RIFLE_HOLD.leftElbowPole)).add(shoulder);
      const elbow = solveElbow(shoulder, wrist, pole, this.upperArm, this.foreArm);
      const out = side === "L" ? OUT_L : OUT_R;
      // The palm direction is shared down the arm, so the forearm carries the twist.
      const upperWorld = frame(out, REST_PALM, elbow.clone().sub(shoulder), palm, new THREE.Quaternion());
      const foreWorld = frame(out, REST_PALM, wrist.clone().sub(elbow), palm, new THREE.Quaternion());
      const handWorld = frame(out, REST_PALM, fingers, palm, new THREE.Quaternion());
      upper.quaternion.copy(chestQuat).invert().multiply(upperWorld);
      this.bone(`foreArm${side}`).quaternion.copy(upperWorld).invert().multiply(foreWorld);
      this.bone(`hand${side}`).quaternion.copy(foreWorld).invert().multiply(handWorld);
      // Curl the fingers towards the palm, around the rifle.
      this.bone(`fingers${side}`).rotation.set(0, 0, side === "L" ? -RIFLE_HOLD.fingerCurl : RIFLE_HOLD.fingerCurl);
    }
  }
}

/**
 * Two-bone inverse kinematics: where the elbow goes so that an upper arm of length `a` from
 * the shoulder and a forearm of length `b` end at the wrist, bending towards `pole`.
 * If the wrist is out of reach the arm points straight at it.
 */
function solveElbow(shoulder: THREE.Vector3, wrist: THREE.Vector3, pole: THREE.Vector3, a: number, b: number): THREE.Vector3 {
  const toWrist = wrist.clone().sub(shoulder);
  const d = Math.min(Math.max(toWrist.length(), Math.abs(a - b) + 1e-4), a + b - 1e-4);
  const dir = toWrist.normalize();
  // Law of cosines: the angle at the shoulder between the arm and the shoulder-wrist line.
  const cos = (a * a + d * d - b * b) / (2 * a * d);
  const along = a * cos;
  const out = Math.sqrt(Math.max(0, a * a - along * along));
  const bendDir = pole.clone().sub(shoulder);
  bendDir.addScaledVector(dir, -bendDir.dot(dir));
  if (bendDir.lengthSq() < 1e-8) bendDir.copy(DOWN);
  bendDir.normalize();
  return shoulder.clone().addScaledVector(dir, along).addScaledVector(bendDir, out);
}
