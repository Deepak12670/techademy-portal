import { BookOpen, CalendarClock, CalendarPlus, Clock, Radio, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { actions, me, scheduleProblem, toast, useStore, windowAt } from '../../lib/store';
import type { Exam } from '../../lib/types';
import { ProctorShell } from '../../components/Shell';
import { Button, Empty, Field, Modal, Pill, Tabs, cx, fmtDate, inputCls } from '../../components/ui';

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

type Phase = { key: 'running' | 'over' | 'upcoming' | 'passed' | 'closed' | 'draft'; label: string; tone: 'red' | 'amber' | 'blue' | 'slate' | 'green'; left?: number; pct?: number };

/** Where an exam is in its window, and how much time is left. */
export function phaseOf(e: Exam, now: number): Phase {
  const open = windowAt(e.date, e.windowStart), close = windowAt(e.date, e.windowEnd);
  if (e.status === 'closed') return { key: 'closed', label: 'Closed', tone: 'slate' };
  if (e.status === 'live') {
    if (now < close) return { key: 'running', label: `${clock(close - now)} left`, tone: 'red', left: close - now, pct: Math.min(100, Math.max(0, ((now - open) / (close - open)) * 100)) };
    return { key: 'over', label: 'Window ended', tone: 'amber' };
  }
  if (now < open) return { key: e.status === 'draft' ? 'draft' : 'upcoming', label: `Starts in ${fmtLeft(open - now)}`, tone: e.status === 'draft' ? 'slate' : 'blue', left: open - now };
  return { key: 'passed', label: now < close ? 'Window open · not live yet' : 'Window passed', tone: 'amber' };
}

const ORDER: Record<Phase['key'], number> = { running: 0, over: 1, passed: 2, upcoming: 3, draft: 4, closed: 5 };

export default function Batches() {
  const s = useStore();
  const u = me(s)!;
  const learners = s.users.filter((x) => x.role === 'learner');
  const batches = useMemo(() => [...new Set([...learners.map((x) => x.batch ?? ''), ...s.exams.map((e) => e.batch)].filter(Boolean))].sort(), [learners, s.exams]);
  const [batch, setBatch] = useState<string>('all');
  const [plan, setPlan] = useState<{ batch: string; examId?: string } | null>(null);
  const mine = (e: Exam) => u.role === 'admin' || e.proctorIds.includes(u.id);
  const shown = batch === 'all' ? batches : batches.filter((b) => b === batch);

  return (
    <ProctorShell active="batches">
      <div className="mx-auto max-w-[1400px] px-4 py-6 lg:px-6">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-semibold tracking-tight text-ink-900">Batches</h1>
            <p className="mt-1 text-sm text-ink-500">Pick a batch to see its exams and how much time is left. Schedule an exam for a batch by choosing the day and the time it opens and closes.</p>
          </div>
          <Button variant="secondary" onClick={() => actions.navigate({ name: 'proctor-questions' })}><BookOpen size={15} />Question bank</Button>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2" data-testid="batch-filter">
          <Tabs<string> value={batch} onChange={setBatch} items={[
            { value: 'all', label: 'All batches', count: batches.length },
            ...batches.map((b) => ({ value: b, label: b, count: learners.filter((x) => x.batch === b).length })),
          ]} />
        </div>

        {!shown.length ? <Empty icon={<Users />} title="No batches yet" body="Batches come from the learners the admin adds." /> : (
          <div className="mt-5 space-y-5">
            {shown.map((b) => {
              const exams = s.exams.filter((e) => e.batch === b).map((e) => ({ e, p: phaseOf(e, s.now) }))
                .sort((x, y) => ORDER[x.p.key] - ORDER[y.p.key] || windowAt(x.e.date, x.e.windowStart) - windowAt(y.e.date, y.e.windowStart));
              const n = learners.filter((x) => x.batch === b).length;
              return (
                <section key={b} className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-ink-200" data-testid={`batch-${b}`}>
                  <header className="flex flex-wrap items-center gap-3 border-b border-ink-100 px-5 py-3.5">
                    <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-50 text-brand-600"><Users size={17} /></div>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[16px] font-semibold text-ink-900">{b}</h2>
                      <p className="text-[12.5px] text-ink-500">{n} learner{n === 1 ? '' : 's'} · {exams.length} exam{exams.length === 1 ? '' : 's'}</p>
                    </div>
                    <Button size="sm" onClick={() => setPlan({ batch: b })} data-testid="schedule-exam"><CalendarPlus size={15} />Schedule exam</Button>
                  </header>
                  {!exams.length ? <p className="px-5 py-6 text-sm text-ink-500">No exams for this batch yet. Use “Schedule exam”.</p> : (
                    <ul className="divide-y divide-ink-100">
                      {exams.map(({ e, p }) => {
                        const at = Object.values(s.attempts).filter((a) => a.examId === e.id);
                        const writing = at.filter((a) => a.status === 'in_progress' || a.status === 'disconnected').length;
                        const done = at.filter((a) => a.status === 'submitted' || a.status === 'terminated').length;
                        return (
                          <li key={e.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3.5" data-testid="batch-exam" data-exam={e.id}>
                            <div className="min-w-[260px] flex-1">
                              <p className="font-medium text-ink-900">{e.title}</p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-500">
                                <span className="font-mono">{e.code}</span>
                                <span className="flex items-center gap-1"><CalendarClock size={13} />{fmtDate(e.date)} · {e.windowStart}–{e.windowEnd}</span>
                                <span>· {e.durationMin} min</span>
                                {p.key === 'running' && <span>· {writing} writing · {done} submitted</span>}
                              </p>
                            </div>
                            <div className="w-[220px]">
                              <span data-testid="time-left" className={cx('inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[13px] font-semibold tabular-nums ring-1',
                                p.tone === 'red' ? 'bg-red-50 text-red-700 ring-red-200' : p.tone === 'blue' ? 'bg-brand-50 text-brand-700 ring-brand-200' : p.tone === 'amber' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-ink-50 text-ink-600 ring-ink-200')}>
                                {p.key === 'running' ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-600" /> : <Clock size={13} />}{p.label}
                              </span>
                              {p.pct !== undefined && <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-100"><div className="h-full rounded-full bg-red-500" style={{ width: `${p.pct}%` }} /></div>}
                            </div>
                            <Pill tone={e.status === 'live' ? 'red' : e.status === 'scheduled' ? 'blue' : 'slate'} className="capitalize">{e.status}</Pill>
                            <div className="ml-auto flex items-center gap-2">
                              {e.status === 'live' && <Button size="sm" variant="secondary" onClick={() => actions.navigate({ name: 'proctor-live' })}><Radio size={14} />Watch live</Button>}
                              {(e.status === 'draft' || e.status === 'scheduled') && mine(e) && <Button size="sm" variant="secondary" onClick={() => setPlan({ batch: b, examId: e.id })}>Change time</Button>}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
      {plan && <ScheduleModal key={plan.batch + (plan.examId ?? '')} batch={plan.batch} examId={plan.examId} batches={batches} onClose={() => setPlan(null)} />}
    </ProctorShell>
  );
}

function ScheduleModal({ batch: b0, examId, batches, onClose }: { batch: string; examId?: string; batches: string[]; onClose: () => void }) {
  const s = useStore();
  const u = me(s)!;
  // exams this proctor may schedule: theirs, not yet live
  const options = s.exams.filter((e) => (u.role === 'admin' || e.proctorIds.includes(u.id)) && (e.status === 'draft' || e.status === 'scheduled'));
  const first = options.find((e) => e.id === examId) ?? options.find((e) => e.batch === b0) ?? options[0];
  const tomorrow = new Date(Date.now() + 86400000);
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const [id, setId] = useState(first?.id ?? '');
  const [batch, setBatch] = useState(b0);
  const ex = options.find((e) => e.id === id);
  const [date, setDate] = useState(ex && windowAt(ex.date, ex.windowStart) > Date.now() ? ex.date : ymd(tomorrow));
  const [start, setStart] = useState(ex?.windowStart ?? '10:00');
  const [end, setEnd] = useState(ex?.windowEnd ?? '13:00');
  const [err, setErr] = useState('');
  const pick = (v: string) => { setId(v); const e = options.find((x) => x.id === v); if (e) { setStart(e.windowStart); setEnd(e.windowEnd); } setErr(''); };
  const live = ex ? scheduleProblem(ex, batch, date, start, end) : 'Choose an exam.';
  const save = () => {
    const r = actions.scheduleExam(id, batch, date, start, end);
    if (r) return setErr(r);
    toast({ tone: 'success', title: 'Exam scheduled', body: `${ex!.code} · ${batch} · ${fmtDate(date)} ${start}–${end}` });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={examId ? 'Change exam time' : `Schedule an exam for ${b0}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button id="sched-save" onClick={save} disabled={!ex}>Save schedule</Button></>}>
      {!options.length ? <p className="text-sm text-ink-600">You have no exams to schedule. Exams you are assigned to appear here until they go live.</p> : (
        <div className="space-y-4">
          <Field label="Exam"><select id="sched-exam" className={inputCls} value={id} onChange={(x) => pick(x.target.value)} disabled={!!examId}>
            {options.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.title} ({e.durationMin} min)</option>)}
          </select></Field>
          <Field label="Batch"><select id="sched-batch" className={inputCls} value={batch} onChange={(x) => { setBatch(x.target.value); setErr(''); }}>
            {batches.map((v) => <option key={v}>{v}</option>)}
          </select></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Date"><input id="sched-date" type="date" className={inputCls} value={date} onChange={(x) => { setDate(x.target.value); setErr(''); }} /></Field>
            <Field label="Opens"><input id="sched-start" type="time" className={inputCls} value={start} onChange={(x) => { setStart(x.target.value); setErr(''); }} /></Field>
            <Field label="Closes"><input id="sched-end" type="time" className={inputCls} value={end} onChange={(x) => { setEnd(x.target.value); setErr(''); }} /></Field>
          </div>
          <p className={cx('text-[13px]', err || live ? 'text-ink-500' : 'text-emerald-700')}>
            {!live && ex ? `Opens in ${fmtLeft(windowAt(date, start) - Date.now())}. Learners of ${batch} see it on their home page.` : ex ? `The exam takes ${ex.durationMin} minutes, so the window must be at least that long.` : ''}
          </p>
          {err && <p id="sched-error" role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700 ring-1 ring-red-200">{err}</p>}
        </div>
      )}
    </Modal>
  );
}
