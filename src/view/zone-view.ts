import * as THREE from "three";
import type { Zone } from "../sim/zone";

const WALL_HEIGHT = 12;

/** Draws the zone: a see-through wall at its edge, and a white ring where it will shrink to. */
export class ZoneView {
  private readonly wall: THREE.Mesh;
  private readonly marker: THREE.Mesh;

  constructor(scene: THREE.Scene, private readonly zone: Zone) {
    this.wall = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, WALL_HEIGHT, 96, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xe8643a, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.985, 1, 128),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    scene.add(this.wall, this.marker);
    this.sync();
  }

  sync(): void {
    const { zone } = this;
    this.wall.position.set(zone.center.x, WALL_HEIGHT / 2, zone.center.y);
    this.wall.scale.set(Math.max(zone.radius, 0.01), 1, Math.max(zone.radius, 0.01));
    this.marker.position.set(zone.nextCenter.x, 0.05, zone.nextCenter.y);
    this.marker.scale.setScalar(Math.max(zone.nextRadius, 0.5));
  }
}
