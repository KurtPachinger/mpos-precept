# TTime Reference

**Role:** Sealed singleton cadence clock (`TTime`), adaptive quality governor, and coalesced deadline scheduler (`TTime.due` / `TTime.st.fuse`) decoupling DOM/CSS/texture work from the Three.js render loop.

**Pipeline Flow:** `Mod.step.sync` (`TTime.tick()`) → `Mod.step.rate` (`TTime.st.fuse.flush` / `TTime.due(idx, 0)`) → `Mod.step.atlas` (`TTime.sliceBudget()` / `TTime.st.pingpong`) → `Mod.step.transforms` (`TTime.st.subsub`) → `UX.render` (`TTime.commit()`).

---

## 1. Constants, Properties & Sealed State (`TTime.st`)

### Static Configuration & Telemetry

| Member                | Type / Range    | Default  | Semantics & Calculation                                                                                                                                                                            |
| :-------------------- | :-------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TTime.MAX_FUSE_MS`   | `number` (ms)   | `30_000` | Upper clamp (`30s`) on any single scheduled `TTime.due` deadline span.                                                                                                                             |
| `TTime.#TEX_FLOOR_MS` | `number` (ms)   | `16.667` | Baseline 60Hz frame budget (`1000 / 60`); anchor for `quality` and `pingpong`.                                                                                                                     |
| `TTime.delay`         | `number` (ms)   | `500`    | Getter/setter for target loop interval. Values `<= 0` set `0` (uncapped `16.67ms` floor); values `< 1` auto-scale `* 1000` (e.g., `0.0333` → `33.3ms`). Clamps `#budgetMs` to `[2.083ms, 1000ms]`. |
| `TTime.now`           | `number` (ms)   | `0`      | Timestamp (`performance.now()`) captured at the latest `TTime.tick()` call.                                                                                                                        |
| `TTime.quality`       | `0.125 .. 1.0`  | `1`      | Adaptive budget ratio: `clamp(16.667 / #lastWorkMs, 0.125, 1.0)` rounded to 3 decimals.                                                                                                            |
| `TTime.slow`          | `false \| 1..8` | `false`  | Background/unfocused tab backoff multiplier (`UX.render` ramps delay up to `2000ms` and halves `pixelRatio`).                                                                                      |

### Sealed Cadence Flags (`TTime.st`)

| Flag / Field          | Type          | Trigger Condition & Pipeline Role                                                                                                                                                                           |
| :-------------------- | :------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TTime.st.gate`       | `boolean`     | **Primary Tick:** `true` when `#budgetMs <= 16.667` or `elapsedMs >= #budgetMs * 0.9`. Drives `step.rate`, `step.atlas`, `step.transforms`, and `UX.render`.                                                |
| `TTime.st.subsub`     | `boolean`     | **Sub-Frame Geometry Tick:** `!gate && quality >= 0.4 && #lastWorkMs < 16.667`. Bypasses `step.rate` to update `step.transforms` geometry between slow `gate` ticks.                                        |
| `TTime.st.pingpong`   | `boolean`     | **Texture / Script Cadence:** `gate && sinceTexMs >= texIntervalMs` where `texIntervalMs = max(33.33, 33.33 / max(0.25, quality))`. Paces `toSvg` rasterization, `onBeforeRender`, and GIF/SDF ticks.       |
| `TTime.st.fuse`       | `Object`      | Deadline registry keyed by `"flush"`, `rect.idx`, `"cc_" + idx`, or custom strings.                                                                                                                         |
| `TTime.st.fuse.flush` | `number` (ms) | **Global Provenance Sweep Deadline:** Set to `now + max(1000, delay * 4)` on `gate`. When `0` (expired), `fuseOpen = true` triggers full `Bloom.decay`, `simhash` drift checks, and bounding box refreshes. |

---

## 2. Core Clock & Budget Methods

