import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const stamp = new Date();
const pad = (n) => String(n).padStart(2, '0');
const APP_VERSION = `${stamp.getUTCFullYear()}.${pad(stamp.getUTCMonth() + 1)}.${pad(stamp.getUTCDate())}-${pad(stamp.getUTCHours())}${pad(stamp.getUTCMinutes())}`;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false
  }
});
