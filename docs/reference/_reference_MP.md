# MP.\* Core Reference `{Props, View, UX, Mod, Utils}`

**Role:** Core runtime orchestration layer managing shared configuration state (`Props`), WebGPU/CSS3D stage initialization (`View`), event/raycast/reflow scheduling (`UX`), DOM-to-Three.js build & frame-step pipelines (`Mod`), and pure helper primitives (`Utils`).

**Pipeline Flow:** `View(opts)` → `Mod.view.add` (`treeFlat` → `treeDeep` → `treeSort`) → `UX.reflow` → `Mod.step.sync` (`rate` → `atlas` → `transforms`) → `UX.render`.

---

## 1. `Props` (Shared Runtime State & Options)

Mutable singleton state container shared across all MPOS modules and injected into `//_THREE_` scripts via `MP.Props`.

| Property                                           | Type / Default                     | Semantics & Lifecycle                                                                                                                                                                                                                                             |
| :------------------------------------------------- | :--------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Props.batch`                                      | `number` (`0`)                     | Global build counter incremented on each `new Grade()`; invalidates stale async callbacks.                                                                                                                                                                        |
| `Props.cache`                                      | `Map`                              | Lifecycle hook buckets (`"onBeforeRender"`, `"onAfterTree"`, `"onAfterLoad"`), `"foreign_<hash>"` script entries, and cached asset keys.                                                                                                                          |
| `Props.fov`                                        | `{ basis, dpr, width, height, z }` | Viewport metrics (`basis = (width + height) / 2`, `dpr` clamped `[0.125, 2]` via `Utils.dpr()`, `z = 8` base box depth).                                                                                                                                          |
| `Props.opt`                                        | `Object`                           | Active user/GUI/template parameters: `request` (`"xml_suite.html"`), `selector` (`"main"`), `custom` (`"media/tetrix.svg"`), `depth` (`8`), `inPolar` (`4`), `arc` (`0.0`), `delay` (`500`), `bloom` (`false`), `pointer` (`false`), plus `opt.update(selector)`. |
| `Props.optDefaults`                                | `Frozen Object`                    | Snapshot of initial `opt` values captured at `View()` init; restored automatically in `Utils.end(grade, "grade")`.                                                                                                                                                |
| `Props.grade`                                      | `Grade \| null`                    | Active scene-graph state container (`rects`, `atlas`, `group`, `major`).                                                                                                                                                                                          |
| `Props.scene` / `renderer` / `camera` / `controls` | `THREE.*`                          | Core WebGPU scene graph, `WebGPURenderer` (or host-supplied proxy), `Perspective`/`OrthographicCamera`, and `MapControls`.                                                                                                                                        |
| `Props.rendererCSS`                                | `CSS3DRenderer`                    | Overlay renderer for `major === "other"` native/CORS/3D embeds (`#mp #css3d`).                                                                                                                                                                                    |
| `Props.proxy`                                      | `boolean`                          | `true` when `View(opts)` receives an external `{ scene, renderer, camera }` host; skips standalone lights, helpers, GUI, and `renderer.render()`.                                                                                                                 |
| `Props.gui` / `caret` / `postProcessing`           | `Object \| null`                   | `lil-gui` instance (standalone), `#caret` atlas minimap indicator, and optional `PostProcessing` composer.                                                                                                                                                        |

---

## 2. `View` (Stage Lifecycle & Disposal)

Frozen callable factory (`await View(opts = {}) => Props.opt`) with static `View.dispose()`.

| Entry Point            | Behavior & Responsibilities                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `await View(opts)`     | Disposes any prior `Props.renderer`; initializes `WebGPURenderer` (or binds proxy `{ scene, renderer, camera, controls, host }`); injects `#mp` stage (`#custom`, `#atlas #caret`, `#css3d`); sets up `CSS3DRenderer`, `Raycaster` (layer `2`), pointer/scroll listeners, `IntersectionObserver` (`scrollMargin: "25% 12.5%"`), and `ResizeObserver`; freezes `Props.optDefaults`. Standalone mode adds `AxesHelper`, `GridHelper`, `MapControls`, `DirectionalLight`, `Stats`, and `GUI`. |
| `await View.dispose()` | Disconnects `oIntersect` and `oResize`, clears `UX.timers("delay")`, removes `scroll` listener, terminates `Props.worker`, destroys `Props.gui`, removes `#mp`, disposes `Props.renderer` (if non-proxy), clears `Props.cache`, resets `Assets.warpLens`, and awaits `Utils.end(Props.grade, "grade")`.                                                                                                                                                                                    |

---

