# MP Tech Reference

Pipeline flow: `UX.reflow` → `Mod.step.sync` → `Mod.step.rate` (speculative pre-pass / Bloom wave / Taxonomy) → `Mod.step.atlas` (`toSvg` raster slice) → `Mod.step.transforms` (InstancedMesh / CSS3D / raycast whitelist) → `UX.render`.

---

## 1. Rect State Trifecta & Domains

Separation of concerns across structural lifecycle, memoized CSS traits, and byte-aligned frame deltas.

| **Layer**     | **Field**        | **Scope & Lifetime**                | **Canonical Members & Bit Layout**                                                                                                                                                                                                                                                                                                                                                                         |
| ------------- | ---------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Lifecycle** | `rect.state`     | Persistent pipeline state (`uint8`) | `ST_KEYED` (1), `ST_CELL` (2), `ST_PAINTED` (4), `ST_DIRTY` (8), `ST_REVOKED` (16), `ST_REQUEUE` (32), `ST_COMPOSITE` (64: `poster\|native`), `ST_FOVEA` (128: `inPolar + 0.5 >= grade.inPolar`)                                                                                                                                                                                                           |
| **Traits**    | `rect.css.flags` | Memoized CSS capabilities (`uint8`) | **Low nibble (paint/flow):** `CSS_STYLED` (1), `CSS_FLOW` (2), `CSS_TRANS` (4), `CSS_ANIM` (8) **High nibble (xform):** `CSS_XFORM_2D` (16), `CSS_XFORM_3D` (32), `CSS_ROTATE` (64), `CSS_SCALE` (128)                                                                                                                                                                                                     |
| **Deltas**    | `rect.css.diff`  | Per-frame pre/post delta (`uint24`) | **Byte 0 (`DF_RASTER` `0x0000FF`):** `DF_HTML` (1), `DF_TWEEN` (2), `DF_PHASE` (4), `DF_SIZE` (8) **Byte 1 (`DF_XFORM` `0x00FF00 \| DF_SIZE`):** `DF_SCROLL` (256), `DF_TRANSLATE` (512), `DF_ROTATE` (1024), `DF_SCALE` (2048) **Byte 2 (`DF_TAX` `0xFF0000`):** `DF_CANONICAL_MIX` (1<<16), `DF_MATURE` (1<<17), `DF_CYCLIC` (1<<18), `DF_PURE_SCROLL` (1<<19), `DF_BOX90` (1<<20), `DF_CADENCE` (1<<21) |

### Core `Rect` Properties & Eligibility

- **`major` / `minor`:** `major` is `"atlas"` (InstancedMesh shader plane) or `"other"` (`loader`, `wire`, CORS `iframe`/`object`, `native3d` CSS3D). `minor` grades node role (`"self"`, `"child"`, `"poster"`, `"native"`, `"loader"`, `"wire"`).
- **`phase`:** Interactive state machine: `0` (idle) → `1` (enter `:hover/:focus/:active`) → `2` (active hold) → `3` (exit) / `4` (tail fuse pending via `TTime.due`) → `0`.
- **`uv`:** `{ mip, baseMip, w, x, y, wX, wY, sharedKey, lastHash }`. Tiers `"+0.25"`, `"+0.50"`, `"+1.00"`, `"+2.00"` packed into `512x512` `CanvasTexture` (`Grade.makeUV` / `grade.mmFull`).
- **`rect.bprop(grade)`:** Atlas priority tier (`-1`: skip, `0`: phase/core unpainted, `1`: requeued core composite, `2`: core composite / peripheral unpainted, `3`: bleed/structural).

---

## 2. Bloom (Speculative Sweep & Skip Gate)

Frame-ephemeral hypervisor (`rect.bloom = { mask, code, ttl }`) pre-qualifying shallow updates in `step.rate` to bypass redundant CSS/matrix passes in `set.box`.

