import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, BadgeCheck, CheckCheck, CheckCircle2, ChevronRight, Clock, Eye, Flag, Gauge, HelpCircle, ScanFace, ShieldAlert, ShieldCheck, Trophy, UserX } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { actions, attemptRisk, examOf, toast, useStore, userOf } from '../../lib/store';
import { EVENT_META, RISK_STYLE } from '../../lib/risk';
import type { Decision, EventType, ProctorEvent } from '../../lib/types';
import { ProctorShell } from '../../components/Shell';
import { Button, Card, CardHeader, Counter, Empty, Field, Modal, Pill, RiskBadge, SeverityBadge, SimTag, cx, fmtTime, hms, inputCls } from '../../components/ui';
import { SimFeed } from '../../components/SimFeed';
import { AllowResumeButton, canResume, ResetAttemptButton } from '../../components/AllowResume';
import { AnswersCard } from './Answers';

const SEV_DOT = { critical: 'bg-red-600', high: 'bg-orange-500', medium: 'bg-amber-400', low: 'bg-slate-400' } as const;

const DECISIONS: { v: Decision; label: string; desc: string; icon: JSX.Element; on: string }[] = [
  { v: 'cleared', label: 'Cleared', desc: 'No integrity concern. Result can be released.', icon: <ShieldCheck size={18} />, on: 'bg-emerald-50 ring-emerald-400 text-emerald-800' },
  { v: 'malpractice', label: 'Malpractice suspected', desc: 'Result is withheld. A note is required.', icon: <ShieldAlert size={18} />, on: 'bg-red-50 ring-red-400 text-red-800' },
  { v: 'further_review', label: 'Needs further review', desc: 'Escalate to a second proctor or admin.', icon: <HelpCircle size={18} />, on: 'bg-amber-50 ring-amber-400 text-amber-800' },
];

const REASONS: Record<Decision, string[]> = {
  cleared: ['No integrity concerns', 'Events explained by technical issues', 'Brief events consistent with normal behaviour'],
  malpractice: ['Second person present', 'Repeated tab switching to other content', 'Talking with another person', 'Identity does not match', 'Camera deliberately covered or turned away'],
  further_review: ['Evidence unclear, second opinion needed', 'Identity check inconclusive', 'Candidate reported a technical issue'],
};

/** The attempt can disappear (reset by an admin); go back to the list instead of failing. */
export default function Review({ attemptId }: { attemptId: string }) {
  const exists = !!useStore().attempts[attemptId];
  useEffect(() => { if (!exists) actions.navigate({ name: 'proctor-queue' }); }, [exists]);
  return exists ? <ReviewPage attemptId={attemptId} /> : null;
}

