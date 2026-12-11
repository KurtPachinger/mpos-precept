import { defineConfig } from 'vite'

export default defineConfig({
  base: '/mpos-precept/',
  optimizeDeps: {
    include: ['/src/vendor/html-to-image.js']
  }
})
