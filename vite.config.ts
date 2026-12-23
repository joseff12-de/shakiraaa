import { defineConfig } from 'vite';

// Relative base: the build works from any folder — itch.io, GitHub Pages, any static host.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 4000 },
  server: { allowedHosts: true },
  preview: { allowedHosts: true },
});