| **Symbol / Code**  | **Value** | **Role & Pipeline Effect**                                                                                  |
| ------------------ | --------- | ----------------------------------------------------------------------------------------------------------- |
| `Bloom.NONE`       | `0`       | Idle: no DOM/style delta; skips work unless woken by fuse/boundary.                                         |
| `Bloom.GREEN`      | `1`       | Kept: shallow raster/style diff pushed (`ttl = 1`); skips matrix recompute in `set.box`.                    |
| `Bloom.RED`        | `2`       | Evicted: `DF_XFORM` changed or fuse invalidated shallow path (`ttl = 0`); forces full matrix update.        |
| `Bloom.BROWN`      | `3`       | Spread: anonymous/nested child tween infected composite parent (`F_PUSH`, `ttl = 1` when `quality > 0.33`). |
| `Bloom.F_WAVE`     | `1 << 0`  | Pre-qualified in `step.rate` speculative wave.                                                              |
| `Bloom.F_PUSH`     | `1 << 1`  | Child → parent infection flag (`push_bloom` / `push_back`).                                                 |
| `Bloom.F_CSS`      | `1 << 2`  | `Mod.set.css` already settled on current `grade.frame`.                                                     |
| `Bloom.SKIP_XFORM` | `Symbol`  | Returned by `Mod.set.box()` when `Bloom.gate()` confirms geometry transform is unchanged.                   |

### Bloom Lifecycle Methods

- **`Bloom.decay(rect, fuseOpen)`:** Resets `mask/code/ttl` at `step.rate` entry if `fuseOpen` (`!TTime.st.fuse.flush`) or `ttl <= 0`; otherwise strips `F_WAVE | F_CSS` and decrements `ttl`.
- **`Bloom.shouldWake(rect, grade, ctx)`:** Single wake authority in `step.rate`; returns `true` on `fuseOpen`, `boundaryCrossed`, `phase`, unpainted fovea, `ST_REQUEUE`, `simhash`, `ux.o`, `hasTween`, active `bloom`, parent rotate/scale, or `Taxonomy.is(rect, "moved")`.
- **`Bloom.gate(rect, frame, hasScroll)`:** Returns `{ skipCss, skipXform }`; `skipXform` is `true` when `F_CSS` & `F_WAVE` are set on `frame`, `!hasScroll`, `!DF_XFORM`, and `code !== Bloom.RED`.

---

## 3. TTime (Cadence Clock & Fuse Scheduler)

Decoupled timebase (`TTime.st` sealed) governing gate ticks, adaptive quality, and one-shot deadlines.

