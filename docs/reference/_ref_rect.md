# Rect Reference

**Role:** Core ViewModel record (`class Rect`) binding a live DOM `HTMLElement` to its 3D scene representation (`InstancedMesh` shader plane or `THREE.Group`/`CSS3DObject`), spatial bounds, atlas UV slot, and the **Canonical State Trifecta** (`rect.state`, `rect.css.flags`, `rect.css.diff`).

**Pipeline Flow:** `Mod.view.treeFlat` (`new Rect(node, opts)`) → `Mod.view.treeDeep` (`major`/`minor`, `ST_COMPOSITE`, `Mod.set.key`) → `Mod.step.rate` (`inPolar`, `ST_FOVEA`, `Taxonomy.role("phase")`, `Mod.set.css`) → `Mod.step.atlas` (`rect.bprop()`, `uv` allocation, `ST_DIRTY` → `ST_PAINTED`) → `Mod.step.transforms` (`Mod.set.box()`, `uvOffset`, `targetsAtlas`/`targetsOther`).

---

## 1. Canonical State Trifecta (Bitmasks)

Strict separation of concerns across structural lifecycle, memoized CSS traits, and byte-aligned frame deltas.

### Layer 1: Structural Lifecycle (`rect.state` — `uint8`)

Persistent pipeline state; **never** stores per-frame CSS/transform deltas.

| Flag                | Bit / Value      | Set / Cleared By                         | Semantics                                                                                               |
| :------------------ | :--------------- | :--------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| `Rect.ST_KEYED`     | `1 << 0` (`1`)   | `Mod.set.key`                            | Registered in `grade.major.atlas` or `grade.major.other`.                                               |
| `Rect.ST_CELL`      | `1 << 1` (`2`)   | `Mod.step.atlas` / `grade.mmFull`        | Atlas UV cell allocated (`uv.w > 0`) or bound to a `simhash` shared pool.                               |
| `Rect.ST_PAINTED`   | `1 << 2` (`4`)   | `Mod.step.atlas` / `grade.mmFull`        | At least one `toSvg` rasterization has completed onto `atlas.canvas`.                                   |
| `Rect.ST_DIRTY`     | `1 << 3` (`8`)   | `Mod.step.atlas` (`release`)             | Async `toSvg` / `Image` decode currently in flight; blocks duplicate dispatches.                        |
| `Rect.ST_REVOKED`   | `1 << 4` (`16`)  | `Mod.step.rate` / `revokeElementTree`    | Element detached from DOM; queued for `Utils.end(grade, "revoke")` cleanup.                             |
| `Rect.ST_REQUEUE`   | `1 << 5` (`32`)  | `TTime.due` / `Mod.step.atlas` / `bprop` | Deferred by `MAX_IN_FLIGHT` slice budget or dirtied mid-flight; drains in next `atlas` wave.            |
| `Rect.ST_COMPOSITE` | `1 << 6` (`64`)  | `Mod.view.treeDeep`                      | Subtree raster mode (`minor === "poster" \|\| minor === "native"`); enables `Clone.lod` & `push_bloom`. |
| `Rect.ST_FOVEA`     | `1 << 7` (`128`) | `Mod.set.inPolar`                        | Inside viewport + bleed threshold (`rect.inPolar + 0.5 >= grade.inPolar`).                              |

### Layer 2: Memoized CSS Traits (`rect.css.flags` — `uint8`)

Cached structural/style capabilities resolved in `Mod.set.css`.

