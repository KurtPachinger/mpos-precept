/**
 * @file Core Sync
 * @author KuThPa
 */

//import "./mpos.css"
import { doLoad } from "./mpos_load.js";
import { toRange, toMay, toBundle } from "./mpos_part.js";

import * as THREE from "three/webgpu";
import { attribute, uv, texture, uniform, instanceColor, mix, vec4, add, mul, div, positionWorld, modelWorldMatrix, clamp, float, fwidth, min, floor, abs } from "three/tsl";

import { MapControls } from "./vendor/three/examples/jsm/controls/MapControls.js";
import { CSS3DRenderer, CSS3DObject } from "./vendor/three/examples/jsm/renderers/CSS3DRenderer.js";
import { GUI } from "./vendor/three/examples/jsm/libs/lil-gui.module.min.js";
import Stats from "./vendor/three/examples/jsm/libs/stats.module.js";

//import * as htmlToImage from '/src/vendor/html-to-image.js';
//const { toSvg, getFontEmbedCSS } = htmlToImage;
//import { toSvg, toCanvas, getFontEmbedCSS } from '/src/vendor/html-to-image.js' // BUG: > 11.11 getFontEmbed

const mpvar = {
  batch: 0,
  cache: new Map([["onBeforeRender", {}]]),

  time: (() => {
    const texFloorMs = 1000 / 60;
    let budgetMs = 1000 / 60;
    let delayMs = 500;
    let lastGateMs = 0;
    let lastTexMs = 0;
    let workStartMs = 0;
    let lastWorkMs = 0;

    function time(now = performance.now(), advance = true) {
      if (advance) workStartMs = now;
      const elapsedMs = now - lastGateMs;
      const sinceTexMs = now - lastTexMs;

      const gate = budgetMs <= texFloorMs ? true : elapsedMs >= budgetMs * 0.9;
      const ratio = lastWorkMs > 0 ? texFloorMs / lastWorkMs : 1;
      const quality = Math.max(0.125, Math.min(1, +ratio.toFixed(3)));

      const subsub = !gate && quality >= 0.4 && lastWorkMs < texFloorMs;
      const pingpong = gate && sinceTexMs >= texFloorMs * 0.85;

      if (advance && gate) {
        lastGateMs = now;
        time.due("fuse", 1000, now);
        if (pingpong) lastTexMs = now;
      }

      time.now = now;
      time.quality = quality;
      time.st.gate = gate;
      time.st.subsub = subsub;
      time.st.pingpong = pingpong;
      return gate;
    }

    return Object.assign(time, {
      now: 0,
      quality: 1,
      slow: false,
      st: { gate: false, subsub: false, pingpong: false, flush: { fuse: 0 } },
      get delay() {
        return delayMs;
      },
      set delay(val) {
        delayMs = !val || val <= 0 ? 0 : val < 1 ? val * 1000 : val;
        budgetMs = delayMs > 0 ? Math.min(Math.max(delayMs, 1000 / 480), 1000) : 1000 / 60;
      },
      reset() {
        lastGateMs = lastTexMs = lastWorkMs = workStartMs = 0;
        time.st.flush.fuse = 0;
      },
      due(key = "fuse", spanMs = 1000, now = time.now) {
        const deadline = time.st.flush[key];
        if (deadline === 0) {
          time.st.flush[key] = now + spanMs;
          return false;
        }
        if (!deadline || now >= deadline) {
          time.st.flush[key] = 0;
          return true;
        }
        return false;
      },
      commit() {
        if (workStartMs > 0) {
          const sample = performance.now() - workStartMs;
          lastWorkMs = lastWorkMs > 0 ? lastWorkMs * 0.5 + sample * 0.5 : sample;
          workStartMs = 0;
        }
      },
    });
  })(),

  fov: { basis: 1024, dpr: 1, width: window.innerWidth, height: window.innerHeight, z: 8 },
  // 1. In mpvar.opt (around line 105):
  opt: {
    request: "xml_suite.html",
    selector: "main",
    custom: "media/tetrix.svg",
    depth: 8,
    inPolar: 4,
    arc: 0.0,
    delay: 500, //16.666
    bloom: false,
    pointer: false,

    /**
     * GUI adds element or custom pointer, with options
     */
    update: function () {
      let selector = this.selector;
      const options = { depth: this.depth };

      if (this.selector === "custom") {
        // Document from URI (CORS?)
        if (this.custom.startsWith("//") || this.custom.startsWith("http")) {
          //|| this.custom === "#fragment"
          // "#custom template"
          selector = "#custom object";
          options.custom = this.custom;
        } else {
          selector = this.custom;
        }
      }

      mpos.mod.add(selector, options);
    },
  },
  geo: new THREE.BoxGeometry(1, 1, 1, 2, 1, 1),
  mat: new THREE.MeshBasicMaterial({ color: "cyan" }),
  mat_shape: new THREE.MeshBasicMaterial({
    alphaHash: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }),
  mat_line: (() => {
    const m = new THREE.MeshBasicNodeMaterial();
    const u = uv();
    const fw = mul(fwidth(u), 3.0);
    const isEdge = min(u.x, float(1.0).sub(u.x))
      .lessThan(fw.x)
      .or(min(u.y, float(1.0).sub(u.y)).lessThan(fw.y));
    const isCross = abs(u.x.sub(0.5))
      .lessThan(mul(fw.x, 0.125))
      .or(abs(u.y.sub(0.5)).lessThan(mul(fw.y, 0.125)));
    const alpha = mix(mix(float(0.0), float(0.15), isCross), float(0.75), isEdge);
    m.fragmentNode = vec4(instanceColor, alpha);
    m.transparent = true;
    m.depthWrite = false;
    return m;
  })(),

  mat_shader: (() => {
    const atlasMap = texture(new THREE.Texture());
    const atlasSize = uniform(1.0);
    const texSize = uniform(512.0);
    const flashMix = uniform(0);
    const uvOffsetAttr = attribute("uvOffset", "vec3");

    const cellPx = floor(mul(uvOffsetAttr.z, div(texSize, atlasSize)));
    const scaledUv = div(mul(uv(), cellPx), texSize);
    const vUv = add(uvOffsetAttr.xy, scaledUv);

    const mat = new THREE.MeshBasicNodeMaterial();
    mat.transparent = true;
    // fragmentNode outputs exact texture sample when flashMix=0, or blends instanceColor when opt.bloom is active
    const sampled = atlasMap.sample(vUv);
    mat.fragmentNode = mix(sampled, vec4(instanceColor, sampled.a), mul(flashMix, 0.5));
    mat.userData.mapNode = atlasMap;
    mat.userData.atlasSizeNode = atlasSize;
    mat.userData.flashNode = flashMix;
    mat.userData.texSizeNode = texSize;
    return mat;
  })(),
  tool: {
    /**
     * Equivalent coercion
     * @param {*} value primary operator
     * @param {Object} opts lambda access mode: avg, deep, diff
     * @returns {(Boolean|Number)} equality or equivalent precision
     */
    eq: function (value, opts = {}) {
      let equals = true;
      const epsilon = opts.epsilon ?? 3;
      function dec(v, eps = epsilon) {
        // to decimal precision
        const numeric = typeof v === "number" && !isNaN(v) && isFinite(v);
        return numeric ? +v.toFixed(eps) : v;
      }

      if ("diff" in opts) {
        const A = value;
        const B = opts.diff;

        if (A === null || B === null || typeof A !== "object" || typeof B !== "object") {
          // Primitive / scalar comparison (numbers rounded to epsilon)
          equals = dec(A) === dec(B);
        } else if (opts.string) {
          // string === string
          equals = JSON.stringify(A) === JSON.stringify(B);
        } else {
          // keys === keys
          for (const key in A) {
            equals = key in B ? dec(A[key]) === dec(B[key]) : false;
            if (!equals) break;
          }
        }
      } else if (opts.avg) {
        // simple moving average
        const avg = opts.avg;
        const acc = avg.average + (value - avg.average) / (1 + avg.count);
        avg.average = acc;
        avg.count++;
      } else {
        // numeric precision
        equals = dec(value, epsilon);
      }

      return equals;
    },

    /**
     * Count nested elements which match precept.allow
     * @param {HTMLElement} element target for depth count
     * @param {Object} opts traversal
     * @returns {{root:Number,slot:Number}} count ancestors and descendents
     */
    march: function (element, opts = {}) {
      const { grade, opt } = opts.mpvar;
      const depth = grade?.depth || opts.depth || opt.depth;

      // z relative to root(s) and slot depth(s)
      let inner = element;
      const outer = grade?.el || document.querySelector(opt.selector) || document.body;
      const m = { root: 0, slot: 0 };
      while (m.root < 32 && inner && inner.parentElement && !inner.isSameNode(outer)) {
        m.root++;
        inner = inner.parentElement.closest(opts.precept.allow);
      }

      m.slot = depth - m.root;

      return m;
    },
    /**
     * Add a helper to visualize raymarch fundamentals in development
     * @param {HTMLElement} element parent to append chains
     * @param {Object} opts link count and symbol to append on last
     * @returns {HTMLElement} nested mp nodes
     */
    chain: function (element, opts = {}) {
      // chain of elements to count
      let nodeName = opts.nodeName || "mp";
      let chains = document.createElement(nodeName);
      chains.classList.add("mp-allow", "march");
      let last = chains;
      while (--opts.count > 0) {
        let chain = document.createElement(nodeName);
        chain.classList.add("mp-allow", "p");
        if (opts.count % 2 === 0) {
          chain.classList.add("odd");
        }
        // path scatter sample (no pointerevents)
        chain.innerHTML += `<mp class="k">${opts.count}</mp>`;

        last.append(chain);
        last = chain;
      }

      last.classList.add("last");
      last.append(opts.symbol || "");
      if (element) element.prepend(chains);

      return chains;
    },
    /**
     * Resource search or load
     * @param {*} terms Node, data-idx, label
     * @param {{io:String,node:Object}} opts io mode and node target
     * @returns {{terms:Array,rects:Object,o:Object}} sparse array
     */
    omni: function (terms, opts = {}) {
      const grade = opts.grade || mpvar.grade;
      // Get Element(s) and rect(s)
      // options: sort, poll, callback, find/load?
      // o[delist,enlist], .. children

      const omni = { terms: terms instanceof Array ? terms : [terms], rects: {}, o: { count: 0, time: performance.now() } };

      for (let i = 0; i < omni.terms.length; i++) {
        let term = omni.terms[i];

        //invalid, element, queryselector, dataid
        if (term === undefined) {
          // bad selector
          continue;
        } else if (opts.node || opts.io) {
          // load [node, io] term(s) path from async
          let load = {};
          ["node", "io"].forEach((o) => {
            load[o] = opts[o] instanceof Array ? opts[o][i] : opts[o];
          });
          mpvar.tool.load(v, { node: load.node, io: load.io });
        } else {
          let idx;
          if (term instanceof Rect) {
            // expected query but got rect
            // o[delist,enlist] {...children} ?
            continue;
          } else if (term instanceof HTMLElement) {
            // Element
            idx = term.dataset["idx"];
          } else if (isFinite(term)) {
            let el = document.querySelector("[data-idx='" + term + "']");
            if (el) {
              omni.terms[i] = el;
              // attribute [data-idx]
              idx = term;
            }
          } else if (!isFinite(term)) {
            // term may be selector/multiselector, 2d/3d
            const omni3d = ["atlas", "other", "first", "last"];
            const omni2d = ["mp", "img", "div", "li", "p", "[data-idx]", "*"];

            if (omni3d.includes(term)) {
              // select rect (major or position)
              let rect;
              if (["atlas", "other"].includes(term)) {
                // major
                rect = grade.major[term];
              } else {
                // position
                const rects = Array.from(grade.rects);
                const position = term === "first" ? 0 : rects.length - 1;
                rect = rects[position][1];
              }
              // KEY
              omni.rects[term] = rect;
            } else {
              // select element (multiple or single)
              // NOTE: omni2d is the selector regex
              term = omni2d.includes(term) ? document.querySelectorAll(term) : document.querySelector(term);
              if (term instanceof NodeList || term instanceof HTMLElement) {
                // KEY
                omni.terms[i] = term;
                if (!term.length) term = [term];
                term.values().forEach((t) => {
                  idx = t.dataset["idx"];
                  if (idx) omni.rects[idx] = grade.rects.get(idx.toString());
                });
              }
            }
          }

          // KEY: rect from attribute [data-idx]
          if (isFinite(idx)) omni.rects[idx] = grade.rects.get(idx.toString());

          // ...callbacks
        }
      }

      //omni.terms = omni.terms.filter(term => {
      //  let ok = (term instanceof HTMLElement && omni.o.count++)
      //  return ok
      //})

      omni.o.time = performance.now() - omni.o.time;

      return omni;
    },
    /**
     * Load to or from a resource, or poll for object key
     * @param {(String|Object)} packet data resource
     * @param {{io:String,node:Object}} opts io mode and node target
     * @returns {Promise} response
     */
    load: function (packet, opts = {}) {
      // media io
      if (!opts.node) {
        const err = ["NO OPTS NODE", packet, opts];
        return opts.reject ? opts.reject(err) : Promise.reject(err);
      }

      if (opts.io === "xml") {
        // document fragment
        return fetch(`${import.meta.env.BASE_URL}${packet}`)
          .then((response) => response.text())
          .then(async (html) => {
            if (mpvar.grade) await mpvar.tool.end(mpvar.grade, "grade");
            document.querySelector(opts.node).innerHTML = html;
          })
          .catch((error) => {
            console.error("fetch error:", error);
          });
      } else if (opts.io === "src") {
        // offscreen quad
        opts.node.onload = (e) => opts.resolve(e);
        opts.node.onerror = (e) => opts.reject(e);
        opts.node.setAttribute(opts.attribute, packet);
      } else {
        // polling obj["key"]
        let retry = 10;
        const poll = setInterval(() => {
          const target = typeof opts.node === "string" ? opts.mpvar?.grade?.rects.get(opts.node) : opts.node;
          const key = target?.[packet];
          if (target.inPolar < 3) console.log(["OOB no", packet, "in", target?.idx].join(" "));
          if (key || retry < 1) {
            clearInterval(poll);
            opts.resolve(key || null);
          }
          retry--;
        }, 250);
      }
    },

    /**
     * Compare current values to initial (unset) expectation
     * @param {String} type feature to test
     * @param {{node:HTMLElement,capture:HTMLElement}} opts supersets
     * @returns {Boolean} presence of feature
     */
    diffs: Object.assign(
      function diffs(type, opts = {}) {
        let differ = false;
        const { rect } = opts;
        const style = rect.css.style || rect.el.style; // computed, or direct (if not priority)

        //
        // Different from baseline (default generic primitive)

        if (type === "rect") {
          // WARNING: bipolar feature test... not to be passed to ux.u?
          // force flush, similar to syncFPS===0 (but saved rect)
          // - NO ATLAS CELL (UX.CHANGE/PRIOR) AND MUST SET: frame:-1 :
          // - NO SIZE ELEMENT AND MUST SET: ATLAS?
          differ = !rect.el.clientWidth || !rect.el.clientHeight;
          // NOTE: opts.whitelist quirks ( || el.matches("a, img, object, span, xml, :is(:empty)" )
        } else if (type === "matrix") {
          // NOTE: style source may re-prioritize by accumulating frames
          const newFrame = rect.frame === -1;

          // some epsilon of tolerance (px vs subpixels): near eps 0.05 and toFixed(1)
          const newTransform = Math.abs(rect.bound.width - rect.bound.box.width) > 2 || Math.abs(rect.bound.height - rect.bound.box.height) > 2;

          // newTranslate cannot be easily inferred from cascade, top/right/bottom/left
          differ = newFrame || newTransform || (style.transform && style.transform !== "none");
        } else if (type === "tween") {
          // NOTE: loose definition (...transform, filter, overlay, allow-discrete)
          differ = (!/^0s(, 0s)*$/.test(style.transitionDuration) && style.transitionProperty !== "none") || (style.animationName !== "none" && style.animationPlayState === "running");
        } else if (type === "flow") {
          // NOTE: if position overflows scrollOffset, canvas may not draw
          differ = style.zIndex >= 9 && (style.position === "fixed" || style.position === "absolute");
        } else if (type === "phase" && rect.css) {
          // NOTE: get :pseudo capture once per frame for all rects
          let capture = opts.capture;
          if (!capture) {
            // deepest :pseudo match cache ref (to avoid per-element / per-frame)
            const root = rect.el.parentElement || document.body; // NOTE: document.body is excessive, but may prevent error in a loop
            capture = diffs.capture;
            capture.hover = root.querySelector(":hover:not(:has(:hover))");
            capture.active = root.querySelector(":active:not(:has(:active))");
            capture.focus = root.querySelector("[data-idx]:focus");
          }

          // NOTE: pseudo (or unset prior frame) enqueued for atlas
          differ = rect.major === "atlas" && rect.minor !== "child" && (rect.el === capture.hover || rect.el === capture.active || rect.el === capture.focus);
        }

        //
        // WARNING: direct update to rect
        // ?? duplicate access get/set per frame ??
        if (rect.ux) differ ? rect.ux.u.add(type) : rect.ux.u.delete(type);

        if (opts.node) {
          // TODO: node may be set manually
          // check on tail, so other updates (like pseudo) bubble to queue
          differ = differ || opts.node.classList.contains("mp-diff");
        }

        return differ;
      },
      {
        capture: { hover: null, active: null, focus: null },
      },
    ),

    /**
     * Distance from camera to target or origin
     * @param {Object} distance Object3D target
     * @returns {Number} pixel range
     */
    dpr: function (distance) {
      const { fov, camera, grade } = mpvar;
      // TODO: could be used for anisotropy
      const planeZ = grade?.group.position.z || 0;
      const sample = distance || Math.abs(camera.position.z - planeZ);
      const eDPI = (fov.basis * 0.78) / Math.max(sample, 1);

      fov.dpr = Math.max(Math.min(eDPI, 2), 0.125);
      return fov.dpr;
    },

    /**
     * Map() => Array[]: for access by index, reverse-order, or other positional query
     * @param {Object} object
     * @returns {Array}
     */
    resort(object) {
      const array = [];
      Array.from(object)
        .flat()
        .forEach((rect) => {
          if (rect.el) array.push(rect.el);
        });
      return array;
    },
    /**
     * Dispose of uncached resources in DOM and THREE
     * @returns {Promise<string>} complete
     */
    // In mpvar.tool:
    // In mpvar.tool (no new keys added to mpvar.tool):
    end: (() => {
      function dispose(obj) {
        if (!obj) return;
        if (obj.animate?.gif) {
          obj.animate.gif = obj.animate.gifCtx = obj.animate.cache = null;
        }
        const isCached = Boolean(obj.userData?.cache);
        if (!isCached && obj.geometry && !obj.geometry.userData?.cache) {
          obj.geometry.dispose();
        }
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat || mat.userData?.cache) continue;
            for (const val of Object.values(mat)) {
              if (val?.isTexture && !val.userData?.cache) val.dispose();
            }
            if (mat.userData?.mapNode?.value?.isTexture && !mat.userData.mapNode.value.userData?.cache) {
              mat.userData.mapNode.value.dispose();
            }
            mat.dispose();
          }
        }
      }

      return function end(grade = mpvar.grade, mode = "grade", target) {
        const { scene } = mpvar;

        switch (mode) {
          case "revoke": {
            if (!grade) return Promise.resolve("no grade");

            // Support either an explicit single rect/idx target OR the batch grade.major.revoke Set
            const targets = target !== undefined ? [typeof target === "object" ? target.idx : target] : grade.major.revoke;

            for (const idx of targets) {
              if (idx === undefined || idx === null) continue;
              const key = idx.toString();
              const r = grade.rects.get(key);
              if (r) {
                if (r.obj) {
                  if (r.obj.isCSS3DObject) r.obj.element?.remove();
                  r.obj.traverse(dispose);
                  r.obj.removeFromParent();
                  r.obj = null;
                }
                if (r.uv?.w && grade.atlas?.ctx) {
                  const mm = grade.atlas.uv[r.uv.mip];
                  if (mm && !r.uv.sharedKey) grade.atlas.ctx.clearRect(r.uv.x, r.uv.y, mm.map, mm.map);
                  r.uv.w = 0;
                  r.uv.slots = null;
                }
                r.el?.removeAttribute?.("data-idx");
              }
              grade.major.atlas.delete(key);
              grade.major.other.delete(key);
              grade.rects.delete(key);
            }

            if (target === undefined) grade.major.revoke.clear();
            return Promise.resolve("revoked");
          }

          case "init": {
            mpos.ux.oIntersect?.disconnect();
            mpos.ux.oResize?.disconnect();
            mpos.ux.timers.clear("delay");
            mpvar.worker?.terminate();
            mpvar.gui?.destroy();
            window.stats?.dom?.remove();
            document.getElementById("mp")?.remove();
            mpvar.renderer?.dispose();
            mpvar.cache.clear();
            // falls through to full "grade" cleanup below
          }

          case "grade":
          default: {
            if (grade) grade.wait = false;
            // 1. Abort template timers/listeners & run foreign unload hooks stored in mpvar.cache
            grade?.abort?.abort();

            const obr = mpvar.cache.get("onBeforeRender");
            if (obr) {
              for (const k of Object.keys(obr)) delete obr[k];
            }
            for (const [key, entry] of mpvar.cache) {
              if (key.startsWith("foreign_")) {
                try {
                  entry.unload?.();
                } catch (err) {
                  console.warn("unload:", key, err);
                }
                mpvar.cache.delete(key);
              }
            }

            // 2. Dispose non-DOM foreign Object3Ds (e.g. adslot cubes, custom passes) & grade.group
            const roots = [grade?.foreign, grade?.group].filter(Boolean);
            if (!roots.length && scene) roots.push(...scene.children.filter((obj) => obj.isGroup));
            for (const root of roots) {
              root.traverse(dispose);
              root.removeFromParent();
            }

            // 3. Restore baseline mpvar.opt so previous template overrides don't bleed forward
            if (mpvar.optDefaults) {
              Object.assign(mpvar.opt, mpvar.optDefaults);
              if (mpvar.uCurve) mpvar.uCurve.value = mpvar.opt.arc;
              mpvar.time.delay = mpvar.opt.delay;
            }

            if (grade?.el?.querySelectorAll) {
              grade.el.querySelectorAll("[data-idx]").forEach((el) => el.removeAttribute("data-idx"));
              grade.el.removeAttribute("data-idx");
            }
            if (grade) {
              mpvar.rendererCSS?.domElement.querySelectorAll(`[data-batch="${grade.batch}"]`).forEach((el) => el.remove());
              grade.atlas?.canvas?.remove?.();
              grade.atlas?.drain?.queue.clear();
              grade.atlas?.shared?.clear();
              ["atlas", "other", "queue", "revoke"].forEach((k) => grade.major[k].clear());
              grade.major.text = new WeakMap();
              grade.rects.clear();
              grade.hasCSS3D = false;
              grade.capture.hover = grade.capture.active = grade.capture.focus = null;
            }

            mpos.mod.precept.simhash.oMutate?.disconnect();
            mpos.ux.timers.clear("reflow");

            const { diffs } = mpvar.tool;
            diffs.capture.hover = diffs.capture.active = diffs.capture.focus = null;

            const { events } = mpos.ux.raycast;
            events.atlas.length = 0;
            events.other.clear();
            events.synthetic.rect = events.synthetic.uv = null;

            return Promise.resolve("clear");
          }
        }
      };
    })(),

    /**
     * Resize dimensions to constrain long edge
     * @param {Number} width x/cols
     * @param {Number} height y/rows
     * @param {Number} thumb reduced size
     */
    pyr: function (width, height, thumb = 16) {
      // Reduce image to thumbnail
      let cols = width;
      let rows = height;
      const longEdge = Math.max(cols, rows);

      // limit short edge
      if (longEdge > thumb && thumb > 0) {
        const scale = thumb / longEdge;
        cols = Math.max(1, Math.round(cols * scale));
        rows = Math.max(1, Math.round(rows * scale));
      }

      return [cols, rows];
    },
  },
};

