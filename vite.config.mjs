import { defineConfig } from "vite";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: "/mpos-precept/",
  resolve: {
    alias: {
      "three/webgpu": path.resolve(__dirname, "src/vendor/three/build/three.webgpu.js"),
      "three/tsl": path.resolve(__dirname, "src/vendor/three/build/three.tsl.js"),
      "three/addons": path.resolve(__dirname, "src/vendor/three/examples/jsm"),
      three: path.resolve(__dirname, "src/vendor/three/build/three.module.js"),
    },
  },
  optimizeDeps: {
    include: ["/src/vendor/html-to-image.js"],
  },
});