| Nibble               | Flag                | Bit / Value      | Resolution Rule (`Mod.set.css`)                                                               |
| :------------------- | :------------------ | :--------------- | :-------------------------------------------------------------------------------------------- |
| **Low (Paint/Flow)** | `Rect.CSS_STYLED`   | `1 << 0` (`1`)   | Non-transparent `backgroundColor`, `backgroundImage !== "none"`, or `borderStyle !== "none"`. |
| **Low (Paint/Flow)** | `Rect.CSS_FLOW`     | `1 << 1` (`2`)   | `zIndex >= 9` with `position: "fixed" \| "absolute"`; resets inset offsets during `toSvg`.    |
| **Low (Paint/Flow)** | `Rect.CSS_TRANS`    | `1 << 2` (`4`)   | Non-zero `transitionDuration` and `transitionProperty !== "none"`.                            |
| **Low (Paint/Flow)** | `Rect.CSS_ANIM`     | `1 << 3` (`8`)   | `animationName !== "none"` and `animationPlayState === "running"`.                            |
| **High (Xform)**     | `Rect.CSS_XFORM_2D` | `1 << 4` (`16`)  | Computed `transform` matched 2D `matrix(...)`.                                                |
| **High (Xform)**     | `Rect.CSS_XFORM_3D` | `1 << 5` (`32`)  | Computed `transform` matched 3D `matrix3d(...)`.                                              |
| **High (Xform)**     | `Rect.CSS_ROTATE`   | `1 << 6` (`64`)  | Non-zero cumulative `rotation.{x,y,z}` (inherited + local).                                   |
| **High (Xform)**     | `Rect.CSS_SCALE`    | `1 << 7` (`128`) | Cumulative `Utils.eq(scale) !== 1`.                                                           |

### Layer 3: Byte-Aligned Frame Deltas (`rect.css.diff` — `uint24`)

Reset to `0` at the start of `Mod.set.css` and populated per frame across three non-overlapping byte lanes.

| Byte Lane            | Compound Mask                      | Flag                    | Bit       | Semantics & Downstream Consumer                                                                  |
| :------------------- | :--------------------------------- | :---------------------- | :-------- | :----------------------------------------------------------------------------------------------- |
| **Byte 0: Raster**   | `DF_RASTER` (`0x0000FF`)           | `Rect.DF_HTML`          | `1 << 0`  | `MutationObserver` (`Precept.simhash`) flagged DOM/attribute mutation.                           |
| **Byte 0: Raster**   | `DF_RASTER` (`0x0000FF`)           | `Rect.DF_TWEEN`         | `1 << 1`  | Tracked `Precept.tween` CSS property changed, or `Bloom.F_PUSH` infected parent.                 |
| **Byte 0: Raster**   | `DF_RASTER` (`0x0000FF`)           | `Rect.DF_PHASE`         | `1 << 2`  | Interactive state edge (`:hover`, `:active`, `:focus`, or click/pointerdown).                    |
| **Byte 0: Raster**   | `DF_RASTER` (`0x0000FF`)           | `Rect.DF_SIZE`          | `1 << 3`  | Box dimensions changed (`!Utils.eq(prevB.box, { diff: curB.box })`). **Shared with `DF_XFORM`**. |
| **Byte 1: Xform**    | `DF_XFORM` (`0x00FF00 \| DF_SIZE`) | `Rect.DF_SCROLL`        | `1 << 8`  | Position translated (`DF_TRANSLATE`) with no CSS `transform` (`!rCss.matrix`).                   |
| **Byte 1: Xform**    | `DF_XFORM` (`0x00FF00 \| DF_SIZE`) | `Rect.DF_TRANSLATE`     | `1 << 9`  | Center or box delta exceeded `SUB_UNIT` (`Taxonomy.is(rect, "moved")`).                          |
| **Byte 1: Xform**    | `DF_XFORM` (`0x00FF00 \| DF_SIZE`) | `Rect.DF_ROTATE`        | `1 << 10` | Cumulative `rotation.{x,y,z}` changed or `opt.arc` active.                                       |
| **Byte 1: Xform**    | `DF_XFORM` (`0x00FF00 \| DF_SIZE`) | `Rect.DF_SCALE`         | `1 << 11` | Cumulative `scale` changed.                                                                      |
| **Byte 2: Taxonomy** | `DF_TAX` (`0xFF0000`)              | `Rect.DF_CANONICAL_MIX` | `1 << 16` | Resting painted rect inside active `fuse.flush`; skips tween property scan.                      |
| **Byte 2: Taxonomy** | `DF_TAX` (`0xFF0000`)              | `Rect.DF_MATURE`        | `1 << 17` | `>= 2` Sentinel Guards locked in CC history rings.                                               |
| **Byte 2: Taxonomy** | `DF_TAX` (`0xFF0000`)              | `Rect.DF_CYCLIC`        | `1 << 18` | `>= 2` CC ring slots sustain energy `e >= 3`.                                                    |
| **Byte 2: Taxonomy** | `DF_TAX` (`0xFF0000`)              | `Rect.DF_PURE_SCROLL`   | `1 << 19` | Pure translation without raster/rotate/scale; fast-paths `Mod.set.box`.                          |
| **Byte 2: Taxonomy** | `DF_TAX` (`0xFF0000`)              | `Rect.DF_BOX90`         | `1 << 20` | Orthogonal 90° Z-rotation; snaps exact right-angle matrix in `Mod.set.box`.                      |
| **Byte 2: Taxonomy** | `DF_TAX` (`0xFF0000`)              | `Rect.DF_CADENCE`       | `1 << 21` | Bounded cyclic activity (`2..10` active CC ring slots).                                          |

