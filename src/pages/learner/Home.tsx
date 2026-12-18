import { motion } from 'framer-motion';
import { CalendarDays, CheckCircle2, Clock, FileQuestion, Lock, PlayCircle, ShieldCheck, Trophy } from 'lucide-react';
import { actions, paperSummary, me, useStore, examOf, slotOf, slotProblem } from '../../lib/store';
import { LearnerShell } from '../../components/Shell';
import { RestartExam } from '../../components/RestartExam';
import { Button, Card, Pill, fmtDate } from '../../components/ui';

export default function LearnerHome() {
  const s = useStore();
  const u = me(s)!;
  const mine = Object.values(s.attempts).filter((a) => a.userId === u.id);
  const upcoming = s.exams.filter((e) => e.batch === u.batch && e.status === 'scheduled');

  return (
    <LearnerShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-ink-500">Candidate {u.candidateId} · Batch {u.batch}</p>
          <h1 className="mt-1 text-[30px] font-semibold tracking-tight text-ink-900">Welcome back, {u.name.split(' ')[0]}</h1>
        </div>
      </div>

      <h2 className="mt-8 text-sm font-semibold text-ink-700">Assigned examinations</h2>
      <div className="mt-3 grid gap-4">
        {mine.map((a, i) => {
          const e = examOf(a, s);
          const open = e.status === 'live' && (a.status === 'not_started' || a.status === 'in_progress' || a.status === 'disconnected');
          const slot = slotOf(e, u.id);
          // a slotted exam starts only in the learner's own slot (resuming is always allowed)
          const notYet = open && a.status === 'not_started' ? slotProblem(e, u.id, s.now) : null;
          return (
            <motion.div key={a.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
              <Card className="overflow-hidden">
                <div className="flex flex-col gap-5 p-5 md:flex-row md:items-center">
                  <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-navy-900 text-white"><ShieldCheck size={26} /></div>
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[17px] font-semibold text-ink-900">{e.title}</h3>
                      {e.status === 'live' && <Pill tone="green"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />Window open</Pill>}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-500">
                      <span className="flex items-center gap-1.5"><CalendarDays size={14} />{fmtDate(e.date)} · {slot ? `${slot.start}–${slot.end}` : `${e.windowStart}–${e.windowEnd}`}</span>
                      {slot && <span className="flex items-center gap-1.5 font-semibold text-brand-700" data-testid="my-slot"><Clock size={14} />Your slot: {slot.label}</span>}
                      <span className="flex items-center gap-1.5"><Clock size={14} />{e.durationMin} minutes</span>
                      <span className="flex items-center gap-1.5"><FileQuestion size={14} />{paperSummary(e.questionIds, s)}</span>
                      <span className="flex items-center gap-1.5"><Trophy size={14} />Pass mark {e.passMark}%</span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {notYet ? (
                      <Pill tone="amber"><Lock size={12} /><span data-testid="slot-lock">{notYet}</span></Pill>
                    ) : open ? (
                      <Button size="lg" onClick={() => actions.navigate(a.status === 'not_started' ? { name: 'precheck', attemptId: a.id } : { name: 'exam', attemptId: a.id })}>
                        <PlayCircle size={18} />{a.status === 'not_started' ? 'Begin check-in' : 'Resume exam'}
                      </Button>
                    ) : a.status === 'submitted' || a.status === 'terminated' ? (
                      <div className="flex flex-col items-stretch gap-2">
                        <Button variant="secondary" onClick={() => actions.navigate({ name: 'learner-done', attemptId: a.id })}><CheckCircle2 size={16} />View status</Button>
                        <RestartExam attempt={a} size="sm" />
                      </div>
                    ) : (
                      <Pill><Lock size={12} />Opens {fmtDate(e.date)}</Pill>
                    )}
                  </div>
                </div>
                {open && a.status === 'not_started' && (
                  <div className="border-t border-ink-100 bg-ink-50/70 px-5 py-3 text-[13px] text-ink-600">
                    Check-in takes about 3 minutes: consent, system check, identity photo and exam rules. The timer starts only when you press <b>Start exam</b>.
                  </div>
                )}
              </Card>
            </motion.div>
          );
        })}
      </div>

      {upcoming.length > 0 && (
        <>
          <h2 className="mt-10 text-sm font-semibold text-ink-700">Upcoming in your batch</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {upcoming.map((e) => (
              <Card key={e.id} className="p-4">
                <p className="font-medium text-ink-900">{e.title}</p>
                <p className="mt-1 text-[13px] text-ink-500">{fmtDate(e.date)} · {e.windowStart}–{e.windowEnd} · {e.durationMin} min</p>
                {slotOf(e, u.id) && <p className="mt-1 text-[13px] font-semibold text-brand-700" data-testid="my-slot">Your slot: {slotOf(e, u.id)!.label} · {slotOf(e, u.id)!.start}–{slotOf(e, u.id)!.end}</p>}
                {!!e.slots?.length && !slotOf(e, u.id) && <p className="mt-1 text-[13px] text-amber-700">You have no slot yet. Your proctor will give you one.</p>}
              </Card>
            ))}
          </div>
        </>
      )}
    </LearnerShell>
  );
}
