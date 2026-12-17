import { defineConfig } from 'vite'
import wasm from 'vite-plugin-wasm'
export default defineConfig({
  plugins: [wasm()],
  optimizeDeps: { exclude: ['@dimforge/rapier3d'] },
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        // Reuse the baked geometry between code updates.
        manualChunks(id) {
          if (id.endsWith('/src/stone.json') || id.endsWith('/src/mirror.json')) return 'stage-meshes'
        },
      },
    },
  },
})
