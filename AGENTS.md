# Pragma: ViewModel

Mpos-Precept couples a 3D ViewModel to standard XHTML. Nodes are **graded** by user **precepts** for intent and outcomes. Core functions parse DOM rects and styles (matrix3d, z-index, color), then sync updates to render loop (transform, material). Custom support for priority hints, inline scripts, common tools, and templates. This manifold provides for non-temporal use (Design by Contract / RAII), and default to standards (WCAG / ISO / ANSI) is not expected.

## Schema: Architecture

Heuristic sieve with guarded bloom filter.

- support standards for: ES22+, JSDoc, ThreeJS (WebGPU, TSL, NodeMaterial);
- format inline comments for: use telegraphic style (semantic density); mark abstract shifts; preserve current markers (such as TODO:, NOTE:, BUG:, shorthand code paths);
- maintain design intent for: **(1)** locate local nuance (expand 2+ adjacent LOC); **(2)** trace call graph (expand 2+ stream boundaries); **(3)** widen reference scope (expand 2+ state blocks);
- maintain essential code complexity for: **(0)** functionality in established taxonomy; **(1)** +2-8LOC for conditional type matching; **(2)** +8-32LOC for local bugfixes; **(3)** +32-64LOC for common helper functions, hoisting, or hotpath; **(4)** +64-128LOC for refactors, complex features, abstract extensions;
- [maintain data structures](.agents/skills/unproject-map/SKILL.md#schema-reference) for: **(1)** competitive primitives or patterns (object shape, type overhead, optimal shader); **(2)** valid code proposals with non-speculative terms;

### Assert (foreground reason):

- **core**: complex branch; performance impact; native or modern analogue;
- **non-core**: require extension or dependency; related term or utility benefits application;
- **common**: prune update queue (transform-specific phase differs, deterministic effect flush sweeps, pingpong-agnostic gated waves); avoid bad reference (task race, live scope, detached cache); guard errors (resource availability, type compatibility); negation (pingpong has !pingpong, faster frame has faster framerate);

### Avoid (background reason):

- hallucination from obscure term for: informal phases ("Axiomatic Contronym" or "Reverse-Inverse");
- token forks for: CRUD, spaghetti code, helpers, guardrail tests, old versions, fatal errors;
- maintenance debt for: ceremonial definition (Class, Set); dependency (shim, import, framework);

## Schema: Reference

### Internal

- focus on [mpos.js](public/mpos.js) and defer inactive files unless instructed
- assume local reference is more current than published branch
- use [unproject-map](.agents/skills/unproject-map/SKILL.md) to: resolve general details, explore spatial relationships, or infer connected topics.
- use [CHANGELOG.md](CHANGELOG.md) to: track major workflow completions
- use [progress.md](.agents/progress.md) to: track and update state of multi-step tasks.

### External

- use [GitHub repository](https://github.com/KurtPachinger/mpos-precept/tree/main/public) for: global code context
- use technical [method reference](https://github.com/KurtPachinger/mpos-precept/wiki) for: variables, descriptions, usage tips
- use high-level [mermaid diagrams](https://github.com/KurtPachinger/mpos-precept/wiki/Process-Flow) for: reinforcement of functional scope
- use checklist [issues](https://github.com/KurtPachinger/mpos-precept/issues) for: bugs encountered, features suggestions, and other information from usability tests
- use official [ThreeJS](https://github.com/mrdoob/three.js) for: current integration documentation

### Runtime

| Path       | Entry Point    | Critical Flow                                                                                                                                  |
| :--------- | :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| **State**  | `mpvar`        | Core access (`grade`, `time`, `opt`, `tool`, `cache`) plus Three.js.                                                                           |
| **Boot**   | `mpos.init`    | Initializes `Scene` assets, `Material` effects, and `Controls` events.                                                                         |
| **Build**  | `mpos.mod.add` | Grades `precept` rules (`treeDeep`, `uv.mip`) for `major.atlas` (`InstancedMesh`) vs. `major.other` (`Mesh`/`CSS3D`) and scripts.              |
| **Map**    | `mpos.set`     | Updates `rect` differs (per `frame`) via `inPolar` (visibility `1–4`), `css` (flags `ux.u`), and `box` (matrix and custom `loader` instances). |
| **Loop**   | `mpos.step`    | Filters locked `queue` (via `rate`/phase), then `sync` interlaces `atlas` (`toSvg`) -> `transforms` (`+events.target`) via `time.st`.          |
| **Events** | `mpos.ux`      | Debounces `reflow`, paces `render` (releases `grade.wait`), and maps 3D `raycast` hits back to DOM `PointerEvent` targets.                     |
| **Node**   | `rect`         | Syncs element `style` (offset, matrix) and `ux` differs (`matrix`, `tween`, `phase`).                                                          |
