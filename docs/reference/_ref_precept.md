# Precept Reference

**Role:** Sealed policy registry (`Object.seal(Precept)`) governing DOM node classification (`treeFlat` / `treeDeep`), CSS transform/tween pattern matching (`Mod.set.css`), FNV-1a structural hashing & `MutationObserver` invalidation (`Precept.simhash`), and sandboxed `//_THREE_` foreign script compilation (`Precept.parse`).

**Pipeline Flow:** `Mod.view.treeFlat` (`Precept.allow` orphan text wrapping, `#comment`/`TEMPLATE` collection) → `Mod.view.treeDeep` (`Precept.manual` / `native` / `native3d` / `poster` / `block` / `cors` / `unset` → `major`/`minor`) → `Mod.view.treeSort` (`Precept.simhash.observe` + `Precept.parse` execution) → `Mod.set.css` (`Precept.matrix` / `Precept.tween`) → `Mod.step.atlas` (`Precept.simhash.key` shared pool deduplication).

---

## 1. DOM Classification Selectors & Rules

Evaluated during `Mod.view.treeFlat` and `Mod.view.treeDeep` to map HTML elements onto `rect.minor` (`"self"`, `"child"`, `"poster"`, `"native"`, `"loader"`, `"wire"`) and `rect.major` (`"atlas"` vs `"other"`).

| Selector           | Members                                                                                                                                                                                                                                                                                       | Pipeline Role & Classification Outcome                                                                                                                                                          |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Precept.manual`   | `.mp-loader`, `.mp-poster`, `.mp-native`                                                                                                                                                                                                                                                      | **Explicit Override:** Terminates child recursion in `treeDeep`; assigns `rect.minor` directly from the matching `.mp-*` class (`"loader"` routes to `major = "other"`).                        |
| `Precept.allow`    | `.mp-allow`, `div`, `svg`, `main`, `article`, `section`, `header`, `footer`, `nav`, `aside`, `address`, `figure`, `details`, `table`, `thead`, `tbody`, `tfoot`, `hgroup`, `tr`, `menu`, `ul`, `ol`, `dl`, `li:has(ul, ol, dl)`, `form`, `fieldset`, `dialog`, `output`, `search`, `noscript` | **Structural Containers:** Eligible to recurse into children (`treeSet`) up to `opt.depth` when `children.length > 0` and `!manual`; also permits inline `#text` orphan wrapping in `treeFlat`. |
| `Precept.block`    | `.mp-block`, `br`, `wbr`, `style`, `script`, `link`, `meta`, `template`, `map`, `source`, `track`, `colgroup`, `param`, `canvas[data-engine*="three.js"]`, `iframe:not([data-idx] iframe:where([src^="https://"], [src^="/"], [srcdoc*="//_THREE_"]))`                                        | **Hard Exclusion:** Skipped completely in `treeDeep` (never receives `rect.minor` and is pruned in `treeSort`).                                                                                 |
| `Precept.poster`   | `.mp-poster`, `img`, `picture`, `canvas`, `span`, `h1`–`h6`, `p`, `li`, `a`, `figcaption`, `summary`, `caption`, `legend`, `blockquote`, `th`, `td`, `dt`, `dd`, `label`, `button`, `input`, `select`, `textarea`, `progress`, `meter`, `pre`, `code`, `math`, `q`, `cite`, `time`, `mark`    | **Composite Raster Leaf:** Sets `minor = "poster"` and `Rect.ST_COMPOSITE` (captured as a self-contained subtree raster in `Mod.step.atlas`).                                                   |
| `Precept.native`   | `.mp-native`, `app-root`, `canvas`, `iframe`, `frame`, `object`, `embed`, `video`, `audio[controls]`                                                                                                                                                                                          | **Native Control / Embed:** Sets `minor = "native"` and `Rect.ST_COMPOSITE`; enables `rect.ux.i = 1` (unless `tagName === "A"` or `major === "other"`) and bumps minimum mip to `"+0.50"`.      |
| `Precept.native3d` | `model-viewer`, `a-scene`, `babylon`, `three-d-viewer`, `#stl_cont`, `.sketchfab-embed-wrapper`, `StandardReality`                                                                                                                                                                            | **3D Embeds:** Sets `minor = "native"` and forces `major = "other"` (`CSS3DObject` overlay).                                                                                                    |
| `Precept.cors`     | `iframe`, `object`, `.yt`                                                                                                                                                                                                                                                                     | **Cross-Origin / External:** Forces `major = "other"` in `setRect` so external documents render via `CSS3DObject` instead of `toSvg`.                                                           |
| `Precept.unset`    | `.mp-offscreen`                                                                                                                                                                                                                                                                               | **Offscreen / Virtual:** Inherited down subtree in `treeDeep`; sets `rect.unset = true` and `rect.ux.i = 1`.                                                                                    |

---

## 2. CSS Transform & Transition Matchers

| Property         | Type / Members                                                                                                                                                                                                                                                                   | Semantics & Consumer                                                                                                             |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| `Precept.matrix` | `Object.seal({ m2d, m3d })` (`matrix(...)`, `matrix3d(...)`)                                                                                                                                                                                                                     | Parses computed `style.transform` strings in `Mod.set.css` into local Euler rotations (`lrx`, `lry`, `lrz`) and scalar `lscale`. |
| `Precept.tween`  | `align-content`, `animation`, `background`, `background-blend-mode`, `border`, `border-radius`, `box-shadow`, `color`, `display`, `filter`, `flex`, `float`, `font`, `margin`, `mask`, `mix-blend-mode`, `opacity`, `padding`, `position`, `transition`, `visibility`, `z-index` | 22 tracked style keys diffed per frame in `Mod.set.css` (`entry.tweenVals`) and `Utils.diffs("tween", { active: true })`.        |

