# Bloom Reference

**Role:** Frame-ephemeral speculative pre-pass (`rect.bloom = { mask, code, ttl }`) that pre-qualifies shallow DOM/CSS updates in `Mod.step.rate` to bypass redundant CSS and matrix recomputations in `Mod.set.box`.

**Pipeline Flow:** `Mod.step.rate` (`Bloom.sync` → `Bloom.decay` → `Bloom.shouldWake` → `Mod.set.css` → `Bloom.classify` / `Bloom.infect`) → `Mod.set.box` (`Bloom.gate` → `Bloom.SKIP_XFORM`) → `Mod.step.transforms` (`Bloom.swatch` instance tinting).

---

## 1. Constants, Codes & Bitmasks

### Classification Codes (`rect.bloom.code`)

| Constant      | Value | Swatch (`opt.bloom`)        | Semantics & Pipeline Outcome                                                                                         |
| :------------ | :---- | :-------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| `Bloom.NONE`  | `0`   | `null` (`#404040` fallback) | **Idle:** No DOM/style delta; skips matrix transform unless woken by boundary/fuse.                                  |
| `Bloom.GREEN` | `1`   | `"green"`                   | **Kept (Shallow):** Style/raster diff pushed (`ttl = 1`); `Bloom.gate` skips matrix transform in `set.box`.          |
| `Bloom.RED`   | `2`   | `"red"`                     | **Evicted (Heavy):** `DF_XFORM` changed or energy budget failed (`ttl = 0`); forces full matrix update in `set.box`. |
| `Bloom.BROWN` | `3`   | `"saddlebrown"`             | **Spread (Infected):** Child/descendant tween infected composite parent (`F_PUSH`, `ttl = 1` when `quality > 0.33`). |

### State Bitmasks (`rect.bloom.mask`) & Sentinels

| Constant           | Value                       | Semantics                                                                                       |
| :----------------- | :-------------------------- | :---------------------------------------------------------------------------------------------- |
| `Bloom.F_WAVE`     | `1 << 0` (`1`)              | Pre-qualified in `step.rate` speculative wave; required for `skipXform` fast-path.              |
| `Bloom.F_PUSH`     | `1 << 1` (`2`)              | Child → parent infection flag (`push_bloom` / `push_back`); injects `DF_TWEEN` in `set.css`.    |
| `Bloom.F_CSS`      | `1 << 2` (`4`)              | Marks `Mod.set.css` as already settled on the current `grade.frame`.                            |
| `Bloom.SKIP_XFORM` | `Symbol("bloom.skipXform")` | Sentinel returned by `Mod.set.box()` when `Bloom.gate()` confirms geometry matrix is unchanged. |

---

## 2. Core API & Lifecycle Methods

