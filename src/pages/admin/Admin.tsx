import { motion } from 'framer-motion';
import {
  Activity, BookOpen, CalendarClock, Check, ClipboardCopy, Copy, Download, Eye, EyeOff, FileBarChart, GraduationCap, Pencil, Plus, Radio, RotateCcw, Search, ShieldAlert, ShieldCheck, Shuffle, Trash2, Users,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { actions, attemptRisk, toast, useStore, type AdminTab, type State } from '../../lib/store';
import { DEFAULT_WEIGHTS, EVENT_META, RISK_STYLE } from '../../lib/risk';
import { sameSet } from '../../data/seed';
import type { EventType, Exam, Question, RiskLevel, RiskWeights, User } from '../../lib/types';
import { AdminShell } from '../../components/Shell';
import { Button, Card, CardHeader, Counter, Empty, Field, Modal, Pill, Tabs, cx, fmtDate, fmtTime, inputCls, initials } from '../../components/ui';

const TITLES: Record<AdminTab, string> = {
  overview: 'Overview', exams: 'Exams & schedules', questions: 'Question bank', learners: 'Learners', proctors: 'Proctors', reports: 'Reports', settings: 'Risk settings', audit: 'Audit log',
};

export default function Admin({ tab }: { tab: AdminTab }) {
  const [creating, setCreating] = useState(false);
  const slot = tab === 'exams' ? <Button onClick={() => setCreating(true)}><Plus size={15} />Create exam</Button> : null;
  return (
    <AdminShell tab={tab} title={TITLES[tab]} actionsSlot={slot}>
      <div className="mx-auto max-w-[1320px]">
        {tab === 'overview' && <Overview />}
        {tab === 'exams' && <Exams creating={creating} setCreating={setCreating} />}
        {tab === 'questions' && <Questions />}
        {tab === 'learners' && <Learners />}
        {tab === 'proctors' && <Proctors />}
        {tab === 'reports' && <Reports />}
        {tab === 'settings' && <Settings />}
        {tab === 'audit' && <Audit />}
      </div>
    </AdminShell>
  );
}

/* ------------------------------- helpers -------------------------------- */
const done = (s: State) => Object.values(s.attempts).filter((a) => a.status === 'submitted' || a.status === 'terminated');
const STATUS_TONE = { draft: 'slate', scheduled: 'blue', live: 'red', closed: 'green' } as const;

function Stat({ icon, label, value, sub, tone = 'text-brand-600' }: { icon: ReactNode; label: string; value: number; sub?: ReactNode; tone?: string }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between"><span className="text-[13px] font-medium text-ink-500">{label}</span><span className={cx('grid h-8 w-8 place-items-center rounded-lg bg-ink-50', tone)}>{icon}</span></div>
      <Counter value={value} className="mt-2 block text-[28px] font-semibold tracking-tight text-ink-900" />
      {sub && <div className="mt-0.5 text-xs text-ink-500">{sub}</div>}
    </Card>
  );
}

