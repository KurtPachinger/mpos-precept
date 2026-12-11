---
name: "unproject-map"
description: "Paths for 2D/3D updates of structure, conversion, and tracking. Steps in domain/range hierarchy to map group, align target, and dispatch events. Bounds to tune as anemic/infectious tree grade becomes detached from DOM/scene spatial projection."
---

## Schema: ViewModel

Heuristic sieve for: **(1)** queue priority (`event + element`); **(2)** framerate deviance/loss (`time + quality`) ; **(3)** asset class (`geometry + material`).

### Assert (foreground reason):

- filter list of standard 2d elements mapped to 3d augmentations for: effective common logic waterfall, explicit/implicit criteria groups;
- compose conditions which prioritize inheritance to reduce sets for: nodeType, FileLoader, update queue;
- integrity of numeric precision is critical for: bounding box hit test, catch error (Infinity, NaN, nullish), mode (color depth, power, performance), pack compressed data on GPU, quality frames sequence;
- optimize ThreeJS usage (checks, needsUpdate, buffer, batch, lights/materials, OffscreenCanvas, copyTextureToTexture, dynamicDrawUsage, imageBitmap, WebWorker) for: 1:1 dps quality, at 30-120fps+, on low-end devices;
- perspective on (2d/3d) box matrix transform chain: **(0)** set epsilon-delta in pipeline of accurate 2d => 3d recreation; **(1)** DOM/CSS is orthographic, requiring perspective set 1000-10000px on parent element, for approximate camera foreshortening; **(2)** z-Index equations for stacking/clipping are prone to unit accuracy; **(3)** angles are of non-commutative order, with variable units (deg/rad/turn), euler gimbal; **(4)** bad dimensions from "live" access (get delayed, slow loop async, noncontinuous set, redundant update) result in distortion (scale, perspective, pinch around origin); **(5)** derived coordinates of textures and events may drift: mirror/backface, redundant effects (zoom, skew/warp, transition key), click, GPU-blur, inPolar offset;

### Avoid (background reason):

- handle updates for: **(1)** live race conditions (Events, async/await, try/catch, cache); **(2)** long-running process (renderer, canvas, matrix);
- inner loops eagerly reuse flags (rect.el, grade.wait) to check for: **(0)** cache memo for recursion, accumulate; **(1)** overload options parameters; **(2)** patterns to short-circuit, early-exit, or tail-call; **(3)** prospective unrolling of shared updates (!inPolar, children.length, :pseudo...);
- quantify balanced resolutions for: depth of blocking updates (map size/area, dom node tree) may be tuned to consider **(1)** overall lossiness (canvas/fps); **(2)** call stack (bigger/less or smaller/more) of discrete DOM node types; **(3)** idle/explicit jobs (#reflow, #rect.ux);
- performance bottlenecks are graded per-frame for: visibility, quality, latency throttle, event phase of user activity;
- calibrate ViewModel for: **(1)** responsive perception: user type and ux intent: (variable interface focus, not movie) even at full page + 1 large active element; **(2)** focus pattern: target FPS at ~2-deep for ~20 elements, limit loss at depth for active elements; **(3)** frame rate: stable 15fps minimum - 120fps, (no major spike / freeze); **(4)** frame deviance: frame sync/align, race-to-idle/burst priority, rate 1/all (downgrade/partial/skip); **(5)** pingpong frame: debounce work pools to align sync (state, rate, quality);

## Schema: Reference

### Canonical ViewModel Structure

Pattern for method shape (or elevated Class) and local parameter memo (mutation versus reference errors). Features may evolve (as `boolean -> truthy or {} -> hoisted helper`). Terms coaelesce with progress (cadence vs provenance), for example: `:hover -> phase -> bloom` conjure clear roles.

```js
/* JSDoc: quick reference example */
module = function (truthy, opts = {}) {
  const { local, proto } = mpvar;
  let memo = {
    frame: opts.frame || 0,
    mode: truthy.isObject3D() ? "update" : "init",
    tool: { mapA: [], mapB: this.queue() },
  };

  // state accumulate and update
  memo.tool.oo = ooTransform();
  if (proto.gate && memo.tool.oo) this.rebuild();
};
```

### Time Load Balance

Render slice routines interleave differs to smooth job distribution (using sync gates, caches, and lossy assets).

| Decorator      | Description                           | Use                     |
| :------------- | :------------------------------------ | :---------------------- |
| `gate`         | (FIFO) render time measure            | ground truth            |
| `subsub`       | (Batch) idle                          | !!burst                 |
| `pingpong`     | (Round robin) gate or slice is stable | !!50% load balance      |
| `!flush[fuse]` | scheduled reconciliation              | prune effects           |
| `step.quality` | multifactor normalized                | performance             |
|                |                                       | @balance stale negation |
