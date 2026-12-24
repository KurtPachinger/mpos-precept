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

# 04

inFovea, inCore, shouldXform... re-testing Rect.ST_FOVEA

I believe I just said, transforms shouldn't update geometry so much when it's OOB viewport. Now you're pre-testing macro like thresholds versus time BEFORE box which is generally where BLOOM is filtering updates. I guess that's related to what I said and technically you are trying to bypass the work. But you now how your own new little composition of flags and gates, (in addition to, in precedence of, to exclude) the main path. I don't know why i assumed we could just reduce the rate of geometry, to pingpong... fuse.flush...? We do that for atlas textures. We can update 10,000 geometry for ever 1 texture... but I thought there should be a notion of a quantifier. I know there's no point NOT updating if we already calculated the update... I guess that's why you're precluding and cordoning.

# 05

But shouldn't it be (rate && inFovea) || (rate && !inFovea && pingpong)

- (rate && inFovea) : viewport + bleed for full geometry updates
- (rate && !inFovea && pingpong) : outer region for zoomed-out / hitboxes (it could even be TTime.st.quality>0.75? pingpong : fuse.flush)

AFAIK everything is updating geometry always when there is an update (possibly within a prior). But at this point all we can do is REDUCE the updates OUTSIDE the VIEWPORT. You code appears to ENSURE that updates are IN the viewport (rate||inFovea)... either that's half the bigger picture (i.e. things will get dropped from updates entirely) or I am not understanding a "fovea" inversion? I'm confused because i see NOTHING about pingpong or fuse.flush -- I would expect to see (IF TYPE LESS IMPORTANT USE LOWER CADENCE)

Unlike atlas, where we are slashing textures ASAP, the boundary here seems to be the extended trim (the outer fovea... I know "fovea" is generally used to refer to the INNER region if you're an optometrist, but I think since we're trying to EXPAND this feature, "fovea" is being used to mean the blurred region and in fact even the outer part where you "foveate" in a 3d sense... it may be a little inverted...).

# 06

Yeah, that does the geometry :) Hopefull I don't regret or forget that later. It's nice because, as "cheap" as geometry is... it isn't always (my) boxes. So culling/timeslicing is actually the #1 win. Now there is a little "FOVEATED" discrepancy (INTENTIONAL) in the 3.5 zone, where texture updates are slashed, but geometry is updating at pingpong (which can be fps, above fps, or none?). BUT we DO want high-quality hitboxes in the extended fovea zone (and they're cheap), but we still want slow-poll textures (because they're expensive) instead of just color. SO if you look at a geometric output which parallels its posterized carbon-copy, the geometry moves more smoothly.

I'l be interested to see if the test proves anything. I guess I would have to run the same test, with inPolar and all identical.

# 07