const mpos = {
  /**
   * Access mpvar scope
   * @param {String} tool key map
   * @param {*} value tool parameter
   * @param {Object} opts tool lambda access
   * @returns {(Object|Promise)}
   */
  fnVar: function (tool, value, opts = {}) {
    if (value === null || value === undefined) {
      console.log(tool + ": bad value");
      return;
    }

    // filter user scope access
    const whitelist = ["batch", "cache", "camera", "controls", "fov", "grade", "gui", "opt", "renderer", "scene"];
    opts.mpvar = Object.fromEntries(Object.entries(mpvar).filter(([key]) => whitelist.includes(key)));

    opts.value = value;
    switch (tool) {
      case "march":
        opts.precept = this.mod.precept;
        break;
      default:
      // opts.grade = ?
    }

    // tool access
    if (["march", "chain"].includes(tool) && typeof value === "string") {
      // TODO: test omni to (1) find Object3D (2) march/chain DOM selector/element
      value = document.querySelector(value);
    }

    const fnvar = mpvar.tool[tool];
    if (!fnvar) return "no fnVar";

    // Async wrapper: runs when tool is "load" or caller passes { async: true }
    if (opts.async || tool === "load") {
      return new Promise((resolve, reject) => {
        opts.resolve = (val) => {
          console.log("fnVar:" + tool, opts.value, val);
          resolve(val);
        };
        opts.reject = reject;
        const res = fnvar(value, opts);
        if (res !== undefined) opts.resolve(res);
      });
    }

    const response = fnvar(value, opts);
    console.log("fnVar:" + tool, opts.value, response);
    return response;
  },

  /**
   * Initialize: scene, renderer, camera, controls, gui
   * @param {Object} opts proxy environment
   * @returns {Object} opts
   */
  init: async function (opts = {}) {
    const { opt, fov } = mpvar;
    if (mpvar.renderer) await mpvar.tool.end(mpvar.grade, "init");

    // WebWorker...
    mpvar.worker = new Worker("worker.js");
    mpvar.worker.onmessage = (e) => {
      const result = e.data;
      console.log("WW message:", result);
    }; // -->

    // Mode: proxy or standalone
    const proxy = !!(opts.scene && opts.renderer && opts.camera);

    mpvar.scene = opts.scene || new THREE.Scene();
    mpvar.scene.autoUpdate = mpvar.scene.matrixAutoUpdate = mpvar.scene.matrixWorldAutoUpdate = false;

    mpvar.renderer =
      opts.renderer ||
      new THREE.WebGPURenderer({
        canvas: opts.config?.renderer,
        //forceWebGL: true,
        alpha: false,
        outputBufferType: THREE.UnsignedByteType,
        //reversedDepthBuffer: true,
      });

    await mpvar.renderer.init();

    //const promise = new Promise((resolve, reject) => {
    mpvar.renderer.setPixelRatio(1);
    const domElement = mpvar.renderer.domElement;
    opts.host = proxy ? domElement.parentElement : document.body;

    fov.width = opts.host.offsetWidth;
    fov.height = opts.host.offsetHeight;
    fov.basis = (fov.width + fov.height) / 2;

    mpvar.camera = opts.camera || (opts.config?.camera === "Orthographic" ? new THREE.OrthographicCamera(fov.width / -2, fov.width / 2, fov.height / 2, fov.height / -2, fov.z / 2, fov.basis ** 1.78) : new THREE.PerspectiveCamera(45, fov.width / fov.height, fov.z / 2, fov.basis ** 1.78));
    //mpvar.camera = opts.camera || new THREE.OrthographicCamera(fov.width / -2, fov.width / 2, fov.height / 2, fov.height / -2, 8, 1000)

    // Stage injection
    const template = document.createElement("template");
    template.innerHTML = `
      <section id="mp">
        <div id="custom" class="tool mp-offscreen">
          <object alt="OSC"></object>
          <!-- iframe, template -->
        </div>
        <aside id="atlas" class="tool">
          <!--<canvas></canvas>-->
          <hr id="caret" />
        </aside>
        <div id="css3d"></div>
      </section>`;

    opts.host.appendChild(template.content);
    const host = proxy ? opts.host : document.getElementById("mp");
    host.classList.add("mp-block");
    mpvar.caret = host.querySelector("#caret");

    mpvar.camera.layers.enableAll();
    if (!proxy) {
      mpvar.camera.position.z = fov.basis * 0.78;
      mpvar.renderer.setSize(fov.width, fov.height);
      host.appendChild(domElement);
      //mpvar.renderer.setClearColor(0x00ff00, 0);
    }

    // Helpers
    const axes = new THREE.AxesHelper(99);
    mpvar.scene.add(axes);
    const gridHelper = new THREE.GridHelper(window.screen.width, 4, 0xd0d0d0, 0xf0f0f0);
    gridHelper.rotateX(3.14 / 2);
    gridHelper.position.set(window.screen.width / 2, -window.screen.width / 2, 0);
    mpvar.scene.add(gridHelper);

    // CSS3D
    const css3d = document.getElementById("css3d");
    mpvar.rendererCSS = new CSS3DRenderer();
    mpvar.rendererCSS.setSize(fov.width, fov.height);
    css3d.appendChild(mpvar.rendererCSS.domElement);
    css3d.querySelectorAll("div").forEach((el) => el.classList.add("mp-block"));

    // Controls
    const controls = new MapControls(mpvar.camera, domElement);
    controls.screenSpacePanning = true;
    controls.maxDistance = fov.basis * 8;
    // center position
    const halfHeight = -(fov.height / 2);
    mpvar.camera.position.setY(halfHeight + 0.125);
    controls.target.setY(halfHeight);
    controls.update();
    mpvar.controls = controls;

    // Light
    const light = new THREE.DirectionalLight(0xffffff, 4, 1024, 2);
    light.position.set(0, 0, 128);
    light.castShadow = true;
    mpvar.scene.add(light);

    // Events
    const ux = mpos.ux;
    // bitmask targets
    ux.raycast.raycaster.layers.set(2);

    // window, scene, raycaster
    controls.addEventListener("change", ux.render, false);

    const events = ["pointerdown", "pointermove", "click"];
    events.forEach((event) => {
      domElement.addEventListener(event, ux.event, false);
    });

    // User Events: window layout shift
    window.addEventListener("scroll", ux.reflow, false);

    const callback = function (entries, observer) {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          observer.unobserve(entry.target);
          ux.reflow(entry);
        }
      });
    };

    ux.oIntersect = new IntersectionObserver(callback, {
      // relax view threshold
      scrollMargin: "50% 25%",
      threshold: [0.25, 0.5],
    });

    // detect for renderer, not graded DOMElement
    mpos.ux.oResize = new ResizeObserver((entries) => ux.reflow({ type: "resize" }));
    mpos.ux.oResize.observe(host);

    // User Events: cloned CSS
    //const cloneCSS = mp.querySelector("#css3d > div > div > div");
    //domElement.addEventListener("input", ux.event, false);

    window.stats = new Stats();
    host.appendChild(stats.dom);

    mpvar.gui = new GUI();
    mpvar.gui.domElement.classList.add("mp-native");

    let fps = 1 / 60;
    fps = [0, fps / 4, fps / 2, fps, fps * 2, fps * 4, 125, 250, 333.3333, 500, 1000];

    fps.forEach((num, index, array) => {
      array[index] = Math.round((num + Number.EPSILON) * 10000) / 10000;
    });
    const params = {
      request: [["xml_suite.html", "xml_track.html", "xml_guide.html", "xml_adslot.html"]],
      selector: [["body", "main", "custom"]],
      depth: [0, 32, 1],
      inPolar: [3, 4, 0.5],
      delay: [fps],
      arc: [0, 1, 0.125],
    };

    // GUI routes
    for (const key in opt) {
      const param = params[key] || [];
      const controller = mpvar.gui.add(opt, key, ...param).listen();

      controller.onChange((v) => {
        if (key === "request") {
          mpvar.tool.load(v, { io: "xml", node: "main" }).finally(() => {
            mpos.mod.add();
          });
        } else if (key === "inPolar") {
          mpvar.grade.inPolar = v;
        } else if (key === "arc") {
          mpvar.uCurve.value = v;
        } else if (key === "delay") {
          const ms = (mpvar.time.delay = v);
          ux.reflow({ type: "delay", value: ms });
        } else if (key === "bloom") {
          /*
          mpvar.mat_shader.userData.flashNode.value = v ? 1 : 0;
          const instanced = mpvar.grade?.atlas?.instanced;
          if (!v && instanced?.instanceColor) {
            const white = new THREE.Color(0xffffff);
            for (let i = 0; i < instanced.count; i++) instanced.setColorAt(i, white);
            instanced.instanceColor.needsUpdate = true;
          }
            */
        }
      });
    }

    mpvar.optDefaults = Object.freeze({
      depth: opt.depth,
      inPolar: opt.inPolar,
      arc: opt.arc,
      delay: opt.delay,
      bloom: opt.bloom,
      pointer: opt.pointer,
    });

    mpvar.time.delay = opt.delay;

    //  resolve(opts)
    //  reject('err')
    //})

    //
    // warp geometry vertex on curve
    mpvar.uCurve = uniform(mpvar.opt.arc);
    mpvar.uCenter = uniform(new THREE.Vector3(mpvar.fov.width / 2, -mpvar.fov.height / 2, 0));
    // semi-circle
    mpvar.warpLens = (() => {
      const halfW = uniform(mpvar.fov.width * 0.5);
      const dx = positionWorld.x.sub(mpvar.uCenter.x);
      const u = clamp(dx.mul(mpvar.uCurve).div(halfW), float(-0.999), float(0.999));
      const safeSqrt = float(1.0).sub(u.mul(u)).sqrt();
      const zOffset = dx
        .mul(dx)
        .mul(mpvar.uCurve)
        .div(halfW.mul(float(1.0).add(safeSqrt)));

      const bentWorld = vec4(positionWorld.x, positionWorld.y, positionWorld.z.add(zOffset), 1.0);
      return modelWorldMatrix.inverse().mul(bentWorld).xyz;
    })();
    [mpvar.mat, mpvar.mat_shape, mpvar.mat_line, mpvar.mat_shader].forEach((m) => {
      m.positionNode = mpvar.warpLens;
    });

    // NOTE: no grade yet..?
    console.log("init:", opt);
    return opt;
  },
  mod: {
    precept: {
      // selectors match node
      manual: `.mp-loader,.mp-poster,.mp-native`.split(","),
      allow: `.mp-allow,div,svg,main,article,section,header,footer,nav,aside,address,picture,figure,details,table,thead,tbody,tfoot,hgroup,tr,menu,ul,ol,dl,li:has(ul, ol, dl),form,fieldset,dialog,output,search,noscript`,
      block: `.mp-block,br,wbr,style,script,link,meta,template,map,source,track,colgroup,param,canvas[data-engine*="three.js"], iframe:not([data-idx] iframe:where([src^="https://"], [src^="/"], [srcdoc*="//_THREE_"]))`, // head,
      poster: `.mp-poster,img,canvas,span,h1,h2,h3,h4,h5,h6,p,li,a,figcaption,summary,caption,legend,blockquote,th,td,dt,dd,label,button,input,select,textarea,progress,meter,pre,code,math,q,cite,time,mark`, // iframe[srcdoc]
      native: `.mp-native,app-root,canvas,iframe,frame,object,embed,video,audio[controls]`,
      native3d: `model-viewer,a-scene,babylon,three-d-viewer,#stl_cont,.sketchfab-embed-wrapper,StandardReality`,
      cors: `iframe,object,.yt`,
      unset: `.mp-offscreen`,
      // regex match, phase differ
      matrix: { m2d: /matrix\(([^)]+)\)/, m3d: /matrix3d\(([^)]+)\)/ },
      tween: `align-content,animation,background,background-blend-mode,border,border-radius,bottom,box-shadow,color,display,filter,flex,float,font,height,left,margin,mask,mix-blend-mode,opacity,padding,position,right,top,transform,transition,visibility,width,z-index`.split(","),
      simhash: function (str) {
        let hash = 0x811c9dc5; // FNV offset basis
        for (let i = 0; i < str.length; i++) {
          hash ^= str.charCodeAt(i);
          // Math.imul ensures fast 32-bit integer multiplication in JS
          hash = Math.imul(hash, 0x01000193);
        }
        // >>> 0 converts to unsigned 32-bit int; base-36 yields ~6-7 chars
        return (hash >>> 0).toString(36);
      }, // perceptual innerHTML fuzz?
      simhashKey(rect, mip) {
        const el = rect.el;
        if (!el || rect.uv?.detached || rect.minor === "native" || rect.minor === "self") return "";
        if (/^(INPUT|TEXTAREA|SELECT|OPTION|IMG|CANVAS|VIDEO)$/.test(el.tagName)) return "";
        if (rect.ux.u.has("phase") || rect.diffs.simhash || (rect.frame > 1 && rect.ux.u.has("tween"))) return "";
        const st = rect.css?.style && !rect.css.style.none ? rect.css.style : window.getComputedStyle(el);
        if (!st) return "";

        const html = el.innerHTML.replace(/\s(?:data-idx|data-bloom|title)="[^"]*"/g, "");
        return this.simhash([mip, el.tagName, el.className, Math.round(rect.bound.width), Math.round(rect.bound.height), st.color, st.backgroundColor, html].join("|"));
      },

      /**
       * Parse formatted instructions (first, on add)
       * @param {(Comment|HTMLTemplateElement)} node #comment or template script
       */
      parse: function (node, grade = mpvar.grade) {
        try {
          const scriptNode = node.content ? node.content.querySelector("script") : null;
          const text = scriptNode ? scriptNode.textContent : node.textContent;
          if (!grade || !text || !text.includes("//_THREE_")) return;

          const key = `foreign_${this.simhash(text)}`;
          const abort = (grade.abort ||= new AbortController());
          const foreign = (grade.foreign ||= Object.assign(new THREE.Group(), { name: "foreign" }));
          if (mpvar.scene && !foreign.parent) mpvar.scene.add(foreign);

          const fn = new Function("THREE", "mpvar", "mpos", "foreign", "signal", `"use strict";\n${text}`);
          const hooks = fn(THREE, mpvar, mpos, foreign, abort.signal);

          if (hooks && typeof hooks === "object") {
            if (hooks.opts) {
              Object.assign(mpvar.opt, hooks.opts);
              if (mpvar.uCurve) mpvar.uCurve.value = mpvar.opt.arc;
              mpvar.time.delay = mpvar.opt.delay;
            }
            if (typeof hooks.onBeforeRender === "function") {
              mpvar.cache.get("onBeforeRender")[key] = hooks.onBeforeRender;
            }
            if (typeof hooks.unload === "function") {
              mpvar.cache.set(key, { unload: hooks.unload });
            }
          }
        } catch (error) {
          console.log(error);
        }
      },
    },
    setAtlas: function (grade) {
      const { atlas } = grade;
      const cellMap = atlas.size / atlas.cells;

      let xColumn = atlas.uv["+1.00"].span;
      for (const [mip, uv] of Object.entries(atlas.uv)) {
        uv.map = Math.floor(mip * cellMap);
        if (mip == "+1.00" || mip <= 0) continue;
        uv.xColumn = xColumn;
        xColumn += uv.span;
      }

      // Clear old layout and redraw swatch key
      atlas.ctx.clearRect(0, 0, atlas.size, atlas.size);
      atlas.swatch.x = 0.6;
      atlas.ctx.fillStyle = atlas.swatch.alpha;
      atlas.ctx.fillRect(atlas.size * atlas.swatch.x, atlas.size * atlas.swatch.y - cellMap, cellMap, cellMap);

      // Sync TSL uniform if shader is already bound
      if (atlas.instanced?.userData?.shader) {
        atlas.instanced.userData.shader.userData.atlasSizeNode.value = atlas.cells;
        atlas.instanced.userData.shader.userData.texSizeNode.value = atlas.size;
      }
    },

    /**
     * Index nodes from selector
     * @param {Grade} grade
     * @param {Object} opts lambda access
     */
    treeFlat: function (grade, opts = {}) {
      const element = opts.selector || grade.el;
      const precept = opts.precept || this.precept;

      // Flat-Grade: filter, grade, sanitize
      const ni = document.createNodeIterator(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
      const sibling = (parent) => {
        return parent.childElementCount >= 1 && parent.matches([precept.allow]);
      };
      let node = ni.nextNode();
      while (node) {
        if (node.nodeName === "#comment" || node.nodeName === "TEMPLATE") {
          // #comment (or CDATA, xml, php), or template
          (grade.major.scripts ||= []).push(node);
        } else {
          // Prototype records state
          const rect = new Rect(node, {});

          if (mpos.set.inPolar(rect)) {
            // not empty
            if (node.nodeName === "#text") {
              const control = mpvar.tool.resort(grade.rects);

              if (mpos.set.inPolar(rect, control) && sibling(node.parentNode)) {
                // sanitize #text orphan (semantic or list) with parent visible
                const wrap = document.createElement("span");
                wrap.classList.add("mp-poster");
                node.parentNode.insertBefore(wrap, node);
                wrap.appendChild(node);

                rect.el = wrap;
                wrap.style.display = "inline-block";
                mpos.set.inPolar(rect);
                grade.major.text.set(node, wrap);
              }
            }

            if (rect.inPolar >= 2) {
              // Element in Document
              const idx = grade.elsMax++;
              rect.idx = idx.toString();
              rect.el.setAttribute("data-idx", idx);
              // for testing:
              rect.el.title = idx; // for testing!

              if (opts.grade) {
                /* element appended */
              }
              grade.rects.set(idx.toString(), rect);
            }
          }
        }

        node = ni.nextNode();
      }

      // grow mipmap on HARD refresh (not anonymous mod.add, which flags)
      grade.mmFull(opts.grade);
    },
    /**
     * Recursive engine to grade nodes, per precept
     * @param {Grade} grade
     * @param {Object} opts lambda access
     */
    treeDeep: function (grade, opts = {}) {
      const precept = this.precept;

      const zSlot = opts.zSlot || 0;
      const depth = opts.depth - zSlot;
      console.log("zSlot", opts.zSlot);

      /**
       * Apply rated class (major:minor) and ux priority, to map DOM:THREE
       * @param {Rect} rect
       * @param {Number} z depth from root, per precept
       * @param {String} mat material type sets ux policy
       * @param {Boolean} unset toggle style quirks for transcribe process..?
       */
      function setRect(rect, z, mat, unset) {
        if (rect) {
          rect.minor = mat;
          //rect.z = zSlot + z;
          rect.z = Math.min(zSlot + z, mpvar.opt.depth);

          // NOTE: atlas excludes rect.minor type "native" that matches CORS... to CSS3D
          // ... atlas "poster" became first-class, so the logic is !!BetterLate
          const other = rect.minor === "loader" || rect.minor === "wire" || rect.el.matches([precept.cors, precept.native3d]);
          rect.major = other ? "other" : "atlas";

          // elevate priority for ux update (not hyperlinks or CSS3D)
          const uxin = rect.minor === "native" && rect.el.tagName !== "A" && rect.major !== "other" ? 1 : 0;
          rect.ux.i = uxin;

          // Class to unset quirks (inherit transform, details...)
          unset = unset || rect.el.matches(precept.unset);
          if (unset) {
            rect.unset = true;
            rect.ux.i = 1;
          }

          mpos.set.key(grade, rect);
          if (rect.inPolar + 0.5 < grade.inPolar) {
            mpos.ux.oIntersect?.observe(rect.el);
          }

          // NOTE: initial count of ground truth here, if await...?
        }
        return unset;
      }

      /**
       * Grade node type with precept, to assert major class
       * @param {HTMLElement} node descendant of root
       * @param {String} mat precept match
       * @param {Boolean} manual class user-specified
       * @param {Number} layer traversal / termination
       */
      function setMat(node, mat, manual, layer) {
        if (manual) {
          // priority score
          precept.manual.every((classMat) => {
            classMat = classMat.replace(".mp-", "");
            if (node.className.includes(classMat)) {
              mat = classMat;
              classMat = false;
            }
            return classMat;
          });
        } else if (node.matches([precept.native, precept.native3d])) {
          // TODO: share native 3d spaces
          mat = "native";
        } else if (node.matches(precept.poster) || layer === 0) {
          mat = "poster";
        }
        return mat;
      }

      /**
       * Recursive engine to grade by type and count
       * @param {HTMLElement} sel descendant
       * @param {Number} deep traversal / termination
       * @param {Boolean} unset quirks
       */
      function treeSet(sel, deep, unset) {
        const z = depth - deep;

        // SELF
        const rect = grade.rects.get(sel.getAttribute("data-idx"));
        // KEY check: add multiple concurrent may throw?
        if (!rect) {
          console.log("NO DATA-IDX", sel, opts.selector);
          return;
        }

        let mat = "self";
        // specify empty or manual
        const children = sel.children;

        const manual = rect.el.matches(precept.manual);
        if (!children.length || manual) {
          mat = setMat(rect.el, mat, manual, children.length);
        }
        unset = setRect(rect, z, mat, unset);
        if (!manual) {
          // CHILD
          for (let i = 0; i < children.length; i++) {
            const node = children[i];

            const rect = grade.rects.get(node.getAttribute("data-idx"));
            if (rect && rect.inPolar) {
              // CLASSIFY TYPE
              const block = node.matches(precept.block);
              // Despite reported range, impose upper limit on practical quantity
              const abortEls = grade.elsMin >= 16_384; //|| grade.elsMin > grade.elsMax
              const abortAtlas = grade.atlas.idxMip >= 2_048; // || grade.idxMip > grade.elsMin
              if (block || abortEls || abortAtlas) {
                console.log("skip", node.nodeName);
                //rect.el = null
              } else {
                if (rect.inPolar >= 1) {
                  const allow = node.matches(precept.allow);
                  const manual = node.matches(precept.manual);
                  const child = node.children.length;

                  if (deep >= 1 && allow && !manual && child) {
                    // selector structure output depth
                    const D = deep - 1;
                    treeSet(node, D, unset);
                  } else {
                    let mat = "child";
                    //
                    // Set Element-Geometry "Final Grade"
                    //mat = setMat(node, mat, manual, child);
                    mat = setMat(node, mat, manual, 0);
                    setRect(rect, z, mat, unset);
                  }
                }
              }
            }
          }
        }
      }

      return treeSet(opts.selector, depth);
    },
    /**
     * Non-critical operations, as grade processes to sync
     * @param {Grade} grade
     */
    treeSort: function (grade) {
      const { atlas, rects } = grade;

      for (const [idx, rect] of rects) {
        if (rect.minor) {
          //rect.idx = Number(idx) // key()
        } else {
          // remove key
          rect.el?.removeAttribute?.("data-idx");
          rects.delete(idx);
        }
      }

      //
      // Viewport Helper (bounds mesh)
      // no recreate, for random document idx
      const viewHelper = grade.el.getRootNode().body;
      if (!viewHelper.dataset["idx"]) {
        const idx = [viewHelper.nodeName, grade.batch, new Date().getTime()].join("_");
        const rect = new Rect(viewHelper, { idx: idx, major: "other", minor: "wire", z: -9, fix: true, add: 1 });
        viewHelper.setAttribute("data-idx", idx);
        mpos.set.inPolar(rect);
        //rect.ux.i = 1;

        console.log("sync viewHelper", viewHelper);

        // define manually
        grade.rects.set(idx, rect);
        mpos.set.key(grade, rect);
      }

      // compile effects
      //effects like mpos.mod.setAtlas(?:)

      atlas.canvas.title = `${grade.group.name}#${grade.batch} ${atlas.size}px/${atlas.cells}`;

      // Run parsed //_THREE_ scripts now that all [data-idx] & rects are indexed
      if (grade.major.scripts?.length) {
        for (const node of grade.major.scripts) this.precept.parse(node, grade);
        grade.major.scripts.length = 0;
      }
    },
    /**
     * Create graded records from nodes, for synthetic ux
     * @param {(HTMLElement|String)} selector root node
     * @param {Object} opts gui parameters
     * @returns {Object} graded structure
     */
    add: async function (selector, opts = {}) {
      const { opt, tool, geo, mat, mat_shader, mat_line, scene } = mpvar;
      const precept = this.precept;

      // options
      opts.depth ||= opt.depth;
      opts.parse ||= precept.parse;
      // selector: term permits selector/element/uri, and opt default
      opts.selector = selector || opt.selector;

      // grade:
      const isAppend = "grade" in opts;
      let grade = opts.grade || (isAppend ? mpvar.grade : new Grade(opts));
      if (isAppend && !grade) return;

      //
      // Element NodeIterator for geometry type
      if (isAppend) {
        const om = mpos.fnVar("omni", opts.selector, { grade });
        opts.selector = om.terms[0];
        if (!opts.selector) return grade;

        const m = mpos.fnVar("march", opts.selector, {});
        opts.zSlot = m.root;
        opts.depth = (opts.depth || grade.depth) + opts.zSlot;

        // grade append: element(s) extend existing
        this.treeFlat(grade, opts);
        this.treeDeep(grade, opts);
        grade.mmFull(true);
        this.treeSort(grade);
      } else {
        if (mpvar.grade?.wait === Infinity) return mpvar.grade;

        // set selector (or uri object)
        let om = mpos.fnVar("omni", opts.selector, { grade: grade });
        let element = om.terms[0];
        if (!element || (!!grade.wait && element.isSameNode(grade.el))) {
          return;
        }

        // external uri loads into object resource
        if (opts.custom) {
          await tool
            .load(opts.custom, { io: "src", node: element, attribute: "data" })
            .then((res) => {
              console.log("res", res);
              // use document contentDocument.body instead of CSS3D
              if (element.contentDocument) {
                element = element.contentDocument.body;
              }
            })
            .catch((err) => {
              console.error("err: ", err); // CORS
              return;
            });
        }

        // dispose objects from last batch
        grade.el = opts.selector = element;
        grade.wait = Infinity;
        await tool.end();
        if (mpvar.batch !== grade.batch) return grade;

        // grade rebuild: structure is replaced
        this.treeFlat(grade);
        this.treeDeep(grade, opts);
        grade.mmFull(true);
        this.treeSort(grade);

        //
        // Texture Atlas: relative to grade
        // NOTE: async mipmap[w] from naive average area (size/cellMip),
        // but update dynamic (atlas size, cellMip) between treeDeep (elsMax++, areaAvg++) and treeSort (cellMip2, idxMip2)
        const atlas = grade.atlas;
        document.querySelector("#mp #atlas").appendChild(atlas.canvas);
        atlas.canvas.width = atlas.canvas.height = atlas.size;

        //
        // set MipMap pixel references
        // Atlas Key structure: RawShaderMaterial cellMap guide (deprecated by TSL Node)
        mpos.mod.setAtlas(grade);
        //
        //
        //

        // Instanced Mesh for standard DOM structure
        const RESERVE = Math.max(grade.elsMax * 4, 2048);
        const shader = mpos.set.shader(atlas.canvas, atlas.cells, mat_shader);
        const instanced = new THREE.InstancedMesh(geo, [mat, mat, mat, mat, shader, mat_line], RESERVE);
        instanced.layers.set(2);
        mpos.set.use(instanced, true);

        // WebGPU multiplies to black?
        //if (!instanced.instanceColor) {
        const white = new THREE.Color(0xffffff);
        for (let i = 0; i < instanced.count; i++) {
          instanced.setColorAt(i, white);
        }
        //}
        instanced.frustumCulled = false;

        // Shader Atlas
        instanced.userData.shader = shader;
        instanced.userData.el = grade.el;
        instanced.name = [grade.batch, grade.el.tagName].join("_");
        atlas.instanced = instanced;
        grade.group.add(instanced);

        // Atlas UV Buffer
        const uvOffset = new THREE.InstancedBufferAttribute(new Float32Array(RESERVE * 3).fill(-1), 3);
        //uvOffset.setUsage(THREE.DynamicDrawUsage);
        instanced.geometry.setAttribute("uvOffset", uvOffset);
        atlas.uvOffset = instanced.geometry.getAttribute("uvOffset");

        //
        // BUBKOO V2 RENDERER
        htmlToImage.getFontEmbedCSS(grade.el).then((CSS) => {
          Clone.fontEmbedCSS = CSS; // async
        });
        atlas.renderer = htmlToImage.createRenderer(Clone);

        //
        // TODO: BundleGroup.static
        // TODO: instance optimization (discard degenerate / update range)
        //   const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
        //     instancedMesh.setMatrixAt(i, _zeroMatrix);
        //   clearUpdateRanges()
        //     addUpdateRange(offset, count);

        //
        // Differs (to set.css)
        // NOTE: only atlas, but ... (!other || !!minor.poster)?
        precept.simhash.oMutate = new MutationObserver((mutations) => {
          for (let i = 0; i < mutations.length; i++) {
            const target = mutations[i].target.nodeType === 3 ? mutations[i].target.parentElement : mutations[i].target;
            const indexed = target?.closest?.("[data-idx]");
            if (indexed) {
              const rect = grade.rects.get(indexed.dataset.idx);
              if (rect && rect.major === "atlas") {
                rect.css.simhash = true;
                grade.major.queue.add(rect.idx);
              }
            }
          }
        });
        precept.simhash.oMutate.observe(grade.el, { childList: true, characterData: true, subtree: true });

        //
        // OUTPUT
        mpvar.grade = grade;
        if (scene) scene.add(grade.group);
        grade.wait = false;
      }

      // NOTE: await tree recursion (of grade rects) is non-blocking (to sync),
      // but access to accumulate is naive (treeSort, load, old, unset...)

      mpvar.time.reset();
      if (!opts.grade) mpos.step.sync(grade);

      if (opt.delay) {
        mpos.ux.reflow({ type: "delay", value: opt.delay });
      }

      console.log("add grade:", grade);

      return grade;
    },
  },
  set: {
    /**
     * Rank visibility of elements in viewport
     * @param {Rect} rect
     * @param {Array} control plot to allocate unsized orphans
     * @returns {Number} visibility 1-4 (stop 3.5 is bleed)
     */
    inPolar: function (rect, control) {
      const { grade, opt, time } = mpvar;

      if (rect.frame >= grade?.frame) return rect.inPolar;
      //
      // Visibility in Viewport
      const node = rect.el;
      let vis = node && (node.tagName || node.textContent.trim()) ? 1 : false;

      if (rect.css) {
        // Falsy LIFO Check: compare z-depth (onion skin) to depth slider
        const onion = typeof rect.z === "number" ? rect.z <= opt.depth : false;
        vis = vis && onion ? vis : 0;
      }

      if (vis) {
        if (node.nodeName === "#text" && typeof control === "object") {
          // Node relative in control plot
          vis = Object.values(control).some((tag) => {
            const parent = node.parentElement;
            const unlist = parent && parent.offsetWidth && parent.offsetHeight;
            return unlist && node.compareDocumentPosition(tag) & Node.DOCUMENT_POSITION_CONTAINS;
          });
        } else {
          // 1: Node not empty
          if (node.tagName) {
            // 2: Node is tag
            vis++;

            rect.prevBound = rect.bound;
            rect.bound = rect.el.getBoundingClientRect();
            rect.bound.box = { width: rect.el.offsetWidth, height: rect.el.offsetHeight };
            const style = rect.css?.style || node.style;

            const alphaTest = !(rect.bound.height === 0 || rect.bound.width === 0) && !(style.display === "none" || style.visibility === "hidden") && !((style.opacity || Infinity) <= 0.25);
            // strict test (i.e. closed details)
            if (alphaTest && node.checkVisibility()) {
              // 3: Tag is visible
              vis++;

              function clipView(bound, orient, margin) {
                // clipping by viewport
                const view = Math.max(document.documentElement["client" + orient], window["inner" + orient]);

                // oob debounce zone (2x vertical)
                margin ||= view / 2;
                if (orient === "Width") margin /= 2;

                let scroll;
                const [aa, bb] = orient === "Height" ? ["bottom", "top"] : ["right", "left"];
                const bleed = bound[aa] >= -margin && bound[bb] - view < margin;
                if (bleed) scroll = bound[aa] >= 0 && bound[bb] - view < 0;

                return { scroll: scroll, bleed: bleed };
              }

              const clipY = clipView(rect.bound, "Height");
              const clipX = clipView(rect.bound, "Width");
              if (clipY.scroll && clipX.scroll) {
                // 4: Tag in viewport
                vis++;
              } else if (clipY.bleed && clipX.bleed) {
                // oob zone: as boxes exit viewport, update priority degrades,
                // so prevent box lockup (on reflow debounce)
                vis += 0.5;
              }
            }
          }
        }
      }

      rect.inPolar = vis;
      return vis;
    },
    /**
     * Register assigned data-idx, for queue updates
     * @param {Grade} grade
     * @param {Rect} rect
     */
    key: function (grade, rect) {
      // Batch revocation path (called from step.rate when grade.major.revoke.size > 0)
      if (rect.revoke || rect.state & Rect.ST_REVOKED) {
        // Pass rect.idx if revoking a specific rect, or undefined to flush grade.major.revoke batch
        mpvar.tool.end(grade, "revoke", rect.idx);
        return;
      }

      const _major_ = grade.major[rect.major];
      const key = rect.idx.toString();

      if (!_major_.has(key)) {
        grade.elsMin++;

        if (rect.major === "atlas") {
          if (rect.minor === "poster" || rect.minor === "native") {
            const atlas = grade.atlas;
            const area = rect.bound.width * rect.bound.height;
            let mip = "+0.50";

            const uvDsc = Object.keys(atlas.uv).sort((a, b) => Number(b) - Number(a));
            for (const k of uvDsc) {
              if (Number(k) > 0 && area >= atlas.uv[k].area) {
                mip = k;
                break;
              } else if (Number(k) <= 0) {
                mip = "+0.25";
              }
            }
            rect.uv = Rect.makeUv(mip);
          } else if (rect.minor === "self") {
            const style = rect.css.style || window.getComputedStyle(rect.el);
            const isStyled = style.backgroundImage !== "none" || style.backgroundColor !== "rgba(0, 0, 0, 0)";
            if (isStyled) rect.uv = Rect.makeUv("+0.25");
          }
        } else if (rect.major === "other") {
          rect.add = 1;
        }

        rect.state |= Rect.ST_KEYED;
        _major_.add(key);
      }
    },

    /**
     * Path to update or create geometry
     * @param {Rect} rect
     * @param {Object} opts frame (or lambda flags)
     */
    box: Object.assign(
      function box(rect, opts = {}) {
        const { mat, fov, opt, grade } = mpvar;
        const { i: dummyAtlas, o: dummyGroup } = box.scratch;
        // bloom: diagnose lossy frames (isolate css/transform)
        // example: pingpong (interlace, stretch/offcenter), FOUC (bubble/phase, init/slow)
        // shallow: pre-qualified in step.rate (!matrix, phase/tween or idle), !pending creation

        const hasScroll = Boolean(opts.scroll || mpvar.grade?.major.queue.has("scroll") || mpvar.grade?.major.queue.has("resize"));
        const { skipCss, skipXform } = Bloom.gate(rect, opts.frame, hasScroll);
        if (!skipCss) mpos.set.css(rect, opts.frame, opt.bloom);

        //
        // TYPE OF MESH FROM ELEMENT
        let object;
        if (rect.major === "atlas") {
          // Instanced Mesh (reuses scratch.i; reset rotation/scale to prevent cross-rect bleed)
          dummyAtlas.rotation.set(0, 0, 0);
          dummyAtlas.scale.set(1, 1, 1);
          object = dummyAtlas;
        } else if (rect.obj) {
          object = rect.obj;
        } else if (grade && rect.idx !== undefined) {
          const resource = grade.group.getObjectByName(rect.idx);
          if (resource) {
            // prevent duplicate resource from delayed response during loads
            // via status of async concurrent requests
            // native is old by frame 2, whereas loader may take time
            return;
          } else {
            const group = new THREE.Group();
            group.name = rect.idx;
            group.userData.el = rect.el;
            group.userData.idx = rect.idx;
            rect.obj = group;
            grade.group.add(group);

            if (rect.minor === "native") {
              // TODO: de-dupe all "other" (loader) via rect.obj = Group && fit/use scene.getObjectByName
              // NOTE: element may not inherit some specific styles
              const el = rect.el.cloneNode(true);
              // wrap prevents overwritten transform, and inherits some attributes
              const stub = rect.el.parentElement;
              const tag = stub.tagName !== "BODY" ? stub.tagName : "DIV";
              const wrap = document.createElement(tag);
              wrap.classList.add("mp-native");
              wrap.setAttribute("data-batch", grade.batch);
              wrap.append(el);
              wrap.style.zIndex = rect.css.style?.zIndex || "";

              // hack at some problems:
              // relative width and height
              // duplicate ids or data-idx
              wrap.style.width = stub.clientWidth + "px";
              wrap.style.height = rect.bound.height + "px";

              const css3d = new CSS3DObject(wrap);

              // Out: most userData.el reference an original, not a clone
              css3d.userData.el = el;

              object = css3d;
            } else if (rect.minor === "wire") {
              // Mesh unclassified (currently only root node)
              const material = mat.clone();
              material.vertexColors = true;

              const geometry = new THREE.BufferGeometry();
              const vertices = new Float32Array([0, 0, 0, 1, 0, 0 /*edge top*/, 0, 1, 0, 1, 1, 0 /*edge bottom*/, -0.25, -0.5, 0, 1.25, -0.5, 0 /*bleed top*/, -0.25, 1.5, 0, 1.25, 1.5, 0 /*bleed bottom*/]);

              geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
              geometry.setAttribute("color", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
              geometry.translate(-0.5, -0.5, -1);
              const line = new THREE.LineSegments(geometry, material);
              line.name = rect.el.tagName + "_wireview";

              group.add(line);

              // Out
              group.userData.el = rect.el;
              group.animate = line.animate = true;
              object = line;
              rect.obj = line;
            } else {
              // loader dummy
              object = new THREE.Object3D();
            }
          }
        } else {
          // Standalone dummy fallback (e.g. Load offscreen decode)
          dummyAtlas.rotation.set(0, 0, 0);
          dummyAtlas.scale.set(1, 1, 1);
          object = dummyAtlas;
        }

        /**
         * Update matrix for mesh from bounding rectangle
         * @param {Object} obj Object3D
         */
        function transform(obj) {
          const css = rect.css || { scale: 1, rotation: { x: 0, y: 0, z: 0 } };
          const bound = rect.bound?.box ? rect.bound : { width: rect.el.offsetWidth, height: rect.el.offsetHeight, left: 0, top: 0, box: { width: rect.el.offsetWidth, height: rect.el.offsetHeight } };
          //
          // TRANSFORMS: apply accumulate for natural box model
          // NOTE: bound setter (inPolar) and loss (pingpong) affect live mismatch (geometry/material)

          // scale
          const w = bound.box.width;
          const h = bound.box.height;
          const d = fov.z;
          // position
          let x = bound.width / 2;
          let y = -bound.height / 2;
          // scroll{0,0} is viewport, not document
          const scroll = opts.scroll || { x: 0, y: 0 };
          if (!scroll.fix) {
            x += scroll.x + bound.left;
            y += scroll.y - bound.top;
          }

          const zIndex = css?.style?.zIndex || "auto"; // user-agent stylesheet
          let zCached = box.scratch.zCache.get(rect);
          if (!zCached || zCached.zRaw !== zIndex || zCached.rectZ !== rect.z || zCached.minor !== rect.minor) {
            // z subset mimics DOM honor (not 100% faithful)
            // being expanded (for z-target ux) AND compressed (into view frustum)
            const zGrade = (rect.z || 0) + 1; // NodeIterator index [ 1, 2, 3 ... ] from selector
            const zDomain = zIndex === "auto"; // inheritance assigned (mimic DOM honor)
            const zSign = zDomain || zIndex >= 0 ? 1 : -1;
            // SCALE domain => range
            const zRange = zGrade + (zDomain ? 0.5 : Math.abs(zIndex));
            const zScale = 1 - 1 / (zRange + 1);
            // extrude bias to cure z-fighting
            const extrude = rect.minor !== "self" && rect.minor !== "wire" ? fov.z / 2 + fov.z / 4 : 0;
            zCached = {
              zRaw: zIndex,
              rectZ: rect.z,
              minor: rect.minor,
              z: zSign * zScale * (fov.z * 2) + extrude,
            };
            box.scratch.zCache.set(rect, zCached);
          }
          let z = zCached.z;

          if (!obj.isCSS3DObject) {
            // Generic
            // group implies loader, with arbitrary scale (reuses scratch.o)
            const dummy = obj.isGroup ? dummyGroup : obj;
            dummy.rotation.set(0, 0, 0);
            dummy.position.set(x, y, z);
            dummy.scale.set(w * css.scale, h * css.scale, d);

            // gimbal lock: rotate3d(x,y,z, deg) use z or x/y (but not both)!
            // unit .5turn: rotate3d(-3,1,9, .5turn) use x/y/z (but only 0.5turn)
            // perspective is misleading: non-orthographic camera versus DOM css pixels
            // ThreeJS instance object incorrectly inherits nested child rotation (mostly xy)
            //obj.rotation.order = "YXZ"; // yaw-pitch or since most matrix2d rotate is z, ZYX...
            const { x: rX, y: rY, z: rZ } = css.rotation;
            if (rX || rY || rZ) {
              const gimbal = rZ && (rX || rY) ? -1 : 1;
              dummy.rotation.set(rX || 0, rY ? -rY : 0, rZ ? -rZ * gimbal : 0);
            } else {
              dummy.rotation.set(0, 0, 0);
            }
            // NOTE: group affects raycast events and click-targets
            if (obj.isGroup) mpos.set.fit(dummy, obj);
          }
          // In mpos.set.box() -> transform(obj):
          else {
            // CSS3DObject
            obj.position.set(x, y, z);
            // element does not scale like group
            obj.userData.el.style.width = w + "px";
            obj.userData.el.style.height = h + "px";
            // NOTE: actually using cumulative
            if (css.matrix) {
              const cssScale = "scale(" + css.scale + ")";
              const cssDeg = Math.round(css.rotation.z * (180 / Math.PI));
              const cssRotate = "rotate(" + cssDeg + "deg)";
              obj.userData.el.style.transform = [cssScale, cssRotate].join(" ");
            }
          }

          // arc non-shader
          // NOTE: formula doesn't match shader or raycast
          if (opt.arc !== 0 && rect.major !== "atlas") {
            const halfW = fov.width * 0.5;
            const dx = x - mpvar.uCenter.value.x;
            const u = Math.max(-0.999, Math.min(0.999, (dx * opt.arc) / halfW));
            const zOffset = (dx * dx * opt.arc) / (halfW * (1 + Math.sqrt(1 - u * u)));

            obj.position.setZ(z + zOffset);
            obj.rotation.y = -Math.asin(u);
          } else if (opt.arc === 0 && rect.major !== "atlas") {
            obj.position.setZ(z);
            obj.rotation.y = 0;
          }

          //
          // Post-transform effects...?
          obj.updateMatrix();
        }

        if (skipXform) return Bloom.SKIP_XFORM;
        //
        // Matrix Frame Update
        transform(object);

        let bprop = object;

        if (rect.add === 1) {
          rect.add = 2;
          // Load Additional Resource (async)
          if (rect.minor === "loader") {
            bprop = rect.obj;
            doLoad(rect, object);
            // NOTE: Load callback now handles rect.add++ >= 2
          } else {
            // wire, native CSS3D (group already in grade.group, or replace with object)

            if (object !== rect.obj) rect.obj?.removeFromParent();
            grade.group.add(object);
            rect.obj = object;
            // Generic types: (wire, native CSS3D) could set rect.add if needed
          }
        } else if (rect.add > 1 && !rect.obj) {
          // Object3D was detached by repeat attempts to add
          console.log("detached:", rect);
          rect.obj = mpvar.scene.getObjectByName(rect.idx);
        }
        // composed dummy/matrix needsUpdate: discard flash (of phase push_back)..?
        //bprop = bloom ? false : bprop;
        return bprop;
      },
      {
        scratch: {
          i: new THREE.Object3D(), // instanced atlas dummy
          o: new THREE.Object3D(), // group loader dummy
          zCache: new WeakMap(),
        },
      },
    ),
    /**
     * Bubble phase to accumulate matrix/style for differs (pre/post) to enqueue
     * @param {Rect} rect
     * @param {Number} frame pointer reflow or delay
     * @param {Boolean} flash shallow propagation
     */
    css: Object.assign(
      function css(rect, frame, bloom) {
        const { grade, tool, time, opt } = mpvar;
        const precept = mpos.mod.precept;

        if (frame > rect.frame) {
          if (rect.el.isSameNode(document.body)) {
            rect.frame = frame;
            return;
          }

          const { ux, css: rCss, diffs: rDiffs } = rect;
          const { diffs, nums, cache } = css.scratch;

          // 1. Stash transient pre-pass state on shared scratch
          diffs.phase = ux.u.has("phase");
          diffs.rotation.x = rCss.rotation.x;
          diffs.rotation.y = rCss.rotation.y;
          diffs.rotation.z = rCss.rotation.z;
          diffs.scale = rCss.scale;
          diffs.matrix = rCss.matrix;

          const tweenProps = precept.tween;
          for (let i = 0; i < tweenProps.length; i++) {
            const prop = tweenProps[i];
            diffs.tween[prop] = rCss.tween[prop];
            rCss.tween[prop] = rCss.style[prop];
          }

          // 2. Stash persistent simhash onto rect.diffs & reset rect.css in-place
          rDiffs.simhash = rCss.simhash;
          //ux.o = 0;
          ux.u.clear();
          rCss.rotation.x = rCss.rotation.y = rCss.rotation.z = 0;
          rCss.scale = 1;
          rCss.matrix = 0;
          rCss.simhash = null;

          // 3. Explicit diffs feature (resolve computed style on first pass or active triggers)
          if (rCss.style.none && (rect.frame < 0 || ux.i || !time.st.flush.fuse || rDiffs.simhash)) {
            rCss.style = window.getComputedStyle(rect.el);
          }
          const matrix = tool.diffs("matrix", { rect: rect });
          if (rect.major === "atlas") tool.diffs("phase", { rect: rect, capture: grade.capture });
          const hasTween = tool.diffs("tween", { rect: rect });
          const priority = hasTween || ux.u.has("phase") || diffs.phase || matrix;
          ux.o = priority ? ux.i + 1 : 0;
          if (rCss.style.none && (ux.o || ux.u.size)) rCss.style = window.getComputedStyle(rect.el);

          // 4. Persistent top-down parent transform inheritance + static transform memoization
          let entry = cache.get(rect);
          if (!entry) {
            entry = {
              parentEl: rect.el.parentElement?.closest("[data-idx]") || null,
              rx: 0,
              ry: 0,
              rz: 0,
              scale: 1,
              matrix: 0,
              raw: null,
              lrx: 0,
              lry: 0,
              lrz: 0,
              lscale: 1,
              lmat: 0,
              hasTween: false,
              wasPhase: false,
            };
            cache.set(rect, entry);
          } else if (!time.st.flush.fuse) {
            entry.parentEl = rect.el.parentElement?.closest("[data-idx]") || null;
          }

          const parentRect = entry.parentEl ? grade.rects.get(entry.parentEl.dataset.idx) : null;
          const parentCache = parentRect ? cache.get(parentRect) : null;

          // Inherit parent's persistent cumulative transform even if parent was idle this frame
          if (parentCache) {
            rCss.rotation.x = parentCache.rx;
            rCss.rotation.y = parentCache.ry;
            rCss.rotation.z = parentCache.rz;
            rCss.scale = parentCache.scale;
            rCss.matrix = parentCache.matrix;
          }

          const style = rCss.style;
          const transformStr = style && !style.none ? style.transform || "none" : "none";
          if (transformStr !== entry.raw) {
            entry.raw = transformStr;
            entry.lrx = entry.lry = entry.lrz = entry.lmat = 0;
            entry.lscale = 1;

            if (transformStr !== "none") {
              const matrix3d = transformStr.match(precept.matrix.m3d);
              if (matrix3d) {
                const parts = matrix3d[1].split(",");
                if (parts.length === 16) {
                  let valid = true;
                  for (let k = 0; k < 16; k++) {
                    const n = parseFloat(parts[k]);
                    if (Number.isNaN(n)) {
                      valid = false;
                      break;
                    }
                    nums[k] = n;
                  }
                  if (valid) {
                    const R00 = nums[0],
                      R10 = nums[4],
                      R11 = nums[5],
                      R12 = nums[6],
                      R20 = nums[8],
                      R21 = nums[9],
                      R22 = nums[10];
                    const sy = Math.sqrt(R00 * R00 + R10 * R10);
                    let rx = 0,
                      ry = 0,
                      rz = 0;
                    if (sy >= 1e-6) {
                      rx = Math.atan2(R21, R22);
                      ry = Math.atan2(-R20, sy);
                      rz = Math.atan2(R10, R00);
                    } else {
                      rx = Math.atan2(-R12, R11);
                      ry = Math.atan2(-R20, sy);
                    }
                    entry.lrx = tool.eq(rx);
                    entry.lry = tool.eq(ry);
                    entry.lrz = tool.eq(rz);
                    entry.lmat = 1;
                  }
                }
              } else {
                const matrix2d = transformStr.match(precept.matrix.m2d);
                if (matrix2d) {
                  const vals = matrix2d[1].split(",");
                  const v0 = parseFloat(vals[0]);
                  const v1 = parseFloat(vals[1]);
                  if (vals.length >= 2 && !Number.isNaN(v0) && !Number.isNaN(v1)) {
                    entry.lscale = Math.sqrt(v0 * v0 + v1 * v1);
                    entry.lrz = tool.eq(Math.atan2(v1, v0));
                    entry.lmat = 1;
                  }
                }
              }
            }
          }

          if (entry.lmat) {
            rCss.rotation.x += entry.lrx;
            rCss.rotation.y += entry.lry;
            rCss.rotation.z += entry.lrz;
            rCss.scale *= entry.lscale;
            rCss.matrix += entry.lmat;
          }

          entry.rx = rCss.rotation.x;
          entry.ry = rCss.rotation.y;
          entry.rz = rCss.rotation.z;
          entry.scale = rCss.scale;
          entry.matrix = rCss.matrix;

          // 5. Implicit pre/post diff resolution
          const newHTML = rDiffs.simhash;
          const newTween = !tool.eq(diffs.tween, { diff: rCss.tween });
          const newTranslate = !tool.eq(rDiffs.bound, { diff: rect.bound });

          if (matrix || newTranslate || diffs.matrix !== rCss.matrix) {
            const newRotate = !tool.eq(diffs.rotation, { diff: rCss.rotation });
            const newScale = tool.eq(rCss.scale) !== tool.eq(diffs.scale);
            const newTransform = newRotate || newScale;

            if (newTransform || newTranslate) {
              ux.u.add("matrix");
            } else if (!newTranslate) {
              ux.u.delete("matrix");
            }

            if (ux.u.has("matrix")) {
              const newSize = !tool.eq(rDiffs.bound.box, { diff: rect.bound.box }) || newScale;
              const newScroll = newTranslate && !newSize && !rCss.matrix;
              if (newScroll && !time.st.pingpong) {
                ux.u.delete("tween");
              }
            }
          }

          if (!newTween && ux.u.has("tween")) {
            if (!ux.u.has("phase") && !time.st.pingpong) ux.u.delete("tween");
          } else if (newTween && !ux.u.has("tween")) {
            ux.u.add("tween");
          }

          if (newHTML) {
            ux.o++;
            ux.u.add("tween");
          }

          // Persist active tween & mouseleave phase unset across frames
          const isPhaseNow = ux.u.has("phase");
          if (!isPhaseNow && entry.wasPhase) {
            ux.o++; // Force 1 clean unset pass on mouseleave
          }
          entry.wasPhase = isPhaseNow;
          entry.hasTween = Boolean(hasTween || newTween);

          rDiffs.bound = {
            left: rect.bound.left,
            top: rect.bound.top,
            width: rect.bound.width,
            height: rect.bound.height,
          };

          // Propagate child/parent cascade flag down to descendants in this top-down pass
          if (parentRect?.bloom?.mask & (Bloom.F_PUSH | Bloom.F_XFORM)) {
            rect.bloom.mask |= Bloom.F_PUSH;
          }
          Bloom.classify(rect);
          if (rect.bloom?.mask & Bloom.F_PUSH) ux.u.add("tween");
          /*
          if (bloom && opt.bloom) {
            rect.el.toggleAttribute("data-bloom", rect.bloom.code !== Bloom.NONE);
          } else if (rect.el.hasAttribute("data-bloom")) {
            rect.el.removeAttribute("data-bloom");
          }
            */

          rect.frame = frame;
          if (frame === 0) rect.frame += 0.001;
        }
      },
      {
        scratch: {
          nums: new Float64Array(16),
          cache: new WeakMap(),
          diffs: { phase: false, rotation: { x: 0, y: 0, z: 0 }, scale: 1, matrix: 0, tween: {} },
        },
      },
    ),

    /**
     * update matrix manually
     */
    use: function (object, off) {
      toMay(object, off);
    },
    /**
     * RawShaderMaterial atlas which updates from mipmap/uvw (deprecated by TSL Node)
     */
    shader: function (canvas, texStep, mat_shader) {
      //discourse.threejs.org/t/13221/17
      const texAtlas = new THREE.CanvasTexture(canvas);
      texAtlas.minFilter = THREE.NearestFilter;
      texAtlas.magFilter = THREE.NearestFilter;

      const m = mat_shader;
      m.userData.mapNode.value = texAtlas;
      m.userData.atlasSizeNode.value = texStep;
      m.userData.t = texAtlas;
      return m;
    },

    /**
     * Set group scale and normalized anchor from dummy, on asset load
     */
    fit: Object.assign(
      function fit(dummy, group, opts = {}) {
        if (opts.add) {
          group.add(opts.add);
        }
        if (opts.depth) {
          group.userData.depth = true;
        }

        if (group.children.length) {
          let s2 = group.userData.s2;
          if (!s2) {
            const { aabb, size, center } = fit.scratch;
            // Compute true local bounds at identity transform
            group.position.set(0, 0, 0);
            group.rotation.set(0, 0, 0);
            group.scale.set(1, 1, 1);
            group.updateMatrixWorld(true);

            aabb.setFromObject(group);
            aabb.getSize(size);
            aabb.getCenter(center);

            // Normalize child geometry/mesh around local (0, 0, 0) center so GLTF, SVG, JSON, and OpenCV share the exact same pivot
            for (let i = 0; i < group.children.length; i++) {
              group.children[i].position.sub(center);
            }

            s2 = Math.max(size.x, size.y) || 1;
            group.userData.s2 = s2;
          }

          const s1 = Math.max(dummy.scale.x, dummy.scale.y);
          const scalar = s1 / s2;
          group.scale.set(scalar, -scalar, group.userData.depth ? mpvar.opt.depth : scalar);

          // Because children are now centered at (0,0,0), group.position aligns directly to dummy center
          group.position.copy(dummy.position);
          group.rotation.copy(dummy.rotation);
          group.translateZ(mpvar.fov.z / 2);

          group.updateMatrix();
          mpos.set.use(group, true);
          group.visible = true;
        }
      },
      {
        scratch: {
          aabb: new THREE.Box3(),
          size: new THREE.Vector3(),
          center: new THREE.Vector3(),
        },
      },
    ),

    /**
     * Stash asset data at uri key, with flags (for disposal...)
     */
    cache: function (asset, uri, data) {
      if (data) asset.data = data;
      console.log("set cache", asset);
      mpvar.cache.set(uri, asset);
      // dispose...?
      Object.values(asset.flag).forEach((obj) => {
        if (obj.isObject3D && obj.userData) obj.userData.cache = true;
      });
    },
  },
  step: {
    /**
     * Construct policy to qualify phase (capture/bubble), and update traversal conditions of ux properties: view, style, matrix
     * @param {Grade} grade
     * @param {Object} step sync state
     */
    rate: Object.assign(
      function rate(grade, step) {
        const { tool, time, opt } = mpvar;
        const { children } = rate.scratch;

        Bloom.sync(opt.bloom, grade);

        const gate = step.syncFPS === 0 || (step.queue.has("delay") && time.st.gate) || (step.queue.has("scroll") && time.st.pingpong);

        const root = grade.el.parentElement;
        if (root && (time.st.gate || step.queue.has("scroll"))) {
          grade.capture = {
            hover: [...root.querySelectorAll("[data-idx]:hover")].pop() || null,
            active: [...root.querySelectorAll("[data-idx]:active")].pop() || null,
            focus: root.querySelector("[data-idx]:focus") || null,
          };
        }

        const fuseOpen = !time.st.flush.fuse;
        const dirtyBroad = Boolean(fuseOpen || gate);
        let keyed = false;

        const isLayoutShift = step.syncFPS === 0 || step.queue.has("scroll") || step.queue.has("resize");

        for (const [idx, rect] of grade.rects) {
          if (!rect || !rect.el || !rect.el.isConnected) {
            rect.state |= Rect.ST_REVOKED;
            grade.major.revoke.add(rect.idx);
            continue;
          }

          const b = Bloom.decay(rect, fuseOpen);
          const { ux } = rect;

          const wasPolar = rect.inPolar + 0.5 >= grade.inPolar;
          const phase = ux.u.has("phase") || rect.el === grade.capture.hover || rect.el === grade.capture.focus || rect.el === grade.capture.active;

          // Skip getBoundingClientRect() on settled off-screen rects between scroll/resize/fuse sweeps
          if (!wasPolar && !fuseOpen && !isLayoutShift && !phase && rect.frame >= 0 && !rect.css.simhash) {
            rect.frame = step.frame;
            continue;
          }

          mpos.set.inPolar(rect);
          const inPolar = rect.inPolar + 0.5 >= grade.inPolar;

          if (inPolar && !(rect.state & Rect.ST_KEYED)) {
            mpos.set.key(grade, rect);
            keyed = true;
          }

          // Prune off-screen rects completely between flush.fuse sweeps
          if (!inPolar && !wasPolar && !fuseOpen && rect.frame >= 0) {
            rect.frame = step.frame;
            continue;
          }

          const unpainted = inPolar && rect.major === "atlas" && !(rect.state & Rect.ST_PAINTED) && !(rect.state & Rect.ST_DIRTY);
          const boundaryCrossed = wasPolar !== inPolar;
          const dirtyIn = dirtyBroad || boundaryCrossed || rect.frame < 0 || unpainted || (inPolar && phase);
          if (!dirtyIn) {
            rect.frame = step.frame;
            continue;
          }

          // Pre-qualify before set.css: skip set.css on genuinely idle rects between fuse sweeps
          const entry = mpos.set.css.scratch?.cache.get(rect);
          if (!Bloom.preQualify(rect, grade, fuseOpen, boundaryCrossed, phase, entry)) {
            rect.frame = step.frame;
            if (unpainted) {
              step.basePaint = true;
              step.queue.add(idx);
            }
            continue;
          }

          b.mask |= Bloom.F_WAVE;
          if (!wasPolar && inPolar) ux.o++;
          mpos.set.css(rect, step.frame, opt.bloom);
          if (unpainted) step.basePaint = true;

          if (ux.o || ux.u.size || boundaryCrossed || rect.frame < 0) {
            step.queue.add(idx);
            if (rect.el.tagName === "BODY") continue;
          }

          // Bloom children to enqueue interval, for props like inPolar, ux.u.size (tween)
          let childSet = children.get(rect);
          if (fuseOpen && inPolar) {
            const allow = " :scope :is(mp, div, p, ul, ol, li, table, form, img, span, details)";
            const child = rect.el.querySelectorAll([":scope > [data-idx], :scope > [data-idx] > [data-idx]", allow].join(","));

            if (!childSet) {
              childSet = new Set();
              children.set(rect, childSet);
            } else {
              childSet.clear();
            }

            let max_depth = 16;
            for (const node_capt of child) {
              if (max_depth-- > 0) {
                const idx_capt = node_capt.dataset["idx"];
                const style = window.getComputedStyle(node_capt);
                let tween = tool.diffs("tween", { rect: { css: { style: style } } });

                if (rect.diffs.simhash) tween = true;

                if (tween) {
                  childSet.add({ el: node_capt, idx: idx_capt, css: { style: style, tween: tween }, push_back: rect.idx });
                }
              }
            }
          }

          // smokeTerm: gate child propagation wave
          if (childSet && childSet.size && time.st.gate && inPolar) {
            for (const node_capt of childSet) {
              const idx_capt = node_capt.idx;

              if (idx_capt) {
                const rect_capt = grade.rects.get(idx_capt);
                if (!rect_capt) continue;

                mpos.set.inPolar(rect_capt);
                if (rect_capt.inPolar + 0.5 >= grade.inPolar) {
                  mpos.set.css(rect_capt, step.frame, opt.bloom);
                }
              } else if (node_capt?.css.tween) {
                const push_back = grade.rects.get(node_capt.push_back);
                const energyOk = time.quality > 0.33 && Boolean(time.st.flush.fuse);
                push_back.ux.u.add("tween");
                Bloom.infect(push_back, energyOk);
                step.queue.add(push_back.idx);
              }
            }
          }

          if (opt.arc) {
            rect.ux.u.add("matrix");
          }
        }

        if (keyed) grade.mmFull(true);
        if (grade.major.revoke.size) mpos.set.key(grade, { revoke: true });
      },
      {
        scratch: {
          children: new WeakMap(),
        },
      },
    ),

    sync: function (grade, pointer) {
      if (!grade || grade.wait === Infinity || (pointer && !grade.major.queue.size)) {
        return;
      }

      const { time } = mpvar;
      time();

      const step = {
        frame: ++grade.frame,
        queue: new Set(grade.major.queue),
        syncFPS: pointer === undefined ? 0 : time.st.gate,
        quality: time.quality,
        basePaint: false,
      };

      grade.major.queue.clear();
      let reflow = false;
      if (pointer) {
        let observed = false;
        for (const idx of step.queue) {
          if (isFinite(idx)) {
            const rect = grade.rects.get(idx);
            if (rect) {
              mpos.set.inPolar(rect);
              mpos.set.key(grade, rect);
              observed = true;
            }
          } else if (["delay", "scroll", "resize"].includes(idx)) {
            reflow = true;
          }
        }
        if (observed) grade.mmFull(true);
      }

      if (!pointer || reflow || time.st.gate) {
        this.rate(grade, step);
      }

      const drain = (grade.atlas.drain ||= { queue: new Set() });
      if (step.syncFPS === 0 || step.basePaint || drain.queue.size || reflow || time.st.gate) {
        this.atlas(grade, step);
      }

      if (step.syncFPS === 0 || time.st.gate || time.st.subsub || reflow) {
        this.transforms(grade, step, false);
      } else {
        mpos.ux.render(false);
      }
    },

    atlas: function (grade, step = {}) {
      const { tool, time } = mpvar;
      const { atlas, major } = grade;

      const drain = (atlas.drain ||= { queue: new Set() });
      if (step.syncFPS === 0) {
        step.queue = new Set(major.atlas.values());
      } else if (drain.queue.size) {
        for (const idx of drain.queue) step.queue.add(idx);
        drain.queue.clear();
      }

      if (!atlas.ctx || !step.queue.size) return;

      let batchDecoded = 0;
      let pendingInBatch = 0;
      const fuseOpen = !time.st.flush.fuse;

      function bprop(rect) {
        // 1. Skip if this specific rect already has an in-flight toSvg decode
        if (rect.state & Rect.ST_DIRTY) return false;

        // 2. Initial paint
        if (!(rect.state & Rect.ST_PAINTED)) return true;

        // 3. Bleed zone (3.5) vs. Trim viewport (4.0)
        if (rect.inPolar + 0.5 < grade.inPolar) return false;

        // 4. Economy LOD freezes pure CSS tweens only while quality stays low (< 0.5)
        if (rect.lod === 2 && time.quality < 0.5 && rect.ux.u.has("tween") && rect.ux.u.size === 1) return false;

        // 5. Trim (4.0) updates per delay; Bleed (3.5) defers until flush.fuse opens (unless interactive phase)
        const hasDelta = rect.ux.u.has("phase") || rect.ux.u.has("tween") || rect.ux.o > 0;
        if (!hasDelta) return false;

        return rect.inPolar >= grade.inPolar || rect.ux.u.has("phase") || fuseOpen;
      }

      // Qualify target mip tier via (type >= quality <= fovea), bounded by area-derived baseMip
      function qualifyMip(rect, isPhase, isTween) {
        const uv = rect.uv;
        const baseMip = (uv.baseMip ||= uv.mip);
        if (baseMip === "+0.25") return "+0.25";

        const inFovea = rect.inPolar >= grade.inPolar;
        if (inFovea && isPhase) return baseMip;
        if (!inFovea || (isTween && time.quality < 0.75)) return "+0.25";
        return baseMip;
      }

      // Collect & order all qualified rects: 0 = phase/unpainted, 1 = active tweens/mutations
      const candidates = [];
      for (const idx of step.queue) {
        const rect = grade.rects.get(idx);
        if (rect?.uv?.mip && bprop(rect)) {
          const isPhase = rect.ux.u.has("phase");
          const isTween = rect.ux.u.has("tween");
          const prio = isPhase || !(rect.state & Rect.ST_PAINTED) ? 0 : 1;
          candidates.push({ rect, prio, isPhase, isTween });
        }
      }
      //round robin
      candidates.sort((a, b) => a.prio - b.prio || (a.rect.paintFrame || 0) - (b.rect.paintFrame || 0));

      const MAX_IN_FLIGHT = time.quality < 0.5 ? 4 : 16;
      drain.active ||= 0;

      const totalBatch = candidates.length;
      for (let c = 0; c < totalBatch; c++) {
        const { rect, isPhase, isTween } = candidates[c];
        if (drain.active >= MAX_IN_FLIGHT) {
          drain.queue.add(rect.idx);
          continue;
        }
        const uv = rect.uv;
        const targetMip = qualifyMip(rect, isPhase, isTween);
        uv.slots ||= {};

        // 1. Copy-on-Write: detach from shared cell if interactive/mutated or signature changed
        const nextKey = mpos.mod.precept.simhashKey(rect, targetMip);
        if (uv.sharedKey && uv.sharedKey !== nextKey) {
          const prev = atlas.shared.get(uv.sharedKey);
          if (prev && --prev.refs <= 0) atlas.shared.delete(uv.sharedKey);
          uv.sharedKey = "";
          uv.detached = true;
          uv.slots[targetMip] = null;
        }

        // 2. Shared Cell Hit: reuse already-painted cell & skip toSvg completely
        // 2. Shared Cell Hit: reuse pending or painted cell & skip duplicate toSvg
        if (nextKey && !uv.sharedKey) {
          const hit = atlas.shared.get(nextKey);
          if (hit) {
            hit.refs++;
            hit.rects.push(rect);
            uv.sharedKey = nextKey;
            uv.slots[targetMip] = hit.slot;
            uv.mip = hit.slot.mip;
            uv.w = hit.slot.w;
            uv.x = hit.slot.x;
            uv.y = hit.slot.y;
            uv.wX = hit.slot.wX;
            uv.wY = hit.slot.wY;
            rect.state = (rect.state & ~Rect.ST_DIRTY) | Rect.ST_CELL | (hit.ready ? Rect.ST_PAINTED : 0);
            if (hit.ready) batchDecoded++;
            continue;
          }
        }

        // Consume dirty flags & lock only this rect while in-flight
        rect.state |= Rect.ST_DIRTY;
        pendingInBatch++;
        drain.active++;

        let sharedEntry = null;
        let done = false;
        const release = (painted = false) => {
          if (done) return;
          done = true;
          rect.state &= ~Rect.ST_DIRTY;
          drain.active = Math.max(0, drain.active - 1);
          if (painted) {
            batchDecoded++;
            rect.state |= Rect.ST_PAINTED;
            rect.paintFrame = step.frame;
            if (sharedEntry) {
              sharedEntry.ready = true;
              for (let r = 0; r < sharedEntry.rects.length; r++) {
                sharedEntry.rects[r].state |= Rect.ST_PAINTED;
              }
            }
          }
          if (--pendingInBatch <= 0) {
            if (grade.batch !== mpvar.batch) {
              grade.wait = false;
              return;
            }
            if (batchDecoded > 0) {
              if (mpvar.mat_shader.userData.t) {
                mpvar.mat_shader.userData.t.needsUpdate = true;
              }
              mpos.step.transforms(grade, step, false);
            }
          }
        };

        let slot = uv.slots[targetMip];
        if (!slot || slot.w === 0) {
          let mm = atlas.uv[targetMip];
          const wTarget = Number(targetMip);
          const cellsMipMax = Math.floor(mm.span / wTarget) * Math.floor(atlas.cells / wTarget);
          let allocMip = targetMip;
          let w, idxUVW;
          if (targetMip != "+1.00" && cellsMipMax > mm.idx) {
            w = wTarget;
            idxUVW = mm.idx;
          } else {
            allocMip = "+1.00";
            w = 1;
            idxUVW = atlas.uv["+1.00"].idx;
          }
          mm = atlas.uv[allocMip];
          const cols = mm.span / w;
          const yCheck = Math.floor(idxUVW / cols) * mm.map;
          if (yCheck + mm.map > atlas.size) {
            mm.span++;
            atlas.cells = Object.values(atlas.uv).reduce((sum, u) => sum + u.span, 0);
            for (const key in atlas.uv) atlas.uv[key].idx = 0;
            atlas.shared.clear();
            for (const r of grade.rects.values()) {
              if (r.uv?.mip) {
                r.uv.w = 0;
                r.uv.slots = null;
                r.uv.sharedKey = "";
                r.state &= ~(Rect.ST_CELL | Rect.ST_PAINTED | Rect.ST_DIRTY);
              }
            }
            drain.queue.clear();
            drain.active = 0;
            mpos.mod.setAtlas(grade);
            mpos.step.sync(grade);
            return;
          }
          mm.idx++;
          const x = (w === 1 ? 0 : atlas.uv["+1.00"].map * mm.xColumn) + (idxUVW % cols) * mm.map;
          const y = yCheck;
          slot = uv.slots[targetMip] = {
            mip: allocMip,
            w,
            x: (0.5 + x) | 0,
            y: (0.5 + y) | 0,
            wX: (0.0001 + ((0.5 + x) | 0)) / atlas.size,
            wY: (0.0001 + ((0.5 + y) | 0) + mm.map) / atlas.size,
          };
        }
        if (nextKey) {
          uv.sharedKey = nextKey;
          sharedEntry = { slot, refs: 1, ready: false, rects: [rect] };
          atlas.shared.set(nextKey, sharedEntry);
        }

        uv.mip = slot.mip;
        uv.w = slot.w;
        uv.x = slot.x;
        uv.y = slot.y;
        uv.wX = slot.wX;
        uv.wY = slot.wY;
        rect.state |= Rect.ST_CELL;
        const mm = atlas.uv[uv.mip];

        let options = { style: {} };
        options.style.transform = options.style.animation = "";

        if (rect.css && rect.css.style) {
          if (tool.diffs("flow", { rect: rect })) {
            options.style.top = options.style.right = options.style.bottom = options.style.left = "initial";
          }
        }

        if (!rect.el.clientWidth || !rect.el.clientHeight) {
          options.width = rect.bound.box.width;
          options.height = rect.bound.box.height;
        }

        if (rect.minor === "self" || rect.minor === "child") {
          options.filter = Clone.filterRoot;
          options.onClone = Clone.cloneRoot;
          options.stylePropertiesForNode = (source) => Clone.styleRoot;
        } else {
          Clone.lod(rect, options, totalBatch > 32 ? c / totalBatch : 0);
        }

        atlas.renderer
          .toSvg(rect.el, options)
          .then((clone) => {
            const image = new Image();
            image.addEventListener(
              "load",
              (e) => {
                atlas.ctx.clearRect(uv.x, uv.y, mm.map, mm.map);
                atlas.ctx.drawImage(e.target, uv.x, uv.y, mm.map, mm.map);
                e.target.src = "data:,";
                e.target.remove();
                release(true);
              },
              { once: true },
            );
            image.addEventListener("error", () => release(false), { once: true });
            image.src = clone.replace("viewBox%3D", "preserveAspectRatio%3D%22none%22%20viewBox%3D");
            options = clone = null;
          })
          .catch(() => release(false));
      }
    },

    /**
     * Process geometry matrix, texture, and event targets
     * @param {Grade} grade
     * @param {Object} step sync state
     * @param {Boolean} paint atlas breakpoint
     */
    transforms: function (grade, step, paint) {
      const { atlas, rects } = grade;
      const { frame, queue, syncFPS } = step;
      const { opt, time, tool } = mpvar;
      const { instanced, swatch } = atlas;

      //
      // Proceed with internal updates (meshes, raycast) before render
      // NOTE: syncFPS===0 is call from mod.add (versus reflow:pointer)

      //
      // Raycast whitelist (atlas/other): ux targets from inPolar (not reflow)
      // raycast.events[atlas|other] :: rect.el[dataIdx] :: synthetic dispatch
      const targetsAtlas = [];
      const targetsOther = new Map();

      /**
       * Backpropagate: broad queue is rated early, so prune categorical... or bypass (lossy determinism) with flush for holistic reconcile
       * @param {Rect} rect
       * @returns {Boolean} keep in queue
       */
      function bprop(rect) {
        // NOTE: inPolar gates rate (and push_back), but also flush ux detached after loss (scrolling, collapsing...)
        return rect.frame < 0 || queue.has(rect.idx) || ((rect.ux.u.size || rect.ux.o) && !time.st.flush.fuse);
      }

      let count = 0;
      let hasCSS3D;

      for (const [idx, rect] of rects) {
        if (!rect || rect.state & Rect.ST_REVOKED || !rect.major) continue;

        const isAtlas = rect.major === "atlas";
        //time.st.pingpong?
        if (paint && !isAtlas) continue;

        const rate = bprop(rect); //|| rect.minor === "wire";
        const inPolar = rect.inPolar + 0.5 >= grade.inPolar; // bleed+0.5 makes safe area

        if (!isAtlas) {
          //
          // Update major.other (loader, CSS3D, wire) mesh
          const scroll = rect.fix ? { x: 0, y: 0, fix: true } : false;
          const updated = rate && mpos.set.box(rect, { scroll: scroll, frame: frame });

          // Object3D loaded (rect.add>2, !detached, ?cached)
          if (rect.obj) {
            if (updated) mpos.set.use(rect.obj); // || rect.obj.animate

            // update visibility
            // NOTE: off-screen Mesh has no third material visibility state (unlike instancedMesh), so it "appears" more
            const vis = rect.fix ? true : inPolar;
            rect.obj.visible = vis;

            // raycast whitelist data-idx (O(1) lookup)
            if (vis) {
              targetsOther.set(rect.idx, rect);
              if (rect.obj.isCSS3DObject) hasCSS3D = true;
            }

            // other bloom wireframe
            if (opt.bloom && rect.ux.u.size) {
              rect.obj.traverse((c) => {
                if (c.isMesh) {
                  const mats = [].concat(c.material).filter((m) => m && m !== mpvar.mat_line);
                  mats.forEach((m) => (m.wireframe = true));
                  c.onAfterRender = () => {
                    mats.forEach((m) => (m.wireframe = false));
                    c.onAfterRender = () => {};
                  };
                }
              });
            }

            //
            // Update Animated Gifuct
            const keyframes = rect.obj.animate;
            if (vis && keyframes?.gif && time.st.pingpong) {
              let { gif, duration, gifCtx } = keyframes;

              // seek elapsed time frame
              const relative = keyframes.oldTime % duration;
              let index = 0,
                elapsed = 0;
              for (let i = 0; i < gif.length; i++) {
                elapsed += gif[i].delay;
                if (elapsed >= relative) {
                  index = i;
                  break;
                }
              }

              // draw from cache
              const cache = gif[index].cache;
              gifCtx.drawImage(cache, 0, 0, gifCtx.canvas.width, gifCtx.canvas.height);

              // Update THREE
              rect.obj.material[4].map.needsUpdate = true;
              keyframes.oldTime = time.now || performance.now();
            }

            // TODO: update sdf color
            if (rect.obj.isSDF && time.st.pingpong) rect.obj.update();
          }
        } else {
          //
          // Update major.atlas (shader) instance
          const i = count++;
          let box;
          if (rate || inPolar) {
            box = mpos.set.box(rect, { frame: frame, i: i });
            if (box && box !== Bloom.SKIP_XFORM) {
              instanced.setMatrixAt(i, box.matrix);
              toRange.mark(0, i);
            }
          }
          if (opt.bloom) {
            const code = typeof rect.bloom === "object" ? rect.bloom.code : Bloom.NONE;
            const hex = Bloom.swatch(code);
            instanced.getColorAt(i, swatch.old);
            if (hex) {
              swatch.old.setStyle(hex);
              instanced.setColorAt(i, swatch.old);
              toRange.mark(1, i);
            } else if (swatch.old.r !== 1 || swatch.old.g !== 1 || swatch.old.b !== 1) {
              swatch.old.setRGB(1, 1, 1);
              instanced.setColorAt(i, swatch.old);
              toRange.mark(1, i);
            }
          }

          //
          // Primitive feature differ (backgroundColor)
          // TODO: ad-hoc flags (clipping scroll, linked:toolgroup, catmull metaballs)
          if (inPolar && (rate || rect.ux.u.has("tween") || rect.ux.u.has("phase"))) {
            // Instance color phase (pre/post)
            instanced.getColorAt(i, swatch.old);

            // parse string and branch
            const style = rect.css.style || rect.el.style;
            const bg = style.backgroundColor;
            const rgba = bg.replace(/[(rgba )]/g, "").split(",");
            const alpha = rgba[3];
            if (!alpha || alpha > 0.1) {
              // color (no alpha channel)
              swatch.new.setRGB(rgba[0] / 255, rgba[1] / 255, rgba[2] / 255);
            } else {
              // hidden: dom default, or user-specified
              swatch.new.setStyle("cyan");
            }

            // differ colors update
            if (!tool.eq(swatch.old, { diff: swatch.new })) {
              instanced.setColorAt(i, swatch.new);
              toRange.mark(1, i);
            }
          }

          //
          // Update atlas uv and visibility
          const vis = -1;
          let x, y, z;
          const uv = rect.uv;
          if (rate || inPolar) {
            if (uv && uv.w > 0) {
              // rated structure/hierarchy crossed boundary
              if (uv && rect.state & Rect.ST_PAINTED && inPolar) {
                x = uv.wX;
                y = 1 - uv.wY;
                z = uv.w;
              } else if (inPolar || grade.inPolar > 3.5) {
                x = atlas.swatch.x;
                y = 1 - atlas.swatch.y;
              }
              // NOTE: count2++ here (not atlas.size) to reduce count of instance geometry
              // ...a pain to raycast (by index), but limits geometry to viewport
            }

            // update material: if DOM manipulated, may bleed or overdraw
            //atlas.uvOffset.setXY(i, x || vis, y || vis);
            //atlas.uvOffset.setZ(i, z || 1);

            const nx = x || vis;
            const ny = y || vis;
            const nz = z || 1;
            if (atlas.uvOffset.getX(i) !== nx || atlas.uvOffset.getY(i) !== ny || atlas.uvOffset.getZ(i) !== nz) {
              atlas.uvOffset.setXYZ(i, nx, ny, nz);
              toRange.mark(2, i);
            }
          }

          // Raycast whitelist [instanceId] (sparse O(1) slot: null when not pickable)
          // NOTE: event/raycast is strongly bound (like capture/bubble)
          targetsAtlas[i] = uv && inPolar /*&& rect.minor !== "self"*/ ? rect : null;
        }
      }

      //
      // Commit Updates
      if (instanced.count !== count || !time.st.flush.fuse) {
        instanced.count = count;
        instanced.computeBoundingBox();
        instanced.computeBoundingSphere();
      }
      toRange.commit(instanced, atlas.uvOffset);

      if (!paint) {
        grade.hasCSS3D = hasCSS3D;
        // transforms done (not atlas queue breakpoint)
        const { events } = mpos.ux.raycast;
        events.atlas = targetsAtlas;
        events.other = targetsOther;
      }

      // SyncFPS feedback loop
      const gate = paint ? false : syncFPS;
      mpos.ux.render(gate);
      // ...no await
    },
  },
  ux: {
    timers: {
      reflow: [],
      delay: [],
      clear: function (key) {
        const timers = this[key];
        for (let i = timers.length - 1; i >= 0; i--) {
          if (key === "delay") {
            cancelAnimationFrame(timers[i]);
            clearTimeout(timers[i]);
          } else {
            clearTimeout(timers[i]);
          }
          timers[i] = null;
          timers.splice(i, 1);
        }
      },
    },

    /**
     * Enqueue pointers to sync, from update types
     * @param {Event} e Event-like pointer
     */
    reflow: function (e) {
      const { ux, step } = mpos;
      const { grade } = mpvar;
      if (!grade) return;
      const queue = grade.major.queue;

      function enqueue(pointer) {
        queue.add(pointer);
        if (queue.size) step.sync(grade, pointer);

        if (pointer === "delay" && mpvar.opt.delay > 0) {
          ux.reflow({ type: e.type, value: mpvar.opt.delay });
        }
      }

      if (e.isIntersecting) {
        const pointer = e.target.getAttribute("data-idx");
        enqueue(pointer);
        return;
      }

      const [timer, timeout] = e.type === "delay" ? ["delay", e.value] : ["reflow", 1000 / 30];

      // Throttle scroll/resize without dropping trailing updates
      if (timer === "reflow" && ux.timers.reflow.length) return;
      ux.timers.clear(timer);
      if (e.value === -1) return;

      if (timer === "delay" && timeout <= 16.7) {
        ux.timers[timer].push(requestAnimationFrame(() => enqueue("delay")));
        return;
      }

      ux.timers[timer].push(
        setTimeout(() => {
          ux.timers.clear(timer);
          const { fov, camera, controls, renderer, rendererCSS } = mpvar;

          if (e.type === "resize") {
            const container = renderer.domElement.parentElement;
            fov.width = container.offsetWidth;
            fov.height = container.offsetHeight;
            fov.basis = (fov.width + fov.height) / 2;

            mpvar.uCenter.value.set(fov.width / 2, -fov.height / 2, 0);

            camera.aspect = fov.width / fov.height;
            if (camera.isOrthographicCamera) {
              camera.left = fov.width / -2;
              camera.right = fov.width / 2;
              camera.top = fov.height / 2;
              camera.bottom = fov.height / -2;
              camera.position.x = window.innerWidth / 2;
            }

            camera.updateProjectionMatrix();
            controls.update();

            renderer.setSize(fov.width, fov.height);
            rendererCSS.setSize(fov.width, fov.height);

            enqueue("resize");
          } else {
            enqueue(e.type);
          }
        }, timeout),
      );
    },
    /**
     * Render and update time/performance
     * @param {*} gate frame sync
     * @returns {Boolean} frame idle
     */
    render: function (gate) {
      const { grade, mat_shader, scene, camera, renderer, rendererCSS, tool, time, cache, opt } = mpvar;

      if (!document.hasFocus()) {
        // prevent framerate spikes on focus loss
        if (typeof gate !== "boolean") time(performance.now(), false);
        if (gate !== undefined && grade) grade.wait = false;

        // Let direct user input (wheel zoom / pan / resize) render immediately without jumping later
        if (typeof gate === "boolean") {
          const step = (time.slow || 0) + 1;
          const rampMs = Math.min(Math.max(opt.delay || 250, 250) * step, 4000);

          if (step <= 8) {
            time.slow = step;
            renderer.setPixelRatio(Math.max(0.25, time.quality * 0.5));
            if (opt.delay) mpos.ux.reflow({ type: "delay", value: rampMs });
          } else {
            // 3. drop frame excess (load, blur, dev console...)
            time.slow = Infinity;
            return;
          }
        }
      } else if (time.slow) {
        // restore... delay from opts?
        console.log("wake");
        time.slow = false;

        // restore dpr & immediately restart loop without dropping the wake frame
        renderer.setPixelRatio(1); // or tool.dpr()
        if (opt.delay) mpos.ux.reflow({ type: "delay", value: opt.delay });
      }

      // 1. Standalone caller (MapControls, ResizeObserver, or manual mpos.ux.render())
      //    If called from step.transforms, gate is already a boolean (true/false) and time() already ran.
      if (typeof gate !== "boolean") {
        time(performance.now(), false);
      }

      // 2. Release sync lock when returning from step.transforms
      if (gate !== undefined && grade) {
        grade.wait = false;
      }

      if (typeof gate === "boolean" && !gate && !time.st.gate) {
        time.commit(); // Free setter on non-rendering subframe exit
      }

      const obr = cache.get("onBeforeRender");
      if (obr && time.st.pingpong) {
        // NOTE: scope (pingpong) TESTS private time sequences (obr vs internal)
        // Subscribed Callbacks: scheduler assumes lossy idempotence
        // TODO: no xhr pollute
        // TODO: maximum call stack blocks texture update (i.e. Controls.target.lerp)?
        Object.values(obr).forEach((callback) => {
          if (typeof callback === "function") callback();
        });
      }

      //
      // Non-critical Routines
      if (time.st.gate) {
        // animation step
        grade?.group.traverse((obj) => {
          if (obj.animate) {
            if (obj.animate === true) {
              const animationTime = (time.now || Date.now()) / 500;
              // wiggle document root
              obj.rotation.x = Math.sin(animationTime) * 3.14 * (Math.PI / 180);
              obj.rotation.y = Math.cos(animationTime) * 3.14 * (Math.PI / 180);
              //obj.position.z = -9;
            } else if (obj.animate.gif) {
              // refresh SuperGif
              //obj.material.map.needsUpdate = true
            }
          }
        });
      }

      if (!time.st.flush.fuse) {
        tool.dpr();
        //if (grade?.atlas) grade.atlas.dpr = mpvar.fov.dpr;
      }

      if (time.st.gate || typeof gate !== "boolean") {
        // update RawShaderMaterial atlas instances (deprecated by TSL Node)
        //const texture = mat_shader.userData.t;
        //if (texture) texture.needsUpdate = true;

        //instanced.instanceColor.needsUpdate = true

        //
        // Compose Scene Effects
        scene.updateMatrixWorld();
        renderer.render(scene, camera);
        grade?.hasCSS3D && rendererCSS.render(scene, camera);

        time.commit();
        stats.update();
      }

      //requestAnimationFrame(this)
    },
    /**
     * Event propagation to target (idx of rect.major), and bubble delegate
     * @param {Event} e event
     * @returns {Object} target for dispatch
     */
    raycast: Object.assign(
      function raycast(e) {
        const { grade, camera, caret, opt, fov } = mpvar;
        const { events, pointer, raycaster, scratch } = raycast;
        events.synthetic.rect = null;
        events.synthetic.uv = null;

        // NOTE: update queue > transforms > inPolar > raycast.events[atlas|other] > raycast (group > layer 2)
        if (grade && grade.wait !== Infinity) {
          pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
          pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;

          raycaster.setFromCamera(pointer, camera);

          if (opt.arc !== 0) {
            const ray = raycaster.ray;
            const { hitPlane, pt, rayOrigin, rayDir } = scratch;
            hitPlane.constant = 0;

            if (ray.intersectPlane(hitPlane, pt)) {
              const halfW = fov.width * 0.5;
              const dx = pt.x - mpvar.uCenter.value.x;
              const u = Math.max(-0.999, Math.min(0.999, (dx * opt.arc) / halfW));
              const zDepth = (dx * dx * opt.arc) / (halfW * (1 + Math.sqrt(1 - u * u)));

              hitPlane.constant = -zDepth;
              ray.intersectPlane(hitPlane, pt);
              rayOrigin.set(pt.x, pt.y, 100);
              raycaster.set(rayOrigin, rayDir);
            }
          }

          const intersects = raycaster.intersectObjects(grade.group.children, false);
          let rect = null;
          let hit = null;

          for (let i = 0; i < intersects.length; i++) {
            const h = intersects[i];
            // O(1) whitelist + rect lookup via raycast.events[atlas|other]
            const candidate = h.object.isInstancedMesh ? events.atlas[h.instanceId] : events.other.get(h.object.userData.idx);

            if (candidate) {
              hit = h;
              rect = candidate;
              break;
            }
          }

          //
          // Synthetic Event: bottom phase (Native and Three)
          if (hit && rect) {
            //time.st.pingpong && tool.dpr(hit.distance)
            events.synthetic.rect = rect;
            events.synthetic.uv = hit.uv;

            //
            // minimap debug
            caret.title = rect.idx + rect.el.nodeName;
            const caretROI = caret.style;
            // visibility
            const color = rect.inPolar > 3 ? "rgba(0,255,0,0.33)" : "rgba(255,0,0,0.33)";
            caretROI.backgroundColor = color;
            // location
            if (rect.uv?.w) {
              const cell = 100 * (1 / grade.atlas.cells) * rect.uv.w;
              caretROI.width = caretROI.height = cell + "%";
              caretROI.left = 100 * rect.uv.wX + "%";
              caretROI.bottom = 100 * (1 - rect.uv.wY) + "%";
              caretROI.right = "inherit";
            } else {
              // structural mat.minor==="child"
              caretROI.backgroundColor = "transparent";
              caretROI.left = caretROI.bottom = "inherit";
              caretROI.right = 0;
            }
          } else {
            // TODO: use last events within timerange or proximity?
            // TODO: fallback events for special interactions
          }
        }
        return events.synthetic;
      },
      {
        events: {
          atlas: [], // instanceId -> Rect (dense O(1) array)
          other: new Map(), // data-idx   -> Rect (O(1) map)
          synthetic: { rect: null, uv: null },
        },
        raycaster: new THREE.Raycaster(),
        pointer: new THREE.Vector2(),
        scratch: {
          hitPlane: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
          pt: new THREE.Vector3(),
          rayOrigin: new THREE.Vector3(),
          rayDir: new THREE.Vector3(0, 0, -1),
        },
      },
    ),
    /**
     * Synthetic event dispatch, inferred by raycaster target phase (parallel to queue)
     * @param {PointerEvent} e pointer events (click, pointerdown, pointermove)
     * @returns {Boolean} filter inert events
     */
    event: function (e) {
      const { controls, time, grade, opt } = mpvar;
      if (!opt.pointer) return;

      const { rect, uv } = mpos.ux.raycast(e);
      const uxPass = !rect || !uv || !grade;
      let uxLoss = false;

      if (!uxPass) {
        const uxPure = e.type === "pointermove" && !rect.ux.u.has("phase");
        const uxIdle = e.type === "pointermove" && !rect.ux.u.size && !time.st.pingpong;
        const uxDeep = rect.minor === "native" && (rect.ux.u.size || rect.ux.o > 1);
        if (uxDeep) controls.enablePan = false;

        uxLoss = !uxDeep && (uxPure || uxIdle);
      }

      if (uxPass || uxLoss || !rect.bound?.box) {
        controls.enablePan = true;
        return;
      }

      const element = rect.el;
      const uvX = rect.bound.box.width * uv.x;
      const uvY = rect.bound.box.height * (1 - uv.y);

      const style = rect.css.style || rect.el.style;
      const position = style.position || "auto";
      const [scrollX, scrollY] = position === "fixed" ? [0, 0] : [window.scrollX, window.scrollY];
      //TODO: no perspective correction
      const x = uvX + rect.bound.left;
      const y = uvY + rect.bound.top;

      let emit;
      const kapturoo = grade.el;
      const bubklist = "[data-engine^=three], section#mp, .lil-gui";
      const emits = document.elementsFromPoint(x, y).filter((el) => {
        return kapturoo.contains(el) && !el.matches(bubklist);
      });

      if (emits.length) {
        emit = emits[0];
      } else {
        console.log("oob emit target");
      }

      const MouseEventInit = { view: element.ownerDocument.defaultView, bubbles: true, cancelable: true };
      let NodeWalker;
      if (emit) {
        MouseEventInit.screenX = x + scrollX;
        MouseEventInit.screenY = y + scrollY;
        NodeWalker = emit;
      } else {
        MouseEventInit.offsetX = uvX + scrollX;
        MouseEventInit.offsetY = uvY + scrollY;
        NodeWalker = element;
      }

      const event = new PointerEvent(e.type, MouseEventInit);
      NodeWalker.dispatchEvent(event);

      if (e.type === "click" || e.type === "pointerdown") {
        rect.ux.u.add("phase");
        grade.major.queue.add(rect.idx);
        mpos.step.sync(grade, "event");
      }
    },
  },
};

