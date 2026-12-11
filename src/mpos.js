/**
 * @file Core Sync
 * @author KuThPa
 */

//import "./mpos.css"
import { mpload } from "./src/mpos_load.js";

import * as THREE from "three/webgpu";
import { attribute, uv, texture, uniform, instanceColor, mix, vec4, add, mul, div, positionWorld, modelWorldMatrix, clamp, float } from "three/tsl";

import { MapControls } from "./src/vendor/three/examples/jsm/controls/MapControls.js";
import { CSS3DRenderer, CSS3DObject } from "./src/vendor/three/examples/jsm/renderers/CSS3DRenderer.js";
import { GUI } from "./src/vendor/three/examples/jsm/libs/lil-gui.module.min.js";
import Stats from "./src/vendor/three/examples/jsm/libs/stats.module.js";

//import * as htmlToImage from '/src/vendor/html-to-image.js';
//const { toSvg, getFontEmbedCSS } = htmlToImage;
//import { toSvg, toCanvas, getFontEmbedCSS } from '/src/vendor/html-to-image.js' // BUG: > 11.11 getFontEmbed

/**
 * example JSDoc (subtypes first)
 * @typedef {object} atlas ?!
 * @property {object} uv ?!
 */

const mpvar = {
  batch: 0,
  cache: new Map([["onBeforeRender", {}]]),
  //cv: await window.cv(),
  time: (() => {
    const texFloorMs = 1000 / 60; // 60 consistently halts frames, but 90 falls on every 3rd frame
    let budgetMs = 1000 / 60;
    let delayMs = 500;

    let lastGateMs = 0;
    let lastTexMs = 0;
    let workStartMs = 0;
    let lastWorkMs = 0;

    return {
      quality: 1,
      slow: false,
      st: { gate: false, subsub: false, pingpong: false, flush: { fuse: 0 } },

      setDelay(val) {
        delayMs = !val || val <= 0 ? 0 : val < 1 ? val * 1000 : val;
        budgetMs = delayMs > 0 ? Math.min(Math.max(delayMs, 1000 / 240), 1000) : 1000 / 60;
        return delayMs;
      },

      get delay() {
        return delayMs;
      },

      reset() {
        lastGateMs = 0;
        lastTexMs = 0;
        lastWorkMs = 0;
        this.st.flush.fuse = 0;
      },

      due(key = "fuse", spanMs = 1000, now = performance.now()) {
        const deadline = this.st.flush[key];
        if (deadline === 0) {
          this.st.flush[key] = now + spanMs;
          return false;
        }
        if (!deadline || now >= deadline) {
          this.st.flush[key] = 0;
          return true;
        }
        return false;
      },

      latch(now = performance.now(), advance = true) {
        workStartMs = now;
        const elapsedMs = now - lastGateMs;
        const sinceTexMs = now - lastTexMs;

        // 0.9x tolerance absorbs setTimeout early-wakeup jitter at 120Hz (8.33ms)
        const tolerance = 0.98;
        const gate = elapsedMs >= budgetMs * tolerance;
        // Compare work cost against at least the 60Hz texture floor so 120Hz ticks don't self-starve
        const effectiveBudget = Math.max(budgetMs, texFloorMs);
        const subsub = lastWorkMs < effectiveBudget * 0.8 || sinceTexMs >= texFloorMs * 0.8;
        const pingpong = (gate && subsub) || budgetMs - elapsedMs >= 12;

        if (advance) {
          if (gate) {
            lastGateMs = now;
            this.due("fuse", 1000, now);
            // lastTexMs
          }
          if (pingpong) {
            lastTexMs = now;
          }
        }

        const ratio = lastWorkMs > 0 ? budgetMs / lastWorkMs : 1;
        this.quality = Math.max(0.125, Math.min(1, +ratio.toFixed(3)));
        this.st.gate = gate;
        this.st.subsub = subsub;
        this.st.pingpong = pingpong;
      },

      commit(now = performance.now()) {
        if (workStartMs > 0) {
          const sample = now - workStartMs;
          lastWorkMs = lastWorkMs > 0 ? lastWorkMs * 0.5 + sample * 0.5 : sample;
          workStartMs = 0;
        }
      },
    };
  })(),

  fov: { basis: 1024, dpr: 1, width: window.innerWidth, height: window.innerHeight, z: 8 },
  opt: {
    request: "xml_suite.html",
    selector: "main",
    custom: "media/tetrix.svg",
    depth: 8,
    inPolar: 4,
    arc: 0.0,
    delay: 500, //16.666
    bloom: false,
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
  mat_line: new THREE.MeshBasicMaterial({ color: "cyan", wireframe: true }),
  mat_shader: (() => {
    const atlasMap = texture(new THREE.Texture());
    const atlasSize = uniform(1.0);
    const flashMix = uniform(0);
    const uvOffsetAttr = attribute("uvOffset", "vec3");

    const scaledUv = div(mul(uv(), uvOffsetAttr.z), atlasSize);
    const vUv = add(uvOffsetAttr.xy, scaledUv);

    const mat = new THREE.MeshBasicNodeMaterial();
    //mat.transparent = true;
    // fragmentNode outputs exact texture sample when flashMix=0, or blends instanceColor when opt.bloom is active
    const sampled = atlasMap.sample(vUv);
    mat.fragmentNode = mix(sampled, vec4(instanceColor, sampled.a), mul(flashMix, 0.5));
    mat.userData.mapNode = atlasMap;
    mat.userData.atlasSizeNode = atlasSize;
    mat.userData.flashNode = flashMix;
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
      const epsilon = 3;
      function dec(v, eps) {
        // to decimal precision
        const numeric = typeof v === "number" && !isNaN(v) && isFinite(v);
        v = numeric ? +v.toFixed(eps) : v;
        return v;
      }

      if (opts.diff) {
        // compare objects
        const A = value;
        const B = opts.diff;

        if (opts.string) {
          // string === string
          equals = JSON.stringify(A) === JSON.stringify(B);
        } else {
          // keys === keys
          let a, b;
          for (const key in A) {
            a = A[key];
            b = B[key];
            equals = key in B ? dec(a) === dec(b) : false;
            if (!equals) break;
          }
        }
        // ...or: A.isSameNode(B), |A-B|<0.001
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
          if (term instanceof mpRect) {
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
        return fetch(new URL(packet, import.meta.url))
          .then((response) => response.text())
          .then((html) => {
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
    diffs: function (type, opts = {}) {
      let differ = false;
      const { rect } = opts;
      const style = rect.css.style || rect.el.style; // computed, or direct (if not priority)

      //
      // Different from baseline (default generic primitive)

      if (type === "rect") {
        // should TRUE indicate need for action, like other diffs, despire FALSE being the problem?
        //rect.el.naturalWidth, rect.el.naturalHeight

        // WARNING: bipolar feature test... not to be passed to ux.u?
        // force flush, similar to syncFPS===0 (but saved rect)
        // - NO ATLAS CELL (UX.CHANGE/PRIOR) AND MUST SET: frame:-1 :
        // - NO SIZE ELEMENT AND MUST SET: ATLAS?
        //

        differ = !rect.el.clientWidth || !rect.el.clientHeight;
        // NOTE: opts.whitelist quirks ( || el.matches("a, img, object, span, xml, :is(:empty)" )
      } else if (type === "matrix") {
        // NOTE: style source may re-prioritize by accumulating frames
        const newFrame = rect.frame === -1;

        /*const newTransform =
          (rect.bound.width / rect.bound.height).toFixed(1) !==
          (rect.bound.box.width / rect.bound.box.height).toFixed(1);*/

        // some epsilon of tolerance (px vs subpixels): near eps 0.05 and toFixed(1)
        let newTransform = Math.abs(rect.bound.width / rect.bound.height - rect.bound.box.width / rect.bound.box.height) > 0.033;

        // secondary route to qualify transform hint (tool.eq(...), height/width, height1-height2)
        // such as mp-native, but not diminish performance or be "sticky"
        /*if (!newTransform && rect.ux.i && rect.minor === "poster") {
          let m6Ancc = rect.el.parentElement.closest("[data-idx]");
          m6Ancc &&= mpvar.grade.rects.get(m6Ancc.dataset["idx"]);
          m6Ancc &&= m6Ancc.css.style.transform?.startsWith("matrix");
          newTransform = m6Ancc;
        }*/

        // newTranslate cannot be easily inferred from cascade, top/right/bottom/left

        differ = newFrame || newTransform || style.transform?.startsWith("matrix");
      } else if (type === "tween") {
        // NOTE: loose definition
        // ...transform, filter, overlay, allow-discrete
        const keyframes = (style.transitionProperty !== "" && parseFloat(style.transitionDuration) > 0) || (style.animationName !== "none" && style.animationPlayState === "running");
        differ = keyframes;
      } else if (type === "flow") {
        // NOTE: if position overflows scrollOffset, canvas may not draw
        differ = style.zIndex >= 9 && (style.position === "fixed" || style.position === "absolute");
        //&& !!(parseFloat(style.top) || parseFloat(style.right) || parseFloat(style.bottom) || parseFloat(style.left))
      } else if (type === "phase") {
        // NOTE: get :pseudo capture once per frame for all rects
        let css = rect.css;
        if (css) {
          // deepest :pseudo match cache ref (to avoid per-element / per-frame)
          const root = rect.el.parentElement || document.body; // NOTE: document.body is excessive, but may prevent error in a loop
          let capture = opts.capture || {
            hover: [...root.querySelectorAll(":hover")].pop(),
            active: [...root.querySelectorAll(":active")].pop(),
            focus: root.querySelector("[data-idx]:focus"),
          };

          // NOTE: pseudo (or unset prior frame) enqueued for atlas
          differ = rect.major === "atlas" && rect.minor !== "child" && (rect.el === capture.hover || rect.el === capture.active || rect.el === capture.focus);
        }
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

      fov.dpr = Math.max(Math.min(eDPI, 2), 0.25);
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
    end: function () {
      const { scene, grade } = mpvar;

      // 1. Dispose all uncached Three.js objects (including nested GLTF children, InstancedMesh, LineSegments)
      if (scene) {
        const roots = scene.children.filter((obj) => obj.isGroup);
        for (const root of roots) {
          root.traverse((obj) => {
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
                // Dispose any standard maps (map, normalMap, roughnessMap, etc.) & TSL mapNode textures
                for (const val of Object.values(mat)) {
                  if (val?.isTexture && !val.userData?.cache) val.dispose();
                }
                if (mat.userData?.mapNode?.value?.isTexture && !mat.userData.mapNode.value.userData?.cache) {
                  mat.userData.mapNode.value.dispose();
                }
                mat.dispose();
              }
            }
          });
          root.removeFromParent();
        }
      }

      // 2. Disconnect observers & strip DOM markers
      mpos.ux.observer?.disconnect();
      //mpos.ux.timers.clear("delay");
      mpos.ux.timers.clear("reflow");
      document.querySelectorAll("[data-idx]").forEach((el) => el.removeAttribute("data-idx"));

      // 3. Remove all CSS3DRenderer clones
      mpvar.rendererCSS?.domElement.querySelectorAll("[data-batch]").forEach((el) => el.remove());

      // 4. Remove ALL atlas canvases (prevents duplicate canvases if update() is hammered)
      document.querySelectorAll("#mp #atlas canvas").forEach((c) => c.remove());

      // 5. Clear active grade collections (leaves mpvar.cache untouched)
      if (grade) {
        ["atlas", "other", "queue", "revoke"].forEach((k) => grade.major[k].clear());
        grade.major.text = new WeakMap();
        grade.rects.clear();
      }

      return Promise.resolve("clear");
    },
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
      mpvar.renderer.setClearColor(0x00ff00, 0);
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
    ux.events.raycaster.layers.set(2);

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

    ux.observer = new IntersectionObserver(callback, {
      // relax view threshold
      scrollMargin: "50% 25%",
      threshold: [0.25, 0.5],
    });

    // detect for renderer, not graded DOMElement
    const resize = new ResizeObserver((entries) => {
      ux.reflow({ type: "resize" });
    });
    resize.observe(host);

    // User Events: cloned CSS
    //const cloneCSS = mp.querySelector("#css3d > div > div > div");
    //domElement.addEventListener("input", ux.event, false);

    window.stats = new Stats();
    host.appendChild(stats.dom);

    mpvar.gui = new GUI();
    mpvar.gui.domElement.classList.add("mp-native");

    const fps = (1 / 60).toFixed(4);
    const params = {
      request: [["xml_suite.html", "xml_track.html", "xml_guide.html", "xml_adslot.html"]],
      selector: [["body", "main", "custom"]],
      depth: [0, 32, 1],
      inPolar: [3, 4, 0.5],
      delay: [[0, fps / 4, fps / 2, fps, fps * 2, fps * 4, 125, 250, 333.3333, 500, 1000]],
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
          const ms = mpvar.time.setDelay(v);
          ux.reflow({ type: "delay", value: ms });
        } else if (key === "bloom") {
          mpvar.mat_shader.userData.flashNode.value = v ? 1 : 0;
          const instanced = mpvar.grade?.atlas?.instanced;
          if (!v && instanced?.instanceColor) {
            const white = new THREE.Color(0xffffff);
            for (let i = 0; i < instanced.count; i++) instanced.setColorAt(i, white);
            instanced.instanceColor.needsUpdate = true;
          }
        }
      });
    }

    mpvar.time.setDelay(opt.delay);

    //  resolve(opts)
    //  reject('err')
    //})

    //
    // warp geometry vertex on curve
    mpvar.uCurve = uniform(mpvar.opt.arc);
    mpvar.uCenter = uniform(new THREE.Vector3(mpvar.fov.width / 2, -mpvar.fov.height / 2, 0));
    mpvar.warpLens = (() => {
      // True un-squashed cylindrical circular transformation mapping
      const dx = positionWorld.x.sub(mpvar.uCenter.x);
      const u = dx.mul(mpvar.uCurve).div(uniform(mpvar.fov.basis));
      const u2 = u.mul(u);

      // Bound values safely inside the 1.0 circle radius boundary
      const safeSqrt = clamp(float(1.0).sub(u2), 0.0, 1.0).sqrt();
      const zOffset = dx
        .mul(dx)
        .mul(mpvar.uCurve)
        .div(uniform(mpvar.fov.basis).mul(float(1.0).add(safeSqrt)));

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
      allow: `.mp-allow,div,svg,main,article,section,header,footer,nav,aside,address,picture,figure,details,table,thead,tbody,tr,menu,ul,ol,dl,li:has(ul, ol, dl),form,fieldset,dialog,output,noscript`,
      block: `.mp-block,br,wbr,style,script,link,meta,template,map,source,track,colgroup,param,applet,canvas[data-engine*="three.js"], iframe:not([data-idx] iframe:where([src^="https://"], [src^="/"], [srcdoc*="//_THREE_"]))`, // head,
      poster: `.mp-poster,img,canvas,span,h1,h2,h3,h4,h5,h6,p,li,a,figcaption,summary,caption,th,td,dt,dd,label,button,input,select,textarea,pre,code,math`, // iframe[srcdoc]
      native: `.mp-native,app-root,canvas,iframe,frame,object,embed,video,audio[controls]`,
      native3d: `model-viewer,a-scene,babylon,three-d-viewer,#stl_cont,#root,.sketchfab-embed-wrapper,StandardReality`,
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
      /**
       * Parse formatted instructions (first, on add)
       * @param {(Comment|HTMLTemplateElement)} node #comment or template script
       */
      parse: function (node) {
        console.log("%cparse: " + (node.content || node).textContent.slice(0, 16), "color: #fff; background-color: #444;");
        try {
          const scriptNode = node.content ? node.content.querySelector("script") : null;
          const text = scriptNode ? scriptNode.textContent : node.textContent;

          if (text && text.includes("//_THREE_")) {
            //new Function(text)();
            const fn = new Function("THREE", "mpvar", "mpos", text);
            fn(THREE, mpvar, mpos);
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
      }
    },

    /**
     * Index nodes from selector
     * @param {mpGrade} grade
     * @param {Object} opts lambda access
     */
    treeFlat: function (grade, opts = {}) {
      const element = opts.selector || grade.el;
      const precept = opts.precept || this.precept;
      const parse = opts.parse || precept.parse;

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
          const rect = new mpRect(node, {});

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
     * @param {mpGrade} grade
     * @param {Object} opts lambda access
     */
    treeDeep: function (grade, opts = {}) {
      const precept = this.precept;

      const zSlot = opts.zSlot || 0;
      const depth = opts.depth - zSlot;
      console.log("zSlot", opts.zSlot);

      /**
       * Apply rated class (major:minor) and ux priority, to map DOM:THREE
       * @param {mpRect} rect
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

          if (rect.inPolar + 0.5 >= grade.inPolar) {
            // Begin Subsets: atlas || other
            mpos.set.key(grade, rect);
            // NOTE: counter logic duplicated in step sync queue (major, priority)
          } else {
            // NOTE: observe greedily on pageLoad...?
            mpos.ux.observer?.observe(rect.el);
            // NOTE: observe off-screen (!inPolar) elements...?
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
              const abortEls = grade.elsMin >= 1_024; //|| grade.elsMin > grade.elsMax
              const abortAtlas = grade.atlas.idxMip >= 256; // || grade.idxMip > grade.elsMin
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
     * @param {mpGrade} grade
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
        const rect = new mpRect(viewHelper, { idx: idx, major: "other", minor: "wire", z: -9, fix: true, add: 1 });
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
        for (const node of grade.major.scripts) this.precept.parse(node);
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
      let grade = opts.grade || new mpGrade(opts);

      //
      // Element NodeIterator for geometry type
      if (opts.grade) {
        const om = mpos.fnVar("omni", opts.selector, { grade });
        opts.selector = om.terms[0];
        if (!opts.selector) return grade;

        const m = mpos.fnVar("march", opts.selector, {});
        opts.zSlot = m.root;
        opts.depth = (opts.depth || grade.depth) + opts.zSlot;

        // grade append: element(s) extend existing
        this.treeFlat(grade, opts);
        this.treeDeep(grade, opts);
        this.treeSort(grade);
        grade.mmFull(true);
      } else {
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
        const RESERVE = Math.max(grade.elsMax * 4, 1024);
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
          mpClone.fontEmbedCSS = CSS; // async
        });
        atlas.renderer = htmlToImage.createRenderer(mpClone);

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
        const simhash = new MutationObserver((mutations) => {
          for (let i = 0; i < mutations.length; i++) {
            const target = mutations[i].target.nodeType === 3 ? mutations[i].target.parentElement : mutations[i].target;
            const indexed = target?.closest?.("[data-idx]");
            if (indexed) {
              const rect = grade.rects.get(indexed.dataset.idx);
              if (rect && rect.major === "atlas") rect.css.simhash = true;
            }
          }
        });
        simhash.observe(grade.el, { childList: true, characterData: true, subtree: true });

        //
        // OUTPUT
        mpvar.grade = grade;
        if (scene) scene.add(grade.group);
        grade.wait = false;
      }

      // NOTE: await tree recursion (of grade rects) is non-blocking (to sync),
      // but access to accumulate is naive (treeSort, load, old, unset...)

      // start frameloop
      const hasDelay = mpos.ux.timers.delay;
      if (opt.delay && !hasDelay.length) {
        grade.major.queue.add("delay");
        mpos.ux.reflow({ type: "delay", value: opt.delay });
      }

      // process frame, unless lambda append
      mpvar.time.reset();
      if (!opts.grade && !hasDelay) mpos.step.sync(grade);

      console.log("add grade:", grade);

      return grade;
    },
  },
  set: {
    /**
     * Rank visibility of elements in viewport
     * @param {mpRect} rect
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

            if (rect.diffs) rect.diffs.bound = rect.bound;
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
     * @param {mpGrade} grade
     * @param {mpRect} rect
     */
    key: function (grade, rect) {
      const _major_ = grade.major[rect.major];

      // idx type: major == string, grade.rects == number
      if (!rect.revoke && !_major_.has(rect.idx)) {
        grade.elsMin++;

        if (rect.major === "atlas") {
          if (rect.minor === "poster" || rect.minor === "native") {
            // NOTE: naive estimate of cells, or actual (elsMin/elsMax > mmReal)
            const atlas = grade.atlas;
            const area = rect.bound.width * rect.bound.height;
            let mip = "+0.50";

            // node FIFO, descending mip, area no priority sort
            const uvDsc = Object.keys(atlas.uv).sort((a, b) => Number(b) - Number(a));
            for (const key of uvDsc) {
              // NOTE: cumulative average requires async/await (deterministic)
              if (Number(key) > 0 && area >= atlas.uv[key].area) {
                mip = key;
                break;
              } else if (Number(key) <= 0) {
                // tiny "+0.00" is bad fraction..?
                mip = "+0.25";
              }
            }

            // set for atlas indexing
            rect.uv = { mip: mip };
            // structural rect (self, child) has no idx, dynamic size has extra idx
            // idx: atlas.uv["+1.00"].idx++, idxMip: atlas.uv["+?.??"].idx++
          } else if (rect.minor === "self") {
            //
            // support background images, with minimal mip (for performance and quantity)
            // ...but filter limit could be lifted to support bullets, or re-draw children elements (composite or registration?)
            const style = rect.css.style || window.getComputedStyle(rect.el); // ideally shared or saved, but no deep usage info yet
            const isStyled = style.backgroundImage !== "none" || style.backgroundColor !== "rgba(0, 0, 0, 0)";

            if (isStyled) rect.uv = { mip: "+0.25" };
          }
        } else if (rect.major === "other") {
          // STATES:
          // 1: to be added, 2: being added, 3: added
          rect.add = 1;
        }

        // add key
        _major_.set(_major_.size, rect.idx.toString());
      } else {
        // key exists(?) in grade:
        // - request to revoke internal/external?
        // - require flag, or assume if no element?
        if (rect.revoke) {
          //console.log("revoke keys");
          const revoke = grade.major.revoke;

          // delete
          for (const [i, idx] of _major_.entries()) {
            if (revoke.has(idx)) {
              _major_.delete(i);
              grade.rects.delete(idx.toString());
              // live public array..?
              revoke.delete(idx);
              // batch?
              //break;
            }
          }

          // dispose resources?
          //const Object3D = scene.getObjectByProperty("name", idx);
          //grade.elsMax--;
          //grade.elsMin--;
        }
      }
    },
    /**
     * Path to update or create geometry
     * @param {mpRect} rect
     * @param {Object} opts frame (or lambda flags)
     */
    box: function (rect, opts = {}) {
      const { geo, mat, fov, opt, grade } = mpvar;
      // bloom: diagnose lossy frames (isolate css/transform)
      // example: pingpong (interlace, stretch/offcenter), FOUC (bubble/phase, init/slow)
      // shallow: pre-qualified in step.rate (!matrix, phase/tween or idle), !pending creation

      const bloom = rect.bloom;

      // Accumulate Transforms: frame differ
      if (!bloom) mpos.set.css(rect, opts.frame);

      //
      // TYPE OF MESH FROM ELEMENT
      let object;
      if (rect.major === "atlas") {
        // Instanced Mesh
        object = new THREE.Object3D();
      } else if (rect.obj) {
        object = rect.obj;
      } else {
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
            //const loaded = mpvar.rendererCSS.domElement.querySelector(`[data-batch="${grade.batch}"] [data-idx="${rect.idx}"]`)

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
            //let plane = new THREE.PlaneGeometry(1, 1);
            //plane.translate(0, 0, -9);
            //const mesh = new THREE.Mesh(plane, mat_line);
            //mesh.animate = true;

            const material = mat.clone();
            material.vertexColors = true;
            //material.color = new THREE.Color(0xffffff);

            //const { left, right, top, bottom, width, height } = rect.bound;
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
      }

      /**
       * Update matrix for mesh from bounding rectangle
       * @param {Object} obj Object3D
       */
      function transform(obj) {
        const { css, bound } = rect;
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

        // z subset mimics DOM honor (not 100% faithful)
        // being expanded (for z-target ux) AND compressed (into view frustum)
        const zGrade = rect.z + 1; // NodeIterator index [ 1, 2, 3 ... ] from selector
        const zIndex = css?.style?.zIndex || "auto"; // user-agent stylesheet
        let zDomain = zIndex === "auto"; // inheritance assigned (mimic DOM honor)
        const zSign = zDomain || zIndex >= 0 ? 1 : -1;

        // SCALE domain => range
        let zRange = zGrade + (zDomain ? 0.5 : Math.abs(zIndex));
        const zScale = 1 - 1 / (zRange + 1);

        let z = zSign * zScale * (fov.z * 2);

        // extrude bias to cure z-fighting
        const extrude = rect.minor !== "self" && rect.minor !== "wire" ? fov.z / 2 + fov.z / 4 : 0;
        z += extrude;

        if (!obj.isCSS3DObject) {
          //Generic
          // group implies loader, with arbitrary scale
          const dummy = obj.isGroup ? new THREE.Object3D() : obj;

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
            obj.rotation.set(rX || 0, rY ? -rY : 0, rZ ? -rZ * gimbal : 0);
          }

          // NOTE: group affects raycast events and click-targets
          if (obj.isGroup) mpos.set.fit(dummy, obj);
        } else {
          // CSS3DObject
          obj.position.set(x, y, z);
          // element does not scale like group
          obj.userData.el.style.width = w;
          obj.userData.el.style.height = h;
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
          const dx = x - mpvar.uCenter.value.x;
          const u = Math.max(-1, Math.min(1, (dx * opt.arc) / fov.basis));

          // Exact structural depth calculation along the cylinder boundary
          const zOffset = (dx * dx * opt.arc) / (fov.basis * (1 + Math.sqrt(1 - u * u)));

          obj.position.setZ(z + zOffset);
          // Align the entire plane tangent to the circle path edge
          obj.rotation.y = -Math.asin(u);
        } else if (opt.arc === 0 && rect.major !== "atlas") {
          // Structural fallback to enforce absolute flat plane layout matrices at value 0
          obj.position.setZ(z);
          obj.rotation.y = 0;
        }

        //
        // Post-transform effects...?

        obj.updateMatrix();
      }

      //
      // Matrix Frame Update

      //transform(object);

      if (!rect.ux.u.has("matrix") && rect.major == "atlas" && false) {
        // IF NO MATRIX CHANGE, decompose from index
        // ((INSTANCE COUNT ALWAYS REBUILDS))
        // ((ORDER OO...?))
        const matrix = new THREE.Matrix4();
        grade.atlas.instanced.getMatrixAt(opts.i, matrix);
        matrix.decompose(object.position, object.quaternion, object.scale);
        object.updateMatrix();
      } else {
        transform(object);
      }

      let bprop = object;

      if (rect.add === 1) {
        rect.add = 2;
        //rect.obj.visible = false
        // Load Additional Resource (async)
        if (rect.minor === "loader") {
          bprop = rect.obj;
          mpload(rect, object);
          // NOTE: mpload callback now handles rect.add++ >= 2
        } else {
          // wire, native CSS3D (group already in grade.group, or replace with object)
          if (object !== rect.obj) rect.obj?.removeFromParent();
          grade.group.add(object);
          rect.obj = object;
          // Generic types: (wire, native CSS3D) could set rect.add if needed
          //mpos.set.use(object,true)
        }
      } else if (rect.add > 1 && !rect.obj) {
        // Object3D was detached by repeat attempts to add
        console.log("detached:", rect);
        rect.obj = mpvar.scene.getObjectByName(rect.idx);
      }

      // composed dummy/matrix needsUpdate: discard flash (of phase push_back)..?
      bprop = bloom ? false : bprop;
      return bprop;
    },
    /**
     * Bubble phase to accumulate matrix/style for differs (pre/post) to enqueue
     * @param {mpRect} rect
     * @param {Number} frame pointer reflow or delay
     * @param {Boolean} flash shallow propagation
     */
    css: function (rect, frame, bloom) {
      const { grade, tool, time, opt } = mpvar;
      const precept = mpos.mod.precept;

      // frame from delay or reflow
      if (frame > rect.frame) {
        if (rect.el.isSameNode(document.body)) {
          // viewHelper: doesn't need frame/css... unless body is selector, or phase capture?
          rect.frame = frame;
          return;
        }

        // css style: transform, transformOrigin, backgroundColor, zIndex, position
        const { ux, css, diffs } = rect;

        //
        // Differs (pre/post): stash
        // NOTE: inPolar sets rect.bound early (filter)

        diffs.phase = ux.u.has("phase");
        diffs.rotation = css.rotation;
        diffs.scale = css.scale;
        diffs.matrix = css.matrix;
        diffs.tween = css.tween;
        diffs.simhash = css.simhash; //TEST

        //
        // Differs feature: reset
        ux.u.clear();
        css.rotation = { x: 0, y: 0, z: 0 };
        css.scale = 1;
        css.matrix = 0;
        css.tween = {};
        css.simhash = null;

        //
        // Discrete style: reset
        // NOTE: properties like includeStyleProperties for toSvg/mpClone
        precept.tween.forEach((prop) => {
          //if (css.style?.hasOwnProperty(prop)) // need indirect
          css.tween[prop] = css.style[prop];
        });
        // passive flush/fuse (test #swarm/#flood)
        // NOTE: limit child count mmFull?
        //css.html = precept.simhash(rect.el.innerHTML);

        //
        // Explicit: diffs feature
        let matrix = tool.diffs("matrix", { rect: rect });
        // style computed for feature lazily / progressively
        if (css.style.none && (ux.i || matrix)) css.style = window.getComputedStyle(rect.el);
        // Priority ux: escalate
        if (rect.major === "atlas") tool.diffs("phase", { rect: rect, capture: grade.capture });
        const priority = tool.diffs("tween", { rect: rect }) || ux.u.has("phase") || diffs.phase || matrix;
        ux.o = priority ? ux.i + 1 : ux.i;
        //ux.o += ux.u.size;
        // compute qualified stylesheet (not inline)
        if (css.style.none && (ux.o || ux.u.size)) css.style = window.getComputedStyle(rect.el);

        //
        // Constants
        let el = rect.el;
        let max_depth = 8; // deep tree?
        let style;

        const hover = diffs.phase || (ux.o > 1 && ux.u.has("phase") && rect.el.matches(":hover"));

        while (matrix && el && max_depth--) {
          if (el.isSameNode(document.body) || el.isSameNode(document.documentElement) || !el.parentElement) {
            break;
          }

          // Ancestors (top-down) have frame update
          // DOM traverse
          const _rect_ = grade.rects.get(el.getAttribute("data-idx"));
          if (_rect_?.ux.o) {
            // output (rect.o) was escalated, but matrix (rect.u) may be removed in post if no differ (to reduce atlas queue)
            // if (_rect_.ux.u.has("matrix")) { // matrix was removed if unchanged, but output was escalated
            // accumulate ancestor matrix
            style = _rect_.css.style || css.style; // || window.getComputedStyle(el)

            if (style && style !== "none" /*tool.diffs("matrix", { rect: rect })*/) {
              // Parse CSS transforms. Prefer matrix3d() when available
              const transformStr = style.transform || "";

              // matrix3d(...) contains 16 values and can represent chained 3D transforms
              const matrix3d = transformStr.match(precept.matrix.m3d);
              if (matrix3d) {
                const nums = matrix3d[1].split(",").map((v) => parseFloat(v.trim()));
                if (nums.length === 16 && nums.every((n) => !Number.isNaN(n))) {
                  // Extract upper-left 3x3 rotation part
                  const R00 = nums[0],
                    R01 = nums[1],
                    R02 = nums[2];
                  const R10 = nums[4],
                    R11 = nums[5],
                    R12 = nums[6];
                  const R20 = nums[8],
                    R21 = nums[9],
                    R22 = nums[10];

                  // Decompose to Euler angles (order: X, Y, Z)
                  const sy = Math.sqrt(R00 * R00 + R10 * R10);
                  const singular = sy < 1e-6;
                  let rx = 0,
                    ry = 0,
                    rz = 0;
                  if (!singular) {
                    rx = Math.atan2(R21, R22);
                    ry = Math.atan2(-R20, sy);
                    rz = Math.atan2(R10, R00);
                  } else {
                    rx = Math.atan2(-R12, R11);
                    ry = Math.atan2(-R20, sy);
                    rz = 0;
                  }

                  css.rotation.x += tool.eq(rx);
                  css.rotation.y += tool.eq(ry);
                  css.rotation.z += tool.eq(rz);
                  css.matrix++;
                }
              } else {
                // Fallback to 2D matrix(...) and explicit rotate functions
                const matrix2d = transformStr.match(precept.matrix.m2d);
                if (matrix2d) {
                  const vals = matrix2d[1].split(",").map((v) => parseFloat(v.trim()));
                  if (vals.length >= 2 && !Number.isNaN(vals[0]) && !Number.isNaN(vals[1])) {
                    const scaleVal = Math.sqrt(vals[0] * vals[0] + vals[1] * vals[1]);
                    const ang = Math.atan2(vals[1], vals[0]);
                    css.scale *= scaleVal;
                    css.rotation.z += tool.eq(ang);
                    css.matrix++;
                  }
                }

                /*
                // NOTE: if transform functions chain with matrix(), matrix3d() should be non-empty.
                // NOTE: rotate3d() should test angle unit type (deg/rad/turn).

                // rotateX/Y/Z and rotate3d(x,y,z,angle)
                
                for (const axis of ['x', 'y', 'z']) {
                  const match = transformStr.match(new RegExp(`rotate${axis.toUpperCase()}\\(([^)]+)deg\\)`))
                  if (match) {
                    css.rotation[axis] += parseFloat(match[1]) * (Math.PI / 180)
                  }
                }

                const r3Match = transformStr.match(/rotate3d\(([^)]+)\)/)
                if (r3Match) {
                  const parts = r3Match[1].split(",").map(v => parseFloat(v.trim()))
                  if (parts.length === 4 && parts.every(n => !Number.isNaN(n))) {
                    const [ax, ay, az, angle] = parts
                    const rad = angle * (Math.PI / 180)
                    css.rotation.x += ax * rad
                    css.rotation.y += ay * rad
                    css.rotation.z += az * rad
                  }
                }*/
              }
            }
            //}
            if (hover) {
              // test: phase bubbles :hover (not focus/active), for contageous effects
              _rect_.ux.o++;
            }
          }

          //
          // Bloom: propagate effects (probabilistic but not scoped by ux.o like :hover)
          // bloom decay is per-frame (stateless, unlike phase which un-sets from ux differ)
          // TODO: verify propagation sweeps (in same frame pass) do not unset or stack in excess ?[:[?:]]

          // 0. reset:
          // NOTE: should be set
          // - not testing VISUAL css: set attr (not data-) to avoid DOM reflow
          // - set ONCE in transforms (!paint before render) AFTER ~rect.bloom accumulation
          // - set same as FROM step.rate, or match the criteria filter BELOW (rect.bloom && shallow)

          // _rect_.el.setAttribute('mpBloom', '');
          _rect_.el.toggleAttribute("data-bloom", false);
          if (bloom && opt.bloom) {
            // Examples: event synthesis of shallow selector >*< prospective/lossy

            // 1. telemetry mask: force ancestor
            rect.ux.u.size && _rect_.el.setAttribute("data-bloom", true);

            if (rect.major === "atlas") {
              // style: tween, inPolar...?
            } else if (rect.obj) {
              // 2. complex Object3D traversal
              // NOTE: materials also overwritten in transforms, render
              rect.obj.traverse((child) => {
                // group and children

                if (child.isMesh) {
                  child.userData.bloom = [];
                  let mat = Array.isArray(child.material) ? child.material : [child.material];

                  for (const m of mat) {
                    child.userData.bloom.push(m);
                    m.wireframe = true;
                  }

                  child.onAfterRender = function () {
                    // reset attribute
                    for (const m of this.userData.bloom) {
                      m.wireframe = false;
                    }
                    // Reset to Three.js default no-op
                    child.onAfterRender = function () {};
                  };
                }
              });

              //...scene/object, parent/childen, color/vertex, material/array?
            }

            // NOTE: excludes Elements without idx (here, or from step.rate > push_back)
          }

          // traverse DOM [allow, *]
          el = el.parentElement.closest("[data-idx]");
        }

        //
        // Rect style updates from frame, to reduce queue (atlas/transforms)
        // NOTE: inPolar pre-sets rect[bound/box], but "here" is "live" getBoundingClientRect
        rect.css = css;

        //
        // Implicit: compare frame result (pre/post) for "true" change
        // push_back: css captures <>> matrix

        // new html: passive not pageload
        // push_back: rate bubbles <>> phase
        const allow = precept.allow;
        //const newHTML = diffs.html ? diffs.html !== css.html && rect.major === "atlas" && rect.frame > 1 : false; // rect.el.matches([allow]) && rect.minor === "poster")
        const newHTML = rect.diffs.simhash;
        // new keyframe: transition, animation, or property
        const newTween = !tool.eq(diffs.tween, { diff: css.tween });

        // new bounding: (...or circle/square rotated 90-degrees?)
        const newTranslate = !tool.eq(diffs.bound, { diff: rect.bound });

        if (matrix || newTranslate || diffs.matrix !== css.matrix) {
          // NOTE: shallow style inheritance test
          // checks newTranslate (in addition to naive matrix)
          // or (for example) as rotating rectangle approaches 0-deg
          // it will "gimbal lock" OTHERWISE REMOVE THIS CLAUSE

          // new rotation:
          const newRotate = !tool.eq(diffs.rotation, { diff: css.rotation });
          // new matrices:
          const newTransform = newRotate || diffs.scale !== css.scale;

          // Implicit:
          // capture: atlas ignore most matrix   <<   transforms ignore old matrix
          // bubble:  atlas focus new style      >>   transforms focus atlas style
          if (newTransform || newTranslate) {
            ux.u.add("matrix");
          } else {
            // proactively
            if (!newTranslate) ux.u.delete("matrix");
          }

          //
          // Unset Features from Queue:
          if (ux.u.has("matrix")) {
            // element has technical transform
            // 3.5: coalesce features of transform<>>visibility
            //ux.o += ux.u.size;

            // probably resize
            const newSize = !tool.eq(diffs.bound.box, { diff: rect.bound.box }) || diffs.scale !== css.scale;
            // probably pagescroll
            const newScroll = newTranslate && !newSize && !css.matrix;
            // probably rotational symmetry
            const newSymmetry = !newSize && newRotate;

            // NOTE: if element leaves viewport visible (inPolar 3.5 bleed)
            // as transition/delay continues (play state=stopped),
            // texture will NOT UPDATE, without
            // ... flush.fuse or differ.html === css.html

            // increase rate: slider, resizable
            //if (newSize) ux.o += ux.u.size;
            // decrease rate: pure rotation
            if (newRotate && !newSize) {
              //&& ((!newTween || !ux.u.has("tween")) && (!newHTML || !newTransform))
              //ux.u.delete("tween");
              //ux.o = 0;
            }

            // test case: sync pingpongs ? atlas : transforms
            // so debounce basic scroll push_back (greedy toSvg),
            // but preserve direct ux.u matrix rotation (to avoid detached, parallax frames)
            // ...?
            if (newScroll && !time.st.pingpong) {
              ux.u.delete("tween");
              //ux.u.delete("phase");
            }
          }
        }

        // phase: pseudo/tween animation/transition
        // 1. state [playing/stopped/dirtyBroad]
        // 2. delay [...differs, ...callback(ms)]
        // 3. ...mp-custom?
        if (!newTween && ux.u.has("tween")) {
          // interpolate running animation
          // NOTE: bubble (lambda) children cascade (via rate)
          if (!ux.u.has("phase") && !time.st.pingpong) ux.u.delete("tween");
        } else if (newTween && !ux.u.has("tween")) {
          // detect incidental changes
          // NOTE: relaxing tween with pingpong may leave artifacts
          ux.u.add("tween");
        }

        // TEST: new html (deep? foreign? trivial?)
        if (newHTML) ux.o++;

        // bloom: shallow prospective flag (post-differ, pre-frame)
        const shallow = rect.ux.u.size && !rect.ux.u.has("matrix");
        rect.bloom = Boolean(bloom && opt.bloom && shallow);

        // frame has current ux diffs, regardless of access by step.sync
        rect.frame = frame;

        if (frame === 0) {
          // mouseevents (0) provide some increments
          // NOTE: rect.frame inits with -1
          const tick = 0.001;
          rect.frame += tick;
        }
      }

      return; // {width:w,height:h}
    },
    /**
     * update matrix manually
     */
    use: function (object, off) {
      const { time, fov } = mpvar;
      //if (!off && !time.st.subsub) return;

      const matrixUpdate = off ? "matrixAutoUpdate" : "needsUpdate";
      if (object.isInstancedMesh) {
        object.instanceMatrix[matrixUpdate] = !off;
        //object.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        //let center = new THREE.Vector3();
        if (off) {
          // raycast requires bounding sphere (not every frame!)
          let center = new THREE.Vector3(fov.width / 2, fov.height / 2, 0);
          object.boundingSphere = new THREE.Sphere(center, fov.basis * 2);
          // narrow AABB reduces coplanar intersect
          const min = new THREE.Vector3(-fov.width / 2, -fov.height, -99);
          const max = new THREE.Vector3(fov.width * 1.5, fov.height * 2, 99);
          object.boundingBox = new THREE.Box3(min, max);
        } else if (!time.st.flush.fuse) {
          // NOTE: limit range of z-index 99 may smooth occlusion by oversized models
          //object.boundingSphere = new THREE.Sphere(center, fov.basis * 2);
        }
      } else {
        if (object.isMesh || object.isGroup) object[matrixUpdate] = !off;

        if (object.isMesh && off) {
          object.geometry.computeBoundingBox();
        }
        //if (object.isGroup)
        //  object.children.forEach((child) => (child[matrixUpdate] = !off));
      }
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
     * Set group scale from dummy, on asset load
     */
    fit: function (dummy, group, opts = {}) {
      if (opts.add) {
        group.add(opts.add);
      }
      if (opts.depth) {
        group.userData.depth = true;
      }

      if (group.children.length) {
        let s2 = group.userData.s2;
        if (!s2) {
          const aabb = new THREE.Box3();
          aabb.setFromObject(group);
          s2 = Math.max(aabb.max.x, aabb.max.y);
          group.userData.s2 = s2;
        }

        const s1 = Math.max(dummy.scale.x, dummy.scale.y);
        const scalar = s1 / s2;
        group.scale.set(scalar, scalar * -1, group.userData.depth ? mpvar.opt.depth : scalar);

        // position
        group.position.copy(dummy.position);
        group.position.x -= dummy.scale.x / 2;
        group.position.y += dummy.scale.y / 2;
        group.translateZ(mpvar.fov.z / 2);

        group.updateMatrix();
        mpos.set.use(group, true);
        group.visible = true;
      }
    },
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
     * @param {mpGrade} grade
     * @param {Object} step sync state
     */
    rate: function (grade, step) {
      const { tool, time, opt } = mpvar;
      const { major } = grade;
      const { frame, queue } = step;

      // flags to interlace workloads
      const gate = step.syncFPS === 0 || (step.queue.has("delay") && time.st.gate) || (step.queue.has("scroll") && time.st.pingpong);

      //deepest :pseudo match (frame cache)
      const root = grade.el.parentElement;
      if (root && time.st.gate)
        grade.capture = {
          hover: [...root.querySelectorAll("[data-idx]:hover")].pop(),
          active: [...root.querySelectorAll("[data-idx]:active")].pop(),
          focus: root.querySelector("[data-idx]:focus"),
        };

      let inPolar, dirtyIn, dirtyOut;
      const dirtyBroad = Boolean(!time.st.flush.fuse || gate); // global

      for (const [idx, rect] of grade.rects) {
        //HTMLUnknownElementPrototype
        if (!rect || !rect.el || !rect.el.isConnected) {
          // first point of failure, but one of 10 modules in loop x1000
          // deleting keys by batch, not individually
          rect.revoke = true; // stub for unloading "other"
          grade.major.revoke.add(rect.idx);
          //mpos.set.key(grade, rect);
          continue;
        }

        // Phase: cascade (of events/effects) will push_back (from capture/bubble)
        // the ux.u feature diffs (style, matrix...) of pre/post (for css/transforms)
        rect.bloom = false; // ttl cancellable propagation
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
        if (dirtyIn || inPolar) mpos.set.css(rect, step.frame, true);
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

        //
        // Bloom children to enqueue interval, for props like inPolar, ux.u.size (tween)
        // TODO: smoke deep / selector filter
        let idx_capt, rect_capt, style, tween;
        if (!time.st.flush.fuse /*&& rect.childElementCount && (rect.ux.u.size)*/) {
          //const semantic = ":scope (nav, main, article, section, aside, footer)";
          const allow = " :scope > :is(mp, div, p, ul, ol, li, table, form, img, span, details)";
          //const block = ":scope > :not(br, hr, a, span, source, track, video, iframe)"; // summary, figcaption
          const child = rect.el.querySelectorAll([":scope > [data-idx], :scope > [data-idx] > [data-idx]", allow].join(","));

          //
          // Capture child relation (major.other lacks deep support, but data-idx may filter)
          // TODO: compare Set (not by length), notify to delete old keys
          // TODO: diffs (html particles #flood #swarm)
          rect.child = new Set(); // overwritten
          let max_depth = 16;
          for (const node_capt of child) {
            if (max_depth-- > 0) {
              // push_back: once property captured
              // set rect.ux.i++ to always integrate,
              // or stash discrete hook, and refine per-frame (lossy)

              // diff tween: animated children (.ticker)
              idx_capt = node_capt.dataset["idx"]; // undefined is ok
              style = window.getComputedStyle(node_capt); // TODO: check cache
              tween = tool.diffs("tween", { rect: { css: { style: style } } }); // ?

              // diff html: particles (#flood #swarm)
              const push_back = grade.rects.get(rect.idx);
              if (push_back.diffs.html) {
                const newHTML = push_back.css.html !== push_back.diffs.html;
                if (newHTML) tween = true;
              }

              if (tween) {
                rect_capt = { el: node_capt, idx: idx_capt, css: { style: style, tween: tween }, push_back: rect.idx };
                rect.child.add(rect_capt);
              }

              /*
                // anonymous child may lack [data-idx] of grade rect,
                // but contain properties to bubble to parent phase
                // or be "empty" tags (br, noscript)
                   // if (tween) ux.u.add("tween"); // once
                   // if (tween) ux.i++; //always
              */
            }
          }
          // ...background process to cascade?
        }

        // child evaluate: lossy/view
        // RATE reduces queue from css (which bubbles),
        // so also update children (must capture)
        //
        // [ TUNE to BYPASS queues if FRAME phase UNCHANGED MATRIX]
        //
        // PHASE[?PSEUDO+] > TRANSFORM[?MATRIX]
        // ux.u ONLY(?) SEGMENTS atlas (step.queue)
        // since transforms loop all rects (NOT step.queue),
        // BUT since css>phase is PRE-RATED (INCLUDING inPolar and pingpong)
        // box (and/or transforms) could
        //
        // transforms[rects] > box > css[?frame > ?...matrix] > transform > needsUpdate

        // smokeTerm: gate child propagation wave
        const smokeTerm = rect.child && time.st.gate; // && time.quality > 0.5
        if (smokeTerm) {
          for (const node_capt of rect.child) {
            idx_capt = node_capt.idx;

            if (idx_capt) {
              // Frame capture: non-linear, but less brutal than ux.u=all
              // may accrue frame ticks from multiple parents :)
              rect_capt = grade.rects.get(idx_capt);
              if (!rect_capt) continue;

              mpos.set.inPolar(rect_capt);
              // NOTE: some types may curate offscreen hitboxes?
              if (rect_capt.inPolar + 0.5 >= grade.inPolar) {
                // Bloom phase: propagate bubble
                mpos.set.css(rect_capt, step.frame, true);

                // Shallow clone: propagate captured props
                const noBloom = false;
                if (noBloom) {
                  rect_capt.frame = rect.frame;
                  if (rect.ux.u.size) rect_capt.ux.o += rect.ux.u.size;

                  for (const key of ["phase", "tween", "matrix"]) {
                    if (rect.ux.u.has(key)) rect_capt.ux.u.add(key);
                  }

                  if (rect.ux.u.size) step.queue.add(idx_capt);
                  //rect_capt.bloom = true;
                }
              }
            } else {
              // anonymous child lacks [data-idx] (of grade rect),
              // but may push_back captured properties to parent

              // NOTE: some types may curate offscreen hitboxes?
              if (node_capt?.css.tween && inPolar) {
                // node flags parent of animation (renewed by flush.fuse),
                // and keeps lambda terms (internal counter, pingpong loss)

                const push_back = grade.rects.get(node_capt.push_back);
                push_back.ux.u.add("phase");
                push_back.bloom = true;
                //node_capt.ux.o++; // once
                //if (tween) rect.ux.i++; //always

                //console.log("push_back", node_capt.push_back);
                // exit, assume homogenous properties
                break;
              }
            }
          }
          // ...background process to cascade?
        }

        if (opt.arc) {
          // mokeypatch a update (fix for shader/css3d/other)
          // BUG: trigger once like "move", and update minor.other
          rect.ux.u.add("matrix");
        }
      }

      // NOTE: stub of rect class, assumes homogenous atlas
      if (grade.major.revoke.size) mpos.set.key(grade, { major: "atlas", revoke: true });
    },
    /**
     * Process state of event queue, for element types
     * @param {mpGrade} grade
     * @param {(Number|String)} pointer type of invocation
     */
    sync: function (grade, pointer) {
      if (!grade || grade.wait || (pointer && !grade.major.queue.size)) {
        return;
      }

      const { opt, time, tool } = mpvar;
      grade.wait = true;

      // Framerate Limit: pivot execution priority of indeterminate queue
      time.latch();

      // private stash for atlas/transforms
      const step = {
        frame: 0,
        queue: new Set(grade.major.queue),
        syncFPS: pointer === undefined ? 0 : time.st.gate, // ux.render feedback loop
        quality: time.quality,
      };

      grade.major.queue.clear();
      let reflow = false;
      // NOTE: viewHelper moved to mod.add > treeSort
      if (pointer) {
        // SOFT-update: Observer or frame
        let observed = false;
        for (const idx of step.queue) {
          if (isFinite(idx)) {
            // new from Observer
            const rect = grade.rects.get(idx);
            if (rect) {
              mpos.set.inPolar(rect);
              mpos.set.key(grade, rect);
              observed = true;
            }
          } else if (["delay", "scroll"].includes(idx)) {
            reflow = true;
          }
        }
        if (observed) grade.mmFull(true);

        // increment frame (from timer id)
        if (step.queue.has("delay")) {
          const timer = mpos.ux.timers["delay"];
          step.frame = timer[timer.length - 1];
        }
      }

      //
      // Synthetic Event Pyramid: reduce, mask, bloom
      if (!pointer || reflow) {
        if (time.st.gate) this.rate(grade, step);
        // NOTE: or time.st.pingpong may load balance, if (>flush.fuse>) permits
      }

      /* // Output Basic:
      if (step.syncFPS === 0 || step.syncFPS) {
        this.atlas(grade, step);
      } else {
        this.transforms(grade, step);
      } */

      //
      // Output Interlaced: load-balancing
      if (step.syncFPS === 0) {
        // Init
        this.atlas(grade, step);
      } else if (!step.syncFPS) {
        // Subframe: secondary effects
        if (time.st.subsub) {
          // !!idle burst good
          this.transforms(grade, step);
        } else {
          // !!idle burst bad
          mpos.ux.render(step.syncFPS);
          // NOTE: render syncs performance deltas (unlike !grade.wait)
          // for example, matrix updates if !document.hasFocus (step.frame, inPolar)
        }
      } else {
        // Major Frame
        // NOTE: pingpong may replace gate, except fast :hover events may get stuck (TODO: fix tolerances)
        // ...pingpong here interlaces visually the loads!
        const pp = time.st.pingpong ? "atlas" : "transforms";
        this[pp](grade, step);
      }

      /* // WebWorker
      mpvar.worker.postMessage(
        {
          msg: "atlas",
          origin: "worker.js",
          opts: { rect: false }
        },
        []
      ) */
    },
    /**
     * Process texture atlas, from filtered elements
     * @param {mpGrade} grade
     * @param {Object} step sync state
     */
    atlas: function (grade, step = {}) {
      const { tool, fov, time } = mpvar;
      const { atlas, major } = grade;
      let { frame, queue, syncFPS, quality } = step;

      // queue next
      if (step.syncFPS === 0) step.queue = new Set(major.atlas.values());
      let index = step.queue.size;
      // breakpoints to paint
      step.paint = index >= 32 ? [index, Math.floor(index * 0.66), Math.floor(index * 0.33)] : [];

      //console.log("atlas queue", step.queue.size)
      if (!atlas.ctx || !step.queue.size) {
        // catch error: loop no canvas of rebuilt page (relic)
        // set !grade.wait or let modules work (render)
        mpos.step.transforms(grade, step);
        return;
      }

      /**
       * Backpropagate: broad queue is rated early, so prune categorical... or bypass (lossy determinism) with flush for holistic reconcile
       * @param {mpRect} rect
       * @returns {Boolean} keep in queue
       */
      function bprop(rect) {
        // always use phase
        if (rect.ux.u.has("phase")) return true;

        // initial mipmap
        const basePaint = rect.frame === -1 || !rect.uv.w;
        if (basePaint) return true;

        // structure
        const shell = rect.minor === "self" || rect.minor === "child";
        if (shell && !time.st.pingpong) return false;

        // filter threshold
        //const flood = time.quality < 0.125;
        //if (flood && time.st.flush.fuse) return false; // && !time.st.pingpong
        // Stage 2 (Economy): freeze non-interactive animation tweens while keeping existing cell visible
        if (rect.lod === 2 && rect.uv.w && rect.ux.u.has("tween") && rect.ux.u.size === 1) return false;
        // NOTE: skip toSvg and draw ghost text box

        //
        // Pruning
        let push;
        // mask (trim + bleed): bloom, differs, flush.fuse
        let inPolar = rect.inPolar + 0.5 >= grade.inPolar;
        if (inPolar) {
          // mask (trim): viewport
          inPolar = rect.inPolar >= grade.inPolar;

          // whitelist differs && opt-out pure matrix
          let prop = (rect.ux.o || rect.ux.u.size) && !(rect.ux.o <= 1 && rect.ux.u.size === 1 && rect.ux.u.has("matrix"));

          push = prop && (inPolar || !time.st.flush.fuse);
        }

        return push;
        // NOTE: css bumps ux.o if matrix is significant
        // NOTE: dont basePaint minimal shell, because onLoad draws unstyled container phase
      }

      // Structures for toSVG > Node Options:
      // clone > shallow copy { ...bounds, ...style }
      // 1. per-frame ref (inline): to grade-level props
      // 2. per-node copy: re/sets clone (options)
      // 3. per-node copy: re/sets clone.style
      let {
        renderer,
        load: { image /*, listener*/ },
      } = atlas;

      for (const idx of step.queue) {
        const rect = grade.rects.get(idx);

        // trim meta ux: reduce ANY queue of indirect affects!
        if (rect?.uv?.mip && bprop(rect)) {
          const uv = rect.uv;
          // toSvg options: reset shallow clone
          // NOTE: for feature tests, OOO is delimiting
          let options = { style: {} };
          options.style.transform = options.style.animation = "";

          // options.pixelRatio = step.quality * fov.dpr;
          // Object.assign(options, tool.pyr(rect.el.width, rect.el.height, 128*step.quality));

          //if (!rect.hasOwnProperty("matrix")) //stale frame?
          //if tool.diffs("matrix", { style: rect.css.style }) options.style.transform = "initial"

          if (rect.css && rect.css.style) {
            if (tool.diffs("flow", { rect: rect })) {
              options.style.top = options.style.right = options.style.bottom = options.style.left = "initial";
            }
          }

          //if (tool.diffs("rect", { rect: rect }))
          if (!rect.el.clientWidth || !rect.el.clientHeight) {
            // force box size
            options.width = rect.bound.box.width;
            options.height = rect.bound.box.height;
            //options.style.display = "inline-block" // tame pop-in
          }

          // reduce overhead for simple element (unless ghost text..?)
          if (rect.el.childElementCount === 0) options.filter = undefined;

          if (rect.minor === "self" || rect.minor === "child") {
            // isolate background (exclude child elements)
            // NOTE: filter could resolve DOM quirks (style bullets as background?)

            // filter all children
            options.filter = mpClone.filterRoot;

            // empty all Elements (once cloned)
            options.onClone = mpClone.cloneRoot;

            // reduce style to background
            options.stylePropertiesForNode = (source) => mpClone.styleRoot;

            // reset indeterminate offsets (whitespace, keyframes)
            // options.style.margin = "";
          } else {
            mpClone.lod(rect, options);
          }

          //
          // Set atlas cell
          let mm = atlas.uv[uv.mip];

          if (uv.w === undefined) {
            // assign mipmap from reserve and offset span cell (FIFO at canvas xy top)
            // 0. mip scale (set at treeDeep > setRect > key) observes inventory
            // 1. w == mip, but number (shader) not string (key)
            // 2. mips !=[1.00] have idxMip and idx (for easy 0-align, and hot swap)

            const cellsMipMax = ((mm.span / uv.mip) * atlas.cells) / uv.mip; // minus swatch key slot?
            if (uv.mip != "+1.00" && cellsMipMax > mm.idx) {
              // mip map [?.??]: span index is async/indeterminate
              uv.w = Number(uv.mip);
              uv.idxMip = mm.idx++;
            } else {
              // mip map [1.00]: default fallback
              uv.w = 1;
              uv.mip = "+1.00";
              uv.idx = mm.idx++;
            }

            mm = atlas.uv[uv.mip];

            //
            // Set UVW from cell mipmap
            // NOTE: spans align [ 1 < 1/x > 2 ] (non-zero, powers of two)
            const idxUVW = uv.w === 1 ? uv.idx : uv.idxMip; // idx==0 is falsy!
            const cols = mm.span / uv.w;
            const x = (uv.w === 1 ? 0 : atlas.uv["+1.00"].map * mm.xColumn) + (idxUVW % cols) * mm.map;
            const y = Math.floor(idxUVW / cols) * mm.map;

            // canvas bitwise rounding
            uv.x = (0.5 + x) | 0;
            uv.y = (0.5 + y) | 0;
            // shader xy (at bottom, +0.0001 from edge)
            uv.wX = (0.0001 + uv.x) / atlas.size;
            uv.wY = (0.0001 + uv.y + mm.map) / atlas.size;
          }

          atlas.renderer
            .toSvg(rect.el, options)
            .then((clone) => {
              // NOTE: before toSvg, syncronous pending sentinel is reserved (by uv mip and idx)
              image = new Image();
              image.addEventListener(
                "load",
                (e) => {
                  // image referred may be detached
                  // if (clone.width === 0 || clone.height === 0) { return; } // no box

                  atlas.ctx.clearRect(uv.x, uv.y, mm.map, mm.map);
                  atlas.ctx.drawImage(e.target, uv.x, uv.y, mm.map, mm.map);

                  // unload while replaced
                  e.target.src = "data:,";
                  e.target.remove();
                },
                { once: true },
              );

              //github.com/bubkoo/html-to-image/pull/146
              // v1.7.0 viewBox breaks SVG on Firefox (...brittle hack!)
              image.src = clone.replace("viewBox%3D", "preserveAspectRatio%3D%22none%22%20viewBox%3D");
              options = clone = null;
            })
            .catch((error) => {
              // bad image data, or sync reference (xml load/unload)
              //console.log("source error:", error);
              //console.warn('toSvg error:', rect.el, error)
            })
            .finally(next);
        } else {
          // shallow differ
          next();
        }
      }

      /**
       * queue next, breakpoint or complete
       */
      function next() {
        // flood GC exit
        if (grade.batch !== mpvar.batch) return;
        const paint = step.paint.indexOf(index) > -1;
        index--;
        if (paint || index === 0 || !document.hasFocus()) {
          // TODO: focus loss could result in stale textures...?
          mpos.step.transforms(grade, step, paint);
        }
      }
    },
    /**
     * Process geometry matrix, texture, and event targets
     * @param {mpGrade} grade
     * @param {Object} step sync state
     * @param {Boolean} paint atlas breakpoint
     */
    transforms: function (grade, step, paint) {
      const { atlas, major, rects } = grade;
      const { frame, queue, syncFPS } = step;
      const { opt, time, tool } = mpvar;

      //console.log("step.queue", step.syncFPS, step.queue.size);

      //
      // Proceed with internal updates (meshes, raycast) before render
      // NOTE: syncFPS===0 is call from mod.add (versus reflow:pointer)

      //
      // Raycast whitelist (atlas/other): ux targets from inPolar (not reflow)
      // [targets] ?: [atlas/other] :: rect.el[dataIdx] :: synthetic dispatch
      // [atlas/other] ?: instanceId / Mesh.userData.el
      // dispatch event: { rect: {...el}, uv: {...xy}, ...dataIdx }
      const targets = [];
      /**
       * Backpropagate: broad queue is rated early, so prune categorical... or bypass (lossy determinism) with flush for holistic reconcile
       * @param {mpRect} rect
       * @returns {Boolean} keep in queue
       */
      function bprop(rect) {
        // NOTE: inPolar gates rate (and push_back), but also flush ux detached after loss (scrolling, collapsing...)
        return rect.frame < 0 || queue.has(rect.idx) || ((rect.ux.u.size || rect.ux.o) && !time.st.flush.fuse);
        //return rect.frame < 0 || queue.has(rect.idx) || rect.inPolar >= grade.inPolar || ((rect.ux.u.size || rect.ux.o) && !time.st.flush.fuse);
      }

      //time.st.pingpong?
      if (!paint) {
        //
        // Update major.other (loader) mesh
        //grade.scroll = { x: window.scrollX, y: window.scrollY }
        for (const [count, idx] of major.other) {
          const rect = rects.get(idx);
          const rate = bprop(rect); //|| rect.minor === "wire";

          let scroll = rect.fix ? { x: 0, y: 0, fix: true } : false;
          const newBox = rate && mpos.set.box(rect, { scroll: scroll, frame: frame });

          // Object3D loaded (rect.add>2, !detached, ?cached)
          if (rect.obj) {
            if (newBox) mpos.set.use(rect.obj); // || rect.obj.animate

            if (!newBox) {
              //console.log("!newBox other")
            }

            // raycast whitelist data-idx
            targets.push("r_idx_" + rect.idx);

            // update visibility
            // NOTE: off-screen Mesh has no third material visibility state (unlike instancedMesh), so it "appears" more
            const vis = rect.fix ? true : rect.inPolar + 0.5 >= grade.inPolar;
            rect.obj.visible = vis;
            //if ( rect.add === 3 ) rect.add = 4
            //( while rect.obj.children.length-- ) {} // subgroups

            //
            // Update Animated Gifuct
            const keyframes = rect.obj.animate;
            if (vis && keyframes?.gif && time.st.pingpong) {
              let { gif, duration, gifCtx /*, tempCtx, frameImageData*/ } = keyframes;

              // seek elapsed time frame
              const relative = keyframes.oldTime % duration;
              let index,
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

              // Effect Manipulation..?
              //matt-way.github.io/gifuct-js/javascripts/main.js

              // Update THREE
              rect.obj.material[4].map.needsUpdate = true;
              keyframes.oldTime = performance.now();
            }

            // TODO: update sdf color
            if (rect.obj.isSDF && time.st.pingpong) rect.obj.update();
          }
        }
      }

      //
      // Update major.atlas (shader) instance
      const { instanced, swatch } = atlas;

      let newBox, newRGB, newUVW;
      //console.log("queue", queue);

      for (const [count, idx] of major.atlas) {
        const rect = rects.get(idx);
        const rate = bprop(rect);

        if (!rect) {
          // TODO: possibly rect.el could be replaced __?
          // TODO: notify instanced count of removal/absence of element/key
          //newBox = true;
          //ontinue;
          //if (!time.st.flush.fuse) newBox = true
        }

        const inPolar = rect.inPolar + 0.5 >= grade.inPolar; // bleed+0.5 makes safe area

        //let dummy = rate //|| rect.ux.u.has("matrix");
        let box;
        if (rate || inPolar) {
          // oob: boxes still MOVE beyond visible viewport (inPolar)... but EFFECTS degrade!
          box = mpos.set.box(rect, { frame: frame, i: count });
          if (box) {
            instanced.setMatrixAt(count, box.matrix);
            newBox = true;
          }

          //mpos.set.box(rect, { frame, i: count }) && (
          //  instanced.setMatrixAt(count, mpos.matrix),
          //  newBox = true
          //);
        }

        // ... maybe UX PHASE could INHERIT a MATRIX,
        // but if RATE changes CAPTURE, it should be THOROUGH
        if (opt.bloom && (box || rect.bloom)) {
          // green: bloom shallow skip, red: matrix transform updated
          instanced.getColorAt(count, swatch.old);
          swatch.old.setStyle(!rect.bloom ? "orange" : "green");

          instanced.setColorAt(count, swatch.old);
          newRGB = true;
        }

        //
        // Primitive feature differ (backgroundColor)
        // TODO: ad-hoc flags (clipping scroll, linked:toolgroup, catmull metaballs)

        if (inPolar && (rect.ux.u.has("tween") || rect.ux.u.has("phase"))) {
          // Instance color phase (pre/post)
          //let swatchOld = atlas.swatch.old;
          instanced.getColorAt(count, swatch.old);

          // parse string and branch
          const style = rect.css.style || rect.el.style;
          let bg = style.backgroundColor;
          let rgba = bg.replace(/[(rgba )]/g, "").split(",");
          const alpha = rgba[3];
          if (!alpha || alpha > 0.1) {
            // color (no alpha channel)
            swatch.new.setRGB(rgba[0] / 255, rgba[1] / 255, rgba[2] / 255);
          } else {
            // hidden: dom default, or user-specified
            swatch.new.setStyle("cyan");
          }

          // differ colors update
          const equalColor = tool.eq(swatch.old, { diff: swatch.new });
          if (!equalColor) {
            instanced.setColorAt(count, swatch.new);
            newRGB = true;
          }
        }

        //
        // Update atlas uv and visibility
        let vis = -1;
        let x, y, z;
        const uv = rect.uv;
        if (rate || inPolar) {
          //|| rect.ux.u.size || rect.ux.o
          newUVW = true;
          if (uv || rect.minor === "self") {
            // rated structure/hierarchy crossed boundary
            if (uv && inPolar) {
              x = uv.wX;
              y = 1 - uv.wY;
              z = uv.w;
            } else if (inPolar || grade.inPolar > 3.5) {
              // oob: partial update (idle/stale) from reflow delay?
              x = atlas.swatch.x;
              y = 1 - atlas.swatch.y;
            }
            // NOTE: count2++ here (not atlas.size) to reduce count of instance geometry
            // ...a pain to raycast (by index), but limits geometry to viewport
          }

          // update material: if DOM manipualted, may bleed or overdraw
          atlas.uvOffset.setXY(count, x || vis, y || vis);
          atlas.uvOffset.setZ(count, z || 1);
        }

        // Raycast whitelist [instanceId]
        if (uv && inPolar /*&& rect.minor !== "self"*/) {
          // NOTE: event/raycast is strongly bound (like capture/bubble)
          // propagation quirks are thrown further by curating hierarchy (mat.self)
          targets.push(Number(count));
          //targets: { instanceId: 0, dataIdx: 0, ...rect, ...uv }
        }
      }

      //
      // Commit Updates
      if (newBox) {
        instanced.count = major.atlas.size;
        mpos.set.use(instanced);
      }
      if (newRGB) instanced.instanceColor.needsUpdate = true;
      if (newUVW) atlas.uvOffset.needsUpdate = true; // RawShaderMaterial attributes (deprecated by TSL Node)

      if (!paint) {
        // transforms done (not atlas queue breakpoint)
        const target = mpos.ux.events.target;
        target.clear();
        targets.forEach((item) => target.add(item));
        //grade.wait = false; // in render(gate)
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
          clearTimeout(timers[i]);
          timers[i] = null;
          timers.splice(i, 1);
        }
      },
    },
    events: { target: new Set(), synthetic: {}, raycaster: new THREE.Raycaster(), pointer: new THREE.Vector2() },
    /**
     * Enqueue pointers to sync, from update types
     * @param {Event} e Event-like pointer
     */
    reflow: function (e) {
      const { ux, step } = mpos;
      const { grade, opt } = mpvar;
      if (!grade) {
        return;
      }
      const queue = grade.major.queue;

      function enqueue(pointer) {
        // update current queue
        queue.add(pointer);
        if (queue.size) step.sync(grade, pointer);

        // PointerEvent flood
        /*
        const debounce = 1 / 60;
        requestIdleCallback(
          (deadline) => {
            // deadline.didTimeout 100% time
            if (queue.size) step.sync(grade, pointer);
          },
          { timeout: debounce * 1000 },
        );
        */

        if (pointer === "delay") {
          // render frame schedule (-1 clear | 0 single | >=1 loop)
          if (e.value > 0) {
            ux.reflow({ type: e.type, value: e.value });
          }
        }
      }

      if (e.isIntersecting) {
        // enqueue visible element
        const pointer = e.target.getAttribute("data-idx");
        enqueue(pointer);
      } else {
        // event schedule or throttle
        const [timer, timeout] = e.type === "delay" ? ["delay", e.value] : ["reflow", (1 / 30) * 1000];

        // if delay invoked, update access at gui opt
        // NOTE: don't overwrite so render can restore after sleep
        //if(timer === "delay" && timeout !== mpvar.opt.delay) mpvar.opt.delay = timeout

        ux.timers.clear(timer);
        if (e.value === -1) {
          // user can clear a timer...?
          return;
        }

        ux.timers[timer].push(
          setTimeout(() => {
            const { opt, fov, camera, controls, renderer, rendererCSS } = mpvar;
            // setTimeout is global scope, so strictly re-declare mpvar

            if (e.type === "resize") {
              // ...recalculate inPolar and update?
              const container = renderer.domElement.parentElement;
              fov.width = container.offsetWidth;
              fov.height = container.offsetHeight;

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

              mpos.ux.render();
            } else {
              let pointer = e.type;
              //if (e.type === "scroll") {
              // update visibility?
              //  pointer = opt.inPolar > 3 ? "trim" : "move";
              //}
              enqueue(pointer);
            }
          }, timeout),
        );
      }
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
        if (typeof gate !== "boolean") time.latch(performance.now(), false);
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
      //    If called from step.transforms, gate is already a boolean (true/false) and latch() already ran.
      if (typeof gate !== "boolean") {
        time.latch(performance.now(), false);
      }

      // 2. Release sync lock when returning from step.transforms
      if (gate !== undefined && grade) {
        grade.wait = false;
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
              const animationTime = Date.now() / 500;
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

      if (!time.st.flush.fuse || typeof gate !== "boolean") {
        // lazy update (not always from controls raycast)
        tool.dpr();
        const atlas = grade?.atlas;
        //if (atlas && Math.abs(mpvar.fov.dpr - (atlas.dpr ?? 1)) >= 0.2) {
        if (atlas && Math.abs(mpvar.fov.dpr - (atlas.dpr ?? 1)) >= 0.2) {
          atlas.dpr = mpvar.fov.dpr;
          grade.rects.forEach((r) => {
            if (r.uv?.mip && r.inPolar + 0.5 >= grade.inPolar) r.frame = -1;
            //if(mpvar.fov.dpr > (atlas.dpr ?? 1)) r.frame = -1;
          });
          mpos.ux.reflow({ type: "scroll" });
        }
      }

      if (time.st.gate || typeof gate !== "boolean") {
        // update RawShaderMaterial atlas instances (deprecated by TSL Node)
        const texture = mat_shader.userData.t;
        if (texture) texture.needsUpdate = true;
        //instanced.instanceColor.needsUpdate = true

        //
        // Compose Scene Effects
        scene.updateMatrixWorld();
        renderer.render(scene, camera);
        grade.major.other.size && rendererCSS.render(scene, camera);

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
    raycast: function (e) {
      const { grade, camera, caret, time, tool, opt, fov } = mpvar;
      let synthetic = {};
      // NOTE: update queue > transforms > inPolar > events.target[] > raycast (group > layer 2)
      if (grade && grade.wait !== Infinity) {
        const events = mpos.ux.events;
        events.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
        events.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;

        events.raycaster.setFromCamera(events.pointer, camera);

        if (opt.arc !== 0) {
          const ray = events.raycaster.ray;
          const hitPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
          const pt = new THREE.Vector3();

          if (ray.intersectPlane(hitPlane, pt)) {
            const dx = pt.x - mpvar.uCenter.value.x;
            const u = Math.max(-1, Math.min(1, (dx * opt.arc) / fov.basis));
            const zDepth = (dx * dx * opt.arc) / (fov.basis * (1 + Math.sqrt(1 - u * u)));

            // Re-intersect matching the circle trajectory for perfect edge hit picking
            hitPlane.constant = -zDepth;
            ray.intersectPlane(hitPlane, pt);
            events.raycaster.set(new THREE.Vector3(pt.x, pt.y, 100), new THREE.Vector3(0, 0, -1));
          }
        }

        let intersects = events.raycaster.intersectObjects(grade.group.children, false);
        intersects = intersects.filter((hit) => {
          const useId = hit.object.isInstancedMesh;
          const target = useId ? hit.instanceId : "r_idx_" + hit.object.userData.idx;

          // TODO: align userDatas idx for atlas to map instanceId
          // ...so rects[...hit.idx]
          // PRO: consistent (atlas/other), fewer lookup, ensure key/index position
          // CON: another list, another data-idx record, per-frame vs on-demand

          return events.target.has(target);
        });

        //
        // Synthetic Event: bottom phase (Native and Three)
        if (intersects.length) {
          const hit = intersects[0];

          //console.log("hit", hit)
          const useId = hit.object.isInstancedMesh;

          //time.st.pingpong && tool.dpr(hit.distance)

          //
          //if (hit.object) {
          // Synthetic Dispatch Event
          // Set lacks array index:idx for atlas instanced element... map keeps an extra reference... array can be fine (if slower?)
          const rect = useId ? grade.rects.get(grade.major.atlas.get(hit.instanceId)) : grade.rects.get(hit.object.userData.idx);
          synthetic = { rect: rect, uv: hit.uv };

          //
          // minimap debug
          caret.title = rect.idx + rect.el.nodeName;
          const caretROI = caret.style;
          // visibility
          const color = rect.inPolar > 3 ? "rgba(0,255,0,0.33)" : "rgba(255,0,0,0.33)";
          caretROI.backgroundColor = color;
          // location
          if (rect.uv.hasOwnProperty("w")) {
            const cell = 100 * (1 / grade.atlas.cells) * rect.uv.w;
            caretROI.width = caretROI.height = cell + "%";
            caretROI.left = 100 * rect.uv.wX + "%";
            caretROI.bottom = 100 * (1 - rect.uv.wY) + "%";
            caretROI.right = "inherit";
          } else {
            // structural mat.minor==="child"
            //caretROI.width = "100%";
            caretROI.backgroundColor = "transparent";
            caretROI.left = caretROI.bottom = "inherit";
            caretROI.right = 0;
          }
          // }
        } else {
          // synthetic = synthetic[delay.length-1]
          // TODO: use last events within timerange or proximity?
          // TODO: fallback events for special interactions
        }

        // preserve last user event
        events.synthetic = synthetic;
      }
      return synthetic;
    },
    /**
     * Synthetic event dispatch, inferred by raycaster target phase (parallel to queue)
     * @param {PointerEvent} e pointer events (click, pointerdown, pointermove)
     * @returns {Boolean} filter inert events
     */
    event: function (e) {
      // TODO: synchronize trailing/current click-target... and multi-sample ray area?
      const { rect, uv } = mpos.ux.raycast(e);
      let uxPass = !rect || !uv,
        uxLoss;
      const { controls, time } = mpvar;

      if (!uxPass) {
        //
        // Class of behavior pattern: abort if nothing, throttle (...unless something?)

        // indirect activity (cursor trails in/out phase)
        const uxPure = e.type === "pointermove" && !rect.ux.u.has("phase");
        // indeterminate motion path
        const uxIdle = e.type === "pointermove" && !rect.ux.u.size && !time.st.pingpong;
        // interactive object
        const uxDeep = rect.minor === "native" && (rect.ux.u.size || rect.ux.o > 1);
        if (uxDeep) controls.enablePan = false; // pointerdown/pointermove are now -1

        // moderate contageous effects
        uxLoss = !uxDeep && (uxPure || uxIdle);
      }

      //console.log("uxRaw", e.type, rect, uxPass, uxLoss)
      if (uxPass || uxLoss) {
        // prevent and recover from flood!
        controls.enablePan = true;
        return;
      }

      //github.com/mrdoob/three.js/blob/dev/examples/jsm/interactive/HTMLMesh.js#L512C1-L563C2
      //  -+  ++  //  --  +-  //
      //    uv    //    xy    //
      //  --  +-  //  -+  ++  //

      // Element at raycast position
      const element = rect.el;
      // position of UV on ShaderMaterial
      const uvX = rect.bound.box.width * uv.x;
      const uvY = rect.bound.box.height * (1 - uv.y);

      // Position on Window: target is element (uv/xy), per depth of mpos,
      // but native element may expect (complex, granular) behavior
      const style = rect.css.style || rect.el.style;
      const position = style.position || "auto";
      const [scrollX, scrollY] = position === "fixed" ? [0, 0] : [window.scrollX, window.scrollY];
      //TODO: no perspective correction
      const x = uvX + rect.bound.left; //+ scrollX;
      const y = uvY + rect.bound.top; //+ scrollY;

      //console.log("element uv", uvX, uvY, "window", x, y)

      //
      // Event Candidate(s) to emit
      let emit;
      const kapturoo = mpvar.grade.el;
      const bubklist = "[data-engine^=three], section#mp, .lil-gui";
      const emits = document.elementsFromPoint(x, y).filter((el) => {
        // NOTE: event bubbles on root may wander in inauthentic dev environment
        // affects: position fixed/static; sandboxed window offset;
        // example: ELEMENT xy may be BEHIND a BORK BUTTON, and SEND EVENT
        return kapturoo.contains(el) && !el.matches(bubklist); // html, body...
      });

      if (emits.length) {
        // NodeWalking...
        emit = emits[0];
      } else {
        // NOTE: target quirk (scroll, overflow) from element queue (inPolar, viewport)
        // affects: bounding rect subordinate to visibility threshold
        // example: app-level imposed (filters/group); frame (miss/buffer); delay (touchstart/drag/click); user-agent media rejection;
        console.log("oob emit target");
      }
      //console.log("event emits", e.type, emit || element);

      // Synthetic Event
      const MouseEventInit = { view: element.ownerDocument.defaultView, bubbles: true, cancelable: true };

      // Synthetic Propagate: delegate quirks (e.relatedTarget, xyz <= parent, nodeType==widget)
      let NodeWalker;
      if (emit) {
        // Dispatch Specific: pageX, screenX, clientX
        MouseEventInit.screenX = x + scrollX;
        MouseEventInit.screenY = y + scrollY;
        NodeWalker = emit;
      } else {
        // Dispatch General
        MouseEventInit.offsetX = uvX + scrollX;
        MouseEventInit.offsetY = uvY + scrollY;
        NodeWalker = element;
      }

      //
      // Event Dispatch
      const event = new PointerEvent(e.type, MouseEventInit);
      NodeWalker.dispatchEvent(event);
      //console.log(rect, uv, emits, NodeWalker)
    },
  },
};

/**
 * Records state type of graded element
 */
class mpRect {
  /**
   * @param {HTMLElement} node element with [data-idx]
   * @param {Object} opts lambda access
   */
  constructor(node, opts = {}) {
    for (let k in opts) {
      this[k] = opts[k];
    }
    this.el = node;
  }

  bloom = false;
  bound = {};
  css = { html: "", matrix: 0, rotation: { x: 0, y: 0, z: 0 }, scale: 1, style: { none: true }, tween: {} };
  diffs = { bound: {}, html: false, phase: false, rotation: {}, scale: 1, tween: {} };

  el = {};
  frame = -1;
  idx = -Infinity;
  inPolar = 3;
  major = "";
  minor = "";

  uv = {};
  ux = { i: 0, o: 0, u: new Set() };
  z = 0;
}

/**
 * Structure maps DOM:THREE state, per precept
 */
class mpGrade {
  /**
   * @param {Object} opts lambda access
   */
  constructor(opts) {
    this.depth = opts.depth;
    this.group.name = opts.selector || Date.now();

    const atlas = this.atlas;
    atlas.canvas = document.createElement("canvas");
    atlas.ctx = atlas.canvas.getContext("2d", { willReadFrequently: true, alpha: true });
    atlas.ctx.imageSmoothingEnabled = false;

    // TODO: offscreenCanvas, transferControls, multiple readback, imageBitmap, copyTexture...
    //developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Pixel_manipulation_with_canvas
    //devnook.github.io/OffscreenCanvasDemo/use-with-lib.html
  }

  #lock = 0; // atlas key reserve..?
  atlas = {
    canvas: {},
    cells: 10, // divisor
    ctx: {},
    //inline: {}, // mpClone
    renderer: {}, // mpClone
    instanced: {},
    load: { listener: 0, image: new Image() },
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
  };

  batch = ++mpvar.batch; // UID
  capture = {}; // pseudo:hover
  depth = 0; // root z, per precept
  el = {}; // root element
  elsMax = 0; // all data-idx
  elsMin = 0; // viewed rects
  group = new THREE.Group(); // isolate
  inPolar = 4; // view threshold
  // sets and subsets
  major = { atlas: new Map(), other: new Map(), queue: new Set(), revoke: new Set(), text: new WeakMap(), scripts: [] };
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
        for (const rect of rects.values()) {
          if (rect.uv?.mip) {
            delete rect.uv.w;
            delete rect.uv.idx;
            delete rect.uv.idxMip;
            rect.frame = -1;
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
class mpClone {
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
  static styleDraft = mpClone.styleNode.filter((p) => !["filter", "text-shadow", "mix-blend-mode"].includes(p));
  static styleEconomy = ["background-color", "border", "border-radius", "box-sizing", "color", "display", "float", "height", "margin", "opacity", "padding", "position", "width"];

  // filter node subtree (like mpos.mod.precept[allow|block])
  //static allow = new Set(["FORM", "FIELDSET", "MODEL-VIEWER" /* "PICTURE" */]);
  static block = new Set(["STYLE", "SCRIPT", "TEMPLATE", "IFRAME", "VIDEO", "SOURCE", "TRACK", "DATALIST" /* "#comment", "#cdata-section", "#text" */]);
  static voidrep = new Set(["IMG", "BR", "INPUT", "HR", "META", "CANVAS", "VIDEO" /* "IFRAME" */]);

  /**
   * @param {Object} opts set key values for instance override
   */
  constructor(opts = {}) {
    Object.assign(this, opts);
    //Object.preventExtensions(this)
    //Object.seal(this)
    //Object.freeze(this)
  }

  //
  // BUBKOO V2 RENDERER DEFAULTS (IN EXTENSION ORDER)

  static blockSel = [...mpClone.block].join(",");
  exclude = mpClone.blockSel; // CSS selector string for Bubkoo v2
  // exclude = mpClone.block; // accepts CSS selectors for subtrees
  filter = mpClone.filterNode;
  //if (true) return false
  // to copy onCloneNode

  stylePropertiesForNode = (source) => {
    // choose computed CSS before copy (to element/pseudo)
    return mpClone.styleNode;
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
      if (mpClone.block.has(clone.nodeName) || mpClone.block.has(parentName)) return;
      if (mpClone.voidrep.has(clone.nodeName)) return true;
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
  static lod(rect, options = {}) {
    const { fov, time } = mpvar;
    const mip = Number(rect.uv?.mip) || 0.5;

    // Overlapping mip resistance: +0.25 -> 0.35, +0.50 -> 0.50, +1.00 -> 0.80, +2.00 -> 1.40
    const resistance = mip >= 0.5 ? 0.5 + (mip - 0.5) * 0.75 : mip * 1.75;
    // Pressure rises across 0.72 -> 0.45 dpr or FPS drop
    const pressure = (1 - fov.dpr) * 1.25 + (1 - time.quality) * 0.25;

    // Stage 2 (Economy): Emerges smoothly from +0.25 (at ~0.80 dpr) -> +0.50 (at ~0.71 dpr) -> +1.00 (at ~0.54 dpr)
    if (fov.dpr <= 0.25 || time.quality <= 0.125) {
      rect.lod = 2;
      options.filter = (n) => n === rect.el;
      options.stylePropertiesForNode = () => mpClone.styleDraft;
      options.onClone = ({ root }) => mpClone.economyClone(root, rect);
      return 2;
    }

    // Stage 1 (Draft): Distant navigation or moderate FPS pressure -> strip heavy paint filters + ghost text
    if (pressure >= resistance || fov.dpr <= 0.5 || time.quality < 0.33) {
      rect.lod = 1;
      options.filter = (n) => mpClone.filterNode(n, 1, rect.el);
      options.stylePropertiesForNode = () => mpClone.styleDraft;
      options.onClone = mpClone.ghostClone;
      return 1;
    }

    // Stage 0 (Normal): Full ~60 styleNode properties + unified complexity load waterfall
    rect.lod = 0;
    options.filter = (n) => mpClone.filterNode(n, 0, rect.el);
    return 0;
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

window.mpvar = mpvar;
window.mpos = mpos;
export { mpos, mpvar, mpGrade, mpRect, mpClone };
