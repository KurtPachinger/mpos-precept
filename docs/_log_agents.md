# 261111 Doctrine

### Overview: ViewModel (MPOS)

- **Runtime Pivots**: module(`BLOOM` bitmask, `toSvg` v2 filters), time(`gate` > `pingpong` > `fuse.flush`), rect(`inPolar` > `ux` > `quality`), queue(`step.rate` > `set.css` > `set.box` > `step.transforms`)
- **Holistic Program**: Audit and refactor in chunks (test ~20x1000 => implement => repeat)! Maintain performance metrics reference table for quantitative diagnosis. Accrue results of discrete feature relationships via: Unit Test (flame graph, stack trace, end-to-end) and Fuzz Test (time/value, tolerance/breakpoints, lossy/provenance). Refer to diagnostic test logs to expedite and quantify improvements. Backport effective strategies to integrate parallel tasks (streamline route, primitive utility).
- **Pitfalls**:
  - NO redundant mixin assignments (DRY): Compose standard taxonomy to delegate purpose.
  - NO bottom-heavy architecture (interlace): Protocols avoid exposing Object masks/flags to outlive gates.
  - NO antipatterns (monotonic push_back): Propagate purer generics from wave-sweep supersets.

### Architecture: Waterfall of Shapes and Patterns

- **Progressive Enhancement, Graceful Degradation**: Atlas queue above ~30FPS is anemic/deffered for large batches. Refactor (parallel/conflicting masks) to prioritize a more consistent and utilitarian value.
- **Qualitative Diffusion**: Apply lossy interlace pattern as FPS increases (quality reduction or smaller alternate mip slot). Limit latency from unbounded texture updates (queue and quality). Bias update frequency (at higher FPS) to favor geometry/bgColor, since DOM clone manipulation has an negative inversely proportional power. Higher frequency results in lower FPS (with delayed "screen tearing" and late frames).
- **Sentry Criteria**: additive(queued inPolar > all geometry > deferred fuse.flush), reductive(texture quality > toSvg filter stage).
- **Audit and Revisit Flags/Refs:** in retrospect it took 10+ code patches to migrate atlas to rAF and decouple render queue (propagate/persist, lossy provenance). Audit the i/o signature to minimize the footprint while ensuring the state integrity.
- **Example**: Module rc1 battery (stress test implementation, define entry points in code paths, evaluate usage routines). Feature responds, but how does current use benefit program (i.e. BLOOM)?

# 261210 Bloom

## General Convention

- Please `/plan` 10-20 distinct functional patterns, and generate weighted priority scores (accuracy, speed, complexity/redundancy). The patterns in this view model should compare established property/paths (waterfall, ||=, lazy/prequalifier, early exit, accumulator...) for performance and extensibility. Analyze and understand the scope and intent of the current implementation. Generate a struct (refactor or drop-in) which emphasizes the evolution of the tool in regard to the overall pipeline.
- Please apply telegraphic-stype comments for scannable sentiment: sections and meaningful branches.

## Feature Flag "BLOOM"

