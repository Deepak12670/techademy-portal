import {
  AlertTriangle, ArrowLeft, CalendarPlus, Copy, Megaphone, BookOpen, CalendarClock, CheckCircle2, ChevronRight, Clock, Download, FileSpreadsheet, Plus, Radio, Settings2, Shuffle, Trash2, Upload, Users,
} from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { actions, applyPlan, me, planProblem, toast, useStore, windowAt, type BatchTab, type State } from '../../lib/store';
import type { Exam, ExamSlot, User } from '../../lib/types';
import { ProctorShell } from '../../components/Shell';
import { Button, Empty, Field, Modal, Pill, Tabs, cx, fmtDate, inputCls } from '../../components/ui';
import { QuestionBank } from '../staff/QuestionBank';
import { AnnounceModal } from '../../components/proctor';
import { readTable, TABLE_FILE_ACCEPT } from '../../lib/questionFiles';
import { parseSchedule, scheduleTemplate, splitEvenly, type PlannedExam } from '../../lib/scheduleImport';

/* ------------------------------------------------------------------ time */
/** "2d 4h", "1h 12m", "12m 05s" */
export function fmtLeft(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}
/** "02:15:08" */
const clock = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((x) => String(x).padStart(2, '0')).join(':'); };

/** "2 hours 15 minutes left." for an announcement */
export function leftSentence(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60000)), h = Math.floor(m / 60), r = m % 60;
  const part = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (m < 1) return 'Less than a minute left. Submit your exam now.';
  return `${h ? part(h, 'hour') + (r ? ' ' + part(r, 'minute') : '') : part(r, 'minute')} left until the exam closes.`;
}

type Phase = { key: 'running' | 'over' | 'upcoming' | 'passed' | 'closed' | 'draft'; label: string; tone: 'red' | 'amber' | 'blue' | 'slate' | 'green'; left?: number; pct?: number };

/** Where an exam is in its window (or its current slot), and how much time is left. */
export function phaseOf(e: Exam, now: number): Phase {
  const open = windowAt(e.date, e.windowStart), close = windowAt(e.date, e.windowEnd);
  if (e.status === 'closed') return { key: 'closed', label: 'Closed', tone: 'slate' };
  if (e.status === 'live') {
    const slot = e.slots?.find((x) => now >= windowAt(e.date, x.start) && now < windowAt(e.date, x.end));
    if (slot) {
      const a = windowAt(e.date, slot.start), b = windowAt(e.date, slot.end);
      return { key: 'running', label: `${slot.label} · ${clock(b - now)} left`, tone: 'red', left: b - now, pct: ((now - a) / (b - a)) * 100 };
    }
    const next = e.slots?.map((x) => windowAt(e.date, x.start)).filter((t) => t > now).sort((x, y) => x - y)[0];
    if (next) return { key: 'upcoming', label: `Next slot in ${fmtLeft(next - now)}`, tone: 'blue', left: next - now };
    if (now < close) return { key: 'running', label: `${clock(close - now)} left`, tone: 'red', left: close - now, pct: Math.min(100, Math.max(0, ((now - open) / (close - open)) * 100)) };
    return { key: 'over', label: 'Window ended', tone: 'amber' };
  }
  if (now < open) return { key: e.status === 'draft' ? 'draft' : 'upcoming', label: `Starts in ${fmtLeft(open - now)}`, tone: e.status === 'draft' ? 'slate' : 'blue', left: open - now };
  return { key: 'passed', label: now < close ? 'Window open · not live yet' : 'Window passed', tone: 'amber' };
}
const ORDER: Record<Phase['key'], number> = { running: 0, over: 1, passed: 2, upcoming: 3, draft: 4, closed: 5 };

const batchesOf = (s: State) => [...new Set([...s.users.filter((x) => x.role === 'learner').map((x) => x.batch ?? ''), ...s.exams.map((e) => e.batch)].filter(Boolean))].sort();
const learnersOf = (s: State, b: string) => s.users.filter((x) => x.role === 'learner' && x.batch === b).sort((x, y) => x.name.localeCompare(y.name));
const sortExams = (exams: Exam[], now: number) => exams.map((e) => ({ e, p: phaseOf(e, now) })).sort((x, y) => ORDER[x.p.key] - ORDER[y.p.key] || windowAt(x.e.date, x.e.windowStart) - windowAt(y.e.date, y.e.windowStart));
const canPlan = (u: User, e: Exam) => (u.role === 'admin' || e.proctorIds.includes(u.id)) && (e.status === 'draft' || e.status === 'scheduled');

