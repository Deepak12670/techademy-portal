import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Ban, Camera, CheckCheck, Clock, Flag, Mic, PauseCircle, PlayCircle, Plus, RotateCw, ScanFace, Send, StickyNote, TriangleAlert, Wifi } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { actions, attemptRisk, examOf, me, remainingSec, toast, useStore, userOf } from '../../lib/store';
import { EVENT_META } from '../../lib/risk';
import { ProctorShell } from '../../components/Shell';
import { AllowResumeButton, ResetAttemptButton } from '../../components/AllowResume';
import { Button, Card, CardHeader, Empty, Field, Modal, Pill, RiskBadge, SeverityBadge, SimTag, ago, cx, fmtTime, hms, inputCls } from '../../components/ui';
import { CandidateFeed, MessageModal, QuickReplies } from '../../components/proctor';
import { SimFeed } from '../../components/SimFeed';

/** The attempt can disappear (reset by an admin); go back to the list instead of failing. */
export default function Monitor({ attemptId }: { attemptId: string }) {
  const exists = !!useStore().attempts[attemptId];
  useEffect(() => { if (!exists) actions.navigate({ name: 'proctor-live' }); }, [exists]);
  return exists ? <MonitorPage attemptId={attemptId} /> : null;
}

function MonitorPage({ attemptId }: { attemptId: string }) {
  const s = useStore();
  const a = s.attempts[attemptId];
  const exam = examOf(a, s);
  const u = userOf(a, s);
  const risk = attemptRisk(a, s);
  const evs = useMemo(() => s.events.filter((e) => e.attemptId === a.id).sort((x, y) => y.at - x.at), [s.events, a.id]);
  const [msg, setMsg] = useState(false);
  const [end, setEnd] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [chat, setChat] = useState('');
  const answered = Object.values(a.answers).filter((x) => x.length).length;
  const rem = remainingSec(a, exam, s.now);
  const done = a.status === 'submitted' || a.status === 'terminated';
  const thread = s.messages.filter((m) => m.examId === exam.id && (m.attemptId === a.id || !m.attemptId)).sort((x, y) => x.at - y.at);
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { actions.markRead(thread.filter((m) => !m.readByProctor).map((m) => m.id), 'proctor'); chatEnd.current?.scrollIntoView({ block: 'nearest' }); }, [thread.length]); // eslint-disable-line
  const user = me(s)!;
  const canEnd = user.role === 'proctor' || user.role === 'admin';

  const status = [
    { icon: <Camera size={15} />, label: 'Camera', v: a.camera === 'on' ? 'On' : a.camera === 'blocked' ? 'Blocked' : 'Off', ok: a.camera === 'on' },
    { icon: <Mic size={15} />, label: 'Microphone', v: !exam.rules.microphone ? 'Not required' : a.mic === 'on' ? 'On' : 'Off', ok: !exam.rules.microphone || a.mic === 'on' },
    { icon: <ScanFace size={15} />, label: 'Face', v: a.face === 'ok' ? 'One face' : a.face === 'none' ? 'Not detected' : a.face === 'multiple' ? 'Multiple' : a.face === 'away' ? 'Looking away' : '—', ok: a.face === 'ok' },
    { icon: <Wifi size={15} />, label: 'Connection', v: a.status === 'disconnected' ? 'Lost' : 'Online', ok: a.status !== 'disconnected' },
  ];

  return (
    <ProctorShell active="live">
      <div className="px-4 py-5 lg:px-6">
        <button onClick={() => actions.navigate({ name: 'proctor-live' })} className="mb-3 inline-flex items-center gap-1 text-[13px] text-ink-500 hover:text-ink-800"><ArrowLeft size={14} />Live grid</button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[22px] font-semibold tracking-tight text-ink-900">{u.name}</h1>
          <span className="font-mono text-sm text-ink-500">{u.candidateId}</span>
          <RiskBadge level={risk.level} score={risk.score} pulse />
          {a.flagged && <Pill tone="red"><Flag size={11} />Flagged</Pill>}
          {a.pausedAt && <Pill tone="blue"><PauseCircle size={11} />Timer paused</Pill>}
          {!a.live && <SimTag />}
          {a.resumePending && <Pill tone="green">Resume allowed · waiting for learner</Pill>}
          {a.resumeRequestedAt && <Pill tone="amber">Resume requested{a.resumeNote ? `: ${a.resumeNote}` : ''}</Pill>}
          <span className="ml-auto text-[13px] text-ink-500">{exam.title}</span>
          {canEnd && <AllowResumeButton attempt={a} />}
          <ResetAttemptButton attempt={a} />
        </div>

        <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="space-y-5">
            <Card className="overflow-hidden">
              <div className="relative aspect-video bg-navy-950">
                <CandidateFeed a={a} className="h-full w-full" />
                <div className="absolute left-3 top-3 flex gap-1.5">
                  <span className="flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[11.5px] font-medium text-white backdrop-blur"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />{done ? 'Ended' : `Snapshot · ${a.liveSnapAt ? ago(a.liveSnapAt, s.now) : 'refreshes every 20 s'}`}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 divide-x divide-y divide-ink-100 border-t border-ink-100 sm:grid-cols-4 sm:divide-y-0">
                {status.map((x) => (
                  <div key={x.label} className="flex items-center gap-2.5 px-4 py-3">
                    <span className={cx('grid h-8 w-8 place-items-center rounded-lg', x.ok ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600')}>{x.icon}</span>
                    <div><p className="text-[11.5px] text-ink-500">{x.label}</p><p className={cx('text-[13px] font-semibold', x.ok ? 'text-ink-900' : 'text-red-600')}>{x.v}</p></div>
                  </div>
                ))}
              </div>
            </Card>

            <Card>
              <CardHeader title="Examination progress" sub={`Attempt ${a.attemptNo} · started ${a.startedAt ? fmtTime(a.startedAt) : '—'}`} />
              <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
                <Kpi l="Current question" v={done ? '—' : `${a.currentIndex + 1} / ${a.questionOrder.length}`} />
                <Kpi l="Answered" v={`${answered}`} />
                <Kpi l="Marked for review" v={`${a.marked.length}`} />
                <Kpi l="Time remaining" v={done ? 'Submitted' : hms(rem)} mono />
              </div>
              <div className="px-4 pb-4">
                <div className="flex gap-0.5">
                  {a.questionOrder.map((q, i) => <span key={q} title={`Q${i + 1}`} className={cx('h-2 flex-1 rounded-sm', a.answers[q]?.length ? 'bg-brand-500' : 'bg-ink-200', i === a.currentIndex && !done && 'ring-2 ring-navy-900 ring-offset-1', a.marked.includes(q) && 'bg-amber-400')} />)}
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader title="Proctor controls" sub="Every action is logged with your name and the time" />
              <div className="flex flex-wrap gap-2 p-4">
                <Button variant="secondary" disabled={done} onClick={() => setMsg(true)}><TriangleAlert size={15} className="text-amber-500" />Send warning / message</Button>
                <Button variant="secondary" onClick={() => { actions.flag(a.id, !a.flagged); toast({ tone: 'info', title: a.flagged ? 'Flag removed' : 'Attempt flagged for review' }); }}><Flag size={15} className={a.flagged ? 'text-red-600' : ''} />{a.flagged ? 'Remove flag' : 'Flag candidate'}</Button>
                <Button variant="secondary" disabled={!evs.some((e) => !e.reviewed)} onClick={() => { actions.reviewAllFor(a.id); toast({ tone: 'success', title: 'All alerts marked reviewed' }); }}><CheckCheck size={15} />Mark alerts reviewed</Button>
                <Button variant="secondary" disabled={done} onClick={() => { actions.pause(a.id, !a.pausedAt); toast({ tone: 'info', title: a.pausedAt ? 'Timer resumed' : 'Timer paused', body: 'Use only for genuine technical issues.' }); }}>{a.pausedAt ? <PlayCircle size={15} /> : <PauseCircle size={15} />}{a.pausedAt ? 'Resume timer' : 'Pause timer'}</Button>
                <Button variant="secondary" disabled={done} onClick={() => { actions.extraTime(a.id, 10); toast({ tone: 'success', title: '10 minutes added' }); }}><Plus size={15} />Add 10 min</Button>
                <Button variant="secondary" disabled={done} onClick={() => { actions.sendMessage({ examId: exam.id, attemptId: a.id, from: 'proctor', fromName: user.name, kind: 'warning', text: 'Room re-check: please slowly turn your camera around the room and across your desk, then continue.', needsAck: true }); toast({ tone: 'info', title: 'Room re-check requested' }); }}><RotateCw size={15} />Request room re-check</Button>
                {canEnd && <Button variant="danger" disabled={done} onClick={() => setEnd(true)} className="sm:ml-auto"><Ban size={15} />End examination</Button>}
              </div>
            </Card>
          </div>

          <div className="space-y-5">
            <Card>
              <CardHeader title="Event timeline" sub={`${evs.length} events · ${evs.filter((e) => !e.reviewed).length} unreviewed`} />
              <div className="max-h-[420px] overflow-y-auto scrollbar-thin">
                {evs.length === 0 ? <Empty icon={<CheckCheck />} title="No events" body="Nothing has been flagged for this candidate." /> : (
                  <ol className="relative px-4 py-3">
                    <span className="absolute bottom-4 left-[27px] top-4 w-px bg-ink-200" />
                    <AnimatePresence initial={false}>
                      {evs.map((e) => (
                        <motion.li key={e.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="relative mb-3 flex gap-3">
                          <span className={cx('relative z-10 mt-1 h-[22px] w-[22px] shrink-0 rounded-full border-4 border-white', e.severity === 'critical' ? 'bg-red-600' : e.severity === 'high' ? 'bg-orange-500' : e.severity === 'medium' ? 'bg-amber-400' : 'bg-ink-300')} />
                          <div className={cx('flex flex-1 gap-3 rounded-lg p-2 ring-1', e.reviewed ? 'bg-ink-50 ring-ink-100' : 'bg-white ring-ink-200')}>
                            <div className="h-12 w-16 shrink-0 overflow-hidden rounded-md bg-navy-950">{e.snapshot && <SimFeed snap={e.snapshot} className="h-full w-full" label={false} />}</div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5"><p className="truncate text-[13px] font-semibold">{EVENT_META[e.type].label}</p><SeverityBadge s={e.severity} /></div>
                              <p className="text-[11.5px] text-ink-500">{fmtTime(e.at)}{e.durationSec ? ` · ${e.durationSec}s` : ''} {e.simulated && <SimTag />}</p>
                            </div>
                            {!e.reviewed ? <button onClick={() => actions.reviewEvent(e.id)} className="self-center text-[12px] font-medium text-brand-600 hover:underline">Mark reviewed</button> : <span className="self-center text-[11.5px] font-medium text-emerald-600">✓ Reviewed</span>}
                          </div>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ol>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader title="Communication" sub="Private thread and announcements" />
              <div className="max-h-56 space-y-2 overflow-y-auto p-3 scrollbar-thin">
                {thread.map((m) => (
                  <div key={m.id} className={cx('flex', m.from === 'learner' ? 'justify-start' : 'justify-end')}>
                    <div className={cx('max-w-[85%] rounded-xl px-3 py-2 text-[13px]', m.from === 'learner' ? 'bg-ink-100 text-ink-800' : m.kind === 'announcement' ? 'bg-sky-50 text-sky-900 ring-1 ring-sky-200' : m.kind === 'warning' ? 'bg-amber-100 text-amber-900' : 'bg-brand-600 text-white')}>
                      {m.text}<p className="mt-0.5 text-[10.5px] opacity-70">{m.kind === 'announcement' ? 'Announcement · ' : ''}{fmtTime(m.at)}{m.needsAck ? (m.acked ? ' · acknowledged' : ' · awaiting acknowledgement') : ''}{m.auto ? (m.ai ? ' · AI auto-reply (demo)' : ' · auto-reply (demo)') : ''}</p>
                    </div>
                  </div>
                ))}
                <div ref={chatEnd} />
              </div>
              <QuickReplies attemptId={a.id} disabled={done} learnerText={[...thread].reverse().find((m) => m.from === 'learner')?.text} onPick={(x) => { setChat(x); document.getElementById('monitor-chat')?.focus(); }} />
              <form onSubmit={(e) => { e.preventDefault(); if (!chat.trim()) return; actions.sendMessage({ examId: exam.id, attemptId: a.id, from: 'proctor', fromName: user.name, kind: 'message', text: chat.trim() }); setChat(''); }} className="flex gap-2 p-2 pt-1">
                <input id="monitor-chat" value={chat} onChange={(e) => setChat(e.target.value)} placeholder={done ? 'Attempt closed' : 'Message candidate…'} disabled={done} className="h-9 flex-1 rounded-lg bg-ink-50 px-3 text-[14px] outline-none ring-1 ring-ink-200 focus:ring-2 focus:ring-brand-500" />
                <Button size="sm" className="h-9" disabled={done} aria-label="Send"><Send size={14} /></Button>
              </form>
            </Card>

            <Card>
              <CardHeader title="Proctor notes" icon={<StickyNote size={15} />} />
              <div className="space-y-2 p-3">
                {a.notes.map((n, i) => <div key={i} className="rounded-lg bg-amber-50/60 px-3 py-2 text-[13px] ring-1 ring-amber-100"><p className="text-ink-800">{n.text}</p><p className="mt-0.5 text-[11px] text-ink-500">{n.by} · {fmtTime(n.at)}</p></div>)}
                <form onSubmit={(e) => { e.preventDefault(); if (!note.trim()) return; actions.addNote(a.id, note.trim()); setNote(''); }} className="flex gap-2">
                  <input id="monitor-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note visible to proctors and admins" className={inputCls + ' h-9 py-1 text-[14px]'} />
                  <Button size="sm" variant="secondary" className="h-9">Add</Button>
                </form>
              </div>
            </Card>
          </div>
        </div>
      </div>

      <MessageModal target={msg ? { attemptId: a.id, examId: exam.id, name: u.name } : null} onClose={() => setMsg(false)} />
      <Modal open={end} onClose={() => setEnd(false)} title="End this examination?"
        footer={<><Button variant="secondary" onClick={() => setEnd(false)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 10} onClick={() => { actions.submitAttempt(a.id, 'proctor', reason.trim()); actions.flag(a.id, true); setEnd(false); toast({ tone: 'danger', title: 'Examination ended', body: 'The attempt is closed and flagged for review.' }); }}><Ban size={15} />End examination</Button></>}>
        <p>Use this only for clear malpractice. {u.name}’s answers so far are kept, the attempt is closed and flagged, and the final decision is still made in review.</p>
        <div className="mt-4"><Field label="Reason (required, at least 10 characters)"><textarea id="end-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls + ' resize-none'} placeholder="e.g. Second person repeatedly visible and ignored two warnings" /></Field></div>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-500"><Clock size={12} />Logged as {user.name} at the time of confirmation.</p>
      </Modal>
    </ProctorShell>
  );
}

function Kpi({ l, v, mono }: { l: string; v: string; mono?: boolean }) {
  return <div><p className="text-[12px] text-ink-500">{l}</p><p className={cx('mt-0.5 text-[20px] font-semibold text-ink-900', mono && 'font-mono tabular-nums')}>{v}</p></div>;
}