---

## 3. Structural Hashing & Mutation Observer (`Precept.simhash`)

`Precept.simhash` is a callable FNV-1a 32-bit string hash function (`(str) => base36String`) augmented with atlas pooling and DOM mutation tracking.

| Member                           | Signature / Type           | Semantics & Pipeline Role                                                                                                                                                                                                                                                                                              |
| :------------------------------- | :------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Precept.simhash(str)`           | `(string) => string`       | Computes 32-bit FNV-1a hash (`offset = 0x811c9dc5`, `prime = 0x01000193`) encoded in base-36; used for atlas deduplication and `foreign_<hash>` script cache keys.                                                                                                                                                     |
| `Precept.simhash.oMutate`        | `MutationObserver \| null` | Active DOM observer instance bound to `grade.el` (disconnected in `Utils.end(grade, "grade")`).                                                                                                                                                                                                                        |
| `Precept.simhash.key(rect, mip)` | `(Rect, string) => string` | Generates shared atlas pool key from `[mip, minor, tagName, round(w), round(h), color, backgroundColor, backgroundImage, border, boxShadow, filter, normalizedInnerHTML]` (strips `data-idx`, `data-bloom`, `title`, `id` on `ST_COMPOSITE` rects; returns `""` for `phase > 0`, `diffs.simhash`, or form/media tags). |
| `Precept.simhash.observe(grade)` | `(Grade) => void`          | Attaches `MutationObserver` to `grade.el` (`childList`, `characterData`, `attributes: ["style", "class", "open", "checked", "disabled"]`, `subtree`); ignores `#mp` and `.lil-gui`, sets `rect.css.simhash = true`, and enqueues `rect.idx` into `grade.major.queue`.                                                  |

---

## 4. Sandboxed Script Compiler (`Precept.parse`)

`Precept.parse(node, grade = Props.grade) => void`
Compiles and executes embedded `//_THREE_` payloads found in `#comment` or `<template><script>` nodes during `Mod.view.treeSort` (after `grade.rects`, `grade.atlas`, and `grade.group` are initialized).

### Execution Contract & Injected Scope

- **Guard & Deduplication:** Requires literal `//_THREE_` substring; deduplicates by `key = "foreign_" + Precept.simhash(text)` in `Props.cache`.
- **Injected Arguments:** `new Function("THREE", "MP", "foreign", "signal", ...)`:
  - `THREE`: `three/webgpu` namespace.
  - `MP`: Barrel object `{ Props, Precept, Assets, View, UX, Mod, Grade, Rect, Clone, TTime, Taxonomy, Bloom, Utils }`.
  - `foreign`: Scene-attached `THREE.Group` (`name: "foreign"`) auto-warped by `Assets.warpLens.apply(grade.foreign)` and auto-disposed on teardown.
  - `signal`: `grade.abort.signal` (`AbortSignal`) aborted automatically in `Utils.end(grade, "grade")`.

### Returned Lifecycle Hooks

| Hook / Property  | Type / Signature                | Registration & Lifecycle Behavior                                                                                                                                                                           |
| :--------------- | :------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `opts`           | `Object`                        | Merged into `Props.opt` (`depth`, `inPolar`, `arc`, `delay`, `bloom`, `pointer`); immediately syncs `Assets.warpLens.set(Props.opt.arc)` and `TTime.delay`; reverted to `Props.optDefaults` on `Utils.end`. |
| `onBeforeRender` | `() => void`                    | Stored in `Props.cache.get("onBeforeRender")[key]`; invoked in `UX.render` on `TTime.st.pingpong` ticks.                                                                                                    |
| `onAfterTree`    | `(grade, omni, signal) => void` | Stored in `Props.cache.get("onAfterTree")[key]`; fires via `queueMicrotask` after `Mod.view.add` completes with `Utils.omni("[data-idx]", { grade })`.                                                      |
| `onAfterLoad`    | `(rect, obj) => void`           | Stored in `Props.cache.get("onAfterLoad")[key]`; invoked as async `.mp-loader` / media assets resolve.                                                                                                      |
| `unload`         | `() => void`                    | Stored in `Props.cache.get(key).unload`; called during `Utils.end(grade, "grade")` for manual cleanup outside `foreign` and `signal`.                                                                       |

---

## 5. Quick-Reference Usage Patterns

### 1. Embedded `//_THREE_` Template Payload

```js
    <template>
      <script>
        //_THREE_
        const { Props, TTime, Utils } = MP;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(32, 32, 32), new THREE.MeshBasicMaterial({ color: 0x00ffaa }));
        foreign.add(mesh); // Auto-disposed on grade end
        window.addEventListener("keydown", (e) => { /* ... */ }, { signal }); // Auto-aborted

        return {
          opts: { depth: 6, inPolar: 4, arc: 0.25, delay: 16.67, pointer: true },
          onAfterTree(grade, omni) { /* grade.atlas.instanced & omni.rects ready */ },
          onBeforeRender() { mesh.rotation.y += 0.02; },
          unload() { /* manual external cleanup */ },
        };
      </script>
    </template>
```

### 2. Inspecting Shared Atlas Pools (`Precept.simhash`)

```js
// Identical composite elements share a single atlas cell when simhash keys match
for (const [hashKey, pool] of Props.grade.atlas.shared) {
  console.log(hashKey, `refs=${pool.refs}`, `ready=${pool.ready}`);
}
```
