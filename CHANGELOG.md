---
name: "Tracking Changes Backlog"
description: "Update summaries and backlog"
---

## 2027

- ?

## 2026

- 2026-11-16
  - GH: Gemini Hydrogen (GH) and Antigravity setup
- 2026-11-17
  - update dependencies (ThreeJS r187, troika-text)
  - GH: convert to WebGPU renderer; RawShaderMaterial => TSL
- 2026-11-18
  - GH: warpLens quad (positionNode cylindrical curve)
    > Best opt.arc route is TSL positionNode after tests (transform offset, skinned mesh, post-processing...) for compatibility (on quad, mesh, CSS3D...) and future lens warp effects (parabola, cylinder, barrel...).
  - GH: OpenCV kmeans Voronoi centroid
- 2026-11-19
  - update markdown for agents
- 2026-11-20
  - GH: replace time gate
- 2026-11-21
  - build OpenCV 5.x audit
- 2026-11-22
  - build OpenCV 5.x final
- 2026-11-23
  - AGENTS.md
  - GH: mipmap bug identify
- 2026-11-24
  - GH: mipmap bug refine
- 2026-11-25
  - setup Linux on 2nd laptop
- 2026-11-26
  - update AGENTS.md and SKILL.md
  - nvmet over TCP backed by tmpfs
- 2026-11-27
  - GH: setFlash / bloom
  - reflow, time
- 2026-11-28
  - bloom / ooo rate/css/box
- 2026-11-29
  - bloom / cleaunp rate (pyramid)
- 2026-11-30
  - Vite dev (replace Live Server)
  - gifuct 2.x build cdn
  - !focus sleep
- 2026-12-01
  - build/update htmlToImage v2
  - Vite structure
  - parse template + script
- 2026-12-02
  - GH: TinySDF
- 2026-12-03
  - GH: LoadModule
- 2026-12-04
  - GH: Bubkoo v2
- 2026-12-05
  - GH: loadPoly
- 2026-12-06
  - dark scheme
- 2026-12-07
  - rate gates
- 2026-12-08
  - GH: clean Loaders
- 2026-12-09
  - GH: GOOD Bubkoo v2 stages
- 2026-12-10
  - GH: BAD BLOOM
- 2026-12-11
  - GitHub Actions
- 2026-12-13
  - GH: FPS+BLOOM?
- ## 2026-12-12

## TODO

- 2027 warmup
  - [-] more elements & mipmap accommodation
  - [x] step .quality may move to render
  - [-] renderer .setScissor() to draw 30% of canvas
  - [x] renderer resolution/ LOD
- [x] restore comments - scannable abstract directives
- [x] bubkoo htmlToImage v2 architecture
  - [x] FilterEmpty should use waterfall (comments, code examples, and logic) to improve performance (selector,filter, ghost boxes, and large or deeply nested patterns)
  - [x] xml_adslot has update / resource issues (instaFam, luma, geometry, render exceeds, doesnt load css)
  - [x] Uncaught (in promise) InternalError: too much recursion
  - [x] image.onerror from cloneX.cloneTimeSliceMs ?
- [x] sync step (reflow and/or delay) and ux render
  - atlas blank for native rect ([form|animated|draggable table], ux.i==1?)
  - atlas blank for picture figcaption
  - atlas blank for ul > ul > opt.depth
  - atlas cell draws toSvg rotated (wastes time, misses set.css > ux.u flag) ...but small/descendents are filtered to skip rotate draw. options.filter used in cloneX should filterSelf for (img,canvas...).
  - atlas update pingpong rate is far BELOW target opt.delay fps (fps ranges 30-240) but pingpong SHOULD increase geometry transforms, and NEVER boost texture updates past 60fps or maybe 30fps)
  - atlas update missed phase unset ( minor.self / background / mipmap uvw=["+0.25"] )
  - atlas update missed ux.u==tween (inPolar, and !inPolar also miss flush.fuse differ sweep)
  - atlas update missed if :hover and scroll (gate/pingpong or flush.fuse should eventually differ), as if a frame's critical unset phase was missed in rate -> stateOld or atlas -> bprop (ux.u.size?)
  - atlas updates for animations throttled well below opt.delay setting (is inPolar limit test wrong on init? is hasFocus debounce stuck?)
  - atlas updates only on manual reflow (Controls zoom, pointer drag, scroll)
  - atlas and add seem to stop updating after +400 elements (no geometry, no atlas draw, but scene renders)
