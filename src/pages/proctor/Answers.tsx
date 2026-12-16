import { CheckCircle2, ChevronDown, FlaskConical, PenLine, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { actions, toast, useStore } from '../../lib/store';
import type { Attempt, Question } from '../../lib/types';
import { objectiveCorrect, TYPE_LABEL } from '../../../shared/grading';
import { LANGUAGE_BY_ID } from '../../../shared/languages';
import { Button, Card, CardHeader, Pill, cx, inputCls } from '../../components/ui';

/** Per-question answers with the correct key, and marking for written and coding answers. */
export function AnswersCard({ attempt: a }: { attempt: Attempt }) {
  const s = useStore();
  const stopped = a.status === 'submitted' || a.status === 'terminated';
  const qs = a.questionOrder.map((id) => s.questions.find((q) => q.id === id)).filter(Boolean) as Question[];
  const manual = qs.filter((q) => q.type === 'descriptive' || q.type === 'coding');
  const unmarked = manual.filter((q) => a.marks?.[q.id]?.awarded == null && (a.answers[q.id] ?? []).some((x) => x.trim())).length;
  const [show, setShow] = useState<'manual' | 'all'>(manual.length ? 'manual' : 'all');
  const [running, setRunning] = useState(false);
  const tried = useRef('');

  const runTests = async (force: boolean) => {
    setRunning(true);
    const err = await actions.gradeCoding(a.id, force);
    setRunning(false);
    if (err && force) toast({ tone: 'warning', title: 'Hidden tests not run', body: err });
    else if (force) toast({ tone: 'success', title: 'Hidden tests run', body: 'Coding marks were updated from the share of tests passed.' });
  };
  // coding answers not graded yet (e.g. the learner closed the page right after submitting): grade them once
  useEffect(() => {
    if (!stopped || tried.current === a.id) return;
    const missing = qs.some((q) => q.type === 'coding' && (a.answers[q.id]?.[1] ?? '').trim() && !a.marks?.[q.id]?.auto && !a.marks?.[q.id]?.by);
    tried.current = a.id;
    if (missing) void runTests(false);
  }, [a.id, stopped]); // eslint-disable-line

  const list = show === 'manual' ? manual : qs;
  return (
    <Card className="mt-5" >
      <CardHeader title="Answers & marking" sub={manual.length ? (unmarked ? `${unmarked} written/coding answer${unmarked === 1 ? '' : 's'} to mark · the score is provisional until then` : 'All written and coding answers are marked') : 'Every question is marked automatically'} right={
        <div className="flex items-center gap-2">
          {qs.some((q) => q.type === 'coding') && stopped && <Button id="run-hidden" size="sm" variant="secondary" disabled={running} onClick={() => runTests(true)}><FlaskConical size={14} />{running ? 'Running…' : 'Run hidden tests'}</Button>}
          {manual.length > 0 && (
            <select value={show} onChange={(e) => setShow(e.target.value as 'manual' | 'all')} className="h-8 rounded-lg bg-white px-2 text-[13px] ring-1 ring-ink-200">
              <option value="manual">To mark ({manual.length})</option>
              <option value="all">All questions ({qs.length})</option>
            </select>
          )}
        </div>
      } />
      <ol className="divide-y divide-ink-100" data-testid="answers">
        {list.map((q) => <AnswerRow key={q.id} q={q} a={a} n={a.questionOrder.indexOf(q.id) + 1} canMark={stopped} />)}
      </ol>
    </Card>
  );
}

function AnswerRow({ q, a, n, canMark }: { q: Question; a: Attempt; n: number; canMark: boolean }) {
  const s = useStore();
  const sel = a.answers[q.id] ?? [];
  const key = s.answerKey[q.id];
  const extra = s.keyExtra[q.id];
  const m = a.marks?.[q.id];
  const manual = q.type === 'descriptive' || q.type === 'coding';
  const ok = manual ? null : objectiveCorrect(q, key, sel);
  const [open, setOpen] = useState(manual);
  const [mark, setMark] = useState(m?.awarded != null ? String(m.awarded) : '');
  const [fb, setFb] = useState(m?.feedback ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setMark(m?.awarded != null ? String(m.awarded) : ''); setFb(m?.feedback ?? ''); }, [m?.awarded, m?.feedback]);

  const optText = (id: string) => q.options.find((o) => o.id === id)?.text ?? id;
  const showSel = () => {
    if (!sel.some((x) => x.trim())) return <span className="italic text-ink-400">Not answered</span>;
    if (q.type === 'single' || q.type === 'multi' || q.type === 'truefalse') return sel.map((id) => `${q.type === 'truefalse' ? '' : id + '. '}${optText(id)}`).join(' · ');
    return sel[0];
  };
  const showKey = () => {
    if (!key?.length) return '—';
    if (q.type === 'numeric') return key[0] + (key[1] && +key[1] ? ` (± ${key[1]})` : '');
    if (q.type === 'fill') return key.join(' / ');
    return key.map((id) => `${q.type === 'truefalse' ? '' : id + '. '}${optText(id)}`).join(' · ');
  };
  const save = async () => {
    const v = Number(mark);
    if (mark.trim() === '' || !Number.isFinite(v)) { toast({ tone: 'warning', title: 'Enter the marks' }); return; }
    setBusy(true);
    const err = await actions.markAnswer(a.id, q.id, v, fb);
    setBusy(false);
    if (err) toast({ tone: 'danger', title: 'Marks not saved', body: err });
    else toast({ tone: 'success', title: `Q${n} marked`, body: `${v} of ${q.marks}` });
  };

  return (
    <li className="px-4 py-3" data-qid={q.id}>
      <button className="flex w-full items-start gap-3 text-left" onClick={() => setOpen((o) => !o)}>
        <span className="mt-0.5 w-7 shrink-0 font-mono text-[13px] text-ink-500">Q{n}</span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <Pill tone={manual ? 'violet' : 'slate'}>{TYPE_LABEL[q.type]}</Pill>
            <span className="text-[12px] text-ink-500">{q.domain} · {q.marks} mark{q.marks === 1 ? '' : 's'}</span>
          </span>
          <span className="mt-1 line-clamp-2 block text-[14px] text-ink-800">{q.text}</span>
        </span>
        <span className="shrink-0 text-right text-[13px]">
          {manual ? (m?.awarded != null ? <span className="font-semibold text-ink-900">{m.awarded}/{q.marks}{m.by ? '' : ' (auto)'}</span> : <Pill tone="amber">To mark</Pill>)
            : ok ? <span className="inline-flex items-center gap-1 font-medium text-emerald-600"><CheckCircle2 size={14} />{q.marks}/{q.marks}</span>
            : <span className="inline-flex items-center gap-1 font-medium text-red-600"><XCircle size={14} />0/{q.marks}</span>}
        </span>
        <ChevronDown size={16} className={cx('mt-0.5 shrink-0 text-ink-400 transition', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="ml-10 mt-3 space-y-3 text-[13.5px]">
          {q.type === 'coding' ? (
            <div>
              <p className="mb-1 text-[12px] font-medium text-ink-500">Learner's code · {LANGUAGE_BY_ID[sel[0]]?.label ?? sel[0] ?? '—'}</p>
              {sel[1]?.trim() ? <pre className="max-h-80 overflow-auto rounded-lg bg-black p-3 font-mono text-[12.5px] leading-relaxed text-slate-100">{sel[1]}</pre> : <p className="italic text-ink-400">No code submitted</p>}
            </div>
          ) : (
            <div className={cx('grid gap-2', !manual && 'sm:grid-cols-2')}>
              <div className="rounded-lg bg-ink-50 p-2.5"><p className="text-[12px] font-medium text-ink-500">Learner's answer</p><p className="mt-0.5 whitespace-pre-wrap text-ink-900">{showSel()}</p></div>
              {!manual && <div className="rounded-lg bg-emerald-50 p-2.5"><p className="text-[12px] font-medium text-emerald-700">Correct answer</p><p className="mt-0.5 text-ink-900">{showKey()}</p></div>}
            </div>
          )}
          {q.type === 'descriptive' && extra?.model && <div className="rounded-lg bg-emerald-50 p-2.5"><p className="text-[12px] font-medium text-emerald-700">Model answer / marking guide</p><p className="mt-0.5 whitespace-pre-wrap text-ink-900">{extra.model}</p></div>}
          {q.type === 'coding' && (
            <div className="rounded-lg p-2.5 ring-1 ring-ink-200">
              <p className="text-[12px] font-medium text-ink-500">Hidden tests ({extra?.tests?.length ?? 0})</p>
              {m?.auto ? (
                <>
                  <p className="mt-0.5 font-medium text-ink-900">{m.auto.passed} of {m.auto.total} passed <span className="font-normal text-ink-500">· {m.auto.engine === 'judge0' ? 'code runner' : 'browser'} · {new Date(m.auto.at).toLocaleTimeString()}</span></p>
                  {m.auto.detail && <div className="mt-1.5 flex flex-wrap gap-1">{m.auto.detail.map((d, i) => <Pill key={i} tone={d.status === 'passed' ? 'green' : 'red'}>Test {i + 1}: {d.status}{d.time != null ? ` · ${Math.round(d.time)} ms` : ''}</Pill>)}</div>}
                </>
              ) : <p className="mt-0.5 text-ink-600">Not run. {sel[1]?.trim() ? 'Use “Run hidden tests”, or mark it yourself below (needed for languages the portal cannot run).' : ''}</p>}
            </div>
          )}
          {manual && canMark && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg bg-violet-50/60 p-2.5 ring-1 ring-violet-100" data-allow-typing>
              <label className="text-[12px] font-medium text-ink-600">Marks (0–{q.marks})
                <input aria-label={`Marks for Q${n}`} className={cx(inputCls, 'mt-0.5 block w-24')} type="number" min={0} max={q.marks} step={0.5} value={mark} onChange={(e) => setMark(e.target.value)} />
              </label>
              <label className="min-w-[200px] flex-1 text-[12px] font-medium text-ink-600">Feedback (optional)
                <input className={cx(inputCls, 'mt-0.5 block')} value={fb} maxLength={500} onChange={(e) => setFb(e.target.value)} placeholder="Shown with the result" />
              </label>
              <Button size="sm" disabled={busy} onClick={save}><PenLine size={14} />{m?.by ? 'Update marks' : 'Save marks'}</Button>
              {m?.by && <span className="w-full text-[12px] text-ink-500">Marked by {m.by}</span>}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
