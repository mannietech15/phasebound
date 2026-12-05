import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CharacterDef } from "../characters";
import { AIR_POSE, BODY_REGIONS, BODY_RIG, type Point3, RIFLE_POSE, RUN_CYCLE, SKIN_FALLOFF, SUIT_RECOLOUR } from "../config";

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
  | `upperArm${Side}` | `foreArm${Side}` | `hand${Side}`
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
      { name: `hand${side}`, parent: `foreArm${side}`, start: point(r.wrist, sign), end: point(r.fingertip, sign) },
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
  if (v.y > g.armBottom && ax > g.armInner) return ["chest", `upperArm${side}`, `foreArm${side}`, `hand${side}`];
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

const tmpQuat = new THREE.Quaternion();
const swingQuat = new THREE.Quaternion();
const axis = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);

/** One fighter's posable body: its own skeleton and material over the shared geometry. */
export class Body {
  readonly mesh: THREE.SkinnedMesh;
  readonly material: THREE.MeshStandardMaterial;
  private readonly bones: THREE.Bone[];
  /** Turns each leg from its T-pose angle (feet apart) to standing straight. */
  private readonly legStraighten: Record<Side, THREE.Quaternion>;
  /** World-space arm directions for the rifle hold, from the T-pose. */
  private readonly armAim: Record<`${"upper" | "fore"}${Side}`, THREE.Quaternion>;
  private runPhase = 0;
  private runAmount = 0;
  private airAmount = 0;
  private time = 0;

  constructor(model: BodyModel, def: CharacterDef) {
    this.material = model.material.clone();
    if (def.suit) recolour(this.material, def.suit);
    this.bones = SPECS.map((spec) => {
      const bone = new THREE.Bone();
      bone.name = spec.name;
      return bone;
    });
    SPECS.forEach((spec, i) => {
      const bone = this.bones[i]!;
      if (spec.parent) {
        const parentSpec = SPECS[index(spec.parent)]!;
        bone.position.subVectors(spec.start, parentSpec.start);
        this.bones[index(spec.parent)]!.add(bone);
      } else {
        bone.position.copy(spec.start);
      }
    });
    this.mesh = new THREE.SkinnedMesh(model.geometry, this.material);
    this.mesh.add(this.bones[index("hips")]!);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh.castShadow = true;
    // The geometry belongs to the shared model, so clearing a match mustn't free it.
    this.mesh.userData.sharedGeometry = true;

    const legDir = (sign: 1 | -1): THREE.Vector3 => point(BODY_RIG.ankle, sign).sub(point(BODY_RIG.hip, sign)).normalize();
    const standing = (sign: 1 | -1): THREE.Vector3 => new THREE.Vector3(Math.sin(RUN_CYCLE.stance) * sign, -1, 0).normalize();
    this.legStraighten = {
      L: new THREE.Quaternion().setFromUnitVectors(legDir(1), standing(1)),
      R: new THREE.Quaternion().setFromUnitVectors(legDir(-1), standing(-1)),
    };
    const turn = (from: THREE.Vector3, to: Point3): THREE.Quaternion =>
      new THREE.Quaternion().setFromUnitVectors(from, point(to).normalize());
    const outL = new THREE.Vector3(1, 0, 0);
    const outR = new THREE.Vector3(-1, 0, 0);
    this.armAim = {
      upperL: turn(outL, RIFLE_POSE.leftUpperArm),
      foreL: turn(outL, RIFLE_POSE.leftForearm),
      upperR: turn(outR, RIFLE_POSE.rightUpperArm),
      foreR: turn(outR, RIFLE_POSE.rightForearm),
    };
  }

  bone(name: BoneName): THREE.Bone {
    return this.bones[index(name)]!;
  }

