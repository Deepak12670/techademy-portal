import { LANGUAGES, LANGUAGE_BY_ID } from '../../shared/languages.js';
import { outputsMatch } from '../../shared/grading.js';

/**
 * The code runner: Judge0 (https://judge0.com), self-hosted or the hosted Judge0 CE on RapidAPI.
 *   JUDGE0_URL  e.g. https://judge0-ce.p.rapidapi.com  or  https://judge0.your-domain.com
 *   JUDGE0_KEY  RapidAPI key (for rapidapi.com URLs) or the X-Auth-Token of a self-hosted server (optional)
 * Learners' code never runs on the portal's own servers.
 */
export const judge0Configured = () => !!process.env.JUDGE0_URL;
const base = () => process.env.JUDGE0_URL!.replace(/\/+$/, '');

function headers(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = process.env.JUDGE0_KEY;
  if (key) {
    if (/rapidapi\.com/i.test(base())) { h['X-RapidAPI-Key'] = key; h['X-RapidAPI-Host'] = new URL(base()).host; }
    else h['X-Auth-Token'] = key;
  }
  return h;
}

let langCache: { at: number; ids: Record<string, number> } | null = null;
/** The runner's id for a language: its newest version matching the name, or the usual Judge0 CE id. */
async function languageId(lang: string): Promise<number> {
  if (!langCache || Date.now() - langCache.at > 3600_000) {
    const ids: Record<string, number> = {};
    try {
      const res = await fetch(base() + '/languages', { headers: headers() });
      const list = (await res.json()) as { id: number; name: string }[];
      for (const l of LANGUAGES) {
        const m = list.filter((x) => l.judge0.test(x.name)).sort((a, b) => b.id - a.id)[0];
        if (m) ids[l.id] = m.id;
      }
    } catch { /* fall back to the usual ids */ }
    langCache = { at: Date.now(), ids };
  }
  return langCache.ids[lang] ?? LANGUAGE_BY_ID[lang]?.fallbackId ?? 71;
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const unb64 = (s?: string | null) => (s ? Buffer.from(s, 'base64').toString('utf8') : '');

export interface Run { stdout: string; stderr: string; status: 'ok' | 'error' | 'timeout' | 'compile_error'; statusText: string; timeMs?: number }

export async function runOne(lang: string, code: string, stdin: string): Promise<Run> {
  const res = await fetch(base() + '/submissions?base64_encoded=true&wait=true', {
    method: 'POST', headers: headers(),
    body: JSON.stringify({ language_id: await languageId(lang), source_code: b64(code), stdin: b64(stdin), cpu_time_limit: 5, wall_time_limit: 10, memory_limit: 256000 }),
  });
  if (!res.ok) throw new Error(`Code runner error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const r = (await res.json()) as { stdout?: string; stderr?: string; compile_output?: string; message?: string; status?: { id: number; description: string }; time?: string };
  const id = r.status?.id ?? 13;
  const status: Run['status'] = id === 3 || id === 4 ? 'ok' : id === 5 ? 'timeout' : id === 6 ? 'compile_error' : 'error';
  return {
    stdout: unb64(r.stdout), stderr: [unb64(r.compile_output), unb64(r.stderr), unb64(r.message)].filter(Boolean).join('\n'),
    status, statusText: r.status?.description ?? 'Unknown', timeMs: r.time ? Math.round(Number(r.time) * 1000) : undefined,
  };
}

export interface TestRun extends Run { input: string; expected: string | null; passed: boolean | null }

/** Runs the program once per test (4 at a time) and compares the output with the expected output. */
export async function runTests(lang: string, code: string, tests: { input: string; output: string | null }[]): Promise<TestRun[]> {
  const out: TestRun[] = new Array(tests.length);
  let next = 0;
  const worker = async () => {
    while (next < tests.length) {
      const i = next++;
      const t = tests[i];
      let r: Run;
      try { r = await runOne(lang, code, t.input); } catch (e) { r = { stdout: '', stderr: (e as Error).message, status: 'error', statusText: 'Runner error' }; }
      out[i] = { ...r, input: t.input, expected: t.output, passed: t.output == null ? null : r.status === 'ok' && outputsMatch(r.stdout, t.output) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, tests.length) }, worker));
  return out;
}
