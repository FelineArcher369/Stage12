import { defineConfig } from 'vite'
import wasm from 'vite-plugin-wasm'
export default defineConfig({
  plugins: [wasm()],
  optimizeDeps: { exclude: ['@dimforge/rapier3d'] },
  build: { target: 'esnext', chunkSizeWarningLimit: 1600 },
})
