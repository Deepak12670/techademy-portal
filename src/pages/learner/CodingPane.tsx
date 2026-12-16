import { CheckCircle2, ChevronDown, Loader2, Play, RotateCcw, TerminalSquare, XCircle } from 'lucide-react';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { actions, codeRunner, type CodeRun } from '../../lib/store';
import { allowedLanguages, LANGUAGE_BY_ID, starterFor } from '../../../shared/languages';
import { browserCanRun } from '../../lib/runner';
import type { Question } from '../../lib/types';
import { cx } from '../../components/ui';

const CodeEditor = lazy(() => import('../../components/CodeEditor'));

const draftKey = (attemptId: string, qid: string, lang: string) => `techademy-code:${attemptId}:${qid}:${lang}`;
const readDraft = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const writeDraft = (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* */ } };

/**
 * The coding platform (right-hand, black): pick a language, write the program, run it against the
 * sample tests or your own input. The answer saved is [language, code]; hidden tests run after submit.
 */
export default function CodingPane({ attemptId, q, saved, active, onSave }: { attemptId: string; q: Question; saved?: string[]; active: boolean; onSave: (lang: string, code: string) => void }) {
  const langs = allowedLanguages(q.coding?.languages);
  const initialLang = saved?.[0] && langs.some((l) => l.id === saved[0]) ? saved[0] : langs.some((l) => l.id === 'python') ? 'python' : langs[0].id;
  const [lang, setLang] = useState(initialLang);
  const [code, setCode] = useState(() => (saved?.[0] === initialLang && saved[1] != null ? saved[1] : readDraft(draftKey(attemptId, q.id, initialLang)) ?? starterFor(initialLang, q.coding?.starter)));
  const [custom, setCustom] = useState(false);
  const [stdin, setStdin] = useState(q.coding?.samples[0]?.input ?? '');
  const [running, setRunning] = useState(false);
  const [out, setOut] = useState<CodeRun | null>(null);

  // save at most every 800 ms while typing, and when leaving the question
  const pending = useRef<{ lang: string; code: string } | null>(null);
  const timer = useRef<number>();
  const flush = () => { window.clearTimeout(timer.current); if (pending.current) { onSave(pending.current.lang, pending.current.code); pending.current = null; } };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);

  const change = (v: string) => {
    setCode(v);
    writeDraft(draftKey(attemptId, q.id, lang), v);
    if (!active) return;
    pending.current = { lang, code: v };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 800);
  };
  const switchLang = (next: string) => {
    flush();
    writeDraft(draftKey(attemptId, q.id, lang), code);
    const v = readDraft(draftKey(attemptId, q.id, next)) ?? starterFor(next, q.coding?.starter);
    setLang(next); setCode(v); setOut(null);
    if (active) onSave(next, v);
  };
  const reset = () => { if (window.confirm('Replace your code with the starting template for this language?')) change(starterFor(lang, q.coding?.starter)); };

  const run = async () => {
    flush();
    setRunning(true); setOut(null);
    const r = await actions.runCode({ attemptId, question: q, language: lang, code, stdin: custom ? stdin : undefined });
    setOut(r); setRunning(false);
  };

  const label = LANGUAGE_BY_ID[lang]?.label ?? lang;
  const canRun = codeRunner() !== 'none' || browserCanRun(lang);
  const passed = out?.results?.filter((x) => x.passed).length ?? 0;
  const judged = out?.results?.filter((x) => x.passed !== null).length ?? 0;

  return (
    <div className="flex min-h-[560px] flex-1 flex-col overflow-hidden rounded-xl bg-black text-slate-100 shadow-card ring-1 ring-black lg:min-h-0" data-testid="coding-pane">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2">
        <label className="relative">
          <span className="sr-only">Language</span>
          <select id="code-language" value={lang} onChange={(e) => switchLang(e.target.value)} disabled={!active}
            className="h-8 appearance-none rounded-md bg-white/10 pl-3 pr-8 text-[13px] font-medium text-white outline-none ring-1 ring-white/15 hover:bg-white/15 focus:ring-2 focus:ring-brand-500 [&>option]:bg-neutral-900">
            {langs.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
          <ChevronDown size={14} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
        </label>
        <span className="text-[11.5px] text-slate-500">{langs.length} language{langs.length === 1 ? '' : 's'} allowed</span>
        <div className="ml-auto flex items-center gap-1.5">
          <button onClick={reset} disabled={!active} className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] text-slate-300 hover:bg-white/10 disabled:opacity-40" title="Start again from the template"><RotateCcw size={14} />Reset</button>
          <button id="code-run" onClick={run} disabled={!active || running || !canRun} className="flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-[13px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50">
            {running ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}{running ? 'Running…' : custom ? 'Run with my input' : 'Run sample tests'}
          </button>
        </div>
      </div>

      {/* editor */}
      <div className="min-h-[260px] flex-1 overflow-hidden">
        <Suspense fallback={<div className="grid h-full place-items-center text-sm text-slate-500"><Loader2 className="animate-spin" /></div>}>
          <CodeEditor value={code} language={lang} onChange={change} readOnly={!active} label={`${label} code for question`} />
        </Suspense>
      </div>

      {/* input + output */}
      <div className="max-h-[45%] min-h-[150px] shrink-0 overflow-y-auto border-t border-white/10 bg-[#0a0a0a] scrollbar-thin scrollbar-dark">
        <div className="flex items-center gap-3 border-b border-white/5 px-3 py-1.5 text-[12px]">
          <span className="flex items-center gap-1.5 font-semibold text-slate-300"><TerminalSquare size={14} />Output</span>
          <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-slate-400">
            <input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} className="h-3.5 w-3.5 rounded border-slate-600 bg-black" />Use my own input
          </label>
        </div>
        {custom && (
          <div className="border-b border-white/5 p-2">
            <textarea id="code-stdin" data-allow-typing value={stdin} onChange={(e) => setStdin(e.target.value)} rows={3} spellCheck={false} placeholder="Input given to your program (standard input)"
              className="w-full resize-y rounded-md bg-black p-2 font-mono text-[12.5px] text-slate-100 outline-none ring-1 ring-white/15 focus:ring-brand-500" />
          </div>
        )}
        <div className="space-y-2 p-3 font-mono text-[12.5px]" aria-live="polite" data-testid="code-output">
          {!out && !running && (
            <p className="font-sans text-[12.5px] text-slate-500">
              {canRun ? 'Press Run to try your program on the sample tests. Hidden tests are run after you submit.' : `${label} cannot run on this portal yet (no code runner is set up). Your code is saved and your proctor marks it.`}
            </p>
          )}
          {running && <p className="flex items-center gap-2 font-sans text-slate-400"><Loader2 size={14} className="animate-spin" />{codeRunner() === 'none' && lang === 'python' ? 'Starting Python in your browser (the first run takes a few seconds)…' : 'Running…'}</p>}
          {out?.error && <p className="whitespace-pre-wrap font-sans text-amber-300">{out.error}</p>}
          {out?.results && (
            <>
              <p className="font-sans text-[11.5px] text-slate-500">{out.engine === 'judge0' ? 'Ran on the code runner' : 'Ran in your browser'}{judged > 0 && <> · <b className={passed === judged ? 'text-emerald-400' : 'text-amber-300'}>{passed}/{judged} sample tests passed</b></>}</p>
              {out.results.map((t, i) => (
                <div key={i} className="rounded-md bg-white/[.04] p-2 ring-1 ring-white/5">
                  <p className="mb-1 flex items-center gap-1.5 font-sans text-[12px] font-semibold">
                    {t.passed === true ? <CheckCircle2 size={14} className="text-emerald-400" /> : t.passed === false ? <XCircle size={14} className="text-red-400" /> : <TerminalSquare size={14} className="text-slate-400" />}
                    <span className={t.passed === true ? 'text-emerald-300' : t.passed === false ? 'text-red-300' : 'text-slate-300'}>
                      {t.expected == null ? 'Your input' : `Sample ${i + 1}: ${t.passed ? 'passed' : t.status === 'timeout' ? 'time limit exceeded' : t.status === 'compile_error' ? 'compilation error' : t.status === 'error' ? 'runtime error' : 'wrong answer'}`}
                    </span>
                    {t.timeMs != null && <span className="ml-auto font-normal text-slate-500">{t.timeMs} ms</span>}
                  </p>
                  <div className={cx('grid gap-2', t.expected != null && 'sm:grid-cols-2')}>
                    <Box title="Your output" text={t.stdout || (t.stderr ? '' : '(nothing printed)')} />
                    {t.expected != null && <Box title="Expected output" text={t.expected} />}
                  </div>
                  {t.stderr && <Box title="Errors" text={t.stderr} tone="err" />}
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Box({ title, text, tone }: { title: string; text: string; tone?: 'err' }) {
  return (
    <div className="min-w-0">
      <p className="font-sans text-[10.5px] uppercase tracking-wide text-slate-500">{title}</p>
      <pre className={cx('mt-0.5 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded bg-black px-2 py-1.5 scrollbar-thin scrollbar-dark', tone === 'err' ? 'text-red-300' : 'text-slate-100')}>{text}</pre>
    </div>
  );
}
