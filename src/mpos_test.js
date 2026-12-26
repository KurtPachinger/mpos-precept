//
/**
 *
 * CHUNK #1 of 11 — mpos_test.js
 *
 */
//

import * as THREE from "three/webgpu";
import { Mod, UX, Props, Rect, Assets, TTime, Taxonomy, Bloom, Utils } from "./mpos.js";

const KEYS = ["sync", "rate", "css", "atlas", "transforms", "box", "render"];

function mulberry32(seed = 100) {
  let a = (seed + 1) >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatEstStamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value || "";
  return `${get("year")}${get("month")}${get("day")}_${get("hour")}${get("minute")}${get("timeZoneName")}`;
}
//
/**
 *
 * CHUNK #2 of 11 — mpos_test.js
 *
 */
//

const mkStats = () => {
  const z = () => Object.fromEntries(KEYS.map((k) => [k, 0]));
  const inst = Props.grade?.atlas?.instanced;
  const uv = Props.grade?.atlas?.uvOffset;
  const tex = Assets.mat_shader?.userData?.nodeAtlas?.value;
  return {
    t0: performance.now(),
    firstMs: null,
    allMs: null,
    calls: z(),
    ms: z(),
    max: z(),
    o16: z(),
    clk: { gate: 0, pp: 0, sub: 0, fuse: 0, qMin: 1, qSum: 0, qN: 0 },
    atl: {
      tot: 0,
      key: 0,
      alloc: 0,
      paint: 0,
      dirty: 0,
      rev: 0,
      trim: 0,
      bleed: 0,
      lod: new Array(3).fill(0),
      mips: { "+0.25": 0, "+0.50": 0, "+1.00": 0, "+2.00": 0 },
      shared: "0 pools / 0 saved",
      up: 0,
      vTex: tex?.version || 0,
      decodes: 0,
      decodeMs: 0,
      decodeMaxMs: 0,
      svgDispatches: 0,
      simhashHits: 0,
    },
    gpu: {
      boxUp: 0,
      rgbUp: 0,
      uvUp: 0,
      vBox: inst?.instanceMatrix?.version || 0,
      vRgb: inst?.instanceColor?.version || 0,
      vUv: uv?.version || 0,
      ranges: [0, 0, 0],
    },
    bloom: new Array(4).fill(0),
    tax: {
      canon: 0,
      mature: 0,
      cyclic: 0,
      cadence: 0,
      box90: 0,
      pureScroll: 0,
      rings: new Map(),
    },
    dirtyT0: new Map(),
    hotspots: new Map(),
    trace: [],
    perf: {
      areaSum: 0,
      areaSamples: 0,
      reposCount: 0,
      fastFrames: 0,
      totalFrames: 0,
      prevPos: new Map(),
    },
  };
};

let st = mkStats();
let orig = {};
let origFocus = null;
let hookedRenderer = null;
let origToSvg = null;
let origDesc = null;
//
/**
 *
 * CHUNK #3 of 11 — mpos_test.js
 *
 */
//

function pushTrace(tag, detail = "") {
  const dt = +(performance.now() - st.t0).toFixed(1);
  st.trace.push({ tMs: dt, tag, detail });
}

function hookToSvg(grade = Props.grade) {
  const renderer = grade?.atlas?.renderer;
  if (!renderer || renderer === hookedRenderer || typeof renderer.toSvg !== "function") return;
  restoreToSvg();

  origToSvg = renderer.toSvg.bind(renderer);
  const wrapped = Object.assign(Object.create(Object.getPrototypeOf(renderer)), renderer, {
    toSvg(el, opts) {
      st.atl.svgDispatches++;
      const idx = el?.dataset?.idx ?? "?";
      const rect = grade?.rects?.get(idx);
      const key = `${idx}:${el?.tagName || "?"}(${rect?.minor || "?"})`;
      st.hotspots.set(key, (st.hotspots.get(key) || 0) + 1);
      return origToSvg(el, opts);
    },
  });

  hookedRenderer = wrapped;
  origDesc = renderer;
  grade.atlas.renderer = wrapped;
}

function restoreToSvg() {
  if (Props.grade?.atlas && hookedRenderer && Props.grade.atlas.renderer === hookedRenderer && origDesc) {
    Props.grade.atlas.renderer = origDesc;
  }
  hookedRenderer = null;
  origToSvg = null;
  origDesc = null;
}
//
/**
 *
 * CHUNK #4 of 11 — mpos_test.js
 *
 */
//

