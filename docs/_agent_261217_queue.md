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

...in response to:

3. Why shared Pools & Decode Storm Happened:
   • In simhashKey, checking rect.ux.u.has("tween")

## 05

That's why I asked you the other day to audit/refactor diffs. But we did not have established this context of mutual understanding. So you focused on some minor technical attribute patterns. But the architectural benefit is actually beyond "playstate=paused". So, you caught one of my (more accurate) attempts to dis/qualify a state... which is further complicated by the SIGNIFICANCE of a state. For example, we can prioritize pure PointerEvents:hover as phase because the ux PREEMPTS others. We can probably pingpong a tween, which would be picked up by phase if it was still critical.

## 06

Yes, we are professing to be an expert of process and precision. And gambling with the future to ensure it!

## 07

Right, which leads us back to "how or why" is this Symbol "what" it is... and "where" is it useful, and with which other combination(s)? Centrifugal force, for example (or rotational symmetry) is important for a rocket or tokomak. That fundamental principle may open 100 other doorways with 1 key.

## 08

BLOOM bitmasks are a superior domain. I never liked wasPolar or the sniffing that goes on in rate's head. It feels like functionally we're struggling for more too hard -- oh here are 8 more booleans on the Rect to solve pre/post differ state... like css where we just came from and are about to go?!

## 09

yes, and the ability to invalidate bits like ~10110 -> 01001 will prove fundamental to sound progress.
