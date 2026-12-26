/**
 * @file Core Sync
 * @author KuThPa
 */

//import "./mpos.css"
import { doLoad } from "./mpos_load.js";
import { toRange, toMay, toBundle } from "./mpos_part.js";

import * as THREE from "three/webgpu";
import { attribute, uv, texture, uniform, instanceColor, mix, vec4, add, mul, div, positionWorld, modelWorldMatrix, clamp, float, fwidth, min, max, floor, abs } from "three/tsl";

import { MapControls } from "./vendor/three/examples/jsm/controls/MapControls.js";
import { CSS3DRenderer, CSS3DObject } from "./vendor/three/examples/jsm/renderers/CSS3DRenderer.js";
import { GUI } from "./vendor/three/examples/jsm/libs/lil-gui.module.min.js";
import Stats from "./vendor/three/examples/jsm/libs/stats.module.js";

//import * as htmlToImage from '/src/vendor/html-to-image.js';
//const { toSvg, getFontEmbedCSS } = htmlToImage;
//import { toSvg, toCanvas, getFontEmbedCSS } from '/src/vendor/html-to-image.js' // BUG: > 11.11 getFontEmbed

if (import.meta.env.DEV) {
  import("./mpos_test.js");
  //THREE.Node.captureStackTrace = true;
}

const SUB_UNIT = 0.5;

const Props = {
  batch: 0,
  cache: new Map([["onBeforeRender", {}]]),
  fov: { basis: 1024, dpr: 1, width: window.innerWidth, height: window.innerHeight, z: 8 },
  opt: {
    request: "xml_suite.html",
    selector: "main",
    custom: "media/tetrix.svg",
    depth: 8,
    inPolar: 4,
    arc: 0.0,
    delay: 500,
    bloom: false,
    pointer: false,
    /**
     * GUI adds element or custom pointer, with options
     */
    update: function (selector = this.selector) {
      const options = { depth: this.depth };
      if (this.selector === "custom") {
        if (/^(https?:)?\/\//.test(this.custom)) {
          // Inject URI document
          selector = "#custom object";
          options.custom = this.custom;
        } else {
          selector = this.custom;
        }
      }
      Mod.view.add(selector, options);
    },
  },
};

const Precept = Object.seal({
  // selectors match node
  manual: `.mp-loader,.mp-poster,.mp-native`.split(","),
  allow: `.mp-allow,div,svg,main,article,section,header,footer,nav,aside,address,figure,details,table,thead,tbody,tfoot,hgroup,tr,menu,ul,ol,dl,li:has(ul, ol, dl),form,fieldset,dialog,output,search,noscript`,
  block: `.mp-block,br,wbr,style,script,link,meta,template,map,source,track,colgroup,param,canvas[data-engine*="three.js"], iframe:not([data-idx] iframe:where([src^="https://"], [src^="/"], [srcdoc*="//_THREE_"]))`,
  poster: `.mp-poster,img,picture,canvas,span,h1,h2,h3,h4,h5,h6,p,li,a,figcaption,summary,caption,legend,blockquote,th,td,dt,dd,label,button,input,select,textarea,progress,meter,pre,code,math,q,cite,time,mark`,
  native: `.mp-native,app-root,canvas,iframe,frame,object,embed,video,audio[controls]`,
  native3d: `model-viewer,a-scene,babylon,three-d-viewer,#stl_cont,.sketchfab-embed-wrapper,StandardReality`,
  cors: `iframe,object,.yt`,
  unset: `.mp-offscreen`,
  // regex match, phase differ
  matrix: Object.seal({ m2d: /matrix\(([^)]+)\)/, m3d: /matrix3d\(([^)]+)\)/ }),
  tween: `align-content,animation,background,background-blend-mode,border,border-radius,box-shadow,color,display,filter,flex,float,font,margin,mask,mix-blend-mode,opacity,padding,position,transition,visibility,z-index`.split(","),

  simhash: Object.assign(
    function simhash(str) {
      let hash = 0x811c9dc5;
      for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
      }
      return (hash >>> 0).toString(36);
    },
    {
      oMutate: null,
      key(rect, mip) {
        const el = rect.el;
        if (!el || rect.major !== "atlas") return "";
        if (rect.phase > 0 || rect.diffs.simhash) return "";
        if (/^(INPUT|TEXTAREA|SELECT|OPTION|IMG|CANVAS|VIDEO)$/.test(el.tagName)) return "";

        const st = !rect.css?.style?.none ? rect.css.style : window.getComputedStyle(el);
        const w = Math.round(rect.bound.box?.width || rect.bound.width);
        const h = Math.round(rect.bound.box?.height || rect.bound.height);
        const body = !(rect.state & Rect.ST_COMPOSITE)
          ? ""
          : el.innerHTML
              .replace(/\s(?:data-idx|data-bloom|title|id)=(?:"[^"]*"|'[^']*')/g, "")
              .replace(/\s+/g, " ")
              .trim();

        return Precept.simhash([mip, rect.minor, el.tagName, w, h, st.color, st.backgroundColor, st.backgroundImage, st.border, st.boxShadow, st.filter, body].join("|"));
      },

      observe(grade) {
        Precept.simhash.oMutate?.disconnect();
        Precept.simhash.oMutate = new MutationObserver((mutations) => {
          if (!Props.opt.delay) return;
          for (let i = 0; i < mutations.length; i++) {
            const target = mutations[i].target.nodeType === 3 ? mutations[i].target.parentElement : mutations[i].target;
            if (target?.closest?.("#mp, .lil-gui")) continue;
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
        Precept.simhash.oMutate.observe(grade.el, {
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: ["style", "class", "open", "checked", "disabled"],
          subtree: true,
        });
      },
    },
  ),

  /**
   * Parse formatted instructions (first, on add)
   * @param {(Comment|HTMLTemplateElement)} node #comment or template script
   */
  parse: function (node, grade = Props.grade) {
    let text = "";
    try {
      const scriptNode = node.content ? node.content.querySelector("script") : null;
      text = scriptNode ? scriptNode.textContent : node.textContent;
      if (!grade || !text || !text.includes("//_THREE_")) return;

      console.log("%cparse: " + text.trimStart().split(/\r?\n/)[0], "color: #fff; background-color: #444;");

      const key = `foreign_${this.simhash(text)}`;
      if (Props.cache.has(key)) return;
      const abort = (grade.abort ||= new AbortController());
      const foreign = (grade.foreign ||= Object.assign(new THREE.Group(), { name: "foreign" }));
      if (Props.scene && !foreign.parent) Props.scene.add(foreign);

      const MP = window.MP || { Props, Precept, Assets, View, UX, Mod, Grade, Rect, Clone, TTime, Taxonomy, Bloom, Utils };
      const fn = new Function("THREE", "MP", "foreign", "signal", `"use strict";\n${text}`);
      const hooks = fn(THREE, MP, foreign, abort.signal);

      if (hooks && typeof hooks === "object") {
        if (hooks.opts) {
          Object.assign(Props.opt, hooks.opts);
          Assets.warpLens.set(Props.opt.arc);
          TTime.delay = Props.opt.delay;
        }
        for (const phase of ["onBeforeRender", "onAfterTree", "onAfterLoad"]) {
          if (typeof hooks[phase] === "function") {
            const bucket = Props.cache.get(phase) || Props.cache.set(phase, {}).get(phase);
            bucket[key] = hooks[phase];
          }
        }
      }
      Props.cache.set(key, { unload: hooks?.unload });
    } catch (error) {
      console.error("Precept.parse:", error, "\n--- Source ---\n", text);
    }
  },
});

/**
 * Drawn THREE Resources
 */
class Assets {
  static geo = Object.assign(new THREE.BoxGeometry(1, 1, 1, 4, 2, 1), { userData: { cache: true } });

  static warpLens = this.#makeWarpLens();

  static mat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });

  static mat_line = this.#makeLine();

  static mat_shader = this.#makeShader();

  static mat_shape = new THREE.MeshBasicNodeMaterial({
    alphaHash: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  static {
    [this.mat, this.mat_line, this.mat_shader].forEach((m) => {
      m.positionNode = this.warpLens.node;
      m.userData.cache = true;
    });
    this.mat_shape.positionNode = this.warpLens.node;
    Object.freeze(this);
  }

  static #makeLine() {
    const mat = new THREE.MeshBasicNodeMaterial();
    const uvXY = uv();
    const fw = mul(fwidth(uvXY), 3.0);
    const isEdge = min(uvXY.x, float(1.0).sub(uvXY.x))
      .lessThan(fw.x)
      .or(min(uvXY.y, float(1.0).sub(uvXY.y)).lessThan(fw.y));
    const isCross = abs(uvXY.x.sub(0.5))
      .lessThan(mul(fw.x, 0.125))
      .or(abs(uvXY.y.sub(0.5)).lessThan(mul(fw.y, 0.125)));
    const alpha = mix(mix(float(0.0), float(0.15), float(isCross)), float(0.75), float(isEdge));
    mat.fragmentNode = vec4(instanceColor, alpha);
    mat.transparent = true;
    mat.depthWrite = false;
    return mat;
  }

  static #makeShader() {
    const nodeAtlas = texture(new THREE.Texture());
    const nodeCells = uniform(1.0);
    const nodeSizes = uniform(512.0);
    const nodeBloom = uniform(0.0);
    const attrUV = attribute("uvOffset", "vec3");

    const sizeCells = floor(mul(attrUV.z, div(nodeSizes, nodeCells)));
    const sizeUV = div(mul(uv(), sizeCells), nodeSizes);
    const nodeUV = add(attrUV.xy, sizeUV);

    const mat = new THREE.MeshBasicNodeMaterial();
    mat.transparent = true;
    const sampleUV = nodeAtlas.sample(nodeUV);
    mat.fragmentNode = mix(sampleUV, vec4(instanceColor, sampleUV.a), mul(nodeBloom, 0.5));
    Object.assign(mat.userData, { nodeAtlas, nodeCells, nodeSizes, nodeBloom });
    return mat;
  }

  static #makeWarpLens() {
    const uCurve = uniform(Props.opt.arc);
    const uAxis = uniform(new THREE.Vector3(Props.fov.width / 2, -Props.fov.height / 2, 0));

    const dx = positionWorld.x.sub(uAxis.x);
    const safeCurve = uCurve.abs().max(float(0.0001));
    const R = uAxis.x.div(safeCurve);
    const theta = clamp(dx.mul(safeCurve).div(uAxis.x), float(-1.48), float(1.48));

    const warpedX = uAxis.x.add(R.mul(theta.sin()));
    const warpedZ = positionWorld.z.add(R.mul(float(1.0).sub(theta.cos())).mul(uCurve.sign()));
    const bentWorld = vec4(warpedX, positionWorld.y, warpedZ, 1.0);
    const node = modelWorldMatrix.inverse().mul(bentWorld).xyz;

    const toNode = (mat) => {
      if (!mat) return mat;
      let nodeMat = mat;
      if (!mat.isNodeMaterial) {
        const makeNode = THREE[mat.type?.replace(/Material$/, "NodeMaterial")] || THREE.MeshBasicNodeMaterial;
        nodeMat = new makeNode();
        //const { _listeners, uuid, id, type, ...values } = mat; // strip conflicts
        const cleanValues = Object.fromEntries(Object.entries(mat).filter(([k, v]) => !k.startsWith("_") && v !== null && k !== "type" && k !== "uuid"));
        nodeMat.setValues(cleanValues);
        if (!mat.userData?.cache) mat.dispose();
      }
      if (nodeMat.positionNode !== node) {
        nodeMat.positionNode = node;
        nodeMat.needsUpdate = true;
      }
      return nodeMat;
    };

    const apply = (target) => {
      if (!target || uCurve.value === 0) return;
      if (target.isMaterial) return toNode(target);
      if (Array.isArray(target)) return target.map(apply);
      target.traverse?.((obj) => {
        if (obj.material) {
          obj.material = Array.isArray(obj.material) ? obj.material.map(toNode) : toNode(obj.material);
        }
      });
    };

    const set = (curve, target = [Props.grade?.group, Props.grade?.foreign]) => {
      uCurve.value = curve;
      if (curve !== 0) apply(target);
    };

    return Object.freeze({ node, uCurve, uAxis, apply, set });
  }
}

/**
 * Initialize: scene, renderer, camera, controls, gui
 * @param {Object} opts proxy environment
 * @returns {Object} opts
 */
const View = Object.freeze(
  Object.assign(
    async function View(opts = {}) {
      const { opt, fov } = Props;
      if (Props.renderer) await View.dispose();

      const proxy = Boolean(opts.scene && opts.renderer && opts.camera);
      Props.proxy = proxy;

      if (proxy) {
        Props.scene = opts.scene;
        Props.renderer = opts.renderer;
        Props.camera = opts.camera;
        Props.controls = opts.controls || null;
      } else {
        Props.scene = new THREE.Scene();
        Props.scene.autoUpdate = Props.scene.matrixAutoUpdate = Props.scene.matrixWorldAutoUpdate = false;

        Props.renderer = new THREE.WebGPURenderer({
          canvas: opts.config?.renderer,
          alpha: false,
          outputBufferType: THREE.UnsignedByteType,
        });
        await Props.renderer.init();
        Props.renderer.setPixelRatio(1);
      }

      const domElement = Props.renderer.domElement;
      opts.host = proxy ? opts.host || domElement.parentElement : document.body;

      fov.width = opts.host.offsetWidth;
      fov.height = opts.host.offsetHeight;
      fov.basis = (fov.width + fov.height) / 2;

      if (!proxy) {
        Props.camera = opts.config?.camera === "Orthographic" ? new THREE.OrthographicCamera(fov.width / -2, fov.width / 2, fov.height / 2, fov.height / -2, fov.z / 2, fov.basis ** 1.78) : new THREE.PerspectiveCamera(45, fov.width / fov.height, fov.z / 2, fov.basis ** 1.78);
      }

      // Stage injection
      const template = document.createElement("template");
      template.innerHTML = `
      <section id="mp">
        <div id="custom" class="tool mp-offscreen">
          <object alt="OSC"></object>
        </div>
        <aside id="atlas" class="tool">
          <hr id="caret" />
        </aside>
        <div id="css3d"></div>
      </section>`;

      opts.host.appendChild(template.content);
      const stage = document.getElementById("mp");
      stage.classList.add("mp-block");
      Props.caret = stage.querySelector("#caret");
      Props.camera.layers.enableAll();

      // CSS3D overlay (needed in both standalone and proxy if native iframes/embeds are used)
      const css3d = stage.querySelector("#css3d");
      Props.rendererCSS = new CSS3DRenderer();
      Props.rendererCSS.setSize(fov.width, fov.height);
      css3d.appendChild(Props.rendererCSS.domElement);
      css3d.querySelectorAll("div").forEach((el) => el.classList.add("mp-block"));

      // Standalone-only scene helpers, camera framing, controls, lights, stats, & GUI
      if (!proxy) {
        Props.camera.position.z = fov.basis * 0.78;
        Props.renderer.setSize(fov.width, fov.height);
        stage.appendChild(domElement);

        const axes = new THREE.AxesHelper(99);
        Props.scene.add(axes);
        const gridHelper = new THREE.GridHelper(window.screen.width, 4, 0xd0d0d0, 0xf0f0f0);
        gridHelper.rotateX(3.14 / 2);
        gridHelper.position.set(window.screen.width / 2, -window.screen.width / 2, 0);
        Props.scene.add(gridHelper);

        const controls = new MapControls(Props.camera, domElement);
        controls.screenSpacePanning = true;
        controls.maxDistance = fov.basis * 8;
        const halfHeight = -(fov.height / 2);
        Props.camera.position.setY(halfHeight + 0.125);
        controls.target.setY(halfHeight);
        controls.update();
        Props.controls = controls;

        const light = new THREE.DirectionalLight(0xffffff, 4, 1024, 2);
        light.position.set(0, 0, 128);
        light.castShadow = true;
        Props.scene.add(light);

        window.stats = new Stats();
        stage.appendChild(stats.dom);

        Props.gui = new GUI();
        Props.gui.domElement.classList.add("mp-native");

        const fps = 1000 / 60;
        const ms = [0, fps / 4, fps / 2, fps, fps * 2, fps * 4, 125, 250, 333.3333, 500, 1000].map((n) => +n.toFixed(4));
        const params = {
          request: [["xml_suite.html", "xml_game.html", "xml_slide.html", "xml_physic.html", "xml_emit.html"]],
          selector: [["body", "main", "custom"]],
          depth: [0, 32, 1],
          inPolar: [3, 4, 0.5],
          arc: [0, 1, 0.125],
          delay: [ms],
        };

        for (const key in opt) {
          const param = params[key] || [];
          const controller = Props.gui.add(opt, key, ...param).listen();
          controller.onChange((v) => {
            if (key === "request") {
              Utils.load(v, { io: "xml", node: "main" }).finally(() => Mod.view.add());
            } else if (key === "inPolar") {
              Props.grade.inPolar = v;
              Props.grade.rects.forEach((r) => (r.frame = -1));
            } else if (key === "arc") {
              Assets.warpLens.set(v);
            } else if (key === "delay") {
              const ms = (TTime.delay = v);
              if (!ms) UX.timers.clear("delay");
              else UX.reflow({ type: "delay", value: ms });
            }
          });
        }
      }

      // Events (shared across standalone & proxy)
      UX.raycast.raycaster.layers.set(2);
      Props.controls?.addEventListener("change", UX.render, false);

      for (const ev of ["pointerdown", "pointermove", "click"]) domElement.addEventListener(ev, UX.event, false);
      window.addEventListener("scroll", UX.reflow, false);

      UX.oIntersect = new IntersectionObserver(
        (entries) => {
          for (let i = 0; i < entries.length; i++) {
            UX.reflow(entries[i]);
          }
        },
        { scrollMargin: "25% 12.5%", threshold: [0, 1] },
      );

      UX.oResize = new ResizeObserver(() => UX.reflow({ type: "resize" }));
      UX.oResize.observe(opts.host);

      Props.optDefaults = Object.freeze({
        depth: opt.depth,
        inPolar: opt.inPolar,
        arc: opt.arc,
        delay: opt.delay,
        bloom: opt.bloom,
        pointer: opt.pointer,
      });

      TTime.delay = opt.delay;
      Assets.warpLens.set(Props.opt.arc);
      Assets.warpLens.uAxis.value.set(fov.width / 2, -fov.height / 2, 0);

      console.log("init:", proxy ? "proxy" : "standalone", opt);
      return opt;
    },
    {
      dispose: async function () {
        UX.oIntersect?.disconnect();
        UX.oResize?.disconnect();
        UX.timers.clear("delay");
        window.removeEventListener("scroll", UX.reflow);
        Props.worker?.terminate();
        Props.gui?.destroy();
        window.stats?.dom?.remove();
        document.getElementById("mp")?.remove();
        if (!Props.proxy) Props.renderer?.dispose();
        Props.cache.clear();
        Assets.warpLens.set(0);
        Assets.warpLens.uAxis.value.set(window.innerWidth / 2, -window.innerHeight / 2, 0);

        await Utils.end(Props.grade, "grade");
      },
    },
  ),
);

