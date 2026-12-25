# Clone Reference

**Role:** Serialization configuration, progressive DOM subtree pruner (`Clone.filterNode`), and 3-stage adaptive Level-of-Detail (`Clone.lod`) controller governing how `htmlToImage` (`atlas.renderer.toSvg`) rasterizes DOM rects into the `512x512` texture atlas.

**Pipeline Flow:** `Mod.view.treeSort` (`getFontEmbedCSS` → `htmlToImage.createRenderer(Clone)`) → `Mod.step.atlas` (`!(state & ST_COMPOSITE)` → `filterRoot`/`cloneRoot`/`styleRoot` | `ST_COMPOSITE` → `Clone.lod` → `toSvg(rect.el, options)` → `Image` → `atlas.ctx.drawImage`).

---

## 1. Static Configuration & Renderer Defaults

### Serialization Options & Node Sets

| Member                        | Type / Value                                          | Semantics & Pipeline Role                                                                                                                      |
| :---------------------------- | :---------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| `Clone.fontEmbedCSS`          | `string` (default `" "`)                              | Populated asynchronously in `Mod.view.treeSort` via `htmlToImage.getFontEmbedCSS(grade.el)` to prevent per-capture font re-inlining.           |
| `Clone.pixelRatio`            | `number` (`1`)                                        | Fixed 1:1 raster scale for atlas cell predictability (LOD scaling is handled via `rect.uv.mip`, not `pixelRatio`).                             |
| `Clone.style`                 | `{ margin: "initial", transform: "", animation: "" }` | Base root style overrides applied by `toSvg` so offscreen clones render un-offset and static inside their atlas cell.                          |
| `Clone.preferredFontFormat`   | `string` (`"woff2"`)                                  | Preferred webfont format passed to `htmlToImage`.                                                                                              |
| `Clone.imagePlaceholder`      | `string` (1x1 transparent GIF)                        | Fallback data URI substituted when images fail or during Stage 2 (`Economy`) rasterization.                                                    |
| `Clone.cloneTimeSliceMs`      | `number` (`0`)                                        | Time-slicing budget per clone pass (`0` = synchronous single-pass DOM clone).                                                                  |
| `Clone.stabilizationAttempts` | `number` (`2`)                                        | Retry count for image/resource stabilization inside `htmlToImage`.                                                                             |
| `Clone.block`                 | `Set<string>`                                         | Subtree-pruned tags: `STYLE`, `SCRIPT`, `TEMPLATE`, `IFRAME`, `VIDEO`, `SOURCE`, `TRACK`, `DATALIST` (`Clone.blockSel` = comma-joined string). |
| `Clone.voidrep`               | `Set<string>`                                         | Self-contained leaf elements always kept when encountered: `IMG`, `BR`, `INPUT`, `HR`, `META`, `CANVAS`, `VIDEO`.                              |

### CSS Property Whitelists (`stylePropertiesForNode`)

| Property Set         | Count | Included Properties & Usage                                                                                                                                                                                                                                                                                           |
| :------------------- | :---- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Clone.styleNode`    | `63`  | Full visual + layout set (`background*`, `border*`, `box-shadow`, `color`, `filter`, `flex*`, `font*`, `margin*`, `mix-blend-mode`, `opacity`, `overflow*`, `padding*`, `position`, `text-*`, `transform*`, `z-index`, etc.). Used in **Stage 0 (Normal)**.                                                           |
| `Clone.styleDraft`   | `60`  | `Clone.styleNode` minus expensive compositing/raster passes (`filter`, `text-shadow`, `mix-blend-mode`). Used in **Stage 1 (Draft)**.                                                                                                                                                                                 |
| `Clone.styleEconomy` | `13`  | Minimal box/color set: `background-color`, `border`, `border-radius`, `box-sizing`, `color`, `display`, `float`, `height`, `margin`, `opacity`, `padding`, `position`, `width`. Used in **Stage 2 (Economy)**.                                                                                                        |
| `Clone.styleRoot`    | `16`  | Container surface set: `background`, `background-color`, `background-image`, `background-position`, `background-repeat`, `background-size`, `border`, `border-radius`, `box-shadow`, `box-sizing`, `content`, `display`, `height`, `opacity`, `overflow`, `width`. Used for **non-composite** (`self`/`child`) rects. |

---

## 2. Subtree Filtering & Mutation Hooks

### Progressive Complexity Filter (`Clone.filterNode`)

`Clone.filterNode(clone, tier = 0, rootEl = null) => boolean | undefined`
Prunes deep or high-fanout subtrees before CSS computation using a unified complexity load formula and an overlapping mip curve (centered at `0.5` to prevent hard LOD cliffs):

1. **Block / Void / Root Guards:**
   - Rejects `nodeType > 3`, `grade.wait === Infinity`, or nodes inside `Clone.block`.
   - Immediately accepts `Clone.voidrep` tags (`IMG`, `CANVAS`, etc.) and `clone.isSameNode(root)`.
2. **Text Ownership (`nodeType === 3`):**
   - Keeps text only if `el.closest("[data-idx]") === root` (prevents composite ancestors from double-painting text owned by deeper graded descendants).
3. **Mip-Scaled Complexity Budget:**
   - `mip = rect.uv?.w || Number(rect.uv?.mip) || 0.5`
   - `mipScale = mip >= 0.5 ? 1 + (mip - 0.5) * 0.8 : 0.45 + mip * 1.1` (`0.25` → `0.725`, `0.50` → `1.0`, `1.0` → `1.4`, `2.0` → `2.2`)
   - `budget = Math.round((24 * mipScale) / (1 + tier * 0.85))` (**Stage 0:** `~17..53` | **Stage 1:** `~9..29`)
4. **Unified Load Check:**
   - `depth`: counts semantic ancestors (`matches(Precept.allow)` or `[data-idx]`) between `el` and `root` (capped at `16`).
   - `load = siblings + depth * (children + 1)` — drops subtree if `load > budget`.

### Root Isolation & Redaction Hooks

| Method               | Signature              | Behavior                                                                                                                                                                                                                                                                   |
| :------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Clone.filterRoot`   | `(clone) => false`     | Rejects all descendants of non-composite (`!(state & ST_COMPOSITE)`) rects.                                                                                                                                                                                                |
| `Clone.cloneRoot`    | `({ root }) => void`   | Calls `root.replaceChildren()` so only the parent element's own background/border is serialized.                                                                                                                                                                           |
| `Clone.maskText`     | `(str) => string`      | Replaces non-whitespace characters with block glyphs: ascenders/caps/digits (`[A-Z0-9bdfhklt]`) → `\u2584` (`▄`), x-height chars → `\u2582` (`▂`).                                                                                                                         |
| `Clone.ghostClone`   | `({ root }) => void`   | Walks all `SHOW_TEXT` nodes and `input, textarea` (`placeholder`, `value`), redacting strings via `Clone.maskText` during **Stage 1 (Draft)**.                                                                                                                             |
| `Clone.economyClone` | `(root, rect) => void` | Strips all children (`root.replaceChildren()`), swaps `IMG` → `imagePlaceholder`, dims `CANVAS` (`opacity: 0.15`), strips `VIDEO` `src`, and renders a `22%` `color-mix(in srgb, <stroke> 22%, transparent)` fill with a `1px` inset outline during **Stage 2 (Economy)**. |

