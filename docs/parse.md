# Parse Script (DRAFT)

A self-contained `<script>` `//_THREE_` payload compiled and managed at `precept.parse`. It indexes HTML fragment into `grade.rects` Object3D. It provides scoped, self-managed render hooks, and teardown logic.

## Basic Template

```html
<style>
  #simhash {
    position: relative;
    width: 100%;
    height: 100%;
  }
</style>

<section id="simhash">
  <div class="custom">Parse, set [data-idx], and sync Rect!</div>
</section>

<template>
  <script>
    //_THREE_
    // Non-DOM 3D object lives in `foreign` (auto-disposed on template switch)
    const cubeGeo = new THREE.BoxGeometry(64, 64, 64);
    const cubeMat = new THREE.MeshStandardMaterial({ color: 0xffaa00 });
    const cube = new THREE.Mesh(cubeGeo, cubeMat);
    cube.position.set(240, -180, 48);
    foreign.add(cube);

    // 2. Buffer inputs & timers with `signal` (auto-cleaned on abort)
    const keys = new Set();
    window.addEventListener("keydown", (e) => keys.add(e.key), { signal });
    window.addEventListener("keyup", (e) => keys.delete(e.key), { signal });

    // Any interval or event listener auto-cleans via `signal`
    const pulse = setInterval(() => {
      cube.scale.setScalar(1 + Math.sin(performance.now() * 0.005) * 0.15);
    }, 50);
    signal.addEventListener("abort", () => clearInterval(pulse), { once: true });

    return {
      opts: {
        depth: 4,
        inPolar: 4,
        arc: 0.0,
        delay: 250,
        pointer: true,
      },
      onBeforeRender() {
        // TODO: indempotent === latency safe!
        cube.rotation.x += 0.01;
        cube.rotation.y += 0.01;
        //
        if (keys.has("ArrowRight")) cube.position.x += 8;
        if (keys.has("ArrowLeft")) cube.position.x -= 8;
      },
      unload() {
        // Optional extra cleanup for anything outside `foreign` & `signal`
        //cube.dispose();
        // Explicit manual disposal (external assets)
        keys.clear();
      },
    };
  </script>
</template>
```

## Process Flow

1. **Parse (`//_THREE_`):** Requires literal `//_THREE_` prefix; compiles function body keyed by `foreign_<simhash>`.
2. **Consume `opts`:** Merges returned `{ depth, inPolar, arc, delay, pointer }` into `mpvar.opt`.
3. **Mount & Tick:** Registers `onBeforeRender` in `mpvar.cache.get("onBeforeRender")[key]`; fires on `time.st.pingpong` (gated by `opts.delay`).
4. **Teardown (`tool.end`):** Aborts `signal`, runs `unload()`, traverses/disposes `foreign`, and restores `mpvar.optDefaults`.

### Management

- **Automatic**
  - **`foreign` (`THREE.Group`):** Scene-attached container for non-DOM 3D objects; auto-traversed and GPU-disposed (geometries, materials, textures) on grade end.
  - **`signal` (`AbortSignal`):** Aborted automatically on template switch; pass `{ signal }` to `addEventListener` or bind `clearInterval`/`clearTimeout` to its `"abort"` event.
  - **`opts` Reset:** Template overrides to `mpvar.opt` revert cleanly to `mpvar.optDefaults` on teardown.
- **Manual**
  - **`unload()`:** Required for manual cleanup of anything outside `foreign` and `signal` (external state, offscreen canvases, raw GPU buffers, third-party instances).
  - **Idempotence & Input Buffering:** `onBeforeRender` runs under lossy frame scheduling (`opts.delay`, default `500ms`). Buffer inputs via `signal`-bound listeners (`keydown`/`keyup`) and compute state from deltas/timestamps—never assume fixed 60fps ticks or poll events inside `onBeforeRender`.

### Caveats

- **Dynamic Append:** `mpvar.tool.load(packet, { io: "xml", node })` always calls `tool.end()` and overwrites `innerHTML`. **`{ io: "xml", node: "#slot", append: true }`** is not yet wired to incremental `mod.add(sel, { grade })`.
- **Post-Parse Async Props:** `<script>` runs before `grade.group` meshes/atlas finish building; poll late keys (e.g., `rect.obj`) via `mpos.fnVar("load", "obj", { node: rectIdx })`.
- **Hide HTML Without Culling 3D:** Never use `display: none`, `visibility: hidden`, or `opacity <= 0.25` (`inPolar < 3` culls the 3D object). Try `.mp-offscreen` or `rgba(,,,0.25)` or `text-indent:-99em` styling to keep layout bounds alive while hiding the DOM surface.



## QOL: MP barrel, parse lifecycle hooks

```js
//_THREE_
const { mpos, mpvar, Rect, Assets, Utils, doLoad, toRange } = MP;
const { fov, controls, renderer, scene } = mpvar;

return {
  opts: { selector: "main", depth: 8, delay: 0.0333, pointer: true },

  onCompleteTree(grade, omni) {
    // grade.atlas.instanced and all Rects are ready immediately
  },

  onCompleteLoader(rect, obj) {
    // Fires per .mp-loader / media asset as soon as rect.obj finishes loading
  },

  onBeforeRender() {
    // Frame update loop
  },

  unload() {
    // Restore camera/controls/fog (foreign children auto-dispose in Utils.end)
  }
};
```