| **Property / Method**          | **Type / Signature**            | **Semantics**                                                                                                                                                                                                                                    |
| ------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TTime.delay`                  | `number` (ms)                   | Target loop interval (default `500`, `0` = uncapped `16.67ms` floor; values `< 1` auto-scale `* 1000`).                                                                                                                                          |
| `TTime.quality`                | `0.125 .. 1.0`                  | Clamped ratio of `16.67ms / lastWorkMs` (EMA weighted `0.25` prev + `0.75` sample in `TTime.commit()`).                                                                                                                                          |
| `TTime.st.gate`                | `boolean`                       | Primary cadence tick (`elapsedMs >= budgetMs * 0.9` or `budgetMs <= 16.67ms`).                                                                                                                                                                   |
| `TTime.st.subsub`              | `boolean`                       | Inter-gate subframe (`!gate && quality >= 0.4 && lastWorkMs < 16.67ms`); drives `step.transforms` geometry.                                                                                                                                      |
| `TTime.st.pingpong`            | `boolean`                       | Texture/script cadence (`gate && sinceTexMs >= texIntervalMs`); paces `toSvg` and `onBeforeRender`.                                                                                                                                              |
| `TTime.st.fuse.flush`          | `number` (ms)                   | Global provenance sweep deadline (`max(1000, delay * 4)`); `0` indicates open sweep window.                                                                                                                                                      |
| `TTime.sliceBudget()`          | `() => 6 \| 12`                 | `MAX_IN_FLIGHT` concurrent `toSvg` raster decodes (`6` when `quality < 0.5`, else `12`).                                                                                                                                                         |
| `TTime.due(key, spanMs, opts)` | `(string, number, obj) => bool` | `spanMs > 0`: schedules coalesced slot (`bucket = max(16, delay * 0.5)`). `spanMs === 0`: drains expired slots, invokes `opts.fn({ key, status, ms })` where `status` is `"complete" \| "lowres" \| "expired"`, returns `true` if `flush: true`. |

---

## 4. Taxonomy & 4-Layer Packed CC Ring

Predicate classifier and wall-clock cadence learning (`WeakMap<Rect, History>`).

### `Taxonomy.is(rect, query, opts)`

- **`"moved"`:** Center or box size delta exceeds `SUB_UNIT` (`0.5px`), or `0px` when `opts === Taxonomy.PURE`.
- **`"scroll"`:** `DF_SCROLL` active; with `{ pure: true }`, rejects if `DF_RASTER | DF_ROTATE | DF_SCALE` are present.
- **`"box90"`:** `CSS_ROTATE` active and `rotation.z` is an orthogonal multiple of π/2 (± 10⁻³ rad).
- **`"phase"` / `"visible"` / `"idle"` / `"locked"`:** Checks active transition edge (`phase === 1 || 3`), core viewport (`inPolar >= 4`), resting state, or `sentinels >= 2`.
- **`"canonical"`:** Painted, non-animated, resting rect inside active `fuse.flush` window (skips tween property scan).
- **`"cadence"`:** Wall-clock slot energy `>= 4` in `xform` (`shiftX=6`, `64ms`/slot) or `atlas` (`shiftR=7`, `128ms`/slot) 16-slot rings.

### `Taxonomy.band(rect, domain, opts)` — 4-Layer Byte Unpack (`Uint8Array(16)`)

Biased forward by `+1/8` slot (`now + (1 << (shift - 3))`) so predictions are never early.

| **Bits** | **Mask** | **Field**                | **Semantics**                                                                                     |
| -------- | -------- | ------------------------ | ------------------------------------------------------------------------------------------------- |
| `0..2`   | `0x07`   | `e` (Energy `0..7`)      | Accumulated activity energy in wall-clock slice (`+1` or `+2` gain per active step).              |
| `3..4`   | `0x18`   | `lr` (Learn Rate `1..4`) | Adaptive decay/learning step (`((raw >> 3) & 0x03) + 1`).                                         |
| `5`      | `0x20`   | `dense`                  | Contiguous multi-slot burst flag (`e >= 2` or adjacent active slot).                              |
| `6`      | `0x40`   | `sentinel`               | **Sentinel Guard:** Provenance lock (`e >= 4 && lr <= 2`); `>= 2` sentinels sets `DF_MATURE`.     |
| `7`      | `0x80`   | `candidate`              | **Best Candidate:** Promoted into Sentinel Guard during coalesced `TTime.due("cc_" + idx)` sweep. |

- **`Taxonomy.role(rect, domain, ctx)`:** Synthesizes `"phase"` (enter/exit + tail `TTime.due`), `"xform"` (`DF_PURE_SCROLL | DF_BOX90`), and `"css"` (updates CC rings, schedules `cc_${idx}` sweep, sets `DF_TAX` flags).

---

## 5. Clone (toSvg LOD & Subtree Filtering)

Controls DOM serialization into atlas cells via `Clone.lod(rect, options, batchLoad)`.

| **Stage**      | **Trigger Condition**                                 | **Subtree Filter (`options.filter`)**                                                                                             | **Style Set & Mutation (`onClone`)**                                                                                        |
| -------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **0: Normal**  | Default (`pressure < resistance && quality >= 0.5`)   | `Clone.filterNode(n, 0, el)`: progressive complexity load `siblings + depth * (children + 1) <= budget` (`~17..53` scaled by mip) | `Clone.styleNode` (full 63 CSS properties)                                                                                  |
| **1: Draft**   | `pressure >= resistance \|\| quality < 0.5`           | `Clone.filterNode(n, 1, el)`: tighter budget (`~9..29`)                                                                           | `Clone.styleDraft` (drops `filter`, `text-shadow`, `mix-blend-mode`) + `Clone.ghostClone` (masks text to `\u2584`/`\u2582`) |
| **2: Economy** | `fov.dpr <= 0.25 \|\| (quality <= 0.2 && ST_PAINTED)` | `n === rect.el` (root element only; children stripped)                                                                            | `Clone.styleEconomy` (13 box/color props) + `Clone.economyClone` (22% `color-mix` fill + `1px` outline)                     |

- **Non-Composite (`!(state & ST_COMPOSITE)`):** Uses `Clone.filterRoot` (`() => false`), `Clone.cloneRoot` (`root.replaceChildren()`), and `Clone.styleRoot` (16 background/border props) to isolate container backgrounds.

---

## 6. Utilities: `Utils.diffs` & `Utils.eq`

### `Utils.diffs(type, opts)`

- **`"rect"`:** Returns `true` if `!el.clientWidth || !el.clientHeight`.
- **`"matrix"`:** Compares `style.transform` against memoized `entry.raw` in `Mod.set.css.scratch.cache`.
- **`"tween"`:** Checks running CSS transitions/animations; `{ ms: true }` returns max `duration + delay` in ms; `{ active: true, vals }` diffs `Precept.tween` properties.
- **`"flow"`:** `style.zIndex >= 9 && (position === "fixed" || position === "absolute")`.
- **`"phase"`:** Tests `grade.capture` `Set`s (`:hover`, `:active`, and `:focus` edge transitions) on eligible `atlas` rects.

### `Utils.eq(value, opts)`

- **Precision Round (default):** Rounds numbers to `eps` decimal places (`opts.epsilon ?? 3`, default `1e-3`).
- **Object / Number Diff (`{ diff: B, epsilon?, string? }`):** Compares scalars within tolerance `0.5 * 10 ** -eps`, shallow keys across objects, or `JSON.stringify` when `opts.string` is truthy.
- **Running Mean (`{ avg: { average, count } }`):** Online Welford-style incremental average update (`average += (value - average) / (1 + count)`), used for `grade.atlas.avg` mip area thresholds.

## 7. Quick-Reference Code Patterns

### Schedule Settled Tail Paint (`TTime.due`)

```js
const remainMs = Utils.diffs("tween", { rect, ms: true }) - TTime.delay * 0.5;
if (remainMs > 0) TTime.due(rect.idx, remainMs, { flush: true });
```

### Query Cadence & Sub-Pixel Motion (`Taxonomy`)

```js
if (Taxonomy.is(rect, "scroll", Taxonomy.PURE)) {
  /* fast-path translate */
}
if (Taxonomy.is(rect, "moved", Taxonomy.PURE)) {
  /* exact > 0px delta */
}
const { sentinel, nextMs } = Taxonomy.band(rect, "xform");
```

### `//_THREE_` Foreign Script Lifecycle (`Precept.parse`)

```js
//_THREE_ identifier
const { Props, TTime, Taxonomy, Bloom, Utils } = MP;
foreign.add(mesh); // Auto-disposed in Utils.end(grade, "grade")
window.addEventListener("pointerdown", onDown, { signal }); // Auto-aborted
return {
  opts: { depth: 8, inPolar: 4, delay: 16.67, pointer: true },
  onAfterTree(grade, omni, signal) {
    /* grade.atlas.instanced ready */
  },
  onBeforeRender() {
    /* runs on TTime.st.pingpong */
  },
  unload() {
    /* manual external cleanup */
  },
};
```
