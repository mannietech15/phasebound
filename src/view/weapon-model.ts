import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RIFLE } from "../config";

/**
 * The rifle every fighter carries until P2's weapon families arrive: an original design built
 * from simple shapes. Its origin is the pistol grip (where the right hand holds it), +z runs
 * down the barrel and +y is up. `RIFLE` in config.ts gives the points the hands and the
 * muzzle flash use.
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
  if (!geometry) throw new Error("Rifle parts don't match");
  return geometry;
}

const metalParts = (): THREE.BufferGeometry[] => [
  box(0.062, 0.085, 0.36, 0, 0.055, 0.06), // receiver
  tube(0.014, 0.34, 0.07, 0.42), // barrel
  tube(0.022, 0.07, 0.07, 0.6, 8), // muzzle brake
  box(0.026, 0.012, 0.3, 0, 0.103, 0.06), // top rail
  tube(0.024, 0.15, 0.15, 0.06, 12), // scope tube
  box(0.03, 0.04, 0.03, 0, 0.12, 0.01), // scope mounts
  box(0.03, 0.04, 0.03, 0, 0.12, 0.11),
  box(0.03, 0.16, 0.075, 0, -0.06, 0.14, 0.18), // magazine
];

const polymerParts = (): THREE.BufferGeometry[] => [
  box(0.07, 0.075, 0.24, 0, 0.055, 0.34), // handguard
  box(0.038, 0.115, 0.05, 0, -0.045, -0.005, -0.3), // pistol grip
  box(0.05, 0.075, 0.2, 0, 0.045, -0.2), // stock
  box(0.055, 0.12, 0.035, 0, 0.03, -0.31), // butt pad
  box(0.03, 0.03, 0.12, 0, 0.0, -0.13, -0.25), // stock brace
];

/** One rifle: two meshes (metal and polymer) plus a stripe in the fighter's colour. */
export function createRifle(accent: number): THREE.Group {
  const group = new THREE.Group();
  const metal = new THREE.Mesh(merged(metalParts()), new THREE.MeshStandardMaterial({
    color: 0x2b2e33, metalness: 0.75, roughness: 0.38,
  }));
  const polymer = new THREE.Mesh(merged(polymerParts()), new THREE.MeshStandardMaterial({
    color: 0x3b3833, metalness: 0.05, roughness: 0.75,
  }));
  const stripe = new THREE.Mesh(box(0.072, 0.012, 0.2, 0, 0.075, 0.34), new THREE.MeshStandardMaterial({
    color: accent, emissive: accent, emissiveIntensity: 0.25, roughness: 0.5,
  }));
  for (const mesh of [metal, polymer, stripe]) mesh.castShadow = true;
  group.add(metal, polymer, stripe);
  return group;
}

/** The muzzle, in the rifle's own space. */
export const RIFLE_MUZZLE = new THREE.Vector3(...RIFLE.muzzle);
