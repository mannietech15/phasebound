import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { VEHICLE, VEHICLE_LOOK as L } from "../config";

/**
 * The *Vanta*, PhaseBound's coupe: our own design. A low mid-engined wedge with a long sloping
 * nose, haunches over the rear wheels, a smoked-glass canopy with a painted roof, swan-neck
 * struts holding the rear wing, slit LED headlights, a full-width tail bar and a red glow
 * underneath.
 *
 * The body is lofted: about seventy rounded cross-sections along the car, each cut away
 * round the wheels, joined into one smooth shell. That is what makes it read as a car
 * rather than a stack of boxes.
 *
 * It's built as separate geometries, one per material, so every car on the island can be
 * drawn with a handful of instanced meshes (a few draw calls in all, not a few per car).
 * The origin is on the ground under the middle of the car, +z is the nose and +x its left
 * (the driver's side), like a fighter's model.
 */
export interface CarParts {
  /** The body shell, roof, mirrors and wing: tinted per car with its paint colour. */
  readonly paint: THREE.BufferGeometry;
  /** Livery stripes, sill blades, wing plates and brake calipers: tinted per car with its trim colour. */
  readonly accent: THREE.BufferGeometry;
  /** Dark parts with their own colours: grilles, splitter, diffuser, struts, exhausts. */
  readonly detail: THREE.BufferGeometry;
  readonly glass: THREE.BufferGeometry;
  /** Lights: drawn unlit, at full brightness. */
  readonly glow: THREE.BufferGeometry;
  /** One wheel, axle along x, centred on its hub, outer face towards +x. */
  readonly tyre: THREE.BufferGeometry;
  readonly rim: THREE.BufferGeometry;
  /** A flat square on the ground under the car, for the underglow's pool of light. */
  readonly pool: THREE.BufferGeometry;
}

/** Where the wheel hubs sit (left front, right front, left rear, right rear). */
export const WHEEL_SPOTS: readonly { x: number; z: number; front: boolean }[] = [
  { x: L.track, z: VEHICLE.wheelbase / 2, front: true },
  { x: -L.track, z: VEHICLE.wheelbase / 2, front: true },
  { x: L.track, z: -VEHICLE.wheelbase / 2, front: false },
  { x: -L.track, z: -VEHICLE.wheelbase / 2, front: false },
];

const HALF_LENGTH = VEHICLE.length / 2;
const WHEEL_Z = VEHICLE.wheelbase / 2;
const HUB = VEHICLE.wheelRadius;
const ARCH = VEHICLE.wheelRadius + L.archGap;
/** The inner wall of each wheel well, from the middle sideways. */
const WELL = L.track - L.tyreWidth / 2 - 0.07;
/** How square the body's cross-section is: 2 is an ellipse, higher is boxier. */
const SECTION_SHAPE = 2.5;
const CANOPY_SHAPE = 2.1;
const DARK = 0x0a0a0d;

// ── The body's lines, along the car (z from tail to nose) ─────────────────────────────────

type Knot = readonly [number, number];

/** A smooth curve through the knots (Catmull-Rom), read by z. */
function curve(knots: readonly Knot[]): (z: number) => number {
  const at = (i: number): Knot => knots[Math.max(0, Math.min(knots.length - 1, i))] ?? [0, 0];
  return (z) => {
    let i = 0;
    while (i < knots.length - 2 && z > at(i + 1)[0]) i++;
    const [z1, p1] = at(i);
    const [z2, p2] = at(i + 1);
    const p0 = at(i - 1)[1];
    const p3 = at(i + 2)[1];
    const t = THREE.MathUtils.clamp((z - z1) / (z2 - z1), 0, 1);
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  };
}

/** The top of the body down its middle: a short tail deck, the cabin, a long falling nose. */
const top = curve([[-2.25, 0.86], [-2.12, 0.99], [-1.6, 1.04], [-1.05, 1.02], [0.95, 0.97], [1.35, 0.92], [1.8, 0.78], [2.12, 0.6], [2.25, 0.5]]);
/** The underside: flat between the axles, lifting at the chin and the tail. */
const bottom = curve([[-2.25, 0.44], [-2.0, VEHICLE.clearance], [1.95, VEHICLE.clearance], [2.25, 0.38]]);
/** Half the width: a pinched waist between wide haunches, a nose that narrows. */
const halfWidth = curve([[-2.25, 0.9], [-2.05, 0.97], [-1.4, 1.0], [-0.4, 0.96], [0.6, 0.95], [1.4, 0.99], [1.9, 0.92], [2.25, 0.74]]);
/** The canopy's height above the body: a raked windscreen, then a long fastback. */
const roof = curve([[-1.12, 0], [-0.75, 0.2], [-0.25, 0.37], [0.25, 0.4], [0.62, 0.24], [1.0, 0]]);
const CANOPY_BACK = -1.12;
const CANOPY_FRONT = 1.0;

