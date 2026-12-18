import { motion } from 'framer-motion';
import { ArrowLeft, CheckCircle2, Clock, Hourglass, PlayCircle, RotateCcw, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { actions, examOf, hasCoding, toast, useStore } from '../../lib/store';
import { isAnswered } from '../../../shared/grading';
import { LearnerShell } from '../../components/Shell';
import { RestartExam } from '../../components/RestartExam';
import { Button, Card, fmtTime, hms, inputCls } from '../../components/ui';

export default function Done({ attemptId }: { attemptId: string }) {
  const s = useStore();
  const a = s.attempts[attemptId];
  const exam = examOf(a, s);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const released = exam.resultsReleased && a.score != null && a.decision?.value !== 'malpractice' && !a.gradingPending;
  const typeOf = (id: string) => s.questions.find((q) => q.id === id)?.type ?? 'single';
  const answered = a.questionOrder.filter((id) => isAnswered(typeOf(id), a.answers[id] ?? [])).length;
  const taken = a.startedAt && a.submittedAt ? Math.round((a.submittedAt - a.startedAt - a.pausedMs) / 1000) : 0;
  const terminated = a.status === 'terminated';
  const stopped = a.status === 'submitted' || terminated;
  // Only for an exam that stopped without the learner submitting it (time ran out after a crash or lost connection,
  // the tab-switch limit, or the proctor ended it). A learner who pressed Submit sees the normal page.
  const byMistake = !!a.submitReason && a.submitReason !== 'learner';
  const canAsk = stopped && exam.status === 'live' && a.decision?.value !== 'malpractice' && (byMistake || !!a.resumeRequestedAt);

  // auto-submitted or ended by the proctor: run the coding answers against the hidden tests (does nothing if already done)
  useEffect(() => {
    if (!stopped || !hasCoding(a, s) || a.marks && Object.values(a.marks).some((m) => m.auto)) return;
    const t = window.setTimeout(() => void actions.gradeCoding(attemptId), 4000);
    return () => window.clearTimeout(t);
  }, [attemptId, stopped]); // eslint-disable-line

  const ask = async () => {
    setBusy(true);
    const err = await actions.requestResume(attemptId, note);
    setBusy(false);
    if (err) toast({ tone: 'danger', title: 'Could not send the request', body: err });
    else { toast({ tone: 'success', title: 'Request sent', body: 'Your proctor has been asked to let you continue. Keep this page open.' }); setNote(''); }
  };

  // a proctor allowed the learner to continue
  if (a.resumePending && a.status === 'in_progress') {
    return (
      <LearnerShell>
        <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="mx-auto max-w-xl">
          <Card className="overflow-hidden text-center">
            <div className="bg-emerald-600 py-8 text-white">
              <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white/15"><PlayCircle size={32} /></div>
              <h1 className="mt-4 text-2xl font-semibold">You can continue your exam</h1>
              <p className="mt-1 text-sm text-emerald-50">{exam.title}</p>
            </div>
            <div className="p-6">
              <p className="text-[14px] text-ink-600">Your proctor allowed you to continue from where you stopped. Your answers are kept. The timer starts again when you press <b>Resume exam</b> on the next screen.</p>
              <Button id="go-resume" size="lg" className="mt-5" onClick={() => actions.navigate({ name: 'exam', attemptId })}><PlayCircle size={18} />Go to my exam</Button>
            </div>
          </Card>
        </motion.div>
      </LearnerShell>
    );
  }

  return (
    <LearnerShell>
      <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="mx-auto max-w-xl">
        <Card className="overflow-hidden text-center">
          <div className={terminated ? 'bg-red-600 py-8 text-white' : 'bg-navy-900 py-8 text-white'}>
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', delay: 0.15 }} className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white/10">
              {terminated ? <ShieldAlert size={32} /> : <CheckCircle2 size={32} className="text-emerald-400" />}
            </motion.div>
            <h1 className="mt-4 text-2xl font-semibold">{terminated ? 'Your exam was ended by the proctor' : 'Exam submitted'}</h1>
            <p className="mt-1 text-sm text-slate-300">{exam.title}</p>
            {a.lastActivity.startsWith('Auto-submitted') && <p className="mx-auto mt-3 max-w-sm rounded-lg bg-white/10 px-3 py-1.5 text-[13px] text-amber-200">{a.lastActivity.includes('time') ? 'Time ran out, so your answers were submitted automatically.' : 'You reached the warning limit, so your exam was closed and your answers submitted automatically.'}</p>}
          </div>
          <div className="grid grid-cols-3 divide-x divide-ink-100 border-b border-ink-100">
            <div className="p-4"><p className="text-xl font-semibold text-ink-900">{answered}/{a.questionOrder.length}</p><p className="text-xs text-ink-500">Answered</p></div>
            <div className="p-4"><p className="font-mono text-xl font-semibold text-ink-900">{hms(taken)}</p><p className="text-xs text-ink-500">Time taken</p></div>
            <div className="p-4"><p className="text-xl font-semibold text-ink-900">{a.submittedAt ? fmtTime(a.submittedAt) : '—'}</p><p className="text-xs text-ink-500">Submitted at</p></div>
          </div>
          <div className="p-6">
            {released ? (
              <div>
                <p className="text-sm text-ink-500">Your score</p>
                <p className="text-5xl font-semibold text-ink-900">{a.score}%</p>
                <p className={a.score! >= exam.passMark ? 'mt-1 font-semibold text-emerald-600' : 'mt-1 font-semibold text-red-600'}>{a.score! >= exam.passMark ? 'Pass' : 'Not passed'} · pass mark {exam.passMark}%</p>
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-xl bg-ink-50 p-4 text-left ring-1 ring-ink-100">
                {terminated ? <Clock className="mt-0.5 shrink-0 text-red-500" size={18} /> : <Hourglass className="mt-0.5 shrink-0 text-brand-600" size={18} />}
                <p className="text-[14px] text-ink-600">
                  {terminated ? `Reason recorded: ${a.terminationReason ?? 'see proctor note'}. The attempt goes to a proctor for review before any outcome.` : 'Your answers are saved. Results are published after proctor review, when the administrator releases them.'}
                  {a.gradingPending && ' Written and coding answers are still being marked.'}
                </p>
              </div>
            )}

            {canAsk && (
              <div className="mt-5 rounded-xl p-4 text-left ring-1 ring-ink-200" data-testid="resume-request">
                <p className="flex items-center gap-1.5 text-[14px] font-semibold text-ink-900"><RotateCcw size={15} />Did your exam stop by mistake?</p>
                {a.resumeRequestedAt ? (
                  <p className="mt-1 text-[13.5px] text-ink-600" id="resume-waiting">Request sent at {fmtTime(a.resumeRequestedAt)}. Waiting for your proctor. If they allow it, a button to continue appears here; keep this page open.</p>
                ) : (
                  <>
                    <p className="mt-1 text-[13.5px] text-ink-600">For example a power cut, a crash or a lost connection. Ask your proctor to let you continue from where you stopped, with the time you had left.</p>
                    <div data-allow-typing>
                      <textarea id="resume-note" value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} rows={2} placeholder="What happened? (optional)" className={inputCls + ' mt-2 w-full resize-none'} />
                    </div>
                    <Button id="request-resume" className="mt-2" variant="secondary" disabled={busy} onClick={ask}><RotateCcw size={15} />Ask to resume</Button>
                  </>
                )}
              </div>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button variant="secondary" onClick={() => actions.navigate({ name: 'learner-home' })}><ArrowLeft size={16} />Back to my exams</Button>
              <RestartExam attempt={a} />
            </div>
          </div>
        </Card>
      </motion.div>
    </LearnerShell>
  );
}
