# TTime.due / st.fuse

One-shot deadline scheduler keyed by `data-idx` (or custom key), binding trailing visual flushes and deduplicated callbacks to the same gate tick.

## Shape

- `TTime.st.fuse.flush` (`number`): Global 1000ms sweep deadline.
- `TTime.st.fuse[key]` (`Array<Slot>`): Per-element/key deadline slots:
  - `at`: `now + min(spanMs, cap)`
  - `flush`: `boolean` — enqueue `rect` (`Rect.ST_REQUEUE`) for paint on expiry
  - `fns`: `Set<Function> | null` — deduplicated handlers for this slot
  - `hits`: `number` — trigger count within coalescing bucket (`max(16, delay * 0.5)`)

## API

- **Schedule:** `TTime.due(key, spanMs, { flush?: boolean, fn?: Function, maxMs?: number })` -> `false`
- **Poll/Drain:** `TTime.due(key, 0)` -> `boolean` (`true` if any expired slot had `flush: true`)
- **Callback Payload:** `fn({ key, status, ms })`
  - `status`: `"complete"` (1 hit, within grace) | `"lowres"` (`hits > 1` coalesced) | `"expired"` (`lateMs > graceMs`)
  - `ms`: `lateMs` (`now - slot.at`)

---

## Real-World Examples

### 1. CSS Transition Tail Flush (Settled State Capture)
Capture the final settled state of a CSS transition without burning intermediate atlas paints, moderated by the active loop `delay`.

```javascript
const tailMs = Utils.diffs("tween", { rect, ms: true });
const remainMs = tailMs - TTime.delay * 0.5;
if (remainMs > 0) {
  TTime.due(rect.idx, remainMs, { flush: true });
}
```

### 2. Low-Latency Game / Combo Window Feedback
Enforce a strict input window where late execution (`"expired"`) counts as a miss rather than retroactively granting a hit after a frame stall.

```javascript
// Arm a 250ms parry/combo window on target element "14"
TTime.due("14", 250, {
  flush: true,
  fn: ({ status, ms }) => {
    if (status === "expired") {
      showComboResult("MISS (late +" + Math.round(ms) + "ms)");
    } else {
      showComboResult("PARRY WINDOW CLOSED");
    }
  },
});
```

### 3. Away / Idle Tab Detection & Heartbeat
Detect when a user returns to a backgrounded or throttled tab (`status === "expired"`) to resync live state without stacking missed intervals.

```javascript
(function pollPresence() {
  TTime.due("tab_presence", 1000, {
    fn: ({ status, ms }) => {
      if (status === "expired") {
        console.info(`Resumed after ${Math.round(ms)}ms away — refreshing data`);
        syncRemoteState();
      }
      pollPresence();
    },
  });
})();
```

### 4. Asset / Media Load Watchdog & Fallback Snapshot
Pair an async resource load (`<iframe>`, `<video>`, or GLTF model) with a visual fallback flush and timeout alert if the load stalls.

```javascript
// Snap media poster at 400ms and verify completion at 3000ms
TTime.due(mediaIdx, 400, { flush: true });
TTime.due(mediaIdx, 3000, {
  flush: true,
  fn: ({ key, status }) => {
    const rect = MP.Props.grade?.rects.get(key);
    if (rect && !rect.obj?.children.length) {
      console.warn(`Asset [data-idx="${key}"] still empty (${status})`);
    }
  },
});
```

### 5. High-Frequency Burst Coalescing (Scroll / Resize Settle)
Collapse dozens of rapid events into a single `"lowres"` trailing callback once input settles, while repainting crisp typography/LOD.

```javascript
window.addEventListener("resize", () => {
  TTime.due("viewport_settle", 300, {
    fn: ({ status, ms }) => {
      // Fires once after resize stops; status === "lowres" when coalesced
      recomputeLayoutMetrics(status, ms);
    },
  });
}, { passive: true });
```

### 6. Multi-Beat Choreography (`//_THREE_` Foreign Script)
Schedule independent beats on the same key so visual flushes and 3D transforms stay locked to the render gate instead of drifting with raw `setTimeout`.

```javascript
//_THREE_
MP.TTime.due("stage_cue", 200, {
  fn: ({ status }) => status !== "expired" && (foreign.visible = true),
});
MP.TTime.due("stage_cue", 850, {
  fn: () => {
    const rootIdx = MP.Props.grade?.el?.dataset?.idx;
    if (rootIdx) MP.TTime.due(rootIdx, 16, { flush: true });
  },
});
```
