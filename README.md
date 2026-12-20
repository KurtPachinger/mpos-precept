# mpos-precept

Imposter DOM rects in THREE. Synthetic event dispatch.

### Usage

```js
import * as MP from "./mp.js";
//const { mpos, View, Utils, } = MP;

// Mode Standalone: Containers and EventListeners
MP.View();

// Mode Proxy
await MP.View({ scene, renderer, camera, controls });
const menu = await MP.Mod.view.add("#my-nav", { depth: 4, dummy: new THREE.Object3D() });
// menu.group is now in scene, positioned and interactive! dummy could set world space

// Add element (and children) to scene
const opts = {
  depth: 32,
  parse: function (script) {
    /*data*/
  },
  grade: null, //append
};
MP.Mod.view.add("main", opts);
```

### Markup Examples

```html
<!-- Precept default -->
<p>atlas cell</p>

<!-- Loads mime as OpenCV to create Paths -->
<img class="mp-loader" src="./Lena.jpg" />

<!-- Loads mime as JSONLoader -->
<object class="mp-loader" data="./Model.json"></object>

<!-- Precept matches CORS and sets CSS3D -->
<div class="mp-native yt">
  <iframe src="//youtube.com/embed/CoerceTaint"></iframe>
</div>

<!-- Precept allows terminal form and terminates allowed div -->
<form class="mp-allow">
  <div class="mp-poster"><a>bake</a></div>
  <div class="mp-poster"><a>bake</a><a>composite</a></div>
  <a>atlas cell</a>
</form>

<!-- Script of comment or template is parsed -->
<!--//_THREE_
  MP.View();
  MP.mpos.mod.add("body")
  MP.Utils.omni("0") // ?
-->
```

### Tools

```js
// Element rect, with current meta
const rect = MP.Utils.omni("0"); // [data-idx|first|last|atlas|other]

// Element depth, to root and from slot
const deep = MP.Utils.march("#host");

// Element helper, to cast hierarchy
const link = MP.Utils.chain("#host", { count: 8, symbol: "last" });
```

### Features

- [Precept Grade](https://github.com/KurtPachinger/mpos-precept/wiki/Process-Flow#precept-grade):
  - Tags allow user to specify node usage. Elements may be ignored, loaded as paths, or updated every frame.
  - Loader supports/converts media types: OpenCV, GIF, MP4, JSON, CSS3D.
  - Texture atlas sets tiered cell area. Interface shows element visibility.
- [Sync Frame](https://github.com/KurtPachinger/mpos-precept/wiki/Process-Flow#sync-frame):
  - inPolar: Limit visible to user viewport
  - css: Styles propagate (matrix, pseudo) for event synthesis
  - time: FPS cues optimize performance
  - differ: Detect active features and reduce frame updates
  - toSVG: Options qualify diverse metadata