function sample(elap, k) {
  const g = Props.grade;
  const t = TTime;
  if (!t) return;
  if (k === "sync") {
    if (t.st.gate) st.clk.gate++;
    if (t.st.pingpong) st.clk.pp++;
    if (t.st.subsub) st.clk.sub++;
    if (t.st.fuse.flush === 0) st.clk.fuse++;
    st.clk.qMin = Math.min(st.clk.qMin, t.quality);
    st.clk.qSum += t.quality;
    st.clk.qN++;
  }
  if (!g?.rects) return;
  hookToSvg(g);

  if (k === "transforms" && g.atlas?.instanced) {
    const inst = g.atlas.instanced;
    const uv = g.atlas.uvOffset;
    const gp = st.gpu;
    const vb = inst.instanceMatrix?.version || 0;
    const vr = inst.instanceColor?.version || 0;
    const vu = uv?.version || 0;
    if (vb !== gp.vBox) {
      gp.boxUp++;
      gp.vBox = vb;
      gp.ranges[0] = inst.instanceMatrix.updateRanges[0]?.count ?? inst.count * 16;
    }
    if (vr !== gp.vRgb) {
      gp.rgbUp++;
      gp.vRgb = vr;
      gp.ranges[1] = inst.instanceColor.updateRanges[0]?.count ?? inst.count * 3;
    }
    if (vu !== gp.vUv) {
      gp.uvUp++;
      gp.vUv = vu;
      gp.ranges[2] = uv.updateRanges[0]?.count ?? inst.count * 3;
    }
  }

  const vt = Assets.mat_shader?.userData?.nodeAtlas?.value?.version || 0;
  if (vt !== st.atl.vTex) {
    st.atl.up += Math.max(1, vt - st.atl.vTex);
    st.atl.vTex = vt;
  }
  //
  /**
   *
   * CHUNK #5 of 11 — mpos_test.js
   *
   */
  //

  const now = performance.now();
  let key = 0,
    alloc = 0,
    paint = 0,
    dirty = 0,
    rev = 0,
    trim = 0,
    bleed = 0;
  const lod = new Array(3).fill(0);
  const mips = { "+0.25": 0, "+0.50": 0, "+1.00": 0, "+2.00": 0 };
  const bl = new Array(4).fill(0);

  let tot = 0;
  for (const r of g.rects.values()) {
    if (!r) continue;
    if (r.state & Rect.ST_REVOKED) {
      rev++;
      st.dirtyT0.delete(r.idx);
      continue;
    }
    if (r.css?.simhash || r.diffs?.simhash) st.atl.simhashHits++;
    if (r.state & Rect.ST_KEYED) key++;
    if (r.major === "atlas") {
      if (r.uv?.mip) tot++;
      const isDirty = Boolean(r.state & Rect.ST_DIRTY);
      const isPainted = Boolean(r.state & Rect.ST_PAINTED);
      if (isDirty && !st.dirtyT0.has(r.idx)) {
        st.dirtyT0.set(r.idx, now);
      } else if (!isDirty && st.dirtyT0.has(r.idx)) {
        const dt = now - st.dirtyT0.get(r.idx);
        st.dirtyT0.delete(r.idx);
        if (isPainted) {
          st.atl.decodes++;
          st.atl.decodeMs += dt;
          if (dt > st.atl.decodeMaxMs) st.atl.decodeMaxMs = dt;
        }
      }
      if (r.state & Rect.ST_CELL) alloc++;
      if (isPainted) paint++;
      if (isDirty) dirty++;
      if (r.inPolar >= g.inPolar) trim++;
      else if (r.inPolar + 0.5 >= g.inPolar) bleed++;
      if (r.lod >= 0 && r.lod <= 2) lod[r.lod]++;
      if (r.uv?.mip in mips) mips[r.uv.mip]++;

      if (r.state & Rect.ST_FOVEA) {
        const w = r.bound?.box?.width || 0;
        const h = r.bound?.box?.height || 0;
        st.perf.areaSum += w * h;
        st.perf.areaSamples++;

        const prev = st.perf.prevPos.get(r.idx);
        const cx = (r.bound?.left || 0) + w * 0.5;
        const cy = (r.bound?.top || 0) + h * 0.5;
        if (prev && (Math.abs(prev.cx - cx) > 0.5 || Math.abs(prev.cy - cy) > 0.5)) {
          st.perf.reposCount++;
        }
        st.perf.prevPos.set(r.idx, { cx, cy });
      }
    }
    if (typeof r.bloom?.code === "number") bl[r.bloom.code] = (bl[r.bloom.code] || 0) + 1;
    if (k === "rate" && r.css) {
      const d = r.css.diff;
      if (d & Rect.DF_CANONICAL_MIX) st.tax.canon++;
      if (d & Rect.DF_MATURE) st.tax.mature++;
      if (d & Rect.DF_CYCLIC) st.tax.cyclic++;
      if (d & Rect.DF_CADENCE) st.tax.cadence++;
      if (d & Rect.DF_BOX90) st.tax.box90++;
      if (d & Rect.DF_PURE_SCROLL) st.tax.pureScroll++;

      const h = Taxonomy.history?.get(r);
      if (h) {
        const snap = (ring, shift) => {
          if (!ring) return null;
          let peak = 0,
            sum = 0,
            sentinels = 0;
          const cells = new Array(ring.length);
          for (let i = 0; i < ring.length; i++) {
            const raw = ring[i];
            const e = raw & 0x07;
            const flag = (raw & 0x80 ? "^" : "") + (raw & 0x40 ? "*" : "") + (raw & 0x20 ? "~" : "");
            if (e > peak) peak = e;
            sum += raw;
            if (raw & 0x40) sentinels++;
            cells[i] = `${flag}${e}`;
          }
          if (peak < 3) return null;
          return { text: `[${cells.join(",")}] ${ring.length << shift}ms (s=${sentinels})`, energy: sum };
        };
        const gx = snap(h.xform, h.shiftX);
        const ga = snap(h.atlas, h.shiftR);
        if (gx || ga) {
          const target = `${r.idx}:${r.el?.tagName || "?"}(${r.minor || "?"})`;
          const sigKey = `${gx?.text || "-"}|${ga?.text || "-"}`;
          const prev = st.tax.rings.get(sigKey);
          const energy = (gx?.energy || 0) + (ga?.energy || 0);
          if (!prev) {
            const qHex = ((Taxonomy.quantize(h.xform) ^ Taxonomy.quantize(h.atlas)) >>> 0).toString(16).padStart(8, "0");
            st.tax.rings.set(sigKey, { target, sigKey, gx: gx?.text || "-", ga: ga?.text || "-", qHex, energy, seen: 1, peers: 1 });
          } else {
            prev.seen++;
            if (energy > prev.energy) {
              prev.energy = energy;
              prev.gx = gx?.text || "-";
              prev.ga = ga?.text || "-";
            }
          }
        }
      }
    }
  }

  let pools = 0,
    saved = 0;
  if (g.atlas?.shared) {
    for (const entry of g.atlas.shared.values()) {
      if (entry.refs > 1) {
        pools++;
        saved += entry.refs - 1;
      }
    }
  }

  st.atl = { ...st.atl, tot, key, alloc, paint, dirty, rev, trim, bleed, lod, mips, shared: `${pools} pools / ${saved} saved` };
  if (k === "rate") for (let i = 0; i < 4; i++) st.bloom[i] += bl[i];
  if (paint > 0 && st.firstMs === null) {
    st.firstMs = elap;
    pushTrace("firstPaint", `paint=${paint}/${tot}`);
  }
  if (tot > 0 && paint + dirty >= tot && paint > 0 && st.allMs === null) {
    st.allMs = elap;
    pushTrace("allPainted", `paint=${paint} dirty=${dirty} tot=${tot}`);
  }
}

function wrap(obj, k) {
  orig[k] = obj[k];
  const fn = function (...a) {
    const s = performance.now();
    const res = orig[k].apply(this, a);
    const now = performance.now();
    const dt = now - s;
    st.calls[k]++;
    st.ms[k] += dt;
    if (dt > st.max[k]) st.max[k] = dt;
    if (dt > 16.67) st.o16[k]++;
    if (k === "sync") {
      st.perf.totalFrames++;
      if (dt < 16.67) st.perf.fastFrames++;
    }
    if (["sync", "rate", "atlas", "transforms"].includes(k)) sample(+(now - st.t0).toFixed(1), k);
    return res;
  };

  obj[k] = Object.assign(fn, orig[k]);
}
//
/**
 *
 * CHUNK #6 of 11 — mpos_test.js
 *
 */
//

const RATE_PRESETS = {
  hz30: { label: "30hz cold reload", delay: 33.3333, reload: true },
  hz60: { label: "60hz baseline", delay: 16.6667, reload: false },
  hz240: { label: "240hz stress", delay: 4.1667, reload: false },
};