- Establish flagged code path for `set.box` -> `BLOOM` in `mpos.js`. It requires you iterate these conditions. Current implementation set (mpos.js:2142) may be may require 1-2 refactored qualifiers (someting like BLOOM && (!shallow&&!matrix)||(shallow&&matrix)... as a very very basic example, i.e. it's not a precomputed LUT).
- Quick Reference (see section on Functional Parameters)
  - gated selector `step.rate` -> `smokeTerm` -- prequalify phase propagation
  - `set.box` -> `set.css` and `transform` -- gate redundant inner loop
  - `step.transforms` -> `newBox` -- visual indicator

## Feature Description 1/2: Overview

- opt.BLOOM is a feature flag (stub), which should visually indicate a pre-qualified rect phase. The opt.BLOOM feature is determined primarily by a speculative sweep, which may be gated. Any opt.BLOOM based optimization is a "shallow" class (from a "shallow" inner loop).
  - BLOOM class: step.rate -> smokeDeep selector children -> phase capture -> set.css -> phase bubble
  - gates (propagate or inherit): inPolar, pingpong, fuse.flush
    SmokeTerm allows child elements to update parent, or self! For example: an animated tween nested internally may push differs at infrequent/deferred fuse.flush intervals (to any rect.major=atlas which treeDeep -> precept filter allowed or terminated as poster). I need a boolean BLOOM flag (in set.box before set.css and transform) to visually confirm future tests (of differ ux and fps). Conceptually, BLOOM is a performance vector which requires classification to proceed (with the boolean flag -> gated updates)!
  - [ ] BLOOM is a new feature flag, composed from a speculative sweep (step.rate -> step.css BEFORE step.box -> step.css) which classifies "shallow" rect updates (sync wave is eager or lazy) to frame geometry and material.
  - [ ] The speculative sweep is a subloop, composed of gated waves (in step.rate -> pingpong and fuse.flush -> smokeTerm children -> set.css -> bubble). Effects may bias toward any rect with unchanged geometry transforms (no ux.u matrix) which is also "shallow" (to not prematurely invalidate validation).
  - [ ] The "BLOOM" toggle should indicate that a BLOOM rect was updated on the frame and DID or DID NOT change (geometry visible/!visible or material color red/green).
  - [ ] Example component path for feature: flag outcome (in set.box -> BLOOM) may allow rect to skip frame (redundant css and matrix transforms), or perform "shallow" updates and return new type (falsy/dummy) to step.transforms mesh (before render).
  - hook, subprocess, partial, range, optimize, interlace, recolor, degrade, deprioritize

## Feature Description 2/2: Technical

### Bloom mask is Hyper-agnostic!

- shallow prospective inner loop
  - same outcome but faster (greedy, agressive)
  - may prequalify rect and/or children
  - exposes (`>\*<`) to all routes (atlas)
  - to also propagate `~(&<) || ~(+/-) ||= (?[:[?:]])`
  - gates css > transform (...should gate idempotent state anyway?)
  - updates to material+geometry (atlas/other) and matrix account
- for FEWER active Elements (at high FPS), bloom flashes MORE frequently (%differ +pingpong)
- as bloom EXPANDS with performance, and MASKS effects (like phase but stateless)
- STATE bloom propagates to COROUTINES: css bubble (.class), and transforms mask (.material)
  - rate > push_back=bloom => css > bubble=bloom < phase=debloom => transforms > box?bloom|default:void
- RESET bloom(s) on (FRAME/fuse/phase) near rate>stateOld (`>\*<`)
  - unless STICKY (like PHASE) andor LOSSY? (`?[:[?:]]`)
  - stable but lossy for cancellable propagation phase, terms:
    - (... cuckoo, greedy, pre-pass, debloom, erode, shallow, kernel, mask, convolution )
    - (... probabilistic/degrade, intercept/spread, infect/decay, Gossip Protocol (Epidemic Route) TTL )

* feedback delay from update expense (flicker from easing appears AFTER peak)

## Functional Parameters and Properties

### if BLOOM indicates rect (`?[:[?:]]`) style/matrix was added/removed

- NONE === no DOM change, to style
- GREEN === prop and pushed (`p?c < n`)
- RED === prop evicted (`p ! t-e`)
- BROWN === propagate `n -child` for time energy

### Attach (`rect.bloom` flag) to rect (for access at css differ) ?

- CONFLICTS:
  - rect.ux.u.bloom => && o/u count && tween/phase append/overwrite
  - rect.bloom => singleton
  - rect.css.bloom => and boundingRect

### Flowmap

```
rate gate
  smokeTerm &> _
  rect(s).flash
    css &< _
    differ --
transforms
  ?: box
  ?: css
  ?: transform
material
```

# 261217 Queue

## 01

I am currently performing audit/refactor (\_ProbePerf.md) of a ViewModel (mpos.js) using a unit test battery (mpos_test.js). I am starting a new chat, because the prior one became very diverse and long. Let me know if the attached script is stripped -- often we have trouble with automatic syntax formatters (rewriting comments, arrays, and backticks). Also, it is good to respond in chunks so I can apply code patches.

Agenda:

- probe performance in architecture pattern
- revise module as necessary for a superior platform
- devise qualitative templates to showcase and debug pipeline
- identify and address bugs or bottlenecks (for general example: mipmap/mmFull, rate/BLOOM...)

## 02

1. Grade.mmFull Spillover Capacity
   - Spillover Mismatch: Should fix! Atlas packing should not be over-complex to be tight. But cell u/v/x/y must be perfect in the fallback/spillover. Perhaps this is a 2-4 LOC condition or multiple. But also consider low-res mip, shared idx write-by-copy, etc... if the problem was ONLY ODD span, then we could just enforce even.
   - Unbounded Rebuild Loop: Atlas + mmFull + BLOOM remain as major recent feature implementations to review. Some parallel improvements/improvisations may conflict, overlap, be stale, or require additional configuration. The maintenance debt of growing 1 column versus the performance benefit of a partial update is the question. But the format MUST be error-proof: cells can not be stale, mis-assigned, overlap, or cause shader to silently crash...

2. step.rate BLOOM Child Query Bottleneck
   - The visual fidelity and benefit to BLOOM of 16x child every 1s fuse is worth it, and we considered continue after 1st homogenous match, but it's less exhaustive and we still now get 60FPS. It should definitely prefer to read the cached rect.css.style! Is some vampire code leftover from an early implementation which makes no sense? It may be the prevailing assumption that "this is a crude/brute sweep, and probably the children are anonymous and not indexed at all, or we are strongly considering a situation where particles or dynamic elemental props are scripted to enter/exit the DOM completely unchecked". That is the intended significance, though the specific example does not remain in comments.
   - BLOOM brown and ttl are working VERY WELL. Is suggestion grounded, and not a speculative code pasta? The ttl or energy resets per frame until a specific understanding allows its intentional informed development. Spread is very interesting... is idx_capt truthiness a problem in that its selector needs refinement?

3. step.transforms Per-Frame Allocations Full-Map Scans
   - We combined specific Maps(), which allows consolidated logic. The overall process is better than before, and permits passive inquiries to other rects, such as self/child or non/un-indexed. It seems often the totality may need to be rebuilt for 1 rect, as it allows BLOOM infection and quite easily that may be the necessity! Do you propose an early continue/return IF count>rect.idx && queue.length===1 to ensure accumulation and render or...?
   - I am open to an Object.assign(),{scratch} for regex and other allocations (I thought we had addressed that).
   - The range method is already an improvement, and I value its simplicity. I don't understand, can the updateRange be [1,2-20,100-200]?

4. Instrumentation Blind Spots
   - We can do this. It may also be time to partially structure the code better, so I can update it by section. We are facing the limitations of copy/paste of things I can't visually scan (over and over). One ACTUAL test that relates to all this: when I add a lot of dynamic elements, they eventually stop adding -- but that was SUPPOSED to be fixed by mmFull + shared cell write-by-copy.

I would also like to doTest on the alternate templates: adslot, guide, track, and...?

## 03

2. These discrete feature tests are why I call step.css early in rate, in addition to step.transforms>box where it originally was. The order/subsets is so critical! The css post-differ ~{styles/matrix} to ux.u is CRITICAL to CLASSIFY "pretty decorator" symbolic PATTERNS! Like isRotated90Box or isOnlyTransformFromScroll. There and then is the exact spot for bubble/capture to define that ONCE, and have it available PLUS allow BLOOM to reinterpret it 1x more time before the final atlas/transform.

I can't tell you how much more complex discrete feature tests are, and the combination of patterns represented by them! I honestly can't conjure the terminology (phase or BLOOM.BROWN or isScrollOnly), which has been painfully slow. It's not that downstream every term must be known, but as soon as possible upstream the prunable patterns must be KNOWN for WHAT THEY ARE (refined, not coarse), and affect the preexisting ux.u/queue (and force add/evict cautiously).

Just like bprop is mostly a B-Property, it is also back-propogation to a degree. It's an admission of guilt and tolerance. And atlas and transforms have separete bprop which unites them. If they could both use ux.u.has('pureScroll') that would make things easier, or BLOOM could void its gate on fuse.flush! But it can't increase ux.u.size if size is a qualification for reduction! That's why ux.o++ exists as an independent tracker and it's such as cascade every time something gets bumped, or moved from a loop.

:-/ I AGREE WITH YOU 100% but this is EXACTLY the point where I moved this discrete feature testing and post-differ mixins.

## 04

Hunk 3A, Hunk 3B, Hunk 4A -- done
Hunk 4B -- this sounds like an instruction to... leave something alone?

At some point, implementing rate > BLOOM, we contended with qualifiers to gate the frame (wasPolar, dirtyGlobal...) and at one point your solution was to push tween from the last frame. I argued that phase (basically unset :hover) was the only source of truth for that stateful behavior, and otherwise differs "should" detect a change. I guess you're right, that differs COULD be limited to detect a CHANGED change, but I didn't like pushing tween there in rate's pre-header with 20 other impromptu classifiers. At the time I HADN'T DESCRIBED all the DISCRETE FEATURE TESTING and NAMED MIXIN/DECORATORS (like in my last response). I was very relieved that you got it right and framerates improved. But it's VERY VERY delicate balance to claim "this is EXACTLY this" -- as you are currently doing with the perf test probes!

There is a tight but imperfect lattice of tests circulating, so if you push tween and then take it back, it could have already incremented ux.o, or in such a hot loop, atlas may have missed a 1-frame unset. So fuse.flush adds redundant provenance, but STILL the more correct css pre/post diffs are, the better.

Hunk4A -- yes I recognize and support your observation. I am receptive to constructive mixin/decorator classification. Remember, this ONE GATE could take ALL DAY, and USUALLY GOES WRONG. We are already much faster, and redundancy only increases the faster you get! From my observation, feature tests and ux.u grooming is of HUGE BENEFIT. MutationObserve does none of that. BLOOM can moderate its energy ttl ONLY IF it is KNOWN (we can't compare 0x8c399 to 0x8a696 in a meaningful way).

...in response to: 3. Why shared Pools & Decode Storm Happened: In simhashKey, checking rect.ux.u.has("tween")

## 05

That's why I asked you the other day to audit/refactor diffs. But we did not have established this context of mutual understanding. So you focused on some minor technical attribute patterns. But the architectural benefit is actually beyond "playstate=paused". So, you caught one of my (more accurate) attempts to dis/qualify a state... which is further complicated by the SIGNIFICANCE of a state. For example, we can prioritize pure PointerEvents:hover as phase because the ux PREEMPTS others. We can probably pingpong a tween, which would be picked up by phase if it was still critical.

## 06

Yes, we are professing to be an expert of process and precision. And gambling with the future to ensure it!

## 07

Right, which leads us back to "how or why" is this Symbol "what" it is... and "where" is it useful, and with which other combination(s)? Centrifugal force, for example (or rotational symmetry) is important for a rocket or tokomak. That fundamental principle may open 100 other doorways with 1 key.

## 08

BLOOM bitmasks are a superior domain. I never liked wasPolar or the sniffing that goes on in rate's head. It feels like functionally we're struggling for more too hard -- oh here are 8 more booleans on the Rect to solve pre/post differ state... like css where we just came from and are about to go?!

## 09

Yes, and the ability to invalidate bits like ~10110 -> 01001 will prove fundamental to sound progress.

# 261218: Namespace

Mission Brief:
I have attached a **ViewModel and template** to work on (mpos.js and xml_adslot.html). Please audit code and compose in reusable and/or modular patterns. Comments may be in telegraphic style. Note certain formats are stipped by the syntax highlighter (zero-arrays, backticks...).

Template notes (xml_adslot.html):

- The output has the desired effect, but code is **very verbose** (~550LOC after many revisions may indicate ad-hoc spaghetti)! Please audit and refactor to the **same effect without regression**. My observation of features is:
  - shadow-catcher (Light + ShadowMaterial on cloned InstancedMesh)
  - PointsMaterial (falling rain in digital green)
  - rotating Tetrahedron in background plane (icy green metallic shine)
  - vertlet geometry (sways, respond, castShadow)
  - functional logic for PointerEvent interactivity

You encountered several key progressive setbacks in the developing architecture (WebGPU enablement, lifecycle hooks). Propose patches (in mpos.js) to permanently resolve:

- use of **mpos.fnVar("omni", {...})** and/or load within is not automatic (QOL improvements desired). Since add>treeFlat>precept.parse runs before grade.rects and rect.obj exist, it is always necessary to long-poll for objects by [data-idx] in a foreign namespace. The tool.load(...) poll is hard-coded to a magic number of 10x250ms (as opposed to a callback like onCompleteTree or onCompleteLoader).
- scope access within **parse namespace** (export the whole MP barrel file, or Rect)
- Use of **highly-optimized libraries** with extensible examples (1st-party TSL EffectComposer/PostProcessing and/or 2nd-party frameworks such as Rapier/Ammo). This would avoid slow boilerplate and compatibility, and allow greater control
  - Ammo vertlet chain/rope could use real gravity and forces, and collide and break!
  - standard TSL passes for GlitchEffect, LensFlare, or bokeh!
  - ecosystem examples, native hardware optimizations, and clean code

Please audit holistically, perform static analysis, and provide key revisions.

# 261220: Bloom rate/wake, Mipmap cache/grow

## 01

We have been auditing and refactoring my ViewModel, as I transition to ES Module, fix bugs, and implement improvements. Today I mostly just reorganize, but the opt.bloom does not highlight anymore (the InstancedMesh material from bitmask NONE|RED|GREEN|BROWN) in transforms. Do you see if it's a material issue, or the checkbox being altered?

## 02

i would like to see your "fix" for picture, since it has been acting strangely ever since we decoupled the render loop from rAF . I do want to fix it but perhaps it actually is an instance (like lil gui) of something that shouldnt be "fixed". i have wrong things like bad or missing src to test and iframes that go nowhere. but it may be that the allow/poster have a gap in coverage or i left some dead-end shim?

I feel like this requires you to scan the pipeline deeply from every angle and propose a conformant and comprehensive refactor -- with no stale variables or maps or loose conflicting clauses. it is a mipmap and we try to reuse equal slots. it grows if it needs to, and filters area witout huge expectations

## 03

f*ck... that's a lot of new code. and if i ask tomorrow you're do something completely different. every single time. it's amazing, and helpful, but i swear it's never the same thing twice. i think if i use this and replace everything with the BLOOM bitmasks all over, it will go sideways. :-/ BE HONEST :-/ yesterday you had me try to replace everything ux.u with BLOOM bitmasks, and Rect bitmasks. It was a convinving argument... but it fizzled and exploded. Why the f*ck is Grade full of 10 little helpers and i dont see a single normal parameter, all because i asked you to fix mipmap shared/identical keys??????

## 04

I wanted the formulas for this to adapt to distribute appropriately to parametric mip sets, as opposed to being hard-coded. So whether cells is 5 or 50, and whether i restrict to only [+1.00], or add [+0.125][+4.00] it scales. I know it's a little silly to make a formula for "no spans to 0, linear growth to 0.50, sharp falloff for 2.00, and 1.00 is the base divisor for spans... make sure they all add up" (as opposed to writing 5 numbers). But I think it WOULD be good to have a semi-intelligent slider curve. :) you could start at 3x3 cells and grow to 30x30 cells, and it would adapt
const weights =;
const wSum = 10;

## 05

That was another SOLID STEP FORWARD. I can tell the mip assignment is weighted correctly. Elements are packed tightly and continuous, and the scale has a clear and consistent value. Economy in toSvg triggers appropriately and consistently.

I have attached a screenshot of the atlas packing and the html view. For your records, there are 395 Elements on the page, and 1383 Elements recorded in elsMax (from my particle generator):

- after a generated depth of 18 (18x6x2 ~ x6) the "generated batch" appeared ~50% down y-vertical, with a clear gap from preceding element cells (!). The second generator run offset another equidistant gap (~50%) and drew ~6 unique labels (idx_0-6). The next runs drew off the canvas if at all, without triggering mmFull -- and the instances updated their wireframe material colors.
- performance was stable, with no stuttering or glitches, no WebGL crashes.
- potentially: async condition, or shared index offset, or

## 06

is there a specific bug, because i thought atlas>self WAS supposed to draw ONLY the background? Are we miscommunicating... because the chains do appear to have NO textue applied. Is this a bug, or did a recent patch introduce a bug?

Ideally there would be 3 textures (red, green, blue) for the n/3 hundreds of ideantical nodes (identical if zoomed bound xy and [data-idx] are stripped from hashkey, rotation, etc. as I do for toSvg to avoid wasteful redraws)

## 07

There appear to be 2x of many Elements. Actually, I think that's correct, since we have small AND large versions of an Element's mip AND we draw the background isolated for qualified atlas>self candidates, but it's always surprising to see it drawn 2-3x.

Please double-check me here before I proceed.

## 08

That's another perceptible performance stage. I can see the mipmaps are much cleaner. They don't have holes in the slots, or weird scale assignments. Also, not the atlas>self roots are drawing their isolated backgrounds appropriately now (some have been in a broken state for some time)! Counterintuitively, I could NOT tell you if mmFull IS working, because it ISN'T triggering because it's NOT broken anymore.

The "another perceptible performance stage" is tangible in the FPS and resultingly the balance of mipmap quality > atlas/transform. I have NEVER had it spin up to 80FPS and hold steady, so I had to check my eyes for about 10 minutes. It's super smooth on geometry -- exactly as we've taken care to calibrate it. BUT! You can tell it's TEXTURE-STARVED now at this higher cycle. The atlas toSvg actually updates LESS frequently due to the "uphill headwind" of diminishing returns (we began a 60fps tex cap somewhere in TTime) -- it now syncs at the 1second !fuse.flush. UX is silky smooth, but the ~16-queue-and-roundrobin-punt is basically not even qualifying 1 draw ever. If I lower to 15FPS it starts to catch a "lock"... so maybe to rebalance textures we need to adjust TTime.quality or pingpong/subsub, etc. You can just tell it's spun up to a higher FPS cadence. It would be LUCKY if we could just bump the atlas queue slice from ~16 but I don't even know if you would bump it UP or DOWN. SO it must be the tex cap and pingpong band limit.

Back to the original point :) It drew atlas consistently in terms of compacted indexes and colors, in the right slot with no immediate errors. It did have a few outliers where the boxes were rapidly rotating, and so the frame caught them with a width/height mismatch on some intermediate GC microstutter... which only resulted in 1-2 "extra double" atlas cell draws which could have been from shared cache key.

**Unfortunately after 3-4x reps of ~6x2x18x6 AGAIN some [...] offset (index accumulator or my elsAbort in treeDeep) caused it to stop drawing textures.**

As I was watching cells, I was thinking, "hm, maybe it will RECLAIM the REVOKED cell/idx" because sometimes it does clearRect and sometimes it doesn't. So there is some inconsistency, (perhaps because i batch key eviction in rate... just a guess?).

## 09

Texture updates aren't completely stalled out. They seem to be a bit "clumpy" -- a little faster than the 1second fuse.flush, but not an even cadence or much over 1.5 per second in the round-robin way. Like a round-robin had 1.5 robins to go around. Geometry is still blazing, and no errors or skips.

It's been part of the architecture for it to "find a balance" between downsampling and quality averages. Maybe another tweak to the existing levels will correct the throughput.

**that was a perfect success** it ran through 4x cycles (of 6x2x20 x6) and RECLAIMED the ATLAS CELLS!. That is 100x better than before. I did notice 3 things:

- when Element was removed / revoked the evicted cell was left "dirty" not clearRect
- then it was reused with no bad draws, just a note of lazy reuse order
- I would see ~4 of the same color, I assume from the queue batches being consumed and re-batched IM NOT BLAMING THE SOLUTION ITS GREAT. THEY PROBABLY ARE SEMANTICALLY UNIQUE
- at 80FPS it struggled or took 2seconds to apply the texture sometimes, so you would see an instancedMesh animating smoothly with no front-face drawn. then it consistently applied it. :) ??