/** Where the wheel arches cut the body's side at z (bottom when there's no wheel here). */
function archCut(z: number): number {
  let y = bottom(z);
  for (const wheel of [WHEEL_Z, -WHEEL_Z]) {
    const d = z - wheel;
    if (Math.abs(d) < ARCH) y = Math.max(y, HUB + Math.sqrt(ARCH * ARCH - d * d));
  }
  return y;
}

/** The shoulder line, where the side turns over into the top. */
function belt(z: number): number {
  return Math.max(bottom(z) + (top(z) - bottom(z)) * 0.58, archCut(z) + 0.03);
}

/** A point on the body's upper curve, `phi` from 0 (the shoulder) to π/2 (the middle of the top). */
function upper(z: number, phi: number): { x: number; y: number } {
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  const lean = 1 - L.tumblehome * s;
  const b = belt(z);
  return {
    x: halfWidth(z) * lean * Math.pow(Math.max(0, c), 2 / SECTION_SHAPE),
    y: b + (top(z) - b) * Math.pow(Math.max(0, s), 2 / SECTION_SHAPE),
  };
}

/** The body's height at (x, z): the upper curve found by halving, for parts laid on top. */
function surfaceY(z: number, x: number): number {
  let lo = 0;
  let hi = Math.PI / 2;
  if (Math.abs(x) >= upper(z, 0).x) return belt(z);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (upper(z, mid).x > Math.abs(x)) lo = mid;
    else hi = mid;
  }
  return upper(z, (lo + hi) / 2).y;
}

// ── Lofting: cross-sections joined into a shell ───────────────────────────────────────────

interface SectionPoint {
  readonly x: number;
  readonly y: number;
  readonly colour: number;
}

/**
 * One cross-section of the body, the right half from the middle of the underside round to
 * the middle of the top. Round a wheel, the side steps in to the well's wall and back out
 * above the arch, and those faces are dark: that's the wheel well.
 */
function bodySection(z: number): SectionPoint[] {
  const floor = bottom(z);
  const cut = archCut(z);
  const b = belt(z);
  const shoulder = upper(z, 0).x;
  const low = shoulder * 0.95;
  const points: SectionPoint[] = [
    { x: 0, y: floor, colour: DARK },
    { x: WELL, y: floor, colour: DARK },
    { x: WELL, y: cut, colour: DARK },
    { x: low, y: cut, colour: DARK },
    { x: low, y: cut, colour: 0xffffff },
  ];
  for (let i = 1; i <= 3; i++) {
    const s = i / 3;
    points.push({ x: low + (shoulder - low) * Math.sin((s * Math.PI) / 2), y: cut + (b - cut) * s, colour: 0xffffff });
  }
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    const p = upper(z, (i / steps) * (Math.PI / 2));
    points.push({ x: i === steps ? 0 : p.x, y: p.y, colour: 0xffffff });
  }
  return points;
}

/** A right half-section mirrored into a full ring (the middle points are shared). */
function ring(half: readonly SectionPoint[]): SectionPoint[] {
  const out = [...half];
  for (let i = half.length - 2; i >= 1; i--) {
    const p = half[i];
    if (p) out.push({ x: -p.x, y: p.y, colour: p.colour });
  }
  return out;
}

/**
 * Joins rings at the given z positions into one smooth surface. `closed` joins each ring's
 * last point back to its first. Returns a non-indexed geometry with position, normal and colour.
 */
