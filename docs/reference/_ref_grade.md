# Grade Reference

**Role:** Scene-graph state container (`class Grade`) binding a DOM root (`grade.el`) to its Three.js `group`, `InstancedMesh` shader pipeline, dynamic multi-tier mipmap texture atlas (`grade.atlas`), `simhash` shared pools, and indexed `Rect` superset (`grade.rects`).

**Pipeline Flow:** `Mod.view.add` (`new Grade(opts)`) → `treeFlat` (`rects`, `elsMax`) → `treeDeep` (`major.atlas` / `major.other`, `atlas.avg`, `elsMin`) → `treeSort` (`grade.mmFull(true)` → `grade.resetAtlas()` → `CanvasTexture` + `InstancedMesh` + `uvOffset` + `Precept.parse`) → `Mod.step.atlas` (`shared` pools, UV slot allocation, dynamic `mmFull` expansion) → `Utils.end(grade, "grade")` (full teardown).

---

## 1. Instance Properties & Sub-Structs

### Scene, Hierarchy & Lifecycle Fields

| Field      | Type / Default                                   | Semantics & Pipeline Role                                                                                                                                                                                              |
| :--------- | :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `batch`    | `number` (`++Props.batch`)                       | Monotonic build UID used to guard async callbacks (`grade.batch !== Props.batch`) and tag `CSS3DObject` DOM wrappers (`data-batch`).                                                                                   |
| `el`       | `HTMLElement` (`{}`)                             | Root DOM container passed to `Mod.view.add` (`opts.selector`).                                                                                                                                                         |
| `group`    | `THREE.Group`                                    | Root Three.js container (`name = opts.selector \|\| Date.now()`) holding `atlas.instanced` and all `major.other` child groups.                                                                                         |
| `foreign`  | `THREE.Group \| undefined`                       | Scene-attached group lazily created by `Precept.parse` for `//_THREE_` procedural meshes; auto-disposed on `Utils.end`.                                                                                                |
| `abort`    | `AbortController \| undefined`                   | Lazily created by `Precept.parse`; `.signal` aborts event listeners and timers on template switch.                                                                                                                     |
| `depth`    | `number` (`opts.depth`)                          | Maximum DOM traversal depth for `Mod.view.treeDeep`.                                                                                                                                                                   |
| `inPolar`  | `number` (`Props.opt.inPolar`)                   | Visibility cutoff (`default 4`); rects with `inPolar + 0.5 >= grade.inPolar` receive `Rect.ST_FOVEA`.                                                                                                                  |
| `frame`    | `number` (`0`)                                   | Monotonic sync counter incremented at each `Mod.step.sync` pass.                                                                                                                                                       |
| `wait`     | `boolean \| Infinity` (`false`)                  | Sync lock (`Infinity` during `Mod.view.add` build; gates `UX.raycast` and `Mod.step.sync`).                                                                                                                            |
| `hasCSS3D` | `boolean` (`false`)                              | Set to `true` in `Mod.step.transforms` when any visible `major.other` object is a `CSS3DObject`, triggering `rendererCSS.render()`.                                                                                    |
| `elsMax`   | `number` (`0`)                                   | Total DOM elements assigned a `data-idx` during `treeFlat`.                                                                                                                                                            |
| `elsMin`   | `number` (`0`)                                   | Total active rects registered in `major.atlas` or `major.other` via `Mod.set.key`.                                                                                                                                     |
| `rects`    | `Map<string, Rect>`                              | Superset mapping `data-idx` strings to `Rect` instances.                                                                                                                                                               |
| `capture`  | `{ hover, active, focus }`                       | `Set<HTMLElement>` collections updated in `Mod.step.rate` for `:hover`, `:active`, and `:focus` phase tracking.                                                                                                        |
| `major`    | `{ atlas, other, queue, revoke, text, scripts }` | Partitioned index sets (`atlas`: `Set<idx>`, `other`: `Set<idx>`, `queue`: `Set<idx\|event>`, `revoke`: `Set<idx>`), `text` (`WeakMap` of wrapped text nodes), and `scripts` (`Array` of `#comment`/`TEMPLATE` nodes). |

### Texture Atlas State (`grade.atlas`)

| Field            | Type / Default                    | Semantics & Pipeline Role                                                                                                                                         |
| :--------------- | :-------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `size`           | `number` (`512`)                  | Square pixel dimensions (`512x512`) of `atlas.canvas`.                                                                                                            |
| `cells`          | `number` (`8`)                    | Total logical grid columns (`8x8` base → `64px` per `+1.00` cell); expands dynamically in `mmFull(true)`.                                                         |
| `gen`            | `number` (`0`)                    | Generation counter incremented on every `resetAtlas()`; invalidates stale in-flight `toSvg` / `Image` decodes.                                                    |
| `canvas` / `ctx` | `HTMLCanvasElement` / `2DContext` | Offscreen `512x512` backing store (`willReadFrequently: true`, `desynchronized: true`, `imageSmoothingEnabled = false`).                                          |
| `instanced`      | `THREE.InstancedMesh`             | Shared batched mesh (`RESERVE = max(elsMax * 8, 8192)`, layer `2`, `frustumCulled = false`) using `[mat, mat, mat, mat, mat_shader, mat_line]`.                   |
| `uvOffset`       | `THREE.InstancedBufferAttribute`  | Per-instance `vec3(wX, 1 - wY, w)` attribute (`-1` = hidden/culled in shader).                                                                                    |
| `uv`             | `Record<string, MipBucket>`       | Tier descriptors (`"+0.00"`, `"+0.25"`, `"+0.50"`, `"+1.00"`, `"+2.00"`) generated by `Grade.makeUV`.                                                             |
| `shared`         | `Map<string, SharedPool>`         | Deduplication table keyed by `Precept.simhash.key` (`{ uv, ready, refs, rects }`); multiple identical rects share one atlas slot.                                 |
| `avg`            | `{ average: 0, count: 0 }`        | Online Welford running average of composite rect pixel areas (`Utils.eq`), used by `Mod.set.key` to adapt mip tier cutoffs.                                       |
| `swatch`         | `{ alpha, new, old, x, y }`       | Unpainted placeholder swatch (`rgba(0, 128, 128, 0.125)`) drawn at `(x: 0.6, y: 1.0 - cellMip)` in `resetAtlas()`, plus reusable `THREE.Color` scratch instances. |
| `drain`          | `{ queue: Set, active: number }`  | Lazily initialized slice-throttled `toSvg` backlog bounded by `TTime.sliceBudget()`.                                                                              |
| `renderer`       | `Object`                          | `htmlToImage.createRenderer(Clone)` instance bound in `Mod.view.treeSort`.                                                                                        |