## 3. `UX` (Render Gate, Reflow Coalescer & Synthetic Events)

Sealed singleton (`Object.seal(UX)`) bridging DOM events and Three.js rendering.

| Member            | Signature / Shape                       | Semantics & Pipeline Role                                                                                                                                                                                                                                                                                                                                                                 |
| :---------------- | :-------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UX.timers`       | `{ reflow: [], delay: [], clear(key) }` | Tracks active `rAF` / `setTimeout` IDs; `clear(key)` cancels and empties the specified timer array.                                                                                                                                                                                                                                                                                       |
| `UX.render(gate)` | `(boolean \| Event?) => void`           | Handles unfocused tab backoff (`TTime.slow` 1..8, `pixelRatio = 0.5`, delay ramp up to `2000ms`); ticks `TTime` if called standalone (`typeof gate !== "boolean"`); releases `grade.wait = false`; fires `onBeforeRender` callbacks on `TTime.st.pingpong`; updates `Utils.dpr()` on `!fuse.flush`; updates world matrices, renders WebGPU + `CSS3DRenderer`, and calls `TTime.commit()`. |
| `UX.reflow(e)`    | `(Event \| IntersectionEntry) => void`  | Coalesces `"delay"`, `"scroll"`, `"resize"`, and `IntersectionObserver` entries. `"delay"` schedules `setTimeout` (or `rAF` if `<= 16.7ms`) to run `Mod.step.sync(grade, "delay")` and self-chains. Layout/intersect events debounce via `TTime.due("reflow", 16.7)` + single `rAF`, updating camera/renderer sizes on `"resize"` before calling `Mod.step.sync`.                         |
| `UX.event(e)`     | `(PointerEvent) => void`                | Gated by `Props.opt.pointer`. Raycasts pointer coordinates via `UX.raycast(e)`; sets `DF_PHASE` and triggers immediate `Mod.step.sync(grade, "event")` on `click`/`pointerdown`; maps hit `uv` back to 2D client `(x, y)` via `document.elementsFromPoint` and dispatches a synthetic bubbling `PointerEvent` onto the target DOM node.                                                   |
| `UX.raycast(e)`   | `(PointerEvent) => { rect, uv }`        | Converts client coordinates to NDC, applies inverse cylindrical warp correction when `opt.arc !== 0` (`Utils.arc`), intersects `grade.group.children`, performs `O(1)` lookup in `raycast.events.atlas[instanceId]` or `raycast.events.other.get(idx)`, and updates `#caret` minimap debug overlay.                                                                                       |

---

## 4. `Mod` (DOM-to-3D Compiler, Setters & Frame Pipeline)

### `Mod.view` (Tree Build & Incremental Append)

- **`await Mod.view.add(selector, opts = {}) => Grade`:** Unified builder for full loads and incremental appends (`"grade" in opts`). Resolves target element via `Utils.omni`, runs `treeFlat` → `treeDeep` → `treeSort`, triggers `Mod.step.sync(grade)` (or `sync(grade, "append")`), schedules `onAfterTree` microtask, and starts `UX.reflow({ type: "delay" })`.
- **`Mod.view.treeFlat(grade, opts)`:** Walks DOM via `NodeFilter.SHOW_ELEMENT | SHOW_TEXT | SHOW_COMMENT`; collects `#comment`/`TEMPLATE` into `grade.major.scripts`; wraps orphan `#text` nodes inside `Precept.allow` containers in `<span class="mp-poster">`; assigns sequential `data-idx` and registers visible rects (`inPolar >= 2`) in `grade.rects`.
- **`Mod.view.treeDeep(grade, opts)`:** Recursively grades nodes up to `opts.depth`, assigning `rect.z`, `rect.minor` (`self`, `child`, `poster`, `native`, `loader`, `wire`), `rect.major` (`atlas` vs `other`), `ST_COMPOSITE`, `grade.atlas.avg`, `Mod.set.key`, and `UX.oIntersect.observe(rect.el)`.
- **`Mod.view.treeSort(grade, opts)`:** Prunes ungraded rects, runs initial `grade.mmFull(true)`, creates viewport `wire` helper rect, initializes `grade.resetAtlas()`, `CanvasTexture`, `InstancedMesh` (`RESERVE >= 8192`), `uvOffset`, `htmlToImage` renderer, and `Precept.simhash.observe(grade)` (full build only), then executes `Precept.parse` on collected scripts.

### `Mod.set` (Per-Rect Evaluators)

