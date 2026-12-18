/**
 * @file Loader Async
 * @author KuThPa
 */

import { mpos, mpvar, Utils, Assets } from "./mpos.js";
import * as THREE from "three/webgpu";
import { attribute, fwidth, smoothstep, float, clamp, select, materialColor, texture, mix } from "three/tsl";

import { mergeGeometries, mergeVertices } from "./vendor/three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "./vendor/three/examples/jsm/loaders/GLTFLoader.js";
import { SVGLoader } from "./vendor/three/examples/jsm/loaders/SVGLoader.js";

//TODO: import legacy libraries
import TinySDF from "./vendor/tiny-sdf.js";

// Global, immutable file type signatures to avoid array reconstruction overhead inside frames
const MIMES = Object.freeze({
  VIDEO: ["MP4", "MOV", "OGV", "WEBM"],
  GIF: ["GIF"],
  SDF: ["TXT"],
  OPENCV: ["JPG", "JPEG", "PNG", "WEBP"],
  GLTF: ["GLB", "GLTF"],
  SVG: ["SVG"],
  JSON: ["JSON"],
});
const MIME_PATTERN = new RegExp(`\\.(${Object.values(MIMES).flat().join("|")})(?=\\?|$)`, "i");

//let _SDF = null;
let _OPENCV = await window.cv();

/**
 * Match mime to Loader, hook, and fit resource
 */