  /**
   * Poses the body for this frame. `moved` is how far the fighter travelled since the last
   * frame, in the body's own space (+z forward), and `maxSpeed` its run speed.
   */
  pose(moved: THREE.Vector3, frameTime: number, maxSpeed: number, airborne: boolean): void {
    this.time += frameTime;
    const distance = Math.hypot(moved.x, moved.z);
    const speed = frameTime > 0 ? distance / frameTime : 0;
    const blend = (current: number, target: number, rate: number): number =>
      current + (target - current) * Math.min(1, rate * frameTime);
    this.runAmount = blend(this.runAmount, airborne ? 0 : Math.min(1, speed / maxSpeed), RUN_CYCLE.blendRate);
    this.airAmount = blend(this.airAmount, airborne ? 1 : 0, AIR_POSE.blendRate);
    // The cycle advances with distance covered on the ground, so faster running = faster steps.
    if (!airborne) this.runPhase = (this.runPhase + (distance / RUN_CYCLE.strideLength) * Math.PI * 2) % (Math.PI * 2);
    const run = this.runAmount;
    const air = this.airAmount;

    // Legs swing around the axis across the direction of travel, so strafing steps sideways.
    if (distance > 1e-5) axis.set(moved.z, 0, -moved.x).normalize();
    else axis.set(1, 0, 0);
    for (const [side, offset] of [["L", 0], ["R", Math.PI]] as const) {
      // Each leg runs the same cycle half a turn apart. sin > 0: thigh ahead of the body.
      // cos > 0: the leg is swinging forward, off the ground.
      const phase = this.runPhase + offset;
      const thighForward = Math.sin(phase) * RUN_CYCLE.legSwing * run + AIR_POSE.thighs * air;
      const swinging = Math.max(0, Math.cos(phase + RUN_CYCLE.kneeLead));
      const knee = (swinging * RUN_CYCLE.kneeBend + RUN_CYCLE.stanceBend) * run + AIR_POSE.knees * air;
      const thigh = this.bone(`thigh${side}`);
      // A positive turn about `axis` moves the foot backwards, so forward is negative.
      swingQuat.setFromAxisAngle(axis, -thighForward);
      thigh.quaternion.copy(swingQuat).multiply(this.legStraighten[side]);
      // Knees only bend one way: the foot goes back and up.
      const shin = this.bone(`shin${side}`);
      shin.quaternion.setFromAxisAngle(X_AXIS, knee);
      // Keep the foot level: undo the rotations above it.
      this.bone(`foot${side}`).quaternion.copy(tmpQuat.copy(thigh.quaternion).multiply(shin.quaternion).invert());
    }

    // Lowest when a foot is planted under the body, highest between steps.
    const hips = this.bone("hips");
    hips.position.y = BODY_RIG.hips[1] - Math.abs(Math.cos(this.runPhase)) * RUN_CYCLE.hipBob * run;
    this.bone("spine").rotation.set(RUN_CYCLE.lean * run, Math.sin(this.runPhase) * RUN_CYCLE.torsoTwist * run, 0);
    const breathing = Math.sin(this.time * RUN_CYCLE.breathRate * Math.PI * 2) * RUN_CYCLE.breath * (1 - run);
    const chest = this.bone("chest");
    chest.rotation.set(-breathing, -this.bone("spine").rotation.y, 0);

    // Arms hold the rifle: world-space aims, turned into rotations relative to the chest.
    const chestWorld = tmpQuat.copy(this.bone("spine").quaternion).multiply(chest.quaternion);
    for (const side of ["L", "R"] as const) {
      const upper = this.bone(`upperArm${side}`);
      upper.quaternion.copy(chestWorld).invert().multiply(this.armAim[`upper${side}`]);
      this.bone(`foreArm${side}`).quaternion.copy(this.armAim[`upper${side}`]).invert().multiply(this.armAim[`fore${side}`]);
      this.bone(`hand${side}`).quaternion.identity();
    }
  }

  /** The right hand's position in the fighter group's space, to place the gun. */
  rightHand(target: THREE.Vector3, group: THREE.Object3D): THREE.Vector3 {
    this.mesh.updateMatrixWorld(true);
    return group.worldToLocal(this.bone("handR").getWorldPosition(target));
  }
}