---

## 2. Instance Properties & Sub-Structs

### Classification, Geometry & Lifecycle Fields

| Field           | Type / Default             | Semantics                                                                                                                                                                                         |
| :-------------- | :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `el`            | `HTMLElement \| null`      | Bound DOM node (or synthesized `span.mp-poster` wrapper for inline `#text` orphans).                                                                                                              |
| `idx`           | `string` (`""`)            | Unique identifier written to `el.dataset.idx` and keyed in `grade.rects`.                                                                                                                         |
| `major`         | `"atlas" \| "other" \| ""` | `"atlas"` renders as an `InstancedMesh` quad; `"other"` renders as an individual `THREE.Group` (`loader`, `wire`, `CSS3DObject`).                                                                 |
| `minor`         | `string` (`""`)            | Precept role: `"self"` (container background), `"child"` (leaf container), `"poster"` (composite content), `"native"` (embeds/controls), `"loader"` (async 3D/media), `"wire"` (viewport bounds). |
| `obj`           | `THREE.Object3D \| null`   | Scene object for `major === "other"` (`THREE.Group`, `CSS3DObject`, or `THREE.LineSegments`). Always `null` for `"atlas"`.                                                                        |
| `z`             | `number` (`0`)             | Graded DOM hierarchy depth (`min(zSlot + z, opt.depth)`), mapped to compressed Z frustum offset in `Mod.set.box`.                                                                                 |
| `inPolar`       | `number` (`3`)             | Visibility score (`0`: culled/hidden, `1`: non-empty, `2`: tag, `3`: visible box, `3.5`: bleed margin, `4`: inside core viewport).                                                                |
| `frame`         | `number` (`-1`)            | Last `grade.frame` processed by `Mod.set.css` (`-1` forces initial full pass; `0` stored as `0.001`).                                                                                             |
| `paintFrame`    | `number` (`0`)             | `grade.frame` of last successful `toSvg` paint; used as round-robin tie-breaker in `Mod.step.atlas`.                                                                                              |
| `lod`           | `0 \| 1 \| 2` (`0`)        | Active `Clone.lod` tier (`0`: Normal, `1`: Draft, `2`: Economy).                                                                                                                                  |
| `fix` / `unset` | `boolean` (`false`)        | `fix`: viewport-pinned (`wire` root); `unset`: matched `.mp-offscreen` (`ux.i = 1`).                                                                                                              |

### Nested State Objects