## 10

It's like watching a round robin give birth to a square brick. The new cadence is
I can see EVERY STAGE of QUALITY popping in and out of its previous STAGE. I can see the textures that don't make the queue left empty because they were cleared but queue/fps starvation qualified them out of a paint. I wonder if they create more work for themself by trying to figure out what 3FPS is like. They ARE beginning to respond, but they just hit the most painful growth spurt awkward jitters. That's actually the definition of all our rules.

## 11

It's like a round robin woke up with a headache and a tattoo on it's forehead, and a scar over it's kidney. We were just fixing the atlas key bug right, what happened to animations?

## 12

round robin is knocking on doors at 3am because it heard the finish line was in sight

its borderline usable now, but still very enfeebled

## 13

Please perform deep static analysis and full functional lifetime audit (on attached VieModel mpos.js). We have recently resolved several key issues which affect the render/queue:

- BLOOM flags: integration, migration, and revised parametric shapes
- sync frame to rAF: quantitative easing by mipmaps and TTime
- mmFull: key, area projection,
- css > ux.u > box: gates and accessors
- **mipmap**: some state has become sticky or propagated, or a type check has subtly changed. Yesterday texture draws WERE optimized, near-zero-latency, ~30fps waves. This regression has demoted textures to lock/slice starved irregular afterthoughts (on highly-quantified ~48x48 thumbnails).
- queue priority, pingpong, toSvg filter, WebWorker...