function loft(zs: readonly number[], section: (z: number) => SectionPoint[], closed: boolean): THREE.BufferGeometry {
  const rings = zs.map((z) => section(z));
  const width = rings[0]?.length ?? 0;
  const positions: number[] = [];
  const colours: number[] = [];
  const colour = new THREE.Color();
  rings.forEach((points, s) => {
    for (const p of points) {
      positions.push(p.x, p.y, zs[s] ?? 0);
      colour.setHex(p.colour);
      colours.push(colour.r, colour.g, colour.b);
    }
  });
  const index: number[] = [];
  const spans = closed ? width : width - 1;
  for (let s = 0; s < rings.length - 1; s++) {
    for (let j = 0; j < spans; j++) {
      const a = s * width + j;
      const b = s * width + ((j + 1) % width);
      const c = a + width;
      const d = b + width;
      index.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const flat = geometry.toNonIndexed();
  geometry.dispose();
  return flat;
}

/** A flat cap over a ring at z, facing forwards (+z) or backwards. */
function cap(z: number, half: readonly SectionPoint[], forwards: boolean, hex: number): THREE.BufferGeometry {
  const points = ring(half);
  const centre = { x: 0, y: points.reduce((sum, p) => sum + p.y, 0) / points.length };
  const positions: number[] = [];
  points.forEach((p, j) => {
    const q = points[(j + 1) % points.length] ?? p;
    const [first, second] = forwards ? [p, q] : [q, p];
    positions.push(centre.x, centre.y, z, first.x, first.y, z, second.x, second.y, z);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return colored(geometry, hex);
}

function stations(from: number, to: number, count: number): number[] {
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
}

/** The shell: the lofted body, its nose, and a dark tail panel for the lights. */
function shell(): { body: THREE.BufferGeometry; tail: THREE.BufferGeometry } {
  const zs = stations(-HALF_LENGTH, HALF_LENGTH, 72);
  const body = loft(zs, (z) => ring(bodySection(z)), true);
  const nose = cap(HALF_LENGTH, bodySection(HALF_LENGTH), true, 0xffffff);
  const merged = merge([body, nose]);
  return { body: merged, tail: cap(-HALF_LENGTH, bodySection(-HALF_LENGTH), false, 0x111115) };
}

/**
 * The canopy's right half at z, from its base on the body (phi 0) over to its middle (π/2).
 * Where `roof` falls to nothing it sinks just under the body, so it fades into it.
 */
function canopyHalf(z: number, from: number, to: number, steps: number, lift: number): SectionPoint[] {
  const base = halfWidth(z) * 0.8;
  const baseY = surfaceY(z, base) - 0.02;
  const crown = top(z) - 0.02 + roof(z);
  const points: SectionPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const phi = from + ((to - from) * i) / steps;
    const c = Math.max(0, Math.cos(phi));
    const s = Math.max(0, Math.sin(phi));
    const x = phi >= Math.PI / 2 - 1e-6 ? 0 : base * (1 - 0.32 * s) * Math.pow(c, 2 / CANOPY_SHAPE);
    points.push({ x: x + c * lift, y: baseY + (crown - baseY) * Math.pow(s, 2 / CANOPY_SHAPE) + s * lift, colour: 0xffffff });
  }
  return points;
}

/** A strip laid on the body's top, from x0 to x1 across, between two z's (livery stripes). */
function bodyStrip(x0: number, x1: number, z0: number, z1: number): THREE.BufferGeometry {
  return loft(stations(z0, z1, 24), (z) => [
    { x: x1, y: surfaceY(z, x1) + 0.006, colour: 0xffffff },
    { x: x0, y: surfaceY(z, x0) + 0.006, colour: 0xffffff },
  ], false);
}

/** A thin strip of `width` laid on the body's surface along a path of (x, z) points. */
function ribbon(path: readonly { x: number; z: number }[], width: number, hex: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const corner = (p: { x: number; z: number }, nx: number, nz: number, side: number): number[] => {
    const x = p.x + nx * side * width / 2;
    const z = p.z + nz * side * width / 2;
    return [x, surfaceY(z, x) + 0.008, z];
  };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    if (!a || !b) continue;
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    // Across the path, in the ground plane.
    const nx = -(b.z - a.z) / length;
    const nz = (b.x - a.x) / length;
    const quad = [corner(a, nx, nz, 1), corner(a, nx, nz, -1), corner(b, nx, nz, 1), corner(b, nx, nz, -1)];
    const [p0, p1, p2, p3] = quad;
    if (!p0 || !p1 || !p2 || !p3) continue;
    // Both windings, so the strip shows whichever way the path runs.
    positions.push(...p0, ...p1, ...p2, ...p1, ...p3, ...p2, ...p0, ...p2, ...p1, ...p1, ...p2, ...p3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return colored(geometry, hex);
}

// ── The car ───────────────────────────────────────────────────────────────────────────────

/** Builds the car's geometries. Call once and share them. */
export function buildCarParts(): CarParts {
  const { body, tail } = shell();
  const paint: THREE.BufferGeometry[] = [body];
  const accent: THREE.BufferGeometry[] = [];
  const detail: THREE.BufferGeometry[] = [tail];
  const glass: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];

  // The canopy: smoked glass all round, and a painted roof panel over the top of it.
  const canopyZs = stations(CANOPY_BACK, CANOPY_FRONT, 40);
  glass.push(loft(canopyZs, (z) => ring(canopyHalf(z, 0, Math.PI / 2, 14, 0)), false));
  paint.push(loft(stations(-0.62, 0.42, 20), (z) => ring(canopyHalf(z, 1.0, Math.PI / 2, 8, 0.008)), false));
  // Twin livery stripes: down the nose, over the roof and along the tail deck.
  for (const side of [1, -1]) {
    const [inner, outer] = [side * 0.07, side * 0.22];
    const [x0, x1] = side > 0 ? [inner, outer] : [outer, inner];
    accent.push(bodyStrip(x0, x1, 0.98, 2.15));
    accent.push(bodyStrip(x0, x1, -2.15, -1.13));
  }
  accent.push(loft(stations(-0.6, 0.4, 20), (z) => {
    const half = canopyHalf(z, 1.42, Math.PI / 2, 2, 0.016);
    return [...half, ...half.slice(0, -1).reverse().map((p) => ({ x: -p.x, y: p.y, colour: p.colour }))];
  }, false));

  for (const side of [1, -1]) {
    // Mirrors: a slim pod on an arm, at the foot of the windscreen.
    const mirrorZ = 0.66;
    const footY = surfaceY(mirrorZ, 0.8);
    detail.push(box(0.16, 0.025, 0.04, side * 0.86, footY + 0.05, mirrorZ, DARK, 0, side * 0.2));
    const pod = new THREE.SphereGeometry(1, 12, 8).scale(0.09, 0.05, 0.1).translate(side * 0.97, footY + 0.08, mirrorZ);
    paint.push(white(pod));
    // A side blade: a slim dark intake ahead of the rear wheel, edged in the trim colour.
    detail.push(box(0.025, 0.13, 0.4, side * 0.975, 0.6, -0.64, DARK, 0.25));
    accent.push(box(0.02, 0.025, 0.5, side * 0.985, 0.7, -0.62, 0xffffff, 0.25));
    // Arch liners: matte black inside each wheel well, so the paint's gloss stops at the arch.
    for (const z of [WHEEL_Z, -WHEEL_Z]) {
      const outer = halfWidth(z) + 0.02;
      // The top half of an open tube (turned so its axis runs across the car), seen from inside.
      const liner = new THREE.CylinderGeometry(ARCH - 0.004, ARCH - 0.004, outer - WELL, 20, 1, true, 0, Math.PI);
      liner.rotateZ(Math.PI / 2).translate(side * (WELL + (outer - WELL) / 2), HUB, z);
      detail.push(insideOut(colored(liner, 0x060608)));
      const wall = new THREE.CircleGeometry(ARCH, 20, 0, Math.PI).rotateY(side * Math.PI / 2).translate(side * (WELL + 0.004), HUB, z);
      detail.push(colored(wall, 0x060608));
    }
    // Sills between the arches, with a fine trim line.
    detail.push(box(0.05, 0.08, 1.75, side * 0.93, VEHICLE.clearance + 0.05, 0, DARK));
    accent.push(box(0.02, 0.02, 1.7, side * 0.96, VEHICLE.clearance + 0.1, 0));
    // Brake calipers in the trim colour, behind the spokes.
    for (const z of [WHEEL_Z, -WHEEL_Z]) accent.push(box(0.06, 0.18, 0.16, side * (L.track - 0.02), HUB + 0.1, z - 0.13));
    // Headlights: slits of LEDs swept back along the top of the nose, and a fang beneath each.
    // Headlights: a swept LED ribbon along each side of the nose.
    glow.push(ribbon(Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      return { x: side * (0.32 + t * 0.5), z: 2.12 - t * t * 0.42 };
    }), 0.055, 0xeaf4ff));
    glow.push(box(0.035, 0.11, 0.05, side * 0.68, 0.49, 2.15, 0xeaf4ff, 0, side * 0.5));
    // The underglow tubes along the sills, and the vertical tail-light fins.
    glow.push(box(0.035, 0.03, 2.4, side * 0.86, VEHICLE.clearance - 0.01, 0, L.underglow));
    glow.push(box(0.04, 0.16, 0.03, side * 0.8, 0.72, -HALF_LENGTH - 0.02, L.tail));
    // Twin exhausts with a hot rim.
    const pipe = new THREE.CylinderGeometry(0.065, 0.065, 0.14, 14, 1, true).rotateX(Math.PI / 2).translate(side * 0.3, 0.5, -HALF_LENGTH);
    detail.push(colored(pipe, 0x1c1c22));
    const tip = new THREE.TorusGeometry(0.062, 0.012, 6, 16).translate(side * 0.3, 0.5, -HALF_LENGTH - 0.07);
    glow.push(colored(tip, 0xff5a1e));
  }
  // The full-width tail bar, and the slim grille in the nose.
  glow.push(box(1.56, 0.04, 0.03, 0, 0.8, -HALF_LENGTH - 0.02, L.tail));
  detail.push(box(0.9, 0.07, 0.04, 0, 0.44, HALF_LENGTH + 0.005, 0x050507));
  // A carbon splitter with a trim lip, and a finned diffuser.
  detail.push(box(1.7, 0.035, 0.28, 0, VEHICLE.clearance + 0.02, HALF_LENGTH - 0.13, 0x101014));
  accent.push(box(1.6, 0.018, 0.03, 0, VEHICLE.clearance + 0.02, HALF_LENGTH));
  detail.push(box(1.5, 0.1, 0.3, 0, VEHICLE.clearance + 0.06, -HALF_LENGTH + 0.12, 0x0d0d11));
  for (const x of [-0.6, -0.3, 0, 0.3, 0.6]) detail.push(box(0.025, 0.14, 0.32, x, VEHICLE.clearance + 0.08, -HALF_LENGTH + 0.1, 0x1b1b20));

  // The rear wing on swan-neck struts, with end plates in the trim colour.
  paint.push(wing());
  for (const side of [1, -1]) {
    detail.push(strut(side * 0.48));
    accent.push(box(0.022, 0.16, 0.44, side * 0.94, 1.3, -1.94));
  }

  return {
    paint: merge(paint),
    accent: merge(accent),
    detail: merge(detail),
    glass: merge(glass),
    glow: merge(glow),
    tyre: tyre(),
    rim: rim(),
    pool: new THREE.PlaneGeometry(VEHICLE.width + 1.2, VEHICLE.length + 1.4).rotateX(-Math.PI / 2).translate(0, 0.06, 0),
  };
}

/** The rear wing: an aerofoil drawn side-on, pushed out across the car. */
function wing(): THREE.BufferGeometry {
  const chord = 0.44;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.02, 0.04, 0.14, 0.048);
  s.quadraticCurveTo(chord * 0.75, 0.04, chord, 0.012);
  s.lineTo(chord, 0);
  s.quadraticCurveTo(chord * 0.5, -0.01, 0.04, -0.014);
  s.quadraticCurveTo(0, -0.012, 0, 0);
  const span = 1.86;
  const g = new THREE.ExtrudeGeometry(s, { depth: span, bevelEnabled: false, curveSegments: 8 });
  // Drawn with the chord along x: turn it so the chord runs back along the car, the span across.
  g.rotateY(Math.PI / 2);
  g.rotateX(0.1); // a little angle of attack
  g.translate(-span / 2, 1.3, -1.72);
  return white(g);
}

