import * as THREE from "three";
import { DROPSHIP } from "../config";
import { createRng, type Rng } from "../sim/rng";

/**
 * The *Cindral*, the alien dropship (docs/07-match-flow.md#the-dropship-the-cindral): a long
 * seed-pod hull of dark ceramic plates with glowing ember seams, no wings and no jets, and three
 * rings floating around its tail that spin and glow brighter under thrust. Our own design.
 * Its origin is the middle of the hull and +z is the nose.
 */

/** The hull's radius at `z` (m from the middle, + towards the nose). A pod: blunt nose, long taper to the tail. */
export function hullRadius(z: number): number {
  const t = THREE.MathUtils.clamp(z / DROPSHIP.length + 0.5, 0, 1); // 0 tail, 1 nose
  // Most of the width sits forward of the middle, like a seed.
  const shape = Math.sin(Math.PI * t ** 1.35) ** 0.6;
  return DROPSHIP.radius * shape;
}

/**
 * The hull plates (colour) and seams (glow) as two canvases. The lathe's texture runs around the
 * hull across (u: 0 is the belly, 0.5 the spine) and along it down the page (v: 0 tail, 1 nose).
 */
function hullTextures(rng: Rng): { plates: THREE.CanvasTexture; seams: THREE.CanvasTexture } {
  const w = 1024;
  const h = 1024;
  const plates = document.createElement("canvas");
  const seams = document.createElement("canvas");
  plates.width = seams.width = w;
  plates.height = seams.height = h;
  const p = plates.getContext("2d");
  const s = seams.getContext("2d");
  if (!p || !s) throw new Error("No 2D canvas");
  s.fillStyle = "#000";
  s.fillRect(0, 0, w, h);

  // Plates: bands along the hull, each split into panels of uneven length, each a slightly
  // different tone, with a faint grain. The ceramic reads as tiles, not a single shell.
  const bands = 16;
  for (let b = 0; b < bands; b++) {
    const x0 = (b / bands) * w;
    let y = 0;
    while (y < h) {
      const length = 40 + rng() * 110;
      const tone = 34 + Math.floor(rng() * 16);
      p.fillStyle = `rgb(${tone + 3},${tone},${tone + 2})`;
      p.fillRect(x0, y, w / bands, length);
      // A darker edge on every plate, then a glowing seam on some of them.
      p.fillStyle = "rgba(0,0,0,0.55)";
      p.fillRect(x0, y, w / bands, 3);
      if (rng() < 0.35) {
        s.fillStyle = `rgba(255,255,255,${0.35 + rng() * 0.5})`;
        s.fillRect(x0 + 2, y, w / bands - 4, 2);
      }
      y += length;
    }
    p.fillStyle = "rgba(0,0,0,0.6)";
    p.fillRect(x0, 0, 3, h);
  }
  for (let i = 0; i < 9000; i++) {
    p.fillStyle = `rgba(${rng() < 0.5 ? "255,255,255" : "0,0,0"},0.05)`;
    p.fillRect(rng() * w, rng() * h, 2, 2);
  }

  // The long seams: either side of the spine and the belly, and two along the flanks.
  for (const u of [0.06, 0.94, 0.44, 0.56, 0.25, 0.75]) {
    s.fillStyle = "rgba(255,255,255,0.9)";
    s.fillRect(u * w - 2, h * 0.08, 4, h * 0.84);
  }
  // Rings of light around the hull near the nose and ahead of the rings.
  for (const v of [0.9, 0.84, 0.36]) {
    s.fillStyle = "rgba(255,255,255,0.8)";
    s.fillRect(0, v * h, w, 4);
  }
  // The drop gates down the belly: a strip of hexagons that glow from inside.
  const hexR = 13;
  for (let v = 0.32; v < 0.74; v += (hexR * 1.8) / h) {
    for (const u of [0.0, 0.03, 0.97, 1.0]) {
      const cx = u * w;
      const cy = v * h + (u === 0.03 || u === 0.97 ? hexR * 0.9 : 0);
      s.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        s.lineTo(cx + Math.cos(a) * hexR, cy + Math.sin(a) * hexR);
      }
      s.closePath();
      s.fillStyle = "rgba(255,255,255,0.55)";
      s.fill();
      s.strokeStyle = "rgba(255,255,255,1)";
      s.lineWidth = 2;
      s.stroke();
    }
  }

  const make = (canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = 4;
    return texture;
  };
  return { plates: make(plates, true), seams: make(seams, true) };
}

export class Dropship {
  readonly group = new THREE.Group();
  private readonly rings: { group: THREE.Group; spin: number }[] = [];
  private readonly glow: THREE.MeshStandardMaterial[] = [];
  private readonly beacons: THREE.Mesh[] = [];
  private time = 0;