| Method                                    | Signature                              | Responsibility                                                                                                                                                                                                                                                                                                      |
| :---------------------------------------- | :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Mod.set.key(grade, rect)`                | `(Grade, Rect) => void`                | Registers `rect.idx` in `grade.major[rect.major]` (or flushes `revoke`), computes adaptive mip tier (`"+0.25"`..`"+2.00"`) for `ST_COMPOSITE` rects using `grade.atlas.avg`, and sets `Rect.ST_KEYED`.                                                                                                              |
| `Mod.set.inPolar(rect, control)`          | `(Rect, Array?) => number`             | Ranks element visibility (`0` hidden, `1` text, `2` tag, `3` visible box, `3.5` bleed zone `25% H / 12.5% W`, `4` in viewport) and toggles `Rect.ST_FOVEA`.                                                                                                                                                         |
| `Mod.set.css(rect, frame)`                | `(Rect, number) => void`               | Resolves `getComputedStyle` on demand, inherits parent `rotation`/`scale`/`matrix` via `WeakMap` cache, parses `matrix()`/`matrix3d()`, updates `rect.css.flags`, computes pre/post deltas into `rect.css.diff`, invokes `Taxonomy.role(rect, "css")` and `Bloom.classify(rect)`, and snapshots `rect.diffs.bound`. |
| `Mod.set.box(rect, opts)`                 | `(Rect, Object) => Object3D \| Symbol` | Checks `Bloom.gate()`; returns `Bloom.SKIP_XFORM` if transform is unchanged; otherwise computes 3D position, Z-depth compression (`zCache`), `DF_PURE_SCROLL` / `DF_BOX90` / Euler rotation, and scale for `InstancedMesh` dummy, `CSS3DObject`, `wire` `LineSegments`, or `doLoad` asset group.                    |
| `Mod.set.fit(dummy, group, opts)`         | `(Object3D, Group, Object) => void`    | Computes identity AABB, centers child meshes around `(0,0,0)` so GLTF/SVG/JSON/OpenCV share one pivot, and scales/positions `group` to fit `dummy`.                                                                                                                                                                 |
| `Mod.set.use(object, off)` / `cache(...)` | Helpers                                | `use` delegates matrix auto-update flags to `toMay(object, off)`; `cache` stores asset entries in `Props.cache` with `userData.cache = true`.                                                                                                                                                                       |

### `Mod.step` (Frame Execution Stages)

| Stage                           | Signature                  | Execution Cadence & Responsibility                                                                                                                                                                                                                                                                                          |
| :------------------------------ | :------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Mod.step.sync(grade, pointer)` | `(Grade, string?) => void` | Entry point for all updates. Calls `TTime.tick()`, drains `grade.major.queue`, re-evaluates `inPolar` for numeric `idx` entries, and dispatches `rate` → `atlas` → `transforms` (or `UX.render(false)` on idle subframes).                                                                                                  |
| `Mod.step.rate(grade, step)`    | `(Grade, Step) => void`    | Runs on full sync, `reflow`, `"event"`, or `TTime.st.gate`. Refreshes `grade.capture` (`:hover`, `:active`, `:focus`), revokes detached DOM nodes, runs `Bloom.decay` & `Taxonomy.role("phase")`, wakes eligible rects via `Bloom.shouldWake`, executes `Mod.set.css`, and runs `push_bloom` child-to-parent infection.     |
| `Mod.step.atlas(grade, step)`   | `(Grade, Step) => void`    | Sorts eligible atlas rects by `rect.bprop()`, `inPolar`, CC `candidate`, `ux.o`, and `paintFrame`; enforces `TTime.sliceBudget()` (`MAX_IN_FLIGHT`); resolves `Precept.simhash` shared pools; allocates UV cells (triggering `mmFull` on overflow); and dispatches async `toSvg` → `Image` → `atlas.ctx.drawImage` updates. |

| `Mod.step.transforms(grade, step, paint)` | `(Grade, Step, boolean) => void` | Updates `major.other` meshes/animations/wireframes and `major.atlas` `InstancedMesh` matrices, colors (`opt.bloom` swatch or CSS `backgroundColor`), and `uvOffset` attributes; commits dirty buffer ranges via `toRange.commit()`; rebuilds `UX.raycast.events` whitelists; and calls `UX.render(gate)`. |

---

## 5. `Utils` (Pure Helpers & Resource Teardown)

Frozen utility namespace (`Object.freeze(Utils)`).

