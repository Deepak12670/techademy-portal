import { motion } from 'framer-motion';
import { ArrowLeft, CheckCircle2, Clock, Hourglass, ShieldAlert } from 'lucide-react';
import { actions, examOf, useStore } from '../../lib/store';
import { LearnerShell } from '../../components/Shell';
import { Button, Card, fmtTime, hms } from '../../components/ui';

export default function Done({ attemptId }: { attemptId: string }) {
  const s = useStore();
  const a = s.attempts[attemptId];
  const exam = examOf(a, s);
  const released = exam.resultsReleased && a.score != null && a.decision?.value !== 'malpractice';
  const answered = Object.values(a.answers).filter((x) => x.length).length;
  const taken = a.startedAt && a.submittedAt ? Math.round((a.submittedAt - a.startedAt - a.pausedMs) / 1000) : 0;
  const terminated = a.status === 'terminated';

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
            {a.lastActivity.startsWith('Auto-submitted') && <p className="mx-auto mt-3 max-w-sm rounded-lg bg-white/10 px-3 py-1.5 text-[13px] text-amber-200">{a.lastActivity.includes('time') ? 'Time ran out, so your answers were submitted automatically.' : 'The tab-switch limit was reached, so your answers were submitted automatically.'}</p>}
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
                <p className="text-[14px] text-ink-600">{terminated ? `Reason recorded: ${a.terminationReason ?? 'see proctor note'}. The attempt goes to a proctor for review before any outcome.` : 'Your answers are saved. Results are published after proctor review, when the administrator releases them.'}</p>
              </div>
            )}
            <Button variant="secondary" className="mt-6" onClick={() => actions.navigate({ name: 'learner-home' })}><ArrowLeft size={16} />Back to my exams</Button>
          </div>
        </Card>
      </motion.div>
    </LearnerShell>
  );
}
