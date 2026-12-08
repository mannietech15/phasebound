import * as THREE from "three";
import { VEHICLE_LOOK, VEHICLE_PAINT, VEHICLE } from "../config";
import type { Vehicle } from "../sim/vehicle";
import { buildCarParts, poolTexture, WHEEL_SPOTS } from "./vehicle-model";

const carMatrix = new THREE.Matrix4();
const wheelMatrix = new THREE.Matrix4();
const local = new THREE.Matrix4();
const turn = new THREE.Matrix4();
const position = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, "YXZ");
const ONE = new THREE.Vector3(1, 1, 1);

/**
 * Draws every drivable car. All cars share one set of instanced meshes (body paint, livery,
 * dark parts, glass, lights, tyres, rims and the glow underneath), so the whole fleet costs
 * eight draw calls however many cars there are.
 */
export class VehicleView {
  readonly group = new THREE.Group();
  private readonly cars: readonly Vehicle[];
  private readonly bodies: THREE.InstancedMesh[];
  private readonly tyres: THREE.InstancedMesh;
  private readonly rims: THREE.InstancedMesh;
  private readonly pools: THREE.InstancedMesh;
  private readonly texture: THREE.CanvasTexture;

  constructor(cars: readonly Vehicle[]) {
    this.cars = cars;
    const parts = buildCarParts();
    const count = Math.max(1, cars.length);
    const paint = new THREE.MeshPhysicalMaterial({
      vertexColors: true, metalness: VEHICLE_LOOK.metalness, roughness: VEHICLE_LOOK.roughness,
      clearcoat: VEHICLE_LOOK.clearcoat, clearcoatRoughness: 0.12,
    });
    const accent = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.35 });
    const detail = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.25, roughness: 0.6 });
    // Smoked glass: dark, glossy and mostly opaque, so it mirrors the sky like a real canopy.
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0x07090d, metalness: 0.3, roughness: 0.04, clearcoat: 1, transparent: true,
      opacity: VEHICLE_LOOK.glassOpacity, side: THREE.DoubleSide,
    });
    const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const tyre = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.05, roughness: 0.88 });
    const rim = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.28 });
    this.texture = poolTexture();
    const pool = new THREE.MeshBasicMaterial({
      map: this.texture, color: VEHICLE_LOOK.underglow, transparent: true, opacity: VEHICLE_LOOK.poolOpacity,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });

    const make = (geometry: THREE.BufferGeometry, material: THREE.Material, n: number, shadow: boolean): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, material, n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // The fleet is spread over the island: culling the whole batch at once would be wrong.
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      this.group.add(mesh);
      return mesh;
    };
    const paintMesh = make(parts.paint, paint, count, true);
    const accentMesh = make(parts.accent, accent, count, true);
    this.bodies = [paintMesh, accentMesh, make(parts.detail, detail, count, true), make(parts.glass, glass, count, false),
      make(parts.glow, glow, count, false)];
    this.tyres = make(parts.tyre, tyre, count * 4, true);
    this.rims = make(parts.rim, rim, count * 4, false);
    this.pools = make(parts.pool, pool, count, false);
    this.pools.renderOrder = 1;
    // Each car's paint and livery colours (they tint the white parts of those meshes).
    const color = new THREE.Color();
    cars.forEach((car, i) => {
      const scheme = VEHICLE_PAINT[car.variant % VEHICLE_PAINT.length] ?? VEHICLE_PAINT[0];
      paintMesh.setColorAt(i, color.setHex(scheme.body));
      accentMesh.setColorAt(i, color.setHex(scheme.trim));
    });
    // One instance per car, except the wheels: four per car.
    for (const mesh of [this.pools, ...this.bodies]) mesh.count = cars.length;
    this.tyres.count = cars.length * 4;
    this.rims.count = cars.length * 4;
  }

  /** Places every car between its last two simulated positions (`alpha`, 0 to 1). */
  sync(alpha: number): void {
    this.cars.forEach((car, i) => {
      position.lerpVectors(car.previousPosition, car.position, alpha);
      // Turn, then pitch the nose up and roll the left side up to sit on the ground.
      euler.set(-car.pitch, lerpAngle(car.previousYaw, car.yaw, alpha), car.roll);
      rotation.setFromEuler(euler);
      carMatrix.compose(position, rotation, ONE);
      for (const mesh of this.bodies) mesh.setMatrixAt(i, carMatrix);
      this.pools.setMatrixAt(i, carMatrix);
      WHEEL_SPOTS.forEach((spot, w) => {
        // The right-hand wheels are the same wheel turned round, so they spin the other way.
        const left = spot.x > 0;
        local.makeTranslation(spot.x, VEHICLE.wheelRadius, spot.z);
        if (spot.front) local.multiply(turn.makeRotationY(car.steer));
        if (!left) local.multiply(turn.makeRotationY(Math.PI));
        local.multiply(turn.makeRotationX(left ? car.wheelSpin : -car.wheelSpin));
        wheelMatrix.multiplyMatrices(carMatrix, local);
        this.tyres.setMatrixAt(i * 4 + w, wheelMatrix);
        this.rims.setMatrixAt(i * 4 + w, wheelMatrix);
      });
    });
    for (const mesh of [this.tyres, this.rims, this.pools, ...this.bodies]) mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Blends two angles the short way round. */
function lerpAngle(from: number, to: number, t: number): number {
  const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + diff * t;
}
