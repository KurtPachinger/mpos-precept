import * as MP from "./mp.js";

window.MP = MP;

if (import.meta.env.DEV) {
  import("./mpos_test.js");
}

//
// Load template
const uri = "xml_suite.html";
MP.mpos.fnVar("load", uri, { io: "xml", node: "main" }).then((fetch) => {
  // Options may set Proxy (scene,camera,renderer) and config
  const options = {};
  if (uri === "xml_adslot.html") {
    // Proxy {scene, camera, renderer}
    // or (new) init options configurations
    options.config = {
      camera: "Orthographic",
      //renderer: document.querySelector('#adspace')
    };
  }

  // init with event listeners
  MP.mpos.init(options).then((res) => {
    // Add DOM content (and run inline scripts)
    MP.mpos.mod.add();
  });
});

//
// User events (native or synthetic)
document.body.addEventListener(
  "click",
  (e) => {
    const target = e.target;
    if (!["mp"].includes(e.target.id)) {
      target.classList.toggle("active");
    }

    if (target.nodeName === "VIDEO") {
      if (target.paused) target.play();
      else target.pause();
    }
  },
  false,
);