We can use mpos_test.js (an automated unit test hook) to provide traces for holistic analysis.

## 14

Before I apply these patches, please verify the refactor. Perform redundant, recursive unit tests. Verify that the program signature ensures stateful and performant queues. The short-term goal is to COMPLETE this in-flight refactor (of BLOOM, mipmap, atlas, TTime...). The long-term goal is to UNIFY the isolated solutions as a qualified release (enforce canonical patterns, without ambiguity or ad-hoc pasta).

1. Surely rate>gate must have been accidentally overwritten?!
2. This mixin is an interlacing experiment to prove the framework architecture. DOM is not forcing UX.events or starving them, the responsibility is of a competent loop. We discussed augmenting/extending mixins (unser the PAINT/RECT/? trifecta) for ST*PureScroll ST_Box90 ST_RefCyclic ST_RefFovea ST_CorruptX ST_MatureTTL ST_Cadence ST* ... but we maintained that having ux.u VALUES not 1-state BINARIES was more critical.
3. Possibly, this has been THE MOST refactored configuration, with 8-32 varieties and breakpoints to access.
4. I will surely tweak TTime.delay once we validate performance and recovery (with migrations of BLOOM prospective subloops, and rAF-resistant flags).

Reminder: Please review the data of partial migrations (mipmap, rAF), and near-horizon goals (BLOOM+canonical mixins). Please let me know if you need specific data from our test runner (which has proven invaluable for traces). Please let me know (1) apply holistic code patches (2) architecture refinement.

## 15

2. Canonical Trifecta Architecture (Rect.state vs ux.u vs Bloom)

To unify the isolated solutions without ad-hoc pasta, keep each layer strictly bound to its single responsibility:

Layer Type Responsibility Canonical Members
Rect.state Lifecycle bitmask (uint8) Structural pipeline lifecycle only (never per-frame diff state) ST_KEYED, ST_CELL, ST_PAINTED, ST_DIRTY, ST_REVOKED, ST_REQUEUE
rect.ux.u Value Set<string> Rich semantic diff channels carrying what changed ("matrix", "tween", "phase", "scroll", "box90", "fovea") Populated by Utils.diffs & Mod.set.css; never deleted while hasTween is active
Bloom.mask / code Frame-ephemeral bitmask + enum Frame-local traversal/skip optimization (F_WAVE, F_PUSH, F_XFORM, F_CSS -> NONE, GREEN, RED, BROWN) Decays cleanly at rate() entry; Bloom.gate() is the sole authority for skipCss / skipXform
TTime.st Sealed clock struct Single source of truth for cadence (gate, subsub, pingpong, fuse.flush) Consumers read TTime.st.\*; no local const gate re-derivations in rate() or atlas()

## 16

A. this is a huge oversight, and procedural footgun
B. I appreciate that you consider the potential for further enablement (are you confusing this with near-horizon canonical BLOOM mixins?) but... this is the essence of set.css ( {state=pre} > traverse ux phase < post=diffs ) and always has been a frame-based i/o utility.
C. Your last 4 features have periodically altered ux.u in impromptu fashion. Granted, the conditions are becoming granular, but you also seem to be fumbling in extended piecemeal windows, to contrive persistent outcomes.  
D. These TTime hooks for pingpong (gate+subsub || quality) are THE glue mapping toSvg/BLOOM/UX to a cadence. Each augmentation (like mipmap cache) needs qualified boundaries that are SPECIFIC to the tasks they perform.

2. Yes! The separation of concerns for rect[state/ux/bloom] (global:local) is a collusive shell, with infectious proximal lifecycles. Order and recover are tantamount to higher orders of taxonomies. We don't want more discretionary sugar if we can compose a better feature qualifier.

Note: I am going to back up, and apply this patch. Hopefully our near-horizon goals are foundational to architectural purity (but for example in Patch 3 I do not recognize isLayoutShift or see it even used in the immediate code snippet).

## 17

- I applied the four patches and am about to test runCanonicalAudit()
- I assume the four patches from your second reply are an identical re-statement of these?
- near-horizon (if this sprint succeeds) we can test and proceed with canonical taxonomy / define features. It took me years to evolve discrete rect.ux from box/css :phase... and months to conceptualize BLOOM... and weeks to isolate its signature in the architecture... and a day to write/revise multiple Process Flow documents... and we spent a 1.5 days on a failed implementation which rAF/render rejected... and your SECOND implementation patches WORKED almost immediately!! :) I HOPE that this trifecta (canonical taxonomy namespace lifecycle) can similarly permanently re-balance the quality mappings. I will be open to more focus (BLOOM ttl energy preservation, ux.u features...)

- Please review my file attached before I proceed with testing.
- Please don't exhaust me with paranoia in your patches! There are already differences in your response after I asked for 1 clarification. For example (in B... so I have not re-re-applied C or D):
  - v1: if (!ux.u.has("phase") && !TTime.st.pingpong) ux.u.delete("tween");
  - v2: if (!ux.u.has("phase")) ux.u.delete("tween");

## 18

[TRACE 1s] syncs=21 atlasCalls=21 svgDispatches=88 delay=16.7 q=0.267

- inPolar/inFovea texture throttle: historically, Elements in viewport bleed refresh on the reduced cadence of !fuse.flush. Now they update at standard delay/FPS -- and even with a visually faster/priority (!) than an identical Element tweening inside the boundary.
- liveness: the UX/latency is perceptibly better than earlier (and free of stale/artifacts). Still there is some practical imbalance versus earlier where UX drag or animation tween were smoother (the Fovea throttle was in effect, or type prioritization, or better queue sorting... TTime?!)

## 19

I have a good feeling about this. It's been a defining cycle of composing declarations into reusable modules, and naming them appropriately. There may be 200LOC behind a "small" stateful method, but if it does EXACTLY its job it is less "work" for the pipeline. We control the weight of the multi-factors, we don't perform wholesale auctions.

it actually doesn't seem any different! :(

## 20

I feel like that is 98% of the way to complete success (framerate is ~60FPS+ with silky smooth low-latency UX), with two caveats:

- phase is now "sticky" sometimes, like a :hover is not unset (remember, we have experimented with provenance via prevPhase, prevTween, fuse.flush and BLOOM infect, and stateful flags...)
- 1 out of 2 push_back animations is NOT animating at FPS or !fuse.flush. The other animations (push_back and a continuous direct keyframe) run with VERY GOOD round-robin queue priority... and I can tell when I mouseover/phase the large animation it bumps priority to enqueue faster (also proving there is some frame budget headroom to play with).

## 21