const Bloom = Object.freeze({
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
    const b = rect.bloom && typeof rect.bloom === "object" ? rect.bloom : (rect.bloom = Bloom.make());
    if (fuseOpen || b.ttl <= 0) {
      b.mask = 0;
      b.code = Bloom.NONE;
      b.ttl = 0;
    } else {
      b.mask &= ~(Bloom.F_WAVE | Bloom.F_CSS);
      b.ttl--;
    }
    return b;
  },

  // infect: child -> parent; brown only while energy holds
  infect(parent, energyOk) {
    const b = parent.bloom && typeof parent.bloom === "object" ? parent.bloom : (parent.bloom = Bloom.make());
    b.mask |= Bloom.F_PUSH;
    b.ttl = energyOk ? 1 : 0;
    b.code = energyOk ? Bloom.BROWN : Bloom.RED;
  },

  // preQualify: exact live frame-N check before calling set.css (zero off-by-one lag)
  preQualify(rect, grade, fuseOpen, boundaryCrossed, livePhase, entry) {
    if (fuseOpen || boundaryCrossed || livePhase || rect.frame < 0) return true;
    if (rect.css.simhash || rect.ux.o > 0 || rect.ux.u.size > 0) return true;
    if (entry?.hasTween || entry?.wasPhase) return true;
    const b = rect.bloom;
    if (b && (b.code !== Bloom.NONE || (b.mask & Bloom.F_PUSH) !== 0)) return true;

    // Live layout/geometry delta check (catches drag-resize, inner form scroll, and sibling reflows immediately)
    const cur = rect.bound;
    const prev = rect.diffs.bound;
    if (cur && prev && (cur.left !== prev.left || cur.top !== prev.top || cur.width !== prev.width || cur.height !== prev.height)) {
      return true;
    }
    return false;
  },

  // classify: post-css; matrix wins -> evict shallow (runs regardless of opt.bloom)
  classify(rect) {
    const b = rect.bloom && typeof rect.bloom === "object" ? rect.bloom : (rect.bloom = Bloom.make());
    b.mask |= Bloom.F_CSS;
    const hasDiff = rect.ux.u.size > 0;
    const hasMatrix = rect.ux.u.has("matrix");
    if (hasMatrix) b.mask |= Bloom.F_XFORM;

    if (!hasDiff && !(b.mask & Bloom.F_PUSH)) {
      b.code = Bloom.NONE;
    } else if (hasMatrix) {
      b.code = Bloom.RED; // evicted: full transform required
    } else if (b.mask & Bloom.F_PUSH && b.code === Bloom.BROWN) {
      b.code = Bloom.BROWN; // keep spread tag for frame paint
    } else {
      b.code = Bloom.GREEN; // pushed: shallow material/atlas path
    }
    return b;
  },

  // gate: independent skips for set.box (unified; runs regardless of opt.bloom)
  gate(rect, frame, hasScroll = false) {
    const b = rect.bloom;
    const sameFrame = rect.frame === frame;
    if (!b || typeof b !== "object") {
      return { skipCss: sameFrame, skipXform: false };
    }
    const settledThisFrame = sameFrame && (b.mask & Bloom.F_CSS) !== 0;
    const shallow = (b.mask & Bloom.F_WAVE) !== 0 && (b.mask & Bloom.F_XFORM) === 0;
    const hasObj = rect.major === "atlas" || Boolean(rect.obj);

    const skipCss = sameFrame;
    const skipXform = settledThisFrame && shallow && !hasScroll && hasObj && rect.frame >= 0 && b.code !== Bloom.RED;
    return { skipCss, skipXform };
  },

  swatch(code) {
    if (code === Bloom.GREEN) return "green";
    if (code === Bloom.RED) return "red";
    if (code === Bloom.BROWN) return "saddlebrown";
    return null;
  },

  sync(enabled, grade) {
    const flash = mpvar.mat_shader.userData.flashNode;
    if (flash.value && !enabled) {
      grade?.el?.querySelectorAll?.("[data-bloom]").forEach((el) => el.removeAttribute("data-bloom"));
      [mpvar.mat, mpvar.mat_shape].forEach((m) => (m.wireframe = false));
      const instanced = grade?.atlas?.instanced;
      if (instanced?.instanceColor) {
        const white = new THREE.Color(0xffffff);
        for (let i = 0; i < instanced.count; i++) instanced.setColorAt(i, white);
        instanced.instanceColor.needsUpdate = true;
      }
    }
    flash.value = enabled ? 1 : 0;
  },
});
//
// ==>
//