- [x] hasFocus no longer decreases DPI, but seems to still debounce...? Page doesn't do initial paint and needs to "wake" on initial load, even though focused.
- [x] old disposal
- [x] fnVar tool find long poll does not find key (or have access to object passed via omni?) blocks initial paint?
- [x] arc parabola bend should be more curved
- [x] add => mmFull does not use old to clear old canvas
- [x] remove requestIdleCallback if useless
- [x] loader make add++ happen in set.fit or set.add
- [-] offscreen canvas for external urls (parse url innerHTML, fix css)
- [x] mapbox TinySDF: does not draw SVG at all, or emoji on initial pass
- [x] loader cache
- [] z-index sorting formula
- [] BLOOM see \_BLOOM.md
- [x] audit SDF implementation: use rect[data-idx] css.style, refactor ad-hoc pasta, compose clean modular
- [x] rename onCompleteTree and onCompleteLoader === onAfterTree onAfterLoad

## ViewModel (MPOS)

### Overview

- **Source Files**: [mpos.js, mpos_load.js, BLOOM.md]
- **Primary Modules**: BLOOM, toSvg v2
- **Runtime Pivots**: time(gate>pingpong>flush.fuse), rect(inPolar>ux>quality), filter(step.rate>set.css>set.box>step.transforms)
- **Waterfall Shapes**: {opt-out}, ||=, bitmask, (a&&b)||(!c>=d)
- **Holistic Program**: Audit and refactor in chunks (test 20x100 > implement)! Maintain internal performance metrics reference table. Accrue results of discrete feature relationships via: Unit Test (flame graph, stack trace, end-to-end) and Fuzz Test (time/value, tolerance/breakpoints, lossy/provenance). Refer to diagnostic test logs to expedite and quantify improvements. Backport effective strategies to integrate parallel tasks (streamline route, primitive utility).
- **Pitfalls**:
  - NO redundant mixin assignments (DRY): Compose standard taxonomy to delegate purpose.
  - NO bottom-heavy architecture (interlace): Protocols avoid exposing Object flags to outlive gates.
  - NO antipatterns (monotonic push_back): Propagate purer generics from wave-sweep supersets.

### Change Log

- **Recent**: decouple atlas toSvg from render loop; rAF time(s); asset queue load/update; key (always set, end/revoke);
- **To-Do**:
  - Queue of rect.major[atlas] Textures:
    - On pageload most textures (besides native or tween) are very delayed (if at all, after 30s - 1m+).
    - Update queue is very anemic/deffered (to the point of uselessness). Perhaps there are too many (parallel or conflicting) refs/flags which could be refactored to prioritize a more consistent and utilitarian value.
      - Is queue order from Set() always prioritized by data-idx ascending, and/or FIFO?
      - Is maxBatch===16 a practical baseline, since typically 8-16 MUST run per-frame?
      - I have run the whole 128x128 atlas of 80 cells in 1 batch sometimes, and it's significantly faster than 100 batches of 16. The textures SHOULD DRAW on frame by rate+bprop qualification, and NEVER WAIT for 2 minutes (due to batch limits or subsub or quality). The performance QUALITY should be reduced (filter stage, pingpong/interlace) -- to modulate a target tolerance.
      - I think the immediate problem is a unit mismatch from mpvar.time or atlas batch (remaining from the migration to decouple atlas rAF) surfaced in the modulation of performance. Some hard tolerance such as latency above 30fps is preventing reasonable ViewModel updates (of consistent, graceful degradation). Baseline field experiments prove full updates sustained in 30-50fps, with bursts to 120+ or more on static Elements. BUT if the upper limit is missing or malformed, unbounded texture updates will choke ANY update!
    - Texture updates may be indeterminate (stretch on scaled geometry, siblings do not update synchronously). It seems rare but always isolated to the same Element.
    - Otherwise geometry/bgColor updates are immediate with no latency.
    - Audit and revisit flags/refs:
      - flags: basePaint, painted, maxBatch, backlog, pending, settled, cleanup, busy, busySince, performance.now()
      - refs: are fragmented, if entirely necessary. Many functional roles overlap, or would better serve as a state (bitmask 0|1|2|4) or extension of an object.
      - audit/revisit: in retrospect it took 10+ code patches to migrate atlas to rAF and decouple render queue (propagate/persist, lossy provenance). But it is UNREASONABLE NOW to redefine drawRect alone from 9x competing declarations! Additionally, there are 10x unique performance.now() calls since the migration (from closed frameloop+gate to rAF+mpvar.time). Audit the i/o signature to minimize the footprint while ensuring the state integrity. There is too much parallel impromptu parameter litter from time latch/commit as a result of queuing into an indeterminate rAF and throttling by quality or active queue length.
  - Review conditions:
    - step.sync --
    - step.atlas --
  - BLOOM: v1 battery (stress test implementation, define entry points in code paths, evaluate usage routines). Feature responds, but how does current use benefit program?
