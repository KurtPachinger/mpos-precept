# MPOS Loader Reference

**Role:** Asynchronous asset dispatcher (`doLoad`) for `rect.minor === "loader"` (`major === "other"`) elements, routing media URIs and inline DOM nodes across three conversion archetypes: live media conduits (`VideoTexture` / `gifuct` sprite-sheet), procedural DOM transcribers (`SDFLoader` TinySDF text/emoji/SVG quads & `OPENCVLoader` k-means CIE Lab vector shapes), and static 3D loaders (`GLTFLoader` + DRACO, `SVGLoader`, `ObjectLoader`).

**Pipeline Flow:** `Mod.view.treeDeep` (`.mp-loader` → `major: "other"`, `minor: "loader"`) → `Mod.set.box` (`rect.add === 1` → `doLoad(rect, object)`) → Archetype Branch → `finalizeAsset(obj3d, "USE" | "FIT" | "NONE")` (`Assets.warpLens.apply` + `onAfterLoad` hooks) → `Mod.step.transforms` (GIF frame tick & `SDFLoader.update()` on `TTime.st.pingpong`).

---

## 1. MIME Routing & Archetype Dispatch (`doLoad`)

`doLoad(rect, dummy) => Promise<void>` extracts `uri = el.data || el.src || el.currentSrc || el.href` and matches `MIME_PATTERN` (case-insensitive extension before `?` or EOL, defaulting to `"File"`):

| Archetype                         | Matched MIMEs / Triggers                                           | Output Object & Finalizer Mode                                                                              | Caching & Lifecycle Behavior                                                                                                                                        |
| :-------------------------------- | :----------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1A. Live Video**                | `MP4`, `MOV`, `OGV`, `WEBM`                                        | `THREE.Mesh` (`Assets.geo` box with `THREE.VideoTexture` on face 4, layer `2`) → **`"USE"`**                | Copies `dummy.matrix` directly; attaches to `grade.group` via `Mod.set.use(obj3d, true)`.                                                                           |
| **1B. Animated GIF**              | `GIF`                                                              | `THREE.Mesh` (`CanvasTexture` + `mesh.animate = { gif, duration, gifCtx, oldTime }`) → **`"USE"`**          | Parses via `gifuct`, pre-bakes downsampled frame canvases (`Utils.pyr(..., 64)`), frees raw patch buffers, and ticks frames in `Mod.step.transforms` on `pingpong`. |
| **2A. Text / Emoji / Inline SVG** | `TXT`, or inline text/SVG element (`length < 16` or matched tag)   | `SDFLoader` (`THREE.Mesh` with `isSDF = true`) → **`"USE"`**                                                | Shares a single `512x512` `DataTexture` glyph/emoji/SVG atlas across all `SDFLoader` instances; refreshes in `Mod.step.transforms` on `pingpong`.                   |
| **2B. Raster-to-Vector**          | `JPG`, `JPEG`, `PNG`, `WEBP` (or non-SDF HTML without loader MIME) | `OPENCVLoader` (`THREE.Mesh` merged `ShapeGeometry` with `vertexColors`) → **`"FIT"`**                      | Downsamples via `Utils.pyr(..., 96)` + `toSvg`, runs CIE Lab k-means + contour extraction, and normalizes bounds via `Mod.set.fit`.                                 |
| **3A. 3D Models**                 | `GLB`, `GLTF`                                                      | `GLTFLoader` (`data.scene` with `DRACOLoader` from `${BASE_URL}/vendor/draco/`) → **`"FIT"`**               | Fits AABB without synthetic Z-extrusion (`depth: false`).                                                                                                           |
| **3B. Vector SVG**                | `SVG`                                                              | `SVGLoader` (merged non-indexed `ShapeGeometry` + `pointsToStroke` with `rgba` vertex colors) → **`"FIT"`** | Extrudes Z-depth (`depth: true`), caches parsed `SVGLoader` data in `Props.cache` via `Mod.set.cache`.                                                              |
| **3C. Three.js JSON**             | `JSON`                                                             | `THREE.ObjectLoader` (`data`) → **`"FIT"`**                                                                 | Clones `asset.data` on cache hit (`Mod.set.cache`).                                                                                                                 |

### Unified Tail Finalizer (`finalizeAsset(obj3d, ext)`)

1. **Stale Guard:** If `grade.batch !== Props.batch` or `rect.state & Rect.ST_REVOKED`, disposes `obj3d` immediately and aborts.
2. **Attachment (`"USE"` vs `"FIT"`):** Increments `rect.add++`, binds `name`/`userData.idx`/`userData.el`:
   - **`"USE"`:** Replaces placeholder `group` in `grade.group` with `obj3d` and calls `Mod.set.use(obj3d, true)`.
   - **`"FIT"`:** Calls `Mod.set.fit(dummy, group, { add: obj3d, depth })` to center and scale `obj3d` into `dummy`'s bounds.
