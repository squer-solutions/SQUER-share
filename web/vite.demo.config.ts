// Clickable demo with sample data as one self-contained HTML file (npm run build:demo → dist-demo/).
// Replaces router and mail by demo modules; the production build (vite.config.ts) never includes them.
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const demo = (file: string) => fileURLToPath(new URL(`./demo/${file}`, import.meta.url));

export default defineConfig({
  root: 'demo',
  base: './',
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^\.\.\/lib\/router\.js$/, replacement: demo('router.ts') },
      { find: /^\.\/lib\/router\.js$/, replacement: demo('router.ts') },
      { find: /^\.\.\/lib\/mail\.js$/, replacement: demo('mail.ts') },
      { find: /^\.\.\/lib\/portal\.js$/, replacement: demo('portal.ts') },
      { find: /^\.\.\/lib\/opener\.js$/, replacement: demo('opener.ts') },
    ],
  },
  server: { fs: { allow: ['..', '../../api'] } },
  build: {
    outDir: '../dist-demo',
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    modulePreload: false,
  },
});
