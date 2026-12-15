/**
 * @file WebGPU Buffer & Bundle Progressive Enhancements (Tree-Shakeable)
 */
import * as THREE from "three/webgpu";

export const mpRange = {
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

export const mpUse = Object.assign(
    function mpUse(object, off, fov) {
        if (!mpRange.enabled || !object) return;
        const matrixUpdate = off ? "matrixAutoUpdate" : "needsUpdate";

        if (object.isInstancedMesh) {
            object.instanceMatrix[matrixUpdate] = !off;
            if (off && fov) {
                const { center, min, max, sphere, box } = mpUse.scratch;
                center.set(fov.width / 2, fov.height / 2, 0);
                sphere.set(center, fov.basis * 2);
                min.set(-fov.width / 2, -fov.height, -99);
                max.set(fov.width * 1.5, fov.height * 2, 99);
                box.set(min, max);
                object.boundingSphere = sphere;
                object.boundingBox = box;
            }
        } else {
            if (object.isMesh || object.isGroup) object[matrixUpdate] = !off;
            if (object.isMesh && off) object.geometry.computeBoundingBox();
        }
    },
    {
        scratch: {
            center: new THREE.Vector3(),
            min: new THREE.Vector3(),
            max: new THREE.Vector3(),
            sphere: new THREE.Sphere(),
            box: new THREE.Box3(),
        },
    },
);

export function mpBundle(group, on = true) {
    if (!on || typeof THREE.BundleGroup !== "function") return group;
    const bg = new THREE.BundleGroup();
    bg.name = group.name;
    bg.add(group);
    return bg;
}
