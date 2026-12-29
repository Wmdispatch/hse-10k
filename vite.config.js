import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The version is the time of the last change to the app itself, so the website and an APK built from the
// same code have the same version, and a change to other files does not make phones download an update.
const git = (args) => execSync(`git ${args}`, { encoding: 'utf8' }).trim();
function buildTime() {
  let shallow = false;
  try {
    shallow = git('rev-parse --is-shallow-repository') === 'true';
    const t = Number(git('log -1 --first-parent --format=%ct -- src public index.html package.json package-lock.json vite.config.js'));
    if (t && !shallow) return t;
  } catch { /* no git here */ }
  if (shallow && process.env.CI) throw new Error('Check out the full git history (fetch-depth: 0): the app version comes from it.');
  return Math.floor(Date.now() / 1000);
}
const BUILD = buildTime();
const stamp = new Date(BUILD * 1000);
const pad = (n) => String(n).padStart(2, '0');
const APP_VERSION = `${stamp.getUTCFullYear()}.${pad(stamp.getUTCMonth() + 1)}.${pad(stamp.getUTCDate())}-${pad(stamp.getUTCHours())}${pad(stamp.getUTCMinutes())}`;

const versionFile = {
  name: 'version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: BUILD }) });
  }
};

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION), __APP_BUILD__: JSON.stringify(String(BUILD)) },
  plugins: [react(), versionFile],
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false
  }
});
