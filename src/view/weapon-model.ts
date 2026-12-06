import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { WEAPON_HOLD } from "../config";
import type { WeaponId } from "../weapons";

/**
 * The five guns, original designs built from simple shapes: grounded human weapons with one
 * glowing ember cell each (docs/02-art-direction.md#weapons). Every model has its origin at the
 * pistol grip (where the right hand holds it), +z down the barrel and +y up, so the same hand
 * rig holds them all. `WEAPON_HOLD` in config.ts gives each muzzle and support-hand point.
 */

function box(w: number, h: number, l: number, x: number, y: number, z: number, tilt = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l);
  if (tilt) g.rotateX(tilt);
  return g.translate(x, y, z);
}

function tube(r: number, l: number, y: number, z: number, sides = 10): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, l, sides).rotateX(Math.PI / 2).translate(0, y, z);
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  if (!geometry) throw new Error("Weapon parts don't match");
  return geometry;
}

/** Each gun's parts: dark metal, the body (polymer or wood), and the glowing cell. */
interface Parts {
  metal: THREE.BufferGeometry[];
  body: THREE.BufferGeometry[];
  glow: THREE.BufferGeometry[];
  bodyColour: number;
}

const SHAPES: Record<WeaponId, () => Parts> = {
  // Assault rifle: the original rifle, with a cell in the stock.
  talon: () => ({
    metal: [
      box(0.062, 0.085, 0.36, 0, 0.055, 0.06), // receiver
      tube(0.014, 0.34, 0.07, 0.42), // barrel
      tube(0.022, 0.07, 0.07, 0.6, 8), // muzzle brake
      box(0.026, 0.012, 0.3, 0, 0.103, 0.06), // top rail
      tube(0.024, 0.15, 0.15, 0.06, 12), // scope tube
      box(0.03, 0.04, 0.03, 0, 0.12, 0.01), // scope mounts
      box(0.03, 0.04, 0.03, 0, 0.12, 0.11),
      box(0.03, 0.16, 0.075, 0, -0.06, 0.14, 0.18), // magazine
    ],
    body: [
      box(0.07, 0.075, 0.24, 0, 0.055, 0.34), // handguard
      box(0.038, 0.115, 0.05, 0, -0.045, -0.005, -0.3), // pistol grip
      box(0.05, 0.075, 0.2, 0, 0.045, -0.2), // stock
      box(0.055, 0.12, 0.035, 0, 0.03, -0.31), // butt pad
      box(0.03, 0.03, 0.12, 0, 0.0, -0.13, -0.25), // stock brace
    ],
    glow: [box(0.052, 0.03, 0.08, 0, 0.06, -0.2)],
    bodyColour: 0x3b3833,
  }),
  // SMG: short and boxy, a vertical foregrip, a long thin magazine, a folded wire stock.
  hornet: () => ({
    metal: [
      box(0.058, 0.09, 0.26, 0, 0.055, 0.08), // receiver
      tube(0.016, 0.12, 0.06, 0.32), // barrel stub
      tube(0.026, 0.06, 0.06, 0.38, 8), // muzzle can
      box(0.024, 0.01, 0.2, 0, 0.105, 0.08), // top rail
      box(0.022, 0.21, 0.045, 0, -0.1, 0.12, 0.05), // magazine
      box(0.012, 0.012, 0.22, 0.03, 0.03, -0.1), // wire stock
      box(0.012, 0.012, 0.22, -0.03, 0.03, -0.1),
      box(0.07, 0.05, 0.012, 0, 0.03, -0.21),
    ],
    body: [
      box(0.064, 0.07, 0.12, 0, 0.05, 0.25), // handguard
      box(0.036, 0.11, 0.045, 0, -0.045, -0.005, -0.3), // grip
      box(0.03, 0.1, 0.035, 0, -0.035, 0.22), // foregrip
      box(0.04, 0.035, 0.045, 0, 0.125, 0.06), // red-dot sight housing
    ],
    glow: [box(0.026, 0.02, 0.006, 0, 0.13, 0.085)],
    bodyColour: 0x2f2a2c,
  }),
  // Shotgun: a long barrel over a magazine tube, a pump, a solid wooden-coloured stock.
  breaker: () => ({
    metal: [
      box(0.06, 0.08, 0.3, 0, 0.055, 0.05), // receiver
      tube(0.02, 0.5, 0.08, 0.48), // barrel
      tube(0.016, 0.42, 0.035, 0.42), // magazine tube
      tube(0.026, 0.05, 0.08, 0.72, 10), // muzzle
      box(0.012, 0.016, 0.02, 0, 0.11, 0.7), // bead sight
    ],
    body: [
      box(0.062, 0.06, 0.16, 0, 0.03, 0.38), // pump
      box(0.04, 0.12, 0.05, 0, -0.045, -0.01, -0.35), // grip
      box(0.05, 0.08, 0.26, 0, 0.035, -0.22, 0.06), // stock
      box(0.054, 0.13, 0.03, 0, 0.02, -0.36), // butt pad
    ],
    glow: [box(0.064, 0.012, 0.12, 0, 0.062, 0.38)],
    bodyColour: 0x5a3d2a,
  }),
  // Marksman rifle: long fluted barrel, a big scope, a cheek rest and a folded bipod.
  longwatch: () => ({
    metal: [
      box(0.062, 0.085, 0.4, 0, 0.055, 0.07), // receiver
      tube(0.015, 0.6, 0.07, 0.56), // barrel
      tube(0.026, 0.08, 0.07, 0.88, 6), // muzzle brake
      tube(0.03, 0.3, 0.16, 0.08, 14), // scope tube
      tube(0.04, 0.06, 0.16, 0.24, 14), // objective bell
      tube(0.034, 0.05, 0.16, -0.08, 14), // eyepiece
      box(0.03, 0.04, 0.03, 0, 0.12, 0.02), // scope mounts
      box(0.03, 0.04, 0.03, 0, 0.12, 0.15),
      box(0.03, 0.12, 0.07, 0, -0.045, 0.14, 0.12), // short magazine
      box(0.01, 0.01, 0.2, 0.025, 0.0, 0.42), // folded bipod legs
      box(0.01, 0.01, 0.2, -0.025, 0.0, 0.42),
    ],
    body: [
      box(0.072, 0.08, 0.3, 0, 0.05, 0.4), // handguard
      box(0.04, 0.12, 0.05, 0, -0.045, -0.005, -0.3), // grip
      box(0.055, 0.09, 0.26, 0, 0.04, -0.22), // stock
      box(0.04, 0.03, 0.14, 0, 0.1, -0.18), // cheek rest
      box(0.058, 0.13, 0.035, 0, 0.025, -0.36), // butt pad
    ],
    glow: [box(0.008, 0.008, 0.008, 0, 0.16, -0.106), box(0.074, 0.01, 0.1, 0, 0.09, 0.42)],
    bodyColour: 0x2c3034,
  }),
  // Sidearm: a heavy pistol with a squared slide.
  lynx: () => ({
    metal: [
      box(0.036, 0.04, 0.2, 0, 0.075, 0.09), // slide
      tube(0.01, 0.03, 0.075, 0.195, 8), // muzzle
      box(0.008, 0.012, 0.012, 0, 0.1, 0.17), // front sight
      box(0.03, 0.012, 0.012, 0, 0.1, 0.0), // rear sight
    ],
    body: [
      box(0.032, 0.03, 0.17, 0, 0.042, 0.08), // frame
      box(0.034, 0.12, 0.05, 0, -0.03, -0.0, -0.22), // grip
      box(0.01, 0.025, 0.05, 0, 0.01, 0.06), // trigger guard
    ],
    glow: [box(0.038, 0.008, 0.05, 0, 0.06, 0.14)],
    bodyColour: 0x2a2a2e,
  }),
};