const UX = Object.seal({
  timers: {
    reflow: [],
    delay: [],
    clear: function (key) {
      const timers = this[key];
      for (let i = timers.length - 1; i >= 0; i--) {
        cancelAnimationFrame(timers[i]);
        clearTimeout(timers[i]);

        timers[i] = null;
        timers.splice(i, 1);
      }
    },
  },
  /**
   * Render and update time/performance
   * @param {*} gate frame sync
   * @returns {Boolean} frame idle
   */
  render: function (gate) {
    const { grade, scene, camera, renderer, rendererCSS, cache, opt } = Props;

    if (!document.hasFocus()) {
      if (typeof gate !== "boolean") TTime.tick(performance.now(), false);
      if (gate !== undefined && grade) grade.wait = false;

      if (typeof gate === "boolean") {
        const step = (TTime.slow || 0) + 1;
        TTime.slow = Math.min(step, 8);
        if (!Props.proxy && step === 1) {
          renderer.setPixelRatio(0.5);
          renderer.setSize(Props.fov.width, Props.fov.height);
        }
        const rampMs = Math.min(Math.max(opt.delay || 250, 250) * TTime.slow, 2000);
        if (opt.delay) UX.reflow({ type: "delay", value: rampMs });
      }
    } else if (TTime.slow) {
      TTime.slow = false;
      if (!Props.proxy) {
        renderer.setPixelRatio(1);
        renderer.setSize(Props.fov.width, Props.fov.height);
      }
      if (opt.delay) UX.reflow({ type: "delay", value: opt.delay });
    }

    // 1. Standalone caller (MapControls, ResizeObserver, or manual UX.render())
    //    If called from step.transforms, gate is already a boolean (true/false) and TTime.tick() already ran.
    if (typeof gate !== "boolean") {
      TTime.tick(performance.now(), false);
    }

    // 2. Release sync lock when returning from step.transforms
    if (gate !== undefined && grade) {
      grade.wait = false;
    }

    if (typeof gate === "boolean" && !gate && !TTime.st.gate) {
      TTime.commit(); // Free setter on non-rendering subframe exit
    }

    const obr = cache.get("onBeforeRender");
    if (obr && TTime.st.pingpong) {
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
    if (TTime.st.gate) {
      // animation step
      grade?.group.traverse((obj) => {
        if (obj.animate) {
          if (obj.animate === true) {
            const animationTime = (TTime.now || Date.now()) / 500;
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

    if (!TTime.st.fuse.flush) {
      Utils.dpr();
      //if (grade?.atlas) grade.atlas.dpr = Props.fov.dpr;
    }

    if (gate || TTime.st.gate || typeof gate !== "boolean") {
      if (Props.proxy) {
        Props.grade?.group.updateMatrixWorld();
        Props.grade?.foreign?.updateMatrixWorld();
      } else {
        scene.updateMatrixWorld();
        if (Props.postProcessing?.isPostProcessing) {
          Props.postProcessing.render();
        } else {
          renderer.render(scene, camera);
        }
        stats?.update();
      }

      grade?.hasCSS3D && rendererCSS.render(scene, camera);
      TTime.commit();
    }

    //requestAnimationFrame(this)
  },
  /**
   * Enqueue pointers to sync, from update types
   * @param {Event} e Event-like pointer
   */
  reflow: Object.assign(
    function reflow(e) {
      const { step } = Mod;
      const { grade } = Props;
      if (!grade) return;
      const queue = grade.major.queue;

      function enqueue(pointer) {
        if (pointer) queue.add(pointer);
        if (queue.size) step.sync(grade, pointer);

        if (pointer === "delay" && Props.opt.delay > 0) {
          UX.reflow({ type: "delay", value: Props.opt.delay });
        }
      }

      if (e.type === "delay") {
        UX.timers.clear("delay");
        if (e.value === -1) return;
        const ms = Math.max(16.67, e.value);
        if (ms <= 16.7) {
          UX.timers.delay.push(requestAnimationFrame(() => enqueue("delay")));
        } else {
          UX.timers.delay.push(setTimeout(() => enqueue("delay"), ms));
        }
        return;
      }

      // Coalesce intersect, scroll, and resize via TTime.due + single rAF
      if ("isIntersecting" in e) {
        const pointer = e.target.getAttribute("data-idx");
        if (pointer) {
          queue.add(pointer);
          reflow.pending.intersect = true;
        }
      } else {
        reflow.pending[e.type] = true;
      }
      TTime.due("reflow", 16.7);

      if (!UX.timers.reflow.length) {
        const flushReflow = () => {
          UX.timers.reflow.length = 0;
          if (TTime.due("reflow", 0) || reflow.pending.resize) {
            const wasResize = reflow.pending.resize;
            const wasScroll = reflow.pending.scroll;
            reflow.pending.resize = reflow.pending.scroll = reflow.pending.intersect = false;

            if (wasResize) {
              const { fov, camera, controls, renderer, rendererCSS } = Props;
              const container = renderer.domElement.parentElement;
              if (container) {
                fov.width = container.offsetWidth;
                fov.height = container.offsetHeight;
                fov.basis = (fov.width + fov.height) / 2;

                Assets.warpLens.uAxis.value.set(fov.width / 2, -fov.height / 2, 0);
                if (!Props.proxy) {
                  camera.aspect = fov.width / fov.height;
                  if (camera.isOrthographicCamera) {
                    camera.left = fov.width / -2;
                    camera.right = fov.width / 2;
                    camera.top = fov.height / 2;
                    camera.bottom = fov.height / -2;
                    camera.position.x = window.innerWidth / 2;
                  }
                  camera.updateProjectionMatrix();
                  controls?.update();
                  renderer.setSize(fov.width, fov.height);
                }
                rendererCSS.setSize(fov.width, fov.height);
              }
              enqueue("resize");
            } else if (wasScroll) {
              enqueue("scroll");
            } else {
              // Batched oIntersect entries drain together in a single step.sync
              step.sync(grade, "intersect");
            }
          } else {
            UX.timers.reflow.push(requestAnimationFrame(flushReflow));
          }
        };
        UX.timers.reflow.push(requestAnimationFrame(flushReflow));
      }
    },
    { pending: { scroll: false, resize: false, intersect: false } },
  ),

  /**
   * Synthetic event dispatch, inferred by raycaster target phase (parallel to queue)
   * @param {PointerEvent} e pointer events (click, pointerdown, pointermove)
   * @returns {Boolean} filter inert events
   */
  event: function (e) {
    const { controls, grade, opt } = Props;
    if (!opt.pointer) return;

    const { rect, uv } = UX.raycast(e);
    const uxPass = !rect || !uv || !grade;
    let uxLoss = false;

    if (!uxPass) {
      const uxPure = e.type === "pointermove" && !(rect.css.diff & Rect.DF_PHASE);
      const uxIdle = e.type === "pointermove" && !rect.css.diff && !TTime.st.pingpong;
      const uxDeep = rect.minor === "native" && (rect.css.diff !== 0 || rect.ux.o > 1);
      if (uxDeep && controls) controls.enablePan = false;

      uxLoss = !uxDeep && (uxPure || uxIdle);
    }

    // 1. At the bottom of UX.event (replace the click/pointerdown if-block):
    if (rect && (e.type === "click" || e.type === "pointerdown")) {
      rect.css.diff |= Rect.DF_PHASE;
      grade.major.queue.add(rect.idx);
      Mod.step.sync(grade, "event");
    }

    if (uxPass || uxLoss || !rect.bound?.box) {
      if (controls) controls.enablePan = true;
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
    } else if (rect.el.childElementCount) {
      for (const child of rect.el.querySelectorAll("*")) {
        const cb = child.getBoundingClientRect();
        if (cb.width && cb.height && x >= cb.left && x <= cb.right && y >= cb.top && y <= cb.bottom) {
          emit = child;
        }
      }
    }
    if (!emit) console.log("oob emit target");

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
  },
  /**
   * Event propagation to target (idx of rect.major), and bubble delegate
   * @param {Event} e event
   * @returns {Object} target for dispatch
   */
  raycast: Object.assign(
    function raycast(e) {
      const { grade, camera, caret, opt, fov, tool } = Props;
      const { events, pointer, raycaster, scratch } = raycast;
      events.synthetic.rect = null;
      events.synthetic.uv = null;

      // NOTE: update queue > transforms > inPolar > raycast.events[atlas|other] > raycast (group > layer 2)
      if (grade && grade.wait !== Infinity) {
        const bounds = Props.renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - bounds.left) / bounds.width) * 2 - 1;
        pointer.y = -((e.clientY - bounds.top) / bounds.height) * 2 + 1;

        raycaster.setFromCamera(pointer, camera);

        if (opt.arc !== 0) {
          const { hitPlane, pt, rayOrigin, rayDir } = scratch;
          hitPlane.constant = 0;

          if (raycaster.ray.intersectPlane(hitPlane, pt)) {
            hitPlane.constant = -Utils.arc(pt.x).z;
            if (raycaster.ray.intersectPlane(hitPlane, pt)) {
              rayOrigin.set(pt.x, pt.y, 100);
              raycaster.set(rayOrigin, rayDir);
            }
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
          //TTime.st.pingpong && Utils.dpr(hit.distance)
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

  oIntersect: {},
  oResize: {},
});

const Mod = {
  /**
   * DOM modifier
   */
  view: {
    /**
     * Create graded records from nodes, for synthetic ux
     * @param {(HTMLElement|String)} selector root node
     * @param {Object} opts gui parameters
     * @returns {Object} graded structure
     */
    add: async function (selector, opts = {}) {
      const { opt } = Props;

      opts.depth ||= opt.depth;
      opts.parse ||= Precept.parse;
      opts.selector = selector || opt.selector;

      let grade = opts.grade || ("grade" in opts ? Props.grade : new Grade(opts));
      if ("grade" in opts && !grade) return;

      if ("grade" in opts) {
        const om = Utils.omni(opts.selector, { grade });
        opts.selector = om.terms[0];
        if (!opts.selector) return grade;

        const m = Utils.march(opts.selector);
        opts.zSlot = m.root;
        opts.depth = (opts.depth || grade.depth) + opts.zSlot;
      } else {
        if (Props.grade?.wait === Infinity) return Props.grade;

        const om = Utils.omni(opts.selector, { grade });
        let element = om.terms[0];
        if (!element || (!!grade.wait && element.isSameNode(grade.el))) return;

        if (opts.custom) {
          try {
            const res = await Utils.load(opts.custom, { io: "src", node: element, attribute: "data" });
            console.log("res", res);
            if (element.contentDocument) element = element.contentDocument.body;
          } catch (err) {
            console.error("err:", err);
            return;
          }
        }

        grade.el = opts.selector = element;
        grade.wait = Infinity;
        await Utils.end();
        if (Props.batch !== grade.batch) return grade;
      }

      // Unified 4-step pipeline for both full build and append
      this.treeFlat(grade, opts);
      this.treeDeep(grade, opts);
      this.treeSort(grade, opts);

      if ("grade" in opts) {
        grade.major.queue.add("append");
        Mod.step.sync(grade, "append");
      } else {
        TTime.reset();
        Mod.step.sync(grade);
      }

      if (!("grade" in opts)) {
        queueMicrotask(() => {
          const onTree = Props.cache.get("onAfterTree");
          if (onTree && grade.batch === Props.batch) {
            const omni = Utils.omni("[data-idx]", { grade });
            Object.values(onTree).forEach((fn) => fn(grade, omni, grade.abort?.signal));
          }
        });
      }
      if (opt.delay) UX.reflow({ type: "delay", value: opt.delay });

      console.log("add grade:", grade);
      return grade;
    },
    /**
     * Index nodes from selector
     * @param {Grade} grade
     * @param {Object} opts lambda access
     */
    treeFlat: function (grade, opts = {}) {
      const element = opts.selector || grade.el;

      // Flat-Grade: filter, grade, sanitize
      const ni = document.createNodeIterator(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
      const sibling = (parent) => {
        return parent.childElementCount >= 1 && parent.matches([Precept.allow]);
      };
      let control = null;
      let node = ni.nextNode();
      while (node) {
        if (node.nodeName === "#comment" || node.nodeName === "TEMPLATE") {
          // #comment (or CDATA, xml, php), or template
          (grade.major.scripts ||= []).push(node);
        } else {
          // Prototype records state
          const rect = new Rect(node, {});

          if (Mod.set.inPolar(rect)) {
            // not empty
            if (node.nodeName === "#text") {
              control ||= Utils.resort(grade.rects);

              if (Mod.set.inPolar(rect, control) && sibling(node.parentNode)) {
                // sanitize #text orphan (semantic or list) with parent visible
                const wrap = document.createElement("span");
                wrap.classList.add("mp-poster");
                node.parentNode.insertBefore(wrap, node);
                wrap.appendChild(node);

                rect.el = wrap;
                wrap.style.display = "inline-block";
                Mod.set.inPolar(rect);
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
    },
    /**
     * Recursive engine to grade nodes, per precept
     * @param {Grade} grade
     * @param {Object} opts lambda access
     */
    treeDeep: function (grade, opts = {}) {
      const zSlot = opts.zSlot || 0;
      const depth = opts.depth - zSlot;
      console.log("zSlot", opts.zSlot);

      // 1. Inside Mod.view.treeDeep -> setRect(rect, z, mat, unset):
      function setRect(rect, z, mat, unset) {
        if (rect) {
          rect.minor = mat;
          rect.z = Math.min(zSlot + z, Props.opt.depth);
          if (mat === "poster" || mat === "native") rect.state |= Rect.ST_COMPOSITE;

          const other = rect.minor === "loader" || rect.minor === "wire" || rect.el.matches([Precept.cors, Precept.native3d]);
          rect.major = other ? "other" : "atlas";

          if (rect.major === "atlas" && rect.state & Rect.ST_COMPOSITE) {
            Utils.eq(rect.bound.width * rect.bound.height, { avg: grade.atlas.avg });
          }

          const uxin = rect.minor === "native" && rect.el.tagName !== "A" && rect.major !== "other" ? 1 : 0;
          rect.ux.i = uxin;

          unset = unset || rect.el.matches(Precept.unset);
          if (unset) {
            rect.unset = true;
            rect.ux.i = 1;
          }

          Mod.set.key(grade, rect);
          UX.oIntersect?.observe(rect.el);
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
          Precept.manual.every((classMat) => {
            classMat = classMat.replace(".mp-", "");
            if (node.className.includes(classMat)) {
              mat = classMat;
              classMat = false;
            }
            return classMat;
          });
        } else if (node.matches([Precept.native, Precept.native3d])) {
          // TODO: share native 3d spaces
          mat = "native";
        } else if (node.matches(Precept.poster) || (layer === 0 && !node.matches(Precept.allow))) {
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

        const manual = rect.el.matches(Precept.manual);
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
              const block = node.matches(Precept.block);
              // Despite reported range, impose upper limit on practical quantity
              const abortEls = grade.elsMin >= 16_384; //|| grade.elsMin > grade.elsMax
              if (block || abortEls) {
                console.log("skip", node.nodeName);
                //rect.el = null
              } else {
                if (rect.inPolar >= 1) {
                  const allow = node.matches(Precept.allow);
                  const manual = node.matches(Precept.manual);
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
    treeSort: function (grade, opts = {}) {
      const { atlas, rects } = grade;

      // 1. Prune ungraded rects
      for (const [idx, rect] of rects) {
        if (!rect.minor) {
          rect.el?.removeAttribute?.("data-idx");
          rects.delete(idx);
        }
      }

      // 1b. Size atlas spans once from graded rects before texture/mesh init
      grade.mmFull(true);

      // 2. Viewport Helper (bounds mesh)
      const viewHelper = grade.el.getRootNode().documentElement;
      if (!viewHelper.dataset["idx"]) {
        const idx = [viewHelper.nodeName, grade.batch, Date.now()].join("_");
        const rect = new Rect(viewHelper, { idx, major: "other", minor: "wire", z: -9, fix: true, add: 1 });
        viewHelper.setAttribute("data-idx", idx);
        Mod.set.inPolar(rect);
        grade.rects.set(idx, rect);
        Mod.set.key(grade, rect);
      }

      // 3. Full-build ThreeJS atlas, instanced mesh, renderer, & DOM observer (skipped when appending to opts.grade)
      if (!("grade" in opts)) {
        grade.resetAtlas();
        const nodeCanvas = new THREE.CanvasTexture(atlas.canvas);
        nodeCanvas.minFilter = nodeCanvas.magFilter = THREE.NearestFilter;
        Assets.mat_shader.userData.nodeAtlas.value = nodeCanvas;

        const RESERVE = Math.max(grade.elsMax * 8, 8_192);
        const instanced = new THREE.InstancedMesh(Assets.geo, [Assets.mat, Assets.mat, Assets.mat, Assets.mat, Assets.mat_shader, Assets.mat_line], RESERVE);
        instanced.layers.set(2);
        instanced.frustumCulled = false;
        Mod.set.use(instanced, true);

        const white = new THREE.Color(0xffffff);
        for (let i = 0; i < instanced.count; i++) instanced.setColorAt(i, white);

        instanced.userData.nodeShader = Assets.mat_shader;
        instanced.userData.el = grade.el;
        instanced.name = [grade.batch, grade.el.tagName].join("_");
        atlas.instanced = instanced;
        grade.group.add(instanced);

        const uvOffset = new THREE.InstancedBufferAttribute(new Float32Array(RESERVE * 3).fill(-1), 3);
        instanced.geometry.setAttribute("uvOffset", uvOffset);
        atlas.uvOffset = instanced.geometry.getAttribute("uvOffset");

        htmlToImage.getFontEmbedCSS(grade.el).then((CSS) => {
          Clone.fontEmbedCSS = CSS;
        });
        atlas.renderer = htmlToImage.createRenderer(Clone);

        Precept.simhash.observe(grade);

        document.querySelector("#mp #atlas").appendChild(atlas.canvas);
        Props.grade = grade;

        // Apply optional world-space placement for proxy / embedded scenes
        if (opts.dummy?.isObject3D) {
          opts.dummy.updateMatrix();
          grade.group.applyMatrix4(opts.dummy.matrix);
        }

        if (Props.scene) Props.scene.add(grade.group);
        grade.wait = false;
      }

      atlas.canvas.title = `${grade.group.name}#${grade.batch} ${atlas.size}px/${atlas.cells}`;

      // 4. Execute //_THREE_ scripts now that rects, atlas, and instanced mesh are live
      if (grade.major.scripts?.length) {
        for (const node of grade.major.scripts) Precept.parse(node, grade);
        grade.major.scripts.length = 0;
        Assets.warpLens.apply(grade.foreign);
      }
    },
  },
  set: {
    /**
     * Register assigned data-idx, for queue updates
     * @param {Grade} grade
     * @param {Rect} rect
     */
    key: function (grade, rect) {
      // Batch revocation path (called from step.rate when grade.major.revoke.size > 0)
      if (rect.revoke || rect.state & Rect.ST_REVOKED) {
        // Pass rect.idx if revoking a specific rect, or undefined to flush grade.major.revoke batch
        Utils.end(grade, "revoke", rect.idx);
        return;
      }

      const _major_ = grade.major[rect.major];
      const key = rect.idx.toString();

      if (!_major_.has(key)) {
        grade.elsMin++;

        if (rect.major === "atlas") {
          if (rect.state & Rect.ST_COMPOSITE) {
            const atlas = grade.atlas;
            const area = rect.bound.box.width * rect.bound.box.height;
            let mip = "+0.25";

            const uvDsc = Object.keys(atlas.uv).sort((a, b) => Number(b) - Number(a));
            for (const k of uvDsc) {
              const tier = Number(k);
              if (tier > 0) {
                const cutoff = atlas.avg.count ? (atlas.uv[k].area + atlas.avg.average * tier) * 0.5 : atlas.uv[k].area;
                if (area >= cutoff) {
                  mip = k;
                  break;
                }
              } else {
                mip = "+0.25";
              }
            }
            if (rect.minor === "native" && mip === "+0.25") mip = "+0.50";
            rect.uv = Rect.makeUV(mip);
          } else {
            const style = !rect.css.style?.none ? rect.css.style : window.getComputedStyle(rect.el);
            if (style.backgroundImage !== "none" || style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.borderStyle !== "none") {
              rect.css.flags |= Rect.CSS_STYLED;
              rect.uv = Rect.makeUV("+0.25");
            }
          }
        } else if (rect.major === "other") {
          rect.add = 1;
        }

        rect.state |= Rect.ST_KEYED;
        _major_.add(key);
      }
    },
    /**
     * Rank visibility of elements in viewport
     * @param {Rect} rect
     * @param {Array} control plot to allocate unsized orphans
     * @returns {Number} visibility 1-4 (stop 3.5 is bleed)
     */
    inPolar: function (rect, control) {
      const { grade, opt } = Props;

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
                margin ||= view / 4;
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
      if (vis + 0.5 >= (grade?.inPolar ?? Props.opt.inPolar)) rect.state |= Rect.ST_FOVEA;
      else rect.state &= ~Rect.ST_FOVEA;
      return vis;
    },
    /**
     * Bubble phase to accumulate matrix/style for differs (pre/post) to enqueue
     * @param {Rect} rect
     * @param {Number} frame pointer reflow or delay
     * @param {Boolean} flash shallow propagation
     */
    css: Object.assign(
      function css(rect, frame) {
        const { grade } = Props;

        if (frame > rect.frame) {
          if (rect.el.isSameNode(document.documentElement)) {
            rect.frame = frame;
            return;
          }

          const { ux, css: rCss, diffs: rDiffs } = rect;
          const { diffs, nums, cache } = css.scratch;

          // 1. Stash transient pre-pass transform state & reset per-frame delta mask

          Object.assign(diffs.rotation, rCss.rotation);
          diffs.scale = rCss.scale;
          diffs.matrix = rCss.matrix;

          rDiffs.simhash = rCss.simhash;
          rCss.diff = 0;
          rCss.rotation.x = rCss.rotation.y = rCss.rotation.z = 0;
          rCss.scale = 1;
          rCss.matrix = 0;
          rCss.simhash = null;

          // 2. Resolve computed style on first pass or active triggers
          if (rCss.style.none && (rect.frame < 0 || ux.i || !TTime.st.fuse.flush || rDiffs.simhash)) {
            rCss.style = window.getComputedStyle(rect.el);
          }
          const matrix = Utils.diffs("matrix", { rect });
          if (rect.major === "atlas" && (rect.phase === 1 || rect.phase >= 3 || Utils.diffs("phase", { rect, capture: grade.capture }))) {
            rCss.diff |= Rect.DF_PHASE;
          }
          //const hasTween = Utils.diffs("tween", { rect });
          const isAnim = (rCss.flags & Rect.CSS_ANIM) !== 0;
          const priority = isAnim || rect.phase > 0 || (rCss.diff & Rect.DF_PHASE) !== 0 || Boolean(rDiffs.simhash);
          ux.o = priority ? ux.i + 1 : 0;
          if (rCss.style.none && (ux.o || rCss.diff & Rect.DF_PHASE)) {
            rCss.style = window.getComputedStyle(rect.el);
          }

          // 3. Persistent cache entry (parent inheritance + memoized style/transform taxonomy)
          const tweenProps = Precept.tween;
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
              localFlags: rCss.flags & Rect.CSS_STYLED,
              tweenVals: new Array(tweenProps.length),
              hasTween: false,
            };
            cache.set(rect, entry);
          } else if (!TTime.st.fuse.flush) {
            entry.parentEl = rect.el.parentElement?.closest("[data-idx]") || null;
          }

          const parentRect = entry.parentEl ? grade.rects.get(entry.parentEl.dataset.idx) : null;
          const parentCache = parentRect ? cache.get(parentRect) : null;

          if (parentCache) {
            rCss.rotation.x = parentCache.rx;
            rCss.rotation.y = parentCache.ry;
            rCss.rotation.z = parentCache.rz;
            rCss.scale = parentCache.scale;
            rCss.matrix = parentCache.matrix;
          }

          // 4. Memoized local transform & static CSS taxonomy extraction
          const style = rCss.style;
          const transformStr = style && !style.none ? style.transform || "none" : "none";
          if (transformStr !== entry.raw) {
            entry.raw = transformStr;
            entry.lrx = entry.lry = entry.lrz = entry.lmat = 0;
            entry.lscale = 1;
            entry.localFlags &= ~(Rect.CSS_XFORM_2D | Rect.CSS_XFORM_3D);

            if (transformStr !== "none") {
              const matrix3d = transformStr.match(Precept.matrix.m3d);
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
                    entry.lrx = Utils.eq(rx);
                    entry.lry = Utils.eq(ry);
                    entry.lrz = Utils.eq(rz);
                    entry.lmat = 1;
                    entry.localFlags |= Rect.CSS_XFORM_3D;
                  }
                }
              } else {
                const matrix2d = transformStr.match(Precept.matrix.m2d);
                if (matrix2d) {
                  const vals = matrix2d[1].split(",");
                  const v0 = parseFloat(vals[0]);
                  const v1 = parseFloat(vals[1]);
                  if (vals.length >= 2 && !Number.isNaN(v0) && !Number.isNaN(v1)) {
                    entry.lscale = Utils.eq(Math.sqrt(v0 * v0 + v1 * v1));
                    entry.lrz = Utils.eq(Math.atan2(v1, v0));
                    entry.lmat = 1;
                    entry.localFlags |= Rect.CSS_XFORM_2D;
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

          let flags = entry.localFlags;
          if (style && !style.none) {
            if (style.backgroundImage !== "none" || style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.borderStyle !== "none") {
              flags |= Rect.CSS_STYLED;
            }
            if (style.zIndex >= 9 && (style.position === "fixed" || style.position === "absolute")) {
              flags |= Rect.CSS_FLOW;
            }
            if (!/^0s(, 0s)*$/.test(style.transitionDuration) && style.transitionProperty !== "none") {
              flags |= Rect.CSS_TRANS;
            }
            if (style.animationName !== "none" && style.animationPlayState === "running") {
              flags |= Rect.CSS_ANIM;
            }
          }
          if (rCss.rotation.x || rCss.rotation.y || rCss.rotation.z) flags |= Rect.CSS_ROTATE;
          if (Utils.eq(rCss.scale) !== 1) flags |= Rect.CSS_SCALE;
          rCss.flags = flags;

          // 5. Single-pass pre/post diff resolution into rCss.diff bitmask
          let diff = rCss.diff;
          if (rDiffs.simhash) diff |= Rect.DF_HTML;

          const rBandCss = Taxonomy.band(rect, "raster");
          const isAtlasRect = rect.major === "atlas";
          const skipTweenScan = !isAtlasRect || Taxonomy.is(rect, "canonical");
          if (!skipTweenScan && style && !style.none) {
            // Interlace 22-property sweep by band confidence & quality (stride 1..4 -> 15–60Hz effective floor)
            const conf = !TTime.st.fuse.flush || rDiffs.simhash || rBandCss.trend === 1 || rBandCss.sentinels < 2 ? 0 : (rBandCss.sentinels >= 6 ? 2 : 1) + (TTime.quality < 0.6 ? 1 : 0) + (!TTime.st.gate ? 1 : 0);
            const stride = Math.min(4, 1 + conf);
            const phaseSlot = frame % stride;
            const prevVals = entry.tweenVals;
            for (let i = 0; i < tweenProps.length; i++) {
              if (stride === 1 || i % stride === phaseSlot) {
                const val = style[tweenProps[i]];
                if (prevVals[i] !== val) {
                  prevVals[i] = val;
                  diff |= Rect.DF_TWEEN;
                }
              }
            }
          }

          const prevB = rDiffs.bound;
          const curB = rect.bound;
          if (Taxonomy.is(rect, "moved", { cur: curB, prev: prevB })) {
            diff |= Rect.DF_TRANSLATE;
          }

          if (matrix || diff & Rect.DF_TRANSLATE || diffs.matrix !== rCss.matrix) {
            if (!Utils.eq(diffs.rotation, { diff: rCss.rotation })) diff |= Rect.DF_ROTATE;
            if (Utils.eq(rCss.scale) !== Utils.eq(diffs.scale)) diff |= Rect.DF_SCALE;

            if (diff & (Rect.DF_TRANSLATE | Rect.DF_ROTATE | Rect.DF_SCALE)) {
              const sizeChanged = !Utils.eq(prevB.box, { diff: curB.box });
              if (sizeChanged) diff |= Rect.DF_SIZE;
              else if (diff & Rect.DF_TRANSLATE && !rCss.matrix) diff |= Rect.DF_SCROLL;
            }
          }

          // Root container (grade.el) absorbs document scroll-height growth without cascading DF_XFORM to every child
          const isSubtreeParent = parentRect && parentRect.el !== grade.el;
          if (isSubtreeParent && parentRect.css.diff & (Rect.DF_ROTATE | Rect.DF_SCALE)) {
            diff |= Rect.DF_XFORM;
          }

          rCss.diff = diff;
          Taxonomy.role(rect, "css");
          if (rect.css.diff && ux.i && !ux.o) ux.o = ux.i + 1;
          entry.hasTween = Boolean(isAnim || rect.css.diff & Rect.DF_TWEEN);

          // Subdivide fastest active horizon into [0.33, 0.66] fuse slots when outside fovea
          if (!(rect.state & Rect.ST_FOVEA) && (entry.hasTween || (diff & (Rect.DF_SIZE | Rect.DF_TWEEN)) !== 0)) {
            TTime.due(rect.idx, 0, { flush: true, steps: [0.33, 0.66] });
          }

          if (rect.frame < 0 || diff & Rect.DF_XFORM) {
            rDiffs.bound = {
              box: { width: curB.box.width, height: curB.box.height },
              left: curB.left,
              top: curB.top,
              width: curB.width,
              height: curB.height,
            };
          }

          Bloom.classify(rect);
          if (rect.bloom?.mask & Bloom.F_PUSH) {
            rCss.diff |= Rect.DF_TWEEN;
          }

          rect.frame = frame;
          if (frame === 0) rect.frame += 0.001;
        }
      },
      {
        scratch: {
          nums: new Float64Array(16),
          cache: new WeakMap(),
          diffs: { rotation: { x: 0, y: 0, z: 0 }, scale: 1, matrix: 0 },
        },
      },
    ),
    /**
     * Path to update or create geometry
     * @param {Rect} rect
     * @param {Object} opts frame (or lambda flags)
     */
    box: Object.assign(
      function box(rect, opts = {}) {
        const { fov, opt, grade } = Props;
        const { i: dummyAtlas, o: dummyGroup } = box.scratch;
        // bloom: diagnose lossy frames (isolate css/transform)
        // example: pingpong (interlace, stretch/offcenter), FOUC (bubble/phase, init/slow)
        // shallow: pre-qualified in step.rate (!matrix, phase/tween or idle), !pending creation

        const hasScroll = Boolean(opts.scroll);
        const { skipCss, skipXform } = Bloom.gate(rect, opts.frame, hasScroll);
        if (!skipCss) Mod.set.css(rect, opts.frame);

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
              const material = Assets.mat.clone();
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
          const scale = css.diff & Rect.DF_PURE_SCROLL ? 1 : css.scale;
          const d = fov.z;
          // position: derive center from scaled box dimensions so left/top edge stays locked to bound.left/top
          let x = (w * scale) / 2;
          let y = -(h * scale) / 2;
          // scroll{0,0} is viewport, not document
          const scroll = opts.scroll || box.scratch.scroll;
          if (!scroll.fix) {
            x += scroll.x + bound.left;
            y += scroll.y - bound.top;
          }

          const zIndex = css.style?.zIndex || "auto"; // user-agent stylesheet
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
            const zOrder = (Number(rect.idx) || 0) * 1e-4 * fov.z;
            zCached = {
              zRaw: zIndex,
              rectZ: rect.z,
              minor: rect.minor,
              z: zSign * zScale * (fov.z * 2) + extrude + zOrder,
            };
            box.scratch.zCache.set(rect, zCached);
          }
          let z = zCached.z;

          if (!obj.isCSS3DObject) {
            // Generic
            // group implies loader, with arbitrary scale (reuses scratch.o)
            const dummy = obj.isGroup ? dummyGroup : obj;
            dummy.position.set(x, y, z);

            if (Taxonomy.is(rect, "scroll", Taxonomy.PURE) && !(css.flags & (Rect.CSS_ROTATE | Rect.CSS_SCALE))) {
              dummy.rotation.set(0, 0, 0);
              dummy.scale.set(w, h, d);
            } else {
              dummy.scale.set(w * css.scale, h * css.scale, d);
              // gimbal lock: rotate3d(x,y,z, deg) use z or x/y (but not both)!
              // unit .5turn: rotate3d(-3,1,9, .5turn) use x/y/z (but only 0.5turn)
              // perspective is misleading: non-orthographic camera versus DOM css pixels
              // ThreeJS instance object incorrectly inherits nested child rotation (mostly xy)
              //obj.rotation.order = "YXZ"; // yaw-pitch or since most matrix2d rotate is z, ZYX...
              //const { x: rX, y: rY, z: rZ } = css.rotation;
              if (css.flags & Rect.CSS_ROTATE) {
                const { x: rX, y: rY, z: rZ } = css.rotation;
                if (css.diff & Rect.DF_BOX90) {
                  dummy.rotation.set(0, 0, Math.round(-rZ / (Math.PI * 0.5)) * (Math.PI * 0.5));
                } else {
                  const gimbal = rZ && (rX || rY) ? -1 : 1;
                  dummy.rotation.set(rX || 0, rY ? -rY : 0, rZ ? -rZ * gimbal : 0);
                }
              } else {
                dummy.rotation.set(0, 0, 0);
              }
            }
            // NOTE: group affects raycast events and click-targets
            if (obj.isGroup) Mod.set.fit(dummy, obj);
          } else {
            // CSS3DObject
            obj.position.set(x, y, z);
            // element does not scale like group
            const { style } = obj.userData.el;
            style.width = w + "px";
            style.height = h + "px";
            // NOTE: actually using cumulative
            if (css.matrix) {
              const cssScale = "scale(" + css.scale + ")";
              const cssDegree = Math.round(css.rotation.z * (180 / Math.PI));
              const cssRotate = "rotate(" + cssDegree + "deg)";
              style.transform = [cssScale, cssRotate].join(" ");
            }
          }

          // arc non-shader
          // NOTE: formula doesn't match shader or raycast
          if (opt.arc !== 0 && obj.isCSS3DObject) {
            const { z: zOff, rotY } = Utils.arc(x);
            obj.position.setZ(z + zOff);
            obj.rotation.y = rotY;
          } else if (obj.isCSS3DObject) {
            obj.position.setZ(z);
            obj.rotation.y = 0;
          }

          //
          // Post-transform effects...?
          obj.updateMatrix();
        }

        if (skipXform || (rect.frame >= 0 && !hasScroll && !(rect.css.diff & Rect.DF_XFORM) && rect.add !== 1)) {
          return Bloom.SKIP_XFORM;
        }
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
          rect.obj = Props.scene.getObjectByName(rect.idx);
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
          scroll: Object.freeze({ x: 0, y: 0 }),
        },
      },
    ),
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
          let fitAABB = group.userData.fitAABB;
          if (!fitAABB) {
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

            fitAABB = Math.max(size.x, size.y) || 1;
            group.userData.fitAABB = fitAABB;
          }

          const fitLong = Math.max(dummy.scale.x, dummy.scale.y);
          const scalar = fitLong / fitAABB;
          group.scale.set(scalar, -scalar, group.userData.depth ? Props.opt.depth : scalar);

          // Because children are now centered at (0,0,0), group.position aligns directly to dummy center
          group.position.copy(dummy.position);
          group.rotation.copy(dummy.rotation);
          group.translateZ(Props.fov.z / 2);

          group.updateMatrix();
          Mod.set.use(group, true);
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
     * update matrix manually
     */
    use: function (object, off) {
      toMay(object, off);
    },
    /**
     * Stash asset data at uri key, with flags (for disposal...)
     */
    cache: function (asset, uri, data) {
      if (data) asset.data = data;
      console.log("set cache", asset);
      Props.cache.set(uri, asset);
      // dispose...?
      Object.values(asset.flag).forEach((obj) => {
        if (obj.isObject3D && obj.userData) obj.userData.cache = true;
      });
    },
  },
  step: {
    sync: function (grade, pointer) {
      if (!grade || grade.wait === Infinity || (pointer && !grade.major.queue.size)) {
        return;
      }

      TTime.tick();

      const step = {
        frame: ++grade.frame,
        queue: new Set(grade.major.queue),
        sync: pointer === undefined ? 0 : TTime.st.gate,
        quality: TTime.quality,
        basePaint: false,
        reflow: false,
      };

      grade.major.queue.clear();
      if (pointer) {
        let observed = false;
        for (const idx of step.queue) {
          if (isFinite(idx)) {
            const rect = grade.rects.get(idx);
            if (rect) {
              Mod.set.inPolar(rect);
              Mod.set.key(grade, rect);
              observed = true;
            }
          } else if (["delay", "scroll", "resize", "fuse"].includes(idx)) {
            step.reflow = true;
          }
        }
        if (observed) grade.mmFull(true);
      }

      if (!pointer || step.reflow || pointer === "event" || TTime.st.gate) {
        this.rate(grade, step);
      }

      const drain = (grade.atlas.drain ||= { queue: new Set() });
      if (step.sync === 0 || step.basePaint || drain.queue.size || step.reflow || TTime.st.pingpong) {
        this.atlas(grade, step);
      }

      if (step.sync === 0 || TTime.st.gate || TTime.st.subsub || step.reflow) {
        this.transforms(grade, step, false);
      } else {
        UX.render(false);
      }
    },
    /**
     * Construct policy to qualify phase (capture/bubble), and update traversal conditions of ux properties: view, style, matrix
     * @param {Grade} grade
     * @param {Object} step sync state
     */
    rate: Object.assign(
      function rate(grade, step) {
        const { opt } = Props;
        const { push_bloom, push_select } = rate.scratch;

        Bloom.sync(opt.bloom, grade);

        const root = grade.el.parentElement || grade.el;
        if (root && (TTime.st.gate || step.queue.has("scroll") || step.queue.has("event"))) {
          for (const key of ["hover", "active", "focus"]) {
            const set = (grade.capture[key] ||= new Set());
            set.clear();
            for (const el of root.querySelectorAll(`[data-idx]:${key}`)) {
              if (el !== document.body) set.add(el);
            }
          }
        }

        const fuseOpen = !TTime.st.fuse.flush;
        let keyed = false;
        const isScroll = step.queue.has("scroll") || step.queue.has("intersect");
        const isLayoutShift = step.sync === 0 || isScroll || step.queue.has("resize");

        for (const [idx, rect] of grade.rects) {
          if (!rect || !rect.el || !rect.el.isConnected) {
            rect.state |= Rect.ST_REVOKED;
            grade.major.revoke.add(rect.idx);
            continue;
          }

          const b = Bloom.decay(rect, fuseOpen);
          const { ux } = rect;

          const fuseDue = idx in TTime.st.fuse && TTime.due(idx, 0);
          if (fuseDue) {
            rect.state |= Rect.ST_REQUEUE;
            Bloom.decay(rect, true);
            rect.frame = -1;
            ux.o++;
          }

          const wasFovea = (rect.state & Rect.ST_FOVEA) !== 0;
          const canAtlas = Boolean(rect.uv?.mip) && rect.minor !== "child";
          const inCapture = canAtlas && Boolean(grade.capture.hover?.has(rect.el) || grade.capture.focus?.has(rect.el) || grade.capture.active?.has(rect.el));
          const phase = Taxonomy.role(rect, "phase", { inCapture, canAtlas, fuseDue });

          if (!wasFovea && !fuseOpen && !isLayoutShift && !phase && rect.frame >= 0 && !rect.css.simhash) {
            rect.frame = step.frame;
            continue;
          }

          Mod.set.inPolar(rect);
          const inFovea = (rect.state & Rect.ST_FOVEA) !== 0;

          if (inFovea && !(rect.state & Rect.ST_KEYED)) {
            Mod.set.key(grade, rect);
            keyed = true;
          }

          if (!inFovea && !wasFovea && !fuseOpen && !fuseDue && rect.frame >= 0) {
            rect.frame = step.frame;
            continue;
          }

          const entry = Mod.set.css.scratch?.cache.get(rect);
          const boundaryCrossed = wasFovea !== inFovea;

          if (!Bloom.shouldWake(rect, grade, { fuseOpen, boundaryCrossed, phase, entry, isScroll })) {
            if (inFovea && Taxonomy.is(rect, "moved", { cur: rect.bound, prev: rect.prevBound })) {
              rect.css.diff = (rect.css.diff & ~Rect.DF_RASTER) | Rect.DF_TRANSLATE | Rect.DF_SCROLL;
              Taxonomy.role(rect, "xform");
              step.queue.add(idx);
            }
            rect.frame = step.frame;
            continue;
          }

          b.mask |= Bloom.F_WAVE;
          if (!wasFovea && inFovea) ux.o++;
          Mod.set.css(rect, step.frame);
          if (inFovea && rect.major === "atlas" && !(rect.state & Rect.ST_PAINTED)) step.basePaint = true;

          if (ux.o || rect.css.diff || boundaryCrossed || rect.frame < 0) {
            step.queue.add(idx);
            if (rect.el.tagName === "BODY") continue;
          }

          let push_child = push_bloom.get(rect);
          if ((fuseOpen || !push_child) && inFovea && rect.el !== document.body && rect.state & Rect.ST_COMPOSITE) {
            const child = rect.el.querySelectorAll(push_select);
            if (!push_child) {
              push_child = new Set();
              push_bloom.set(rect, push_child);
            } else {
              push_child.clear();
            }

            let max_depth = 32;
            for (const node_capt of child) {
              if (max_depth-- <= 0) break;
              const idx_capt = node_capt.dataset["idx"];

              if (idx_capt) {
                // Branch A: Known graded [data-idx] rect — keep for early single-pass CSS preemption
                push_child.add({ el: node_capt, idx: idx_capt, push_back: rect.idx });
              } else if (rect.state & Rect.ST_COMPOSITE) {
                // Branch B: Anonymous descendant inside terminated composite parent — qualify by dynamic capability
                const style = window.getComputedStyle(node_capt);
                const dynamic = Utils.diffs("tween", { rect: { css: { style } } }) || (style.transform && style.transform !== "none");
                if (dynamic || rect.diffs.simhash) {
                  push_child.add({ el: node_capt, idx: null, push_back: rect.idx, style, vals: null });
                }
              }
            }
          }
          if (entry) entry.hasPushChild = Boolean(push_child?.size);

          if (push_child && push_child.size && TTime.st.gate && inFovea) {
            for (const node_capt of push_child) {
              if (node_capt.idx) {
                // Branch A: Early single-pass CSS & Bloom preemption (only if rect_capt actually has wake energy)
                const rect_capt = grade.rects.get(node_capt.idx);
                if (!rect_capt) continue;

                Mod.set.inPolar(rect_capt);
                const captEntry = Mod.set.css.scratch?.cache.get(rect_capt);
                if (rect_capt.state & Rect.ST_FOVEA && Bloom.shouldWake(rect_capt, grade, { fuseOpen, boundaryCrossed: false, phase: false, entry: captEntry })) {
                  Mod.set.css(rect_capt, step.frame);
                  if (rect_capt.bloom?.code === Bloom.RED || rect_capt.bloom?.code === Bloom.BROWN) {
                    Bloom.infect(rect, TTime.quality > 0.33 && Boolean(TTime.st.fuse.flush));
                  }
                }
              } else {
                // Branch B: Anonymous descendant inside terminated composite parent
                // DOM/inline style mutations are already caught by Precept.simhash.oMutate (rect.diffs.simhash)
                const st = node_capt.style;
                const isAnim = st.animationName !== "none" && st.animationPlayState === "running";
                const isPseudo = node_capt.el.matches(":hover, :active, :focus");

                if (rect.diffs.simhash || isPseudo || (isAnim && TTime.st.pingpong)) {
                  const push_back = grade.rects.get(node_capt.push_back);
                  if (isPseudo && (push_back.phase === 0 || push_back.phase >= 3)) {
                    push_back.phase = 1;
                  }
                  const energyOk = TTime.quality > 0.33 && Boolean(TTime.st.fuse.flush);
                  push_back.css.diff |= Rect.DF_TWEEN;
                  Bloom.infect(push_back, energyOk);
                  step.queue.add(push_back.idx);
                }
              }
            }
          }

          if (opt.arc) {
            rect.css.diff |= Rect.DF_ROTATE;
          }
        }

        if (keyed) grade.mmFull(true);
        if (grade.major.revoke.size) Mod.set.key(grade, { revoke: true });
      },
      {
        scratch: {
          push_bloom: new WeakMap(),
          push_select: ":scope > [data-idx], :scope > [data-idx] > [data-idx], :scope :not([data-idx])",
          // push_select: [[":scope > [data-idx], :scope > [data-idx] > [data-idx]"], [" :scope :is(mp, div, p, ul, ol, li, table, form, img, span, details)"]].join(","),
        },
      },
    ),
    atlas: function (grade, step = {}) {
      const { atlas, major } = grade;

      const drain = (atlas.drain ||= { queue: new Set() });
      if (step.sync === 0) {
        step.queue = new Set(major.atlas.values());
      } else if (drain.queue.size) {
        for (const idx of drain.queue) step.queue.add(idx);
        drain.queue.clear();
      }

      if (!atlas.ctx || !step.queue.size) return;

      let batchDecoded = 0;
      let pendingInBatch = 0;

      const candidates = [];
      for (const idx of step.queue) {
        const rect = grade.rects.get(idx);
        const prio = rect ? rect.bprop(grade) : -1;
        if (prio >= 0) candidates.push({ rect, prio });
      }
      // Lean Mod.step.atlas sort (tier first, then UX energy, then oldest paintFrame round-robin):
      //candidates.sort((a, b) => a.prio - b.prio || b.rect.inPolar - a.rect.inPolar || b.rect.ux.o - a.rect.ux.o || (a.rect.paintFrame || 0) - (b.rect.paintFrame || 0));
      candidates.sort((a, b) => {
        if (a.prio !== b.prio) return a.prio - b.prio;
        if (b.rect.inPolar !== a.rect.inPolar) return b.rect.inPolar - a.rect.inPolar;
        const aCand = Taxonomy.band(a.rect, "xform").candidate ? -1 : 0;
        const bCand = Taxonomy.band(b.rect, "xform").candidate ? -1 : 0;
        return aCand - bCand || b.rect.ux.o - a.rect.ux.o || (a.rect.paintFrame || 0) - (b.rect.paintFrame || 0);
      });
      const MAX_IN_FLIGHT = TTime.sliceBudget();

      drain.active ||= 0;

      const totalBatch = candidates.length;
      for (let c = 0; c < totalBatch; c++) {
        const { rect } = candidates[c];
        if (!(rect.state & Rect.ST_FOVEA) && rect.state & Rect.ST_PAINTED) {
          rect.state &= ~Rect.ST_REQUEUE;
          continue;
        }
        if (drain.active >= MAX_IN_FLIGHT) {
          rect.state |= Rect.ST_REQUEUE;
          drain.queue.add(rect.idx);
          continue;
        }
        rect.state &= ~Rect.ST_REQUEUE;

        if (rect.phase === 1) rect.phase = 2;
        else if (rect.phase >= 3) rect.phase = 0;

        const uv = rect.uv;
        const sKey = Precept.simhash.key(rect, uv.mip);
        if (sKey && (rect.state & Rect.ST_PAINTED) !== 0 && uv.lastHash === sKey && !(rect.css.diff & Rect.DF_RASTER)) {
          rect.state &= ~Rect.ST_REQUEUE;
          continue;
        }

        if (uv.sharedKey && uv.sharedKey !== sKey) {
          let canReuseSlot = false;
          const prev = atlas.shared.get(uv.sharedKey);
          if (prev) {
            const idxInPrev = prev.rects.indexOf(rect);
            if (idxInPrev !== -1) prev.rects.splice(idxInPrev, 1);
            if (--prev.refs <= 0) {
              atlas.shared.delete(uv.sharedKey);
              canReuseSlot = true;
            }
          } else {
            canReuseSlot = true;
          }

          uv.sharedKey = "";
          if (!canReuseSlot) {
            uv.mip = uv.baseMip || uv.mip;
            uv.w = 0;
          }
        }
        if (sKey && uv.w === 0) {
          const hit = atlas.shared.get(sKey);
          if (hit) {
            hit.refs++;
            hit.rects.push(rect);
            Object.assign(uv, hit.uv);
            uv.sharedKey = sKey;
            uv.lastHash = sKey;
            rect.state |= Rect.ST_CELL | (hit.ready ? Rect.ST_PAINTED : 0);
            if (hit.ready) batchDecoded++;
            continue;
          }
        }

        let sharedEntry = null;
        if (uv.w === 0) {
          const targetMip = uv.baseMip || uv.mip;
          let allocMip = targetMip;
          let mm = atlas.uv[allocMip];
          const wTarget = Number(allocMip);
          const cellsMipMax = Math.floor(mm.span / wTarget) * Math.floor(atlas.cells / wTarget);
          let w = wTarget;
          let idxUVW = mm.idx;

          if (allocMip === "+2.00" && cellsMipMax <= mm.idx) {
            allocMip = "+1.00";
            mm = atlas.uv[allocMip];
            w = 1;
            idxUVW = mm.idx;
          }

          const freeSlot = mm.free?.pop();
          if (freeSlot) {
            Object.assign(uv, freeSlot);
          } else {
            const cols = Math.floor(mm.span / w);
            const yCheck = cols > 0 ? Math.floor(idxUVW / cols) * mm.map : atlas.size + 1;
            if (yCheck + mm.map > atlas.size) {
              for (let k = c; k < totalBatch; k++) drain.queue.add(candidates[k].rect.idx);
              if (!grade.mmFull(true)) {
                atlas.uv[allocMip].span += Math.max(1, Math.ceil(w));
                atlas.cells = Object.values(atlas.uv).reduce((sum, u) => sum + u.span, 0);
                for (const key in atlas.uv) {
                  atlas.uv[key].idx = 0;
                  if (atlas.uv[key].free) atlas.uv[key].free.length = 0;
                }
                for (const r of grade.rects.values()) {
                  if (r.uv?.mip) {
                    r.uv.mip = r.uv.baseMip || r.uv.mip;
                    r.uv.w = 0;
                    r.state &= ~(Rect.ST_CELL | Rect.ST_PAINTED | Rect.ST_DIRTY);
                    r.frame = -1;
                  }
                }
                grade.resetAtlas();
              }
              Mod.step.sync(grade);
              break;
            }

            mm.idx++;
            const x = atlas.uv["+1.00"].map * mm.xColumn + (idxUVW % cols) * mm.map;
            const y = yCheck;
            uv.mip = allocMip;
            uv.w = w;
            uv.x = (0.5 + x) | 0;
            uv.y = (0.5 + y) | 0;
            uv.wX = (0.0001 + uv.x) / atlas.size;
            uv.wY = (0.0001 + uv.y + mm.map) / atlas.size;
          }

          if (sKey) {
            uv.sharedKey = sKey;
            sharedEntry = { uv: { mip: uv.mip, w: uv.w, x: uv.x, y: uv.y, wX: uv.wX, wY: uv.wY }, ready: false, refs: 1, rects: [rect] };
            atlas.shared.set(sKey, sharedEntry);
          }
        }

        rect.state |= Rect.ST_CELL | Rect.ST_DIRTY;
        pendingInBatch++;
        drain.active++;

        const gen = atlas.gen;
        uv.w = Number(uv.mip);
        const mm = atlas.uv[uv.mip];
        let done = false;
        const release = (painted = false) => {
          if (done) return;
          done = true;
          rect.state &= ~Rect.ST_DIRTY;
          const needsRequeue = (rect.state & Rect.ST_REQUEUE) !== 0 || rect.phase === 1 || rect.phase >= 3;
          if (needsRequeue) {
            rect.state |= Rect.ST_REQUEUE;
            rect.ux.o = Math.max(rect.ux.o, 1);
            drain.queue.add(rect.idx);
          }
          drain.active = Math.max(0, drain.active - 1);
          if (painted && gen === atlas.gen) {
            batchDecoded++;
            rect.state |= Rect.ST_PAINTED;
            rect.paintFrame = step.frame;
            const paintedHash = !needsRequeue ? Precept.simhash.key(rect, uv.mip) : "";
            if (paintedHash) uv.lastHash = paintedHash;
            if (sharedEntry) {
              sharedEntry.ready = true;
              for (const r of sharedEntry.rects) {
                r.state |= Rect.ST_PAINTED;
                if (paintedHash) r.uv.lastHash = paintedHash;
              }
            }
          } else if (sharedEntry && uv.sharedKey) {
            atlas.shared.delete(uv.sharedKey);
            uv.sharedKey = "";
          }
          if (--pendingInBatch <= 0) {
            if (grade.batch !== Props.batch) {
              grade.wait = false;
              return;
            }
            if (batchDecoded > 0) {
              const nodeAtlas = Assets.mat_shader.userData.nodeAtlas;
              if (nodeAtlas.value) nodeAtlas.value.needsUpdate = true;
              Mod.step.transforms(grade, step, false);
            }
            if (drain.queue.size > 0 && step.sync === 0) {
              let hasWork = false;
              for (const dIdx of drain.queue) {
                const dr = grade.rects.get(dIdx);
                if (dr && (!(dr.state & Rect.ST_PAINTED) || dr.state & Rect.ST_REQUEUE || dr.phase === 1 || dr.phase >= 3)) {
                  hasWork = true;
                  break;
                }
              }
              if (hasWork) {
                step.queue.clear();
                Mod.step.atlas(grade, { ...step, sync: 0 });
              }
            }
          }
        };

        let options = { style: {} };
        options.style.transform = options.style.animation = "";

        if (rect.css.flags & Rect.CSS_FLOW) {
          options.style.top = options.style.right = options.style.bottom = options.style.left = "initial";
        }

        if (!rect.el.clientWidth || !rect.el.clientHeight) {
          options.width = rect.bound.box.width;
          options.height = rect.bound.box.height;
        }

        if (!(rect.state & Rect.ST_COMPOSITE)) {
          options.filter = Clone.filterRoot;
          options.onClone = Clone.cloneRoot;
          options.stylePropertiesForNode = () => Clone.styleRoot;
        } else {
          Clone.lod(rect, options, totalBatch > 32 ? c / totalBatch : 0);
        }

        atlas.renderer
          .toSvg(rect.el, options)
          .then((clone) => {
            if (gen !== atlas.gen || rect.state & Rect.ST_REVOKED) return release(false);
            const image = new Image();
            image.addEventListener(
              "load",
              (e) => {
                if (gen === atlas.gen && !(rect.state & Rect.ST_REVOKED)) {
                  atlas.ctx.clearRect(uv.x, uv.y, mm.map, mm.map);
                  atlas.ctx.drawImage(e.target, uv.x, uv.y, mm.map, mm.map);
                  release(true);
                } else {
                  release(false);
                }
                e.target.removeAttribute("src");
                e.target.remove();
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
      const { frame, queue, sync, reflow } = step;
      const { instanced, swatch } = atlas;

      //
      // Proceed with internal updates (meshes, raycast) before render
      // NOTE: sync===0 is call from mod.add (versus reflow:pointer)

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
        return rect.frame < 0 || queue.has(rect.idx) || ((rect.css.diff !== 0 || rect.ux.o) && !TTime.st.fuse.flush);
      }

      let count = 0;
      let hasCSS3D;

      for (const [idx, rect] of rects) {
        if (!rect || rect.state & Rect.ST_REVOKED || !rect.major) continue;

        const isAtlas = rect.major === "atlas";
        //TTime.st.pingpong?
        if (paint && !isAtlas) continue;

        let rate = bprop(rect); //|| rect.minor === "wire";
        const inPolar = (rect.state & Rect.ST_FOVEA) !== 0; // bleed+0.5 makes safe area
        rate &&= inPolar || (TTime.quality > 0.75 ? TTime.st.pingpong : !TTime.st.fuse.flush);

        if (!isAtlas) {
          //
          // Update major.other (loader, CSS3D, wire) mesh
          const scroll = rect.fix ? { x: 0, y: 0, fix: true } : false;
          const updated = rate && Mod.set.box(rect, { scroll: scroll, frame: frame });

          // Object3D loaded (rect.add>2, !detached, ?cached)
          if (rect.obj) {
            if (updated) Mod.set.use(rect.obj); // || rect.obj.animate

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
            if (Props.opt.bloom && rect.css.diff) {
              rect.obj.traverse((c) => {
                if (c.isMesh) {
                  const mats = [].concat(c.material).filter((m) => m && m !== Assets.mat_line && !m.userData?.cache);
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
            if (vis && keyframes?.gif && TTime.st.pingpong) {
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
              keyframes.oldTime = TTime.now || performance.now();
            }

            // TODO: update sdf color
            if (rect.obj.isSDF && TTime.st.pingpong) rect.obj.update();
          }
        } else {
          //
          // Update major.atlas (shader) instance
          const i = count++;
          let box;
          if (rate) {
            box = Mod.set.box(rect, { frame: frame, i: i });
            if (box && box !== Bloom.SKIP_XFORM) {
              instanced.setMatrixAt(i, box.matrix);
              toRange.mark(0, i);
            }
          }
          if (Props.opt.bloom) {
            const code = typeof rect.bloom === "object" ? rect.bloom.code : Bloom.NONE;
            const hex = Bloom.swatch(code);
            instanced.getColorAt(i, swatch.old);
            if (hex) {
              swatch.new.setStyle(hex);
            } else {
              swatch.new.setRGB(0.25, 0.25, 0.25);
            }
            if (!Utils.eq(swatch.old, { diff: swatch.new })) {
              instanced.setColorAt(i, swatch.new);
              toRange.mark(1, i);
            }
          }

          //
          // Primitive feature differ (backgroundColor)
          // TODO: ad-hoc flags (clipping scroll, linked:toolgroup, catmull metaballs)
          if (!Props.opt.bloom && inPolar && !(rect.state & Rect.ST_DIRTY) && (rate || rect.css.diff & (Rect.DF_TWEEN | Rect.DF_PHASE))) {
            // Instance color phase (pre/post)
            instanced.getColorAt(i, swatch.old);

            // parse string and branch
            const style = rect.css.style || rect.el.style;
            const bg = style.backgroundColor;
            const [r, g, b, a = 1] = bg.match(/[\d.]+/g) || [0, 255, 255, 1];
            if (!a || a > 0.125) {
              // color (no alpha channel)
              swatch.new.setRGB(r / 255, g / 255, b / 255);
            } else {
              // hidden: dom default, or user-specified
              swatch.new.setStyle("cyan");
            }

            // differ colors update
            if (!Utils.eq(swatch.old, { diff: swatch.new })) {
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
              if (inPolar) {
                if (rect.state & Rect.ST_PAINTED) {
                  x = uv.wX;
                  y = 1 - uv.wY;
                  z = uv.w;
                } else {
                  x = atlas.swatch.x;
                  y = 1 - atlas.swatch.y;
                }
              }
              // NOTE: count2++ here (not atlas.size) to reduce count of instance geometry
              // ...a pain to raycast (by index), but limits geometry to viewport
            }

            // update material: if DOM manipulated, may bleed or overdraw
            const nx = x ?? vis;
            const ny = y ?? vis;
            const nz = z ?? 1;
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
      if (instanced.count !== count || !TTime.st.fuse.flush) {
        instanced.count = count;
        instanced.computeBoundingBox();
        instanced.computeBoundingSphere();
      }
      toRange.commit(instanced, atlas.uvOffset);

      if (!paint) {
        grade.hasCSS3D = hasCSS3D;
        // transforms done (not atlas queue breakpoint)
        const { events } = UX.raycast;
        events.atlas = targetsAtlas;
        events.other = targetsOther;
      }

      // rAF frame loop (gated, decoupled, no await)
      const gate = paint ? false : Boolean(sync || reflow || TTime.st.subsub);
      UX.render(gate);
    },
  },
};

/**
 * Structure maps DOM:THREE state, per precept
 */
class Grade {
  static makeUV(cells = 10, swatchSpan = 0, tiers = ["+0.00", "+0.25", "+0.50", "+1.00", "+2.00"]) {
    const budget = Math.max(1, cells - swatchSpan);
    const base = tiers.includes("+1.00") ? "+1.00" : tiers.findLast((t) => +t > 0);

    // 0 -> 0, linear rise to peak (1.0) at 0.50, sharp falloff above 0.50
    const weights = tiers.map((k) => {
      const mip = +k;
      if (mip <= 0) return 0;
      return mip <= 0.5 ? mip / 0.5 : (0.5 / mip) ** 1.5;
    });
    const wSum = weights.reduce((a, b) => a + b, 0) || 1;

    const uv = {};
    let used = 0;
    tiers.forEach((k, i) => {
      const mip = +k;
      let span = 0;
      if (mip > 0 && k !== base) {
        const raw = (weights[i] / wSum) * budget;
        const step = mip > 1 ? Math.ceil(mip) : 1; // +2.00 -> multiples of 2, +4.00 -> multiples of 4
        span = Math.max(step, Math.round(raw / step) * step);
      }
      used += span;
      uv[k] = { idx: 0, span, area: mip > 0 ? Math.round(1024 * (mip * 4) ** 2.5) : 0, free: [] };
    });

    if (base) uv[base].span = Math.max(1, budget - used);
    return uv;
  }

  /**
   * @param {Object} opts lambda access
   */
  constructor(opts) {
    this.depth = opts.depth;
    this.group.name = opts.selector || Date.now();

    const atlas = this.atlas;
    atlas.uv = Grade.makeUV(opts.cells || atlas.cells, opts.swatchSpan ?? 0);
    atlas.cells = Object.values(atlas.uv).reduce((sum, u) => sum + u.span, 0) + (opts.swatchSpan ?? 0);

    atlas.canvas = document.createElement("canvas");
    atlas.canvas.width = atlas.canvas.height = atlas.size;
    atlas.ctx = atlas.canvas.getContext("2d", { willReadFrequently: true, alpha: true, desynchronized: true });
    atlas.ctx.imageSmoothingEnabled = false;
  }

  atlas = {
    avg: { average: 0, count: 0 },
    canvas: {},
    cells: 8, // 8x8 gives larger base cells (64px at 512)
    ctx: {},
    gen: 0,
    renderer: {},
    instanced: {},
    size: 512,
    swatch: { alpha: "rgba( 0, 128, 128, 0.125 )", new: new THREE.Color(), old: new THREE.Color(), x: 0.6, y: 1.0 },
    uv: {},
    uvOffset: {},
    shared: new Map(),
  };

  frame = 0;
  batch = ++Props.batch; // UID
  capture = {}; // pseudo:hover
  depth = 0; // root z, per precept
  el = {}; // root element
  elsMax = 0; // all data-idx
  elsMin = 0; // viewed rects
  group = new THREE.Group(); // isolate
  inPolar = Props.opt.inPolar; // view threshold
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

    const seen = new Set();
    for (const idx of major.atlas.values()) {
      const rect = rects.get(idx);
      const mip = rect?.uv?.mip;
      if (!mip || !(mip in demand)) continue;
      const sKey = Precept.simhash.key(rect, mip);
      if (sKey) {
        if (seen.has(sKey)) continue;
        seen.add(sKey);
      }
      demand[mip]++;
    }

    // 3. Check per-tier saturation and bump saturated spans
    if (demand["+2.00"] > cap["+2.00"]) demand["+1.00"] += demand["+2.00"] - cap["+2.00"];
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
        for (const key in atlas.uv) atlas.uv[key].idx = 0;

        for (const rect of rects.values()) {
          if (rect.uv?.mip) {
            rect.uv.mip = rect.uv.baseMip || rect.uv.mip;
            rect.uv.w = 0;
            rect.uv.lastHash = "";
            rect.state &= ~(Rect.ST_CELL | Rect.ST_PAINTED | Rect.ST_DIRTY);
            rect.frame = -1;
          }
        }

        this.resetAtlas();
      }

      return true;
    }

    return false;
  };

  resetAtlas = (atlas = this.atlas, nodeShader = Assets.mat_shader) => {
    atlas.gen++;
    atlas.shared.clear();
    const cellMip = atlas.size / atlas.cells;

    let xColumn = 0;
    for (const [mip, uv] of Object.entries(atlas.uv)) {
      uv.map = Math.floor(mip * cellMip);
      if (uv.free) uv.free.length = 0;
      if (uv.span <= 0 || mip <= 0) continue;
      uv.xColumn = xColumn;
      xColumn += uv.span;
    }

    // Clear old layout and redraw swatch key
    atlas.ctx.clearRect(0, 0, atlas.size, atlas.size);
    atlas.swatch.x = 0.6;
    atlas.ctx.fillStyle = atlas.swatch.alpha;
    atlas.ctx.fillRect(atlas.size * atlas.swatch.x, atlas.size * atlas.swatch.y - cellMip, cellMip, cellMip);

    // Sync TSL uniform if shader is already bound
    if (nodeShader) {
      nodeShader.userData.nodeCells.value = atlas.cells;
      nodeShader.userData.nodeSizes.value = atlas.size;
    }
  };
}

/**
 * Records state type of graded element
 */
/**
 * Records state type of graded element
 */
class Rect {
  // Lifecycle & Domain (rect.state)
  static ST_KEYED = 1 << 0;
  static ST_CELL = 1 << 1;
  static ST_PAINTED = 1 << 2;
  static ST_DIRTY = 1 << 3;
  static ST_REVOKED = 1 << 4;
  static ST_REQUEUE = 1 << 5;
  static ST_COMPOSITE = 1 << 6; // poster | native (subtree raster)
  static ST_FOVEA = 1 << 7; // inPolar + 0.5 >= grade.inPolar

  // Memoized CSS Traits (rect.css.flags) — Low nibble: paint/flow | High nibble: transform
  static CSS_STYLED = 1 << 0;
  static CSS_FLOW = 1 << 1;
  static CSS_TRANS = 1 << 2;
  static CSS_ANIM = 1 << 3;
  static CSS_XFORM_2D = 1 << 4;
  static CSS_XFORM_3D = 1 << 5;
  static CSS_ROTATE = 1 << 6;
  static CSS_SCALE = 1 << 7;

  // Frame Pre/Post Deltas (rect.css.diff) — Low nibble: raster | High nibble: geometry/xform
  // Frame Pre/Post Deltas (rect.css.diff) — Byte-aligned lanes with reserved spare bits
  // Byte 0 (0x0000FF): Raster Domain (bits 4..7 reserved)
  static DF_HTML = 1 << 0;
  static DF_TWEEN = 1 << 1;
  static DF_PHASE = 1 << 2;
  static DF_SIZE = 1 << 3;

  // Byte 1 (0x00FF00): Transform Domain (bits 12..15 reserved)
  static DF_SCROLL = 1 << 8;
  static DF_TRANSLATE = 1 << 9;
  static DF_ROTATE = 1 << 10;
  static DF_SCALE = 1 << 11;

  // Byte 2 (0xFF0000): Taxonomy / History Domain (bits 21..23 reserved)
  static DF_CANONICAL_MIX = 1 << 16;
  static DF_MATURE = 1 << 17;
  static DF_CYCLIC = 1 << 18;
  static DF_PURE_SCROLL = 1 << 19;
  static DF_BOX90 = 1 << 20;
  static DF_CADENCE = 1 << 21;

  // Domain Compound Masks
  static DF_RASTER = 0x0000ff;
  static DF_XFORM = 0x00ff00 | Rect.DF_SIZE;
  static DF_TAX = 0xff0000;

  static makeUV(mip = "") {
    return { mip, baseMip: mip, w: 0, x: 0, y: 0, wX: 0, wY: 0, sharedKey: "", lastHash: "" };
  }

  state = 0;

  add = -1;
  bloom = Bloom.make();
  bound = {};
  css = { flags: 0, diff: 0, matrix: 0, rotation: { x: 0, y: 0, z: 0 }, scale: 1, style: { none: true }, simhash: false };
  diffs = { bound: {}, simhash: false };

  el = null;
  fix = false;
  frame = -1;
  idx = "";
  inPolar = 3;
  lod = 0;
  major = "";
  minor = "";
  obj = null;
  paintFrame = 0;
  phase = 0; // 0: idle, 1: enter, 2: active, 3: exit
  prevBound = null;
  unset = false;

  uv = Rect.makeUV();
  ux = { i: 0, o: 0 };
  z = 0;

  constructor(node, opts = {}) {
    this.el = node;
    for (const k in opts) this[k] = opts[k];
  }

  /**
   * Atlas eligibility & priority tier (-1: skip, 0: phase/unpainted, 1: requeued core, 2: core, 3: bleed/structural)
   */
  bprop(grade = Props.grade) {
    if (!this.uv?.mip) return -1;

    const st = this.state;
    const isRequeue = (st & Rect.ST_REQUEUE) !== 0;
    const isPhase = this.phase === 1 || this.phase >= 3 || (this.css.diff & Rect.DF_PHASE) !== 0;
    const hasAnimTick = (st & Rect.ST_FOVEA) !== 0 && (this.css.flags & Rect.CSS_ANIM) !== 0 && TTime.st.pingpong;
    const hasRaster = (this.css.diff & Rect.DF_RASTER) !== 0 || hasAnimTick;
    const hasDelta = isRequeue || hasRaster || isPhase;

    if (st & Rect.ST_DIRTY) {
      if (hasDelta) this.state |= Rect.ST_REQUEUE;
      return -1;
    }

    const fuseOpen = !TTime.st.fuse.flush;
    const isUnpainted = !(st & Rect.ST_PAINTED);
    let fuseDrift = false;
    if (!isUnpainted && fuseOpen && !hasDelta && st & Rect.ST_FOVEA) {
      const curHash = Precept.simhash.key(this, this.uv.mip);
      fuseDrift = Boolean(curHash && curHash !== this.uv.lastHash);
    }
    if (!isUnpainted && (!(st & Rect.ST_FOVEA) || (!hasDelta && !fuseDrift))) return -1;

    const isComposite = (st & Rect.ST_COMPOSITE) !== 0;
    if (!isUnpainted && isComposite && Taxonomy.is(this, "idle") && Taxonomy.is(this, "locked", { domain: "raster" }) && !Taxonomy.band(this, "raster").dense && !fuseOpen) return -1;

    const inCore = Taxonomy.is(this, "visible");

    if (!isUnpainted && !isComposite && !isPhase && !isRequeue && !fuseOpen) return -1;
    if (!isUnpainted && !isPhase && !(inCore && (TTime.st.pingpong || isRequeue)) && !fuseOpen) return -1;

    // 0: viewport phase/unpainted, 1: requeued core, 2: composite core / peripheral unpainted, 3: bleed/structural
    if (isPhase || (isUnpainted && inCore)) return 0;
    if (isComposite && inCore) return isRequeue ? 1 : 2;
    if (isUnpainted) return 2;
    return 3;
  }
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
  static imagePlaceholder = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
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
  static styleRoot = ["background", "background-color", "background-image", "background-position", "background-repeat", "background-size", "border", "border-radius", "box-shadow", "box-sizing", "content", "display", "height", "opacity", "overflow", "width"];
  // style Stage 0-3
  // Draft CSS: full styleNode minus expensive raster/blend passes
  static styleDraft = Clone.styleNode.filter((p) => !["filter", "text-shadow", "mix-blend-mode"].includes(p));
  static styleEconomy = ["background-color", "border", "border-radius", "box-sizing", "color", "display", "float", "height", "margin", "opacity", "padding", "position", "width"];

  // filter node subtree (like Precept[allow|block])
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
    const { grade } = Props;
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
    const mip = rect.uv?.w || Number(rect.uv?.mip) || 0.5;
    const mipScale = mip >= 0.5 ? 1 + (mip - 0.5) * 0.8 : 0.45 + mip * 1.1; // 0.25->0.725, 0.50->1.0, 1.0->1.4, 2.0->2.2
    const budget = Math.round((24 * mipScale) / (1 + tier * 0.85)); // Stage 0: ~17–53 | Stage 1: ~9–29

    // Measure semantic depth from root (skipping inert non-semantic wrappers)
    let depth = 0;
    let cur = el;
    while (cur && !cur.isSameNode(root) && depth < 16) {
      if (cur.matches(Precept.allow) || cur.hasAttribute("data-idx")) depth++;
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
    const { fov, opt } = Props;
    const mip = Number(rect.uv?.mip) || 0.5;
    const prevLod = rect.lod ?? -1;

    const rBand = Taxonomy.band(rect, "raster");
    const thrash = rBand.e >= 6 && rBand.trend >= 0 ? 0.35 : rBand.trend === -1 ? -0.2 : 0;
    const resistance = mip >= 0.5 ? 0.65 + (mip - 0.5) * 0.75 : 0.45 + mip * 1.2;
    const peripheral = rect.inPolar < 4 ? (4 - rect.inPolar) * 0.45 : 0;
    //const pressure = Math.max(0, 1 - fov.dpr) * 0.55 + (1 - TTime.quality) * 0.55 + batchLoad * 0.35 + peripheral;
    const pressure = Math.max(0, 1 - fov.dpr) * 0.55 + (1 - TTime.quality) * 0.55 + batchLoad * 0.35 + peripheral + thrash;

    let stage = 0;
    //if (TTime.quality <= 0.25 || fov.dpr <= 0.25) {
    if (fov.dpr <= 0.25 || (TTime.quality <= 0.2 && rect.state & Rect.ST_PAINTED)) {
      stage = 2;
      options.filter = (n) => n === rect.el;
      options.stylePropertiesForNode = () => Clone.styleEconomy;
      options.onClone = ({ root }) => Clone.economyClone(root, rect);
    } else if (pressure >= resistance || TTime.quality < 0.5) {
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
      console.debug(`[Clone.lod] idx=${rect.idx} stage=${prevLod}->${stage} (q=${TTime.quality}, dpr=${fov.dpr.toFixed(2)}, mip=${mip})`);
    }
    return stage;
  }

  static economyClone = (root, rect) => {
    const st = rect.css?.style && !rect.css.style.none ? rect.css.style : root.style;
    const bg = st.backgroundColor;
    const hasBg = bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent";
    const tone = !(rect.state & Rect.ST_COMPOSITE) || rect.css.diff & Rect.DF_TWEEN || hasBg ? (hasBg ? bg : st.borderColor) : st.color;
    const stroke = tone && tone !== "rgba(0, 0, 0, 0)" ? tone : "rgba(128, 128, 128, 0.65)";

    if (root.tagName === "IMG") root.src = Clone.imagePlaceholder;
    if (root.tagName === "CANVAS") root.style.opacity = "0.15";
    if (root.tagName === "VIDEO") root.removeAttribute("src");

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

  static maskText = (str) => str.replace(/\S/g, (ch) => (/[A-Z0-9bdfhklt]/.test(ch) ? "\u2584" : "\u2582"));
  static ghostClone = ({ root }) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue.trim()) node.nodeValue = Clone.maskText(node.nodeValue);
    }
    // quirky attribute
    const fields = root.matches?.("input, textarea") ? [root] : root.querySelectorAll("input, textarea");
    fields.forEach((el) => {
      if (el.placeholder) el.placeholder = Clone.maskText(el.placeholder);
      if (el.value) el.value = Clone.maskText(el.value);
    });
  };
}

/**
 * Quality Timer
 */
class TTime {
  static #TEX_FLOOR_MS = 1000 / 60;
  static MAX_FUSE_MS = 30_000;

  static #budgetMs = TTime.#TEX_FLOOR_MS;
  static #delayMs = 500;
  static #lastGateMs = 0;
  static #lastTexMs = 0;
  static #workStartMs = 0;
  static #lastWorkMs = 0;

  static now = 0;
  static quality = 1;
  static slow = false;
  static st = Object.seal({
    gate: false,
    subsub: false,
    pingpong: false,
    fuse: { flush: 0 },
  });

  static {
    Object.seal(this);
  }

  static get delay() {
    return TTime.#delayMs;
  }

  static set delay(val) {
    TTime.#delayMs = !val || val <= 0 ? 0 : val < 1 ? val * 1000 : val;
    TTime.#budgetMs = TTime.#delayMs > 0 ? Math.min(Math.max(TTime.#delayMs, 1000 / 480), 1000) : TTime.#TEX_FLOOR_MS;
  }

  static tick(now = performance.now(), advance = true) {
    const floor = TTime.#TEX_FLOOR_MS;
    if (advance) TTime.#workStartMs = now;

    const elapsedMs = now - TTime.#lastGateMs;
    const sinceTexMs = now - TTime.#lastTexMs;

    const gate = TTime.#budgetMs <= floor ? true : elapsedMs >= TTime.#budgetMs * 0.9;
    const ratio = TTime.#lastWorkMs > 0 ? floor / TTime.#lastWorkMs : 1;
    const quality = Math.max(0.125, Math.min(1, +ratio.toFixed(3)));

    const subsub = !gate && quality >= 0.4 && TTime.#lastWorkMs < floor;
    //const pingpong = gate && sinceTexMs >= floor * 0.5;
    const texIntervalMs = Math.max(floor * 2, (floor * 2) / Math.max(0.25, TTime.quality));
    const pingpong = gate && sinceTexMs >= texIntervalMs;

    if (advance && gate) {
      TTime.#lastGateMs = now;
      TTime.due("flush", 250 / TTime.quality, { now });
      if (pingpong) TTime.#lastTexMs = now;

      const rects = Props.grade?.rects;
      for (const key in TTime.st.fuse) {
        if (key !== "flush" && (!rects?.has(key) || (TTime.st.fuse[key]?.length && now >= TTime.st.fuse[key][0].at))) {
          TTime.due(key, 0, { now });
        }
      }
    }

    TTime.now = now;
    TTime.quality = quality;
    TTime.st.gate = gate;
    TTime.st.subsub = subsub;
    TTime.st.pingpong = pingpong;
    return gate;
  }

  static reset() {
    TTime.#lastGateMs = TTime.#lastTexMs = TTime.#lastWorkMs = TTime.#workStartMs = 0;
    for (const k in TTime.st.fuse) {
      if (k === "flush") TTime.st.fuse.flush = 0;
      else delete TTime.st.fuse[k];
    }
  }

  static due(key = "flush", spanMs = 1000, opts = {}) {
    const now = opts.now ?? performance.now();

    if (Array.isArray(spanMs)) {
      for (let i = 0; i < spanMs.length; i++) TTime.due(key, spanMs[i], opts);
      return false;
    }

    if (opts.steps?.length) {
      if (spanMs <= 0) {
        const rect = opts.rect || Props.grade?.rects.get(key);
        const tweenMs = rect ? Utils.diffs("tween", { rect, ms: true }) : 0;
        const xBand = rect && (!opts.band || opts.band === "xform") ? Taxonomy.band(rect, "xform", { oob: true }) : null;
        const rBand = rect && (!opts.band || opts.band === "raster") ? Taxonomy.band(rect, "raster", { oob: true }) : null;
        const xMs = xBand ? xBand.nextMs || xBand.spanMs : 0;
        const rMs = rBand ? rBand.nextMs || rBand.spanMs : 0;
        spanMs = tweenMs || (xMs && rMs ? Math.min(xMs, rMs) : xMs || rMs) || TTime.delay;
      }
      if (spanMs <= 0) return false;
      const fuseRemain = TTime.st.fuse.flush > now ? TTime.st.fuse.flush - now : spanMs;
      const cap = Math.min(spanMs, fuseRemain);
      const stepOpts = { ...opts, steps: null, now };
      for (let i = 0; i < opts.steps.length; i++) TTime.due(key, cap * opts.steps[i], stepOpts);
      return false;
    }

    if (key === "flush") {
      const deadline = TTime.st.fuse.flush;
      if (!deadline) {
        TTime.st.fuse.flush = now + spanMs;
        return false;
      }
      if (now >= deadline) {
        TTime.st.fuse.flush = 0;
        return true;
      }
      return false;
    }

    let list = TTime.st.fuse[key];

    if (spanMs > 0) {
      const cap = opts.maxMs ?? TTime.MAX_FUSE_MS;
      const at = now + Math.min(spanMs, cap);
      const bucket = Math.max(16, TTime.#delayMs * 0.5);
      if (!list) list = TTime.st.fuse[key] = [];

      const slot = list.find((s) => Math.abs(s.at - at) <= bucket);
      if (slot) {
        slot.hits++;
        if (opts.flush) slot.flush = true;
        if (opts.fn) (slot.fns ||= new Set()).add(opts.fn);
      } else {
        list.push({
          at,
          flush: Boolean(opts.flush),
          fns: opts.fn ? new Set([opts.fn]) : null,
          hits: 1,
        });
        if (list.length > 1) list.sort((a, b) => a.at - b.at);
      }
      if (opts.flush && spanMs < TTime.#delayMs && !UX.timers.reflow.length) {
        UX.reflow({ type: "fuse" });
      }
      return false;
    }

    if (!list?.length) return false;

    let shouldFlush = false;
    const graceMs = Math.max(TTime.#delayMs * 2, TTime.#TEX_FLOOR_MS * 4);

    while (list.length && now >= list[0].at) {
      const slot = list.shift();
      if (slot.flush) shouldFlush = true;

      if (slot.fns?.size) {
        const lateMs = Math.max(0, now - slot.at);
        const status = lateMs > graceMs ? "expired" : slot.hits > 1 ? "lowres" : "complete";
        const payload = { key, status, ms: lateMs };
        for (const fn of slot.fns) fn(payload);
        slot.fns.clear();
      }
    }

    if (!list.length) delete TTime.st.fuse[key];
    return shouldFlush;
  }

  static commit() {
    if (TTime.#workStartMs > 0) {
      const sample = performance.now() - TTime.#workStartMs;
      TTime.#lastWorkMs = TTime.#lastWorkMs > 0 ? TTime.#lastWorkMs * 0.25 + sample * 0.75 : sample;
      TTime.#workStartMs = 0;
    }
  }

  static sliceBudget() {
    return TTime.quality < 0.5 ? 6 : 12;
  }
}

const Taxonomy = Object.freeze({
  SUB_UNIT,
  PURE: Symbol("taxonomy.pure"),
  history: new WeakMap(),

  hist(rect) {
    let h = Taxonomy.history.get(rect);
    if (!h) {
      h = {
        prevTax: 0,
        // Packed byte per slot: [bit7: 0x80 AdvanceCandidate | bit6: 0x40 SentinelGuard | bits5..3: 0x38 LearnRate(0..7) | bits2..0: 0x07 Energy(0..7)]
        xform: new Uint8Array(16),
        shiftX: 6,
        lastX: 0,
        atlas: new Uint8Array(16),
        shiftR: 7,
        lastR: 0,
      };
      Taxonomy.history.set(rect, h);
    }
    return h;
  },

  /**
   * Targeted, early-out predicate surface
   * @param {Rect} rect
   * @param {String} query "moved" | "scroll" | "box90" | "phase" | "canonical" | "cadence"
   * @param {Object|Symbol} opts Taxonomy.PURE or { pure?: Boolean|Symbol, cur?: Object, prev?: Object }
   */
  is(rect, query, opts = {}) {
    if (!rect) return false;
    const isPure = opts === Taxonomy.PURE || opts.pure === Taxonomy.PURE || opts.pure === true;

    switch (query) {
      case "moved": {
        const cur = opts.cur || rect.bound;
        const prev = opts.prev || rect.diffs?.bound;
        if (!cur || !prev) return Boolean(cur);
        const tol = isPure ? 0 : SUB_UNIT;
        const prevCx = (prev.left ?? 0) + (prev.width ?? 0) * 0.5;
        const prevCy = (prev.top ?? 0) + (prev.height ?? 0) * 0.5;
        const curCx = (cur.left ?? 0) + (cur.width ?? 0) * 0.5;
        const curCy = (cur.top ?? 0) + (cur.height ?? 0) * 0.5;
        return Math.abs(curCx - prevCx) > tol || Math.abs(curCy - prevCy) > tol || Math.abs((cur.box?.width ?? cur.width ?? 0) - (prev.box?.width ?? prev.width ?? 0)) > tol || Math.abs((cur.box?.height ?? cur.height ?? 0) - (prev.box?.height ?? prev.height ?? 0)) > tol;
      }
      case "scroll": {
        const d = rect.css.diff;
        if (!(d & Rect.DF_SCROLL)) return false;
        return isPure ? !(d & (Rect.DF_RASTER | Rect.DF_ROTATE | Rect.DF_SCALE)) : true;
      }
      case "box90": {
        if (!(rect.css.flags & Rect.CSS_ROTATE)) return false;
        const rz = rect.css.rotation.z || 0;
        const rem = Math.abs(rz % (Math.PI * 0.5));
        return rem < 1e-3 || Math.abs(rem - Math.PI * 0.5) < 1e-3;
      }
      case "phase": {
        return rect.phase === 1 || rect.phase === 3 || (rect.css.diff & Rect.DF_PHASE) !== 0;
      }
      case "canonical": {
        return !isPure && (rect.state & Rect.ST_PAINTED) !== 0 && !(rect.css.flags & (Rect.CSS_TRANS | Rect.CSS_ANIM)) && Boolean(TTime.st.fuse.flush) && Taxonomy.is(rect, "idle");
      }
      // Inside Taxonomy.is(rect, query, opts):
      case "cadence": {
        const h = Taxonomy.history.get(rect);
        if (!h || !(rect.state & Rect.ST_FOVEA)) return false;
        const now = TTime.now || performance.now();
        const check = (ring, shift) => {
          const biased = now + (1 << (shift - 3)); // +1/8 slot forward skew ("never early, always a little late")
          const slot = (biased >> shift) & 15;
          const prev = (slot + 15) & 15;
          return (ring[slot] & 0x07) >= 4 || (ring[prev] & 0x07) >= 4;
        };
        if (opts.domain === "xform") return check(h.xform, h.shiftX);
        if (opts.domain === "raster") return check(h.atlas, h.shiftR);
        return check(h.xform, h.shiftX) || check(h.atlas, h.shiftR);
      }
      case "visible": {
        return rect.inPolar >= Math.max(4, Props.grade?.inPolar ?? 4);
      }
      case "idle": {
        return rect.frame >= 0 && rect.phase === 0 && !rect.css.simhash && !rect.diffs?.simhash && !(rect.css.diff & (Rect.DF_RASTER | Rect.DF_XFORM));
      }
      case "locked": {
        if (opts.domain) return Taxonomy.band(rect, opts.domain).sentinels >= 2;
        return (rect.css.diff & Rect.DF_MATURE) !== 0 || Taxonomy.band(rect, "xform").sentinels >= 2 || Taxonomy.band(rect, "raster").sentinels >= 2;
      }

      default:
        return false;
    }
  },

  /**
   * Unpack 4-layer byte at current wall-clock slice (-1: out-of-viewport, 0..255 raw, sentinel/candidate flags)
   */
  band(rect, domain = "xform", opts = {}) {
    if (!rect || (!(rect.state & Rect.ST_FOVEA) && !opts.oob)) {
      return { raw: -1, w: -1, e: 0, lr: 0, dense: false, sentinel: false, candidate: false, sentinels: 0, grad: -1, nextMs: 0, spanMs: 0, trend: 0, mask: 0 };
    }
    const h = Taxonomy.history.get(rect);
    if (!h) {
      return { raw: 0, w: 64, e: 4, lr: 3, dense: false, sentinel: false, candidate: false, sentinels: 0, grad: 0.5, nextMs: 0, spanMs: 0, trend: 0, mask: 0 };
    }

    const isRaster = domain === "raster";
    const ring = isRaster ? h.atlas : h.xform;
    const shift = isRaster ? h.shiftR : h.shiftX;
    const now = TTime.now || performance.now();
    const biased = now + (1 << (shift - 3));
    const slot = (biased >> shift) & 15;
    const raw = ring[slot];
    const e = raw & 0x07;
    const lr = ((raw >> 3) & 0x03) + 1;
    const dense = (raw & 0x20) !== 0;
    const sentinel = (raw & 0x40) !== 0;
    const candidate = (raw & 0x80) !== 0;

    // Parabolic backward history (1st & 2nd discrete energy derivatives)
    const e1 = ring[(slot + 15) & 15] & 0x07;
    const e2 = ring[(slot + 14) & 15] & 0x07;
    const slope = e - e1;
    const accel = slope - (e1 - e2);
    const trend = slope > 0 && accel > 0 ? 1 : slope < 0 && accel <= 0 ? -1 : 0;

    let sentinels = 0;
    let nextMs = 0;
    let trail = 0;
    let trailOpen = true;
    const horizon = opts.horizon ?? Math.max(4, Math.min(12, 512 >> shift));
    const slotMs = 1 << shift;
    for (let off = 0; off < 16; off++) {
      const fwd = ring[(slot + off) & 15];
      if (off < horizon) {
        if (trailOpen && (fwd & 0x07) > 0) trail++;
        else trailOpen = false;
      }
      if (fwd & 0x40) {
        sentinels++;
        if (!nextMs && off > 0 && off < horizon && e <= 2 && (fwd & 0x07) >= 4) nextMs = off * slotMs;
      }
    }

    // Dyadic equalizer look-ahead (+1, +2, +4, +8) for sparse high-shift sentinels
    if (!nextMs && e <= 2) {
      for (let d = 1; d <= 8; d <<= 1) {
        const fwd = ring[(slot + d) & 15];
        if (fwd & 0x40 && (fwd & 0x07) >= 4) {
          nextMs = d * slotMs;
          break;
        }
      }
    }

    // 4th-order cohort pooling: borrow consensus nextMs when warming up (<2 sentinels) and similarity >= 0.5
    if (!nextMs && sentinels < 2 && Props.grade?.pool) {
      const mask = Taxonomy.quantize(ring);
      const entry = Mod.set.css.scratch?.cache.get(rect);
      const pKey = entry?.parentEl?.dataset?.idx || "root";
      const area = (rect.bound?.box?.width || 0) * (rect.bound?.box?.height || 0);
      const poolKey = `${domain}:${pKey}:${Math.clz32(Math.max(1, area | 0))}`;
      const cohort = Props.grade.pool.get(poolKey);
      if (cohort && cohort.count >= 2 && cohort.nextMs > 0 && Taxonomy.similarity(mask, cohort.mask) >= 0.5) {
        nextMs = cohort.nextMs;
        Props.grade.poolHits = (Props.grade.poolHits || 0) + 1;
      }
    }

    const spanMs = trail > 0 && trail < horizon ? trail * slotMs : 0;
    const w = e * 18 + (sentinel ? 1 : 0);
    const grad = opts === Taxonomy.PURE || opts.pure === Taxonomy.PURE ? raw / 255 : +(e / 7).toFixed(3);
    return { raw, w, e, lr, dense, sentinel, candidate, sentinels, grad, nextMs, spanMs, trend };
  },

  /**
   * Domain synthesis surface ("phase" | "css" | "xform") with cross-frame history & 8-slot cc cadence
   */
  role(rect, domain, ctx = {}) {
    if (!rect) return 0;

    if (domain === "phase") {
      const { inCapture, canAtlas, fuseDue } = ctx;
      if (inCapture) {
        if (rect.phase === 0 || rect.phase >= 3) rect.phase = 1;
      } else if (rect.phase > 0 && rect.phase < 3) {
        rect.phase = 3;
        const tailMs = canAtlas ? Utils.diffs("tween", { rect, ms: true }) : 0;
        const remainMs = tailMs - TTime.delay * 0.5;
        if (remainMs > 0) {
          rect.phase = 4;

          TTime.due(rect.idx, remainMs, {
            flush: true,
            fn: ({ key }) => {
              const r = Props.grade?.rects.get(key);
              if (r && r.phase === 4) {
                r.phase = 3;
                r.ux.o++;
              }
            },
          });
        }
      } else if (!canAtlas && rect.phase >= 3) {
        rect.phase = 0;
        rect.state &= ~Rect.ST_REQUEUE;
      }
      return Boolean(fuseDue || rect.phase === 1 || rect.phase === 3);
    }

    if (domain === "xform") {
      let xTax = 0;
      if (Taxonomy.is(rect, "scroll", Taxonomy.PURE)) xTax |= Rect.DF_PURE_SCROLL;
      if (Taxonomy.is(rect, "box90")) xTax |= Rect.DF_BOX90;
      rect.css.diff = (rect.css.diff & ~(Rect.DF_PURE_SCROLL | Rect.DF_BOX90)) | xTax;
      return xTax;
    }

    // Inside Taxonomy.role(rect, domain, ctx):
    if (domain === "css") {
      if (!(rect.state & Rect.ST_FOVEA)) {
        rect.css.diff &= ~Rect.DF_TAX;
        return 0;
      }

      const xDiff = rect.css.diff & Rect.DF_XFORM;
      const rDiff = rect.css.diff & Rect.DF_RASTER;
      const h = Taxonomy.history.get(rect);
      const now = TTime.now || performance.now();
      const dueKey = `cc_${rect.idx}`;

      if (!xDiff && !rDiff && !h) {
        const tax = Taxonomy.is(rect, "canonical") ? Rect.DF_CANONICAL_MIX : 0;
        rect.css.diff = (rect.css.diff & ~Rect.DF_TAX) | tax;
        return tax;
      }

      const hist = h || Taxonomy.hist(rect);
      let tax = xDiff || rDiff ? Taxonomy.role(rect, "xform") : 0;
      if (Taxonomy.is(rect, "canonical")) tax |= Rect.DF_CANONICAL_MIX;

      const area = (rect.bound?.box?.width || 0) * (rect.bound?.box?.height || 0);
      const gain = area > 16384 || (rect.css.diff & (Rect.DF_SIZE | Rect.DF_ROTATE | Rect.DF_TWEEN)) !== 0 ? 2 : 1;

      const stepGrad = (ring, shift, lastMs) => {
        const dt = lastMs > 0 ? now - lastMs : 16.67;
        if (dt < 3.333) return lastMs;
        const biased = now + (1 << (shift - 3));
        const slot = (biased >> shift) & 15;
        const prev = (slot + 15) & 15;
        const target = (ring[slot] & 0x07) === 0 && (ring[prev] & 0x07) >= 2 ? prev : slot;

        const raw = ring[target];
        let e = raw & 0x07;
        let lr = ((raw >> 3) & 0x03) + 1;
        const err = 7 - e;
        if (err <= 1) lr = Math.max(1, lr - 1);
        else if (err >= 5) lr = Math.min(4, lr + 1);

        e = Math.min(7, e + gain);
        const isContiguous = (ring[(target + 15) & 15] & 0x07) >= 2 || (ring[(target + 1) & 15] & 0x07) >= 2;
        const dense = e >= 2 || isContiguous ? 0x20 : raw & 0x20;
        const sentinel = e >= 4 && lr <= 2 ? 0x40 : raw & 0x40;
        const candidate = e >= 3 && err >= 2 ? 0x80 : raw & 0x80;
        ring[target] = candidate | sentinel | dense | ((lr - 1) << 3) | e;
        return now;
      };

      if (xDiff) hist.lastX = stepGrad(hist.xform, hist.shiftX, hist.lastX);
      if (rDiff) hist.lastR = stepGrad(hist.atlas, hist.shiftR, hist.lastR);

      // Coalesced wall-clock TTime.due sweep: promote Best Candidate (0x80) -> Sentinel Guard (0x40)
      if (!(dueKey in TTime.st.fuse)) {
        const winMs = 16 << Math.min(hist.shiftX, hist.shiftR);
        TTime.due(dueKey, winMs, {
          now,
          fn: () => {
            if (rect.state & Rect.ST_REVOKED) return;
            // Preserve learned sentinels & elastic shift while rect is outside fovea
            if (!(rect.state & Rect.ST_FOVEA)) return;
            const sweep = (ring, shift) => {
              let bestIdx = -1,
                bestScore = 0,
                sentinels = 0,
                active = 0;

              for (let i = 0; i < 16; i++) {
                const raw = ring[i];
                if (!raw) continue;
                let e = raw & 0x07;
                const lr = ((raw >> 3) & 0x03) + 1;
                let dense = raw & 0x20;
                let sentinel = raw & 0x40;
                const isCand = (raw & 0x80) !== 0;

                const score = (isCand ? 8 : 0) + e + lr;
                if (score > bestScore && e >= 3) {
                  bestScore = score;
                  bestIdx = i;
                }

                if (!isCand && e > 0) {
                  e = Math.max(0, e - (lr > 3 ? 2 : 1));
                }
                if (e === 0) {
                  ring[i] = 0;
                  continue;
                }
                if (e < 2) dense = 0;
                if (e >= 4 && lr <= 2) sentinel = 0x40;
                else if (e < 3) sentinel = 0;

                if (sentinel) sentinels++;
                active++;
                ring[i] = sentinel | dense | ((lr - 1) << 3) | e;
              }

              // Advance Best Candidate into Sentinel Guard & preserve top bit 0x80 on the winner
              if (bestIdx !== -1) {
                const winRaw = ring[bestIdx];
                const we = Math.min(7, (winRaw & 0x07) + 1);
                const wlr = Math.max(1, ((winRaw >> 3) & 0x03) + 1 - 1);
                ring[bestIdx] = 0x80 | 0x40 | (winRaw & 0x20) | ((wlr - 1) << 3) | we;
                sentinels++;
              }

              // Sliding-window elastic adjustment driven by Sentinel vs Active ratio
              if (active >= 11 && sentinels < 5 && shift > 5) shift--;
              else if (active > 0 && active <= 4 && shift < 10) shift++;
              return [shift, active];
            };

            const [sx, ax] = sweep(hist.xform, hist.shiftX);
            const [sr, ar] = sweep(hist.atlas, hist.shiftR);
            hist.shiftX = sx;
            hist.shiftR = sr;

            // Publish quantized 32-bit equalizer signature into 4th-order cohort pool
            const grade = Props.grade;
            if (grade && (ax > 0 || ar > 0)) {
              const pool = (grade.pool ||= new Map());
              const entry = Mod.set.css.scratch?.cache.get(rect);
              const pKey = entry?.parentEl?.dataset?.idx || "root";
              const areaBand = Math.clz32(Math.max(1, area | 0));
              for (const [dom, ring, sh, act] of [
                ["xform", hist.xform, sx, ax],
                ["raster", hist.atlas, sr, ar],
              ]) {
                if (!act) continue;
                const mask = Taxonomy.quantize(ring);
                const k = `${dom}:${pKey}:${areaBand}`;
                const cur = pool.get(k);
                const sMs = 1 << sh;
                if (!cur) pool.set(k, { mask, nextMs: sMs, count: 1 });
                else if (Taxonomy.similarity(cur.mask, mask) >= 0.5) {
                  cur.mask = (cur.mask | mask) >>> 0;
                  cur.nextMs = Math.min(cur.nextMs, sMs);
                  cur.count = Math.min(200, cur.count + 1);
                } else if (--cur.count <= 0) pool.set(k, { mask, nextMs: sMs, count: 1 });
              }
            }

            if ((ax > 0 || ar > 0) && (rect.state & Rect.ST_FOVEA) !== 0 && !Taxonomy.is(rect, "idle")) {
              Taxonomy.role(rect, "css");
            }
          },
        });
      }

      // Synthesize TAX flags from Sentinel Guards & Energy
      let sentinelCount = 0,
        activeSlots = 0;
      for (let i = 0; i < 16; i++) {
        const bx = hist.xform[i],
          br = hist.atlas[i];
        if (bx & 0x40 || br & 0x40) sentinelCount++;
        if ((bx & 0x07) >= 3 || (br & 0x07) >= 3) activeSlots++;
      }
      if (sentinelCount >= 2) tax |= Rect.DF_MATURE;
      if (activeSlots >= 2) {
        tax |= Rect.DF_CYCLIC;
        if (activeSlots <= 10) tax |= Rect.DF_CADENCE;
      }

      hist.prevTax = tax;
      rect.css.diff = (rect.css.diff & ~Rect.DF_TAX) | tax;
      return tax;
    }

    return 0;
  },

  /**
   * 32-bit GrabCut-style 4-state quantization of a 16-slot ring (2 bits/slot: 0=cold, 1=active, 2=dense/cand, 3=sentinel)
   */
  quantize(ring) {
    if (!ring) return 0;
    let mask = 0;
    for (let i = 0; i < 16; i++) {
      const raw = ring[i];
      const code = raw & 0x40 ? 3 : raw & 0xa0 ? 2 : (raw & 0x07) >= 2 ? 1 : 0;
      mask |= code << (i * 2);
    }
    return mask >>> 0;
  },

  /**
   * Bitwise Hamming similarity between two 32-bit quantized ring masks (0..1)
   */
  similarity(maskA, maskB) {
    let x = (maskA ^ maskB) >>> 0;
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    const diffBits = (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
    return 1 - diffBits / 32;
  },
});

const Bloom = Object.freeze({
  NONE: 0, // idle: no DOM/style delta
  GREEN: 1, // kept: shallow diff pushed
  RED: 2, // evicted: matrix or fuse invalidated shallow path
  BROWN: 3, // spread: child tween infected parent within budget

  F_WAVE: 1 << 0, // pre-qualified in rate
  F_PUSH: 1 << 1, // child -> parent infection
  F_CSS: 1 << 2, // set.css already ran this frame

  SKIP_XFORM: Symbol("bloom.skipXform"),

  make: () => ({ mask: 0, code: 0, ttl: 0 }),
  ensure: (rect) => (rect.bloom && typeof rect.bloom === "object" ? rect.bloom : (rect.bloom = Bloom.make())),

  decay(rect, fuseOpen) {
    const b = rect.bloom;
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

  infect(parent, energyOk) {
    const b = parent.bloom;
    b.mask |= Bloom.F_PUSH;
    b.ttl = energyOk ? 1 : 0;
    b.code = energyOk ? Bloom.BROWN : Bloom.RED;
  },

  classify(rect) {
    const b = rect.bloom;
    b.mask |= Bloom.F_CSS;
    const rawDiff = rect.css.diff;
    const diff = rawDiff & ~Rect.DF_TAX;

    if (!diff && !(b.mask & Bloom.F_PUSH)) {
      b.code = Bloom.NONE;
      if (rawDiff & Rect.DF_MATURE) b.ttl = 0;
    } else if (diff & Rect.DF_XFORM) {
      b.code = Bloom.RED;
      b.ttl = 0;
    } else if (b.mask & Bloom.F_PUSH && b.code === Bloom.BROWN) {
      b.code = Bloom.BROWN;
      b.ttl = 1;
    } else {
      b.code = Bloom.GREEN;
      b.ttl = 1;
    }
    return b;
  },

  gate(rect, frame, hasScroll = false) {
    const b = rect.bloom;
    const sameFrame = rect.frame === frame;
    if (!b || typeof b !== "object") {
      return { skipCss: sameFrame, skipXform: false };
    }
    const settledThisFrame = sameFrame && (b.mask & Bloom.F_CSS) !== 0;
    const shallow = (b.mask & Bloom.F_WAVE) !== 0 && !(rect.css.diff & Rect.DF_XFORM);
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
    const nodeBloom = Assets.mat_shader.userData.nodeBloom;
    if (nodeBloom.value && !enabled) {
      grade?.el?.querySelectorAll?.("[data-bloom]").forEach((el) => el.removeAttribute("data-bloom"));
      [Assets.mat, Assets.mat_shape].forEach((m) => (m.wireframe = false));
      TTime.st.fuse.flush = 0;
    }
    nodeBloom.value = enabled ? 1 : 0;
  },

  shouldWake(rect, grade, { fuseOpen, boundaryCrossed, phase, entry, isScroll = false }) {
    const st = rect.state;
    if (fuseOpen || boundaryCrossed || phase || rect.frame < 0 || Taxonomy.is(rect, "phase")) return true;
    if (st & Rect.ST_FOVEA && rect.major === "atlas" && !(st & (Rect.ST_PAINTED | Rect.ST_DIRTY))) return true;
    if (st & Rect.ST_REQUEUE || rect.css.simhash) return true;

    // Prune pure-translation scroll rects when box dimensions are unchanged and raster band is quiet
    if (isScroll && !entry?.hasTween && Utils.eq(rect.prevBound?.box, { diff: rect.bound?.box })) {
      const rBand = Taxonomy.band(rect, "raster");
      if (!rBand.dense && rBand.e <= 1) return false;
    }

    const prevDiff = rect.css.diff & (Rect.DF_RASTER | (Rect.DF_XFORM & ~Rect.DF_SCROLL));
    if (prevDiff !== 0) return true;
    if (entry?.hasTween) {
      if (TTime.st.pingpong) return true;
      if (rect.major !== "atlas") return false;
      const rBand = Taxonomy.band(rect, "raster");
      // Graduate off-measure wake tolerance by sentinel confidence & quality
      const minSentinels = !TTime.st.gate || TTime.quality < 0.6 ? 2 : 4;
      return rBand.sentinels < minSentinels || rBand.trend === 1;
    }

    const b = rect.bloom;
    if (b && (b.code !== Bloom.NONE || (b.mask & Bloom.F_PUSH) !== 0)) return true;

    const parentRect = entry?.parentEl ? grade.rects.get(entry.parentEl.dataset.idx) : null;
    if (parentRect && parentRect.css.diff & (Rect.DF_ROTATE | Rect.DF_SCALE)) return true;

    return Taxonomy.is(rect, "moved");
  },
});

const Utils = Object.freeze({
  /**
   * Equivalent coercion
   * @param {*} value primary operator
   * @param {Object} opts lambda access mode: avg, deep, diff
   * @returns {(Boolean|Number)} equality or equivalent precision
   */
  eq: function (value, opts = {}) {
    const eps = opts.epsilon ?? 3;
    const tol = 0.5 * 10 ** -eps;
    const isNum = (v) => typeof v === "number" && !Number.isNaN(v) && Number.isFinite(v);

    if ("diff" in opts) {
      const A = value;
      const B = opts.diff;

      if (A === null || B === null || typeof A !== "object" || typeof B !== "object") {
        return isNum(A) && isNum(B) ? Math.abs(A - B) <= tol : A === B;
      }
      if (opts.string) {
        return JSON.stringify(A) === JSON.stringify(B);
      }
      for (const key in A) {
        if (!(key in B)) return false;
        const a = A[key];
        const b = B[key];
        const eq = isNum(a) && isNum(b) ? Math.abs(a - b) <= tol : a === b;
        if (!eq) return false;
      }
      return true;
    }

    if (opts.avg) {
      const avg = opts.avg;
      avg.average += (value - avg.average) / (1 + avg.count);
      avg.count++;
      return true;
    }

    return isNum(value) ? Math.round(value * 10 ** eps) / 10 ** eps : value;
  },

  /**
   * Count nested elements which match Precept.allow
   * @param {HTMLElement} element target for depth count
   * @param {Object} opts traversal
   * @returns {{root:Number,slot:Number}} count ancestors and descendents
   */
  march: function (element, opts = {}) {
    if (typeof element === "string") element = document.querySelector(element);
    const { grade, opt } = opts.Props || Props;
    const depth = grade?.depth || opts.depth || opt.depth;

    // z relative to root(s) and slot depth(s)
    let inner = element;
    const outer = grade?.el || document.querySelector(opt.selector) || document.body;
    const m = { root: 0, slot: 0 };
    while (m.root < 32 && inner && inner.parentElement && !inner.isSameNode(outer) && outer.contains(inner)) {
      m.root++;
      inner = inner.parentElement.closest(Precept.allow);
    }

    m.slot = depth - m.root;

    return m;
  },
  /**
   * Add a helper to visualize raymarch fundamentals in development
   * @param {(HTMLElement|String)} element parent element or CSS selector to append chains element parent to append chains
   * @param {Object} opts link count and symbol to append on last
   * @returns {HTMLElement} nested mp nodes
   */
  chain: function (element, opts = {}) {
    if (typeof element === "string") element = document.querySelector(element);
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
    const grade = opts.grade || Props.grade;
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
        const load = {};
        ["node", "io"].forEach((o) => {
          load[o] = opts[o] instanceof Array ? opts[o][i] : opts[o];
        });
        Utils.load(term, { node: load.node, io: load.io });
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
  /**
   * Load to or from a resource, or poll for object key
   * @param {(String|Object)} packet data resource
   * @param {{io?:String,node:Object,attribute?:String,timeout?:Number,interval?:Number}} opts io mode and node target
   * @returns {Promise<any>} response
   */
  load: function (packet, opts = {}) {
    if (!opts.node) {
      return Promise.reject(["NO OPTS NODE", packet, opts]);
    }

    if (opts.io === "xml") {
      return fetch(`${import.meta.env.BASE_URL}${packet}`)
        .then((response) => response.text())
        .then(async (html) => {
          if (Props.grade) await Utils.end(Props.grade, "grade");
          document.querySelector(opts.node).innerHTML = html;
        })
        .catch((error) => {
          console.error("fetch error:", error);
        });
    }

    return new Promise((resolve, reject) => {
      if (opts.io === "src") {
        opts.node.onload = resolve;
        opts.node.onerror = reject;
        opts.node.setAttribute(opts.attribute, packet);
        return;
      }

      const resolveTarget = () => (typeof opts.node === "string" ? (opts.Props?.grade || Props.grade)?.rects.get(opts.node) : opts.node);

      const immediate = resolveTarget()?.[packet];
      if (immediate !== undefined && immediate !== null) {
        resolve(immediate);
        return;
      }

      const deadline = performance.now() + (opts.timeout ?? 5000);
      const poll = setInterval(() => {
        const target = resolveTarget();
        const val = target?.[packet];
        if (val !== undefined && val !== null) {
          clearInterval(poll);
          resolve(val);
        } else if (performance.now() >= deadline) {
          clearInterval(poll);
          reject(new Error(`load timeout: ${packet}`));
        }
      }, opts.interval ?? 50);
    });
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
      const style = !rect.css?.style?.none ? rect.css.style : rect.el.style; // computed, or direct (if not priority)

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
        const entry = Mod.set.css.scratch?.cache.get(rect);
        const raw = style && !style.none ? style.transform || "none" : "none";
        differ = rect.frame === -1 || !entry || raw !== entry.raw;
      } else if (type === "tween") {
        const hasTrans = !/^0s(, 0s)*$/.test(style.transitionDuration) && style.transitionProperty !== "none";
        const hasAnim = style.animationName !== "none" && style.animationPlayState === "running";

        if (opts.ms) {
          if (!hasTrans) return 0;
          const toMs = (s) => (s || "0s").split(",").map((v) => (parseFloat(v) || 0) * (v.trim().endsWith("ms") ? 1 : 1000));
          const durs = toMs(style.transitionDuration);
          const dels = toMs(style.transitionDelay);
          let m = 0;
          for (let i = 0; i < Math.max(durs.length, dels.length); i++) {
            m = Math.max(m, (durs[i % durs.length] || 0) + (dels[i % dels.length] || 0));
          }
          return m;
        }

        if (opts.active) {
          if (hasAnim) return true;
          const prev = opts.vals;
          if (!prev) {
            if (opts.holder) opts.holder.vals = Precept.tween.map((p) => style[p]);
            return false;
          }
          let changed = false;
          for (let t = 0; t < Precept.tween.length; t++) {
            const cur = style[Precept.tween[t]];
            if (prev[t] !== cur) {
              prev[t] = cur;
              changed = true;
            }
          }
          return changed;
        }

        differ = hasTrans || hasAnim;
      } else if (type === "flow") {
        // NOTE: if position overflows scrollOffset, canvas may not draw
        differ = style.zIndex >= 9 && (style.position === "fixed" || style.position === "absolute");
      } else if (type === "phase" && rect.css) {
        let capture = opts.capture;
        if (!capture) {
          const root = rect.el.parentElement || document.body;
          capture = diffs.capture;
          capture.hover = new Set(root.querySelectorAll(":hover"));
          capture.active = new Set(root.querySelectorAll(":active"));
          capture.focus = new Set(root.querySelectorAll("[data-idx]:focus"));
        }

        const entry = Mod.set.css.scratch?.cache.get(rect);
        const isFocused = Boolean(capture.focus?.has(rect.el));
        const focusEdge = isFocused !== Boolean(entry?.wasFocused);
        if (entry) entry.wasFocused = isFocused;

        differ = rect.major === "atlas" && rect.minor !== "child" && (capture.hover?.has(rect.el) || capture.active?.has(rect.el) || focusEdge);
      }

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
    const { fov, camera, grade } = Props;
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
    for (const rect of object.values()) if (rect.el) array.push(rect.el);
    return array;
  },
  arc: function (x) {
    const { opt, fov } = Props;
    if (!opt.arc) return { z: 0, rotY: 0 };
    const halfW = fov.width * 0.5;
    const dx = x - Assets.warpLens.uAxis.value.x;
    const u = Math.max(-0.999, Math.min(0.999, (dx * opt.arc) / halfW));
    const z = (dx * dx * opt.arc) / (halfW * (1 + Math.sqrt(1 - u * u)));
    return { z, rotY: -Math.asin(u) };
  },
  /**
   * Dispose of uncached resources in DOM and THREE
   * @returns {Promise<string>} complete
   */
  end: function end(grade = Props.grade, mode = "grade", target) {
    switch (mode) {
      case "dispose": {
        const root = target ?? grade;
        root?.traverse?.((obj) => {
          if (obj.isInstancedMesh) {
            obj.geometry?.deleteAttribute("uvOffset");
            obj.instanceColor = null;
          }
          if (obj.userData?.cache) return;
          if (typeof obj.dispose === "function") return obj.dispose();

          if (obj.geometry && !obj.geometry.userData?.cache) {
            obj.geometry.dispose();
          }
          if (obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (!mat) continue;
              const nodeAtlas = mat.userData?.nodeAtlas;
              if (nodeAtlas?.value?.isTexture && !nodeAtlas.value.userData?.cache) {
                nodeAtlas.value.dispose();
              }
              if (mat.userData?.cache) continue;
              for (const val of Object.values(mat)) {
                if (val?.isTexture && !val.userData?.cache) val.dispose();
              }
              mat.dispose();
            }
          }
        });
        return Promise.resolve("disposed");
      }

      case "revoke": {
        if (!grade) return Promise.resolve("no grade");

        const targets = target !== undefined ? [typeof target === "object" ? target.idx : target] : grade.major.revoke;

        for (const idx of targets) {
          if (idx === undefined || idx === null) continue;
          const key = idx.toString();
          const r = grade.rects.get(key);
          if (r) {
            if (r.obj) {
              if (r.obj.isCSS3DObject) r.obj.element?.remove();
              Utils.end(null, "dispose", r.obj);
              r.obj.removeFromParent();
              r.obj = null;
            }
            /*
            if (r.uv?.w && grade.atlas?.ctx) {
              const mm = grade.atlas.uv[r.uv.mip];
              if (mm && !r.uv.sharedKey) grade.atlas.ctx.clearRect(r.uv.x, r.uv.y, mm.map, mm.map);
              r.uv.w = 0;
              r.uv.slots = null;
            }*/
            // properly revoke and decrement
            if (r.uv?.w && grade.atlas?.ctx) {
              const mm = grade.atlas.uv[r.uv.mip];
              let canClear = !r.uv.sharedKey;

              if (r.uv.sharedKey) {
                const shared = grade.atlas.shared.get(r.uv.sharedKey);
                if (shared) {
                  const idxInShared = shared.rects.indexOf(r);
                  if (idxInShared !== -1) shared.rects.splice(idxInShared, 1);
                  if (--shared.refs <= 0) {
                    grade.atlas.shared.delete(r.uv.sharedKey);
                    canClear = true;
                  }
                } else {
                  canClear = true;
                }
                r.uv.sharedKey = "";
              }

              if (mm && canClear) {
                grade.atlas.ctx.clearRect(r.uv.x, r.uv.y, mm.map, mm.map);
                (mm.free ||= []).push({ mip: r.uv.mip, w: r.uv.w, x: r.uv.x, y: r.uv.y, wX: r.uv.wX, wY: r.uv.wY });
                const nodeAtlas = Assets.mat_shader.userData.nodeAtlas;
                if (nodeAtlas.value) nodeAtlas.value.needsUpdate = true;
              }
              r.uv.w = 0;
              r.uv.lastHash = "";
            }
            // revoke and decrement

            if (r.el) {
              UX.oIntersect?.unobserve(r.el);
              r.el.removeAttribute("data-idx");
            }
            delete TTime.st.fuse[key];
            delete TTime.st.fuse["cc_" + key];
          }
          grade.major.atlas.delete(key);
          grade.major.other.delete(key);
          grade.rects.delete(key);
        }

        if (target === undefined) grade.major.revoke.clear();
        return Promise.resolve("revoked");
      }

      case "grade":
      default: {
        if (grade) grade.wait = false;
        grade?.abort?.abort();

        const roots = [grade?.foreign, grade?.group].filter(Boolean);
        if (!roots.length && Props.scene) {
          roots.push(...Props.scene.children.filter((obj) => obj.isGroup));
        }
        for (const root of roots) {
          Utils.end(null, "dispose", root);
          root.removeFromParent();
        }

        for (const [key, entry] of Props.cache) {
          if (key.startsWith("foreign_")) {
            try {
              entry.unload?.();
            } catch (err) {
              console.warn("unload:", key, err);
            }
            Props.cache.delete(key);
          }
        }

        for (const phase of ["onBeforeRender", "onAfterTree", "onAfterLoad"]) {
          const bucket = Props.cache.get(phase);
          if (bucket) {
            for (const k of Object.keys(bucket)) delete bucket[k];
          }
        }

        Props.postProcessing?.dispose?.();
        Props.postProcessing = null;

        if (Props.optDefaults) {
          Object.assign(Props.opt, Props.optDefaults);
          Assets.warpLens.set(Props.opt.arc);
          TTime.delay = Props.opt.delay;
        }

        if (grade?.el?.querySelectorAll) {
          grade.el.querySelectorAll("[data-idx]").forEach((el) => el.removeAttribute("data-idx"));
          grade.el.removeAttribute("data-idx");
        }

        if (grade) {
          Props.rendererCSS?.domElement.querySelectorAll(`[data-batch="${grade.batch}"]`).forEach((el) => el.remove());
          grade.atlas?.canvas?.remove?.();
          grade.atlas?.drain?.queue.clear();
          grade.atlas?.shared?.clear();
          grade.pool?.clear();
          grade.poolHits = 0;
          for (const k of ["atlas", "other", "queue", "revoke"]) grade.major[k].clear();
          grade.major.text = new WeakMap();
          grade.rects.clear();
          grade.hasCSS3D = false;
          grade.capture.hover = grade.capture.active = grade.capture.focus = null;
        }

        TTime.reset();
        if (grade === Props.grade) Props.grade = null;

        Precept.simhash.oMutate?.disconnect();
        UX.oIntersect?.disconnect();
        UX.timers.clear("reflow");

        Utils.diffs.capture.hover = Utils.diffs.capture.active = Utils.diffs.capture.focus = null;

        const { events } = UX.raycast;
        events.atlas.length = 0;
        events.other.clear();
        events.synthetic.rect = events.synthetic.uv = null;

        return Promise.resolve("clear");
      }
    }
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
});

export { Props, Precept, Assets, View, UX, Mod, Grade, Rect, Clone, TTime, Taxonomy, Bloom, Utils };
