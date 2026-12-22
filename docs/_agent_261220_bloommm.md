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

## 26