/** A swan-neck strut: up from the tail deck, over, and down onto the top of the wing. */
function strut(x: number): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x, top(-2.0) - 0.03, -2.02),
    new THREE.Vector3(x, 1.16, -2.08),
    new THREE.Vector3(x, 1.42, -1.98),
    new THREE.Vector3(x, 1.36, -1.86),
  ]);
  return colored(new THREE.TubeGeometry(path, 16, 0.024, 6, false), 0x15151a);
}

/** A radial glow for the underglow's pool of light (white: the material tints it). */
export function poolTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No 2D canvas");
  const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,0.85)");
  gradient.addColorStop(0.55, "rgba(255,255,255,0.35)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gradient;
  g.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function tyre(): THREE.BufferGeometry {
  const r = VEHICLE.wheelRadius;
  const tread = new THREE.CylinderGeometry(r, r, L.tyreWidth - 0.04, 32, 1, true).rotateZ(Math.PI / 2);
  // Rounded shoulders, sidewalls, and a thin red ring on the outer sidewall.
  const parts = [colored(tread, 0x141416)];
  for (const side of [1, -1]) {
    const shoulder = new THREE.TorusGeometry(r - 0.03, 0.035, 8, 32).rotateY(Math.PI / 2).translate(side * (L.tyreWidth / 2 - 0.03), 0, 0);
    parts.push(colored(shoulder, 0x18181b));
    const wall = new THREE.RingGeometry(L.rimRadius, r - 0.03, 32).rotateY(side * Math.PI / 2).translate(side * (L.tyreWidth / 2 + 0.003), 0, 0);
    parts.push(colored(wall, 0x1d1d21));
  }
  const stripe = new THREE.RingGeometry(r - 0.075, r - 0.062, 32).rotateY(Math.PI / 2).translate(L.tyreWidth / 2 + 0.006, 0, 0);
  parts.push(colored(stripe, 0x9a1222));
  return merge(parts);
}

/** The rim: a dark barrel, a cross-drilled brake disc behind ten dished spokes, a red cap. */
function rim(): THREE.BufferGeometry {
  const face = L.tyreWidth / 2;
  const r = L.rimRadius;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(colored(new THREE.CylinderGeometry(r, r, L.tyreWidth - 0.02, 24, 1, true).rotateZ(Math.PI / 2), 0x202227));
  parts.push(colored(new THREE.RingGeometry(r - 0.03, r, 24).rotateY(Math.PI / 2).translate(face, 0, 0), 0xb4b9c1));
  parts.push(colored(new THREE.CylinderGeometry(r - 0.05, r - 0.05, 0.025, 24).rotateZ(Math.PI / 2).translate(face - 0.1, 0, 0), 0x3a3c42));
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    const length = r - 0.05;
    // Each spoke leans in from the rim to the hub, so the wheel looks dished.
    const spoke = new THREE.BoxGeometry(0.03, length, 0.03);
    spoke.translate(0, length / 2 + 0.04, 0);
    spoke.rotateZ(-0.12);
    spoke.rotateX(angle);
    spoke.translate(face - 0.03, 0, 0);
    parts.push(colored(spoke, i % 2 === 0 ? 0x8d939c : 0x6f757e));
  }
  parts.push(colored(new THREE.CylinderGeometry(0.075, 0.08, 0.05, 12).rotateZ(Math.PI / 2).translate(face - 0.03, 0, 0), 0x2a2c31));
  parts.push(colored(new THREE.CylinderGeometry(0.045, 0.05, 0.03, 12).rotateZ(Math.PI / 2).translate(face, 0, 0), 0xe0243a));
  return merge(parts);
}

