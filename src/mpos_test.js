import * as THREE from "three/webgpu";
import { mpos, mpvar, Rect } from "./mpos.js";

const KEYS = ["sync", "rate", "css", "atlas", "transforms", "box", "render"];
const TEMPLATES = ["xml_suite.html", "xml_track.html", "xml_guide.html", "xml_adslot.html"];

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
    },
    gpu: { boxUp: 0, rgbUp: 0, uvUp: 0, vBox: inst?.instanceMatrix?.version || 0, vRgb: inst?.instanceColor?.version || 0, vUv: uv?.version || 0, ranges: [0, 0, 0] },
    bloom: new Array(4).fill(0),
    dirtyT0: new Map(),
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

  const now = performance.now();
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
    if (r.state & Rect.ST_REVOKED) {
      rev++;
      st.dirtyT0.delete(r.idx);
      continue;
    }
    if (r.state & Rect.ST_KEYED) key++;
    if (r.major === "atlas") {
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
  const tot = g.major?.atlas?.size || 0;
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
  "Test A: 60Hz (no bloom)": { delay: 16.666, bloom: false, reload: false, lag: false, flood: 0 },
  "Test B: 125ms + BLOOM": { delay: 125, bloom: true, reload: false, lag: false, flood: 0 },
  "Test C: 500ms Cold Reload": { delay: 500, bloom: false, reload: true, lag: false, flood: 0 },
  "Test D: #lag Flood (8s)": { delay: 16.666, bloom: false, reload: false, lag: true, flood: 0, durationMs: 8000 },
  "Test E: Dynamic Flood (500)": { delay: 16.666, bloom: true, reload: false, lag: false, flood: 500, durationMs: 5000 },
};

const doTest = {
  active: false,
  guiFolder: null,
  reports: [],
  chaosTimer: null,
  ui: {
    template: "xml_suite.html",
    preset: "Test A: 60Hz (no bloom)",
    durationMs: 4000,
    chaos: false,
    seed: 1337,
    blurProof: true,
    run: () =>
      doTest.battery({
        template: doTest.ui.template,
        durationMs: doTest.ui.durationMs,
        ...PRESETS[doTest.ui.preset],
        chaos: doTest.ui.chaos,
        seed: doTest.ui.seed,
      }),
    runAllTemplates: () => doTest.suite(),
    copy: () => doTest.copy(),
    clear: () => {
      doTest.reports.length = 0;
      document.getElementById("mp-flood-host")?.remove();
      console.log("[doTest] Cleared saved runs.");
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
  spawnFlood(count = 500) {
    const root = mpvar.grade?.el || document.querySelector("main");
    if (!root || !mpvar.grade) return;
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
      // 75% identical cards per bucket to exercise shared-cell copy-on-write; 25% unique
      const sharedBucket = rand() < 0.75 ? i % 8 : i;
      const bg = palette[sharedBucket % palette.length];
      card.style.cssText = `width:48px;height:32px;background:${bg};color:#fff;font:10px monospace;padding:2px;`;
      card.textContent = `N#${sharedBucket}`;
      host.appendChild(card);
    }
    root.appendChild(host);
    mpos.mod.add(host, { grade: mpvar.grade });
  },
  startChaos(seed = this.ui.seed) {
    this.stopChaos();
    const rand = mulberry32(seed);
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
    const f = mpvar.gui.addFolder("Tests");
    f.add(this.ui, "template", TEMPLATES)
      .name("template")
      .onChange(async (tpl) => {
        mpvar.opt.request = tpl;
        await mpvar.tool.load(tpl, { io: "xml", node: "main" });
        await mpos.mod.add();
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
    f.add(this.ui, "run").name("run");
    f.add(this.ui, "runAllTemplates").name("run all 4 templates");
    f.add(this.ui, "copy").name("copy (JSON)");
    f.add(this.ui, "clear").name("clear");
    this.guiFolder = f;
    f.close();
  },
  reset(reload = false) {
    st = mkStats();
    if (reload) mpvar.opt.update();
  },
  async battery(opts = {}) {
    const ms = opts.durationMs ?? this.ui.durationMs ?? 4000;
    if (this.ui.blurProof) this.setBlurProof(true);
    if (opts.template && opts.template !== mpvar.opt.request) {
      mpvar.opt.request = opts.template;
      await mpvar.tool.load(opts.template, { io: "xml", node: "main" });
      await mpos.mod.add();
    }
    if ("delay" in opts) {
      mpvar.opt.delay = mpvar.time.delay = opts.delay;
      mpos.ux.reflow({ type: "delay", value: opts.delay });
    }
    if ("bloom" in opts) mpvar.opt.bloom = opts.bloom;
    this.reset(Boolean(opts.reload));
    if (opts.flood > 0) this.spawnFlood(opts.flood);
    if (opts.lag) document.querySelector("#lag")?.click();
    if (opts.chaos) this.startChaos(opts.seed ?? this.ui.seed);
    console.log(`[doTest] ${opts.template || mpvar.opt.request} | ${ms}ms, {
delay: mpvar.opt.delay,
bloom: mpvar.opt.bloom,
flood: opts.flood || 0,
lag: Boolean(opts.lag),
chaos: Boolean(opts.chaos),
seed: opts.seed ?? this.ui.seed,
}`);
    return new Promise((r) =>
      setTimeout(() => {
        this.stopChaos();
        this.report(ms, opts);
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
    const atlas = {
      ...atlClean,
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
      delay: mpvar.time.delay,
      xformPerSync: +(st.calls.transforms / (st.calls.sync || 1)).toFixed(2),
      qAvg: +(st.clk.qSum / (st.clk.qN || 1)).toFixed(3),
      qMin: st.clk.qMin,
      clk: st.clk,
      bloom: { none: bNone, green: bGreen, red: bRed, brown: bBrown },
    };
    console.table(stages);
    console.log("Atlas/GPU:", atlas);
    console.log("Clock/BLOOM:", clock);
    this.reports.push({
      template: opts.template || mpvar.opt.request,
      preset: this.ui.preset,
      seed: opts.seed ?? this.ui.seed,
      durationMs,
      stages,
      atlas,
      clock,
    });
    console.log(`[doTest] Saved run #${this.reports.length}.`);
  },

  copy() {
    if (!this.reports.length) this.report();
    navigator.clipboard?.writeText(JSON.stringify(this.reports));
    console.log(`[doTest] Copied ${this.reports.length} run(s) to clipboard.`);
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
window.doTest = doTest;
doTest.attach();
export { doTest };
