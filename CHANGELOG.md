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
- 2026-12-
  - ?
- 2026-12-20
  - bugfix Bloom + mipmap/simhash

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
  - atlas update missed ux.u==tween (inPolar, and !inPolar also miss fuse.flush differ sweep)
  - atlas update missed if :hover and scroll (gate/pingpong or fuse.flush should eventually differ), as if a frame's critical unset phase was missed in rate -> stateOld or atlas -> bprop (ux.u.size?)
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
- **Runtime Pivots**: time(gate>pingpong>fuse.flush), rect(inPolar>ux>quality), filter(step.rate>set.css>set.box>step.transforms)
- **Waterfall Shapes**: {opt-out}, ||=, bitmask, (a&&b)||(!c>=d)
- **Holistic Program**: Audit and refactor in chunks (test 20x100 > implement)! Maintain internal performance metrics reference table. Accrue results of discrete feature relationships via: Unit Test (flame graph, stack trace, end-to-end) and Fuzz Test (time/value, tolerance/breakpoints, lossy/provenance). Refer to diagnostic test logs to expedite and quantify improvements. Backport effective strategies to integrate parallel tasks (streamline route, primitive utility).
- **Pitfalls**:
  - NO redundant mixin assignments (DRY): Compose standard taxonomy to delegate purpose.
  - NO bottom-heavy architecture (interlace): Protocols avoid exposing Object flags to outlive gates.
  - NO antipatterns (monotonic push_back): Propagate purer generics from wave-sweep supersets.

### Change Log

- **Recent**: decouple atlas toSvg from render loop; rAF time(s); asset queue load/update; key (always set, end/revoke);
- **To-Do**:
  - [x] Tail call to fuse[data-idx] to enqueue Rect (rate/state) for tween due (like flush):
    - set at css/diffs/ux.u (!isPhaseNow && entry.wasPhase)
    - use at rate/bprop/MAX_IN_FLIGHT
    - example: TTime.due(data-idx, css.style[transition-duration+delay]) ==> !time.st.fuse[data-idx] && enqueue
    - [x] use in reflow to coalesce rAF? event/raycaster...?
    - [x] example in suite i/o
  - Audit threshold defaults (magic numbers):
    - [-] Mod.step.atlas:
      - 2-factor queue/candidates.sort(): inPolar/inFovea, UX, -area, round-robin % TLBR, step.quality
      - MAX_IN_FLIGHT: step.quality/dpr, queue.length/(inFovea ? 1 : elsMax) > 0.5, (fov.basis,atlas[size,cells])
    - [-] TTime.st: [subsub,pingpong] best unit(s)
    - [ ] test with larger atlas.size (>10% canvas)
  - [x] Audit EVERYTHING: Mod.view, mmFull, step.sync>step.rate>step.atlas/step.transforms
  - [x] BLOOM: v1 battery (stress test implementation, define entry points in code paths, evaluate usage routines). Feature responds, but how does current use benefit program?
    - [ ] Augment/extend mixins (unset the PAINT/RECT/? trifecta) for ST*PureScroll ST_Box90 ST_RefCyclic ST_RefFovea ST_CorruptX ST_MatureTTL ST_Cadence ST* ... but we maintained that having ux.u VALUES not 1-state BINARIES was more critical.
  - Misc Bug
    - [x] black flash on pageload/resize
    - [ ] disconnect
    - [x] AmmoJS world-step from ~60hz frame idempotent {signal}
    - [x] curve skew
    - [x] hide object meta lightmap.json
    - [x] geometry updates outside inFovea at FULL SPEED 100% TIME
    - [ ] rotated menus are BLOOM=RED again
    - rect.z conform to adjacent increment / range limit [-9 ... ~treeDeep+0.001n ... 9]
      - [ ] treeSet (append from grade) depth/zSlot: audit continuity from expected (sibling)
      - [ ] box>transform: z+inc consistent adjacent "stencil-thin" increment fix
      - [ ] box>transform: pure rect.z (no range limit to flatten, possibly {opt.zScale=Infinity||data-z})