/**
 * Records state type of graded element
 */
class Rect {
  static ST_KEYED = 1 << 0;
  static ST_CELL = 1 << 1;
  static ST_PAINTED = 1 << 2;
  static ST_DIRTY = 1 << 3;
  static ST_REVOKED = 1 << 4;

  static makeUv(mip = "") {
    return { mip, baseMip: mip, w: 0, x: 0, y: 0, wX: 0, wY: 0, idx: 0, idxMip: 0, slots: null, sharedKey: "" };
  }

  state = 0;

  add = -1;
  bloom = Bloom.make();
  bound = {};
  css = { matrix: 0, rotation: { x: 0, y: 0, z: 0 }, scale: 1, style: { none: true }, tween: {}, simhash: false };
  diffs = { bound: {}, simhash: false };

  el = null;
  fix = false;
  frame = -1;
  idx = "";
  inPolar = 3;
  instanceId = -1;
  lod = 0;
  major = "";
  minor = "";
  prevBound = null;
  unset = false;

  uv = Rect.makeUv();
  ux = { i: 0, o: 0, u: new Set() };
  z = 0;

  constructor(node, opts = {}) {
    this.el = node;
    for (const k in opts) this[k] = opts[k];
  }
}

/**
 * Structure maps DOM:THREE state, per precept
 */
