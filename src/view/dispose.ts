import * as THREE from "three";

/**
 * Frees the GPU memory a finished scene holds: geometries, materials, the textures those
 * materials use, light shadow maps, and the scene's environment and background.
 *
 * Freeing a material does not free its textures in three.js; each texture has to be freed
 * itself, or every match leaves its painted canvases and sky map behind on the GPU.
 *
 * Objects marked `userData.sharedGeometry` belong to a model that outlives the match (a
 * fighter's body, the bullets' shared shapes): their geometry and textures are kept.
 */
export function disposeScene(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (object instanceof THREE.Light) {
      object.dispose(); // its shadow map, if it casts shadows
      return;
    }
    const drawn = object instanceof THREE.Mesh || object instanceof THREE.Line
      || object instanceof THREE.Points || object instanceof THREE.Sprite;
    if (!drawn) return;
    const shared = object.userData.sharedGeometry === true;
    // A sprite's quad is one geometry shared by every sprite in three.js: never free it.
    if (!shared && !(object instanceof THREE.Sprite)) object.geometry.dispose();
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!shared) collectTextures(material, textures);
      material.dispose();
    }
  });
  if (root instanceof THREE.Scene) {
    if (root.environment) textures.add(root.environment);
    if (root.background instanceof THREE.Texture) textures.add(root.background);
  }
  for (const texture of textures) texture.dispose();
}

/** Every texture a material uses: its maps, and any texture handed to a shader as a uniform. */
function collectTextures(material: THREE.Material, into: Set<THREE.Texture>): void {
  for (const value of Object.values(material)) {
    if (value instanceof THREE.Texture) into.add(value);
  }
  if (material instanceof THREE.ShaderMaterial) {
    for (const uniform of Object.values(material.uniforms)) {
      if (uniform.value instanceof THREE.Texture) into.add(uniform.value);
    }
  }
}
