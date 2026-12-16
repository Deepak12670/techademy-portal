import { Eraser, PlayCircle, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { actions, examOf, me, tabCountOf, toast, useStore, userOf } from '../lib/store';
import type { Attempt } from '../lib/types';
import { Button, Modal, cx, fmtTime, hms, inputCls } from './ui';

/** Can this attempt be continued by the learner? (stopped, exam still open) */
export const canResume = (a: Attempt, examLive: boolean) => (a.status === 'submitted' || a.status === 'terminated') && examLive;

/** Proctor control: let a learner continue a stopped exam from where they stopped. */
export function AllowResumeButton({ attempt, size = 'sm', className }: { attempt: Attempt; size?: 'sm' | 'md'; className?: string }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [extra, setExtra] = useState(0);
  const [reset, setReset] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const exam = examOf(attempt, s);
  const u = userOf(attempt, s);
  if (!canResume(attempt, exam.status === 'live')) return null;
  const left = Math.max(0, actions.timeLeftAtStop(attempt));
  const tabs = tabCountOf(attempt.id, s);
  const answered = Object.values(attempt.answers).filter((x) => x.some((v) => v.trim())).length;

  const go = async () => {
    setBusy(true);
    const e = await actions.allowResume(attempt.id, extra, reset);
    setBusy(false);
    if (e) { setErr(e); return; }
    setOpen(false);
    toast({ tone: 'success', title: 'Resume allowed', body: `${u.name} can continue the exam. Their timer starts again when they press Resume.` });
  };

  return (
    <>
      <Button id="allow-resume" size={size} variant={attempt.resumeRequestedAt ? 'primary' : 'secondary'} className={className} onClick={() => { setErr(''); setExtra(left < 300 ? 10 : 0); setReset(false); setOpen(true); }}>
        <RotateCcw size={14} />{attempt.resumeRequestedAt ? 'Allow resume (requested)' : 'Allow resume'}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Let ${u.name} continue`} footer={<>
        <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button id="confirm-resume" disabled={busy} onClick={go}><PlayCircle size={15} />Allow resume</Button>
      </>}>
        <div className="space-y-4 text-[14px] text-ink-700">
          {attempt.resumeRequestedAt && (
            <div className="rounded-lg bg-amber-50 p-3 text-[13.5px] text-amber-900 ring-1 ring-amber-200">
              <b>Requested at {fmtTime(attempt.resumeRequestedAt)}</b>{attempt.resumeNote ? <>: “{attempt.resumeNote}”</> : ' (no reason given)'}
            </div>
          )}
          <p>The learner continues from the question where they stopped, with all {answered} saved answer{answered === 1 ? '' : 's'}. Their score and any marks are cleared until they submit again. The timer stays frozen until they press <b>Resume exam</b>.</p>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-ink-50 p-2"><p className="font-mono text-lg font-semibold text-ink-900">{hms(left)}</p><p className="text-xs text-ink-500">Time left at stop</p></div>
            <div className="rounded-lg bg-ink-50 p-2"><p className="text-lg font-semibold text-ink-900">{tabs}</p><p className="text-xs text-ink-500">Tab switches counted</p></div>
            <div className="rounded-lg bg-ink-50 p-2"><p className="text-lg font-semibold text-ink-900">{attempt.resumeCount ?? 0}</p><p className="text-xs text-ink-500">Earlier resumes</p></div>
          </div>
          <label className="block">
            <span className="text-[13px] font-medium text-ink-700">Extra minutes</span>
            <input id="resume-extra" type="number" min={0} max={240} value={extra} onChange={(e) => setExtra(Math.max(0, Math.min(240, Math.round(+e.target.value || 0))))} className={cx(inputCls, 'mt-1 w-32')} />
            <span className="ml-2 text-[13px] text-ink-500">New time: {hms(left + extra * 60)}</span>
          </label>
          {exam.rules.tabSwitchLimit > 0 && (
            <label className="flex items-start gap-2">
              <input id="resume-reset-tabs" type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} className="mt-1" />
              <span>Reset the tab-switch count (limit {exam.rules.tabSwitchLimit}). Use this when the exam was auto-submitted for tab switching and you accept the reason. Earlier events stay in the record.</span>
            </label>
          )}
          {err && <p className="rounded-lg bg-red-50 p-2 text-[13px] text-red-700">{err}</p>}
        </div>
      </Modal>
    </>
  );
}

/** Admin only: wipe the attempt so the learner can sit the exam again from the start (test runs, retakes). */
export function ResetAttemptButton({ attempt, className }: { attempt: Attempt; className?: string }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (me(s)?.role !== 'admin' || attempt.status === 'not_started') return null;
  const u = userOf(attempt, s);
  const exam = examOf(attempt, s);
  const go = async () => {
    setBusy(true);
    const e = await actions.resetAttempt(attempt.id);
    setBusy(false);
    if (e) { setErr(e); return; }
    setOpen(false);
    toast({ tone: 'success', title: 'Attempt reset', body: `${u.name} can start ${exam.code} again from the beginning.` });
    actions.navigate({ name: 'proctor-queue' });
  };
  return (
    <>
      <Button id="reset-attempt" size="sm" variant="secondary" className={className} onClick={() => { setTyped(''); setErr(''); setOpen(true); }}><Eraser size={14} />Reset attempt</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Reset ${u.name}'s attempt?`} footer={<>
        <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        <Button id="confirm-reset" variant="danger" disabled={busy || typed.trim().toUpperCase() !== 'RESET'} onClick={go}><Eraser size={15} />Reset attempt</Button>
      </>}>
        <div className="space-y-3 text-[14px] text-ink-700">
          <p>{u.name} will be able to sit <b>{exam.code} · {exam.title}</b> again from the start, with the full time.</p>
          <p className="rounded-lg bg-red-50 p-3 text-[13.5px] text-red-800 ring-1 ring-red-200">This permanently deletes this attempt: answers, score, marks, events, snapshots, consent, chat and the proctor decision. Use it for test runs or an approved retake. It is recorded in the audit log.</p>
          <label className="block text-[13px] font-medium text-ink-700">Type <span className="font-mono">RESET</span> to confirm
            <input id="reset-confirm-text" value={typed} onChange={(e) => setTyped(e.target.value)} className={cx(inputCls, 'mt-1')} autoComplete="off" />
          </label>
          {err && <p className="rounded-lg bg-red-50 p-2 text-[13px] text-red-700">{err}</p>}
        </div>
      </Modal>
    </>
  );
}
