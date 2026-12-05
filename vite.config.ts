import { defineConfig } from 'vite';

// GitHub Pages project site: https://<user>.github.io/PKPilot0024/
export default defineConfig({
  // Relative base: works on GitHub Pages (/PKPilot0024/) and from a plain
  // static server or file:// export of dist/.
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: true,
  },
  server: {
    host: true,
    port: 5174,
  },
  preview: {
    host: true,
    port: 4174,
  },
});
