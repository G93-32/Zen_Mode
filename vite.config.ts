import { defineConfig } from 'vite';

// Relative base so the build works from any static host or sub-folder (e.g. GitHub Pages).
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
});