export interface WeaponModel {
  readonly group: THREE.Group;
  /** The muzzle and the support hand's wrist, in the gun's own space. */
  readonly muzzle: THREE.Vector3;
  readonly leftWrist: THREE.Vector3;
}

/** One gun: three meshes (metal, body, glowing cell), the cell in the fighter's accent colour. */
export function createWeapon(id: WeaponId, accent: number): WeaponModel {
  const parts = SHAPES[id]();
  const group = new THREE.Group();
  const metal = new THREE.Mesh(merged(parts.metal), new THREE.MeshStandardMaterial({
    color: 0x2b2e33, metalness: 0.75, roughness: 0.38,
  }));
  const body = new THREE.Mesh(merged(parts.body), new THREE.MeshStandardMaterial({
    color: parts.bodyColour, metalness: 0.05, roughness: 0.7,
  }));
  const glow = new THREE.Mesh(merged(parts.glow), new THREE.MeshStandardMaterial({
    color: accent, emissive: accent, emissiveIntensity: 0.55, roughness: 0.4,
  }));
  for (const mesh of [metal, body, glow]) mesh.castShadow = true;
  group.add(metal, body, glow);
  const hold = WEAPON_HOLD[id];
  return { group, muzzle: new THREE.Vector3(...hold.muzzle), leftWrist: new THREE.Vector3(...hold.leftWrist) };
}
