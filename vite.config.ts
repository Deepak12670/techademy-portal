import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { cpSync, createReadStream, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Serves the MediaPipe face-detection runtime from the portal itself (/mediapipe/wasm) instead of a CDN. */
function mediapipeWasm(): Plugin {
  const src = resolve('node_modules/@mediapipe/tasks-vision/wasm');
  let outDir = 'dist';
  return {
    name: 'mediapipe-wasm',
    configResolved(c) { outDir = c.build.outDir; },
    configureServer(server) {
      server.middlewares.use('/mediapipe/wasm', (req, res, next) => {
        const file = join(src, (req.url ?? '').split('?')[0].replace(/^\/+/, ''));
        if (!file.startsWith(src) || !existsSync(file)) return next();
        res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() { cpSync(src, join(outDir, 'mediapipe/wasm'), { recursive: true }); },
  };
}

// `npm run build` → dist/ (the hosted portal on Vercel).
// `npm run build:single` → dist-single/index.html, one self-contained file (the demo artifact).
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [mediapipeWasm()])],
  publicDir: mode === 'single' ? false : 'public',
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
}));