function ReviewPage({ attemptId }: { attemptId: string }) {
  const s = useStore();
  const a = s.attempts[attemptId];
  const exam = examOf(a, s);
  const u = userOf(a, s);
  const risk = attemptRisk(a, s);
  const evs = useMemo(() => s.events.filter((e) => e.attemptId === a.id).sort((x, y) => x.at - y.at), [s.events, a.id]);
  const [open, setOpen] = useState<ProctorEvent | null>(null);
  const [filter, setFilter] = useState<EventType | 'all'>('all');
  const [decision, setDecision] = useState<Decision | null>(a.decision?.value ?? null);
  const [reason, setReason] = useState(a.decision?.reason ?? '');
  const [note, setNote] = useState(a.decision?.note ?? '');
  const [err, setErr] = useState('');

  useEffect(() => { setDecision(a.decision?.value ?? null); setReason(a.decision?.reason ?? ''); setNote(a.decision?.note ?? ''); setErr(''); setFilter('all'); }, [attemptId]); // eslint-disable-line

  const start = a.startedAt ?? evs[0]?.at ?? Date.now();
  const end = a.submittedAt ?? s.now;
  const span = Math.max(60_000, end - start);
  const taken = Math.round((end - start - a.pausedMs) / 1000);
  const byType = useMemo(() => {
    const m = new Map<EventType, { n: number; dur: number }>();
    evs.forEach((e) => { const x = m.get(e.type) ?? { n: 0, dur: 0 }; m.set(e.type, { n: x.n + 1, dur: x.dur + e.durationSec }); });
    return [...m.entries()].sort((x, y) => y[1].n - x[1].n);
  }, [evs]);
  const maxN = Math.max(1, ...byType.map(([, v]) => v.n));
  const shown = filter === 'all' ? evs : evs.filter((e) => e.type === filter);
  const unreviewed = evs.filter((e) => !e.reviewed).length;
  const pass = (a.score ?? 0) >= exam.passMark;

  // queue order for "next attempt"
  const queue = Object.values(s.attempts)
    .filter((x) => (x.status === 'submitted' || x.status === 'terminated') && (!x.decision || x.decision.value === 'further_review'))
    .map((x) => ({ x, score: attemptRisk(x, s).score })).sort((p, q) => q.score - p.score).map((p) => p.x.id);
  const next = queue.find((id) => id !== a.id);

  const save = (goNext: boolean) => {
    if (!decision) { setErr('Choose a decision.'); return; }
    if (!reason.trim()) { setErr('Give a reason for the decision.'); return; }
    if (decision === 'malpractice' && note.trim().length < 15) { setErr('A note of at least 15 characters is required for malpractice.'); return; }
    setErr('');
    actions.decide(a.id, decision, reason.trim(), note.trim());
    toast({ tone: decision === 'malpractice' ? 'danger' : decision === 'cleared' ? 'success' : 'warning', title: 'Decision saved', body: `${u.name}: ${DECISIONS.find((d) => d.v === decision)!.label}. Recorded with your name and the time.` });
    if (goNext && next) actions.navigate({ name: 'proctor-review', attemptId: next });
  };

  const tiles = [
    { label: 'Exam score', value: <><Counter value={a.score ?? 0} />%</>, sub: a.status === 'in_progress' ? 'Exam in progress' : a.gradingPending ? 'Provisional: answers to mark' : pass ? `Pass (≥ ${exam.passMark}%)` : `Below pass mark ${exam.passMark}%`, icon: <Trophy size={16} />, tone: a.gradingPending ? 'text-amber-600' : pass ? 'text-emerald-600' : 'text-ink-500' },
    { label: 'Risk score', value: <Counter value={risk.score} />, sub: RISK_STYLE[risk.level].label + ' risk', icon: <Gauge size={16} />, tone: RISK_STYLE[risk.level].text },
    { label: 'Flagged events', value: <Counter value={evs.length} />, sub: `${unreviewed} not reviewed`, icon: <Flag size={16} />, tone: unreviewed ? 'text-orange-600' : 'text-emerald-600' },
    { label: 'Time taken', value: hms(Math.max(0, taken)), sub: `of ${exam.durationMin} min`, icon: <Clock size={16} />, tone: 'text-ink-500' },
  ];

  return (
    <ProctorShell active="queue">
      <div className="mx-auto max-w-[1440px] px-4 py-5 lg:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button onClick={() => actions.navigate({ name: 'proctor-queue' })} className="inline-flex items-center gap-1 text-[13px] text-ink-500 hover:text-ink-800"><ArrowLeft size={14} />Review queue</button>
          <div className="flex items-center gap-3">
            <ResetAttemptButton attempt={a} />
            {next && <button onClick={() => actions.navigate({ name: 'proctor-review', attemptId: next })} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-600 hover:underline">Skip to next attempt<ChevronRight size={14} /></button>}
          </div>
        </div>

        {/* header */}
        <Card className="mt-3 overflow-hidden">
          <div className="flex flex-wrap items-center gap-4 border-b border-ink-100 bg-navy-900 px-5 py-4 text-white">
            <div className="grid h-12 w-12 place-items-center overflow-hidden rounded-full ring-2 ring-white/20"><SimFeed snap={{ scene: 'normal', hue: a.hue }} label={false} className="h-full w-full" /></div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight">{u.name}</h1>
                <span className="font-mono text-[13px] text-slate-400">{u.candidateId}</span>
                {a.status === 'terminated' && <Pill tone="red">Ended by proctor</Pill>}
                {a.flagged && <Pill tone="red"><Flag size={11} />Flagged</Pill>}
                {!a.live && <SimTag />}
              </div>
              <p className="mt-0.5 truncate text-[13px] text-slate-400">{exam.title} · {exam.code} · Attempt #{a.attemptNo} · {new Date(start).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
            </div>
            <div className="flex items-center gap-2">
              {a.resumePending && <Pill tone="green">Resume allowed · waiting for learner</Pill>}
              {a.resumeRequestedAt && !a.resumePending && <Pill tone="amber">Resume requested</Pill>}
              <RiskBadge level={risk.level} score={risk.score} pulse />
              {a.decision && <Pill tone={a.decision.value === 'cleared' ? 'green' : a.decision.value === 'malpractice' ? 'red' : 'amber'}>{DECISIONS.find((d) => d.v === a.decision!.value)!.label}</Pill>}
            </div>
          </div>
          <div className="grid grid-cols-2 divide-ink-100 lg:grid-cols-4 lg:divide-x">
            {tiles.map((t) => (
              <div key={t.label} className="px-5 py-4">
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-500">{t.icon}{t.label}</div>
                <div className="mt-1 text-[26px] font-semibold tracking-tight text-ink-900">{t.value}</div>
                <div className={cx('text-xs font-medium', t.tone)}>{t.sub}</div>
              </div>
            ))}
          </div>
        </Card>

        {canResume(a, exam.status === 'live') && (
          <div className={cx('mt-3 flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-[14px] ring-1', a.resumeRequestedAt ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-white text-ink-700 ring-ink-200')} data-testid="resume-bar">
            <p className="min-w-0 flex-1">
              {a.resumeRequestedAt
                ? <><b>{u.name} asked to resume</b> at {fmtTime(a.resumeRequestedAt)}{a.resumeNote ? `: “${a.resumeNote}”` : '.'}</>
                : <>The exam stopped{a.status === 'terminated' ? ' (ended by a proctor)' : a.lastActivity.startsWith('Auto-submitted') ? ' (auto-submitted)' : ''}. If it stopped by mistake, you can let {u.name} continue from where they stopped.</>}
            </p>
            <AllowResumeButton attempt={a} />
          </div>
        )}

        <AnswersCard attempt={a} />

        {/* timeline */}
        <Card className="mt-5">
          <CardHeader title="Event timeline" sub={`${fmtTime(start)} → ${fmtTime(end)} · click a marker to open its evidence`} right={
            <div className="flex items-center gap-3 text-[11.5px] text-ink-500">{(['critical', 'high', 'medium', 'low'] as const).map((k) => <span key={k} className="flex items-center gap-1 capitalize"><span className={cx('h-2 w-2 rounded-full', SEV_DOT[k])} />{k}</span>)}</div>
          } />
          <div className="px-5 pb-5 pt-6">
            <div className="relative h-16">
              <div className="absolute inset-x-0 top-7 h-1.5 rounded-full bg-ink-100" />
              {evs.filter((e) => e.durationSec).map((e) => (
                <span key={'d' + e.id} className={cx('absolute top-7 h-1.5 rounded-full opacity-70', SEV_DOT[e.severity])}
                  style={{ left: Math.min(100, ((e.at - start) / span) * 100) + '%', width: Math.max(0.6, ((e.durationSec * 1000) / span) * 100) + '%' }} />
              ))}
              {evs.map((e, i) => {
                const left = Math.min(100, Math.max(0, ((e.at - start) / span) * 100));
                return (
                  <button key={e.id} onClick={() => setOpen(e)} title={`${EVENT_META[e.type].label} · ${fmtTime(e.at)}`}
                    className="group absolute top-0 -translate-x-1/2" style={{ left: left + '%' }}>
                    <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.02 }}
                      className={cx('block h-4 w-4 rounded-full ring-2 ring-white shadow transition group-hover:scale-125', SEV_DOT[e.severity], e.reviewed && 'opacity-50', i % 2 ? 'mt-10' : 'mt-1')} />
                  </button>
                );
              })}
            </div>
            <div className="mt-1 flex justify-between font-mono text-[11px] text-ink-400">
              {[0, 0.25, 0.5, 0.75, 1].map((f) => <span key={f}>{fmtTime(start + span * f).slice(0, 5)}</span>)}
            </div>
          </div>
        </Card>

        <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
          {/* evidence */}
          <Card>
            <CardHeader title="Evidence" sub={`${shown.length} event${shown.length === 1 ? '' : 's'} with snapshots`} right={
              unreviewed > 0 && <Button size="sm" variant="secondary" onClick={() => { actions.reviewAllFor(a.id); toast({ tone: 'success', title: 'All events marked reviewed' }); }}><CheckCheck size={14} />Mark all reviewed</Button>
            } />
            <div className="flex gap-1.5 overflow-x-auto border-b border-ink-100 px-4 py-2.5 scrollbar-thin">
              <FilterChip on={filter === 'all'} onClick={() => setFilter('all')}>All · {evs.length}</FilterChip>
              {byType.map(([t, v]) => <FilterChip key={t} on={filter === t} onClick={() => setFilter(t)}>{EVENT_META[t].label} · {v.n}</FilterChip>)}
            </div>
            {shown.length === 0 ? (
              <Empty icon={<BadgeCheck size={22} />} title="No flagged events" body="Nothing was detected during this attempt." />
            ) : (
              <div className="grid gap-3 p-4 sm:grid-cols-2 2xl:grid-cols-3">
                <AnimatePresence initial={false}>
                  {shown.map((e) => (
                    <motion.div layout key={e.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                      className={cx('group overflow-hidden rounded-xl ring-1 transition hover:shadow-lift', e.severity === 'critical' ? 'ring-red-200' : 'ring-ink-200')}>
                      <button onClick={() => setOpen(e)} className="relative block aspect-[4/3] w-full bg-navy-950">
                        {e.snapshot && <SimFeed snap={e.snapshot} className="h-full w-full" label={false} />}
                        <span className="absolute left-2 top-2"><SeverityBadge s={e.severity} /></span>
                        {e.reviewed && <span className="absolute right-2 top-2 flex items-center gap-1 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[11px] font-semibold text-white"><CheckCircle2 size={11} />Reviewed</span>}
                        <span className="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[11px] text-white">{fmtTime(e.at)}</span>
                        <span className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100"><Eye className="text-white" /></span>
                      </button>
                      <div className="flex items-center gap-2 px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-semibold text-ink-900">{EVENT_META[e.type].label}</p>
                          <p className="text-[11.5px] text-ink-500">{e.durationSec ? `${e.durationSec}s` : 'Instant'}{e.simulated && ' · simulated'}</p>
                        </div>
                        <Button size="sm" variant={e.reviewed ? 'ghost' : 'secondary'} onClick={() => actions.reviewEvent(e.id, !e.reviewed)}>{e.reviewed ? 'Undo' : 'Review'}</Button>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </Card>

          <div className="space-y-5">
            {/* identity */}
            <Card>
              <CardHeader title="Identity verification" icon={<ScanFace size={16} />} right={
                a.identity.status === 'verified' ? <Pill tone="green"><BadgeCheck size={12} />Verified</Pill> : a.identity.status === 'mismatch' ? <Pill tone="red"><UserX size={12} />Mismatch</Pill> : a.identity.status === 'pending' ? <Pill tone="amber">Waiting for proctor</Pill> : <Pill>Not checked</Pill>
              } />
              <div className="grid grid-cols-2 gap-3 p-4">
                <figure>
                  <div className="aspect-square overflow-hidden rounded-lg bg-ink-100 ring-1 ring-ink-200">
                    {u.photoUrl ? <img src={u.photoUrl} alt="Registered photo" className="h-full w-full object-cover" /> : a.identity.simulated ? <SimFeed snap={{ scene: 'normal', hue: a.hue }} label={false} className="h-full w-full" /> : <div className="grid h-full place-items-center p-3 text-center text-[12px] text-ink-500">No registered photo on file. Compare with the ID card.</div>}
                  </div>
                  <figcaption className="mt-1.5 text-[12px] text-ink-500">Registered photo</figcaption>
                </figure>
                <figure>
                  <div className="aspect-square overflow-hidden rounded-lg bg-ink-100 ring-1 ring-ink-200">
                    {a.identity.capturedUrl ? <img src={a.identity.capturedUrl} alt="Photo taken at exam start" className="h-full w-full scale-x-[-1] object-cover" /> : a.identity.simulated ? <SimFeed snap={{ scene: 'normal', hue: a.identity.status === 'mismatch' ? (a.hue + 150) % 360 : a.hue }} label={false} className="h-full w-full" /> : <div className="grid h-full place-items-center p-3 text-center text-[12px] text-ink-500">No photo taken yet.</div>}
                  </div>
                  <figcaption className="mt-1.5 text-[12px] text-ink-500">Exam-start photo</figcaption>
                </figure>
              </div>
              <div className="border-t border-ink-100 px-4 py-3 text-[12.5px] text-ink-600">
                <p><span className="font-medium text-ink-800">Match: </span>{a.identity.simulated ? 'simulated in demo mode. No face-recognition model is configured: compare the photos yourself.' : 'decided by a proctor comparing the photos. No automatic face-match score is used.'}</p>
                {a.identity.capturedUrl && a.identity.status !== 'verified' && a.identity.status !== 'mismatch' && (
                  <div className="mt-2.5 flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => actions.verifyIdentity(a.id, true)}><BadgeCheck size={14} />Photos match</Button>
                    <Button size="sm" variant="secondary" className="text-red-700" onClick={() => actions.verifyIdentity(a.id, false)}><UserX size={14} />Mismatch</Button>
                  </div>
                )}
              </div>
            </Card>

            {/* by type */}
            <Card>
              <CardHeader title="Events by type" sub={`${evs.length} total`} />
              <div className="space-y-2.5 p-4">
                {byType.length === 0 && <p className="text-sm text-ink-500">No events.</p>}
                {byType.map(([t, v]) => (
                  <div key={t}>
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="flex items-center gap-1.5 text-ink-700"><span className={cx('h-2 w-2 rounded-full', SEV_DOT[EVENT_META[t].severity])} />{EVENT_META[t].label}</span>
                      <span className="font-mono text-ink-500">{v.n}{v.dur ? ` · ${v.dur}s` : ''}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-100">
                      <motion.div initial={{ width: 0 }} animate={{ width: `${(v.n / maxN) * 100}%` }} className={cx('h-full rounded-full', SEV_DOT[EVENT_META[t].severity])} />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* decision */}
            <Card className="ring-brand-200">
              <CardHeader title="Final proctor decision" sub="Saved with your name and the time, and written to the audit log." />
              <div className="space-y-3 p-4">
                <div className="space-y-2">
                  {DECISIONS.map((d) => (
                    <button key={d.v} id={'decision-' + d.v} onClick={() => { setDecision(d.v); if (!REASONS[d.v].includes(reason)) setReason(''); }}
                      className={cx('flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left ring-1 transition', decision === d.v ? d.on + ' ring-2' : 'ring-ink-200 hover:bg-ink-50')}>
                      <span className="mt-0.5">{d.icon}</span>
                      <span><span className="block text-[13.5px] font-semibold">{d.label}</span><span className="block text-[12px] opacity-80">{d.desc}</span></span>
                    </button>
                  ))}
                </div>
                {decision && (
                  <>
                    <Field label="Reason">
                      <select id="decision-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls}>
                        <option value="">Choose a reason…</option>
                        {REASONS[decision].map((r) => <option key={r}>{r}</option>)}
                      </select>
                    </Field>
                    <Field label={decision === 'malpractice' ? 'Proctor remarks (required)' : 'Proctor remarks'}>
                      <textarea id="decision-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls + ' resize-none'} placeholder="What did you see in the evidence?" />
                    </Field>
                  </>
                )}
                {err && <p className="text-[13px] font-medium text-red-600">{err}</p>}
                {a.decision && (
                  <p className="rounded-lg bg-ink-50 px-3 py-2 text-[12px] text-ink-600">Last saved by <b className="text-ink-800">{a.decision.by}</b> at {new Date(a.decision.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
                )}
                <div className="flex gap-2 pt-1">
                  <Button className="flex-1" variant="secondary" onClick={() => save(false)}>Save decision</Button>
                  <Button className="flex-1" onClick={() => save(true)} disabled={!next}>Save & next<ArrowRight size={15} /></Button>
                </div>
              </div>
            </Card>

            {a.notes.length > 0 && (
              <Card>
                <CardHeader title="Notes from live proctoring" />
                <ul className="divide-y divide-ink-100">{a.notes.map((n, i) => <li key={i} className="px-4 py-2.5 text-[13px]"><span className="text-ink-800">{n.text}</span><span className="block text-[11.5px] text-ink-500">{n.by} · {fmtTime(n.at)}</span></li>)}</ul>
              </Card>
            )}
          </div>
        </div>
      </div>

      <Modal open={!!open} onClose={() => setOpen(null)} width="max-w-2xl" title={open ? EVENT_META[open.type].label : ''}
        footer={open && <>
          <Button variant="secondary" onClick={() => { const i = evs.findIndex((e) => e.id === open.id); setOpen(evs[i - 1] ?? open); }} disabled={evs[0]?.id === open.id}><ArrowLeft size={14} />Previous</Button>
          <Button variant="secondary" onClick={() => { const i = evs.findIndex((e) => e.id === open.id); setOpen(evs[i + 1] ?? open); }} disabled={evs[evs.length - 1]?.id === open.id}>Next<ArrowRight size={14} /></Button>
          <Button onClick={() => { actions.reviewEvent(open.id, true); const i = evs.findIndex((e) => e.id === open.id); setOpen(evs[i + 1] ?? null); }}><CheckCheck size={15} />Mark reviewed</Button>
        </>}>
        {open && (
          <div>
            <div className="relative aspect-video overflow-hidden rounded-lg bg-navy-950">{open.snapshot && <SimFeed snap={open.snapshot} className="h-full w-full" />}</div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
              <div><dt className="text-ink-500">Time</dt><dd className="font-mono text-ink-900">{fmtTime(open.at)}</dd></div>
              <div><dt className="text-ink-500">Severity</dt><dd><SeverityBadge s={open.severity} /></dd></div>
              <div><dt className="text-ink-500">Duration</dt><dd className="text-ink-900">{open.durationSec ? `${open.durationSec} s` : 'Instant'}</dd></div>
              <div><dt className="text-ink-500">Source</dt><dd className="text-ink-900">{open.simulated ? 'Simulated (demo)' : 'Browser detector'}</dd></div>
            </dl>
            <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800">An event is a signal, not proof. Look at the snapshot and the events around it before you decide.</p>
          </div>
        )}
      </Modal>
    </ProctorShell>
  );
}

function FilterChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} className={cx('whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium ring-1 transition', on ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-ink-600 ring-ink-200 hover:bg-ink-50')}>{children}</button>;
}
