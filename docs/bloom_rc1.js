
// bloom: stateless per-wave mask + 4-way outcome
const BLOOM = Object.freeze({
    NONE: 0, // idle: no DOM/style delta
    GREEN: 1, // kept: shallow diff pushed
    RED: 2, // evicted: matrix or fuse invalidated shallow path
    BROWN: 3, // spread: child tween infected parent within budget

    F_WAVE: 1 << 0, // pre-qualified in rate
    F_PUSH: 1 << 1, // child -> parent infection
    F_XFORM: 1 << 2, // matrix/bound changed
    F_CSS: 1 << 3, // set.css already ran this frame

    SKIP_XFORM: Symbol("bloom.skipXform"),

    make: () => ({ mask: 0, code: 0, ttl: 0 }),

    // decay: stateless reset at rate entry; ttl > 0 survives 1 interlace skip
    decay(rect, fuseOpen) {
        const b = rect.bloom && typeof rect.bloom === "object" ? rect.bloom : (rect.bloom = BLOOM.make());
        if (fuseOpen || b.ttl <= 0) {
            b.mask = 0;
            b.code = BLOOM.NONE;
            b.ttl = 0;
        } else {
            b.mask &= ~(BLOOM.F_WAVE | BLOOM.F_CSS);
            b.ttl--;
        }
        return b;
    },

    // infect: child -> parent; brown only while energy holds
    infect(parent, energyOk) {
        const b = parent.bloom && typeof parent.bloom === "object" ? parent.bloom : (parent.bloom = BLOOM.make());
        b.mask |= BLOOM.F_PUSH;
        b.ttl = energyOk ? 1 : 0;
        b.code = energyOk ? BLOOM.BROWN : BLOOM.RED;
    },

    // classify: post-css; matrix wins -> evict shallow
    classify(rect, optBloom) {
        const b = rect.bloom && typeof rect.bloom === "object" ? rect.bloom : (rect.bloom = BLOOM.make());
        b.mask |= BLOOM.F_CSS;
        if (!optBloom) {
            b.code = BLOOM.NONE;
            return b;
        }
        const hasDiff = rect.ux.u.size > 0;
        const hasMatrix = rect.ux.u.has("matrix");
        if (hasMatrix) b.mask |= BLOOM.F_XFORM;

        if (!hasDiff && !(b.mask & BLOOM.F_PUSH)) {
            b.code = BLOOM.NONE;
        } else if (hasMatrix) {
            b.code = BLOOM.RED; // evicted: full transform required
        } else if (b.mask & BLOOM.F_PUSH && b.code === BLOOM.BROWN) {
            b.code = BLOOM.BROWN; // keep spread tag for frame paint
        } else {
            b.code = BLOOM.GREEN; // pushed: shallow material/atlas path
        }
        return b;
    },

    // gate: independent skips for set.box
    gate(rect, frame, optBloom, hasScroll = false) {
        const b = rect.bloom;
        if (!optBloom || !b || typeof b !== "object") {
            return { skipCss: false, skipXform: false };
        }
        const sameFrame = rect.frame === frame;
        const settledThisFrame = sameFrame && (b.mask & BLOOM.F_CSS) !== 0;
        const shallow = (b.mask & BLOOM.F_WAVE) !== 0 && (b.mask & BLOOM.F_XFORM) === 0;
        const hasObj = rect.major === "atlas" || Boolean(rect.obj);

        const skipCss = settledThisFrame;
        const skipXform = settledThisFrame && shallow && !hasScroll && hasObj && rect.frame >= 0 && b.code !== BLOOM.RED;
        return { skipCss, skipXform };
    },

    swatch(code) {
        if (code === BLOOM.GREEN) return "green";
        if (code === BLOOM.RED) return "red";
        if (code === BLOOM.BROWN) return "saddlebrown";
        return null;
    },
});