class Grade {
  /**
   * @param {Object} opts lambda access
   */
  constructor(opts) {
    this.depth = opts.depth;
    this.group.name = opts.selector || Date.now();

    const atlas = this.atlas;
    atlas.canvas = document.createElement("canvas");
    atlas.ctx = atlas.canvas.getContext("2d", { willReadFrequently: true, alpha: true, desynchronized: true });
    atlas.ctx.imageSmoothingEnabled = false;

    // TODO: offscreenCanvas, transferControls, multiple readback, imageBitmap, copyTexture...
    //developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Pixel_manipulation_with_canvas
    //devnook.github.io/OffscreenCanvasDemo/use-with-lib.html
  }

  atlas = {
    canvas: {},
    cells: 11, // divisor
    ctx: {},
    //inline: {}, // Clone
    renderer: {}, // Clone
    instanced: {},
    size: 512, // canvas area
    swatch: { alpha: "rgba( 0, 128, 128, 0.125 )", new: new THREE.Color(), old: new THREE.Color(), x: 0.6, y: 1.0 }, // cyan guide structure
    uv: {
      // mipmap[ratio]: { idx[count], span[cells], area[pixels] }
      "+0.00": { idx: 0, span: 0, area: 0 },
      "+0.25": { idx: 0, span: 1, area: 12 * 16 },
      "+0.50": { idx: 0, span: 2, area: 16 * 32 },
      "+1.00": { idx: 0, span: 5, area: 36 * 64 }, //this.#lock
      "+2.00": { idx: 0, span: 2, area: 128 * 128 },
    },
    uvOffset: {}, // atlas coordinate
    mmFull: false,
    shared: new Map(),
  };