const doTest = {
  active: false,
  guiFolder: null,
  reports: [],
  chaosTimer: null,
  floodTimer: null,
  ui: {
    all: true,
    hz30: true,
    hz60: true,
    hz240: true,
    flood: true,
    loaders: true,
    durationMs: 10000,
    chaos: false,
    seed: 100,
    run: () => doTest.execute(),
    getLog: () => doTest.getLog(),
  },
  get stats() {
    return st;
  },
  bumpTexUpload() {
    st.atl.up++;
  },
  setBlurProof(on) {
    if (on && !origFocus) {
      origFocus = document.hasFocus.bind(document);
      document.hasFocus = () => true;
      if (TTime) TTime.slow = false;
      Props.renderer?.setPixelRatio?.(1);
    } else if (!on && origFocus) {
      document.hasFocus = origFocus;
      origFocus = null;
    }
  },
  setShield(text) {
    if (!text) {
      document.getElementById("mp-test-shield")?.remove();
      return;
    }
    let shield = document.getElementById("mp-test-shield");
    if (!shield) {
      shield = document.createElement("div");
      shield.id = "mp-test-shield";
      shield.className = "mp-block";
      shield.style.cssText = "position:fixed;inset:0;z-index:99998;background:rgba(0,0,0,0.25);pointer-events:auto;";
      const hud = document.createElement("div");
      hud.id = "mp-test-hud";
      hud.className = "mp-block";
      hud.style.cssText = "position:fixed;bottom:0.75em;left:0.75em;padding:0.45em 0.75em;font:11px monospace;color:#e2e8f0;background:rgba(15,23,42,0.9);border:1px solid rgba(148,163,184,0.45);border-radius:0.35em;pointer-events:none;";
      shield.appendChild(hud);
      document.body.appendChild(shield);
    }
    const hud = shield.querySelector("#mp-test-hud");
    if (hud) hud.textContent = text;
  },
  //
  /**
   *
   * CHUNK #7 of 11 — mpos_test.js
   *
   */
  //

  dueMs(key, spanMs) {
    return new Promise((resolve) => {
      if (!Props.opt.delay && Props.grade) {
        UX.reflow({ type: "delay", value: 16.67 });
      }
      let settled = false;
      const done = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(guard);
        delete TTime.st.fuse[key];
        pushTrace("due", `${key} status=${payload.status} jitter=+${payload.ms.toFixed(1)}ms`);
        resolve(payload);
      };
      const guard = setTimeout(() => done({ status: "fallback", ms: 0 }), spanMs + 1000);
      TTime.due(key, spanMs, {
        maxMs: Math.max(TTime.MAX_FUSE_MS, spanMs + 1000),
        fn: done,
      });
    });
  },
  clearTestFuses() {
    for (const k of Object.keys(TTime.st.fuse)) {
      if (k.startsWith("test_")) delete TTime.st.fuse[k];
    }
  },
  getTemplates() {
    const ctrl = Props.gui?.controllersRecursive?.().find((c) => c.property === "request");
    const opts = ctrl?._values || (Array.isArray(ctrl?.options) ? ctrl.options : Object.values(ctrl?.options || {}));
    return opts?.length ? opts : [Props.opt.request];
  },
  revokeElementTree(container) {
    if (!container) return;
    if (Props.grade) {
      const nodes = container.matches?.("[data-idx]") ? [container, ...container.querySelectorAll("[data-idx]")] : container.querySelectorAll("[data-idx]");
      nodes.forEach((el) => {
        const rect = Props.grade.rects.get(el.dataset.idx);
        if (rect) {
          rect.state |= Rect.ST_REVOKED;
          Props.grade.major.revoke.add(rect.idx);
        }
      });
      if (Props.grade.major.revoke.size) {
        Utils.end(Props.grade, "revoke");
      }
    }
    container.remove();
  },
  syncAppended(container) {
    const grade = Props.grade;
    if (!grade || !container) return;
    const ids = new Set();
    const nodes = container.matches?.("[data-idx]") ? [container, ...container.querySelectorAll("[data-idx]")] : container.querySelectorAll("[data-idx]");
    nodes.forEach((el) => {
      const idx = el.dataset.idx;
      const r = grade.rects.get(idx);
      if (r) {
        r.frame = -1;
        r.inPolar = 4;
        r.state |= Rect.ST_FOVEA;
        ids.add(idx);
      }
    });
    if (!ids.size) return;
    grade.mmFull(true);
    const step = { frame: ++grade.frame, queue: ids, sync: 0, quality: TTime.quality, basePaint: true, reflow: true };
    Mod.step.rate(grade, step);
    Mod.step.atlas(grade, step);
    Mod.step.transforms(grade, step, false);
  },
  cleanupFlood() {
    if (this.floodTimer) {
      clearInterval(this.floodTimer);
      this.floodTimer = null;
    }
    this.revokeElementTree(document.getElementById("mp-flood-host"));
  },
  cleanupLoaders() {
    const bucket = Props.cache.get("onAfterLoad");
    if (bucket) delete bucket.testLoaderStress;
    this.revokeElementTree(document.getElementById("mp-loader-host"));
  },
  cleanupOverlays() {
    this.cleanupFlood();
    this.cleanupLoaders();
  },
  //
  /**
   *
   * CHUNK #8 of 11 — mpos_test.js
   *
   */
  //

  invariants() {
    const grade = Props.grade;
    const results = [];
    const check = (cond, name) => {
      results.push({ pass: Boolean(cond), name });
      if (!cond) console.error("[FAIL]", name);
      else console.log("[PASS]", name);
    };

    if (!grade) {
      check(false, "Props.grade is initialized");
      return results;
    }

    const sampleRect = [...grade.rects.values()].find((r) => r.major === "atlas" && (r.state & Rect.ST_FOVEA) !== 0);
    if (sampleRect) {
      const snap = { frame: sampleRect.frame, diff: sampleRect.css.diff, bloom: { ...sampleRect.bloom } };
      sampleRect.css.diff = 0;
      sampleRect.frame = 10;
      sampleRect.bloom = { mask: Bloom.F_WAVE | Bloom.F_CSS, code: Bloom.GREEN, ttl: 1 };
      const g1 = Bloom.gate(sampleRect, 10, false);
      check(g1.skipCss === true && g1.skipXform === true, "Bloom.gate skips CSS & Xform on shallow GREEN wave");

      sampleRect.css.diff |= Rect.DF_XFORM;
      sampleRect.bloom.code = Bloom.RED;
      const g2 = Bloom.gate(sampleRect, 10, false);
      check(g2.skipXform === false, "Bloom.gate forces Xform when F_XFORM / RED is set");

      sampleRect.frame = snap.frame;
      sampleRect.css.diff = snap.diff;
      sampleRect.bloom = snap.bloom;
    }

    const animRect = [...grade.rects.values()].find((r) => r.major === "atlas" && r.el);
    if (animRect) {
      const prevAnim = animRect.el.style.animation;
      animRect.el.style.animation = "spin 1s linear infinite";
      animRect.css.style = window.getComputedStyle(animRect.el);
      Mod.set.css(animRect, ++grade.frame, false);
      check((animRect.css.flags & Rect.CSS_ANIM) !== 0, "Mod.set.css sets Rect.CSS_ANIM on running animation");
      animRect.el.style.animation = prevAnim;
      animRect.css.style = { none: true };
      animRect.css.flags &= ~Rect.CSS_ANIM;
      animRect.css.diff = 0;
    }

    if (animRect) {
      const prevState = animRect.state;
      const majorBefore = grade.major.queue.size;
      animRect.state |= Rect.ST_DIRTY | Rect.ST_PAINTED;
      animRect.css.diff |= Rect.DF_TWEEN;
      Mod.step.atlas(grade, { frame: ++grade.frame, queue: new Set([animRect.idx]), sync: 1 });
      check((animRect.state & Rect.ST_REQUEUE) !== 0, "ST_DIRTY rect transitions to ST_REQUEUE");
      check(grade.major.queue.size === majorBefore, "ST_REQUEUE does not pollute major.queue (avoids mmFull)");
      animRect.state = prevState;
      animRect.css.diff = 0;
      grade.atlas.drain?.queue?.delete(animRect.idx);
    }

    check(grade.capture.hover instanceof Set || grade.capture.hover === undefined, "grade.capture tracks multi-ancestor Set for :hover phase");

    const tNow = performance.now();
    TTime.due("test_inv_fuse", 50, { now: tNow });

    // 1. Byte-aligned Rect.css.diff masks have zero lane overlap
    const laneOverlap = (Rect.DF_RASTER & Rect.DF_XFORM) !== Rect.DF_SIZE || (Rect.DF_RASTER & Rect.DF_TAX) !== 0 || (Rect.DF_XFORM & Rect.DF_TAX) !== 0;
    check(!laneOverlap, "Rect.css.diff byte lanes (RASTER | XFORM | TAX) are cleanly partitioned");

    // 2. Taxonomy.is("scroll", { pure: true }) vs impure scroll
    if (sampleRect) {
      const prevDiff = sampleRect.css.diff;
      sampleRect.css.diff = Rect.DF_SCROLL;
      const pureOk = Taxonomy.is(sampleRect, "scroll", { pure: true });
      sampleRect.css.diff = Rect.DF_SCROLL | Rect.DF_TWEEN;
      const impureOk = !Taxonomy.is(sampleRect, "scroll", { pure: true });
      sampleRect.css.diff = prevDiff;
      check(pureOk && impureOk, "Taxonomy.is('scroll', { pure: true }) isolates pure scroll from raster diffs");
    }

    // 3. Taxonomy.is("box90") orthogonal rotation detection
    if (sampleRect) {
      const prevFlags = sampleRect.css.flags;
      const prevRz = sampleRect.css.rotation.z;
      sampleRect.css.flags |= Rect.CSS_ROTATE;
      sampleRect.css.rotation.z = Math.PI * 0.5;
      const ortho90 = Taxonomy.is(sampleRect, "box90");
      sampleRect.css.rotation.z = 0.35;
      const nonOrtho = !Taxonomy.is(sampleRect, "box90");
      sampleRect.css.flags = prevFlags;
      sampleRect.css.rotation.z = prevRz;
      check(ortho90 && nonOrtho, "Taxonomy.is('box90') distinguishes orthogonal 90-deg rotations");
    }

    // 4. Taxonomy.role("phase") state machine: 0 -> 1 (enter) -> 2 (hold) -> 3 (exit) -> 0
    if (animRect) {
      const prevPhase = animRect.phase;
      animRect.phase = 0;
      Taxonomy.role(animRect, "phase", { inCapture: true, canAtlas: true, fuseDue: false });
      const entered = animRect.phase === 1;
      animRect.phase = 2;
      Taxonomy.role(animRect, "phase", { inCapture: false, canAtlas: true, fuseDue: false });
      const exited = animRect.phase === 3 || animRect.phase === 4;
      animRect.phase = prevPhase;
      check(entered && exited, "Taxonomy.role('phase') transitions cleanly across enter (1) and exit (3/4)");
    }

    // 5. Taxonomy.role("css") marks resting painted rect as DF_CANONICAL_MIX
    if (sampleRect) {
      const prevState = sampleRect.state;
      const prevFrame = sampleRect.frame;
      const prevPhase = sampleRect.phase;
      const prevFlags = sampleRect.css.flags;
      const prevDiff = sampleRect.css.diff;
      const prevSimhash = sampleRect.diffs.simhash;
      const prevFlush = TTime.st.fuse.flush;

      sampleRect.state |= Rect.ST_PAINTED;
      sampleRect.frame = 10;
      sampleRect.phase = 0;
      sampleRect.diffs.simhash = false;
      sampleRect.css.flags &= ~(Rect.CSS_TRANS | Rect.CSS_ANIM);
      sampleRect.css.diff = 0;
      TTime.st.fuse.flush = performance.now() + 1000;

      Taxonomy.role(sampleRect, "css");
      const isCanon = (sampleRect.css.diff & Rect.DF_CANONICAL_MIX) !== 0;

      sampleRect.state = prevState;
      sampleRect.frame = prevFrame;
      sampleRect.phase = prevPhase;
      sampleRect.css.flags = prevFlags;
      sampleRect.css.diff = prevDiff;
      sampleRect.diffs.simhash = prevSimhash;
      TTime.st.fuse.flush = prevFlush;
      check(isCanon, "Taxonomy.role('css') classifies resting painted rect as DF_CANONICAL_MIX");
    }

    // 6. Taxonomy.PURE enforces zero-tolerance bound check & bypasses canonical skip
    if (sampleRect) {
      const prevBound = sampleRect.bound;
      const prevDiffBound = sampleRect.diffs.bound;
      sampleRect.bound = { left: 10.2, top: 20, width: 50, height: 50, box: { width: 50, height: 50 } };
      sampleRect.diffs.bound = { left: 10.0, top: 20, width: 50, height: 50, box: { width: 50, height: 50 } };
      const subUnitIgnored = !Taxonomy.is(sampleRect, "moved");
      const pureDetected = Taxonomy.is(sampleRect, "moved", Taxonomy.PURE);
      sampleRect.bound = prevBound;
      sampleRect.diffs.bound = prevDiffBound;
      check(subUnitIgnored && pureDetected, "Taxonomy.PURE enforces exact sub-pixel sensitivity over SUB_UNIT");
    }

    // 7. Taxonomy.role("xform") synthesizes DF_PURE_SCROLL & DF_BOX90
    if (sampleRect) {
      const prevFlags = sampleRect.css.flags;
      const prevDiff = sampleRect.css.diff;
      const prevRz = sampleRect.css.rotation.z;
      sampleRect.css.flags |= Rect.CSS_ROTATE;
      sampleRect.css.rotation.z = Math.PI * 0.5;
      sampleRect.css.diff = Rect.DF_SCROLL;
      const xTax = Taxonomy.role(sampleRect, "xform");
      const hasBoth = (xTax & (Rect.DF_PURE_SCROLL | Rect.DF_BOX90)) === (Rect.DF_PURE_SCROLL | Rect.DF_BOX90);
      sampleRect.css.flags = prevFlags;
      sampleRect.css.diff = prevDiff;
      sampleRect.css.rotation.z = prevRz;
      check(hasBoth, "Taxonomy.role('xform') synthesizes DF_PURE_SCROLL and DF_BOX90");
    }

    // 8. 4-layer packed ring & TTime.due sweep advance Best Candidate (0x80) into Sentinel Guard (0x40)
    if (animRect) {
      const prevDiff = animRect.css.diff;
      const prevState = animRect.state;
      const prevNow = TTime.now;
      const prevHist = Taxonomy.history.get(animRect);
      Taxonomy.history.delete(animRect);
      animRect.state |= Rect.ST_FOVEA;

      const t0 = performance.now();
      for (let s = 0; s < 4; s++) {
        TTime.now = t0 + s * 10;
        animRect.css.diff = Rect.DF_TRANSLATE;
        Taxonomy.role(animRect, "css");
      }

      TTime.now = t0 + 1200;
      animRect.css.diff = 0;
      TTime.due("cc_" + animRect.idx, 0, { now: TTime.now });

      const h = Taxonomy.history.get(animRect);
      let hasSentinel = false,
        hasCandidate = false;
      if (h) {
        for (let i = 0; i < 16; i++) {
          if (h.xform[i] & 0x40) hasSentinel = true;
          if (h.xform[i] & 0x80) hasCandidate = true;
        }
      }

      delete TTime.st.fuse["cc_" + animRect.idx];
      if (prevHist) Taxonomy.history.set(animRect, prevHist);
      else Taxonomy.history.delete(animRect);
      animRect.css.diff = prevDiff;
      animRect.state = prevState;
      TTime.now = prevNow;
      check(hasSentinel && hasCandidate, "4-layer packed ring promotes Best Candidate (0x80) into Sentinel Guard (0x40)");
    }

    const firedEarly = TTime.due("test_inv_fuse", 0, { now: tNow + 10 });
    const firedLate = TTime.due("test_inv_fuse", 0, { now: tNow + 60 });
    check(!firedEarly && !firedLate && !("test_inv_fuse" in TTime.st.fuse), "TTime.due schedules and cleans up non-rect fuses");

    pushTrace("audit", `${results.filter((r) => r.pass).length}/${results.length} passed`);
    return results;
  },
  //
  /**
   *
   * CHUNK #9 of 11 — mpos_test.js
   *
   */
  //

  cleanDirty() {
    const grade = Props.grade;
    if (!grade) return;
    for (const [idx, t0] of st.dirtyT0) {
      const r = grade.rects.get(idx);
      if (!r || r.state & Rect.ST_REVOKED || !r.el?.isConnected || !(r.state & Rect.ST_DIRTY)) {
        st.dirtyT0.delete(idx);
      }
    }
    for (const r of grade.rects.values()) {
      if (r && r.state & Rect.ST_REVOKED && r.state & Rect.ST_DIRTY) {
        r.state &= ~Rect.ST_DIRTY;
      }
    }
  },
  auditL2() {
    this.cleanDirty();
    const grade = Props.grade;
    if (!grade) return { verdict: "NO_GRADE" };
    let orphanDom = 0;
    let staleRects = 0;
    let badSharedRefs = 0;

    grade.el?.querySelectorAll?.("[data-idx]").forEach((el) => {
      if (!grade.rects.has(el.dataset.idx)) orphanDom++;
    });
    for (const r of grade.rects.values()) {
      if (!r?.el || !r.el.isConnected) staleRects++;
    }
    if (grade.atlas?.shared) {
      for (const entry of grade.atlas.shared.values()) {
        if (entry.refs !== entry.rects.length || entry.refs <= 0) badSharedRefs++;
      }
    }

    const drainSize = grade.atlas?.drain?.queue?.size || 0;
    const drainActive = grade.atlas?.drain?.active || 0;
    const stickyDirty = st.dirtyT0.size;
    const leakedDirty = Math.max(0, stickyDirty - drainActive);
    const activeFuses = Object.keys(TTime.st.fuse).filter((k) => k !== "flush").length;
    const flags = [];
    if (orphanDom) flags.push(`ORPHAN_DOM:${orphanDom}`);
    if (staleRects) flags.push(`STALE_RECTS:${staleRects}`);
    if (badSharedRefs) flags.push(`SHARED_DRIFT:${badSharedRefs}`);
    if (leakedDirty > 0) flags.push(`DIRTY_LEAK:${leakedDirty}`);

    return {
      verdict: flags.length ? flags.join("|") : "OK",
      rects: grade.rects.size,
      atlasSet: grade.major.atlas.size,
      otherSet: grade.major.other.size,
      orphanDom,
      staleRects,
      badSharedRefs,
      drainSize,
      inFlight: drainActive,
      leakedDirty,
      activeFuses,
      simhashHits: st.atl.simhashHits,
    };
  },

  async spawnFlood(cells = 12) {
    const root = Props.grade?.el || document.querySelector("main");
    if (!root || !Props.grade) return;
    this.cleanupFlood();

    const host = document.createElement("div");
    host.id = "mp-flood-host";
    host.className = "mp-allow";
    host.style.cssText = "position:fixed;top:0;left:0;width:min(40em,100vw);z-index:9999;pointer-events:none;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0.4em;padding:0.5em;box-sizing:border-box;";

    const rand = mulberry32(this.ui.seed + cells);
    const palette = ["#2a9d8f", "#e76f51", "#264653", "#e9c46a"];

    const slotDepth = Math.max(2, Math.min(4, Utils.march(root).slot || 3));
    Utils.chain(host, { count: slotDepth, symbol: "◈" });

    for (let i = 0; i < cells; i++) {
      const cell = document.createElement("div");
      cell.className = "mp-poster mp-beacon-branch";
      const bucket = rand() < 0.7 ? i % 4 : i;
      cell.style.cssText = `aspect-ratio:6/3;display:flex;align-items:center;justify-content:center;gap:0.25em;padding:0.25em;background:${palette[bucket % palette.length]};border-radius:0.3em;transition:transform 0.2s ease,opacity 0.2s linear;`;

      const core = document.createElement("span");
      core.className = "mp-beacon-leaf";
      core.style.cssText = "font:0.75em monospace;color:#fff;";
      core.textContent = `E#${bucket}`;
      cell.appendChild(core);
      host.appendChild(cell);
    }

    root.appendChild(host);
    await Mod.view.add(host, { grade: Props.grade });
    this.syncAppended(host);
    pushTrace("spawnFlood", `cells=${cells} chainDepth=${slotDepth}`);

    let wave = 0;
    this.floodTimer = setInterval(() => {
      const branches = host.querySelectorAll(".mp-beacon-branch");
      if (!branches.length) return;
      wave++;
      const high = wave % 2 === 0;
      for (let k = 0; k < 4; k++) {
        const el = branches[(rand() * branches.length) | 0];
        el.classList.toggle("mp-wave-hi", high);
        el.style.opacity = high ? "1" : "0.55";
        if (k === 0) el.style.transform = high ? "scale(1.04)" : "scale(0.96)";
      }
    }, 200);
  },
  //
  /**
   *
   * CHUNK #10 of 11 — mpos_test.js
   *
   */
  //

  async spawnLoaders(count = 24) {
    const root = Props.grade?.el || document.querySelector("main");
    if (!root || !Props.grade) return;
    this.cleanupLoaders();

    const host = document.createElement("div");
    host.id = "mp-loader-host";
    host.className = "mp-allow";
    host.style.cssText = "position:fixed;top:0;left:0;width:min(40em,100vw);z-index:9999;pointer-events:none;display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:0.4em;padding:0.5em;box-sizing:border-box;";

    const pngUri = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGNg+M9ADAAA//8DAwAB/w==";
    const svgUri = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://w3.org" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#e76f51"/></svg>');

    let loaded = 0;
    const tStart = performance.now();
    const bucket = Props.cache.get("onAfterLoad") || Props.cache.set("onAfterLoad", {}).get("onAfterLoad");
    bucket.testLoaderStress = () => {
      if (++loaded === count) {
        pushTrace("loadersDone", `${loaded}/${count} in ${(performance.now() - tStart).toFixed(1)}ms`);
      }
    };

    for (let i = 0; i < count; i++) {
      const mode = i % 3;
      let el;
      if (mode === 0) {
        el = document.createElement("span");
        el.className = "mp-loader";
        el.style.cssText = "display:flex;align-items:center;justify-content:center;aspect-ratio:1/1;padding:0.2em;background:#264653;color:#fff;font:0.75em sans-serif;border-radius:0.25em;";
        el.textContent = `SDF#${i}`;
      } else if (mode === 1) {
        el = document.createElement("img");
        el.className = "mp-loader";
        el.style.cssText = "width:100%;aspect-ratio:1/1;object-fit:contain;";
        el.src = pngUri;
      } else {
        el = document.createElement("object");
        el.className = "mp-loader";
        el.style.cssText = "width:100%;aspect-ratio:1/1;";
        el.data = svgUri;
      }
      host.appendChild(el);
    }

    root.appendChild(host);
    await Mod.view.add(host, { grade: Props.grade });
    this.syncAppended(host);
    pushTrace("spawnLoaders", `count=${count}`);
  },
  startChaos(seed = this.ui.seed) {
    this.stopChaos();
    const rand = mulberry32(seed);
    pushTrace("chaosStart", `seed=${seed}`);
    this.chaosTimer = setInterval(() => {
      const maxScroll = Math.max(0, document.body.scrollHeight - window.innerHeight);
      window.scrollTo({ top: rand() * maxScroll, behavior: "instant" });
      const els = document.querySelectorAll("[data-idx]");
      if (els.length) {
        const el = els[(rand() * els.length) | 0];
        el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
        if (rand() < 0.25) el.click();
      }
    }, 250);
  },
  stopChaos() {
    if (this.chaosTimer) {
      clearInterval(this.chaosTimer);
      this.chaosTimer = null;
      pushTrace("chaosStop");
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  },
  attach() {
    if (this.active) this.restore();
    ["sync", "rate", "atlas", "transforms"].forEach((k) => wrap(Mod.step, k));
    ["css", "box"].forEach((k) => wrap(Mod.set, k));
    wrap(UX, "render");
    hookToSvg();

    this.active = true;
    this.reset(false);
    this.attachGui();
    return this;
  },
  //
  /**
   *
   * CHUNK #11 of 11 — mpos_test.js
   *
   */
  //

  attachGui() {
    if (!Props.gui) return setTimeout(() => this.attachGui(), 250);
    if (this.guiFolder) this.guiFolder.destroy();
    const f = Props.gui.addFolder("Tests");
    f.add(this.ui, "all").name("request all");

    const pf = f.addFolder("preset");
    pf.add(this.ui, "hz30").name(RATE_PRESETS.hz30.label);
    pf.add(this.ui, "hz60").name(RATE_PRESETS.hz60.label);
    pf.add(this.ui, "hz240").name(RATE_PRESETS.hz240.label);
    pf.add(this.ui, "flood").name("+flood");
    pf.add(this.ui, "loaders").name("+loaders");
    pf.close();

    f.add(this.ui, "durationMs", 5000, 15000, 5000).name("duration (ms)");
    f.add(this.ui, "chaos").name("synthetic UX");
    f.add(this.ui, "seed", 0, 100, 10).name("seed");
    f.add(this.ui, "run").name("run");
    f.add(this.ui, "getLog").name("get log");
    this.guiFolder = f;
    f.close();
  },
  async reset(reload = false) {
    st = mkStats();
    this.clearTestFuses();
    hookToSvg();
    pushTrace("reset", `reload=${reload}`);
    if (reload) {
      const { opt } = Props;
      const options = { depth: opt.depth };
      let selector = opt.selector;
      if (selector === "custom") {
        if (/^(https?:)?\/\//.test(opt.custom)) {
          selector = "#custom object";
          options.custom = opt.custom;
        } else {
          selector = opt.custom;
        }
      }
      await Mod.view.add(selector, options);
      hookToSvg();
    }
  },
  getSelectedChain() {
    const chain = [];
    if (this.ui.hz30) chain.push({ key: "hz30", ...RATE_PRESETS.hz30 });
    if (this.ui.hz60) chain.push({ key: "hz60", ...RATE_PRESETS.hz60 });
    if (this.ui.hz240) chain.push({ key: "hz240", ...RATE_PRESETS.hz240 });
    if (!chain.length) chain.push({ key: "current", label: "current rate", delay: Props.opt.delay, reload: false });
    return chain;
  },
  async execute() {
    this.stopChaos();
    this.cleanupOverlays();
    this.clearTestFuses();
    this.reports.length = 0;

    this.setBlurProof(true);
    const userOverrides = {};
    for (const k of ["inPolar", "arc", "depth", "bloom"]) {
      if (Props.optDefaults && Props.opt[k] !== Props.optDefaults[k]) {
        userOverrides[k] = Props.opt[k];
      }
    }

    const templates = this.ui.all ? this.getTemplates() : [null];
    const chain = this.getSelectedChain();

    for (const tpl of templates) {
      if (tpl && tpl !== Props.opt.request) {
        Props.opt.request = tpl;
        await Utils.load(tpl, { io: "xml", node: "main" });
        await Mod.view.add();
        if (Object.keys(userOverrides).length) {
          Object.assign(Props.opt, userOverrides);
          if ("inPolar" in userOverrides && Props.grade) {
            Props.grade.inPolar = userOverrides.inPolar;
            Props.grade.rects.forEach((r) => (r.frame = -1));
          }
          if ("arc" in userOverrides) Assets.warpLens.set(userOverrides.arc);
        }
        hookToSvg();
      }
      for (const preset of chain) {
        await this.battery({
          template: tpl || Props.opt.request,
          presetLabel: preset.label,
          delay: preset.delay,
          reload: preset.reload,
          flood: Boolean(this.ui.flood),
          loaders: Boolean(this.ui.loaders),
          chaos: Boolean(this.ui.chaos),
          seed: this.ui.seed,
          durationMs: this.ui.durationMs,
          userOverrides,
        });
      }
    }
    this.setShield("");
    this.setBlurProof(false);
    console.log(`[doTest] Finished ${this.reports.length} run(s).`);
  },
  async battery(opts = {}) {
    const baseMs = opts.durationMs ?? this.ui.durationMs ?? 10000;
    const extMs = (opts.flood ? 5000 : 0) + (opts.loaders ? 5000 : 0);
    const totalMs = baseMs + extMs;
    const tplName = opts.template || Props.opt.request;

    const ownedBlur = !origFocus;
    this.setBlurProof(true);
    this.cleanupOverlays();
    this.setShield(`[doTest] ${tplName} | ${opts.presetLabel} | reloading=${Boolean(opts.reload)}`);

    await this.reset(Boolean(opts.reload));

    if (opts.userOverrides && Object.keys(opts.userOverrides).length) {
      Object.assign(Props.opt, opts.userOverrides);
      if ("inPolar" in opts.userOverrides && Props.grade) {
        Props.grade.inPolar = opts.userOverrides.inPolar;
        Props.grade.rects.forEach((r) => (r.frame = -1));
      }
      if ("arc" in opts.userOverrides) Assets.warpLens.set(opts.userOverrides.arc);
    }

    if ("delay" in opts) {
      Props.opt.delay = TTime.delay = opts.delay;
      UX.reflow({ type: "delay", value: opts.delay });
    }

    const invariants = this.invariants();
    const modifiers = [];
    if (opts.flood) modifiers.push("+flood");
    if (opts.loaders) modifiers.push("+loaders");
    const runLabel = [opts.presetLabel, ...modifiers].filter(Boolean).join(" ");

    st.t0 = performance.now();
    this.setShield(`[doTest] ${tplName} | ${runLabel} | BASE (${baseMs / 1000}s)`);
    if (opts.chaos) this.startChaos(opts.seed ?? this.ui.seed);
    await this.dueMs("test_base", baseMs);

    if (opts.flood) {
      this.setShield(`[doTest] ${tplName} | ${runLabel} | +FLOOD (5s)`);
      await this.spawnFlood();
      await this.dueMs("test_flood", 5000);
      this.cleanupFlood();
    }

    if (opts.loaders) {
      this.setShield(`[doTest] ${tplName} | ${runLabel} | +LOADERS (5s)`);
      await this.spawnLoaders();
      await this.dueMs("test_loaders", 5000);
      this.cleanupLoaders();
    }

    this.stopChaos();
    this.cleanupOverlays();
    this.report(totalMs, { ...opts, presetLabel: runLabel, invariants });
    if (ownedBlur) this.setBlurProof(false);
    return st;
  },
  report(durationMs = this.ui.durationMs, opts = {}) {
    const sec = Math.max(0.001, (performance.now() - st.t0) / 1000);
    pushTrace("report", `elapsed=${sec.toFixed(2)}s`);
    const stages = KEYS.map((k) => ({
      stage: k,
      calls: st.calls[k],
      hz: +(st.calls[k] / sec).toFixed(1),
      avgMs: st.calls[k] ? +(st.ms[k] / st.calls[k]).toFixed(3) : 0,
      maxMs: +st.max[k].toFixed(3),
      o16: st.o16[k],
      totMs: +st.ms[k].toFixed(1),
    }));
    const { vTex, decodeMs, ...atlClean } = st.atl;
    const [rBox, rRgb, rUv] = st.gpu.ranges;
    const topHotspots = [...st.hotspots.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([target, count]) => ({ target, count, hz: +(count / sec).toFixed(1) }));
    const atlas = {
      ...atlClean,
      svgHz: +(st.atl.svgDispatches / sec).toFixed(1),
      decodeAvgMs: st.atl.decodes ? +(decodeMs / st.atl.decodes).toFixed(2) : 0,
      decodeMaxMs: +st.atl.decodeMaxMs.toFixed(2),
      upHz: +(st.atl.up / sec).toFixed(1),
      gpuUploads: `box=${st.gpu.boxUp} rgb=${st.gpu.rgbUp} uv=${st.gpu.uvUp}`,
      lastFloats: { box: rBox, rgb: rRgb, uv: rUv },
      firstMs: st.firstMs,
      allMs: st.allMs,
    };
    const [bNone, bGreen, bRed, bBrown] = st.bloom;
    const clock = {
      delay: TTime.delay,
      xformPerSync: +(st.calls.transforms / (st.calls.sync || 1)).toFixed(2),
      qAvg: +(st.clk.qSum / (st.clk.qN || 1)).toFixed(3),
      qMin: st.clk.qMin,
      clk: st.clk,
      bloom: { none: bNone, green: bGreen, red: bRed, brown: bBrown },
    };
    const diag = this.auditL2();

    console.table(stages);
    if (topHotspots.length) console.table(topHotspots);
    console.log("Diag/L2:", diag);
    console.log("Atlas/GPU:", atlas);
    console.log("Clock/BLOOM:", clock);

    const perf = {
      avgAreaPx: st.perf.areaSamples ? Math.round(st.perf.areaSum / st.perf.areaSamples) : 0,
      areaThroughputPxSec: Math.round(st.perf.areaSum / sec),
      reposHz: +(st.perf.reposCount / sec).toFixed(1),
      under16Pct: st.perf.totalFrames ? +((st.perf.fastFrames / st.perf.totalFrames) * 100).toFixed(1) : 100,
    };
    console.log("Perf/Kinematics:", perf);

    const topRings = [...st.tax.rings.values()]
      .sort((a, b) => b.energy - a.energy || b.seen - a.seen)
      .slice(0, 10)
      .map((entry) => ({
        target: entry.target,
        seen: entry.seen,
        geomXform: entry.gx,
        matAtlas: entry.ga,
        qHex: entry.qHex,
      }));
    if (topRings.length) console.table(topRings);

    const tax = {
      canon: st.tax.canon,
      mature: st.tax.mature,
      cyclic: st.tax.cyclic,
      cadence: st.tax.cadence,
      box90: st.tax.box90,
      pureScroll: st.tax.pureScroll,
      pools: Props.grade?.pool?.size || 0,
      poolHits: Props.grade?.poolHits || 0,
      topRings,
    };
    console.log("Taxonomy/CC:", tax);

    this.reports.push({
      invariants: opts.invariants || [],
      diag,
      timestamp: formatEstStamp(),
      template: opts.template || Props.opt.request,
      preset: opts.presetLabel || "manual",
      seed: opts.seed ?? this.ui.seed,
      durationMs,
      stages,
      atlas,
      clock,
      topHotspots,
      perf,
      tax,
      trace: st.trace.slice(-40),
    });
    console.log(`[doTest] Saved run #${this.reports.length} [${diag.verdict}].`);
  },
  formatLog() {
    if (!this.reports.length) this.report(this.ui.durationMs, { invariants: this.invariants() });
    const header = [`=== MPOS TEST LOG (${formatEstStamp()}) ===`, `Runs: ${this.reports.length} | UA: ${navigator.userAgent}`, ""];
    const blocks = this.reports.map((rep, idx) => {
      const invSummary = rep.invariants?.length ? rep.invariants.map((r) => `  [${r.pass ? "PASS" : "FAIL"}] ${r.name}`).join("\n") : "  (not executed)";
      const stageLines = rep.stages.map((s) => `  ${s.stage.padEnd(11)} calls=${String(s.calls).padStart(4)}  hz=${String(s.hz).padStart(5)}  avg=${s.avgMs.toFixed(3)}ms  max=${s.maxMs.toFixed(3)}ms  o16=${s.o16}  tot=${s.totMs.toFixed(1)}ms`).join("\n");
      const hotLines = rep.topHotspots?.length ? rep.topHotspots.map((h) => `  ${h.target.padEnd(24)} count=${h.count} (${h.hz}/s)`).join("\n") : "  (none)";
      const traceLines = rep.trace?.map((t) => `  +${String(t.tMs).padStart(6)}ms  ${t.tag.padEnd(12)} ${t.detail}`).join("\n") || "";
      return [
        `--- Run #${idx + 1}: ${rep.template} | ${rep.preset} | ${rep.durationMs}ms (seed=${rep.seed}) [${rep.diag?.verdict || "?"}] ---`,
        "Invariants:",
        invSummary,
        `Diag/L2: ${JSON.stringify(rep.diag)}`,
        "Stages:",
        stageLines,
        `Atlas/GPU: ${JSON.stringify(rep.atlas)}`,
        `Clock/BLOOM: ${JSON.stringify(rep.clock)}`,
        `Perf/Kinematics: ${JSON.stringify(rep.perf || {})}`,
        `Taxonomy/CC: ${JSON.stringify({ canon: rep.tax?.canon || 0, mature: rep.tax?.mature || 0, cyclic: rep.tax?.cyclic || 0, cadence: rep.tax?.cadence || 0, box90: rep.tax?.box90 || 0, pureScroll: rep.tax?.pureScroll || 0, pools: rep.tax?.pools || 0, poolHits: rep.tax?.poolHits || 0 })}`,
        "Top Ring Signatures (Geometry RED | Material GREEN):",
        ...(rep.tax?.topRings?.length ? rep.tax.topRings.map((r) => `  ${r.target.padEnd(22)} seen=${String(r.seen).padStart(3)}  q=${r.qHex || "00000000"}  XFORM=${r.geomXform.padEnd(56)}  ATLAS=${r.matAtlas}`) : ["  (none)"]),
        "Top toSvg Hotspots:",
        hotLines,
        "Trace:",
        traceLines,
        "",
      ].join("\n");
    });
    return [...header, ...blocks].join("\n");
  },
  getLog(filename = `_test_${formatEstStamp()}_.log`) {
    const content = this.formatLog();
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    navigator.clipboard?.writeText(JSON.stringify(this.reports));
    console.log(`[doTest] Downloaded ${filename} & copied ${this.reports.length} JSON run(s) to clipboard.`);
  },
  restore() {
    this.stopChaos();
    this.cleanupOverlays();
    this.clearTestFuses();
    this.setShield("");
    this.setBlurProof(false);
    restoreToSvg();
    if (!this.active) return;
    ["sync", "rate", "atlas", "transforms"].forEach((k) => orig[k] && (Mod.step[k] = orig[k]));
    ["css", "box"].forEach((k) => orig[k] && (Mod.set[k] = orig[k]));
    if (orig.render) UX.render = orig.render;
    this.active = false;
  },
};

const runCanonicalAudit = async function () {
  const results = doTest.invariants();
  const s0 = { syncs: st.calls.sync, atlas: st.calls.atlas, svg: st.atl.svgDispatches };
  await doTest.dueMs("test_audit", 1000);
  console.log(`[TRACE 1s] syncs=${st.calls.sync - s0.syncs} atlasCalls=${st.calls.atlas - s0.atlas} svgDispatches=${st.atl.svgDispatches - s0.svg} delay=${TTime.delay} q=${TTime.quality}`);
  return results;
};

window.doTest = doTest;
doTest.attach();
window.runCanonicalAudit = runCanonicalAudit;

export { doTest, runCanonicalAudit };