---

## 3. 3-Stage Adaptive LOD (`Clone.lod`)

`Clone.lod(rect, options = {}, batchLoad = 0) => 0 | 1 | 2`
Called in `Mod.step.atlas` for composite rects (`rect.state & Rect.ST_COMPOSITE`), where `batchLoad = totalBatch > 32 ? c / totalBatch : 0`.

### Pressure vs. Resistance Formula

- **Resistance:** `mip >= 0.5 ? 0.65 + (mip - 0.5) * 0.75 : 0.45 + mip * 1.2` (larger mip cells resist downgrading).
- **Peripheral Penalty:** `rect.inPolar < 4 ? (4 - rect.inPolar) * 0.45 : 0` (bleed/off-core rects degrade earlier).
- **Pressure:** `max(0, 1 - fov.dpr) * 0.55 + (1 - TTime.quality) * 0.55 + batchLoad * 0.35 + peripheral`.

### Stage Matrix & Visual Provenance (`opt.bloom`)

| Stage (`rect.lod`) | Trigger Condition                                                               | Filter & Styles                                        | Mutation (`onClone`) & `opt.bloom` Outline                                                                                 |
| :----------------- | :------------------------------------------------------------------------------ | :----------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| **0: Normal**      | Default (`pressure < resistance && TTime.quality >= 0.5`)                       | `Clone.filterNode(n, 0, rect.el)` + `Clone.styleNode`  | Full fidelity DOM capture. When `opt.bloom`: `1px solid #00ffff` (cyan).                                                   |
| **1: Draft**       | `pressure >= resistance \|\| TTime.quality < 0.5`                               | `Clone.filterNode(n, 1, rect.el)` + `Clone.styleDraft` | Runs `Clone.ghostClone({ root })` (block-masked text, no filters/shadows). When `opt.bloom`: `1px dashed #ffaa00` (amber). |
| **2: Economy**     | `fov.dpr <= 0.25 \|\| (TTime.quality <= 0.2 && (rect.state & Rect.ST_PAINTED))` | `n === rect.el` + `Clone.styleEconomy`                 | Runs `Clone.economyClone(root, rect)` (tinted wireframe box, zero children).                                               |

---

## 4. Quick-Reference Usage Patterns

### 1. Non-Composite vs. Composite `toSvg` Dispatch (`Mod.step.atlas`)

```js
const options = { style: { transform: "", animation: "" } };
if (!(rect.state & Rect.ST_COMPOSITE)) {
  // Paint container background/border only
  options.filter = Clone.filterRoot;
  options.onClone = Clone.cloneRoot;
  options.stylePropertiesForNode = () => Clone.styleRoot;
} else {
  // Select Normal (0), Draft (1), or Economy (2) based on quality, dpr, mip, & batch position
  Clone.lod(rect, options, totalBatch > 32 ? c / totalBatch : 0);
}
```

### 2. Inspecting LOD Distribution in `mpos_test.js`

```js
// st.atl.lod is a 3-element array [stage0NormalCount, stage1DraftCount, stage2EconomyCount]
// Enable Props.opt.bloom = true to render cyan (Stage 0) and dashed amber (Stage 1) outlines
```