  frame = 0;
  batch = ++mpvar.batch; // UID
  capture = {}; // pseudo:hover
  depth = 0; // root z, per precept
  el = {}; // root element
  elsMax = 0; // all data-idx
  elsMin = 0; // viewed rects
  group = new THREE.Group(); // isolate
  inPolar = 4; // view threshold
  // sets and subsets
  hasCSS3D = false;
  major = { atlas: new Set(), other: new Set(), queue: new Set(), revoke: new Set(), text: new WeakMap(), scripts: [] };
  rects = new Map(); // superset
  wait = false; // sync render
  //scroll: { x: window.scrollX, y: -window.scrollY };

  /**
   * MipMap cell availability
   * @param {Boolean} grow allocate more mip spans
   * @returns {Boolean} rebuild texture atlas
   */
  mmFull = (grow) => {
    const { atlas, major, rects } = this;

    // 1. Tally demand from actual atlas rects
    const demand = {};
    const cap = {};
    for (const key in atlas.uv) {
      const mip = Number(key);
      if (mip > 0) {
        demand[key] = 0;
        // Each tier owns `span` columns of width 1.0, subdivided by `mip` in both X and Y
        const cols = Math.floor(atlas.uv[key].span / mip);
        const rows = Math.floor(atlas.cells / mip);
        cap[key] = cols * rows;
      }
    }

    for (const idx of major.atlas.values()) {
      const mip = rects.get(idx)?.uv?.mip;
      if (mip && mip in demand) demand[mip]++;
    }

    // 2. Waterfall spillover: +2.00 overflows into +1.00; smaller tiers stay isolated
    if (demand["+2.00"] > cap["+2.00"]) {
      demand["+1.00"] += demand["+2.00"] - cap["+2.00"];
    }

    // 3. Check per-tier saturation and bump saturated spans
    let overflow = false;
    for (const key in demand) {
      if (key === "+2.00") continue;
      while (demand[key] > cap[key]) {
        overflow = true;
        if (!grow) break;
        atlas.uv[key].span++;
        // Recompute capacity immediately with updated span and total grid cells
        const nextCells = Object.values(atlas.uv).reduce((sum, u) => sum + u.span, 0);
        const mip = Number(key);
        cap[key] = Math.floor(atlas.uv[key].span / mip) * Math.floor(nextCells / mip);
      }
    }

    if (overflow) {
      if (grow) {
        atlas.cells = Object.values(atlas.uv).reduce((sum, u) => sum + u.span, 0);

        // Reset all tier cursors & force every rect to re-pack cleanly into the expanded atlas
        for (const key in atlas.uv) atlas.uv[key].idx = 0;
        atlas.shared.clear();

        for (const rect of rects.values()) {
          if (rect.uv?.mip) {
            rect.uv.w = 0;
            rect.uv.idx = 0;
            rect.uv.idxMip = 0;
            rect.uv.slots = null;
            rect.state &= ~(Rect.ST_CELL | Rect.ST_PAINTED);
            rect.frame = -1;
            rect.uv.sharedKey = "";
          }
        }

        mpos.mod.setAtlas(this);
      }

      atlas.mmFull = !grow;
      return true;
    }

    atlas.mmFull = false;
    return false;
  };
}