/* ------------------------------------------------------------- list page */
export default function Batches() {
  const s = useStore();
  const batches = batchesOf(s);
  const [batch, setBatch] = useState<string>('all');
  const shown = batch === 'all' ? batches : batches.filter((b) => b === batch);
  const open = (b: string, tab?: BatchTab, examId?: string) => actions.navigate({ name: 'proctor-batch', batch: b, tab, examId });
  const [planFor, setPlanFor] = useState<{ batch: string; source?: string } | null>(null);

  return (
    <ProctorShell active="batches">
      <div className="mx-auto max-w-[1400px] px-4 py-6 lg:px-6">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-semibold tracking-tight text-ink-900">Batches</h1>
            <p className="mt-1 text-sm text-ink-500">Pick a batch to see its exams and how much time is left. Open a batch to plan its exams: day, times and slots, exam rules, a schedule file and questions.</p>
          </div>
          <Button variant="secondary" onClick={() => actions.navigate({ name: 'proctor-questions' })}><BookOpen size={15} />Question bank</Button>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2" data-testid="batch-filter">
          <Tabs<string> value={batch} onChange={setBatch} items={[
            { value: 'all', label: 'All batches', count: batches.length },
            ...batches.map((b) => ({ value: b, label: b, count: learnersOf(s, b).length })),
          ]} />
        </div>
        {!shown.length ? <Empty icon={<Users />} title="No batches yet" body="Batches come from the learners the admin adds." /> : (
          <div className="mt-5 space-y-5">
            {shown.map((b) => {
              const exams = sortExams(s.exams.filter((e) => e.batch === b), s.now);
              const n = learnersOf(s, b).length;
              return (
                <section key={b} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-ink-200" data-testid={`batch-${b}`}>
                  <header className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-5 py-3.5">
                    <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-50 text-brand-600"><Users size={17} /></div>
                    <button onClick={() => open(b)} className="min-w-0 flex-1 text-left">
                      <h2 className="text-[16px] font-semibold text-ink-900 hover:text-brand-700">{b}</h2>
                      <p className="text-[12.5px] text-ink-500">{n} learner{n === 1 ? '' : 's'} · {exams.length} exam{exams.length === 1 ? '' : 's'}</p>
                    </button>
                    <Button size="sm" variant="secondary" onClick={() => setPlanFor({ batch: b })} data-testid="plan-exam-btn"><CalendarPlus size={15} />Plan exam</Button>
                    <Button size="sm" onClick={() => open(b)} data-testid="open-batch"><Settings2 size={15} />Open batch<ChevronRight size={15} /></Button>
                  </header>
                  {!exams.length ? <p className="px-5 py-6 text-sm text-ink-500">No exams for this batch yet. Open the batch to plan one.</p> : (
                    <ul className="divide-y divide-ink-100">{exams.map(({ e, p }) => <ExamRow key={e.id} e={e} p={p} s={s} onPlan={() => open(b, 'plan', e.id)} onCopy={() => setPlanFor({ batch: b, source: e.id })} />)}</ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
      {planFor && <PlanExamModal batch={planFor.batch} source={planFor.source} onClose={() => setPlanFor(null)} />}
    </ProctorShell>
  );
}

function ExamRow({ e, p, s, onPlan, onCopy }: { e: Exam; p: Phase; s: State; onPlan?: () => void; onCopy?: () => void }) {
  const u = me(s)!;
  const at = Object.values(s.attempts).filter((a) => a.examId === e.id);
  const writing = at.filter((a) => a.status === 'in_progress' || a.status === 'disconnected').length;
  const done = at.filter((a) => a.status === 'submitted' || a.status === 'terminated').length;
  const [ann, setAnn] = useState<string | null>(null);
  return (
    <li className="px-5 py-3.5" data-testid="batch-exam" data-exam={e.id}>
      {ann !== null && <AnnounceModal examId={e.id} open initial={ann} onClose={() => setAnn(null)} count={writing} />}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="min-w-[260px] flex-1">
          <p className="font-medium text-ink-900">{e.title}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-500">
            <span className="font-mono">{e.code}</span>
            <span className="flex items-center gap-1"><CalendarClock size={13} />{fmtDate(e.date)} · {e.windowStart}–{e.windowEnd}</span>
            <span>· {e.durationMin} min</span>
            {e.status === 'live' && <span>· {writing} writing · {done} submitted</span>}
          </p>
        </div>
        <div className="w-[240px]">
          <span data-testid="time-left" className={cx('inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[13px] font-semibold tabular-nums ring-1',
            p.tone === 'red' ? 'bg-red-50 text-red-700 ring-red-200' : p.tone === 'blue' ? 'bg-brand-50 text-brand-700 ring-brand-200' : p.tone === 'amber' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-ink-50 text-ink-600 ring-ink-200')}>
            {p.key === 'running' ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-600" /> : <Clock size={13} />}{p.label}
          </span>
          {p.pct !== undefined && <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-100"><div className="h-full rounded-full bg-red-500" style={{ width: `${p.pct}%` }} /></div>}
        </div>
        <Pill tone={e.status === 'live' ? 'red' : e.status === 'scheduled' ? 'blue' : 'slate'} className="capitalize">{e.status}</Pill>
        <div className="ml-auto flex items-center gap-2">
          {p.key === 'running' && p.left !== undefined && <Button size="sm" variant="secondary" data-testid="announce-left" onClick={() => setAnn(leftSentence(p.left!))}><Megaphone size={14} />Announce time left</Button>}
          {e.status === 'live' && <Button size="sm" variant="secondary" onClick={() => actions.navigate({ name: 'proctor-live' })}><Radio size={14} />Watch live</Button>}
          {canPlan(u, e) && onPlan && <Button size="sm" variant="secondary" onClick={onPlan} data-testid="plan-row"><CalendarPlus size={14} />Plan</Button>}
          {!canPlan(u, e) && onCopy && <Button size="sm" variant="secondary" onClick={onCopy} data-testid="copy-row" title="Plan a new exam like this one for a batch: same questions, length and rules"><Copy size={14} />Plan a copy</Button>}
        </div>
      </div>
      {!!e.slots?.length && (
        <div className="mt-2 flex flex-wrap gap-1.5" data-testid="slot-chips">
          {e.slots.map((x) => {
            const now = s.now >= windowAt(e.date, x.start) && s.now < windowAt(e.date, x.end);
            return <span key={x.id} className={cx('rounded-md px-2 py-0.5 text-[12px] ring-1', now ? 'bg-red-50 font-semibold text-red-700 ring-red-200' : 'bg-ink-50 text-ink-600 ring-ink-200')}>{x.label} · {x.start}–{x.end} · {x.learnerIds.length} learners{now ? ' · now' : ''}</span>;
          })}
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------ batch page */
export function BatchPage({ batch, tab: tab0, examId: exam0 }: { batch: string; tab?: BatchTab; examId?: string }) {
  const s = useStore();
  const u = me(s)!;
  const [tab, setTab] = useState<BatchTab>(tab0 ?? 'exams');
  const mineToPlan = s.exams.filter((e) => canPlan(u, e));
  const inBatch = sortExams(s.exams.filter((e) => e.batch === batch), s.now);
  // the exam being planned: this batch's first plannable exam unless one was chosen
  const [examId, setExamId] = useState(exam0 ?? mineToPlan.find((e) => e.batch === batch)?.id ?? mineToPlan[0]?.id ?? '');
  const exam = s.exams.find((e) => e.id === examId);
  const learners = learnersOf(s, batch);
  const plan = (id: string) => { setExamId(id); setTab('plan'); };
  const [planFor, setPlanFor] = useState<{ source?: string } | null>(null);

  const picker = (
    <Field label="Exam">
      <select id="plan-exam" className={inputCls} value={examId} onChange={(x) => setExamId(x.target.value)}>
        {!mineToPlan.length && <option value="">No exams to plan</option>}
        {mineToPlan.filter((e) => e.batch === batch).length > 0 && <optgroup label={`In ${batch}`}>{mineToPlan.filter((e) => e.batch === batch).map((e) => <option key={e.id} value={e.id}>{e.code} · {e.title}</option>)}</optgroup>}
        {mineToPlan.filter((e) => e.batch !== batch).length > 0 && <optgroup label={`Move to ${batch}`}>{mineToPlan.filter((e) => e.batch !== batch).map((e) => <option key={e.id} value={e.id}>{e.code} · {e.title} (now {e.batch})</option>)}</optgroup>}
      </select>
    </Field>
  );

  return (
    <ProctorShell active="batches">
      <div className="mx-auto max-w-[1400px] px-4 py-6 lg:px-6">
        <button onClick={() => actions.navigate({ name: 'proctor-batches' })} className="flex items-center gap-1 text-[13px] text-ink-500 hover:text-ink-800"><ArrowLeft size={14} />All batches</button>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-semibold tracking-tight text-ink-900" data-testid="batch-title">{batch}</h1>
            <p className="mt-1 text-sm text-ink-500">{learners.length} learners · {inBatch.length} exams · times are in your time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone})</p>
          </div>
          <Button onClick={() => setPlanFor({})} data-testid="plan-exam-btn"><CalendarPlus size={16} />Plan exam</Button>
        </div>
        <div className="mt-5" data-testid="batch-tabs">
          <Tabs<BatchTab> value={tab} onChange={setTab} items={[
            { value: 'exams', label: 'Exams', count: inBatch.length },
            { value: 'plan', label: 'Timings & slots' },
            { value: 'rules', label: 'Exam rules' },
            { value: 'upload', label: 'Upload schedule' },
            { value: 'questions', label: 'Questions' },
          ]} />
        </div>

        <div className="mt-5">
          {tab === 'exams' && (
            <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-ink-200">
              {!inBatch.length ? <p className="px-5 py-6 text-sm text-ink-500">No exams for this batch yet. Use “Plan exam” to plan one.</p> : (
                <ul className="divide-y divide-ink-100">{inBatch.map(({ e, p }) => <ExamRow key={e.id} e={e} p={p} s={s} onPlan={() => plan(e.id)} onCopy={() => setPlanFor({ source: e.id })} />)}</ul>
              )}
            </div>
          )}
          {tab === 'plan' && <Panel>{picker}{exam ? <PlanForm key={exam.id} exam={exam} batch={batch} learners={learners} s={s} /> : <NoExam onPlan={() => setPlanFor({})} />}</Panel>}
          {tab === 'rules' && <Panel>{picker}{exam ? <RulesForm key={exam.id} exam={exam} s={s} /> : <NoExam onPlan={() => setPlanFor({})} />}</Panel>}
          {tab === 'upload' && <Panel><UploadSchedule batch={batch} s={s} onDone={() => setTab('exams')} /></Panel>}
          {tab === 'questions' && <QuestionBank />}
        </div>
      </div>
      {planFor && <PlanExamModal batch={batch} source={planFor.source} onClose={() => setPlanFor(null)} onPicked={(id) => { setPlanFor(null); plan(id); }} />}
    </ProctorShell>
  );
}

/** Choose what to plan for a batch: an exam that is not live yet, or a copy of any exam (live, closed, another proctor's). */
function PlanExamModal({ batch: b0, source, onClose, onPicked }: { batch: string; source?: string; onClose: () => void; onPicked?: (examId: string) => void }) {
  const s = useStore();
  const u = me(s)!;
  const batches = batchesOf(s);
  const mine = s.exams.filter((e) => canPlan(u, e));
  const others = s.exams.filter((e) => !canPlan(u, e));
  const first = source ? (mine.some((e) => e.id === source) ? `plan:${source}` : `copy:${source}`) : mine.find((e) => e.batch === b0) ? `plan:${mine.find((e) => e.batch === b0)!.id}` : others[0] ? `copy:${others[0].id}` : '';
  const [batch, setBatch] = useState(b0);
  const [pick, setPick] = useState(first);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [kind, id] = pick.split(':') as ['plan' | 'copy', string];
  const ex = s.exams.find((e) => e.id === id);
  const go = async () => {
    if (!ex) return setErr('Choose an exam.');
    let target = ex.id;
    if (kind === 'copy') {
      setBusy(true);
      const r = await actions.copyExam(ex.id, batch);
      setBusy(false);
      if (r.error || !r.id) return setErr(r.error ?? 'The exam could not be copied.');
      target = r.id;
      toast({ tone: 'success', title: 'New exam ready to plan', body: `${ex.code} for ${batch} (${target})` });
    }
    if (onPicked && batch === b0) onPicked(target);
    else { onClose(); actions.navigate({ name: 'proctor-batch', batch, tab: 'plan', examId: target }); }
  };
  const label = (e: Exam) => `${e.code} · ${e.title} — ${e.batch}, ${e.status}`;
  return (
    <Modal open onClose={onClose} title="Plan an exam"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button id="plan-continue" onClick={go} disabled={!ex || busy}>{busy ? 'Creating…' : kind === 'copy' ? 'Create and plan' : 'Continue to timings'}</Button></>}>
      <div className="space-y-4" data-testid="plan-exam-modal">
        <Field label="For batch"><select id="pe-batch" className={inputCls} value={batch} onChange={(x) => { setBatch(x.target.value); setErr(''); }}>{batches.map((v) => <option key={v}>{v}</option>)}</select></Field>
        <Field label="Exam" hint="Not live yet: you plan that exam itself. Copy: a new exam with the same questions, length, rules and pass mark; you then choose its day, times and slots.">
          <select id="pe-exam" className={inputCls} value={pick} onChange={(x) => { setPick(x.target.value); setErr(''); }}>
            {!mine.length && !others.length && <option value="">No exams yet</option>}
            {mine.length > 0 && <optgroup label="Not live yet — plan it">{mine.map((e) => <option key={e.id} value={`plan:${e.id}`}>{label(e)}</option>)}</optgroup>}
            {others.length > 0 && <optgroup label="Copy for this batch — live, closed or others’ exams">{others.map((e) => <option key={e.id} value={`copy:${e.id}`}>{label(e)}</option>)}</optgroup>}
          </select>
        </Field>
        {ex && (
          <p className="rounded-lg bg-ink-50 px-3 py-2 text-[13px] text-ink-700 ring-1 ring-ink-200" data-testid="pe-summary">
            {kind === 'copy' ? <>A new exam <b>{ex.code}</b> for <b>{batch}</b>: {ex.questionIds.length} questions, {ex.durationMin} minutes, pass mark {ex.passMark}%, closes after {ex.rules.tabSwitchLimit} warnings. The original is not changed.</>
              : ex.batch !== batch ? <>Planning moves <b>{ex.code}</b> from {ex.batch} to <b>{batch}</b>.</> : <>Next: choose the day, the times and the slots for <b>{ex.code}</b>.</>}
          </p>
        )}
        {err && <p id="pe-error" role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700 ring-1 ring-red-200">{err}</p>}
      </div>
    </Modal>
  );
}

const Panel = ({ children }: { children: ReactNode }) => <div className="space-y-5 rounded-xl bg-white p-5 shadow-sm ring-1 ring-ink-200">{children}</div>;
const NoExam = ({ onPlan }: { onPlan: () => void }) => (
  <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-ink-600">You have no exams to plan yet. Plan one from an existing exam.</p><Button size="sm" onClick={onPlan}><CalendarPlus size={15} />Plan exam</Button></div>
);
const Msg = ({ err, ok }: { err?: string; ok?: string }) => err ? <p id="plan-error" role="alert" className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700 ring-1 ring-red-200"><AlertTriangle size={15} className="mt-0.5 shrink-0" />{err}</p>
  : ok ? <p id="plan-ok" className="flex items-start gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-[13px] font-medium text-emerald-800 ring-1 ring-emerald-200"><CheckCircle2 size={15} className="mt-0.5 shrink-0" />{ok}</p> : null;

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addMin = (t: string, m: number) => { const x = Math.min(23 * 60 + 59, +t.slice(0, 2) * 60 + +t.slice(3, 5) + m); return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

/* -------------------------------------------------------- timings & slots */
function PlanForm({ exam, batch, learners, s }: { exam: Exam; batch: string; learners: User[]; s: State }) {
  const future = windowAt(exam.date, exam.windowStart) > Date.now();
  const [date, setDate] = useState(future ? exam.date : ymd(new Date(Date.now() + 86400000)));
  const [mode, setMode] = useState<'window' | 'slots'>(exam.slots?.length ? 'slots' : 'window');
  const [ws, setWs] = useState(exam.windowStart), [we, setWe] = useState(exam.windowEnd);
  const [slots, setSlots] = useState<ExamSlot[]>(() => (exam.batch === batch ? exam.slots ?? [] : []).map((x) => ({ ...x, learnerIds: [...x.learnerIds] })));
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState<{ err?: string; ok?: string }>({});
  const [busy, setBusy] = useState(false);
  const ids = new Set(learners.map((l) => l.id));
  const slotOfL = (id: string) => slots.find((x) => x.learnerIds.includes(id));
  const unassigned = learners.filter((l) => !slotOfL(l.id)).length;
  const touch = () => setMsg({});

  const addSlot = () => {
    const last = slots[slots.length - 1];
    const start = last ? addMin(last.end, 15) : ws || '09:00';
    const len = Math.max(exam.durationMin, 30);
    setSlots([...slots, { id: crypto.randomUUID(), label: `Slot ${slots.length + 1}`, start, end: addMin(start, len), learnerIds: [] }]);
    setMode('slots'); touch();
  };
  const editSlot = (id: string, p: Partial<ExamSlot>) => { setSlots(slots.map((x) => (x.id === id ? { ...x, ...p } : x))); touch(); };
  const assign = (lid: string, sid: string) => { setSlots(slots.map((x) => ({ ...x, learnerIds: x.id === sid ? [...x.learnerIds.filter((y) => y !== lid), lid] : x.learnerIds.filter((y) => y !== lid) }))); touch(); };
  const split = () => { setSlots(splitEvenly(slots, learners.map((l) => l.id))); touch(); };

  const draft = applyPlan(exam, mode === 'slots' ? { batch, date, slots: slots.map((x) => ({ ...x, learnerIds: x.learnerIds.filter((y) => ids.has(y)) })) } : { batch, date, windowStart: ws, windowEnd: we, slots: [] });
  const live = planProblem(exam, draft, s.users);
  const save = async () => {
    setBusy(true);
    const err = await actions.planExam(exam.id, mode === 'slots' ? { batch, date, slots: draft.slots } : { batch, date, windowStart: ws, windowEnd: we, slots: [] });
    setBusy(false);
    if (err) return setMsg({ err });
    setMsg({ ok: `Saved. ${exam.code} is scheduled for ${batch} on ${fmtDate(date)}, ${draft.windowStart}–${draft.windowEnd}${draft.slots?.length ? ` in ${draft.slots.length} slots` : ''}.` });
    toast({ tone: 'success', title: 'Exam planned', body: `${exam.code} · ${batch} · ${fmtDate(date)}` });
  };

  const shownLearners = learners.filter((l) => !q || (l.name + ' ' + (l.candidateId ?? '')).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-5" data-testid="plan-form">
      {exam.batch !== batch && <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 ring-1 ring-amber-200">Saving moves <b>{exam.code}</b> from {exam.batch} to <b>{batch}</b>.</p>}
      <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
        <Field label="Exam day"><input id="plan-date" type="date" className={inputCls} value={date} onChange={(x) => { setDate(x.target.value); touch(); }} /></Field>
        <Field label="How learners sit it" hint={`The exam takes ${exam.durationMin} minutes; every window or slot must be at least that long.`}>
          <div className="flex flex-wrap gap-2">
            {(['window', 'slots'] as const).map((m) => (
              <label key={m} className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-[14px] ring-1', mode === m ? 'bg-brand-50 font-medium text-brand-800 ring-brand-300' : 'bg-white text-ink-700 ring-ink-200')}>
                <input type="radio" name="plan-mode" id={`mode-${m}`} checked={mode === m} onChange={() => { setMode(m); if (m === 'slots' && !slots.length) addSlot(); touch(); }} className="accent-brand-600" />
                {m === 'window' ? 'One window for everyone' : 'Time slots (learners split)'}
              </label>
            ))}
          </div>
        </Field>
      </div>

      {mode === 'window' ? (
        <div className="grid max-w-md grid-cols-2 gap-3">
          <Field label="Opens"><input id="plan-start" type="time" className={inputCls} value={ws} onChange={(x) => { setWs(x.target.value); touch(); }} /></Field>
          <Field label="Closes"><input id="plan-end" type="time" className={inputCls} value={we} onChange={(x) => { setWe(x.target.value); touch(); }} /></Field>
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-lg ring-1 ring-ink-200">
            <table className="w-full text-[14px]" data-testid="slot-table">
              <thead className="bg-ink-50 text-left text-[12px] text-ink-500"><tr><th className="px-3 py-2">Slot</th><th className="px-3 py-2">Starts</th><th className="px-3 py-2">Ends</th><th className="px-3 py-2">Learners</th><th className="w-10" /></tr></thead>
              <tbody className="divide-y divide-ink-100">
                {slots.map((x, i) => (
                  <tr key={x.id}>
                    <td className="px-3 py-2"><input aria-label={`Slot ${i + 1} name`} className={inputCls + ' h-9 py-1'} value={x.label} onChange={(v) => editSlot(x.id, { label: v.target.value })} /></td>
                    <td className="px-3 py-2"><input aria-label={`Slot ${i + 1} start`} data-slot-start={i} type="time" className={inputCls + ' h-9 py-1'} value={x.start} onChange={(v) => editSlot(x.id, { start: v.target.value })} /></td>
                    <td className="px-3 py-2"><input aria-label={`Slot ${i + 1} end`} data-slot-end={i} type="time" className={inputCls + ' h-9 py-1'} value={x.end} onChange={(v) => editSlot(x.id, { end: v.target.value })} /></td>
                    <td className="px-3 py-2 tabular-nums text-ink-700" data-testid="slot-count">{x.learnerIds.filter((y) => ids.has(y)).length}</td>
                    <td className="px-2"><button onClick={() => { setSlots(slots.filter((y) => y.id !== x.id)); touch(); }} aria-label={`Remove ${x.label}`} className="rounded-md p-1.5 text-ink-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" id="add-slot" onClick={addSlot}><Plus size={15} />Add slot</Button>
            <Button variant="secondary" size="sm" id="split-even" onClick={split} disabled={!slots.length}><Shuffle size={15} />Split learners evenly</Button>
          </div>
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h3 className="text-[14px] font-semibold text-ink-900">Learners and their slot</h3>
              {unassigned > 0 ? <Pill tone="amber" className="ml-1">{unassigned} without a slot cannot start</Pill> : <Pill tone="green" className="ml-1">Everyone has a slot</Pill>}
              <input value={q} onChange={(x) => setQ(x.target.value)} placeholder="Search learner" className={inputCls + ' ml-auto h-8 w-56 py-1 text-[13px]'} />
            </div>
            <div className="max-h-80 overflow-auto rounded-lg ring-1 ring-ink-200">
              <table className="w-full text-[13.5px]" data-testid="learner-slots">
                <tbody className="divide-y divide-ink-100">
                  {shownLearners.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-1.5 text-ink-900">{l.name}</td>
                      <td className="px-3 py-1.5 font-mono text-[12.5px] text-ink-500">{l.candidateId}</td>
                      <td className="px-3 py-1.5">
                        <select aria-label={`Slot for ${l.name}`} data-learner={l.candidateId} value={slotOfL(l.id)?.id ?? ''} onChange={(x) => assign(l.id, x.target.value)} className="h-8 rounded-md bg-white px-2 text-[13px] ring-1 ring-ink-200">
                          <option value="">— no slot —</option>
                          {slots.map((x) => <option key={x.id} value={x.id}>{x.label || 'Unnamed'} ({x.start}–{x.end})</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                  {!shownLearners.length && <tr><td className="px-3 py-3 text-ink-500">No learners in this batch.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <p className="text-[13px] text-ink-500">{!live ? `Opens in ${fmtLeft(windowAt(date, draft.windowStart) - Date.now())} · ${fmtDate(date)} ${draft.windowStart}–${draft.windowEnd}. Learners of ${batch} see it on their home page${mode === 'slots' ? ' with their own slot, and can start only during it' : ''}.` : ''}</p>
      <Msg {...msg} err={msg.err} />
      <div className="flex justify-end"><Button id="plan-save" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save timings'}</Button></div>
    </div>
  );
}

/* ---------------------------------------------------------------- rules */
function RulesForm({ exam }: { exam: Exam; s: State }) {
  const [dur, setDur] = useState(String(exam.durationMin)), [pass, setPass] = useState(String(exam.passMark)), [lim, setLim] = useState(String(exam.rules.tabSwitchLimit || 5));
  const [flags, setFlags] = useState({ webcam: exam.rules.webcam, microphone: exam.rules.microphone, fullscreen: exam.rules.fullscreen, screenShare: exam.rules.screenShare !== false, practiceRestart: !!exam.rules.practiceRestart });
  const [msg, setMsg] = useState<{ err?: string; ok?: string }>({});
  const save = async () => {
    const err = await actions.planExam(exam.id, { durationMin: Number(dur), passMark: Number(pass), rules: { ...flags, tabSwitchLimit: Number(lim) } });
    if (err) return setMsg({ err });
    setMsg({ ok: `Saved. ${exam.code}: ${dur} minutes, pass mark ${pass}%, exam closes after ${lim} warnings.` });
  };
  const flag = (k: keyof typeof flags, label: string, hint: string) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ring-ink-200">
      <input id={`rule-${k}`} type="checkbox" checked={flags[k]} onChange={() => { setFlags({ ...flags, [k]: !flags[k] }); setMsg({}); }} className="mt-0.5 h-4 w-4 accent-brand-600" />
      <span><span className="block text-[14px] font-medium text-ink-900">{label}</span><span className="text-[12.5px] text-ink-500">{hint}</span></span>
    </label>
  );
  return (
    <div className="space-y-5" data-testid="rules-form">
      <div className="grid max-w-2xl gap-4 sm:grid-cols-3">
        <Field label="Exam length (minutes)"><input id="rule-duration" type="number" min={1} max={600} className={inputCls} value={dur} onChange={(x) => { setDur(x.target.value); setMsg({}); }} /></Field>
        <Field label="Pass mark (%)"><input id="rule-pass" type="number" min={0} max={100} className={inputCls} value={pass} onChange={(x) => { setPass(x.target.value); setMsg({}); }} /></Field>
        <Field label="Close the exam after warnings"><input id="rule-limit" type="number" min={1} max={20} className={inputCls} value={lim} onChange={(x) => { setLim(x.target.value); setMsg({}); }} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {flag('webcam', 'Camera on', 'Face checks and snapshots; the proctor watches live.')}
        {flag('microphone', 'Microphone on', 'Talking is detected and counts as a warning.')}
        {flag('fullscreen', 'Full screen', 'Leaving full screen counts as a warning.')}
        {flag('screenShare', 'Share entire screen', 'The proctor sees the learner’s screen live.')}
        {flag('practiceRestart', 'Practice: learners may restart', 'A “Restart demo exam” button starts the exam again from step 1 (consent, checks, photo). Their old answers are deleted.')}
      </div>
      <Msg {...msg} />
      <div className="flex justify-end"><Button id="rules-save" onClick={save}>Save rules</Button></div>
    </div>
  );
}

/* --------------------------------------------------------- upload a file */
function UploadSchedule({ batch, s, onDone }: { batch: string; s: State; onDone: () => void }) {
  const u = me(s)!;
  const input = useRef<HTMLInputElement>(null);
  const [res, setRes] = useState<{ name: string; plans: PlannedExam[]; errors: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string[]>([]);
  const mine = useMemo(() => s.exams.filter((e) => canPlan(u, e)), [s.exams, u]);
  const read = async (f: File) => {
    setDone([]);
    try {
      const rows = await readTable(f);
      setRes({ name: f.name, ...parseSchedule(rows, batch, s.exams, s.users, (e) => canPlan(u, e)) });
    } catch (x) { setRes({ name: f.name, plans: [], errors: [(x as Error).message || 'This file could not be read.'] }); }
  };
  const ok = res?.plans.filter((p) => !p.problem) ?? [];
  const apply = async () => {
    setBusy(true);
    const out: string[] = [];
    for (const p of ok) { const err = await actions.planExam(p.exam.id, p.plan); out.push(err ? `${p.exam.code}: ${err}` : `${p.exam.code}: saved`); }
    setBusy(false); setDone(out);
    if (out.every((x) => x.endsWith('saved'))) { toast({ tone: 'success', title: 'Schedule uploaded', body: `${out.length} exam${out.length === 1 ? '' : 's'} planned for ${batch}` }); onDone(); }
  };
  const template = () => {
    const blob = new Blob([scheduleTemplate(batch, mine, learnersOf(s, batch))], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `schedule-${batch}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className="space-y-4" data-testid="upload-schedule">
      <div>
        <h3 className="text-[15px] font-semibold text-ink-900">Upload a schedule for {batch}</h3>
        <p className="mt-1 text-[13.5px] text-ink-600">A CSV or Excel (.xlsx) file with the columns <code className="rounded bg-ink-100 px-1">exam_code, date, slot, start, end, learner_id</code>. One row per learner and slot. Leave <i>slot</i> empty to give the whole batch one window. If no learners are listed, the batch is split evenly over the slots. You see everything before it is saved.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <input ref={input} id="schedule-file" type="file" accept={TABLE_FILE_ACCEPT} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
        <Button onClick={() => input.current?.click()}><Upload size={15} />Choose file</Button>
        <Button variant="secondary" onClick={template}><Download size={15} />Download template</Button>
      </div>
      {res && (
        <div className="space-y-3" data-testid="schedule-preview">
          <p className="flex items-center gap-2 text-[13px] text-ink-600"><FileSpreadsheet size={15} />{res.name}</p>
          {res.errors.length > 0 && (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-800 ring-1 ring-red-200" data-testid="schedule-errors">
              <p className="font-semibold">{res.errors.length} problem{res.errors.length === 1 ? '' : 's'} in the file (these rows are skipped):</p>
              <ul className="mt-1 list-disc pl-5">{res.errors.slice(0, 12).map((x, i) => <li key={i}>{x}</li>)}{res.errors.length > 12 && <li>…and {res.errors.length - 12} more</li>}</ul>
            </div>
          )}
          {res.plans.length > 0 && (
            <div className="overflow-hidden rounded-lg ring-1 ring-ink-200">
              <table className="w-full text-[13.5px]">
                <thead className="bg-ink-50 text-left text-[12px] text-ink-500"><tr><th className="px-3 py-2">Exam</th><th className="px-3 py-2">Day</th><th className="px-3 py-2">Timings</th><th className="px-3 py-2">Learners</th><th className="px-3 py-2">Check</th></tr></thead>
                <tbody className="divide-y divide-ink-100">
                  {res.plans.map((p) => (
                    <tr key={p.exam.id} data-testid="schedule-row">
                      <td className="px-3 py-2"><span className="font-mono text-[12.5px]">{p.exam.code}</span><div className="text-[12px] text-ink-500">{p.exam.title}{p.exam.batch !== batch ? ` · moves from ${p.exam.batch}` : ''}</div></td>
                      <td className="px-3 py-2">{p.plan.date ? fmtDate(p.plan.date) : ''}</td>
                      <td className="px-3 py-2">{p.summary}{p.note && <div className="text-[12px] text-ink-500">{p.note}</div>}</td>
                      <td className="px-3 py-2 tabular-nums">{p.learners}</td>
                      <td className="px-3 py-2">{p.problem ? <span className="text-red-700">{p.problem}</span> : <span className="text-emerald-700">Ready</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {done.length > 0 && <div className="rounded-lg bg-ink-50 px-3 py-2 text-[13px] ring-1 ring-ink-200" data-testid="schedule-result">{done.map((x) => <p key={x}>{x}</p>)}</div>}
          <div className="flex justify-end"><Button id="schedule-apply" onClick={apply} disabled={!ok.length || busy}>{busy ? 'Saving…' : `Save ${ok.length} exam${ok.length === 1 ? '' : 's'}`}</Button></div>
        </div>
      )}
    </div>
  );
}
