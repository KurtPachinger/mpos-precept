# Taxonomy Reference

**Role:** Sealed singleton predicate classifier (`Taxonomy.is`), domain synthesizer (`Taxonomy.role`), and wall-clock Cadence Cycle (CC) ring learner (`Taxonomy.band` / `Taxonomy.history`) that tracks temporal motion/raster periodicity in `WeakMap<Rect, History>` and emits Byte-2 taxonomy flags (`Rect.DF_TAX`) without polluting `Rect.state`.

**Pipeline Flow:** `Mod.step.rate` (`Taxonomy.role(rect, "phase")`) → `Mod.set.css` (`Taxonomy.is(rect, "canonical" | "moved")` → `Taxonomy.role(rect, "css")` → `Taxonomy.role(rect, "xform")` → `TTime.due("cc_" + idx)`) → `Mod.step.atlas` (`Taxonomy.band(rect, "xform" | "raster")` candidate priority & idle skip) → `Mod.set.box` (`DF_PURE_SCROLL` / `DF_BOX90` fast paths).

---

## 1. Constants, Storage & Byte-2 Taxonomy Flags

### Static Constants & Ring State

| Member              | Type / Shape                                              | Semantics                                                                                                                                                             |
| :------------------ | :-------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Taxonomy.SUB_UNIT` | `number` (`0.5`)                                          | Sub-pixel deadzone (`0.5px`) for `Taxonomy.is(rect, "moved")`; bypassed when `Taxonomy.PURE` is passed.                                                               |
| `Taxonomy.PURE`     | `Symbol("taxonomy.pure")`                                 | Strict zero-tolerance qualifier (`tol = 0` on `"moved"`, excludes raster/rotate/scale on `"scroll"`, returns raw `0..1` byte gradient in `band()`).                   |
| `Taxonomy.history`  | `WeakMap<Rect, History>`                                  | Auto-GC'd per-rect temporal ring store allocated lazily via `Taxonomy.hist(rect)`.                                                                                    |
| `History` Struct    | `{ prevTax, xform, shiftX, lastX, atlas, shiftR, lastR }` | `xform` (`Uint8Array(16)`, default `shiftX = 6` → `64ms`/slot, `1024ms` window) and `atlas` (`Uint8Array(16)`, default `shiftR = 7` → `128ms`/slot, `2048ms` window). |

### Synthesized `Rect.css.diff` Flags (Byte 2: `Rect.DF_TAX = 0xFF0000`)

| Flag               | Bit / Hex              | Emitter (`Taxonomy.role`) | Pipeline Effect                                                                                                                                         |
| :----------------- | :--------------------- | :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DF_CANONICAL_MIX` | `1 << 16` (`0x010000`) | `role(rect, "css")`       | Marks painted, non-animated, resting rect inside active `fuse.flush`; skips `Precept.tween` property loop in `Mod.set.css`.                             |
| `DF_MATURE`        | `1 << 17` (`0x020000`) | `role(rect, "css")`       | Set when `>= 2` Sentinel Guards (`0x40`) lock across `xform`/`atlas` rings; clears `Bloom.ttl` on idle rects in `Bloom.classify`.                       |
| `DF_CYCLIC`        | `1 << 18` (`0x040000`) | `role(rect, "css")`       | Set when `>= 2` ring slots sustain energy `e >= 3`.                                                                                                     |
| `DF_PURE_SCROLL`   | `1 << 19` (`0x080000`) | `role(rect, "xform")`     | Pure translation/scroll (`DF_SCROLL` without raster/rotate/scale); `Mod.set.box` skips rotation/scale math (`rotation.set(0,0,0)`, `scale.set(w,h,d)`). |
| `DF_BOX90`         | `1 << 20` (`0x100000`) | `role(rect, "xform")`     | Orthogonal 90° Z-rotation (`CSS_ROTATE` within `1e-3` rad of `k * π/2`); `Mod.set.box` snaps exact right-angle rotation.                                |
| `DF_CADENCE`       | `1 << 21` (`0x200000`) | `role(rect, "css")`       | Set when active cyclic slots (`e >= 3`) are bounded (`2 <= activeSlots <= 10`), distinguishing rhythmic cadence from continuous noise.                  |

---

## 2. Core API & Predicate Surface

### `Taxonomy.is(rect, query, opts = {}) => boolean`

