import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { cpSync, createReadStream, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Serves runtimes from the portal itself instead of a CDN:
 *  /mediapipe/wasm: the face-detection runtime
 *  /pyodide: Python for running learners' code in the browser (when no code runner is configured)
 */
function localRuntime(name: string, from: string, mount: string, only?: string[]): Plugin {
  const src = resolve(from);
  let outDir = 'dist';
  const type = (f: string) => (f.endsWith('.wasm') ? 'application/wasm' : f.endsWith('.json') ? 'application/json' : f.endsWith('.zip') ? 'application/zip' : 'text/javascript');
  return {
    name,
    configResolved(c) { outDir = c.build.outDir; },
    configureServer(server) {
      server.middlewares.use(mount, (req, res, next) => {
        const file = join(src, (req.url ?? '').split('?')[0].replace(/^\/+/, ''));
        if (!file.startsWith(src) || !existsSync(file)) return next();
        res.setHeader('Content-Type', type(file));
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      const dest = join(outDir, mount);
      if (!only) cpSync(src, dest, { recursive: true });
      else { mkdirSync(dest, { recursive: true }); only.forEach((f) => cpSync(join(src, f), join(dest, f))); }
    },
  };
}
const mediapipeWasm = () => localRuntime('mediapipe-wasm', 'node_modules/@mediapipe/tasks-vision/wasm', '/mediapipe/wasm');
const pyodide = () => localRuntime('pyodide', 'node_modules/pyodide', '/pyodide', ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']);

// `npm run build` → dist/ (the hosted portal on Vercel).
// `npm run build:single` → dist-single/index.html, one self-contained file (the demo artifact).
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [mediapipeWasm(), pyodide()])],
  publicDir: mode === 'single' ? false : 'public',
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
}));