/**
 * toSVG options: default styles and filters, to shallow-copy and append
 */
class Clone {
  // object shape is defined: access Class[static value] or newInstance[value/constructor]
  // defaults: reduce memory, preserve whitespace, evict malformed or detached nodes
  static fontEmbedCSS = " ";
  static pixelRatio = 1;
  static style = {
    // toSvg(,{...}): position reset/offset
    margin: "initial",
    transform: "",
    animation: "",
  };
  static preferredFontFormat = "woff2";
  static imagePlaceholder = "data:,";
  static cloneTimeSliceMs = 0; // 16ms
  static stabilizationAttempts = 2;
  // toSvg(,{...}): size limit/force
  //width = "";
  //height = "";

  // style general element
  static styleNode = [
    ["background", "background-blend-mode", "background-color", "background-image", "background-position", "border", "border-bottom", "border-left", "border-radius", "border-right", "border-top", "bottom", "box-shadow", "box-sizing", "color", "content", "contain", "display"],
    ["filter", "flex-basis", "flex-direction", "flex-grow", "flex-shrink", "flex-wrap", "float", "font", "font-family", "font-size", "height", "inset", "left", "line-height", "list-style", "margin", "margin-left", "max-height", "max-width", "min-height", "min-width", "mix-blend-mode", "opacity"],
    ["overflow", "overflow-x", "overflow-y", "padding", "padding-left", "perspective", "position", "right", "rotate", "scale", "text-align", "text-decoration", "text-shadow", "text-transform", "top", "transform", "transform-origin", "vertical-align", "visibility", "width", "zoom", "z-index"],
  ].flat();