---

## 2. Parametric Mipmap Allocation (`Grade.makeUV`)

`Grade.makeUV(cells = 10, swatchSpan = 0, tiers = ["+0.00", "+0.25", "+0.50", "+1.00", "+2.00"]) => Record<string, MipBucket>`

Distributes column spans across arbitrary `cells` budgets and tier arrays using a continuous weighting curve (linear ramp peaking at `0.50`, `1.5`-power falloff above `0.50`), assigning remaining budget to the `+1.00` base tier:

| Tier Key  | Weight Formula (`mip > 0`)       | Step Alignment       | Area Cutoff Formula                         | Default `cells = 8` (`swatchSpan = 0`)     |
| :-------- | :------------------------------- | :------------------- | :------------------------------------------ | :----------------------------------------- |
| `"+0.00"` | `0`                              | `0`                  | `0`                                         | `span = 0`, `area = 0`                     |
| `"+0.25"` | `0.25 / 0.5 = 0.50`              | `1` col              | `round(1024 * (0.25 * 4)^2.5) = 1024 px²`   | `span = 1` col (`16px` cells, `32` slots)  |
| `"+0.50"` | `0.50 / 0.5 = 1.00`              | `1` col              | `round(1024 * (0.50 * 4)^2.5) = 5793 px²`   | `span = 3` cols (`32px` cells, `96` slots) |
| `"+1.00"` | Base remainder (`budget - used`) | `1` col              | `round(1024 * (1.00 * 4)^2.5) = 32768 px²`  | `span = 2` cols (`64px` cells, `16` slots) |
| `"+2.00"` | `(0.5 / 2.0)^1.5 = 0.125`        | `ceil(mip) = 2` cols | `round(1024 * (2.00 * 4)^2.5) = 185364 px²` | `span = 2` cols (`128px` cells, `4` slots) |

- **Bucket Shape:** `{ idx: 0, span, area, free: [], map?, xColumn? }` (`map` and `xColumn` populated in `resetAtlas()`).

---

## 3. Capacity & Reset Methods (`grade.mmFull` & `grade.resetAtlas`)

### `grade.mmFull(grow: boolean) => boolean`

Audits per-tier atlas capacity against live `major.atlas` demand (deduplicated by `Precept.simhash.key` so shared pools count only once):

1. **Capacity Check:** For each tier `mip > 0`, computes `cap[key] = floor(span / mip) * floor(cells / mip)`. Excess `"+2.00"` demand spills over into `"+1.00"`.
2. **Dynamic Expansion (`grow === true`):** If `demand[key] > cap[key]` (excluding `"+2.00"`), increments `atlas.uv[key].span++` until capacity satisfies demand.
3. **Full Re-Pack:** When overflow occurs with `grow === true`, recomputes `atlas.cells`, zeroes all `uv[key].idx`, resets every rect's `uv` (`mip = baseMip`, `w = 0`, `lastHash = ""`, `frame = -1`, clears `ST_CELL | ST_PAINTED | ST_DIRTY`), calls `this.resetAtlas()`, and returns `true`.

### `grade.resetAtlas(atlas = this.atlas, nodeShader = Assets.mat_shader) => void`

Rebuilds physical UV grid coordinates and clears the backing canvas:

1. Increments `atlas.gen++` (canceling in-flight image decodes) and clears `atlas.shared`.
2. Computes `cellMip = atlas.size / atlas.cells`, assigns each active tier's pixel cell size (`uv.map = floor(mip * cellMip)`) and starting column offset (`uv.xColumn`), and empties `uv.free` slot arrays.
3. Clears `atlas.canvas`, paints the unpainted placeholder swatch at `(size * 0.6, size * 1.0 - cellMip)`, and syncs `nodeShader.userData.nodeCells.value` and `nodeSizes.value`.

---

## 4. Quick-Reference Usage Patterns

### 1. Reclaiming Free Atlas Slots on Element Removal

```js
// Utils.end(grade, "revoke", idx) decrements shared pool refs; when refs reach 0,
// it clears the canvas cell and pushes the UV descriptor onto mm.free for O(1) reuse:
await Utils.end(Props.grade, "revoke", rect.idx);
```

### 2. Inspecting Atlas Utilization & Shared Pool Savings

```js
const { atlas } = Props.grade;
for (const [tier, u] of Object.entries(atlas.uv)) {
  if (u.span > 0) {
    console.log(`${tier}: span=${u.span} cols, cellPx=${u.map}px, used=${u.idx}, free=${u.free.length}`);
  }
}
```

### 3. Triggering a Clean Atlas & Shader Re-Pack

```js
Props.grade.mmFull(true); // Expands saturated mip spans if needed & resets atlas.gen
Mod.step.sync(Props.grade);
```