const doLoad = async function (rect, dummy) {
  const { cache, grade } = mpvar;

  let source = rect.el;
  const uri = source.data || source.src || source.currentSrc || source.href;

  let mime = uri && uri.match(MIME_PATTERN);
  mime = mime ? mime[1].toUpperCase() : "File";

  let group = rect.obj;
  group.visible = false;

  let asset = cache.get(uri) || { mime: mime, data: false, flag: {} };
  let loader = !!((mime === "File" && uri) || [MIMES.GLTF, MIMES.SVG, MIMES.JSON].flat().includes(mime));

  /**
   * Unified Asset Tail Finalizer Hook
   */
  const finalizeAsset = (obj3d, ext) => {
    if (grade.batch !== mpvar.batch || rect.revoke) {
      obj3d?.geometry?.dispose?.();
      return;
    }

    rect.add++;

    if (obj3d) {
      rect.obj = obj3d;
      obj3d.name = obj3d.userData.idx = rect.idx;
      obj3d.userData.el = rect.el;

      if (ext === "USE") {
        group.removeFromParent();
        grade.group.add(obj3d);
        mpos.set.use(obj3d, true);
      } else if (ext === "FIT") {
        mpos.set.fit(dummy, group, {
          add: obj3d,
          depth: !MIMES.GLTF.includes(mime) && !MIMES.JSON.includes(mime),
        });
        rect.obj = group;
      }
    }

    const onLoader = mpvar.cache.get("onCompleteLoader");
    if (onLoader && grade.batch === mpvar.batch) {
      Object.values(onLoader).forEach((fn) => fn(rect, rect.obj));
    }
  };

  // --- ARCHETYPE 1: LIVE MEDIA ELEMENT CONDUITS (VIDEO & GIF) ---
  if (MIMES.VIDEO.includes(mime) || MIMES.GIF.includes(mime)) {
    const material = Assets.mat_shape.clone();
    const mesh = new THREE.Mesh(Assets.geo, [Assets.mat, Assets.mat, Assets.mat, Assets.mat, material, Assets.mat_line]);

    if (MIMES.VIDEO.includes(mime)) {
      const texture = new THREE.VideoTexture(source);
      texture.colorSpace = THREE.SRGBColorSpace;
      material.map = texture;

      mesh.matrix.copy(dummy.matrix);
      mesh.layers.set(2);

      finalizeAsset(mesh, "USE");
    } else {
      mesh.frustumCulled = false;
      rect.ux.i = 1;

      fetch(uri)
        .then((resp) => resp.arrayBuffer())
        .then((buff) => {
          let gif = gifuct.parseGIF(buff);
          let frames = gifuct.decompressFrames(gif, true);
          let duration = 0;
          frames.forEach((frame) => (duration += frame.delay));

          let gifCanvas = document.createElement("canvas");
          let gifCtx = gifCanvas.getContext("2d");
          gifCanvas.width = gif.lsd.width;
          gifCanvas.height = gif.lsd.height;

          let tempCanvas = document.createElement("canvas");
          let tempCtx = tempCanvas.getContext("2d");
          const [width, height] = Utils.pyr(gif.lsd.width, gif.lsd.height, 64);
          let frameImageData;

          frames.forEach((frame) => {
            let dims = frame.dims;
            if (frame.disposalType === 2) {
              gifCtx.clearRect(0, 0, gifCtx.canvas.width, gifCtx.canvas.height);
            }
            if (!frameImageData || dims.width != frameImageData.width || dims.height != frameImageData.height) {
              tempCtx.canvas.width = dims.width;
              tempCtx.canvas.height = dims.height;
              frameImageData = tempCtx.createImageData(dims.width, dims.height);
            }
            frameImageData.data.set(frame.patch);
            tempCtx.putImageData(frameImageData, 0, 0);
            gifCtx.drawImage(tempCtx.canvas, dims.left, dims.top);

            const cached = document.createElement("canvas");
            cached.width = width;
            cached.height = height;
            cached.getContext("2d").drawImage(gifCanvas, 0, 0, width, height);
            frame.cache = cached;

            frame.pixels = frame.colorTable = frame.patch = frame.dims = frame.disposalType = null;
          });

          gifCanvas.width = width;
          gifCanvas.height = height;
          material.map = new THREE.CanvasTexture(gifCanvas);
          mesh.animate = { gif: frames, duration: duration, gifCtx: gifCtx };
          mesh.animate.oldTime = performance.now();

          gif = gif.frames = gif.gct = gif.lsd = tempCtx = null;

          finalizeAsset(mesh, "USE");
        });
    }
  }
  // --- ARCHETYPE 2: PROCEDURAL DOM TRANSCRIBERS (SDF & OPENCV) ---
  else if (!loader && ((mime !== "File" && uri) || (mime === "File" && !uri))) {
    let sdf = rect.el.matches("object,iframe,svg,h1,h2,h3,p,li,td,pre,summary,figcaption,input,label,button");
    sdf &&= rect.el.nodeName !== "IFRAME" ? rect.el.innerText.trim() : await fetch(rect.el.src).then((txt) => txt.text());

    if (MIMES.SDF.includes(mime) || sdf?.length < 16) {
      const myText = new SDFLoader(rect);
      finalizeAsset(myText, "USE");
    } else {
      if (source instanceof HTMLImageElement && !source.complete) {
        console.log("CV AWAIT SOURCE!");
        await source.decode().catch(() => {});
      }

      let gc;
      if (uri && !dummy) {
        gc = source = document.createElement("img");
        source.src = uri;
        document.querySelector("#mp .mp-offscreen").appendChild(source);
        dummy = mpos.set.box({ el: source });
      }

      const [width, height] = Utils.pyr(source.naturalWidth, source.naturalHeight, 96);

      grade.atlas.renderer
        .toSvg(source, { width: width, height: height })
        .then((clone) => {
          let img = new Image();
          img.addEventListener(
            "load",
            (e) => {
              OPENCVLoader(e.target, group, dummy, finalizeAsset);
              img.remove();
              img = null;
            },
            { once: true },
          );
          img.src = clone;
          clone = null;
        })
        .catch((error) => console.log("src problem", error));

      if (gc) {
        gc.parentElement.removeChild(gc);
        gc = source = null;
      }
    }
  }
  // --- ARCHETYPE 3: STATIC CORE DISK LOADERS (GLTF / SVG / JSON) ---
  else {
    if (asset.data) {
      const unique = asset.data.isObject3D ? asset.data.clone() : asset.data;
      callback(unique);
    } else {
      loader = MIMES.SVG.includes(mime) ? new SVGLoader() : MIMES.JSON.includes(mime) ? new THREE.ObjectLoader() : MIMES.GLTF.includes(mime) ? new GLTFLoader() : new THREE.FileLoader();

      if (MIMES.GLTF.includes(mime)) {
        const { DRACOLoader } = await import("/src/vendor/three/examples/jsm/loaders/DRACOLoader.js");
        const dracoLoader = new DRACOLoader();
        let gDraco = "https://www.gstatic.com/draco/versioned/decoders/1.5.7/";
        gDraco = `${import.meta.env.BASE_URL}${"/vendor/draco/"}`;
        dracoLoader.setDecoderPath(gDraco);
        loader.setDRACOLoader(dracoLoader);
      }

      loader.load(
        loader instanceof THREE.Loader ? uri : callback,
        callback,
        (xhr) => console.log(`${(xhr.loaded / xhr.total) * 100}% loaded`),
        //(error) => console.log("error", error),
        (error) => console.debug("loader skip:", mime, uri, error.message || error),
      );
    }

    function callback(data) {
      console.log("load", mime, data);

      if (mime === "File") {
        finalizeAsset(null, "NONE");
      } else if (MIMES.JSON.includes(mime)) {
        data.name = uri.slice(uri.lastIndexOf("/"));
        finalizeAsset(data, "FIT");
        if (!asset.data) mpos.set.cache(asset, uri, data);
      } else if (MIMES.GLTF.includes(mime)) {
        finalizeAsset(data.scene, "FIT");
      } else if (MIMES.SVG.includes(mime)) {
        const paths = data.paths || [];
        const geometriesToMerge = [];
        const tempColor = new THREE.Color();
        let hasTransparency = false;

        const prepareGeometry = (rawGeom, zOffset, color, alpha) => {
          rawGeom.translate(0, 0, zOffset);
          const geom = rawGeom.index ? rawGeom.toNonIndexed() : rawGeom;
          if (rawGeom.index) rawGeom.dispose();
          if (geom.attributes.uv) geom.deleteAttribute("uv");

          const count = geom.attributes.position.count;
          const colors = new Float32Array(count * 4);
          for (let k = 0; k < count; k++) {
            const idx = k * 4;
            colors[idx] = color.r;
            colors[idx + 1] = color.g;
            colors[idx + 2] = color.b;
            colors[idx + 3] = alpha;
          }
          geom.setAttribute("color", new THREE.BufferAttribute(colors, 4));
          geometriesToMerge.push(geom);
        };

        for (let i = 0; i < paths.length; i++) {
          const path = paths[i];
          const style = path.userData?.style || {};
          const pathOpacity = style.opacity !== undefined ? parseFloat(style.opacity) : 1;
          if (style.fill !== "none") {
            tempColor.copy(path.color).convertSRGBToLinear();
            const fillOpacity = style.fillOpacity !== undefined ? parseFloat(style.fillOpacity) : 1;
            const alpha = Math.max(0, Math.min(1, fillOpacity * pathOpacity));
            if (alpha < 1) hasTransparency = true;
            const shapes = path.toShapes();
            for (let j = 0; j < shapes.length; j++) {
              prepareGeometry(new THREE.ShapeGeometry(shapes[j], 2), 0.5 * i, tempColor, alpha);
            }
          }
          if (style.stroke !== undefined && style.stroke !== "none") {
            tempColor.setStyle(style.stroke).convertSRGBToLinear();
            const strokeOpacity = style.strokeOpacity !== undefined ? parseFloat(style.strokeOpacity) : 1;
            const alpha = Math.max(0, Math.min(1, strokeOpacity * pathOpacity));
            if (alpha < 1) hasTransparency = true;
            const subPaths = path.subPaths || [];
            for (let j = 0; j < subPaths.length; j++) {
              const strokeGeom = SVGLoader.pointsToStroke(subPaths[j].getPoints(2), style);
              if (strokeGeom) prepareGeometry(strokeGeom, 0.05 * i + 0.005, tempColor, alpha);
            }
          }
        }
        if (geometriesToMerge.length > 0) {
          const mergedGeometry = mergeGeometries(geometriesToMerge, false);
          for (let g = 0; g < geometriesToMerge.length; g++) geometriesToMerge[g].dispose();
          const material = Assets.mat_shape.clone();
          material.color.setRGB(1, 1, 1);
          material.vertexColors = true;
          if (hasTransparency) material.transparent = true;
          const mesh = new THREE.Mesh(mergedGeometry, material);
          finalizeAsset(mesh, "FIT");
        } else {
          finalizeAsset(null, "NONE");
        }
        if (!asset.data) mpos.set.cache(asset, uri, data);
      }
      if (loader.hasOwnProperty("dispose")) loader.dispose();
    }
  }
};