/** A box centred at (x, y, z), tipped by `pitch` (nose down) then turned by `yaw`, in one colour. */
function box(w: number, h: number, d: number, x: number, y: number, z: number, color = 0xffffff, pitch = 0, yaw = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (pitch !== 0) g.rotateX(pitch);
  if (yaw !== 0) g.rotateY(yaw);
  g.translate(x, y, z);
  return colored(g, color);
}

/** Turns a non-indexed shape inside out: its faces and normals point the other way. */
function insideOut(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of ["position", "normal", "color"]) {
    const attribute = g.getAttribute(name);
    if (!attribute) continue;
    for (let i = 0; i + 2 < attribute.count; i += 3) {
      // Swap each triangle's second and third corners.
      for (let k = 0; k < attribute.itemSize; k++) {
        const second = attribute.getComponent(i + 1, k);
        attribute.setComponent(i + 1, k, attribute.getComponent(i + 2, k));
        attribute.setComponent(i + 2, k, second);
      }
    }
  }
  const normal = g.getAttribute("normal");
  if (normal) for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  return g;
}

function white(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return colored(g, 0xffffff);
}

/** The same shape with a colour on every vertex, and only the attributes every part shares. */
function colored(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(flat.attributes)) {
    if (name !== "position" && name !== "normal") flat.deleteAttribute(name);
  }
  flat.clearGroups();
  const color = new THREE.Color(hex);
  const count = flat.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([color.r, color.g, color.b], i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return flat;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error("Car parts didn't merge");
  for (const part of parts) part.dispose();
  return merged;
}
