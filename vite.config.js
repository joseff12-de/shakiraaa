import { defineConfig } from 'vite';
const allowedHosts = ['.port.murmur-ports.com'];
export default defineConfig({ base: './', server: { allowedHosts }, preview: { allowedHosts }, build: { target: 'es2022', chunkSizeWarningLimit: 1500 } });
