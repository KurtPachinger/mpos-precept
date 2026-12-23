//
/**
 *
 * CHUNK #1
 *
 */
//

import * as THREE from "three/webgpu";
import { Mod, UX, Props, Rect, Assets, TTime, Bloom, Utils } from "./mpos.js";

const KEYS = ["sync", "rate", "css", "atlas", "transforms", "box", "render"];
const TEMPLATES = ["xml_suite.html", "xml_game.html", "xml_slide.html", "xml_physic.html", "xml_emit.html"];

function mulberry32(seed = 1337) {
  let a = seed >>> 0;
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
    dirtyT0: new Map(),
    hotspots: new Map(),
    trace: [],
  };
};

let st = mkStats();
let orig = {};
let origFocus = null;
let hookedRenderer = null;
let origToSvg = null;
let origDesc = null;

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
    }
    if (typeof r.bloom?.code === "number") bl[r.bloom.code] = (bl[r.bloom.code] || 0) + 1;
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

  st.atl = {
    ...st.atl,
    tot,
    key,
    alloc,
    paint,
    dirty,
    rev,
    trim,
    bleed,
    lod,
    mips,
    shared: `${pools} pools / ${saved} saved`,
  };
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
    if (["sync", "rate", "atlas", "transforms"].includes(k)) sample(+(now - st.t0).toFixed(1), k);
    return res;
  };
  obj[k] = Object.assign(fn, orig[k]);
}

const PRESETS = {
  "Test A: 60Hz (no bloom)": { delay: 16.6667, bloom: false, reload: false, lag: false, flood: 0 },
  "Test B: 125ms + BLOOM": { delay: 125, bloom: true, reload: false, lag: false, flood: 0 },
  "Test C: 500ms Cold Reload": { delay: 500, bloom: false, reload: true, lag: false, flood: 0 },
  "Test D: #lag Flood (8s)": { delay: 16.6667, bloom: false, reload: false, lag: true, flood: 0, durationMs: 8000 },
  "Test E: Dynamic Flood (500)": { delay: 16.6667, bloom: true, reload: false, lag: false, flood: 500, durationMs: 5000 },
  "Test F: 120Hz Stress": { delay: 8.3333, bloom: true, reload: false, lag: false, flood: 0, durationMs: 4000 },
  "Test G: Loader Stress": { delay: 16.6667, bloom: true, reload: false, lag: false, flood: 0, loaders: 24, durationMs: 5000 },
  "Test H: Factory Robot Chaos": { delay: 16.6667, bloom: true, reload: false, lag: false, flood: 0, chaosRobot: true, durationMs: 12000 },
};

