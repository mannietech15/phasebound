import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CANOPY } from "../config";

/**
 * The parachute: a ram-air wing (the rectangular kind that flies forward and steers) made of
 * cells along an arc, alternating red and black, with a glowing seam between cells in the
 * fighter's accent colour and lines down to the harness. Its origin is at the fighter's feet,
 * so it simply rides in the fighter's group. The geometry is made once and shared.
 */

interface CanopyGeometry {
  cloth: THREE.BufferGeometry;
  dark: THREE.BufferGeometry;
  seams: THREE.BufferGeometry;
  lines: THREE.BufferGeometry;
}

let shared: CanopyGeometry | null = null;

function build(): CanopyGeometry {
  const { span, chord, thickness, cells, arc, height, forward, harness } = CANOPY;
  const radius = span / arc;
  const cellWidth = span / cells;
  // A point on the wing's arc: its angle from the middle, how far below the wing's surface,
  // and how far forward.
  const onArc = (angle: number, below: number, z: number): THREE.Vector3 => new THREE.Vector3(
    Math.sin(angle) * (radius - below),
    height - radius + Math.cos(angle) * (radius - below),
    forward + z,
  );
  const cloth: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const seams: THREE.BufferGeometry[] = [];
  const lines: number[] = [];
  for (let i = 0; i < cells; i++) {
    const angle = ((i + 0.5) / cells - 0.5) * arc;
    const centre = onArc(angle, 0, 0);
    // The leading edge sits a little lower than the trailing edge, as a wing flies.
    const cell = new THREE.BoxGeometry(cellWidth * 1.01, thickness, chord).rotateX(-0.08).rotateZ(-angle);
    cell.translate(centre.x, centre.y, centre.z);
    (i % 2 === 0 ? cloth : dark).push(cell);
    if (i > 0) {
      const edge = ((i / cells) - 0.5) * arc;
      const at = onArc(edge, 0, 0);
      seams.push(new THREE.BoxGeometry(0.05, thickness * 1.08, chord * 1.01).rotateX(-0.08).rotateZ(-edge)
        .translate(at.x, at.y, at.z));
    }
    // Two lines from under each cell, front and back, down to the harness on that side.
    const side = centre.x >= 0 ? 1 : -1;
    for (const z of [chord * 0.35, -chord * 0.3]) {
      const top = onArc(angle, thickness / 2, z);
      lines.push(top.x, top.y, top.z, harness[0] * side, harness[1], harness[2]);
    }
  }
  const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
    if (!g) throw new Error("Canopy parts don't match");
    return g;
  };
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  return { cloth: merge(cloth), dark: merge(dark), seams: merge(seams), lines: lineGeometry };
}

export class Canopy {
  readonly group = new THREE.Group();
  private readonly wing = new THREE.Group();

  constructor(accent: number) {
    shared ??= build();
    const cloth = new THREE.Mesh(shared.cloth, new THREE.MeshStandardMaterial({ color: CANOPY.cloth, roughness: 0.75 }));
    const dark = new THREE.Mesh(shared.dark, new THREE.MeshStandardMaterial({ color: CANOPY.dark, roughness: 0.8 }));
    const seams = new THREE.Mesh(shared.seams, new THREE.MeshBasicMaterial({ color: accent }));
    const lines = new THREE.LineSegments(shared.lines, new THREE.LineBasicMaterial({ color: 0x2a2428 }));
    cloth.castShadow = true;
    dark.castShadow = true;
    for (const o of [cloth, dark, seams, lines]) o.userData.sharedGeometry = true;
    this.wing.add(cloth, dark, seams);
    this.group.add(this.wing, lines);
    this.group.visible = false;
  }

  /**
   * `open` is how far the parachute has opened (0 to 1): the wing unfurls sideways from a
   * bundle and rises into place. `time` drives a gentle breathing of the cloth.
   */
  update(open: number, time: number): void {
    this.group.visible = open > 0;
    if (!this.group.visible) return;
    const eased = 1 - (1 - open) ** 3;
    this.group.scale.set(0.12 + 0.88 * eased, 0.35 + 0.65 * eased, 0.5 + 0.5 * eased);
    this.wing.rotation.z = Math.sin(time * 0.9) * 0.03;
    this.wing.position.y = Math.sin(time * 1.7) * 0.05;
  }
}