| Method                     | Signature                        | Execution Stage & Responsibility                                                                                                                                                                                                    |
| :------------------------- | :------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TTime.tick(now, advance)` | `(number?, boolean?) => boolean` | Evaluates `gate`, `quality`, `subsub`, and `pingpong`. When `advance = true` (default in `step.sync`), starts `#workStartMs` timer, advances `#lastGateMs`/`#lastTexMs`, schedules `flush`, and auto-drains expired `st.fuse` keys. |
| `TTime.commit()`           | `() => void`                     | Ends `#workStartMs` sample at the tail of `UX.render` (or non-rendering subframe exit); updates `#lastWorkMs` via EMA (`0.25 * prev + 0.75 * sample`).                                                                              |
| `TTime.reset()`            | `() => void`                     | Zeroes internal timestamps (`#lastGateMs`, `#lastTexMs`, `#lastWorkMs`, `#workStartMs`), resets `fuse.flush = 0`, and deletes all dynamic `st.fuse` keys.                                                                           |
| `TTime.sliceBudget()`      | `() => 6 \| 12`                  | Returns `MAX_IN_FLIGHT` concurrent `toSvg` raster decodes for `Mod.step.atlas` (`6` when `quality < 0.5`, otherwise `12`).                                                                                                          |

---

## 3. One-Shot Deadline Scheduler (`TTime.due`)

Coalesces bursty events into aligned wall-clock buckets and binds trailing flushes or callbacks to `gate` ticks.

### Signature & Modes

- **Schedule (`spanMs > 0`):** `TTime.due(key, spanMs, opts = {}) => false`
  - Computes `at = now + min(spanMs, opts.maxMs ?? MAX_FUSE_MS)`.
  - Coalesces into an existing slot in `st.fuse[key]` if `Math.abs(slot.at - at) <= max(16, delay * 0.5)` (increments `slot.hits`, ORs `slot.flush`, adds `opts.fn` to `slot.fns` `Set`).
  - Maintains `st.fuse[key]` sorted ascending by `at`.
- **Poll / Drain (`spanMs === 0`):** `TTime.due(key, 0, opts = {}) => boolean`
  - Shifts all slots where `now >= slot.at`, invokes `opts.fn({ key, status, ms })`, and deletes `st.fuse[key]` once empty.
  - Returns `true` if **any** drained slot had `flush: true` (used in `step.rate` to set `Rect.ST_REQUEUE`).

### Slot Shape & Callback Payload

| Structure            | Fields                     | Semantics                                                                                                                                                                                                        |
| :------------------- | :------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fuse Slot**        | `{ at, flush, fns, hits }` | `at`: target timestamp; `flush`: boolean paint flag; `fns`: deduplicated `Set<Function> \| null`; `hits`: coalesced trigger count.                                                                               |
| **Callback Payload** | `{ key, status, ms }`      | `key`: fuse identifier; `ms`: `lateMs = max(0, now - slot.at)`; `status`: `"complete"` (`hits === 1`, within grace), `"lowres"` (`hits > 1` coalesced burst), or `"expired"` (`lateMs > max(delay * 2, 66.67)`). |

---

## 4. Quick-Reference Usage Patterns

### 1. Settled CSS Transition Tail Flush

```js
const remainMs = Utils.diffs("tween", { rect, ms: true }) - TTime.delay * 0.5;
if (remainMs > 0) {
  TTime.due(rect.idx, remainMs, { flush: true });
}
```

### 2. Debounced Burst Coalescing (`"lowres"` Detection)

```js
window.addEventListener(
  "resize",
  () => {
    TTime.due("viewport_settle", 300, {
      fn: ({ status, ms }) => {
        // status === "lowres" if multiple events coalesced into this bucket
        recomputeLayoutMetrics(status, ms);
      },
    });
  },
  { passive: true },
);
```

### 3. Latency-Strict Window (`"expired"` Guard)

```js
TTime.due("parry_window", 250, {
  flush: true,
  fn: ({ status, ms }) => {
    if (status === "expired") handleLateInput(ms);
    else resolveWindowClosed();
  },
});
```
