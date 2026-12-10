import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Build stamp for the home screen: package version with the commit count as the patch number, short commit and build time.
const git = c => { try { return execSync('git ' + c, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { return ''; } };
const [major, minor] = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')).version.split('.');
const BUILD = { version: `${major}.${minor}.${git('rev-list --count HEAD') || 0}`, commit: git('rev-parse --short HEAD'), date: new Date().toISOString() };

// Relative base so the build works on GitHub Pages under /zwift-arpg/ and anywhere else.
// Pages: the ARPG at the root, the original pedal-driven demo at /pedal/, the asset gallery at /gallery/, the map viewer at /maps/,
// the next-phase prototype at /proto/ (docs/next-phase.md), the art-style tests at /style/, the movement demos at /motion/, the spark movement sandbox at /spark/, the look test at /look/, the boss fight test at /boss/, the terrain test at /terrain/, the world tests for the casual direction at /worlds/.
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(BUILD) },
  server: { host: true },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), pedal: resolve(__dirname, 'pedal/index.html'), gallery: resolve(__dirname, 'gallery/index.html'), maps: resolve(__dirname, 'maps/index.html'), proto: resolve(__dirname, 'proto/index.html'), style: resolve(__dirname, 'style/index.html'), motion: resolve(__dirname, 'motion/index.html'), spark: resolve(__dirname, 'spark/index.html'), look: resolve(__dirname, 'look/index.html'), boss: resolve(__dirname, 'boss/index.html'), terrain: resolve(__dirname, 'terrain/index.html'), worlds: resolve(__dirname, 'worlds/index.html') } },
  },
});