1. I like this here :) it technically "belongs" here, but rate has been preempting it -- FORCE shallow in attempt to EVICT requeue
2. Canonical Fix: yes, i feel it is the selector(s) as opposed to depth since there are only 8 nested Elements maximum. This is not a shared count among the entire frame queue TLBR, but (node_capt.style.animationName || node_capt.style.transitionDuration / push_child) may be a consideration.

... these fixes again may have tightened performance but did not solve the quoted issue. Remember, it happened when parents stopped infecting children. Now (1) table cells do not refresh with the immediacy they once did when their parent table was resized, (2) and the animation state from highly similar push_back qualifiers is being un-set (by mipmap area... one is smaller? by round-robin starvation?)

[PASS] Bloom.gate skips CSS & Xform on shallow GREEN wave mpos_test.js:451:18
[PASS] Bloom.gate forces Xform when F_XFORM / RED is set mpos_test.js:451:18
[PASS] Mod.set.css preserves ux.u 'tween' when pingpong=false mpos_test.js:451:18
[PASS] ST_DIRTY rect transitions to ST_REQUEUE mpos_test.js:451:18
[PASS] ST_REQUEUE does not pollute major.queue (avoids mmFull) mpos_test.js:451:18
Promise { <state>: "pending" }

[TRACE 1s] syncs=18 atlasCalls=18 svgDispatches=142 delay=16.7 q=0.541

## 22

1. it is highly probably the BLOOM will require some ttl energy, or the other ST\_ flags I proposed for Corrupt/Mature cadence. It is still a discretionary modulation of unit:range for sentry:slice to downgrade the desired quality draw because quality can't be assured. The trifecta is imortant to get right, so we need some states and tests, as opposed to naive curation.

- the candidates.sort() and MAX_IN_FLIGHT is priority #1 now! The recent round-robin and sort may have 50% or more unlocked potential!
- generally we are more concerned with minor types poster/atlas but we do not seek to enforce exclusivity -- so perhaps self/child are relegated to background wave/sweeps of fuse.flush or BLOOM.infect or passive diffs.

2. Restore Immediate Layour Propagation: remember, we never hard-code magic numbers or un-registered tests, especially in unexpected parallel locations. We are trying to identify and compose within the architecture as much as possible and DRY, so testing a wall of nameless compound expressions (|| ||= && !!) doesn't prevent development. For the record, we prefer sweeps like push_back, BLOOM > css propogation... and allowing some minor fluctuation is normal. We will never printScreen (there was 1 error)

Canonical Taxonomy Design (DRY, Zero Ad-Hoc Conditions)

Instead of scattered compound checks across Mod.step.rate, Mod.set.css, and Mod.step.atlas, each module owns one crisp, self-contained qualifier method:

| Module         | Single Responsibility                    | Canonical Qualifier                              | Method                                                                                                  |
| :------------- | :--------------------------------------- | :----------------------------------------------- | :------------------------------------------------------------------------------------------------------ |
| Rect           | Structural atlas                         | lifecycle & domain classification                | Rect.ST\_\* bitmask + rect.isComposite() / rect.inFovea()                                               |
| Bloom          | Frame-ephemeral                          | wave, energy/TTL infection, & skip gates         | Bloom.shouldWake(rect, grade, fuseOpen, boundaryCrossed, phase, entry) & Bloom.infect(parent, energyOk) |
| TTime          | Cadence, quality budget, & MAX_IN_FLIGHT | slice sizing                                     | TTime.st (gate, subsub, pingpong, fuse.flush) + TTime.sliceBudget()                                     |
| Mod.step.atlas | Priority                                 | ranking (candidates.sort) & round-robin fairness | rect.atlasPriority(grade) + ST_REQUEUE FIFO drain                                                       |

## 23

2. Fixing