//
// set.box
//

    // bloom: diagnose lossy frames (isolate css/transform)
    // gate: css and transform decouple; no silent matrix drop
    const hasScroll = Boolean(opts.scroll || mpvar.grade.major.queue.has("scroll"));
    const { skipCss, skipXform } = BLOOM.gate(rect, opts.frame, opt.bloom, hasScroll);
    // Accumulate Transforms: frame differ
    if (!skipCss) mpos.set.css(rect, opts.frame);


    //
    // Matrix Frame Update
    // skipXform: shallow + initialized + non-evicted
    if (skipXform) return BLOOM.SKIP_XFORM;


//
// set.css
//

    // bloom: classify post-differ outcome (GREEN / RED / BROWN / NONE)
    BLOOM.classify(rect, Boolean(bloom && opt.bloom));

//
// step.rate
//

    // Phase: cascade (of events/effects) will push_back (from capture/bubble)
    const b = BLOOM.decay(rect, !time.st.flush.fuse);

    let { ux } = rect;
    dirtyIn = dirtyBroad || !!(ux.u.has("phase") || rect.frame === -1); // local
    dirtyIn ||= !!(rect.el === grade.capture.hover || rect.el === grade.capture.focus); // critical
    //dirtyBroad ||= !!(rect.major === "other") // foreign

    //step.queue.has("delay") || step.queue.has("scroll")
    if (!dirtyIn) {
        // early-exit redundant keyframes: reduce queue, boost fps!!1
        rect.frame = step.frame;
        continue;
    }

    //
    // Phase refresh: get properties early, which overlap atlas/transforms
    // being specific (not pedantic) to provide valuable relationships
    // which pruning (i.e. pingpong) may destroy (artifacts)
    const wasPolar = rect.inPolar + 0.5 >= grade.inPolar;
    mpos.set.inPolar(rect); // visibility is central
    inPolar = rect.inPolar + 0.5 >= grade.inPolar; // +0.5 bleed, also preloads assets
    if (dirtyIn || inPolar) {
        b.mask |= BLOOM.F_WAVE;
        mpos.set.css(rect, step.frame, true);
    }
    if (!wasPolar && inPolar) ux.o++;
    dirtyOut = ux.o || ux.u.size; // || time.st.pingpong

    //console.log(dirtyBroad, dirtyOut, !time.st.flush.fuse);

    // Enqueue, iterate children (phase capture)
    if (dirtyIn || dirtyOut || inPolar) {
        // Enqueue for Atlas/Transforms
        step.queue.add(idx);
        if (rect.el.tagName === "BODY") continue;
    } else {
        continue;
    }


        // anonymous child =>

        const push_back = grade.rects.get(node_capt.push_back);
        const energyOk = time.quality > 0.33 && Boolean(time.st.flush.fuse);
        push_back.ux.u.add("phase");
        BLOOM.infect(push_back, energyOk);
        break;


//
// transforms
//

        if (rate || inPolar) {
            // oob: boxes still MOVE beyond visible viewport (inPolar)... but EFFECTS degrade!
            box = mpos.set.box(rect, { frame: frame, i: count });
            if (box && box !== BLOOM.SKIP_XFORM) {
                instanced.setMatrixAt(count, box.matrix);
                newBox = true;
            }
        }

        // bloom: 4-way visual audit (green=kept, red=evicted, brown=spread, white=settled)
        if (opt.bloom) {
            const code = typeof rect.bloom === "object" ? rect.bloom.code : BLOOM.NONE;
            const hex = BLOOM.swatch(code);
            instanced.getColorAt(count, swatch.old);
            if (hex) {
                swatch.old.setStyle(hex);
                instanced.setColorAt(count, swatch.old);
                newRGB = true;
            } else if (swatch.old.r !== 1 || swatch.old.g !== 1 || swatch.old.b !== 1) {
                swatch.old.setRGB(1, 1, 1);
                instanced.setColorAt(count, swatch.old);
                newRGB = true;
            }
            // CRITICAL FOR REVEALING BLOOM COLORS:
            if (newRGB && instanced.instanceColor) {
                instanced.instanceColor.needsUpdate = true;
            }
        }


//
// mpRect
//


/**
* Records state type of graded element
*/
class mpRect {

    bloom = BLOOM.make();
