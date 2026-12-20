/**
 * @file WebGPU Buffer & Bundle Progressive Enhancements
 */
import * as THREE from "three/webgpu";

/**
 * specify matrix subset
 */
export function toMay(object, off) {
  if (!object) return;

  if (object.isInstancedMesh) {
    const matrixUpdate = off ? "matrixAutoUpdate" : "needsUpdate";
    object.instanceMatrix[matrixUpdate] = !off;

    if (off) {
      //const localClipPlane = [];
      object.computeBoundingSphere();
      object.computeBoundingBox();
    }

    // ... existing boundingSphere/Box ...
  } else if (object.isMesh || object.isGroup) {
    if (off) object.matrixAutoUpdate = false;
    else object.matrixWorldNeedsUpdate = true;
    if (object.isMesh && off) object.geometry.computeBoundingBox();
  }
}

/**
 * specify instance subset 
 */
export const toRange = {
  enabled: true,
  reset: [0x7fffffff, -1, 0x7fffffff, -1, 0x7fffffff, -1],
  bounds: new Int32Array([0x7fffffff, -1, 0x7fffffff, -1, 0x7fffffff, -1]),

  mark(slot, i) {
    const o = slot * 2;
    if (i < this.bounds[o]) this.bounds[o] = i;
    if (i > this.bounds[o + 1]) this.bounds[o + 1] = i;
  },

  commit(instanced, uvOffset) {
    const b = this.bounds;
    const upload = (attr, min, max, stride) => {
      if (!attr || max < min) return;
      if (this.enabled) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(min * stride, (max - min + 1) * stride);
      }
      attr.needsUpdate = true;
    };
    upload(instanced.instanceMatrix, b[0], b[1], 16);
    upload(instanced.instanceColor, b[2], b[3], 3);
    upload(uvOffset, b[4], b[5], 3);
    b.set(this.reset);
  },
};

/**
 * specify GPU subset 
 */
export function toBundle(group, on = true) {
  if (!on || typeof THREE.BundleGroup !== "function") return group;
  const bg = new THREE.BundleGroup();
  bg.name = group.name;
  bg.add(group);
  return bg;
}