- Starvation on MAX_IN_FLIGHT cutoff:
- it could be equally valid to ALSO consider the EXTENT to which the cutoff is exceeded (and they don't have to be mutually exclusive). If MAX_IN_FLIGHT is 13/12 does it really make sense to +1 preempt the next queue? Yes and no, maybe some. It DOES feel like we're squabbling over trivial draws -- like Math.round(12%11.5 +Math.random()) -- in a pingpong game which triggers a cascase of Stage redraws. But once framerate exceeds 30...60...240+ it makes all the difference in the world! The subpatterns have a combination of technical fuzzing, brute force and shape assignment from runtime and live.
- I like the bitmask flags, but it's silly to have 6 flags (allegorically, for F_AGING, F_INFECTED, F_SMALLGATE, F_HALFSIZE)... or is it? They do need to be in the right place, and right. It seems like it should be some BLOOM-enabled matrix, where the global-parent-sibling x[[|-|][[o|-|]]] struct (literally the DOM) is not BINARY or devoid of relational context, and has a clear syntax for repeated stateful use. And keep in mind, once we attain that we start coercing from the implications.

3. Bloom.shouldwake: Even with this, there's 60 lines of pre-flight indentifiers in the head, just to see if we can skip box.css! :-/ Once it works, if it works, we can celebrate reducing 6 lines to 4.

Uncaught ReferenceError: boundaryCrossed is not defined
rate mpos.js:2038
fn mpos_test.js:182
sync mpos.js:1960
fn mpos_test.js:182
enqueue mpos.js:620
reflow mpos.js:672
setTimeout handler\*reflow mpos.js:646
oResize mpos.js:440
View mpos.js:440

mpos.js:2038:72
Uncaught (in promise) ReferenceError: boundaryCrossed is not defined
rate mpos.js:2038
fn mpos_test.js:182
sync mpos.js:1960
fn mpos_test.js:182
add mpos.js:916
async* index.js:23
promise callback* index.js:21

## 24

1. BLOOM can be a gate sentinel, if it actually is. We're not going to just roll the dice 10,000 times and get a lucky fuzz algorithm. Bloom was working great, so AFAIK we are trying to untangle mipmap's setter/getter compounding work as a side-effect of being fixed
2. MAX_INFLIGHT: I just wanted to point out the difference between +1 and +100, especially in the starvation cycle of 480FPS+ tests. So not to trivialize the value, but we are shifting bits a little.

- Performance dropped by half, and the queue sort did NOT un-disqualify push_back children. Performance may have dropped by half because (see attached) we are now drawing 2x as much for rect[atlas:child] root backgrounds! It's interesting that I've NEVER seen these shell containers drawn before, and they create live animations simultaneously under the deepest posterized (original/official) Rect. BUT they are inaccurate, since the rotation matrix is not accumulated (otherwize they do a remarkably good job of preserving color, detail, and in a 0.25 mip!!!).

[PASS] Bloom.gate skips CSS & Xform on shallow GREEN wave mpos_test.js:451:18
[PASS] Bloom.gate forces Xform when F_XFORM / RED is set mpos_test.js:451:18
[PASS] Mod.set.css preserves ux.u 'tween' when pingpong=false mpos_test.js:451:18
[PASS] ST_DIRTY rect transitions to ST_REQUEUE mpos_test.js:451:18
[PASS] ST_REQUEUE does not pollute major.queue (avoids mmFull) mpos_test.js:451:18
Promise { <state>: "pending" }

[TRACE 1s] syncs=8 atlasCalls=8 svgDispatches=59 delay=16.7 q=0.858

## 25

Response:

1. I thought we had a limited type guard on rect.uv, and a root/self type filter/reducer on toSvg!
2. oh... yeah there are numerous competing conditions since BLOOM feature is designed to preempt a native effect cycle.
3. yeah, i don't want to repeat the backstory, but push_back refreshes a list infrequently (fuse.flush) but the results are used at standard rate/gate/fps until it is invalidated. That is in concert with any other valid/invalid keys such as phase/BLOOM. Part of the push_back is because -- like BLOOM -- we are preempting native effect cycles (terminate on p, dont draw outside inPolar). We DO want to undo the optimization of "terminate on p" if the children are dirty. We DO want to undo the optimization of "dont draw outside inPolar" if the transform offset or infection require a hierarchical priority override.

2-Part Fix:

1.  is isContent the same !bang -style as before with !isComposite ?
2.  is my selector still good, after I stored it on {scratch} in a legible form? why suddenly the specifier does or doesnt matter?

This patch is much much better! I actually had to spend 15 minutes testing before I found any bugs (screenshots atached):

- Mod_view_add: this is NOT a bug, but a supplement to our ongoing Primary Goal. See the many InstancedMesh, compact atlas with no extra cells. It is amazing how LITTLE space is actually needed, now that we have gone through all this effort.
- phase_stale: figure shows a "stuck" :hover/phase when my pointer crossed the container very quickly. Some the frame may have been busy or voided the event... BUT whatever the case, I THINK !fuse.flush/differs wave is SUPPOSED to enqueue these, if not prioritize? All day at the slower rate (which we fixed), these "prevPhase" have been a little sticky, but eventually ALWAYS resolved by the provenance cycles.
- push_back: I found a new example, which is interesting because it (1) doesn't seem related to inPolar/inFovea (2) behaves borderline desirable lossiness when it (3) crosses the paint threshold when it scales up from UX click -- and stops painting animation again when its pulse animation gets back to 0% keyframe (see DOM inspector) (4) is indirectly related to the xml_suite.html i've been using with passive/cascaded animations.

Results:

[PASS] Bloom.gate skips CSS & Xform on shallow GREEN wave mpos_test.js:451:18
[PASS] Bloom.gate forces Xform when F_XFORM / RED is set mpos_test.js:451:18
[PASS] Mod.set.css preserves ux.u 'tween' when pingpong=false mpos_test.js:451:18
[PASS] ST_DIRTY rect transitions to ST_REQUEUE mpos_test.js:451:18
[PASS] ST_REQUEUE does not pollute major.queue (avoids mmFull) mpos_test.js:451:18
Promise { <state>: "pending" }

[TRACE 1s] syncs=0 atlasCalls=0 svgDispatches=0 delay=8.3 q=0.597

# 261222 TTime.due

## 01

Hm, I thought all the checks were a little different. I have a feeling some 1-off will make the method not 100% reusable.

- technically poster/native are only different because i 1-offed native for enforced paint responsed (paint every frame on form/animated). I think "native" has become ingrained as a growing pain (like i had scroll/trim/move in event handler forever because once upon a time i needed them, and never found it important to go undo it). Now instead of native there is ux.o and ux.u ... so i don't "opt-in" for native... even precept.CORS is a spinoff of poster>native because i realized native doesn't support iframe or some video. I mean... ORIGINALLY ORIGINALLY I thought native was going to be CSS3D, but i realized you can't do stereo with that because it would be duplicated ANOTHER time, and the syncronization would be stupid... plus nobody can work in CSS3d. so you lose all the free access. not to mention balancing other.

## 02

well i mean... every child is a self. it's just a byproduct of depth terminating or not. they may as well be the same cyan box, but for semantic reasons i don't clean up. i still see some empty spaces in the rects i think, it's just not important. But if you want to audit and streamline major/minor, fine. But self DOES get a background paint sometimes when child doesnt. Yet I do see some unnecessary boxes... they don't hurt anything and you cant really tell -- they may even be useful for raycaster and event synthesis dummies -- but they exist both ways.

I just mean, Structural IS self/child. composite IS poster aka native

## 03

Next Horizon:

1. Yes, let's focus on cadence and load-balance. The architecture NEEDS to defend itself with rational thresholds: specific progressive guards, real physical rate caps, and sliding material:geometry ratio\*quality). This improves power/headroom for effects or physics simulations. One fundamental strength of unbounded execution is, when you "overclock" to 240-480fps, you "see" the breakpoints like a loose bolt... and can fix the sync branch harmonics. We can solve the few output/display quirks in the meantime.

## 04

1. Note: early matrix accuracy/hedging gates SLASH workloads, and APEX performance was in a ~1px range, or 4-8 decimal places of accuracy. Rotating rectangles also benefit from the (temporal bias) accuracy extension of a divisor operator.
1. Yes, this has known limitations (square rotated 90-degrees, or scale2d 200% \* scale3d 50%), but can be EXTREMELY impactful early on (99.99% time). Matrix diffs at position 0 in a hot/live loop resolve fundamental unit issues (orphans/inline, ~void/jitter). Perhaps I made a copy/paste error in development transcription of rect.bounds? My comment suggests matrix check in diffs be early/always {auto/opt-out} -- but more granularity may be required.
1. Good idea

Outcome: This fixed the box, and had noticable impact (I think). This is actually how Bloom was intended, as a "changed" metric, so we can "see" the "energy". FWIW, a standard fovea averaged 100fps and the full page averaged 30fps. Interestingly, 30fps felt more like 60fps because toSvg rendered more in sync with the DOM without latency or stepping.

2. Note: one abstract defense for sub-sampling (a kernel/window) is applications of AI (convolution layers) or physics simulation (world-step collisions). I do not profess to offer that, but this is the analogue/consumer for ANY "future" ability thereof. In that regard, the mipmap/filter and pingpong/subsub are primed for gradiated capabilities. For example, above 240fps is a 3x3 feature detector useful (or necessary)?
1. so subsub is no longer useful (see above)?

## 05

Backburner: Sticky texture still sticky.

1. Scene graph (ViewModel):
   Essentially we're classifying what's "already there". But as we learned with BLOOM, the intrinsic "value" is different at every stage: BIG ~= quality, but shouldn't block a queue, and may be downgraded/mutated by render time, or expediate its own degradation. I guess the term is quantitative easing of parametric contracts. But in terms of augmented proxy, we have to prepare for the reality that one 1x1 beacon could represent a O(n^n) scene.

In terms of foveated, which isn't always rectilinear or flat, I can only think of how batch/alphaHash uses deterministic blue noise to do what sorting alpha depth by 2d z could not(?) with strict "2-tap 1-shot" passes. Furthermore, if Bloom ttl assumes a >1 frame energy, we will "fold that in". The prevailing assumption here is that the user has NO TIME for MANUAL LABELLING. You could even look at frame ticks (presumably subsub) of +0.001 from set.css and moderate by targets of that UX overage.

Since the beginning, the decoupled event/render loop mean hovering boosts frameloop priority (:focus...) BUT it's progressive/deferred so fuse.flush and pingpong diffuse it. Calculating 1000x1000 weights at 240fps may be counterproductive on the smallest differ flush. With a shared CPU, a slow scene slows down the DOM and vice-versa (you do not trail because you are both hobbled)!

KEY POINT: Use elastic sorts, within reason. Don't let the harmonics of filters overshadow the core cadence bindings.

2. Audit MAX_IN_FLIGHT
3. If f(r)ust(r)um culling were enabled, a close-up could require less CPU, since we don't have infinite generative detail.
4. and 3. Possibly a magic number, or over-engineering. Just consider we are using 12.5% of the canvas TOTAL now, so 50% etc [breakpoints] and mmFull are all waiting to thrash the scene graph. I can't justify a per-frame formula comparing 25% of the cells count as a practical benefit, when we're hitting 90+fps -- instead of some other EFFECTIVE METRIC that it's hypervisory bloat.
5. this is something important, but we don't want everything outside the fovea to be stale (i.e. the hitbox uses fuse.flush to infrequently/coarsely transform). We kind of want a subset of queue/Composite(not structural)&&>inFovea. But you know, it may not work or be worth it to maintain ever-expanding "minutia ad hominim ex corporaleus enumorum memorandum ephemera"?

The Verdict: the textures are all black, and the altas is empty

## 06

I didn't know you were going to run at 60fps no matter what?! That is the fix? Maybe you can't calculate at 500ms or 15fps, but I thought you could? Can you not step forward at a specified rate? I wouldnt want to set 250ms and have the world run at 60fps?? You've just avoiding the renderloop delay/fps. I know that solves the physics world being idempotent because you're just hard-coding it.

So some things run at 125ms if i set them, but other things just update way more frequently? what if i want to use less CPU or update less frequently?

## 07

Explain again? Sorry, it's been a long day, so let's keep this discussion high-level with the intent to apply a holistic Bloom-friendly subloop at this critical phase pre-traveral. We can apply focused, general, informed code to sweep here at bubble/capture. But remember:

- rate walks top-down
- [data-idx] we "care most about" is atlas poster/native (i forget the bitmasks)
  - here we push_select and push_back child>children (and self?) IF they QUALIFY. I used diffs==tween as a feature test, but that smoke-test is partial qualification, not 100% feature coverage. It CAN BE also diffs==matrix/cached, but in the echo chamber of qualified/anonymous traversal we want TARGETED CONTROL at the branch of the subloop. Tweens was SYMBOLIC that animations could be defined on child or ancestor beyond immediate parent (not to mention script?).
  - These are PROBABLY not a [data-idx] because that's not how it works when you terminate on atlas poster/native at depth. But we didn't gate out self/child, because that potentially has valuable information (prop/value, infection state)... we just don't really care about them. I had self/child gated out until a week ago when I simplified the waterfall, because they're just structural or (ideally) semantic. I mean if we're devising a good push_select and push_back, we want it general/enough and specific/enough.
- NOW IF we run css on children, it SHOULD be gated once per frame, even if we have some broad selector (we SHOULD cache the hits/props... which is child/push_back). So if we get in some ~"dependency loop" or ~"temporal dead zone" it shouldn't truly matter because we're running CSS so early to try to pre-prune. Bloom is a highly ambitious and very probable sentry or hypervisor with a little memory and a little spread... a "bloom". Now it gives a fast-track to css with rect.bloom and THEY run the bubble phase to traverse ancestors and accumulate css/transforms. It's kind of a quick button hook, or mild deflection... "phase".
- so i'm sorry i just used "tween" but i'm not ripping the whole css loop out 3x and reinserting it before, this is an opportunistic and prospective "BLOOM". It can run tween and matrix... and then css... or NONE. I think Bloom is a highly PROBABLE but definitely NO type of pass...?
- my confusion is why you removed rect_capt testing because IF we're in a self/child EARLY EARLY HIGH HIGH up in the parent container... we ARE testing KNOWN GRADED rects EARLY and POTENTIALLY PREEMPTING at the MOST VALUABLE TIME.... BUT PROBABLY we REALLY in ACTUAL USER FLOWS are MORE CONCERNED with a RECT which has NO CONCEPT of its children having animations playing because it TERMINATED by type or depth. We want that, to make a composite of a complex node, or sometimes it's more efficient to draw 100 nodes, and then you update a tiny sibling.

You got rid of the rect_capt (terminated parent) tween check entirely. I think we DO want or NEED to if/else the graded rect[data-idx] versus anonymous child nodes and push_back to parent? We can do more thorough test, and it will probably only help not hurt, since there are checks against duplicate css on frame. Thoughts?

## 08

This looks good! I can't wait to try it :)

- I'm wondering if tween should do a better check if it's actually ANIMATING. And pre/post can test the values if it actually CHANGED. Diffs can be misleading like that, like it's "feature support" if there IS a rect or IS a bounding box... but I think I shifted the emphasis on tweens to assuming diffs/tween IS ACTIVE (even more confusing, I use "tween" in the sense not only of animation keyframes but also transitions). :-) but you're doing the same thing with ad-hoc inline tests of animationName and :hover, etc... it just gets you a little further.

Let's see...

## 09

yeah, that's the overlap we need to test. I was a little liberal with my classes but it was down from the 300+ core. And btw, it actually feels noticable SLOWER in the past 2 rounds. I'm wondering if infecting with css is actually beneficial? That IS the point right? We infect... with FLAGS... and it propagates... and may be a "little" inaccurate, but there's no other way we COULD "run css 200x a second"... it's SO FAST! it skips the hard work... do we WANT to RUN CSS 1ce or do we WANT to RUN CSS 400x and have superior subsub qualitative diagnostic flags applied in a microsecond? I... I am cooperating but it is NOT as fast as it was some while back. Maybe "more accurate" but we can be inaccurate 2x as much but 10x faster?! So.

## 10

I applied the "append" :-/ It's those kind of semantics that become a trial-by-fire. All day we were hunting subsub/gate overclocking (because we changed step.sync to define gate), and the culprit was that "gate" wasn't "gate" -- so subsub didn't get rendered in the render gate. I know it becomes "difficult" when you're getting "help" to transition to a new namespace/taxonomy. You're sitting there assuming a gate is a "gate" because if it isn't... is a tick a tick? Is a matrix a matrix?

# 261223: Battery

## 01

- You're right, it shouldn't be an CSS3DObject and it's not, and it may be force-fed per-frame updates because it's a broad/dead bucket that originally I/O for CSS3D is rarely useful :-/ Yeah I originally made h2[mp-native] back when native implied "atlas always upate, not static" or "interactive use CSS3D, not standard" (before I realized CSS3D was more difficult in its own renderer for occlusion and homgeny)? Still that h2[mp-native] shouldn't break or waste queue but it isn't a "wrong data-idx" although perhaps unnecessary or weird. Everything can't be self-healing/defensive, if we're allowing to pick up on user-scripted events.
- We're downgrading some elements, and promoting round-robin style diffusion. Sync is NOT idempotent or 100% reproducible. I thought you were saying toSvg was a hard limit. In other words, the problem with this h2[mp-native] is, if we update it at 10,000hz we get no better outcome (which is why we should rely on fuse.flush/diffs/simhash observer) -- and in a COLLECTION of this QUEUE, a little thing competing for 10,000 updates CAN update faster AND degrade measured quality.

Options/Downsides:

- time slice: fine we need a balance ratio (TTime.st.pingpong>toSvg Stages), but we need more sufficient use case (than currently 4-8 parallel ~32x32 mips limited to 10hz and pretend we even want geometry updating at 240hz). There are similar agendas with better returns: !inFovea geometry should not update at full 60-240fps?!
- simhash: no unexpected behavior in attempt to boost performance metrics. With simhash, if the selector is "right", we cant just "make it less right" to skip some queue (the queue may even be instructing to RELEASE future work). Undoubtedly the MutationObserver selector needs work to refine/tighten/loosen but probably not per fps (I think that's in atlas>candidates ... which COULD drop a toSvg REQUEUE if it became duplicitious or !inFovea but NOT ~NEEDS_INVALIDATION). I 100% approve with throttling CSS_ANIM re-bakes, but (1) we already do and it's running pretty good (2) the root of the problem is h2[mp-native] was intended to draw every frame for top UX preference, yet in the loop we play gatekeeper and curate rules and collections: mip-quality (triggers another redraw), pingpong (defers provenance to flush.fuse)...
- WebWorker OSC: there is a new html-in-canvas API, and otherwise the current API is faily acceptable.
- CSSObject3D: no, this is just a vestigal misconception. It's fine for ~iFrame just to locate the offending Elements, but it's more or less a mis-tagged h2.

There will be some hard limits, but FIRST we want a THOROUGH queue reduction pipeline (diffs>taxonomy CSS* and DF*). This is in line with your comment on 2 loosen/throttle. See set.css and class Rect bitmasks to BLOOM!

## 02

Why h2 spins every frame:

- That is useful and valid. The h2[mp-native] WAS set as a forced-frame in the original template from 4 years ago (at the time to provide ANY update). Now, it should not be ignoring diff or ignored by simhash.
- This h2 DOES in FACT have animations -- the span animation steps between red/green/blue, and clicking it toggles the whole page's animations to paused. But [mp-native] or not, we don't want to force work or skip optimizations! It may also be a Node which terminates and can pick up tween-type diffs passively. Though I do not know the css API exists to distinguish an exact keyframe changed in rAF or a delay offset -- which is why it is a little broad/forced.
  3.1 I was confused by the "priority or" but I think I agree with the high-level contract
  3.2 Yes, assuming our discrete feature test/prop coverage is 100% and consistent. Considering we can't figure out the "un-sticky" from frame state, and this is a progressive deferred web app, I am 50/50 on that. Hopefully not a BIG change, and potentially a proving ground for the new ST* and CSS* Rect flags to BLOOM?
  3.3 Yes! Obviously geometry matrix updates are by default faster and less i/o demanding. I wonder if these may trigger texture updates of their own? Still, having an accurate hitbox IS a PRIORITY offscreen as (1) it is cheap and (2) possibly the primary property of any asset. BUT I noticed them ALL running at 100FPS and if anything else is suffering, it would take 5 minutes to put a pingpong or fuse.flush on it.

## 03

1. I don't know why we excluded native. It should either be (major=="other" && minor=="native") or it was just an erroneous byproduct of our ongoing discussion about being overly-cautious for new features to not disable current updates .
2. Yes, push*child SHOULD be divided into (1) detection and (2) updates. It detects every fuse.flush (1second, which may eventually reduce to 250ms) and updates on cadence with the parent/rect_capt. This could/should be gated by pingpong (or specifically ST*/CSS\_) since queue atlas>candidates lose all hierarchical priority. But we shouldn't hobble a push_back, and note the distinction that children (detected, active) are generally not THEMSELVES updated. If pinpong -- or anything -- could consistently and accurately flag differ tweens, that would be ideal.

Edits 2. This looks the same, except for (parens) and Boolean(). I assume it's a truthiness thing, and otherwise I thought there would be a flag from ST*/CSS* ... but that's fine, I approve of the intent! I see the second part makes sense assuming diffs is working (which is a central tenet...). 3. I am surprised you removed drain.actice, MAX_IN_FLIGHT and drain.queue 4. would this not be something like (rate && inPolar) || (TTime.st.pingpong && inFovea) || (TTime.st.fuse.flush && !inFovea) ? The update frequency steps down by viewport. And it's not just atlas, but other also!

## 04

inFovea, inCore, shouldXform... re-testing Rect.ST_FOVEA

I believe I just said, transforms shouldn't update geometry so much when it's OOB viewport. Now you're pre-testing macro like thresholds versus time BEFORE box which is generally where BLOOM is filtering updates. I guess that's related to what I said and technically you are trying to bypass the work. But you now how your own new little composition of flags and gates, (in addition to, in precedence of, to exclude) the main path. I don't know why i assumed we could just reduce the rate of geometry, to pingpong... fuse.flush...? We do that for atlas textures. We can update 10,000 geometry for ever 1 texture... but I thought there should be a notion of a quantifier. I know there's no point NOT updating if we already calculated the update... I guess that's why you're precluding and cordoning.

## 05

But shouldn't it be (rate && inFovea) || (rate && !inFovea && pingpong)

- (rate && inFovea) : viewport + bleed for full geometry updates
- (rate && !inFovea && pingpong) : outer region for zoomed-out / hitboxes (it could even be TTime.st.quality>0.75? pingpong : fuse.flush)

AFAIK everything is updating geometry always when there is an update (possibly within a prior). But at this point all we can do is REDUCE the updates OUTSIDE the VIEWPORT. You code appears to ENSURE that updates are IN the viewport (rate||inFovea)... either that's half the bigger picture (i.e. things will get dropped from updates entirely) or I am not understanding a "fovea" inversion? I'm confused because i see NOTHING about pingpong or fuse.flush -- I would expect to see (IF TYPE LESS IMPORTANT USE LOWER CADENCE)

Unlike atlas, where we are slashing textures ASAP, the boundary here seems to be the extended trim (the outer fovea... I know "fovea" is generally used to refer to the INNER region if you're an optometrist, but I think since we're trying to EXPAND this feature, "fovea" is being used to mean the blurred region and in fact even the outer part where you "foveate" in a 3d sense... it may be a little inverted...).

## 06

Yeah, that does the geometry :) Hopefull I don't regret or forget that later. It's nice because, as "cheap" as geometry is... it isn't always (my) boxes. So culling/timeslicing is actually the #1 win. Now there is a little "FOVEATED" discrepancy (INTENTIONAL) in the 3.5 zone, where texture updates are slashed, but geometry is updating at pingpong (which can be fps, above fps, or none?). BUT we DO want high-quality hitboxes in the extended fovea zone (and they're cheap), but we still want slow-poll textures (because they're expensive) instead of just color. SO if you look at a geometric output which parallels its posterized carbon-copy, the geometry moves more smoothly.

I'l be interested to see if the test proves anything. I guess I would have to run the same test, with inPolar and all identical.

# 261224 Taxonomy, RingCC

## 01

Please review files before i test. See below!!!!

1. Yeah our implementation of Bloom.ttl stopped at 1-frame stateless state. Bloom does a good greedy pre-pass, but it doesn't have spread/decay. It COULD according to the first draft, but FURTHER INFECTION seemed counter-productive in the speculative echo-chamber of DIRTY DIFFS... so maybe CC.RING can provide wall-clock guidance patterns in parallel. It's already BASED OFF the Bloom[CODE] but it has permanence, coalescing, and CODES its own weights. It's not a ring around everything that's just useless! It is a LITTLE ELASTIC and we NEED to SEE it USED on REAL DATA.

## 02

- Ensure this Bloom+CC is stable and standard! Since Bloom ttl only infects 1-frame, the elastic ring of the Cadence Cycle supports fuzzy probe via aligned mask. It is a simple but powerful surface for 2-factor topology vectors. The time measure and domain must maintain accuracy, recency, and scalar attachment!
- We should assess the elasticity. Why is a cheap array that can predict the future limit 8? Do we validate with ST_MATURE?
- where does this go, we need to assess the scaffolding: mod: {}

## 03

I want to change the ++/-- since it is not effective. I'm not sure where you got 6 per frame. Frame is meaningless. We need to look at wall clock. Let's go ahead and use the TTime.due instead of yours. We are going to simplify. You are right about the Uint8. but since it doesn't NEED all 256 values, we will use the first 128 for measure 1 and the second for measure 2. It will be like a swap table. One is always good one is always learning. and they can see each others data. ok? Unint8 is very small, but 255/2. Now you can "learn" into the bottom register as MATURE. the TOP can be a noise run, then a drift run, then a prediction run.

## 04

lets see 1/2. I know we could already gate !inPolar but i didn't want to throw gates everywhere when the architecture was changing and the time access was changing.
I think we already do gate everything. BUT an elastic ring may be BETTER than a fuse.flush... like a replacement or evolution. We just have to test it a lot.

I like that the swap-space has 3 learning patterns. Are there BETTER patterns to use? Can you IMPROVE the self-teaching formula from the log data? Often saying -6 or ++12 is a magic number. We did better with random test/learning., why not change the number to ++3 and then --8? It makes sense to perform a cheap little gradient descent until you converge better. We picked 3 training algorithms, i doubt they happened to be the 100% best and use perfect ranges.

I want to keep the elastic ring SUPER CLEAN. It can fit material or geometry.

can the array 0-255 take 4 layers of simultaneous data? preserve the top bit for the BEST CANDIDATE to ADVANCE. a sliding window in the elastic range.
Remember things are always a little late, but they are NEVER EARLY. even if you shift the range forward .125ms every minute you wouldn't be wrong. do you see how we jitter, and if ANYTHING MATTERS IT MATTERS? but if it doesn't we don't care?
reserve the top bit for key policy. make the elastic window a SENTINAL GUARD. IT IS THE FUSE.FLUSH PROVENANCE.

## 05

Should cc.Ring/Sentinel REPLACE fuse.flush eventually or be its orchestrator? I saw it identified Geometry well, but I did not see material. I saw the material waves for the tween easing in the original arrays. Have you looked at the arrays? I would be interested to see how the elastic rings conform to the waves. Is one ring 5s and another is 2.5s? aren't there 8 indexes, not 4 (like [^*7, 0, ^*7, 0])?

# 261225

## 01

Lexical Corpus:

- Taxonomy, Namespace, Mixin/Decorator, Role, CODE
  (API, shape, signature, footprint)
- Elastic ccRing (Cyclic Cadence) sentry, sentinel, hypervisor
- surface, structure, pattern
- stochastic, temporal, accumulate, latent, reproject, taps, weight, sample, cluster, bundle, neighbor, clamp, hash, ring
- infect, ttl, wave/sweep, energy, fuzz

## 02