Targeted, early-out predicate queries (`opts` accepts `Taxonomy.PURE` or `{ pure?, cur?, prev?, domain? }`):

| Query         | Evaluation Logic & Modifiers                                                                                                                              |
| :------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `"moved"`     | Compares center `(left + width*0.5, top + height*0.5)` and `box.{width,height}` against `rect.diffs.bound` using `tol = isPure ? 0 : SUB_UNIT` (`0.5px`). |
| `"scroll"`    | Checks `(diff & DF_SCROLL) !== 0`. With `PURE`, requires `!(diff & (DF_RASTER \| DF_ROTATE \| DF_SCALE))`.                                                |
| `"box90"`     | Requires `(css.flags & CSS_ROTATE) !== 0` and `abs(rotation.z % (π/2)) < 1e-3` (or within `1e-3` of `π/2`).                                               |
| `"phase"`     | `rect.phase === 1 \|\| rect.phase === 3 \|\| (rect.css.diff & DF_PHASE) !== 0`.                                                                           |
| `"visible"`   | `rect.inPolar >= Math.max(4, Props.grade?.inPolar ?? 4)` (strict core viewport, excluding bleed).                                                         |
| `"idle"`      | `rect.frame >= 0 && rect.phase === 0 && !rect.css.simhash && !rect.diffs?.simhash && !(rect.css.diff & (DF_RASTER \| DF_XFORM))`.                         |
| `"canonical"` | `!isPure && (state & ST_PAINTED) && !(flags & (CSS_TRANS \| CSS_ANIM)) && Boolean(TTime.st.fuse.flush) && Taxonomy.is(rect, "idle")`.                     |
| `"cadence"`   | Wall-clock slot energy `>= 4` in current or previous biased slot (`now + (1 << (shift - 3))`) for `opts.domain` (`"xform"`, `"raster"`, or either).       |
| `"locked"`    | With `opts.domain`: `band(rect, domain).sentinels >= 2`. Without domain: `DF_MATURE` set or `>= 2` sentinels in either ring.                              |

### `Taxonomy.role(rect, domain, ctx = {}) => number | boolean`

| Domain    | Execution Stage & Responsibility                                                                                                                                                                                                                                                                                   |
| :-------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `"phase"` | Called in `Mod.step.rate` (`ctx = { inCapture, canAtlas, fuseDue }`). Drives `rect.phase` (`0 → 1` on capture; `1\|2 → 3` on exit, or `4` with `TTime.due(rect.idx, remainMs, { flush: true })` for CSS transition tails). Returns `Boolean(fuseDue \|\| phase === 1 \|\| phase === 3)`.                           |
| `"xform"` | Synthesizes `DF_PURE_SCROLL` and `DF_BOX90`, writes them into `rect.css.diff`, and returns the `xTax` bitmask.                                                                                                                                                                                                     |
| `"css"`   | Called at tail of `Mod.set.css` (requires `ST_FOVEA`). Steps `hist.xform` (on `DF_XFORM`) and `hist.atlas` (on `DF_RASTER`) via `stepGrad`, schedules coalesced `TTime.due("cc_" + idx, 16 << min(shiftX, shiftR))` sweep, and writes `DF_TAX` flags (`DF_CANONICAL_MIX \| DF_MATURE \| DF_CYCLIC \| DF_CADENCE`). |

---

## 3. 4-Layer Packed CC Ring (`Taxonomy.band`)

Each 16-slot `Uint8Array` packs 4 simultaneous telemetry layers into 1 byte per wall-clock slice. Slot lookup applies a **+1/8 slot forward bias** (`biased = now + (1 << (shift - 3))`, `slot = (biased >> shift) & 15`) so cadence predictions are _"never early, always a little late."_

### Byte Bit Layout (`0x00 .. 0xFF`)

