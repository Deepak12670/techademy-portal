/**
 * Runs JavaScript and Python inside the learner's browser, in a Web Worker with a time limit.
 * Used when no code runner (Judge0) is configured, and in the stand-alone demo. Every result
 * says where it ran. Other languages need the code runner.
 */
export interface RunResult {
  stdout: string;
  stderr: string;
  status: 'ok' | 'error' | 'timeout' | 'compile_error' | 'unavailable';
  timeMs?: number;
  engine: 'judge0' | 'browser';
}

const TIME_LIMIT_MS = 6000;

const JS_WORKER = `
self.onmessage = async (e) => {
  const { code, stdin } = e.data;
  let out = '', err = '';
  const fmt = (a) => a.map((x) => typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })()).join(' ');
  const con = { log: (...a) => { out += fmt(a) + '\\n'; }, info: (...a) => { out += fmt(a) + '\\n'; }, warn: (...a) => { err += fmt(a) + '\\n'; }, error: (...a) => { err += fmt(a) + '\\n'; } };
  const lines = stdin.replace(/\\r\\n?/g, '\\n').split('\\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const handlers = { line: [], close: [], data: [], end: [] };
  const rl = { on(ev, cb) { (handlers[ev] = handlers[ev] || []).push(cb); return rl; }, close() {}, question(_q, cb) { cb(lines.shift() ?? ''); } };
  class Exit extends Error {}
  const proc = {
    stdin: { on(ev, cb) { (handlers[ev === 'readable' ? 'data' : ev] = handlers[ev === 'readable' ? 'data' : ev] || []).push(cb); return proc.stdin; }, setEncoding() {}, resume() {}, read() { return null; } },
    stdout: { write: (s) => { out += String(s); return true; } }, stderr: { write: (s) => { err += String(s); return true; } },
    argv: ['node', 'main.js'], env: {}, exit: () => { throw new Exit(); }, platform: 'browser', hrtime: { bigint: () => BigInt(Math.round(performance.now() * 1e6)) },
  };
  const req = (m) => {
    if (m === 'fs') return { readFileSync: () => stdin };
    if (m === 'readline') return { createInterface: () => rl };
    if (m === 'util' || m === 'os' || m === 'path') return {};
    throw new Error('Cannot use module "' + m + '" here');
  };
  const t0 = performance.now();
  try {
    const mod = { exports: {} };
    await new Function('console', 'require', 'process', 'module', 'exports', code)(con, req, proc, mod, mod.exports);
    for (const cb of handlers.data) cb(stdin);
    for (const cb of handlers.end) cb();
    for (const l of lines) for (const cb of handlers.line) cb(l);
    for (const cb of handlers.close) cb();
    await new Promise((r) => setTimeout(r, 20));
  } catch (x) {
    if (!(x instanceof Exit)) err += (x && x.stack ? String(x.stack).split('\\n').slice(0, 3).join('\\n') : String(x)) + '\\n';
  }
  self.postMessage({ out, err, ms: Math.round(performance.now() - t0) });
};`;

const PY_WORKER = (base: string) => `
import { loadPyodide } from '${base}pyodide.mjs';
const ready = loadPyodide({ indexURL: '${base}' });
self.onmessage = async (e) => {
  const { code, stdin } = e.data;
  let py;
  try { py = await ready; } catch (x) { self.postMessage({ out: '', err: 'Python could not start in this browser: ' + x, ms: 0, unavailable: true }); return; }
  let out = '', err = '', given = false;
  const d1 = new TextDecoder(), d2 = new TextDecoder();
  py.setStdin({ stdin: () => { if (given) return undefined; given = true; return stdin; }, autoEOF: true });
  py.setStdout({ write: (b) => { out += d1.decode(b, { stream: true }); return b.length; } });
  py.setStderr({ write: (b) => { err += d2.decode(b, { stream: true }); return b.length; } });
  const ns = py.globals.get('dict')();
  const t0 = performance.now();
  try { await py.runPythonAsync(code, { globals: ns }); }
  catch (x) { const m = String(x && x.message || x).split('\\n'); const i = m.findIndex((l) => l.includes('File "<exec>"')); err += (i >= 0 ? m.slice(i) : m.slice(-3)).join('\\n'); }
  try { py.runPython('import sys\\nsys.stdout.flush()\\nsys.stderr.flush()'); } catch {}
  ns.destroy();
  self.postMessage({ out, err, ms: Math.round(performance.now() - t0) });
};`;

/** Where Pyodide is served from: the portal hosts its own copy; the single-file demo uses the CDN. */
const PY_BASE = import.meta.env.MODE === 'single' ? 'https://cdn.jsdelivr.net/npm/pyodide@314.0.8/' : new URL('pyodide/', location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '')).href;

let pyWorker: Worker | null = null;
let pyLoaded = false;

function makeWorker(src: string, module: boolean) {
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  return new Worker(url, module ? { type: 'module' } : undefined);
}

function once(w: Worker, msg: unknown, limit: number): Promise<{ out: string; err: string; ms: number; unavailable?: boolean } | 'timeout'> {
  return new Promise((resolve) => {
    const t = window.setTimeout(() => resolve('timeout'), limit);
    w.onmessage = (e) => { window.clearTimeout(t); resolve(e.data); };
    w.onerror = (e) => { window.clearTimeout(t); resolve({ out: '', err: e.message || 'The program could not run.', ms: 0 }); };
    w.postMessage(msg);
  });
}

export const browserCanRun = (lang: string) => lang === 'javascript' || lang === 'python';

export async function runInBrowser(lang: string, code: string, stdin: string): Promise<RunResult> {
  if (lang === 'javascript') {
    let w: Worker;
    try { w = makeWorker(JS_WORKER, false); } catch { return { stdout: '', stderr: 'This browser blocked the code runner.', status: 'unavailable', engine: 'browser' }; }
    const r = await once(w, { code, stdin }, TIME_LIMIT_MS);
    w.terminate();
    if (r === 'timeout') return { stdout: '', stderr: `Stopped after ${TIME_LIMIT_MS / 1000} seconds (time limit).`, status: 'timeout', engine: 'browser' };
    return { stdout: r.out, stderr: r.err, status: r.err && !r.out ? 'error' : 'ok', timeMs: r.ms, engine: 'browser' };
  }
  if (lang === 'python') {
    try { pyWorker ??= makeWorker(PY_WORKER(PY_BASE), true); } catch { return { stdout: '', stderr: 'This browser blocked the code runner.', status: 'unavailable', engine: 'browser' }; }
    // the first run downloads Python (about 10 MB) once; later runs are quick
    const r = await once(pyWorker, { code, stdin }, pyLoaded ? TIME_LIMIT_MS : 60_000);
    if (r === 'timeout') { pyWorker.terminate(); pyWorker = null; pyLoaded = false; return { stdout: '', stderr: `Stopped after ${(pyLoaded ? TIME_LIMIT_MS : 60_000) / 1000} seconds (time limit).`, status: 'timeout', engine: 'browser' }; }
    if (r.unavailable) { pyWorker.terminate(); pyWorker = null; return { stdout: '', stderr: r.err, status: 'unavailable', engine: 'browser' }; }
    pyLoaded = true;
    return { stdout: r.out, stderr: r.err, status: r.err && !r.out ? 'error' : 'ok', timeMs: r.ms, engine: 'browser' };
  }
  return { stdout: '', stderr: 'This language needs the code runner.', status: 'unavailable', engine: 'browser' };
}
