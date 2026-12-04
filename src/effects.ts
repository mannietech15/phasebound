import * as THREE from "three";

/** A short-lived visual. `update` returns false when it has finished and can be removed. */
export interface Effect {
  readonly object: THREE.Object3D;
  update(dt: number): boolean;
}

function fading(object: THREE.Mesh, duration: number, grow: (t: number) => number): Effect {
  const material = object.material as THREE.MeshBasicMaterial;
  const startOpacity = material.opacity;
  let age = 0;
  return {
    object,
    update(dt) {
      age += dt;
      const t = Math.min(1, age / duration);
      object.scale.setScalar(grow(t));
      material.opacity = startOpacity * (1 - t);
      return t < 1;
    },
  };
}

export function hitSpark(at: THREE.Vector3, color: number): Effect {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 6),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }),
  );
  mesh.position.copy(at);
  return fading(mesh, 0.18, (t) => 1 + t * 2);
}

export function novaRing(at: THREE.Vector3, radius: number): Effect {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.75, 1, 48),
    new THREE.MeshBasicMaterial({ color: 0xff8a3d, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(at.x, 0.3, at.z);
  return fading(mesh, 0.45, (t) => 0.5 + t * radius);
}

/** A translucent copy of a fighter's body left behind by a dash. */
export function dashGhost(at: THREE.Vector3, color: number): Effect {
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.45, 0.8, 4, 10),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45 }),
  );
  mesh.position.set(at.x, 0.9, at.z);
  return fading(mesh, 0.35, () => 1);
}
