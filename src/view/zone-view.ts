import * as THREE from "three";
import { ZONE_WALL_HEIGHT } from "../config";
import type { Zone } from "../sim/zone";
import { verticalFadeTexture } from "./surfaces";

/** The wall starts this far below sea level, so it meets the seabed and lagoons too. */
const WALL_FOOT = -20;

/**
 * Draws the zone: a see-through red wall at its edge, taller than any tower, and a faint
 * white one where it will shrink to. Both are cylinders, so hills never hide them.
 */
export class ZoneView {
  private readonly wall: THREE.Mesh;
  private readonly marker: THREE.Mesh;

  constructor(scene: THREE.Scene, private readonly zone: Zone) {
    const geometry = new THREE.CylinderGeometry(1, 1, ZONE_WALL_HEIGHT, 160, 1, true);
    // Strong where you stand, fading into the sky, so it never paints over the whole view.
    const fade = verticalFadeTexture(0.1);
    this.wall = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: 0xe0243a, transparent: true, opacity: 0.3, alphaMap: fade, side: THREE.DoubleSide, depthWrite: false, fog: false,
    }));
    this.marker = new THREE.Mesh(geometry.clone(), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.12, alphaMap: fade, side: THREE.DoubleSide, depthWrite: false, fog: false,
    }));
    scene.add(this.wall, this.marker);
    this.sync();
  }

  sync(): void {
    const { zone } = this;
    const y = WALL_FOOT + ZONE_WALL_HEIGHT / 2;
    const r = Math.max(zone.radius, 0.01);
    this.wall.position.set(zone.center.x, y, zone.center.y);
    this.wall.scale.set(r, 1, r);
    const next = Math.max(zone.nextRadius, 0.5);
    this.marker.position.set(zone.nextCenter.x, y, zone.nextCenter.y);
    this.marker.scale.set(next, 1, next);
    // Once the zone has closed in on its target, the marker would sit inside the wall.
    this.marker.visible = Math.abs(zone.radius - zone.nextRadius) > 0.5;
  }
}
