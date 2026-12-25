# MP User Reference

MPOS is a WebGPU ViewModel frontend boilerplate that indexes a DOM subtree into a Three.js scene graph, mapping HTML layout and styles onto a dynamic mipmap texture atlas (`InstancedMesh`) and `CSS3DObject` overlays while forwarding raycasted pointer events back to the underlying DOM.

---

## 1. Getting Started (`View` & `Mod.view`)

Call `View(opts)` to initialize the stage, then call `Mod.view.add(selector, opts)` to index the DOM:

```js
import { View, Mod, Utils } from "./mpos.js";

await View(); // Or View({ scene, renderer, camera, controls, host }) for proxy
await Utils.load("xml_suite.html", { io: "xml", node: "main" });
await Mod.view.add("main");
```

Query `Rect`s & Poll Async `rect.obj`

```js
const { rects } = Utils.omni(["first", ".mp-loader"]);
const obj = await Utils.load("obj", { node: "12", timeout: 3000 });
```

---

## 2. Runtime GUI Controls (`Props.opt`)

Exposed via `lil-gui` in standalone mode (`Props.gui`) to tune traversal, culling, cadence, and debug overlays:

| Control    | Description                                                                                            |
| :--------- | :----------------------------------------------------------------------------------------------------- |
| `request`  | Fetches a fixture template (e.g., `"xml_suite.html"`) into `main` and rebuilds the scene graph.        |
| `selector` | Root DOM target to grade (`"body"`, `"main"`, or `"custom"`).                                          |
| `custom`   | Custom CSS selector or external document URI injected when `selector` is set to `"custom"`.            |
| `depth`    | Maximum DOM traversal recursion depth and Z-slice visibility cutoff (e.g., `8`).                       |
| `inPolar`  | Viewport visibility threshold (`3.5` includes bleed margin; `4` restricts to core viewport).           |
| `arc`      | Cylindrical lens curvature (`0` to `1`) warping meshes, `CSS3D`, and raycasts around the central axis. |
| `delay`    | Target refresh cadence in milliseconds (e.g., `16.67` for 60Hz, `500` default, `0` uncapped).          |
| `bloom`    | Toggles diagnostic coloring (green = shallow kept, red = evicted, brown = child-infected).             |
| `pointer`  | Enables raycast-to-DOM synthetic pointer forwarding (`pointermove`, `pointerdown`, `click`).           |
| `update`   | Re-indexes the active `selector` using current GUI parameters.                                         |

---

## 3. Built-In Fixture Templates

Templates combine semantic HTML with embedded `//_THREE_` `<template><script>` payloads and `.mp-*` hint classes (`.mp-allow`, `.mp-poster`, `.mp-native`, `.mp-loader`, `.mp-offscreen`, `.mp-block`):

| Template              | Purpose & Features Exercised                                                                                                                                                                                                                                                                  |
| :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`xml_suite.html`**  | **Comprehensive Pipeline Fixture:** Covers orphan `TEXT_NODE` wrapping, deep nested lists (`depth` truncation), pointer/hover tag clouds, `.mp-loader` assets (`TinySDF`, `DRACO GLTF`, `.webp`, `.gif`), broken/empty media edge cases, `z-index` stacking, and live DOM mutation carousels. |
| **`xml_game.html`**   | **Interactive Arcade Fixture (_Sk8rFrog_):** Exercises keyboard/input buffering (`signal`), procedural `foreign` meshes, and low-latency `onBeforeRender` game loop ticks.                                                                                                                    |
| **`xml_slide.html`**  | **Interactive Presentation Fixture (_Hello! Willkommen!_):** Showcases multi-section navigation, raycasted UI events, and `Utils.omni` element querying.                                                                                                                                      |
| **`xml_physic.html`** | **Proxy & Physics Fixture (_MP-PROXY_):** Demonstrates `Orthographic` proxy host integration, unranged `zIndex` ad-slot overlays, and dynamic slot sync callbacks.                                                                                                                            |
| **`xml_emit.html`**   | **Taxonomy & Procedural Fixture (_Bloom Infect Taxonomy_):** Tests high-frequency particle/procedural emitters, `Bloom` child-to-parent infection, and `Taxonomy` cadence classification.                                                                                                     |

---

## 4. Automated Test Battery (`mpos_test.js` / `window.doTest`)

Loaded automatically in dev mode (`import.meta.env.DEV`) and mounted under the `"Tests"` folder in `Props.gui`:

| Hook / Control                     | Description                                                                                                         |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| `request all` (`ui.all`)           | Iterates through all templates in the `request` dropdown; when unchecked, tests only the active template.           |
| `preset` (`hz30`, `hz60`, `hz240`) | Chains rate benchmarks per template: 30Hz cold reload, 60Hz baseline, and 240Hz stress.                             |
| `+flood` / `+loaders`              | Appends 5-second dynamic DOM wave (`#mp-flood-host`) and mixed SDF/PNG/SVG asset (`#mp-loader-host`) stress phases. |
| `duration (ms)`                    | Base measurement window duration per preset before optional `+flood` and `+loaders` phases run.                     |
| `synthetic UX` / `seed`            | Drives deterministic `mulberry32(seed)` scroll jumps, pointer moves, and clicks during test runs.                   |
| `run` (`doTest.execute()`)         | Executes the configured test battery and records telemetry reports.                                                 |
| `get log` (`doTest.getLog()`)      | Downloads a timestamped `*_battery.log` text report and copies JSON run data to the clipboard.                      |
| `runCanonicalAudit()`              | Global console helper running unit invariants plus a 1-second live throughput trace.                                |

### Expected Output Summary

- **`Invariants`:** Unit checks covering `Bloom.gate` skips, `ST_REQUEUE` isolation, byte-lane masks, `Taxonomy` predicates/CC rings, and `TTime.due` cleanup (`13/13 [PASS]` expected).
- **`Diag/L2`:** Structural integrity verdict (`verdict: "OK"` expected; flags `ORPHAN_DOM`, `STALE_RECTS`, `SHARED_DRIFT`, or `DIRTY_LEAK` on desyncs).
- **`Stages`, `Atlas/GPU` & `Taxonomy/CC`:** Per-stage Hz/ms timings, `<16ms` frame rate percentage, mipmap/LOD distributions, `simhash` pool savings, GPU buffer uploads, and active CC ring signatures.