  // style isolate background
  static styleRoot = ["background", "background-color", "background-image", "background-position", "background-repeat", "background-size", "border", "border-radius", "box-shadow", "box-sizing", "content", "height", "opacity", "overflow", "width"];
  // style Stage 0-3
  // Draft CSS: full styleNode minus expensive raster/blend passes
  static styleDraft = Clone.styleNode.filter((p) => !["filter", "text-shadow", "mix-blend-mode"].includes(p));
  static styleEconomy = ["background-color", "border", "border-radius", "box-sizing", "color", "display", "float", "height", "margin", "opacity", "padding", "position", "width"];

  // filter node subtree (like mpos.mod.precept[allow|block])
  //static allow = new Set(["FORM", "FIELDSET", "MODEL-VIEWER" /* "PICTURE" */]);
  static block = new Set(["STYLE", "SCRIPT", "TEMPLATE", "IFRAME", "VIDEO", "SOURCE", "TRACK", "DATALIST" /* "#comment", "#cdata-section", "#text" */]);
  static voidrep = new Set(["IMG", "BR", "INPUT", "HR", "META", "CANVAS", "VIDEO" /* "IFRAME" */]);

  //
  // BUBKOO V2 RENDERER DEFAULTS (IN EXTENSION ORDER)

  static blockSel = [...Clone.block].join(",");
  exclude = Clone.blockSel; // CSS selector string for Bubkoo v2
  // exclude = Clone.block; // accepts CSS selectors for subtrees
  filter = Clone.filterNode;
  //if (true) return false
  // to copy onCloneNode

  stylePropertiesForNode = (source) => {
    // choose computed CSS before copy (to element/pseudo)
    return Clone.styleNode;
  };
  onCloneNode = (original, copy) => {
    // edit copy element (no filter/text nodes), not original
    //if (original.matches("[data-private]")) copy.textContent = "Hidden";
    // Object.assign(copy.style, { animation: "", transition: "" });
  };
  onClone = ({ root }) => {
    // one-off edit
    //root.querySelectorAll("[data-private]").forEach((node) => node.remove());
  };
  plugins = [
    // reusable behavior transform
  ];

  onImageErrorHandler = (capture) => {
    // without handler, error rejects capture
    console.log("v2error", capture);
  };

  // BUBKOO V2
  //

  /**
   * Progressive hierarchy filter using unified complexity load: siblings + depth * (children + 1)
   * Overlapping mip scale (centered at 0.5) avoids hard Gold/Silver/Bronze cliffs.
   */
  static filterNode = (clone, tier = 0, rootEl = null) => {
    const { grade } = mpvar;
    if (!clone || clone.nodeType > 3 || grade.wait === Infinity) return;

    if (clone.nodeType === 1) {
      const parentName = clone.parentElement?.nodeName;
      if (Clone.block.has(clone.nodeName) || Clone.block.has(parentName)) return;
      if (Clone.voidrep.has(clone.nodeName)) return true;
    }

    const el = clone.nodeType === 3 ? clone.parentElement : clone;
    const ancestor = el?.closest("[data-idx]");
    const rect = ancestor && grade.rects.get(ancestor.dataset.idx);
    if (!(ancestor && rect)) return true;

    const root = rootEl || ancestor;
    if (clone.nodeType === 1 && clone.isSameNode(root)) return true;

    // TEXT_NODE ownership: keep leaf text (p, td, leaf li), skip text owned by deeper [data-idx]
    if (clone.nodeType === 3) {
      return el.closest("[data-idx]") === root;
    }

    // Overlapping 2-bucket mip curve centered at 0.5 (smooth transition across 0.25 <-> 0.50 <-> 1.0+)
    const mip = Number(rect.uv?.mip) || 0.5;
    const mipScale = mip >= 0.5 ? 1 + (mip - 0.5) * 0.8 : 0.45 + mip * 1.1; // 0.25->0.725, 0.50->1.0, 1.0->1.4, 2.0->2.2
    const budget = Math.round((24 * mipScale) / (1 + tier * 0.85)); // Stage 0: ~17–53 | Stage 1: ~9–29

    // Measure semantic depth from root (skipping inert non-semantic wrappers)
    let depth = 0;
    let cur = el;
    while (cur && !cur.isSameNode(root) && depth < 16) {
      if (cur.matches?.(mpos.mod.precept.allow) || cur.hasAttribute?.("data-idx")) depth++;
      cur = cur.parentElement;
    }

    // Unified complexity load: siblings + depth * (children + 1)
    const siblings = el.parentElement?.children.length || 0;
    const children = el.children.length;
    const load = siblings + depth * (children + 1);

    if (load > budget) return;

    return true;
  };

  /**
   * Configure 3-stage waterfall (Stage 0: Normal, Stage 1: Draft, Stage 2: Economy Colored Outline)
   */
  // Inside Clone.lod (lines 1844-1878 of source:2):
  static lod(rect, options = {}, batchLoad = 0) {
    const { fov, time, opt } = mpvar;
    const mip = Number(rect.uv?.mip) || 0.5;
    const prevLod = rect.lod ?? -1;

    const resistance = mip >= 0.5 ? 0.55 + (mip - 0.5) * 0.75 : 0.25 + mip * 1.4;
    const pressure = Math.max(0, 1 - fov.dpr) * 0.55 + (1 - time.quality) * 0.55 + batchLoad * 0.35;

    let stage = 0;
    if (time.quality <= 0.25 || fov.dpr <= 0.25) {
      stage = 2;
      options.filter = (n) => n === rect.el;
      options.stylePropertiesForNode = () => Clone.styleEconomy;
      options.onClone = ({ root }) => Clone.economyClone(root, rect);
    } else if (pressure >= resistance || time.quality < 0.5) {
      stage = 1;
      options.filter = (n) => Clone.filterNode(n, 1, rect.el);
      options.stylePropertiesForNode = () => Clone.styleDraft;
      options.onClone = ({ root }) => {
        Clone.ghostClone({ root });
        if (opt.bloom) root.style.outline = "1px dashed #ffaa00"; // Visual provenance: Draft
      };
    } else {
      stage = 0;
      options.filter = (n) => Clone.filterNode(n, 0, rect.el);
      if (opt.bloom) {
        options.onClone = ({ root }) => {
          root.style.outline = "1px solid #00ffff"; // Visual provenance: Normal
        };
      }
    }

    rect.lod = stage;
    if (opt.bloom && prevLod !== stage) {
      console.debug(`[Clone.lod] idx=${rect.idx} stage=${prevLod}->${stage} (q=${time.quality}, dpr=${fov.dpr.toFixed(2)}, mip=${mip})`);
    }
    return stage;
  }

  static economyClone = (root, rect) => {
    const st = rect.css?.style && !rect.css.style.none ? rect.css.style : root.style;
    const bg = st.backgroundColor;
    const hasBg = bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent";
    const tone = rect.minor === "self" || rect.ux?.u.has("tween") || hasBg ? (hasBg ? bg : st.borderColor) : st.color;
    const stroke = tone && tone !== "rgba(0, 0, 0, 0)" ? tone : "rgba(128, 128, 128, 0.65)";

    if (root.tagName === "IMG") root.src = "data:,";
    if (root.tagName === "CANVAS") root.style.opacity = "0.15";

    root.style.background = `color-mix(in srgb, ${stroke} 22%, transparent)`;
    root.style.boxShadow = "none";
    root.style.outline = `1px solid ${stroke}`;
    root.style.outlineOffset = "-1px";
    root.replaceChildren();
  };

  /**
   * Void child to isolate parent background
   * @param {Node} clone
   */
  static filterRoot = (clone) => false;

  /**
   * Empty parent if children
   * @param {Node} clone
   */
  static cloneRoot({ root }) {
    root.replaceChildren();
  }

  static ghostClone = ({ root }) => {
    const mask = (str) => str.replace(/\S/g, (ch) => (/[A-Z0-9bdfhklt]/.test(ch) ? "\u2584" : "\u2582"));
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue.trim()) node.nodeValue = mask(node.nodeValue);
    }

    // quirky attr
    const fields = root.matches?.("input, textarea") ? [root] : root.querySelectorAll("input, textarea");
    fields.forEach((el) => {
      if (el.placeholder) el.placeholder = mask(el.placeholder);
      if (el.value) el.value = mask(el.value);
    });
  };
}

export { mpos, mpvar, Bloom, Rect, Grade, Clone };