| Method                               | Signature                                           | Execution Stage & Responsibility                                                                                                                                                    |
| :----------------------------------- | :-------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Bloom.make()`                       | `() => { mask: 0, code: 0, ttl: 0 }`                | Allocates default zeroed Bloom struct on `Rect` instantiation.                                                                                                                      |
| `Bloom.ensure(rect)`                 | `(Rect) => BloomObj`                                | Lazily initializes `rect.bloom` if missing or non-object.                                                                                                                           |
| `Bloom.sync(enabled, grade)`         | `(boolean, Grade) => void`                          | Toggles `Assets.mat_shader.userData.nodeBloom.value` (`1` or `0`); clears `[data-bloom]`, resets wireframes, and forces `TTime.st.fuse.flush = 0` when disabled.                    |
| `Bloom.decay(rect, fuseOpen)`        | `(Rect, boolean) => BloomObj`                       | Runs at `step.rate` entry (and on `fuseDue`); zeroes `mask/code/ttl` if `fuseOpen` (`!TTime.st.fuse.flush`) or `ttl <= 0`, otherwise clears `F_WAVE \| F_CSS` and decrements `ttl`. |
| `Bloom.shouldWake(rect, grade, ctx)` | `(Rect, Grade, WakeCtx) => boolean`                 | Sole wake authority in `step.rate` (`ctx = { fuseOpen, boundaryCrossed, phase, entry }`); gates whether `Mod.set.css` runs on `rect`.                                               |
| `Bloom.infect(parent, energyOk)`     | `(Rect, boolean) => void`                           | Propagates child activity (`F_PUSH`) onto composite parent; assigns `BROWN` (`ttl = 1`) if `energyOk`, else evicts to `RED` (`ttl = 0`).                                            |
| `Bloom.classify(rect)`               | `(Rect) => BloomObj`                                | Runs at tail of `Mod.set.css`; sets `F_CSS` and resolves `code` (`NONE`, `RED`, `BROWN`, or `GREEN`) from `rect.css.diff` and `F_PUSH`.                                             |
| `Bloom.gate(rect, frame, hasScroll)` | `(Rect, number, boolean) => { skipCss, skipXform }` | Evaluates skip authority inside `Mod.set.box` before CSS or matrix math executes.                                                                                                   |
| `Bloom.swatch(code)`                 | `(number) => string \| null`                        | Maps `Bloom` code to CSS debug color (`"green"`, `"red"`, `"saddlebrown"`, or `null`) for `InstancedMesh` color buffer.                                                             |

---

## 3. Decision Rules & Gate Logic

### Wake Conditions (`Bloom.shouldWake`)

Returns `true` immediately if **any** condition holds (otherwise `rect.frame = step.frame` and `rect` sleeps):

1. **Global/Edge Triggers:** `fuseOpen` (`!TTime.st.fuse.flush`), `boundaryCrossed` (`wasFovea !== inFovea`), `phase`, `rect.frame < 0`, or `Taxonomy.is(rect, "phase")`.
2. **Unpainted Fovea:** `(state & ST_FOVEA)` on `"atlas"` rect lacking `ST_PAINTED | ST_DIRTY`.
3. **Active Deltas:** `ST_REQUEUE`, `rect.css.simhash`, `rect.ux.o > 0`, or `(rect.css.diff & (DF_RASTER | DF_XFORM)) !== 0`.
4. **Memoized/Ephemeral Activity:** `entry?.hasTween`, `bloom.code !== Bloom.NONE`, or `(bloom.mask & Bloom.F_PUSH) !== 0`.
5. **Hierarchy & Motion:** Parent rect has `DF_ROTATE | DF_SCALE`, or `Taxonomy.is(rect, "moved")` exceeds `SUB_UNIT` (`0.5px`).

### Skip Gate Conditions (`Bloom.gate`)

- **`skipCss`:** `true` whenever `rect.frame === frame` (already evaluated in `step.rate`).
- **`skipXform`:** `true` only when **all** hold:
  - `settledThisFrame`: `rect.frame === frame && (b.mask & Bloom.F_CSS) !== 0`.
  - `shallow`: `(b.mask & Bloom.F_WAVE) !== 0 && !(rect.css.diff & Rect.DF_XFORM)`.
  - `!hasScroll && hasObj && rect.frame >= 0 && b.code !== Bloom.RED`.

### Child-to-Parent Infection (`push_bloom` in `step.rate`)

- **Target:** Composite fovea rects (`ST_FOVEA && ST_COMPOSITE`, excluding `document.body`).
- **Discovery:** Queries `:scope > [data-idx], :scope > [data-idx] > [data-idx], :scope :not([data-idx])` (capped at 32 nodes) on `fuseOpen` or cache miss.
- **Branch A (Graded `[data-idx]` child):** Wakes child early; if child classifies as `RED` or `BROWN`, calls `Bloom.infect(rect, energyOk)`.
- **Branch B (Anonymous descendant):** On `rect.diffs.simhash`, `:hover/:active/:focus`, or `(isAnim && TTime.st.pingpong)`, sets `DF_TWEEN` on parent, calls `Bloom.infect(parent, energyOk)` (`energyOk = TTime.quality > 0.33 && Boolean(TTime.st.fuse.flush)`), and adds parent to `step.queue`.