| Field                 | Shape                                                      | Semantics                                                                                                                                                                          |
| :-------------------- | :--------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uv`                  | `Rect.makeUV(mip)`                                         | `{ mip, baseMip, w, x, y, wX, wY, sharedKey, lastHash }`. `mip` is `"+0.25"`, `"+0.50"`, `"+1.00"`, or `"+2.00"`; `w === 0` indicates unallocated atlas cell.                      |
| `phase`               | `0 \| 1 \| 2 \| 3 \| 4`                                    | Interactive state machine: `0` (idle) → `1` (enter `:hover/:focus/:active`) → `2` (active hold) → `3` (exit) / `4` (tail transition fuse pending via `TTime.due`) → `0`.           |
| `bloom`               | `{ mask, code, ttl }`                                      | Ephemeral speculative sweep state managed by `Bloom` (`Bloom.make()`).                                                                                                             |
| `css`                 | `{ flags, diff, matrix, rotation, scale, style, simhash }` | `rotation: { x, y, z }` (cumulative radians), `scale` (cumulative scalar), `style` (`CSSStyleDeclaration` or `{ none: true }`), `simhash` (dirty boolean from `MutationObserver`). |
| `diffs`               | `{ bound, simhash }`                                       | `bound`: snapshot of `{ box: { width, height }, left, top, width, height }` from last `DF_XFORM` commit; `simhash`: latched per-frame mutation flag.                               |
| `bound` / `prevBound` | `DOMRect & { box }`                                        | Current and previous `getBoundingClientRect()` augmented with `box: { width: offsetWidth, height: offsetHeight }`.                                                                 |
| `ux`                  | `{ i: 0, o: 0 }`                                           | `i`: input eligibility (`1` for interactive native/unset elements); `o`: transient priority boost counter incremented by `phase`, `fuseDue`, `ST_REQUEUE`, or `css.diff`.          |

---

## 3. Methods (`Rect.makeUV` & `rect.bprop`)

### `Rect.makeUV(mip = "") => UVStruct`

Static factory returning a clean, unallocated UV descriptor (`w: 0`, `baseMip: mip`).

### `rect.bprop(grade = Props.grade) => -1 | 0 | 1 | 2 | 3`

Atlas eligibility filter and priority tier evaluator called in `Mod.step.atlas` to build and sort `candidates`:

| Return Tier | Priority Meaning      | Qualification Rules                                                                                                                                                                                                                                                                            |
| :---------- | :-------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`-1`**    | **Skip (Ineligible)** | No `uv.mip`; currently `ST_DIRTY` (promotes to `ST_REQUEUE` if `hasDelta`); already painted and (`!ST_FOVEA` or no `hasDelta`/`fuseDrift`); idle + locked (`sentinels >= 2`) + non-dense composite outside `fuseOpen`; or non-composite/off-core rect outside `pingpong`/`requeue`/`fuseOpen`. |

| **`0`** | **Highest (Immediate)** | Active interactive edge (`phase === 1 \|\| phase >= 3 \|\| DF_PHASE`) **or** unpainted rect inside core viewport (`!(state & ST_PAINTED) && Taxonomy.is(this, "visible")`). |
| **`1`** | **High (Requeued Core)** | Painted composite (`ST_COMPOSITE`) inside core viewport (`inPolar >= 4`) carrying `ST_REQUEUE`. |
| **`2`** | **Normal (Core / Unpainted)** | Painted composite inside core viewport (standard cadence) **or** unpainted rect in peripheral bleed zone (`3.5`). |
| **`3`** | **Low (Bleed / Structural)** | Painted bleed composite or non-composite structural rect (`self`/`child`) refreshed on `fuseOpen` or `phase`. |

---

## 4. Quick-Reference Usage Patterns

### 1. Checking Trifecta State Without Allocation

```js
// Lifecycle check
const isReady = (rect.state & (Rect.ST_PAINTED | Rect.ST_DIRTY)) === Rect.ST_PAINTED;

// Domain-level delta check (zero lane overlap)
const needsRaster = (rect.css.diff & Rect.DF_RASTER) !== 0;
const needsMatrix = (rect.css.diff & Rect.DF_XFORM) !== 0;
```

### 2. Forcing a Clean Re-Sync & Re-Paint on a Rect

```js
rect.frame = -1;
rect.state |= Rect.ST_REQUEUE;
rect.ux.o++;
Props.grade.major.queue.add(rect.idx);
```

### 3. Safe Revocation & Slot Reclamation

```js
rect.state |= Rect.ST_REVOKED;
Utils.end(Props.grade, "revoke", rect.idx); // Disposes obj, decrements shared pool, frees atlas UV slot
```
