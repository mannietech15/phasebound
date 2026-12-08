import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ParticlePool } from "../src/view/particles";

function attribute(pool: ParticlePool, name: string): ArrayLike<number> {
  return pool.points.geometry.getAttribute(name).array;
}

describe("particle pool", () => {
  it("moves a particle and blends its size, colour and opacity over its life", () => {
    const pool = new ParticlePool(4, true);
    pool.spawn({
      position: new THREE.Vector3(1, 2, 3), velocity: new THREE.Vector3(2, 0, 0), life: 1,
      size: [1, 3], colour: [0xff0000, 0x0000ff], opacity: [1, 0],
    });
    pool.update(0.5);
    const position = attribute(pool, "position");
    const size = attribute(pool, "size");
    const tint = attribute(pool, "tint");
    expect(position[0]).toBeCloseTo(2, 5); // 1 + 2 m/s × 0.5 s
    expect(position[1]).toBeCloseTo(2, 5);
    expect(size[0]).toBeCloseTo(2, 5); // halfway from 1 to 3
    const halfway = new THREE.Color(0xff0000).lerp(new THREE.Color(0x0000ff), 0.5);
    expect(tint[0]).toBeCloseTo(halfway.r, 5);
    expect(tint[2]).toBeCloseTo(halfway.b, 5);
    expect(tint[3]).toBeCloseTo(0.5, 5);
    pool.dispose();
  });

  it("applies gravity and drag", () => {
    const pool = new ParticlePool(2, false);
    pool.spawn({
      position: new THREE.Vector3(0, 10, 0), velocity: new THREE.Vector3(4, 0, 0), life: 5,
      size: [1, 1], colour: [0xffffff, 0xffffff], opacity: [1, 1], gravity: 10, drag: 0.5,
    });
    pool.update(0.1);
    const position = attribute(pool, "position");
    // Speed loses 5% to drag, then gravity adds 1 m/s downwards; the move uses the new speed.
    expect(position[0]).toBeCloseTo(4 * 0.95 * 0.1, 5);
    expect(position[1]).toBeCloseTo(10 - 1 * 0.1, 5);
    pool.dispose();
  });

  it("hides a particle once its life is over", () => {
    const pool = new ParticlePool(2, true);
    pool.spawn({
      position: new THREE.Vector3(), velocity: new THREE.Vector3(), life: 0.2,
      size: [1, 1], colour: [0xffffff, 0xffffff], opacity: [1, 1],
    });
    pool.update(0.1);
    expect(attribute(pool, "size")[0]).toBeCloseTo(1, 5);
    pool.update(0.2);
    expect(attribute(pool, "size")[0]).toBe(0);
    expect(attribute(pool, "tint")[3]).toBe(0);
    pool.dispose();
  });

  it("replaces the oldest particle when full", () => {
    const pool = new ParticlePool(2, true);
    const spawnAt = (x: number): void => pool.spawn({
      position: new THREE.Vector3(x, 0, 0), velocity: new THREE.Vector3(), life: 1,
      size: [1, 1], colour: [0xffffff, 0xffffff], opacity: [1, 1],
    });
    spawnAt(1);
    spawnAt(2);
    spawnAt(3); // takes the first one's slot
    pool.update(0.01);
    const position = attribute(pool, "position");
    expect([position[0], position[3]]).toEqual([3, 2]);
    pool.dispose();
  });
});