/**
 * OpenCV: image > kmeans > exclusive nearest-centroid > contours > shapes
 */
const OPENCVLoader = function (image, group, dummy, onComplete) {
  const cv = _OPENCV;
  const toDelete = [];
  const track = (mat) => (toDelete.push(mat), mat);
  let centroids = [];

  try {
    const maxClusters = 16;
    const minLabDist = 18; // Conservative Lab threshold so photo tones & yellow text stay distinct
    const alphaThreshold = 32; // Ignore transparent pixels
    const mArea = 0.1 * 4; // Scaled by 2^2 for 2x mask space

    const src = track(cv.imread(image));
    image = null;
    const { width: W, height: H } = src.size();

    // 1. Fast downsample directly into pyr & convert to CIE Lab (no heavy bilateralFilter)
    const pyr = track(new cv.Mat());
    const [pw, ph] = Utils.pyr(W, H, maxClusters * 10);
    cv.resize(src, pyr, { width: pw, height: ph }, 0, 0, cv.INTER_NEAREST);

    const pyrRgb = track(new cv.Mat());
    const pyrLab = track(new cv.Mat());
    cv.cvtColor(pyr, pyrRgb, cv.COLOR_RGBA2RGB);
    cv.cvtColor(pyrRgb, pyrLab, cv.COLOR_RGB2Lab);

    const opaqueLab = [];
    const opaqueRgb = [];
    const pyrData = pyr.data;
    const labData = pyrLab.data;

    for (let i = 0, p = 0; i < pyrData.length; i += 4, p += 3) {
      if (pyrData[i + 3] >= alphaThreshold) {
        opaqueLab.push(labData[p], labData[p + 1], labData[p + 2]);
        opaqueRgb.push(pyrData[i], pyrData[i + 1], pyrData[i + 2]);
      }
    }

    const pixelCount = opaqueLab.length / 3;
    if (pixelCount === 0) return;

    const k = Math.min(maxClusters, pixelCount);
    const sample = track(cv.matFromArray(pixelCount, 3, cv.CV_32F, opaqueLab));
    const labels = track(new cv.Mat());
    const centers = track(new cv.Mat());
    const criteria = new cv.TermCriteria(cv.TermCriteria_MAX_ITER + cv.TermCriteria_EPS, 8, 0.5);

    cv.kmeans(sample, k, labels, criteria, 4, cv.KMEANS_PP_CENTERS, centers);

    // 2. Extract clusters with true mean RGB
    const rawClusters = Array.from({ length: k }, (_, i) => ({
      count: 0,
      lab: [centers.floatAt(i, 0), centers.floatAt(i, 1), centers.floatAt(i, 2)],
      rgbSum: [1.0, 1.0, 1.0],
      rgba: { r: 0, g: 0, b: 0, a: 255 },
      retr: {},
    }));

    for (let i = 0; i < labels.rows; i++) {
      const idx = labels.intAt(i, 0);
      const c = rawClusters[idx];
      if (c) {
        c.count++;
        c.rgbSum[0] += opaqueRgb[i * 3];
        c.rgbSum[1] += opaqueRgb[i * 3 + 1];
        c.rgbSum[2] += opaqueRgb[i * 3 + 2];
      }
    }

    rawClusters.sort((a, b) => b.count - a.count);

    for (const cluster of rawClusters) {
      if (cluster.count === 0) continue;
      const [L1, a1, b1] = cluster.lab;

      const existing = centroids.find((u) => {
        const [L2, a2, b2] = u.lab;
        return Math.hypot(L1 - L2, a1 - a2, b1 - b2) < minLabDist;
      });

      if (existing) {
        existing.count += cluster.count;
        existing.rgbSum[0] += cluster.rgbSum[0];
        existing.rgbSum[1] += cluster.rgbSum[1];
        existing.rgbSum[2] += cluster.rgbSum[2];
      } else {
        centroids.push(cluster);
      }
    }

    if (!centroids.length) return;

    for (const c of centroids) {
      c.rgba.r = Math.min(255, Math.round(c.rgbSum[0] / c.count));
      c.rgba.g = Math.min(255, Math.round(c.rgbSum[1] / c.count));
      c.rgba.b = Math.min(255, Math.round(c.rgbSum[2] / c.count));
    }

    // 3. Single-buffer Voronoi assignment on crisp source Lab
    const srcRgb = track(new cv.Mat());
    const srcLab = track(new cv.Mat());
    cv.cvtColor(src, srcRgb, cv.COLOR_RGBA2RGB);
    cv.cvtColor(srcRgb, srcLab, cv.COLOR_RGB2Lab);

    const totalPixels = W * H;
    const labelMap = new Uint8Array(totalPixels);
    labelMap.fill(255);

    const srcData = src.data;
    const srcLabData = srcLab.data;

    for (let p = 0; p < totalPixels; p++) {
      if (srcData[p * 4 + 3] < alphaThreshold) continue;

      const L = srcLabData[p * 3];
      const a = srcLabData[p * 3 + 1];
      const b = srcLabData[p * 3 + 2];

      let bestIdx = 0;
      let minDistSq = Infinity;

      for (let c = 0; c < centroids.length; c++) {
        const [cL, ca, cb] = centroids[c].lab;
        const dL = L - cL;
        const da = a - ca;
        const db = b - cb;
        const distSq = dL * dL + da * da + db * db;

        if (distSq < minDistSq) {
          minDistSq = distSq;
          bestIdx = c;
        }
      }
      labelMap[p] = bestIdx;
    }

    // 4. Fast 2x INTER_NEAREST mask + 1px border + 0.5px seam dilate (no slow morphologyEx)
    const mask = track(new cv.Mat(H, W, cv.CV_8UC1));
    const upMask = track(new cv.Mat(H * 2, W * 2, cv.CV_8UC1));
    const paddedMask = track(new cv.Mat(H * 2 + 2, W * 2 + 2, cv.CV_8UC1));
    const seamKernel = track(cv.Mat.ones(2, 2, cv.CV_8U));
    const borderColor = new cv.Scalar(0);

    const contours = track(new cv.MatVector());
    const hierarchy = track(new cv.Mat());
    const tmp = track(new cv.Mat());

    for (let c = 0; c < centroids.length; c++) {
      const label = centroids[c];
      const maskData = mask.data;

      for (let p = 0; p < totalPixels; p++) {
        maskData[p] = labelMap[p] === c ? 255 : 0;
      }

      cv.resize(mask, upMask, { width: W * 2, height: H * 2 }, 0, 0, cv.INTER_NEAREST);
      cv.copyMakeBorder(upMask, paddedMask, 1, 1, 1, 1, cv.BORDER_CONSTANT, borderColor);

      cv.dilate(paddedMask, paddedMask, seamKernel);

      cv.findContours(paddedMask, contours, hierarchy, cv.RETR_CCOMP, cv.CHAIN_APPROX_TC89_L1);

      for (let i = 0; i < contours.size(); i++) {
        const cnt = contours.get(i);
        if (cv.contourArea(cnt) <= mArea) {
          cnt.delete();
          continue;
        }

        cv.approxPolyDP(cnt, tmp, 1.0, true);
        cnt.delete();

        if (cv.contourArea(tmp) > mArea) {
          const parent = hierarchy.intPtr(0, i)[3];
          const rel = parent >= 0 ? parent : i;

          if (!label.retr[rel]) {
            label.retr[rel] = { shape: [], holes: [] };
          }

          const rawPts = tmp.data32S;
          const pts = new Float32Array(rawPts.length);
          for (let k = 0; k < rawPts.length; k++) {
            pts[k] = (rawPts[k] - 1) * 0.5;
          }

          if (parent >= 0) {
            label.retr[rel].holes.push(pts);
          } else {
            label.retr[rel].shape = pts;
          }
        }
      }
    }

    centroids = centroids.filter((u) => Object.keys(u.retr).length > 0);
  } catch (error) {
    const errEl = document.getElementById("errorMessage");
    if (errEl) errEl.textContent = String(error);
  } finally {
    for (let i = toDelete.length - 1; i >= 0; i--) {
      toDelete[i].delete();
    }

    console.log("load CV", centroids.length, group.userData.el.getAttribute("data-idx"));

    const path = (curve, points) => {
      for (let cp = 0; cp < points.length; cp += 2) {
        if (cp === 0) curve.moveTo(points[cp], points[cp + 1]);
        else curve.lineTo(points[cp], points[cp + 1]);
      }
    };

    const allGeoms = [];
    const tempColor = new THREE.Color();

    centroids.forEach((label, h) => {
      const { r, g, b } = label.rgba;
      tempColor.setRGB(r / 255, g / 255, b / 255).convertSRGBToLinear();

      Object.values(label.retr).forEach((retr) => {
        if (!retr.shape.length) return;

        const shape = new THREE.Shape();
        path(shape, retr.shape);

        shape.holes = retr.holes.map((holePts) => {
          const hole = new THREE.Path();
          path(hole, holePts);
          return hole;
        });

        const geometry = new THREE.ShapeGeometry(shape, 1);
        geometry.translate(0, 0, 0.05 * h);

        const count = geometry.attributes.position.count;
        const colors = new Float32Array(count * 4);
        for (let k = 0; k < count; k++) {
          const idx = k * 4;
          colors[idx] = tempColor.r;
          colors[idx + 1] = tempColor.g;
          colors[idx + 2] = tempColor.b;
          colors[idx + 3] = 1;
        }
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 4));
        allGeoms.push(geometry);
      });
    });

    centroids = null;

    if (allGeoms.length) {
      const mergedBoxes = mergeGeometries(allGeoms, false);
      for (let g = 0; g < allGeoms.length; g++) {
        allGeoms[g].dispose();
      }

      const material = Assets.mat_shape.clone();
      material.color.setRGB(1, 1, 1);
      material.vertexColors = true;
      material.alphaHash = false;

      const mesh = new THREE.Mesh(mergedBoxes, material);
      if (typeof onComplete === "function") {
        onComplete(mesh, "FIT");
      } else {
        mpos.set.fit(dummy, group, { add: mesh, depth: true });
      }
    } else if (typeof onComplete === "function") {
      // Ensure empty/transparent images still advance rect.add & fire onCompleteLoader
      onComplete(null, "NONE");
    }
  }
};

