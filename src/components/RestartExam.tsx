import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { actions, examOf, useStore } from '../lib/store';
import { screenShare } from '../lib/liveVideo';
import type { Attempt } from '../lib/types';
import { Button, Modal } from './ui';

/** Practice exams only: the learner starts the exam again from step 1 (consent, system check, photo, then the exam). */
export function canRestart(a: Attempt, s?: Parameters<typeof examOf>[1]) {
  const e = examOf(a, s);
  return e.rules.practiceRestart === true && e.status === 'live' && a.status !== 'not_started';
}

export function RestartExam({ attempt, className, size = 'md' }: { attempt: Attempt; className?: string; size?: 'sm' | 'md' | 'lg' }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!canRestart(attempt, s)) return null;
  const go = async () => {
    setBusy(true); setErr('');
    const r = await actions.restartAttempt(attempt.id);
    setBusy(false);
    if (r.error || !r.id) return setErr(r.error ?? 'The exam could not be restarted.');
    screenShare.stop();
    setOpen(false);
    actions.navigate({ name: 'precheck', attemptId: r.id });
  };
  return (
    <>
      <Button id="restart-exam" variant="secondary" size={size} className={className} onClick={() => setOpen(true)}><RotateCcw size={16} />Restart demo exam</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Restart this practice exam from the start?"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button id="restart-confirm" variant="danger" onClick={go} disabled={busy}><RotateCcw size={15} />{busy ? 'Restarting…' : 'Restart from step 1'}</Button></>}>
        <p className="text-[14.5px] text-ink-700">You go through every step again, in order:</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[14px] text-ink-700">
          <li>Consent and privacy notice</li>
          <li>System check: camera, microphone, connection</li>
          <li>Identity photo</li>
          <li>Share your entire screen</li>
          <li>Exam rules, then the exam with a fresh timer</li>
        </ol>
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 ring-1 ring-amber-200">Your answers, warnings and photos from this attempt are deleted. This is only possible on practice exams.</p>
        {err && <p id="restart-error" role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700 ring-1 ring-red-200">{err}</p>}
      </Modal>
    </>
  );
}
