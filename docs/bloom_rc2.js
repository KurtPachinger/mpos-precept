class mpBloom {
    static NONE = 0;
    static GREEN = 1; // paint-only: kept
    static RED = 2;   // geometry: evicted
    static BROWN = 3; // child-pushed: bounded by ttl

    #state = new WeakMap(); // rect -> { wave, css, push, xform, code, ttl }
    counts =;

    beginFrame() {
        this.counts.fill(0);
    }

    #slot(rect) {
    let s = this.#state.get(rect);
    if (!s) this.#state.set(rect, (s = { wave: false, css: false, push: false, xform: false, code: 0, ttl: 0 }));
    return s;
    }

    // hook 1: step.rate entry
    enter(rect, fuseOpen) {
        const s = this.#slot(rect);
        if (fuseOpen || s.ttl <= 0) {
            s.push = false;
            s.code = mpBloom.NONE;
            s.ttl = 0;
        } else {
            s.ttl--;
        }
        s.wave = true;
        s.css = false;
        s.xform = false;
    }

    // hook 2: smokeTerm child -> parent
    push(parent, ttl) {
        const s = this.#slot(parent);
        s.push = true;
        s.ttl = Math.max(s.ttl, ttl);
        s.code = ttl > 0 ? mpBloom.BROWN : mpBloom.RED;
    }

    // hook 3: set.css exit
    settle(rect) {
        const s = this.#slot(rect);
        s.css = true;
        s.xform = rect.ux.u.has("matrix");

        if (!rect.ux.u.size && !s.push) s.code = mpBloom.NONE;
        else if (s.xform) { s.code = mpBloom.RED; s.ttl = 0; }
        else if (s.push && s.ttl > 0) s.code = mpBloom.BROWN;
        else s.code = mpBloom.GREEN;

        this.counts[s.code]++;
        return s.code;
    }

    // hook 4: set.box query
    plan(rect, sameFrame) {
        const s = this.#state.get(rect);
        if (!s) return { skipCss: false, skipXform: false, code: mpBloom.NONE };
        const hasTarget = rect.major === "atlas" || Boolean(rect.obj);
        return {
            skipCss: sameFrame && s.css,
            skipXform: s.wave && !s.xform && hasTarget && rect.frame >= 0 && s.code !== mpBloom.RED,
            code: s.code,
        };
    }
}