/**
 * Mapbox/TinySDF
 */
class SDFLoader extends THREE.Mesh {
  // NOTE: removing rgba, emoji, and background reduces code by 50% and VRAM by 3x
  static #emojiRe = /\p{Extended_Pictographic}/u;
  static #segmenter = new Intl.Segmenter();
  static #ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  static #range = document.createRange();
  static #serializer = new XMLSerializer();
  static #scratch = {
    color: { old: new THREE.Color(), new: new THREE.Color() },
    rgba: [1.0, 1.0, 1.0, 1.0],
  };
  static #shared = null;

  isSDF = true;
  #rect;
  #maxQuads;
  #lastKey = null;
  #posAttr;
  #uvAttr;
  #colAttr;

  /**
   * @param {Object} rect structure for rectangle elements
   * @param {Number} maxQuads unique glyphs in Element
   */
  constructor(rect, maxQuads = 256) {
    if (!SDFLoader.#shared) {
      // 24px glyph + 5px buffer = 34px cell -> 15x15 = 225 slots in 512x512 (1.00 MiB)
      // Keeping radius <= buffer prevents bilinear edge bleed between adjacent cells
      const sdfSize = 24,
        atlasSize = 512,
        buffer = 5,
        cell = 34,
        cols = 15;
      SDFLoader.#ctx.canvas.width = SDFLoader.#ctx.canvas.height = cell;

      // Warm OS color emoji fallback on init so first-run emoji draw isn't blank
      SDFLoader.#ctx.font = `${sdfSize}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      SDFLoader.#ctx.fillText("😀", 0, sdfSize);

      const data = new Uint8Array(atlasSize * atlasSize * 4);
      const tex = new THREE.DataTexture(data, atlasSize, atlasSize);
      tex.minFilter = tex.magFilter = THREE.LinearFilter;

      // uv.z = mode (0: SDF text, 1: color emoji / inline SVG, 2: background rect), color = per-vertex RGBA
      const vUv = attribute("uv", "vec3");
      const vCol = attribute("color", "vec4");
      const mode = vUv.z;
      const texel = texture(tex, vUv.xy);
      const edge = clamp(fwidth(texel.a), 0.005, 0.25);
      const sdfAlpha = smoothstep(float(0.75).sub(edge), float(0.75).add(edge), texel.a);

      const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
      mat.colorNode = select(mode.greaterThan(1.5), vCol.rgb, mix(vCol.rgb, texel.rgb, mode));
      mat.opacityNode = select(mode.greaterThan(1.5), vCol.a, mix(sdfAlpha, texel.a, mode).mul(vCol.a));

      SDFLoader.#shared = {
        sdfSize,
        atlasSize,
        buffer,
        cell,
        cols,
        data,
        tex,
        mat,
        idxAttr: null,
        idxCap: 0,
        glyphs: new Map(),
        sdfs: new Map(),
        metrics: new Map(),
      };
    }

    // Grow shared static index buffer if a larger maxQuads instance is created
    const shared = SDFLoader.#shared;
    if (maxQuads > shared.idxCap) {
      const IndexArray = maxQuads > 16383 ? Uint32Array : Uint16Array;
      const indices = new IndexArray(maxQuads * 6);
      for (let i = 0; i < maxQuads; i++) {
        const v = i * 4;
        indices.set([v, v + 3, v + 2, v, v + 2, v + 1], i * 6);
      }
      shared.idxAttr = new THREE.BufferAttribute(indices, 1);
      shared.idxCap = maxQuads;
    }

    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(new Float32Array(maxQuads * 12), 3);
    const uvAttr = new THREE.BufferAttribute(new Float32Array(maxQuads * 12), 3);
    const colAttr = new THREE.BufferAttribute(new Float32Array(maxQuads * 16), 4);

    geo.setAttribute("position", posAttr);
    geo.setAttribute("uv", uvAttr);
    geo.setAttribute("color", colAttr);
    geo.setIndex(shared.idxAttr);
    geo.setDrawRange(0, 0);

    super(geo, shared.mat);

    this.#posAttr = posAttr;
    this.#uvAttr = uvAttr;
    this.#colAttr = colAttr;
    this.#rect = rect;
    this.#maxQuads = maxQuads;
    this.frustumCulled = false;
    this.update();
  }

  static #parseCssColor(css) {
    if (!css || css === "transparent") return null;
    const m = css.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/);
    const a = m ? Number(m[1]) : 1.0;
    if (a <= 0) return null;
    const { color, rgba } = SDFLoader.#scratch;
    color.new.setStyle(css.replace(/rgba\(([^,]+,[^,]+,[^,]+),[^)]+\)/, "rgb($1)"));
    rgba[0] = color.new.r;
    rgba[1] = color.new.g;
    rgba[2] = color.new.b;
    rgba[3] = a;
    return rgba;
  }

  static #fontStr(s) {
    return s.font || `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  }

  update() {
    const { el, bound, css } = this.#rect;
    if (!el || !el.isConnected) return;
    const style = css?.style && !css.style.none ? css.style : getComputedStyle(el);
    const shared = SDFLoader.#shared;
    const ctx = SDFLoader.#ctx;
    const w = el.offsetWidth,
      h = el.offsetHeight;
    if (!w || !h) return;

    // 1. Walk text nodes & build state fingerprint (tracks text, resize, & :hover color/font shifts)
    const nodes = [];
    let stateSig = `${el.innerHTML}|${w}|${h}|${style.color}|${style.backgroundColor}|${SDFLoader.#fontStr(style)}`;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode()); ) {
      if (!/\S/.test(node.nodeValue)) continue;
      const parent = node.parentElement || el;
      if (parent.closest("svg")) continue; // Prevent double-drawing <text> inside inline <svg>
      const s = parent === el ? style : getComputedStyle(parent);
      if (parent !== el) stateSig += `|${s.color}|${SDFLoader.#fontStr(s)}`;
      nodes.push({ node, parent, s });
    }

    if (stateSig === this.#lastKey) return;
    this.#lastKey = stateSig;

    // 2. Map viewport coordinates into unrotated local CSS pixels [0..w, 0..h]
    //const elRect = bound?.width ? bound : el.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const halfW = w * 0.5,
      halfH = h * 0.5;
    const hasTransform = style.transform !== "none";
    const inv = hasTransform ? new DOMMatrix(style.transform).inverse() : null;
    const sx = !hasTransform && elRect.width ? w / elRect.width : 1;
    const sy = !hasTransform && elRect.height ? h / elRect.height : 1;
    const cx = elRect.left + elRect.width * 0.5,
      cy = elRect.top + elRect.height * 0.5;

    const toLocalPx = (x, y) => {
      if (!inv) return { x: (x - elRect.left) * sx, y: (y - elRect.top) * sy };
      const pt = inv.transformPoint(new DOMPoint(x - cx, y - cy));
      return { x: pt.x + halfW, y: pt.y + halfH };
    };

    // 3. Cache font ascent & line-height baseline offsets per font signature
    const getMetrics = (s) => {
      const fStr = SDFLoader.#fontStr(s);
      let cached = shared.metrics.get(fStr);
      if (!cached) {
        const cssSize = parseFloat(s.fontSize) || 16;
        ctx.font = fStr;
        const m = ctx.measureText("Mg");
        const ascent = m.fontBoundingBoxAscent || cssSize * 0.8;
        const descent = m.fontBoundingBoxDescent || cssSize * 0.2;
        const lineHeight = parseFloat(s.lineHeight) || ascent + descent;
        cached = { invRatio: cssSize / shared.sdfSize, baseline: ascent + (lineHeight - (ascent + descent)) * 0.5 };
        shared.metrics.set(fStr, cached);
      }
      return cached;
    };

    const pos = this.#posAttr.array,
      uvs = this.#uvAttr.array,
      cols = this.#colAttr.array;
    let q = 0;

    // 4. Write quad into normalized [-0.5..+0.5] PlaneGeometry(1, 1) space (zero heap allocations)
    const pushQuad = (x0, y0, x1, y1, u0, v0, u1, v1, mode, rgba) => {
      if (q >= this.#maxQuads) return;
      const wx0 = x0 / w - 0.5,
        wx1 = x1 / w - 0.5;
      const wy0 = 0.5 - y0 / h,
        wy1 = 0.5 - y1 / h;
      const p = q * 12,
        c = q * 16;

      pos[p] = pos[p + 9] = wx0;
      pos[p + 3] = pos[p + 6] = wx1;
      pos[p + 1] = pos[p + 4] = wy0;
      pos[p + 7] = pos[p + 10] = wy1;
      pos[p + 2] = pos[p + 5] = pos[p + 8] = pos[p + 11] = 0;

      uvs[p] = uvs[p + 9] = u0;
      uvs[p + 3] = uvs[p + 6] = u1;
      uvs[p + 1] = uvs[p + 4] = v0;
      uvs[p + 7] = uvs[p + 10] = v1;
      uvs[p + 2] = uvs[p + 5] = uvs[p + 8] = uvs[p + 11] = mode;

      for (let k = 0; k < 16; k += 4) {
        cols[c + k] = rgba[0];
        cols[c + k + 1] = rgba[1];
        cols[c + k + 2] = rgba[2];
        cols[c + k + 3] = rgba[3];
      }
      q++;
    };

    // 5. Optional root element background quad
    const rootBg = SDFLoader.#parseCssColor(style.backgroundColor);
    if (rootBg) pushQuad(0, 0, w, h, 0, 0, 0, 0, 2, rootBg);

    // 5b. Inline <svg> icons (mode = 1 full-RGBA atlas slot, async rasterized on first sight)
    const svgs = el.tagName === "SVG" ? [el] : el.querySelectorAll("svg");
    for (const svg of svgs) {
      const r = svg.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const xml = SDFLoader.#serializer.serializeToString(svg);
      let g = shared.glyphs.get(xml);

      if (g?.uv) {
        const p0 = toLocalPx(r.left, r.top);
        const p1 = toLocalPx(r.right, r.bottom);
        SDFLoader.#scratch.rgba[0] = 1.0;
        SDFLoader.#scratch.rgba[1] = 1.0;
        SDFLoader.#scratch.rgba[2] = 1.0;
        SDFLoader.#scratch.rgba[3] = 1.0;
        pushQuad(p0.x, p0.y, p1.x, p1.y, g.uv[0], g.uv[1], g.uv[2], g.uv[3], 1, SDFLoader.#scratch.rgba);
      } else if (!g && shared.glyphs.size < shared.cols * shared.cols) {
        const i = shared.glyphs.size;
        const ox = (i % shared.cols) * shared.cell;
        const oy = Math.floor(i / shared.cols) * shared.cell;
        shared.glyphs.set(xml, { pending: true }); // Reserve slot immediately
        let img = new Image();
        img.addEventListener(
          "load",
          () => {
            if (!this.geometry?.attributes?.position) return; // Disposed before decode
            ctx.clearRect(0, 0, shared.cell, shared.cell);
            //ctx.drawImage(img, shared.buffer, shared.buffer, shared.sdfSize, shared.sdfSize);
            ctx.drawImage(img, 0, 0, shared.cell, shared.cell);
            const data = ctx.getImageData(0, 0, shared.cell, shared.cell).data;
            for (let y = 0; y < shared.cell; y++) {
              shared.data.set(data.subarray(y * shared.cell * 4, (y + 1) * shared.cell * 4), ((oy + y) * shared.atlasSize + ox) * 4);
            }
            shared.glyphs.set(xml, {
              uv: [ox / shared.atlasSize, oy / shared.atlasSize, (ox + shared.cell) / shared.atlasSize, (oy + shared.cell) / shared.atlasSize],
            });
            shared.tex.needsUpdate = true;
            this.#lastKey = null; // Invalidate fingerprint so update() emits the quad
            this.update();
            img.src = "data:,";
            img = null;
          },
          { once: true },
        );
        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
      }
    }
    // 6. Segment graphemes (supports compound emojis & nested inline tags) and pack unseen glyphs
    const rootMetrics = getMetrics(style);
    let texDirty = false;
    for (const { node, parent, s } of nodes) {
      const { invRatio, baseline } = parent === el ? rootMetrics : getMetrics(s);
      const parsedFg = SDFLoader.#parseCssColor(s.color);
      const fg0 = parsedFg ? parsedFg[0] : 1.0,
        fg1 = parsedFg ? parsedFg[1] : 1.0,
        fg2 = parsedFg ? parsedFg[2] : 1.0,
        fg3 = parsedFg ? parsedFg[3] : 1.0;
      for (const { segment: ch, index: offset } of SDFLoader.#segmenter.segment(node.nodeValue)) {
        if (!/\S/.test(ch)) continue;
        SDFLoader.#range.setStart(node, offset);
        SDFLoader.#range.setEnd(node, offset + ch.length);
        const r = SDFLoader.#range.getBoundingClientRect();
        if (!r.width) continue;
        const isEm = SDFLoader.#emojiRe.test(ch);
        const fontKey = isEm ? "emoji" : `${s.fontWeight}|${s.fontStyle}|${s.fontFamily}`;
        const key = `${fontKey}|${ch}`;
        let g = shared.glyphs.get(key);
        if (!g && shared.glyphs.size < shared.cols * shared.cols) {
          const i = shared.glyphs.size;
          const ox = (i % shared.cols) * shared.cell;
          const oy = Math.floor(i / shared.cols) * shared.cell;
          if (isEm) {
            ctx.clearRect(0, 0, shared.cell, shared.cell);
            ctx.font = `${shared.sdfSize}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif;`;
            ctx.fillText(ch, shared.buffer, shared.sdfSize + shared.buffer * 0.2);
            const img = ctx.getImageData(0, 0, shared.cell, shared.cell).data;
            // Guard against blank first-run glyph before OS emoji font finishes loading
            let hasPixels = false;
            for (let a = 3; a < img.length; a += 4) {
              if (img[a] > 0) {
                hasPixels = true;
                break;
              }
            }
            if (!hasPixels) continue;
            for (let y = 0; y < shared.cell; y++) {
              shared.data.set(img.subarray(y * shared.cell * 4, (y + 1) * shared.cell * 4), ((oy + y) * shared.atlasSize + ox) * 4);
            }
            g = { width: shared.cell, height: shared.cell, glyphLeft: shared.buffer, glyphTop: shared.sdfSize * 0.85, mode: 1 };
          } else {
            let sdf = shared.sdfs.get(fontKey);
            if (!sdf) {
              sdf = new TinySDF({
                fontSize: shared.sdfSize,
                buffer: shared.buffer,
                radius: shared.buffer,
                fontFamily: s.fontFamily,
                fontWeight: s.fontWeight,
                fontStyle: s.fontStyle,
              });
              shared.sdfs.set(fontKey, sdf);
            }
            g = sdf.draw(ch);
            g.mode = 0;
            for (let y = 0; y < g.height; y++) {
              for (let x = 0; x < g.width; x++) {
                const idx4 = ((oy + y) * shared.atlasSize + ox + x) * 4;
                shared.data[idx4] = shared.data[idx4 + 1] = shared.data[idx4 + 2] = 255;
                shared.data[idx4 + 3] = g.data[y * g.width + x];
              }
            }
          }
          g.uv = [ox / shared.atlasSize, oy / shared.atlasSize, (ox + g.width) / shared.atlasSize, (oy + g.height) / shared.atlasSize];
          shared.glyphs.set(key, g);
          texDirty = true;
        }
        if (g?.uv) {
          const p = toLocalPx(r.left, r.top);
          const [u0, v0, u1, v1] = g.uv;
          const x0 = p.x + (g.glyphLeft - shared.buffer) * invRatio;
          const y0 = p.y + baseline - g.glyphTop * invRatio;
          SDFLoader.#scratch.rgba[0] = fg0;
          SDFLoader.#scratch.rgba[1] = fg1;
          SDFLoader.#scratch.rgba[2] = fg2;
          SDFLoader.#scratch.rgba[3] = fg3;
          pushQuad(x0, y0, x0 + g.width * invRatio, y0 + g.height * invRatio, u0, v0, u1, v1, g.mode, SDFLoader.#scratch.rgba);
        }
      }
    }
    if (texDirty) shared.tex.needsUpdate = true;
    this.geometry.setDrawRange(0, q * 6);
    if (q > 0) {
      this.#posAttr.needsUpdate = true;
      this.#uvAttr.needsUpdate = true;
      this.#colAttr.needsUpdate = true;
    }
  }
  dispose() {
    // Detach shared static index buffer before disposing instance vertex attributes
    this.geometry.setIndex(null);
    this.geometry.dispose();
  }
}

export { doLoad, OPENCVLoader, SDFLoader };
