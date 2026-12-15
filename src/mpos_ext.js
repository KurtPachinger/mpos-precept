import * as THREE from "three/webgpu";
import { mpos, mpvar, mpRect } from "./mpos.js";

const KEYS = ["sync", "rate", "css", "atlas", "transforms", "box", "render"];
const mkStats = () => {
  const z = () => Object.fromEntries(KEYS.map((k) => [k, 0]));
  const inst = mpvar.grade?.atlas?.instanced,
    uv = mpvar.grade?.atlas?.uvOffset;
  const tex = mpvar.mat_shader?.userData?.t;
  return {
    t0: performance.now(),
    firstMs: null,
    allMs: null,
    calls: z(),
    ms: z(),
    max: z(),
    o16: z(),
    clk: { gate: 0, pp: 0, sub: 0, fuse: 0, qMin: 1, qSum: 0, qN: 0 },
    atl: { tot: 0, key: 0, alloc: 0, paint: 0, dirty: 0, rev: 0, trim: 0, bleed: 0, lod: new Array(3).fill(0), mips: { "+0.25": 0, "+0.50": 0, "+1.00": 0, "+2.00": 0 }, shared: "0 pools / 0 saved", up: 0, vTex: tex?.version || 0 },
    gpu: { boxUp: 0, rgbUp: 0, uvUp: 0, vBox: inst?.instanceMatrix?.version || 0, vRgb: inst?.instanceColor?.version || 0, vUv: uv?.version || 0, ranges: [0, 0, 0] },
    bloom: new Array(4).fill(0),
  };
};
let st = mkStats(),
  orig = {},
  origFocus = null;