const doTest = {
  active: false,
  guiFolder: null,
  reports: [],
  chaosTimer: null,
  ui: {
    template: "xml_suite.html",
    preset: "Test A: 60Hz (no bloom)",
    durationMs: 15000,
    chaos: true,
    seed: 1337,
    blurProof: true,
    audit: () => doTest.invariants(),
    run: () =>
      doTest.battery({
        template: doTest.ui.template,
        durationMs: doTest.ui.durationMs,
        ...PRESETS[doTest.ui.preset],
        chaos: doTest.ui.chaos,
        seed: doTest.ui.seed,
      }),
    runAllTemplates: () => doTest.suite(),
    downloadLog: () => doTest.downloadLog(),
    copy: () => doTest.copy(),
    clear: () => {
      doTest.reports.length = 0;
      document.getElementById("mp-flood-host")?.remove();
      document.getElementById("mp-loader-host")?.remove();
      console.log("[doTest] Cleared saved runs.");
    },
  },
  get stats() {
    return st;
  },
  bumpTexUpload() {
    st.atl.up++;
  },
    waveSnap: null,
  markWave(label) {
    const [bNone, bGreen, bRed, bBrown] = st.bloom;
    const cur = {
      t: performance.now(),
      svg: st.atl.svgDispatches,
      sync: st.calls.sync,
      none: bNone,
      green: bGreen,
      red: bRed,
      brown: bBrown,
    };
    const prev = this.waveSnap;
    this.waveSnap = cur;
    if (prev) {
      const dt = Math.max(1, cur.t - prev.t);
      const detail = `${label} (${dt.toFixed(0)}ms) dSvg=${cur.svg - prev.svg} dBloom=[N:${cur.none - prev.none} G:${cur.green - prev.green} R:${cur.red - prev.red} B:${cur.brown - prev.brown}]`;
      pushTrace("wave", detail);
      console.log("[WAVE]", detail);
    } else {
      pushTrace("waveStart", label);
    }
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

    //
    /**
     *
     * CHUNK #2
     *
     */
    //

    // 1. Bloom.gate skipXform symmetry (F_WAVE && !F_XFORM => skipXform)
    const sampleRect = [...grade.rects.values()].find((r) => r.major === "atlas" && (r.state & Rect.ST_FOVEA) !== 0);
    if (sampleRect) {
      const snap = { frame: sampleRect.frame, diff: sampleRect.css.diff, bloom: { ...sampleRect.bloom } }; 
      sampleRect.css.diff = 0;
      sampleRect.frame = 10;
      sampleRect.bloom = { mask: Bloom.F_WAVE | Bloom.F_CSS, code: Bloom.GREEN, ttl: 1 };
      const g1 = Bloom.gate(sampleRect, 10, false);
      check(g1.skipCss === true && g1.skipXform === true, "Bloom.gate skips CSS & Xform on shallow GREEN wave");

      sampleRect.bloom.mask |= Bloom.F_XFORM;
      sampleRect.bloom.code = Bloom.RED;
      const g2 = Bloom.gate(sampleRect, 10, false);
      check(g2.skipXform === false, "Bloom.gate forces Xform when F_XFORM / RED is set");

      sampleRect.frame = snap.frame;
      sampleRect.css.diff = snap.diff
      sampleRect.bloom = snap.bloom;
    }

    // 2. Mod.set.css preserves ux.u "tween" when pingpong=false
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

    // 3. ST_DIRTY rect transitions to ST_REQUEUE without polluting major.queue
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

    // 4. grade.capture stores Set collections for multi-ancestor :hover/:active/:focus
    check(grade.capture.hover instanceof Set || grade.capture.hover === undefined, "grade.capture tracks multi-ancestor Set for :hover phase");
    pushTrace("audit", `${results.filter((r) => r.pass).length}/${results.length} passed`);
    return results;
  },
  spawnFlood(count = 500) {
    const root = Props.grade?.el || document.querySelector("main");
    if (!root || !Props.grade) return;
    document.getElementById("mp-flood-host")?.remove();

    const host = document.createElement("div");
    host.id = "mp-flood-host";
    host.className = "mp-allow";
    host.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;padding:8px;";

    const rand = mulberry32(this.ui.seed + count);
    const palette = ["#2a9d8f", "#e76f51", "#264653", "#e9c46a"];
    for (let i = 0; i < count; i++) {
      const card = document.createElement("div");
      card.className = "mp-poster";
      const sharedBucket = rand() < 0.75 ? i % 8 : i;
      const bg = palette[sharedBucket % palette.length];
      card.style.cssText = `width:48px;height:32px;background:${bg};color:#fff;font:10px monospace;padding:2px;`;
      card.textContent = `N#${sharedBucket}`;
      host.appendChild(card);
    }
    root.appendChild(host);
    Mod.view.add(host, { grade: Props.grade });
    pushTrace("spawnFlood", `count=${count}`);
  },
  spawnLoaders(count = 24) {
    const root = Props.grade?.el || document.querySelector("main");
    if (!root || !Props.grade) return;
    document.getElementById("mp-loader-host")?.remove();

    const host = document.createElement("div");
    host.id = "mp-loader-host";
    host.className = "mp-allow";
    host.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;padding:8px;";

    // Tiny 4x4 2-color PNG data URI for OPENCVLoader contour stress
    const pngUri = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAADklEQVR4nGNg+M9ADAAA//8DAwAB/w== ";
    // Inline SVG data URI for SVGLoader stress
    const svgUri = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://w3.org" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#e76f51"/></svg>');

    let loaded = 0;
    const tStart = performance.now();
    const bucket = Props.cache.get("onAfterLoad") || Props.cache.set("onAfterLoad", {}).get("onAfterLoad");
    bucket.testLoaderStress = (rect) => {
      if (++loaded === count) {
        pushTrace("loadersDone", `${loaded}/${count} in ${(performance.now() - tStart).toFixed(1)}ms`);
      }
    };

    for (let i = 0; i < count; i++) {
      const mode = i % 3;
      let el;
      if (mode === 0) {
        // Archetype 2a: SDFLoader (short text + emoji)
        el = document.createElement("span");
        el.className = "mp-loader";
        el.style.cssText = "padding:4px;background:#264653;color:#fff;font:12px sans-serif;";
        el.textContent = `SDF#${i} 🚀`;
      } else if (mode === 1) {
        // Archetype 2b: OPENCVLoader (raster -> kmeans -> contours -> ShapeGeometry)
        el = document.createElement("img");
        el.className = "mp-loader";
        el.style.cssText = "width:32px;height:32px;";
        el.src = pngUri;
      } else {
        // Archetype 3: SVGLoader (vector paths -> ShapeGeometry)
        el = document.createElement("object");
        el.className = "mp-loader";
        el.style.cssText = "width:32px;height:32px;";
        el.data = svgUri;
      }
      host.appendChild(el);
    }

    root.appendChild(host);
    Mod.view.add(host, { grade: Props.grade });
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
  attachGui() {
    if (!Props.gui) return setTimeout(() => this.attachGui(), 250);
    if (this.guiFolder) this.guiFolder.destroy();
    const f = Props.gui.addFolder("Tests");
    f.add(this.ui, "template", TEMPLATES)
      .name("template")
      .onChange(async (tpl) => {
        Props.opt.request = tpl;
        await Utils.load(tpl, { io: "xml", node: "main" });
        await Mod.view.add();
        hookToSvg();
      });
    f.add(this.ui, "preset", Object.keys(PRESETS))
      .name("preset")
      .onChange((k) => {
        if (PRESETS[k]?.durationMs) this.ui.durationMs = PRESETS[k].durationMs;
      });
    f.add(this.ui, "durationMs", 1000, 15000, 1000).name("duration (ms)").listen();
    f.add(this.ui, "chaos").name("synthetic UX");
    f.add(this.ui, "seed", 1, 99999, 1).name("PRNG seed");
    f.add(this.ui, "blurProof")
      .name("fix standby")
      .onChange((v) => this.setBlurProof(v));
    f.add(this.ui, "audit").name("audit invariants");
    f.add(this.ui, "run").name("run");
    f.add(this.ui, "runAllTemplates").name("run all 4 templates");
    f.add(this.ui, "downloadLog").name("download .log");
    f.add(this.ui, "copy").name("copy (JSON)");
    f.add(this.ui, "clear").name("clear");
    this.guiFolder = f;
    f.close();
  },
  reset(reload = false) {
    st = mkStats();
    this.waveSnap = null;
    hookToSvg();
    pushTrace("reset", `reload=${reload}`);
    if (reload) Props.opt.update();
  },
  async battery(opts = {}) {
    const ms = opts.durationMs ?? this.ui.durationMs ?? 4000;
    if (this.ui.blurProof) this.setBlurProof(true);
    if (opts.template && opts.template !== Props.opt.request) {
      Props.opt.request = opts.template;
      await Utils.load(opts.template, { io: "xml", node: "main" });
      await Mod.view.add();
    }
    if ("delay" in opts) {
      Props.opt.delay = TTime.delay = opts.delay;
      UX.reflow({ type: "delay", value: opts.delay });
    }
    if ("bloom" in opts) Props.opt.bloom = opts.bloom;
    this.reset(Boolean(opts.reload));
    const invariants = this.invariants();
    if (opts.flood > 0) this.spawnFlood(opts.flood);
    if (opts.loaders > 0) this.spawnLoaders(opts.loaders);
    if (opts.lag) document.querySelector("#lag")?.click();
    if (opts.chaosRobot) document.querySelector("#chaos")?.click();
    if (opts.chaos) this.startChaos(opts.seed ?? this.ui.seed);
    st.t0 = performance.now();
    console.log(`[doTest] ${opts.template || Props.opt.request} | ${ms}ms, { delay: ${Props.opt.delay}, bloom: ${Props.opt.bloom}, flood: ${opts.flood || 0}, lag: ${Boolean(opts.lag)}, chaos: ${Boolean(opts.chaos)}, seed: ${opts.seed ?? this.ui.seed} }`);
    return new Promise((r) =>
      setTimeout(() => {
        this.stopChaos();
        this.report(ms, { ...opts, invariants });
        r(st);
      }, ms),
    );
  },
  async suite(presetKey = this.ui.preset) {
    const cfg = PRESETS[presetKey] || PRESETS["Test A: 60Hz (no bloom)"];
    for (const tpl of TEMPLATES) {
      this.ui.template = tpl;
      await this.battery({ template: tpl, ...cfg, chaos: this.ui.chaos, seed: this.ui.seed });
    }
    console.log(`[doTest] Completed suite across ${TEMPLATES.length} templates.`);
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
      .slice(0, 10)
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
    console.table(stages);
    if (topHotspots.length) console.table(topHotspots);
    console.log("Atlas/GPU:", atlas);
    console.log("Clock/BLOOM:", clock);
    this.reports.push({
      timestamp: formatEstStamp(),
      template: opts.template || Props.opt.request,
      preset: this.ui.preset,
      seed: opts.seed ?? this.ui.seed,
      durationMs,
      invariants: opts.invariants || [],
      stages,

      //
      /**
       *
       * CHUNK #3
       *
       */
      //

      atlas,
      clock,
      topHotspots,
      trace: [...st.trace],
    });
    console.log(`[doTest] Saved run #${this.reports.length}.`);
  },
  formatLog() {
    if (!this.reports.length) this.report();
    const header = [`=== MPOS BATTERY LOG (${formatEstStamp()}) ===`, `Runs: ${this.reports.length} | UA: ${navigator.userAgent}`, ""];
    const blocks = this.reports.map((rep, idx) => {
      const invSummary = rep.invariants?.length ? rep.invariants.map((r) => `  [${r.pass ? "PASS" : "FAIL"}] ${r.name}`).join("\n") : "  (not executed)";
      const stageLines = rep.stages.map((s) => `  ${s.stage.padEnd(11)} calls=${String(s.calls).padStart(4)}  hz=${String(s.hz).padStart(5)}  avg=${s.avgMs.toFixed(3)}ms  max=${s.maxMs.toFixed(3)}ms  o16=${s.o16}  tot=${s.totMs.toFixed(1)}ms`).join("\n");
      const hotLines = rep.topHotspots?.length ? rep.topHotspots.map((h) => `  ${h.target.padEnd(24)} count=${h.count} (${h.hz}/s)`).join("\n") : "  (none)";
      const traceLines = rep.trace?.map((t) => `  +${String(t.tMs).padStart(6)}ms  ${t.tag.padEnd(12)} ${t.detail}`).join("\n") || "";
      return [`--- Run #${idx + 1}: ${rep.template} | ${rep.preset} | ${rep.durationMs}ms (seed=${rep.seed}) ---`, "Invariants:", invSummary, "Stages:", stageLines, `Atlas/GPU: ${JSON.stringify(rep.atlas)}`, `Clock/BLOOM: ${JSON.stringify(rep.clock)}`, "Top toSvg Hotspots:", hotLines, "Trace:", traceLines, ""].join(
        "\n",
      );
    });
    return [...header, ...blocks].join("\n");
  },
  downloadLog(filename = `${formatEstStamp()}_battery.log`) {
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
    console.log(`[doTest] Downloaded ${filename} (${this.reports.length} run(s)).`);
  },
  copy() {
    if (!this.reports.length) this.report();
    navigator.clipboard?.writeText(JSON.stringify(this.reports));
    console.log(`[doTest] Copied ${this.reports.length} run(s) to clipboard.`);
  },
  restore() {
    this.stopChaos();
    this.setBlurProof(false);
    restoreToSvg();
    if (!this.active) return;
    ["sync", "rate", "atlas", "transforms"].forEach((k) => orig[k] && (Mod.step[k] = orig[k]));
    ["css", "box"].forEach((k) => orig[k] && (Mod.set[k] = orig[k]));
    if (orig.render) UX.render = orig.render;
    this.active = false;
  },
};

const runCanonicalAudit = async function (MP = window.MP) {
  const results = doTest.invariants();
  const s0 = { syncs: st.calls.sync, atlas: st.calls.atlas, svg: st.atl.svgDispatches };
  await new Promise((r) => setTimeout(r, 1000));
  console.log(`[TRACE 1s] syncs=${st.calls.sync - s0.syncs} atlasCalls=${st.calls.atlas - s0.atlas} svgDispatches=${st.atl.svgDispatches - s0.svg} delay=${TTime.delay} q=${TTime.quality}`);
  return results;
};

window.doTest = doTest;
doTest.attach();
window.runCanonicalAudit = runCanonicalAudit;

export { doTest, runCanonicalAudit };