| Bits   | Mask   | Unpacked Field    | Range / Type | Semantics & Update Dynamics                                                                                                                                                                                  |
| :----- | :----- | :---------------- | :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0..2` | `0x07` | `e` (Energy)      | `0 .. 7`     | Activity energy in slice. Increments by `gain` (`2` if `area > 16384` or `DF_SIZE \| DF_ROTATE \| DF_TWEEN`, else `1`) on hit (`dt >= 3.333ms`); decays by `lr > 3 ? 2 : 1` per sweep when not `candidate`.  |
| `3..4` | `0x18` | `lr` (Learn Rate) | `1 .. 4`     | Adaptive step `((raw >> 3) & 0x03) + 1`. Shrinks (`-1`) as error `7 - e <= 1` (stabilizing lock); grows (`+1`) when `7 - e >= 5`.                                                                            |
| `5`    | `0x20` | `dense`           | `boolean`    | Contiguous burst flag (`e >= 2` or adjacent `(slot ± 1)` slot has `e >= 2`); prevents idle raster skip in `rect.bprop()`.                                                                                    |
| `6`    | `0x40` | `sentinel`        | `boolean`    | **Sentinel Guard:** Provenance lock (`e >= 4 && lr <= 2`). Counted across all 16 slots as `sentinels`; `sentinels >= 2` sets `DF_MATURE`.                                                                    |
| `7`    | `0x80` | `candidate`       | `boolean`    | **Best Candidate:** Set when `e >= 3 && (7 - e) >= 2`. Coalesced `TTime.due("cc_" + idx)` sweep promotes highest-scoring candidate (`8 + e + lr`) into a Sentinel Guard (`e + 1`, `lr - 1`, `0x80 \| 0x40`). |

### `Taxonomy.band(rect, domain = "xform", opts = {})` Return Shape

| Field                              | Out-of-Fovea (`!ST_FOVEA`) | Uninitialized (`!history`) | Active Ring Value                                                                             |
| :--------------------------------- | :------------------------- | :------------------------- | :-------------------------------------------------------------------------------------------- |
| `raw`                              | `-1`                       | `0`                        | Raw byte `ring[slot]` (`0..255`).                                                             |
| `w`                                | `-1`                       | `64`                       | Priority weight `e * 18 + (sentinel ? 1 : 0)`.                                                |
| `e` / `lr`                         | `0` / `0`                  | `4` / `3`                  | Current slot energy (`0..7`) and learning rate (`1..4`).                                      |
| `dense` / `sentinel` / `candidate` | `false`                    | `false`                    | Boolean bit flags for current wall-clock slot.                                                |
| `sentinels`                        | `0`                        | `0`                        | Total Sentinel Guard slots (`0..16`) across the ring.                                         |
| `grad`                             | `-1`                       | `0.5`                      | Normalized energy `+(e / 7).toFixed(3)` (or `raw / 255` with `Taxonomy.PURE`).                |
| `nextMs`                           | `0`                        | `0`                        | Predicted milliseconds until next high-energy (`e >= 4`) Sentinel slot when current `e <= 2`. |

### Elastic Window Scaling (`cc_${idx}` Sweep)

During the coalesced `TTime.due("cc_" + idx)` callback, each ring self-tunes its slot duration (`1 << shift` ms) within `shift ∈ [5, 10]` (`32ms` to `1024ms` per slot):

- **Zoom In (High Saturation):** If `active >= 13 && sentinels < 6 && shift > 5`, decrements `shift--` to resolve fast bursts.
- **Zoom Out (Sparse Cadence):** If `active > 0 && active <= 2 && shift < 10`, increments `shift++` to capture slow periodic waves.

---

## 4. Quick-Reference Usage Patterns

### 1. Fast-Path Geometry & Sub-Pixel Motion Checks

```js
if (Taxonomy.is(rect, "scroll", Taxonomy.PURE)) {
  // Pure translation: bypass rotation & scale matrix math
}
if (Taxonomy.is(rect, "moved", Taxonomy.PURE)) {
  // Zero-tolerance (> 0px) delta override over SUB_UNIT (0.5px)
}
```

### 2. Querying Cadence Locks & Next Predicted Beat

```js
if (Taxonomy.is(rect, "locked", { domain: "raster" })) {
  const { sentinels, nextMs, dense } = Taxonomy.band(rect, "raster");
  // nextMs gives estimated ms until next sentinel spike if currently resting (e <= 2)
}
```

### 3. Inspecting Ring Signatures in `mpos_test.js`

```js
// Ring cell format emitted by mpos_test.js: [flag][energy] e.g. "^*7"
// '^' = 0x80 (Best Candidate), '*' = 0x40 (Sentinel Guard), '~' = 0x20 (Dense), '0..7' = Energy
const { grad } = Taxonomy.band(rect, "xform", Taxonomy.PURE);
```