function sample(elap, k) {
  const g = mpvar.grade,
    t = mpvar.time;
  if (!t) return;
  if (k === "sync") {
    if (t.st.gate) st.clk.gate++;
    if (t.st.pingpong) st.clk.pp++;
    if (t.st.subsub) st.clk.sub++;
    if (t.st.flush.fuse === 0) st.clk.fuse++;
    st.clk.qMin = Math.min(st.clk.qMin, t.quality);
    st.clk.qSum += t.quality;
    st.clk.qN++;
  }
  if (!g?.rects) return;
  if (k === "transforms" && g.atlas?.instanced) {
    const inst = g.atlas.instanced,
      uv = g.atlas.uvOffset,
      gp = st.gpu;
    const vb = inst.instanceMatrix?.version || 0,
      vr = inst.instanceColor?.version || 0,
      vu = uv?.version || 0;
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
  const vt = mpvar.mat_shader?.userData?.t?.version || 0;
  if (vt !== st.atl.vTex) {
    st.atl.up += Math.max(1, vt - st.atl.vTex);
    st.atl.vTex = vt;
  }

  let key = 0,
    alloc = 0,
    paint = 0,
    dirty = 0,
    rev = 0,
    trim = 0,
    bleed = 0,
    lod = new Array(3).fill(0),
    mips = { "+0.25": 0, "+0.50": 0, "+1.00": 0, "+2.00": 0 },
    bl = new Array(4).fill(0);
  for (const r of g.rects.values()) {
    if (!r) continue;
    if (r.state & mpRect.ST_REVOKED) {
      rev++;
      continue;
    }
    if (r.state & mpRect.ST_KEYED) key++;
    if (r.major === "atlas") {
      if (r.state & mpRect.ST_CELL) alloc++;
      if (r.state & mpRect.ST_PAINTED) paint++;
      if (r.state & mpRect.ST_DIRTY) dirty++;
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
  const tot = g.major?.atlas?.size || 0;
  st.atl = { tot, key, alloc, paint, dirty, rev, trim, bleed, lod, mips, shared: `${pools} pools / ${saved} saved`, up: st.atl.up, vTex: st.atl.vTex };
  if (k === "rate") for (let i = 0; i < 4; i++) st.bloom[i] += bl[i];
  if (paint > 0 && st.firstMs === null) st.firstMs = elap;
  if (tot > 0 && paint + dirty >= tot && paint > 0 && st.allMs === null) st.allMs = elap;
}

function wrap(obj, k) {
  orig[k] = obj[k];
  const fn = function (...a) {
    const s = performance.now(),
      res = orig[k].apply(this, a),
      now = performance.now(),
      dt = now - s;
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
  "Test A: 60Hz (no bloom)": { delay: 16.666, bloom: false, reload: false, lag: false },
  "Test B: 125ms + BLOOM": { delay: 125, bloom: true, reload: false, lag: false },
  "Test C: 500ms Cold Reload": { delay: 500, bloom: false, reload: true, lag: false },
  "Test D: #lag Flood (8s)": { delay: 16.666, bloom: false, reload: false, lag: true, durationMs: 8000 },
};

const mpProbe = {
  active: false,
  guiFolder: null,
  reports: [],
  chaosTimer: null,
  ui: {
    preset: "Test A: 60Hz (no bloom)",
    durationMs: 4000,
    chaos: false,
    blurProof: true,
    run: () => mpProbe.battery({ durationMs: mpProbe.ui.durationMs, ...PRESETS[mpProbe.ui.preset], chaos: mpProbe.ui.chaos }),
    copy: () => mpProbe.copy(),
    clear: () => {
      mpProbe.reports.length = 0;
      console.log("[mpProbe] Cleared saved runs.");
    },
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
      if (mpvar.time) mpvar.time.slow = false;
      mpvar.renderer?.setPixelRatio?.(1);
    } else if (!on && origFocus) {
      document.hasFocus = origFocus;
      origFocus = null;
    }
  },
  startChaos() {
    this.stopChaos();
    this.chaosTimer = setInterval(() => {
      window.scrollTo({ top: Math.random() * Math.max(0, document.body.scrollHeight - window.innerHeight), behavior: "instant" });
      const els = document.querySelectorAll("[data-idx]");
      if (els.length) {
        const el = els[(Math.random() * els.length) | 0];
        el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
        if (Math.random() < 0.25) el.click();
      }
    }, 250);
  },
  stopChaos() {
    if (this.chaosTimer) {
      clearInterval(this.chaosTimer);
      this.chaosTimer = null;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  },
  attach() {
    if (this.active) this.restore();
    ["sync", "rate", "atlas", "transforms"].forEach((k) => wrap(mpos.step, k));
    ["css", "box"].forEach((k) => wrap(mpos.set, k));
    wrap(mpos.ux, "render");
    this.active = true;
    this.reset(false);
    this.attachGui();
    return this;
  },
  attachGui() {
    if (!mpvar.gui) return setTimeout(() => this.attachGui(), 250);
    if (this.guiFolder) this.guiFolder.destroy();
    const f = mpvar.gui.addFolder("Probe Battery");
    f.add(this.ui, "preset", Object.keys(PRESETS))
      .name("Regimen")
      .onChange((k) => {
        if (PRESETS[k]?.durationMs) this.ui.durationMs = PRESETS[k].durationMs;
      });
    f.add(this.ui, "durationMs", 1000, 15000, 1000).name("Duration (ms)").listen();
    f.add(this.ui, "chaos").name("Synthetic Scroll/Click");
    f.add(this.ui, "blurProof")
      .name("Blur-Proof Focus")
      .onChange((v) => this.setBlurProof(v));
    f.add(this.ui, "run").name("▶ Run Battery");
    f.add(this.ui, "copy").name("Copy All Runs (JSON)");
    f.add(this.ui, "clear").name("Clear Runs");
    this.guiFolder = f;
  },
  reset(reload = false) {
    st = mkStats();
    if (reload) mpvar.opt.update();
  },
  battery(opts = {}) {
    const ms = opts.durationMs ?? this.ui.durationMs ?? 4000;
    if (this.ui.blurProof) this.setBlurProof(true);
    if ("delay" in opts) {
      mpvar.opt.delay = mpvar.time.delay = opts.delay;
      mpos.ux.reflow({ type: "delay", value: opts.delay });
    }
    if ("bloom" in opts) mpvar.opt.bloom = opts.bloom;
    this.reset(Boolean(opts.reload));
    if (opts.lag) document.querySelector("#lag")?.click();
    if (opts.chaos) this.startChaos();
    console.log(`[mpProbe] ${ms}ms`, { delay: mpvar.opt.delay, bloom: mpvar.opt.bloom, lag: Boolean(opts.lag), chaos: Boolean(opts.chaos) });
    return new Promise((r) =>
      setTimeout(() => {
        this.stopChaos();
        this.report(ms);
        r(st);
      }, ms),
    );
  },
  report(durationMs = this.ui.durationMs) {
    const sec = Math.max(0.001, (performance.now() - st.t0) / 1000);
    const stages = KEYS.map((k) => ({ stage: k, calls: st.calls[k], hz: +(st.calls[k] / sec).toFixed(1), avgMs: st.calls[k] ? +(st.ms[k] / st.calls[k]).toFixed(3) : 0, maxMs: +st.max[k].toFixed(3), o16: st.o16[k], totMs: +st.ms[k].toFixed(1) }));
    const { vTex, ...atlClean } = st.atl;
    const atlas = { ...atlClean, upHz: +(st.atl.up / sec).toFixed(1), gpuUploads: `box=${st.gpu.boxUp} rgb=${st.gpu.rgbUp} uv=${st.gpu.uvUp}`, lastFloats: { box: st.gpu.ranges[0], rgb: st.gpu.ranges[1], uv: st.gpu.ranges[2] }, firstMs: st.firstMs, allMs: st.allMs };
    const clock = { delay: mpvar.time.delay, xformPerSync: +(st.calls.transforms / (st.calls.sync || 1)).toFixed(2), qAvg: +(st.clk.qSum / (st.clk.qN || 1)).toFixed(3), qMin: st.clk.qMin, clk: st.clk, bloom: { none: st.bloom[0], green: st.bloom[1], red: st.bloom[2], brown: st.bloom[3] } };
    console.table(stages);
    console.log("Atlas/GPU:", atlas);
    console.log("Clock/BLOOM:", clock);
    this.reports.push({ preset: this.ui.preset, durationMs, stages, atlas, clock });
    console.log(`[mpProbe] Saved run #${this.reports.length}.`);
  },
  copy() {
    if (!this.reports.length) this.report();
    navigator.clipboard?.writeText(JSON.stringify(this.reports));
    console.log(`[mpProbe] Copied ${this.reports.length} run(s) to clipboard.`);
  },
  restore() {
    this.stopChaos();
    this.setBlurProof(false);
    if (!this.active) return;
    ["sync", "rate", "atlas", "transforms"].forEach((k) => orig[k] && (mpos.step[k] = orig[k]));
    ["css", "box"].forEach((k) => orig[k] && (mpos.set[k] = orig[k]));
    if (orig.render) mpos.ux.render = orig.render;
    this.active = false;
  },
};
window.mpProbe = mpProbe;
mpProbe.attach();
export { mpProbe };