  constructor() {
    const rng = createRng(0xc1d7a1);
    const { plates, seams } = hullTextures(rng);

    // The hull: a profile spun around the long axis, then flattened a little.
    const profile: THREE.Vector2[] = [];
    const steps = 56;
    for (let i = 0; i <= steps; i++) {
      const z = (i / steps - 0.5) * DROPSHIP.length;
      profile.push(new THREE.Vector2(Math.max(0.02, hullRadius(z)), z));
    }
    // The lathe spins around y; turning it so y becomes +z puts the belly (u = 0) underneath.
    const hullGeometry = new THREE.LatheGeometry(profile, 48).rotateX(Math.PI / 2).scale(1, DROPSHIP.squash, 1);
    const hullMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: plates, emissive: DROPSHIP.seam, emissiveMap: seams, emissiveIntensity: 1.6,
      metalness: 0.2, roughness: 0.55,
    });
    this.glow.push(hullMaterial);
    this.group.add(new THREE.Mesh(hullGeometry, hullMaterial));

    // A raised spine along the top, and a keel underneath, for a sharper silhouette.
    const ridgeMaterial = new THREE.MeshStandardMaterial({ color: DROPSHIP.hull, metalness: 0.5, roughness: 0.35 });
    const spine = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, DROPSHIP.length * 0.55, 4, 10).rotateX(Math.PI / 2), ridgeMaterial);
    spine.position.set(0, DROPSHIP.radius * DROPSHIP.squash * 0.97, 4);
    spine.scale.set(1, 1.6, 1);
    this.group.add(spine);

    // The eye: a band of light wrapped around the nose.
    const eyeMaterial = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: DROPSHIP.seam, emissiveIntensity: 3 });
    this.glow.push(eyeMaterial);
    const noseZ = DROPSHIP.length * 0.43;
    const eye = new THREE.Mesh(new THREE.TorusGeometry(hullRadius(noseZ) * 1.01, 0.16, 6, 48), eyeMaterial);
    eye.position.z = noseZ;
    eye.scale.y = DROPSHIP.squash;
    this.group.add(eye);

    // Three rings floating around the tail, each with glowing nodes so you see them turn.
    const ringMaterial = new THREE.MeshStandardMaterial({ color: DROPSHIP.hull, metalness: 0.6, roughness: 0.3 });
    const ringGlow = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: DROPSHIP.seam, emissiveIntensity: 2.2 });
    this.glow.push(ringGlow);
    for (const spec of DROPSHIP.rings) {
      const radius = hullRadius(spec.at) + DROPSHIP.ringGap;
      const ring = new THREE.Group();
      ring.position.z = spec.at;
      const band = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.6, 10, 72), ringMaterial);
      band.scale.z = 2.2; // deeper than thick, like a collar
      const inner = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.55, 0.14, 6, 72), ringGlow);
      ring.add(band, inner);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const node = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.8), ringGlow);
        node.position.set(Math.cos(a) * (radius + 0.6), Math.sin(a) * (radius + 0.6), 0);
        node.rotation.z = a;
        ring.add(node);
      }
      this.rings.push({ group: ring, spin: spec.spin });
      this.group.add(ring);
    }

    // Blinking beacons: tail, nose and spine.
    const beaconMaterial = new THREE.MeshBasicMaterial({ color: 0xff2a22 });
    for (const at of [
      [0, 0, -DROPSHIP.length * 0.49],
      [0, DROPSHIP.radius * DROPSHIP.squash + 0.9, 18],
      [0, -DROPSHIP.radius * DROPSHIP.squash - 0.1, 6],
    ] as const) {
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), beaconMaterial);
      beacon.position.set(at[0], at[1], at[2]);
      this.beacons.push(beacon);
      this.group.add(beacon);
    }
  }

  /**
   * Spins the rings and pulses the seams. `thrust` (0 to 1) brightens everything: full when
   * the ship is pushing, settling to a steady glow.
   */
  animate(frameTime: number, thrust: number): void {
    this.time += frameTime;
    const boost = 1 + thrust * 1.2;
    for (const ring of this.rings) {
      ring.group.rotation.z += ring.spin * boost * frameTime;
      ring.group.position.y = Math.sin(this.time * 1.3 + ring.spin * 4) * 0.25;
    }
    const pulse = 0.85 + Math.sin(this.time * 2.2) * 0.15;
    this.glow.forEach((material, i) => {
      material.emissiveIntensity = (i === 0 ? 1.4 : 2.4) * pulse * boost;
    });
    const blink = this.time % 1.4 < 0.12;
    for (const beacon of this.beacons) beacon.visible = blink;
  }

  /** Frees the textures (the scene's dispose frees meshes and materials). */
  dispose(): void {
    const hull = this.glow[0];
    hull?.map?.dispose();
    hull?.emissiveMap?.dispose();
  }
}
