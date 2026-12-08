import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { disposeScene } from "../src/view/dispose";

/** Counts how many times a texture is freed. */
function watched(): { texture: THREE.Texture; freed: () => number } {
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  let count = 0;
  texture.addEventListener("dispose", () => count++);
  return { texture, freed: () => count };
}

describe("freeing a finished match's scene", () => {
  it("frees the textures its materials use, not only the materials", () => {
    const scene = new THREE.Scene();
    const map = watched();
    const roughness = watched();
    const material = new THREE.MeshStandardMaterial({ map: map.texture, roughnessMap: roughness.texture });
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    // The same texture on a second mesh is freed once.
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: map.texture })));
    disposeScene(scene);
    expect(map.freed()).toBe(1);
    expect(roughness.freed()).toBe(1);
  });

  it("frees the sky's environment map and textures given to shaders", () => {
    const scene = new THREE.Scene();
    const environment = watched();
    scene.environment = environment.texture;
    const uniform = watched();
    const shader = new THREE.ShaderMaterial({ uniforms: { atlas: { value: uniform.texture } } });
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), shader));
    disposeScene(scene);
    expect(environment.freed()).toBe(1);
    expect(uniform.freed()).toBe(1);
  });

  it("frees flash sprites' materials and textures", () => {
    const scene = new THREE.Scene();
    const glow = watched();
    const material = new THREE.SpriteMaterial({ map: glow.texture });
    let materialFreed = 0;
    material.addEventListener("dispose", () => materialFreed++);
    scene.add(new THREE.Sprite(material));
    disposeScene(scene);
    expect(materialFreed).toBe(1);
    expect(glow.freed()).toBe(1);
  });

  it("keeps the textures and geometry of a model shared between matches", () => {
    const scene = new THREE.Scene();
    const skin = watched();
    const geometry = new THREE.BoxGeometry();
    let geometryFreed = 0;
    geometry.addEventListener("dispose", () => geometryFreed++);
    const body = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: skin.texture }));
    body.userData.sharedGeometry = true;
    scene.add(body);
    disposeScene(scene);
    expect(skin.freed()).toBe(0);
    expect(geometryFreed).toBe(0);
  });
});
