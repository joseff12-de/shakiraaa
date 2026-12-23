import { defineConfig } from 'vite'

// Relative base, so the build runs from any folder: itch.io, GitHub Pages, a plain static host.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 1200 } })