| Method                            | Signature                                        | Semantics & Usage                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :-------------------------------- | :----------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Utils.eq(value, opts)`           | `(any, Object?) => boolean \| number`            | **Default:** rounds numbers to `opts.epsilon ?? 3` decimals. **`{ diff: B, epsilon?, string? }`:** compares scalars within `0.5 * 10^-eps`, shallow object keys, or `JSON.stringify`. **`{ avg: { average, count } }`:** Welford online running mean.                                                                                                                                                                                                          |
| `Utils.march(element, opts)`      | `(Element \| string, Object?) => { root, slot }` | Walks ancestors matching `Precept.allow` up to `grade.el` to compute `root` depth and remaining `slot = depth - root`.                                                                                                                                                                                                                                                                                                                                         |
| `Utils.chain(element, opts)`      | `(Element \| string, Object?) => HTMLElement`    | Generates nested `<mp class="mp-allow">` test/raymarch visualization chains.                                                                                                                                                                                                                                                                                                                                                                                   |
| `Utils.omni(terms, opts)`         | `(any, Object?) => { terms, rects, o }`          | Multi-modal query resolver accepting `HTMLElement`, numeric `data-idx`, CSS selectors, or keywords (`"atlas"`, `"other"`, `"first"`, `"last"`), returning resolved DOM nodes and `Rect` map.                                                                                                                                                                                                                                                                   |
| `Utils.load(packet, opts)`        | `(string, Object) => Promise<any>`               | `io: "xml"`: fetches HTML, calls `Utils.end(Props.grade, "grade")`, and sets `innerHTML`. `io: "src"`: sets element attribute and awaits `onload`. **Default:** polls `rect[packet]` every `50ms` up to `timeout` (`5000ms`).                                                                                                                                                                                                                                  |
| `Utils.diffs(type, opts)`         | `(string, Object) => boolean \| number`          | Evaluates `"rect"` (zero size), `"matrix"` (transform string vs cached `entry.raw`), `"tween"` (running transitions/animations, `{ ms: true }` max duration+delay, or `{ active: true }` property diff), `"flow"` (fixed/abs `zIndex >= 9`), and `"phase"` (`:hover/:active/:focus` edge).                                                                                                                                                                     |
| `Utils.dpr(distance)`             | `(number?) => number`                            | Computes effective pixel ratio `(fov.basis * 0.78) / sample` clamped to `[0.125, 2]` and updates `Props.fov.dpr`.                                                                                                                                                                                                                                                                                                                                              |
| `Utils.resort(rectsMap)`          | `(Map) => HTMLElement[]`                         | Extracts an ordered array of live `rect.el` references from `grade.rects`.                                                                                                                                                                                                                                                                                                                                                                                     |
| `Utils.arc(x)`                    | `(number) => { z, rotY }`                        | CPU-side cylindrical warp offset matching `Assets.warpLens` shader for `CSS3DObject` and `UX.raycast`.                                                                                                                                                                                                                                                                                                                                                         |
| `Utils.end(grade, mode, target)`  | `(Grade?, string?, any?) => Promise<string>`     | **`"dispose"`:** traverses Three.js objects and disposes uncached geometries, materials, and textures. **`"revoke"`:** removes `rect.obj`, decrements `atlas.shared` pools, clears canvas cells into `mm.free`, un-observes DOM, and deletes fuses. **`"grade"` (default):** aborts `signal`, disposes `group`/`foreign`, invokes `unload()`, clears `Props.cache` hooks, restores `Props.optDefaults`, disconnects observers, and clears `UX.raycast.events`. |
| `Utils.pyr(width, height, thumb)` | `(number, number, number?) => [number, number]`  | Scales `(width, height)` proportionally so `max(cols, rows) <= thumb` (default `16`).                                                                                                                                                                                                                                                                                                                                                                          |

---

## 6. Quick-Reference Usage Patterns

### 1. Bootstrapping Standalone vs. Proxy Host (`View` + `Mod.view.add`)

```js
// Standalone initialization
await View({ config: { camera: "Perspective" } });
await Utils.load("xml_suite.html", { io: "xml", node: "main" });
await Mod.view.add("main", { depth: 8 });

// Proxy initialization inside an existing Three.js scene
await View({ scene, renderer, camera, controls, host: containerEl });
await Mod.view.add("#overlay-root", { dummy: anchorObject3D });
```

### 2. Incremental Subtree Append & Clean Removal

```js
// Append newly injected DOM subtree into active grade
const grade = await Mod.view.add("#dynamic-slot", { grade: Props.grade });

// Cleanly revoke and reclaim atlas slots before removing DOM
await Utils.end(Props.grade, "revoke", rect.idx);
```

### 3. Querying Rects & Polling Async `rect.obj` (`Utils.omni` & `Utils.load`)

```js
const { rects } = Utils.omni(["first", ".mp-loader"]);
const obj = await Utils.load("obj", { node: "12", timeout: 3000 });
```