3. **Lens Warp & Hooks:** Applies `Assets.warpLens.apply(obj3d)` and invokes all registered `Props.cache.get("onAfterLoad")` callbacks with `(rect, rect.obj)`.

---

## 2. OpenCV Raster-to-Vector Pipeline (`OPENCVLoader`)

`OPENCVLoader(image, group, dummy, onAfter) => Promise<void>` converts raster images into layered 3D vector `ShapeGeometry` meshes using OpenCV.js (`window.cv`):

| Stage                   | Operation                                 | Parameters & Implementation Details                                                                                                                                                                                          |
| :---------------------- | :---------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Downsample & Lab** | `cv.resize` + `cv.cvtColor`               | Resizes `src` via `Utils.pyr(W, H, 160)` (`INTER_NEAREST`), converts `RGBA → RGB → CIE Lab`, and filters pixels with `alpha >= 32`.                                                                                          |
| **2. K-Means & Merge**  | `cv.kmeans` (`KMEANS_PP_CENTERS`)         | Clusters up to `k = 16` Lab colors (`maxIter = 8, eps = 0.5`), sorts by pixel count descending, and merges centroids within `minLabDist = 18` (Euclidian CIE Lab distance) while averaging true RGB.                         |
| **3. Voronoi Map**      | Full-res nearest-centroid pass            | Assigns every opaque pixel in the full `W x H` source image to its closest Lab centroid index (`Uint8Array` `labelMap`).                                                                                                     |
| **4. Contours & Holes** | `2x` upscale + `dilate` + `findContours`  | Upsamples binary class masks `2x` (`INTER_NEAREST`), pads `1px` border, applies `2x2` seam dilation, extracts `RETR_CCOMP` (`CHAIN_APPROX_TC89_L1`) outer shapes and inner holes (`approxPolyDP` `eps = 1.0`, `area > 0.4`). |
| **5. Mesh Assembly**    | `THREE.ShapeGeometry` + `mergeGeometries` | Builds `THREE.Shape` + `holes` per cluster, offsets Z by `0.05 * clusterIdx`, bakes linear `rgba` vertex colors, merges into one `Mesh`, and calls `onAfter(mesh, "FIT")`.                                                   |

---

## 3. TinySDF Text, Emoji & Inline SVG Renderer (`SDFLoader`)

`class SDFLoader extends THREE.Mesh` renders crisp resolution-independent text, color emoji, inline `<svg>` elements, and solid backgrounds into a single dynamic `BufferGeometry` (`maxQuads = 256` default).

### Shared Atlas & TSL Shader (`SDFLoader.#initShared`)

- **Shared Backing Store:** Static `512x512` `THREE.DataTexture` divided into a `15x15` grid (`225` slots of `34x34` px; `sdfSize = 24`, `buffer = 5`) shared across all `SDFLoader` instances.
- **3-Mode TSL Fragment Shader (`vUv.z`):**
  - **`mode = 0` (SDF Glyph):** Generated via `TinySDF`; samples alpha channel and applies screen-space derivative anti-aliasing (`smoothstep(0.75 - edge, 0.75 + edge, texel.a)`) tinted by vertex `color`.
  - **`mode = 1` (Color Emoji / Inline SVG):** Rasterizes OS emoji (`Intl.Segmenter` + `\p{Extended_Pictographic}`) or serialized `<svg>` XML into RGBA atlas cells and samples full RGBA directly.
  - **`mode = 2` (Solid Background):** Renders root `backgroundColor` quad directly from vertex `color` without texture sampling.
- **Incremental Dirty Check (`update()`):** Fingerprints `innerHTML`, `offsetWidth/Height`, and computed styles (`stateSig`); skips geometry rebuilds when `stateSig === #lastKey`.

---

## 4. Quick-Reference Usage Patterns

### 1. Markup Triggers for `doLoad` Archetypes

VideoTexture conduit

```js
<video class="mp-loader" src="clip.mp4" autoplay loop muted></video>
```

Pre-decoded GIF sprite-sheet

```js
<img class="mp-loader" src="anim.gif" />
```

OpenCV k-means vector extrusion

```js
<img class="mp-loader" src="badge.png" />
```

TinySDF crisp text + color emoji + inline SVG

```js
<p class="mp-loader">
  Live Score 🚀{" "}
  <svg viewBox="0 0 16 16">
    <circle cx="8" cy="8" r="6" />
  </svg>
</p>
```

DRACO-compressed GLTF model

```js
<object class="mp-loader" data="model.glb"></object>
```

### 2. Listening for Async Asset Completion (`onAfterLoad`)

Inside a `//_THREE_` template script:

```js
return {
  onAfterLoad(rect, obj) {
    if (obj.isSDF) console.log("SDF text mesh ready:", rect.idx);
    else
      obj.traverse((c) => {
        if (c.isMesh) c.castShadow = true;
      });
  },
};
```