function Bars({ data, color = 'bg-brand-500', height = 160, fmt = (n: number) => String(n) }: { data: { label: string; value: number; color?: string }[]; color?: string; height?: number; fmt?: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex items-end gap-2" style={{ height }}>
      {data.map((d, i) => (
        <div key={d.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className="text-[11px] font-semibold text-ink-700">{fmt(d.value)}</span>
          <motion.div initial={{ height: 0 }} animate={{ height: `${(d.value / max) * 78}%` }} transition={{ delay: i * 0.04, duration: 0.5 }} className={cx('w-full max-w-[44px] rounded-t-md', d.color ?? color)} />
          <span className="w-full truncate text-center text-[11px] text-ink-500">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

function Donut({ parts, center }: { parts: { label: string; value: number; color: string }[]; center: ReactNode }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  let acc = 0;
  const C = 2 * Math.PI * 42;
  return (
    <div className="flex items-center gap-5">
      <div className="relative h-36 w-36 shrink-0">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r="42" fill="none" stroke="#f1f5f9" strokeWidth="12" />
          {parts.map((p) => {
            const len = (p.value / total) * C;
            const el = <motion.circle key={p.label} cx="50" cy="50" r="42" fill="none" stroke={p.color} strokeWidth="12" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-acc} initial={{ opacity: 0 }} animate={{ opacity: 1 }} />;
            acc += len;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">{center}</div>
      </div>
      <ul className="space-y-1.5 text-[13px]">
        {parts.map((p) => <li key={p.label} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} /><span className="text-ink-700">{p.label}</span><span className="ml-auto pl-3 font-semibold text-ink-900">{p.value}</span></li>)}
      </ul>
    </div>
  );
}

const RISK_HEX: Record<RiskLevel, string> = { low: '#10b981', medium: '#fbbf24', high: '#f97316', critical: '#dc2626' };

function toCsv(rows: (string | number)[][]) {
  return rows.map((r) => r.map((c) => { const v = String(c ?? ''); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\n');
}
function CsvButtons({ name, rows }: { name: string; rows: (string | number)[][] }) {
  const csv = toCsv(rows);
  const copy = async () => {
    try { await navigator.clipboard.writeText(csv); toast({ tone: 'success', title: 'CSV copied', body: `${rows.length - 1} rows. Paste into a spreadsheet.` }); }
    catch { toast({ tone: 'warning', title: 'Copy was blocked by the browser' }); }
  };
  const download = async () => {
    // Inside the Claude artifact viewer, files go through its downloads capability; elsewhere a normal blob link works.
    const host = (window as unknown as { claude?: { use: (n: string) => Promise<{ save: (f: { filename: string; data: string }) => Promise<unknown> } | null> } }).claude;
    try {
      const dl = host ? await host.use('downloads') : null;
      if (dl) { await dl.save({ filename: name + '.csv', data: csv }); return; }
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a'); a.href = url; a.download = name + '.csv'; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { toast({ tone: 'warning', title: 'Download was not saved', body: 'Use Copy CSV instead.' }); }
  };
  return (
    <div className="flex gap-1.5">
      <Button size="sm" variant="secondary" onClick={copy}><ClipboardCopy size={14} />Copy CSV</Button>
      <Button size="sm" variant="secondary" onClick={download}><Download size={14} />Export</Button>
    </div>
  );
}

/* ------------------------------- overview ------------------------------- */
function Overview() {
  const s = useStore();
  const learners = s.users.filter((u) => u.role === 'learner');
  const proctors = s.users.filter((u) => u.role === 'proctor');
  const live = s.exams.filter((e) => e.status === 'live');
  const all = Object.values(s.attempts);
  const fin = done(s);
  const risks = fin.map((a) => attemptRisk(a, s).level);
  const riskCount = (l: RiskLevel) => risks.filter((r) => r === l).length;
  const mal = fin.filter((a) => a.decision?.value === 'malpractice').length;
  const pending = fin.filter((a) => !a.decision).length;

  const liveExam = live[0];
  const liveAtt = liveExam ? all.filter((a) => a.examId === liveExam.id) : [];
  const evByType = useMemo(() => {
    const m = new Map<EventType, number>();
    s.events.forEach((e) => m.set(e.type, (m.get(e.type) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7);
  }, [s.events]);
  const dist = [0, 1, 2, 3, 4].map((b) => ({ label: `${b * 20}–${b * 20 + 19 + (b === 4 ? 1 : 0)}`, value: fin.filter((a) => Math.min(4, Math.floor((a.score ?? 0) / 20)) === b).length, color: b >= 3 ? 'bg-emerald-500' : b === 2 ? 'bg-amber-400' : 'bg-brand-500' }));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<GraduationCap size={17} />} label="Total learners" value={learners.length} sub={`${new Set(learners.map((l) => l.batch)).size} batches`} />
        <Stat icon={<CalendarClock size={17} />} label="Examinations" value={s.exams.length} sub={`${s.exams.filter((e) => e.status === 'scheduled').length} scheduled · ${s.exams.filter((e) => e.status === 'draft').length} draft`} />
        <Stat icon={<Radio size={17} />} label="Active examinations" value={live.length} tone="text-red-600" sub={liveExam ? `${liveAtt.filter((a) => a.status === 'in_progress').length} candidates in progress` : 'None right now'} />
        <Stat icon={<ShieldCheck size={17} />} label="Registered proctors" value={proctors.length} tone="text-emerald-600" sub={`${pending} attempts awaiting review`} />
      </div>

      {liveExam && (
        <Card className="flex flex-wrap items-center gap-4 p-4">
          <span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60" /><span className="relative h-3 w-3 rounded-full bg-red-600" /></span>
          <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-ink-900">{liveExam.title} is live</p><p className="text-[13px] text-ink-500">{liveAtt.length} candidates · proctors {liveExam.proctorIds.map((id) => s.users.find((u) => u.id === id)?.name).join(', ')}</p></div>
          <div className="flex items-center gap-4 text-[13px]">
            {(['in_progress', 'submitted', 'disconnected', 'not_started'] as const).map((st) => <span key={st} className="text-ink-500"><b className="text-ink-900">{liveAtt.filter((a) => a.status === st).length}</b> {st.replace('_', ' ')}</span>)}
          </div>
          <Button onClick={() => actions.navigate({ name: 'proctor-live' })}>Open control room</Button>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Score distribution" sub={`${fin.length} completed attempts, all exams`} />
          <div className="p-5"><Bars data={dist} /></div>
        </Card>
        <Card>
          <CardHeader title="Risk levels" sub="Completed attempts" />
          <div className="p-5">
            <Donut parts={(['low', 'medium', 'high', 'critical'] as RiskLevel[]).map((l) => ({ label: RISK_STYLE[l].label, value: riskCount(l), color: RISK_HEX[l] }))}
              center={<div><div className="text-2xl font-semibold text-ink-900">{mal}</div><div className="text-[11px] text-ink-500">malpractice</div></div>} />
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Examination completion" />
          <div className="space-y-4 p-5">
            {s.exams.filter((e) => e.status !== 'draft').map((e) => {
              const at = all.filter((a) => a.examId === e.id);
              const d = at.filter((a) => a.status === 'submitted' || a.status === 'terminated').length;
              const assigned = Math.max(at.length, s.users.filter((u) => u.batch === e.batch).length);
              const pct = assigned ? Math.round((d / assigned) * 100) : 0;
              return (
                <div key={e.id}>
                  <div className="flex items-center justify-between text-[13px]"><span className="truncate font-medium text-ink-800">{e.title}</span><span className="pl-2 text-ink-500">{d}/{assigned}</span></div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-100"><motion.div initial={{ width: 0 }} animate={{ width: pct + '%' }} className="h-full rounded-full bg-brand-500" /></div>
                </div>
              );
            })}
          </div>
        </Card>
        <Card>
          <CardHeader title="Suspicious activity by type" sub="All exams" />
          <div className="p-5"><Bars height={170} color="bg-orange-400" data={evByType.map(([t, n]) => ({ label: EVENT_META[t].label.split(' ').slice(0, 2).join(' '), value: n, color: EVENT_META[t].severity === 'critical' ? 'bg-red-500' : EVENT_META[t].severity === 'high' ? 'bg-orange-400' : 'bg-amber-300' }))} /></div>
        </Card>
      </div>
    </div>
  );
}

/* --------------------------------- exams -------------------------------- */
const blankExam = (): Exam => ({
  id: 'EX-' + Math.floor(2500 + Math.random() * 400), code: '', title: '', batch: 'CC-2026-B5', date: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10),
  windowStart: '10:00', windowEnd: '13:00', durationMin: 60, questionIds: [], shuffle: true, status: 'draft', proctorIds: [], resultsReleased: false, passMark: 70,
  rules: { webcam: true, microphone: true, fullscreen: true, tabSwitchLimit: 5, snapshotSeconds: 150, noiseThreshold: 45, lookAwaySeconds: 6 },
});

function Exams({ creating, setCreating }: { creating: boolean; setCreating: (b: boolean) => void }) {
  const s = useStore();
  const [edit, setEdit] = useState<Exam | null>(null);
  const [del, setDel] = useState<Exam | null>(null);
  const [draft, setDraft] = useState<Exam | null>(null);
  // create the blank exam once per open; regenerating it each render would remount the editor
  useEffect(() => { setDraft(creating ? blankExam() : null); }, [creating]);
  const current = creating ? draft : edit;
  const order = { live: 0, scheduled: 1, draft: 2, closed: 3 };
  return (
    <>
      <Card className="overflow-hidden">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-ink-50 text-left text-[12px] font-medium text-ink-500"><tr><th className="px-4 py-2.5">Exam</th><th className="px-3 py-2.5">Batch</th><th className="px-3 py-2.5">Schedule</th><th className="px-3 py-2.5">Questions</th><th className="px-3 py-2.5">Proctoring</th><th className="px-3 py-2.5">Proctors</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Results</th><th className="px-4 py-2.5" /></tr></thead>
            <tbody className="divide-y divide-ink-100">
              {[...s.exams].sort((a, b) => order[a.status] - order[b.status]).map((e) => (
                <tr key={e.id} className="hover:bg-ink-50/60">
                  <td className="px-4 py-3"><div className="font-medium text-ink-900">{e.title || 'Untitled exam'}</div><div className="font-mono text-[11.5px] text-ink-500">{e.id} · {e.code}</div></td>
                  <td className="whitespace-nowrap px-3 py-3 text-ink-700">{e.batch}</td>
                  <td className="px-3 py-3 text-ink-700">{fmtDate(e.date)}<div className="text-xs text-ink-500">{e.windowStart}–{e.windowEnd} · {e.durationMin} min</div></td>
                  <td className="px-3 py-3 text-ink-700">{e.questionIds.length}{e.shuffle && <Shuffle size={12} className="ml-1 inline text-ink-400" />}</td>
                  <td className="px-3 py-3"><div className="flex flex-wrap gap-1">{e.rules.webcam && <Pill>Webcam</Pill>}{e.rules.microphone && <Pill>Mic</Pill>}{e.rules.fullscreen && <Pill>Fullscreen</Pill>}{e.rules.tabSwitchLimit > 0 && <Pill>{e.rules.tabSwitchLimit} tabs</Pill>}</div></td>
                  <td className="px-3 py-3 text-ink-700">{e.proctorIds.length ? e.proctorIds.map((id) => s.users.find((u) => u.id === id)?.name.split(' ')[0]).join(', ') : <span className="text-amber-600">Unassigned</span>}</td>
                  <td className="px-3 py-3"><Pill tone={STATUS_TONE[e.status]} className="capitalize">{e.status === 'live' && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-600" />}{e.status}</Pill></td>
                  <td className="px-3 py-3">
                    {e.status === 'closed' || e.status === 'live' ? (
                      <button onClick={() => { actions.releaseResults(e.id, !e.resultsReleased); toast({ tone: 'success', title: e.resultsReleased ? 'Results withdrawn' : 'Results released', body: e.resultsReleased ? undefined : 'Learners can now see their scores. Malpractice attempts stay withheld.' }); }}
                        className={cx('inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium ring-1', e.resultsReleased ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'text-ink-600 ring-ink-200 hover:bg-ink-50')}>
                        {e.resultsReleased ? <><Eye size={12} />Released</> : <><EyeOff size={12} />Release</>}
                      </button>
                    ) : <span className="text-xs text-ink-400">—</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1">
                      <button onClick={() => setEdit(e)} className="rounded-md p-1.5 text-ink-500 hover:bg-ink-100 hover:text-ink-800" aria-label="Edit exam"><Pencil size={15} /></button>
                      <button onClick={() => setDel(e)} disabled={e.status === 'live'} className="rounded-md p-1.5 text-ink-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-30" aria-label="Delete exam"><Trash2 size={15} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {current && <ExamEditor key={current.id} initial={current} isNew={creating} onClose={() => { setCreating(false); setEdit(null); }} />}
      <Modal open={!!del} onClose={() => setDel(null)} title="Delete exam?" footer={<><Button variant="secondary" onClick={() => setDel(null)}>Cancel</Button><Button variant="danger" onClick={() => { actions.deleteExam(del!.id); toast({ tone: 'success', title: 'Exam deleted' }); setDel(null); }}><Trash2 size={15} />Delete</Button></>}>
        <p><b>{del?.title}</b> and its schedule will be removed. Completed attempts stay in reports.</p>
      </Modal>
    </>
  );
}

function ExamEditor({ initial, isNew, onClose }: { initial: Exam; isNew: boolean; onClose: () => void }) {
  const s = useStore();
  const [e, setE] = useState<Exam>(initial);
  const [dom, setDom] = useState('all');
  const [diff, setDiff] = useState('all');
  const [n, setN] = useState(20);
  const [err, setErr] = useState('');
  const up = (p: Partial<Exam>) => setE((x) => ({ ...x, ...p }));
  const rule = (p: Partial<Exam['rules']>) => setE((x) => ({ ...x, rules: { ...x.rules, ...p } }));
  const pool = s.questions.filter((q) => (dom === 'all' || q.domain === dom) && (diff === 'all' || q.difficulty === diff));
  const toggleQ = (id: string) => up({ questionIds: e.questionIds.includes(id) ? e.questionIds.filter((x) => x !== id) : [...e.questionIds, id] });
  const batches = [...new Set(s.users.filter((u) => u.batch).map((u) => u.batch!))];
  const save = () => {
    if (!e.title.trim() || !e.code.trim()) return setErr('Title and exam code are required.');
    if (e.windowEnd <= e.windowStart) return setErr('The window must end after it starts.');
    if (e.status !== 'draft' && e.questionIds.length === 0) return setErr('Add questions before scheduling the exam.');
    actions.saveExam(e);
    toast({ tone: 'success', title: isNew ? 'Exam created' : 'Exam saved', body: e.title });
    onClose();
  };
  return (
    <Modal open onClose={onClose} width="max-w-4xl" title={isNew ? 'Create exam' : 'Edit exam'} footer={<>{err && <span className="mr-auto self-center text-[13px] font-medium text-red-600">{err}</span>}<Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save}><Check size={15} />{isNew ? 'Create exam' : 'Save changes'}</Button></>}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <h4 className="text-[13px] font-semibold text-ink-900">Details & schedule</h4>
          <Field label="Title"><input id="ex-title" className={inputCls} value={e.title} onChange={(x) => up({ title: x.target.value })} placeholder="Techademy Cloud SysOps Mock Assessment" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Exam code"><input id="ex-code" className={inputCls} value={e.code} onChange={(x) => up({ code: x.target.value.toUpperCase() })} placeholder="SOA-M01" /></Field>
            <Field label="Batch"><select id="ex-batch" className={inputCls} value={e.batch} onChange={(x) => up({ batch: x.target.value })}>{batches.map((b) => <option key={b}>{b}</option>)}</select></Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Date"><input id="ex-date" type="date" className={inputCls} value={e.date} onChange={(x) => up({ date: x.target.value })} /></Field>
            <Field label="Opens"><input id="ex-start" type="time" className={inputCls} value={e.windowStart} onChange={(x) => up({ windowStart: x.target.value })} /></Field>
            <Field label="Closes"><input id="ex-end" type="time" className={inputCls} value={e.windowEnd} onChange={(x) => up({ windowEnd: x.target.value })} /></Field>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Duration (min)"><input id="ex-dur" type="number" min={5} className={inputCls} value={e.durationMin} onChange={(x) => up({ durationMin: +x.target.value })} /></Field>
            <Field label="Pass mark (%)"><input id="ex-pass" type="number" min={0} max={100} className={inputCls} value={e.passMark} onChange={(x) => up({ passMark: +x.target.value })} /></Field>
            <Field label="Status"><select id="ex-status" className={inputCls} value={e.status} onChange={(x) => up({ status: x.target.value as Exam['status'] })}>{['draft', 'scheduled', 'live', 'closed'].map((v) => <option key={v} value={v}>{v[0].toUpperCase() + v.slice(1)}</option>)}</select></Field>
          </div>

          <h4 className="pt-2 text-[13px] font-semibold text-ink-900">Proctoring rules</h4>
          <div className="grid grid-cols-3 gap-2">
            {([['webcam', 'Webcam'], ['microphone', 'Microphone'], ['fullscreen', 'Full screen']] as const).map(([k, l]) => (
              <label key={k} className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-[13px] ring-1', e.rules[k] ? 'bg-brand-50 ring-brand-300 text-brand-800' : 'ring-ink-200 text-ink-600')}>
                <input type="checkbox" checked={e.rules[k]} onChange={(x) => rule({ [k]: x.target.checked })} className="h-4 w-4 rounded" />{l}
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Auto-submit after tab switches" hint="0 = never auto-submit"><input id="ex-tabs" type="number" min={0} className={inputCls} value={e.rules.tabSwitchLimit} onChange={(x) => rule({ tabSwitchLimit: +x.target.value })} /></Field>
            <Field label="Snapshot every (s)"><input id="ex-snap" type="number" min={30} className={inputCls} value={e.rules.snapshotSeconds} onChange={(x) => rule({ snapshotSeconds: +x.target.value })} /></Field>
            <Field label={`Noise threshold · ${e.rules.noiseThreshold}`}><input id="ex-noise" type="range" min={10} max={90} value={e.rules.noiseThreshold} onChange={(x) => rule({ noiseThreshold: +x.target.value })} className="w-full accent-brand-600" /></Field>
            <Field label="Look-away flag after (s)"><input id="ex-look" type="number" min={2} className={inputCls} value={e.rules.lookAwaySeconds} onChange={(x) => rule({ lookAwaySeconds: +x.target.value })} /></Field>
          </div>

          <h4 className="pt-2 text-[13px] font-semibold text-ink-900">Assign proctors</h4>
          <div className="flex flex-wrap gap-2">
            {s.users.filter((u) => u.role === 'proctor').map((p) => {
              const on = e.proctorIds.includes(p.id);
              return <button key={p.id} onClick={() => up({ proctorIds: on ? e.proctorIds.filter((x) => x !== p.id) : [...e.proctorIds, p.id] })} className={cx('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] ring-1 transition', on ? 'bg-navy-900 text-white ring-navy-900' : 'ring-ink-200 text-ink-700 hover:bg-ink-50')}>{on && <Check size={13} />}{p.name}</button>;
            })}
          </div>
        </div>

        <div className="flex min-h-0 flex-col">
          <div className="flex items-center justify-between"><h4 className="text-[13px] font-semibold text-ink-900">Questions · {e.questionIds.length} selected</h4>
            <label className="flex items-center gap-1.5 text-[13px] text-ink-600"><input type="checkbox" checked={e.shuffle} onChange={(x) => up({ shuffle: x.target.checked })} className="h-4 w-4 rounded" />Shuffle per learner</label></div>
          <div className="mt-2 flex flex-wrap gap-2">
            <select id="ex-qdom" className={inputCls + ' w-auto py-1.5 text-sm'} value={dom} onChange={(x) => setDom(x.target.value)}><option value="all">All domains</option>{['EC2', 'S3', 'IAM', 'VPC', 'Lambda', 'CloudWatch', 'RDS', 'ELB'].map((d) => <option key={d}>{d}</option>)}</select>
            <select id="ex-qdiff" className={inputCls + ' w-auto py-1.5 text-sm'} value={diff} onChange={(x) => setDiff(x.target.value)}><option value="all">Any difficulty</option>{['Easy', 'Medium', 'Hard'].map((d) => <option key={d}>{d}</option>)}</select>
            <div className="flex items-center gap-1"><input id="ex-qn" type="number" min={1} max={pool.length} value={n} onChange={(x) => setN(+x.target.value)} className={inputCls + ' w-16 py-1.5 text-sm'} />
              <Button size="sm" variant="secondary" onClick={() => up({ questionIds: [...pool].sort(() => Math.random() - 0.5).slice(0, n).map((q) => q.id) })}><Shuffle size={13} />Random set</Button></div>
            <Button size="sm" variant="ghost" onClick={() => up({ questionIds: [...new Set([...e.questionIds, ...pool.map((q) => q.id)])] })}>Add all shown</Button>
            <Button size="sm" variant="ghost" onClick={() => up({ questionIds: [] })}>Clear</Button>
          </div>
          <div className="mt-2 max-h-[420px] flex-1 divide-y divide-ink-100 overflow-y-auto rounded-lg ring-1 ring-ink-200 scrollbar-thin">
            {pool.map((q) => (
              <label key={q.id} className="flex cursor-pointer gap-2.5 px-3 py-2 hover:bg-ink-50">
                <input type="checkbox" checked={e.questionIds.includes(q.id)} onChange={() => toggleQ(q.id)} className="mt-0.5 h-4 w-4 rounded" />
                <span className="min-w-0"><span className="line-clamp-2 text-[13px] text-ink-800">{q.text}</span><span className="mt-0.5 flex gap-1"><Pill>{q.domain}</Pill><Pill>{q.difficulty}</Pill><Pill>{q.marks} marks</Pill>{q.type === 'multi' && <Pill tone="blue">Multi-select</Pill>}</span></span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------- questions ------------------------------ */
function Questions() {
  const s = useStore();
  const [q, setQ] = useState('');
  const [dom, setDom] = useState('all');
  const [edit, setEdit] = useState<Question | null>(null);
  const rows = s.questions.filter((x) => (dom === 'all' || x.domain === dom) && (!q || (x.id + x.text).toLowerCase().includes(q.toLowerCase())));
  const newQ = (): Question => ({ id: 'Q' + (101 + s.questions.length + Math.floor(Math.random() * 50)), domain: 'EC2', type: 'single', marks: 2, difficulty: 'Medium', text: '', options: ['A', 'B', 'C', 'D'].map((id) => ({ id, text: '' })) });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" /><input id="qb-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions" className={inputCls + ' h-9 w-64 py-1.5 pl-9 text-sm'} /></div>
        <select id="qb-domain" value={dom} onChange={(e) => setDom(e.target.value)} className={inputCls + ' h-9 w-auto py-1.5 text-sm'}><option value="all">All domains</option>{['EC2', 'S3', 'IAM', 'VPC', 'Lambda', 'CloudWatch', 'RDS', 'ELB'].map((d) => <option key={d}>{d}</option>)}</select>
        <span className="text-[13px] text-ink-500">{rows.length} of {s.questions.length}</span>
        <Button className="ml-auto" onClick={() => setEdit(newQ())}><Plus size={15} />Add question</Button>
      </div>
      <Card className="divide-y divide-ink-100">
        {rows.map((x) => (
          <div key={x.id} className="flex gap-4 px-4 py-3 hover:bg-ink-50/60">
            <span className="w-12 shrink-0 font-mono text-[12px] text-ink-500">{x.id}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] text-ink-800">{x.text}</p>
              <div className="mt-1.5 flex flex-wrap gap-1"><Pill tone="blue">{x.domain}</Pill><Pill>{x.difficulty}</Pill><Pill>{x.marks} marks</Pill><Pill>{x.type === 'multi' ? `Select ${x.selectCount ?? 2}` : 'Single answer'}</Pill>{x.code && <Pill tone="violet">Code</Pill>}<Pill tone="green">Key: {(s.answerKey[x.id] ?? []).join(', ')}</Pill></div>
            </div>
            <button onClick={() => setEdit(x)} className="self-start rounded-md p-1.5 text-ink-500 hover:bg-ink-100 hover:text-ink-800" aria-label="Edit question"><Pencil size={15} /></button>
          </div>
        ))}
        {rows.length === 0 && <Empty icon={<BookOpen size={22} />} title="No questions match" />}
      </Card>
      {edit && <QuestionEditor key={edit.id} q={edit} keyIds={s.answerKey[edit.id] ?? []} onClose={() => setEdit(null)} />}
    </>
  );
}

function QuestionEditor({ q: init, keyIds, onClose }: { q: Question; keyIds: string[]; onClose: () => void }) {
  const [q, setQ] = useState<Question>(init);
  const [key, setKey] = useState<string[]>(keyIds);
  const [err, setErr] = useState('');
  const up = (p: Partial<Question>) => setQ((x) => ({ ...x, ...p }));
  const save = () => {
    if (!q.text.trim()) return setErr('Question text is required.');
    if (q.options.some((o) => !o.text.trim())) return setErr('Fill in every option or remove it.');
    if (!key.length) return setErr('Mark the correct answer.');
    if (q.type === 'single' && key.length !== 1) return setErr('A single-answer question needs exactly one correct option.');
    if (q.type === 'multi' && key.length < 2) return setErr('A multi-select question needs at least two correct options.');
    actions.saveQuestion({ ...q, selectCount: q.type === 'multi' ? key.length : undefined }, key);
    toast({ tone: 'success', title: 'Question saved', body: q.id });
    onClose();
  };
  return (
    <Modal open onClose={onClose} width="max-w-2xl" title={`Question ${q.id}`} footer={<>{err && <span className="mr-auto self-center text-[13px] font-medium text-red-600">{err}</span>}<Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save}><Check size={15} />Save question</Button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-4 gap-3">
          <Field label="Domain"><select className={inputCls} value={q.domain} onChange={(e) => up({ domain: e.target.value as Question['domain'] })}>{['EC2', 'S3', 'IAM', 'VPC', 'Lambda', 'CloudWatch', 'RDS', 'ELB'].map((d) => <option key={d}>{d}</option>)}</select></Field>
          <Field label="Type"><select className={inputCls} value={q.type} onChange={(e) => { up({ type: e.target.value as Question['type'] }); setKey([]); }}><option value="single">Single</option><option value="multi">Multi-select</option></select></Field>
          <Field label="Difficulty"><select className={inputCls} value={q.difficulty} onChange={(e) => up({ difficulty: e.target.value as Question['difficulty'] })}>{['Easy', 'Medium', 'Hard'].map((d) => <option key={d}>{d}</option>)}</select></Field>
          <Field label="Marks"><input type="number" min={1} className={inputCls} value={q.marks} onChange={(e) => up({ marks: +e.target.value })} /></Field>
        </div>
        <Field label="Question"><textarea id="q-text" rows={3} className={inputCls + ' resize-none'} value={q.text} onChange={(e) => up({ text: e.target.value })} /></Field>
        <div>
          <span className="mb-1 block text-[13px] font-medium text-ink-700">Options · tick the correct {q.type === 'multi' ? 'answers' : 'answer'}</span>
          <div className="space-y-2">
            {q.options.map((o, i) => (
              <div key={o.id} className="flex items-center gap-2">
                <button onClick={() => setKey(q.type === 'single' ? [o.id] : key.includes(o.id) ? key.filter((k) => k !== o.id) : [...key, o.id])}
                  className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[13px] font-semibold ring-1', key.includes(o.id) ? 'bg-emerald-600 text-white ring-emerald-600' : 'text-ink-600 ring-ink-200 hover:bg-ink-50')} aria-label={`Mark ${o.id} correct`}>{key.includes(o.id) ? <Check size={15} /> : o.id}</button>
                <input className={inputCls} value={o.text} onChange={(e) => up({ options: q.options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} placeholder={`Option ${o.id}`} />
                {q.options.length > 2 && <button onClick={() => { up({ options: q.options.filter((_, j) => j !== i).map((x, j) => ({ ...x, id: 'ABCDEF'[j] })) }); setKey([]); }} className="rounded-md p-1.5 text-ink-400 hover:text-red-600" aria-label="Remove option"><Trash2 size={15} /></button>}
              </div>
            ))}
          </div>
          {q.options.length < 6 && <Button className="mt-2" size="sm" variant="ghost" onClick={() => up({ options: [...q.options, { id: 'ABCDEF'[q.options.length], text: '' }] })}><Plus size={14} />Add option</Button>}
        </div>
        <p className="rounded-lg bg-ink-50 px-3 py-2 text-[12px] text-ink-600">The answer key is stored apart from the question and is never sent to the learner’s browser in production.</p>
      </div>
    </Modal>
  );
}

/* ------------------------------- learners ------------------------------- */
function Learners() {
  const s = useStore();
  const [q, setQ] = useState('');
  const [batch, setBatch] = useState('all');
  const [adding, setAdding] = useState(false);
  const learners = s.users.filter((u) => u.role === 'learner');
  const batches = [...new Set(learners.map((u) => u.batch!))];
  const rows = learners.filter((u) => (batch === 'all' || u.batch === batch) && (!q || (u.name + u.email + u.candidateId).toLowerCase().includes(q.toLowerCase())));
  const statsFor = (u: User) => { const at = done(s).filter((a) => a.userId === u.id); const avg = at.length ? Math.round(at.reduce((x, a) => x + (a.score ?? 0), 0) / at.length) : null; return { n: at.length, avg, mal: at.some((a) => a.decision?.value === 'malpractice') }; };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" /><input id="ln-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or ID" className={inputCls + ' h-9 w-64 py-1.5 pl-9 text-sm'} /></div>
        <select id="ln-batch" value={batch} onChange={(e) => setBatch(e.target.value)} className={inputCls + ' h-9 w-auto py-1.5 text-sm'}><option value="all">All batches</option>{batches.map((b) => <option key={b}>{b}</option>)}</select>
        <span className="text-[13px] text-ink-500">{rows.length} learners</span>
        <div className="ml-auto flex gap-2"><CsvButtons name="learners" rows={[['Candidate ID', 'Name', 'Email', 'Batch'], ...rows.map((u) => [u.candidateId ?? '', u.name, u.email, u.batch ?? ''])]} /><Button onClick={() => setAdding(true)}><Plus size={15} />Add learner</Button></div>
      </div>
      <Card className="overflow-hidden">
        <div className="max-h-[640px] overflow-auto scrollbar-thin">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="sticky top-0 bg-ink-50 text-left text-[12px] font-medium text-ink-500"><tr><th className="px-4 py-2.5">Learner</th><th className="px-3 py-2.5">Candidate ID</th><th className="px-3 py-2.5">Batch</th><th className="px-3 py-2.5">Exams taken</th><th className="px-3 py-2.5">Average</th><th className="px-3 py-2.5">Integrity</th></tr></thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((u) => { const st = statsFor(u); return (
                <tr key={u.id} className="hover:bg-ink-50/60">
                  <td className="px-4 py-2.5"><div className="flex items-center gap-2.5"><div className="grid h-8 w-8 place-items-center rounded-full text-[11px] font-semibold text-white" style={{ background: `hsl(${u.avatarHue ?? 210} 45% 42%)` }}>{initials(u.name)}</div><div><div className="font-medium text-ink-900">{u.name}</div><div className="text-xs text-ink-500">{u.email}</div></div></div></td>
                  <td className="px-3 py-2.5 font-mono text-[12.5px] text-ink-700">{u.candidateId}</td>
                  <td className="px-3 py-2.5 text-ink-700">{u.batch}</td>
                  <td className="px-3 py-2.5 text-ink-700">{st.n}</td>
                  <td className="px-3 py-2.5 font-medium text-ink-900">{st.avg !== null ? st.avg + '%' : '—'}</td>
                  <td className="px-3 py-2.5">{st.mal ? <Pill tone="red">Malpractice on record</Pill> : <Pill tone="green">Clear</Pill>}</td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
      </Card>
      <PersonModal open={adding} role="learner" batches={batches} onClose={() => setAdding(false)} />
    </>
  );
}

function PersonModal({ open, role, batches = [], onClose }: { open: boolean; role: 'learner' | 'proctor'; batches?: string[]; onClose: () => void }) {
  const s = useStore();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [batch, setBatch] = useState(batches[0] ?? '');
  const [err, setErr] = useState('');
  const save = () => {
    if (!name.trim() || !/^\S+@\S+\.\S+$/.test(email)) return setErr('Enter a name and a valid email.');
    if (s.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) return setErr('That email is already registered.');
    const n = s.users.filter((u) => u.role === role).length;
    actions.addUser({ id: 'u-' + Date.now().toString(36), name: name.trim(), email: email.trim().toLowerCase(), role, ...(role === 'learner' ? { candidateId: `CC-${20000 + n}`, batch, avatarHue: Math.floor(Math.random() * 360) } : {}) });
    toast({ tone: 'success', title: `${role === 'learner' ? 'Learner' : 'Proctor'} added`, body: name });
    setName(''); setEmail(''); setErr(''); onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={role === 'learner' ? 'Add learner' : 'Add proctor'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save}><Plus size={15} />Add</Button></>}>
      <div className="space-y-3">
        <Field label="Full name"><input id="p-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={role === 'learner' ? 'Registered email' : 'Company Google account'}><input id="p-email" type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {role === 'learner' && <Field label="Batch"><select className={inputCls} value={batch} onChange={(e) => setBatch(e.target.value)}>{batches.map((b) => <option key={b}>{b}</option>)}</select></Field>}
        {role === 'learner' && <p className="text-xs text-ink-500">A reference photo is uploaded by the learner at their first identity check.</p>}
        {err && <p className="text-[13px] font-medium text-red-600">{err}</p>}
      </div>
    </Modal>
  );
}

/* ------------------------------- proctors ------------------------------- */
function Proctors() {
  const s = useStore();
  const [adding, setAdding] = useState(false);
  const ps = s.users.filter((u) => u.role === 'proctor');
  return (
    <>
      <div className="mb-4 flex justify-end"><Button onClick={() => setAdding(true)}><Plus size={15} />Add proctor</Button></div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ps.map((p) => {
          const assigned = s.exams.filter((e) => e.proctorIds.includes(p.id));
          const decided = Object.values(s.attempts).filter((a) => a.decision?.by === p.name);
          const live = assigned.filter((e) => e.status === 'live');
          return (
            <Card key={p.id} className="p-4">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-full bg-navy-900 text-sm font-semibold text-white">{initials(p.name)}</div>
                <div className="min-w-0 flex-1"><p className="font-semibold text-ink-900">{p.name}</p><p className="truncate text-xs text-ink-500">{p.email}</p></div>
                {live.length > 0 ? <Pill tone="red"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-600" />On duty</Pill> : <Pill>Available</Pill>}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-ink-50 py-2"><div className="text-lg font-semibold text-ink-900">{assigned.length}</div><div className="text-[11px] text-ink-500">Exams</div></div>
                <div className="rounded-lg bg-ink-50 py-2"><div className="text-lg font-semibold text-ink-900">{decided.length}</div><div className="text-[11px] text-ink-500">Decisions</div></div>
                <div className="rounded-lg bg-ink-50 py-2"><div className="text-lg font-semibold text-ink-900">{decided.filter((a) => a.decision?.value === 'malpractice').length}</div><div className="text-[11px] text-ink-500">Malpractice</div></div>
              </div>
              <div className="mt-3 space-y-1">
                {s.exams.filter((e) => e.status !== 'closed').map((e) => {
                  const on = e.proctorIds.includes(p.id);
                  return (
                    <label key={e.id} className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-[13px] hover:bg-ink-50">
                      <input type="checkbox" checked={on} onChange={() => { actions.saveExam({ ...e, proctorIds: on ? e.proctorIds.filter((x) => x !== p.id) : [...e.proctorIds, p.id] }); toast({ tone: 'success', title: on ? 'Proctor unassigned' : 'Proctor assigned', body: `${p.name} · ${e.code}` }); }} className="h-4 w-4 rounded" />
                      <span className="truncate text-ink-700">{e.code} · {e.title}</span>
                    </label>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>
      <PersonModal open={adding} role="proctor" onClose={() => setAdding(false)} />
    </>
  );
}

/* -------------------------------- reports ------------------------------- */
function Reports() {
  const s = useStore();
  const [kind, setKind] = useState<'exam' | 'batch' | 'question'>('exam');
  const withAttempts = s.exams.filter((e) => done(s).some((a) => a.examId === e.id));
  const [examId, setExamId] = useState(withAttempts.find((e) => e.status === 'closed')?.id ?? withAttempts[0]?.id ?? '');
  const exam = s.exams.find((e) => e.id === examId);
  const at = done(s).filter((a) => a.examId === examId);
  const name = (id: string) => s.users.find((u) => u.id === id)!;

  const examView = exam && (() => {
    const avg = at.length ? Math.round(at.reduce((x, a) => x + (a.score ?? 0), 0) / at.length) : 0;
    const passN = at.filter((a) => (a.score ?? 0) >= exam.passMark).length;
    const levels = at.map((a) => attemptRisk(a, s).level);
    const mal = at.filter((a) => a.decision?.value === 'malpractice').length;
    const dist = Array.from({ length: 10 }, (_, b) => ({ label: `${b * 10}`, value: at.filter((a) => Math.min(9, Math.floor((a.score ?? 0) / 10)) === b).length, color: b * 10 >= exam.passMark ? 'bg-emerald-500' : 'bg-brand-500' }));
    const csv: (string | number)[][] = [['Candidate ID', 'Name', 'Score', 'Pass', 'Risk score', 'Risk level', 'Events', 'Decision', 'Decided by', 'Reason'],
      ...at.map((a) => { const r = attemptRisk(a, s); const u = name(a.userId); return [u.candidateId ?? '', u.name, a.score ?? '', (a.score ?? 0) >= exam.passMark ? 'Yes' : 'No', r.score, r.level, s.events.filter((e) => e.attemptId === a.id).length, a.decision?.value ?? 'pending', a.decision?.by ?? '', a.decision?.reason ?? '']; })];
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <Stat icon={<Users size={17} />} label="Attempts" value={at.length} />
          <Stat icon={<FileBarChart size={17} />} label="Average score" value={avg} sub="percent" />
          <Stat icon={<Check size={17} />} label="Passed" value={passN} tone="text-emerald-600" sub={`pass mark ${exam.passMark}%`} />
          <Stat icon={<Activity size={17} />} label="High / critical risk" value={levels.filter((l) => l === 'high' || l === 'critical').length} tone="text-orange-600" />
          <Stat icon={<ShieldAlert size={17} />} label="Malpractice" value={mal} tone="text-red-600" sub={`${at.filter((a) => !a.decision).length} awaiting decision`} />
        </div>
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2"><CardHeader title="Score distribution" sub="Attempts per 10-point band; green is at or above the pass mark" /><div className="p-5"><Bars data={dist} /></div></Card>
          <Card><CardHeader title="Risk levels" /><div className="p-5"><Donut parts={(['low', 'medium', 'high', 'critical'] as RiskLevel[]).map((l) => ({ label: RISK_STYLE[l].label, value: levels.filter((x) => x === l).length, color: RISK_HEX[l] }))} center={<div><div className="text-2xl font-semibold">{at.length}</div><div className="text-[11px] text-ink-500">attempts</div></div>} /></div></Card>
        </div>
        <Card><CardHeader title="Attempts" right={<CsvButtons name={`exam-report-${exam.code}`} rows={csv} />} />
          <div className="max-h-[420px] overflow-auto scrollbar-thin"><table className="w-full min-w-[720px] text-sm"><thead className="sticky top-0 bg-ink-50 text-left text-[12px] text-ink-500"><tr>{csv[0].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-ink-100">{csv.slice(1).map((r, i) => <tr key={i} className="cursor-pointer hover:bg-ink-50" onClick={() => actions.navigate({ name: 'proctor-review', attemptId: at[i].id })}>{r.map((c, j) => <td key={j} className="px-3 py-2 text-ink-700">{j === 5 ? <span className={RISK_STYLE[c as RiskLevel].text}>{String(c)}</span> : String(c)}</td>)}</tr>)}</tbody></table></div>
        </Card>
      </div>
    );
  })();

  const batchView = (() => {
    const batches = [...new Set(s.exams.map((e) => e.batch))];
    const rows = batches.flatMap((b) => s.exams.filter((e) => e.batch === b).map((e) => {
      const xs = done(s).filter((a) => a.examId === e.id);
      return { b, e, n: xs.length, avg: xs.length ? Math.round(xs.reduce((x, a) => x + (a.score ?? 0), 0) / xs.length) : null, mal: xs.filter((a) => a.decision?.value === 'malpractice').length, high: xs.filter((a) => ['high', 'critical'].includes(attemptRisk(a, s).level)).length };
    })).filter((r) => r.n > 0);
    const csv: (string | number)[][] = [['Batch', 'Exam', 'Date', 'Attempts', 'Average', 'High risk', 'Malpractice'], ...rows.map((r) => [r.b, r.e.code, r.e.date, r.n, r.avg ?? '', r.high, r.mal])];
    return (
      <Card><CardHeader title="Batch report" sub="Scores and integrity across exams" right={<CsvButtons name="batch-report" rows={csv} />} />
        <div className="grid gap-5 p-5 lg:grid-cols-2">
          <div><p className="mb-2 text-[13px] font-medium text-ink-700">Average score by exam</p><Bars data={rows.map((r) => ({ label: r.e.code, value: r.avg ?? 0 }))} fmt={(n) => n + '%'} /></div>
          <div><p className="mb-2 text-[13px] font-medium text-ink-700">High-risk attempts by exam</p><Bars color="bg-orange-400" data={rows.map((r) => ({ label: r.e.code, value: r.high }))} /></div>
        </div>
        <table className="w-full text-sm"><thead className="bg-ink-50 text-left text-[12px] text-ink-500"><tr>{csv[0].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-ink-100">{csv.slice(1).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="px-4 py-2 text-ink-700">{String(c)}</td>)}</tr>)}</tbody></table>
      </Card>
    );
  })();

  const questionView = exam && (() => {
    const qs = exam.questionIds.map((qid) => {
      const q = s.questions.find((x) => x.id === qid)!;
      const tried = at.filter((a) => a.answers[qid]?.length);
      const right = tried.filter((a) => sameSet(a.answers[qid], s.answerKey[qid])).length;
      const pct = tried.length ? Math.round((right / tried.length) * 100) : 0;
      return { q, n: tried.length, right, pct, flag: pct >= 90 ? 'Too easy or leaked?' : pct <= 30 ? 'Too hard or unclear?' : '' };
    }).sort((a, b) => b.pct - a.pct);
    const csv: (string | number)[][] = [['Question', 'Domain', 'Difficulty', 'Answered', 'Correct', '% correct', 'Note'], ...qs.map((r) => [r.q.id, r.q.domain, r.q.difficulty, r.n, r.right, r.pct, r.flag])];
    return (
      <Card><CardHeader title="Question report" sub="How many learners got each question right. Very high rates can mean a question is too easy or has leaked." right={<CsvButtons name={`question-report-${exam.code}`} rows={csv} />} />
        <div className="divide-y divide-ink-100">
          {qs.map((r) => (
            <div key={r.q.id} className="grid grid-cols-[56px_minmax(0,1fr)_200px] items-center gap-4 px-4 py-2.5">
              <span className="font-mono text-[12px] text-ink-500">{r.q.id}</span>
              <div className="min-w-0"><p className="truncate text-[13px] text-ink-800">{r.q.text}</p><div className="mt-0.5 flex gap-1"><Pill>{r.q.domain}</Pill><Pill>{r.q.difficulty}</Pill>{r.flag && <Pill tone={r.pct >= 90 ? 'amber' : 'red'}>{r.flag}</Pill>}</div></div>
              <div className="flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-ink-100"><motion.div initial={{ width: 0 }} animate={{ width: r.pct + '%' }} className={cx('h-full rounded-full', r.pct >= 90 ? 'bg-amber-400' : r.pct <= 30 ? 'bg-red-500' : 'bg-emerald-500')} /></div><span className="w-10 text-right text-[13px] font-semibold text-ink-900">{r.pct}%</span></div>
            </div>
          ))}
        </div>
      </Card>
    );
  })();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={kind} onChange={setKind} items={[{ value: 'exam', label: 'Exam report' }, { value: 'batch', label: 'Batch report' }, { value: 'question', label: 'Question report' }]} />
        {kind !== 'batch' && <select id="rep-exam" value={examId} onChange={(e) => setExamId(e.target.value)} className={inputCls + ' h-9 w-auto py-1.5 text-sm'}>{withAttempts.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.title}</option>)}</select>}
      </div>
      {!exam && kind !== 'batch' ? <Card><Empty icon={<FileBarChart size={22} />} title="No completed attempts yet" /></Card> : kind === 'exam' ? examView : kind === 'batch' ? batchView : questionView}
    </div>
  );
}

/* ------------------------------- settings ------------------------------- */
function Settings() {
  const s = useStore();
  const [w, setW] = useState<RiskWeights>(s.weights);
  const dirty = JSON.stringify(w) !== JSON.stringify(s.weights);
  const types = Object.keys(EVENT_META) as EventType[];
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader title="Event weights" sub="Points each event adds to the raw score. Duration adds points per second for timed events." />
        <div className="divide-y divide-ink-100">
          {types.map((t) => (
            <div key={t} className="grid grid-cols-[minmax(0,1fr)_minmax(0,180px)_90px] items-center gap-4 px-4 py-2.5">
              <div><p className="text-[13.5px] font-medium text-ink-800">{EVENT_META[t].label}</p><p className="text-[11.5px] capitalize text-ink-500">{EVENT_META[t].severity} severity</p></div>
              <div className="flex items-center gap-2"><input type="range" min={0} max={40} value={w.perEvent[t]} onChange={(e) => setW({ ...w, perEvent: { ...w.perEvent, [t]: +e.target.value } })} className="w-full accent-brand-600" aria-label={`${EVENT_META[t].label} weight`} /><span className="w-7 text-right font-mono text-[13px] text-ink-900">{w.perEvent[t]}</span></div>
              {t in DEFAULT_WEIGHTS.perSecond ? (
                <label className="flex items-center gap-1 text-[12px] text-ink-500"><input type="number" step={0.05} min={0} value={w.perSecond[t] ?? 0} onChange={(e) => setW({ ...w, perSecond: { ...w.perSecond, [t]: +e.target.value } })} className={inputCls + ' w-16 px-2 py-1 text-[13px]'} />/s</label>
              ) : <span />}
            </div>
          ))}
        </div>
      </Card>
      <div className="space-y-5">
        <Card>
          <CardHeader title="Risk level thresholds" sub="Score 0–100" />
          <div className="space-y-3 p-4">
            {(['medium', 'high', 'critical'] as const).map((k) => (
              <Field key={k} label={`${RISK_STYLE[k].label} from`}><input type="number" min={1} max={100} className={inputCls} value={w.thresholds[k]} onChange={(e) => setW({ ...w, thresholds: { ...w.thresholds, [k]: +e.target.value } })} /></Field>
            ))}
            <div className="flex h-3 overflow-hidden rounded-full">
              <div className="bg-emerald-500" style={{ width: w.thresholds.medium + '%' }} /><div className="bg-amber-400" style={{ width: w.thresholds.high - w.thresholds.medium + '%' }} />
              <div className="bg-orange-500" style={{ width: w.thresholds.critical - w.thresholds.high + '%' }} /><div className="flex-1 bg-red-600" />
            </div>
          </div>
        </Card>
        <Card className="p-4 text-[13px] text-ink-600">
          <p className="font-medium text-ink-900">How the score works</p>
          <p className="mt-1">Points from every event are added up and mapped onto 0–100 on a curve, so a few serious events raise the score quickly and many small ones level off. The score only puts an attempt in front of a proctor. A person always makes the decision.</p>
        </Card>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setW(DEFAULT_WEIGHTS)}><RotateCcw size={14} />Defaults</Button>
          <Button className="flex-1" disabled={!dirty || !(w.thresholds.medium < w.thresholds.high && w.thresholds.high < w.thresholds.critical)} onClick={() => { actions.setWeights(w); toast({ tone: 'success', title: 'Risk settings saved', body: 'Scores are recalculated for every attempt.' }); }}><Check size={15} />Save settings</Button>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------- audit -------------------------------- */
function Audit() {
  const s = useStore();
  const [q, setQ] = useState('');
  const rows = [...s.audit].sort((a, b) => b.at - a.at).filter((r) => !q || (r.actor + r.action + r.target + (r.detail ?? '')).toLowerCase().includes(q.toLowerCase()));
  const csv: (string | number)[][] = [['Time', 'Actor', 'Role', 'Action', 'Target', 'Detail'], ...rows.map((r) => [new Date(r.at).toISOString(), r.actor, r.role, r.action, r.target, r.detail ?? ''])];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" /><input id="audit-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by actor, action or target" className={inputCls + ' h-9 w-72 py-1.5 pl-9 text-sm'} /></div>
        <span className="text-[13px] text-ink-500">{rows.length} entries · append-only</span>
        <div className="ml-auto"><CsvButtons name="audit-log" rows={csv} /></div>
      </div>
      <Card className="overflow-hidden">
        <div className="max-h-[680px] overflow-auto scrollbar-thin">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="sticky top-0 bg-ink-50 text-left text-[12px] font-medium text-ink-500"><tr><th className="px-4 py-2.5">Time</th><th className="px-3 py-2.5">Actor</th><th className="px-3 py-2.5">Action</th><th className="px-3 py-2.5">Target</th><th className="px-3 py-2.5">Detail</th></tr></thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-[12px] text-ink-500">{fmtDate(r.at)} {fmtTime(r.at)}</td>
                  <td className="px-3 py-2"><span className="text-ink-900">{r.actor}</span> <span className="text-[11.5px] capitalize text-ink-400">{r.role}</span></td>
                  <td className="px-3 py-2"><code className="rounded bg-ink-100 px-1.5 py-0.5 text-[12px] text-ink-700">{r.action}</code></td>
                  <td className="px-3 py-2 font-mono text-[12px] text-ink-600">{r.target}</td>
                  <td className="max-w-[320px] truncate px-3 py-2 text-ink-600" title={r.detail}>{r.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <Empty icon={<Copy size={22} />} title="No matching entries" />}
        </div>
      </Card>
    </>
  );
}
