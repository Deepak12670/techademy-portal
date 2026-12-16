import { ClipboardCheck, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { actions, attemptRisk, useStore } from '../../lib/store';
import { ProctorShell } from '../../components/Shell';
import { AllowResumeButton } from '../../components/AllowResume';
import { Card, Empty, Pill, RiskBadge, SimTag, Tabs, cx, fmtDate, fmtShort, inputCls, initials } from '../../components/ui';
import { RISK_STYLE } from '../../lib/risk';

const DECISION_LABEL = { cleared: 'Cleared', malpractice: 'Malpractice', further_review: 'Needs review' } as const;
const DECISION_TONE = { cleared: 'green', malpractice: 'red', further_review: 'amber' } as const;

export default function Queue() {
  const s = useStore();
  const [tab, setTab] = useState<'pending' | 'decided' | 'all'>('pending');
  const [exam, setExam] = useState('all');
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    return Object.values(s.attempts)
      .filter((a) => a.status === 'submitted' || a.status === 'terminated')
      .map((a) => {
        const u = s.users.find((x) => x.id === a.userId)!;
        const e = s.exams.find((x) => x.id === a.examId)!;
        const evs = s.events.filter((x) => x.attemptId === a.id);
        return { a, u, e, evs, ...attemptRisk(a, s) };
      })
      .sort((x, y) => y.score - x.score);
  }, [s.attempts, s.events, s.users, s.exams, s.weights]); // eslint-disable-line

  const filtered = rows.filter((r) =>
    (exam === 'all' || r.e.id === exam) &&
    (tab === 'all' || (tab === 'pending' ? !r.a.decision || r.a.decision.value === 'further_review' : r.a.decision && r.a.decision.value !== 'further_review')) &&
    (!q || (r.u.name + r.u.candidateId).toLowerCase().includes(q.toLowerCase())),
  );
  const requests = rows.filter((r) => r.a.resumeRequestedAt && r.e.status === 'live');
  const pending = rows.filter((r) => !r.a.decision || r.a.decision.value === 'further_review').length;
  const examsWithAttempts = s.exams.filter((e) => rows.some((r) => r.e.id === e.id));

  return (
    <ProctorShell active="queue">
      <div className="mx-auto max-w-[1400px] px-4 py-6 lg:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-ink-900">Review queue</h1>
            <p className="mt-1 text-sm text-ink-500">Completed attempts, highest risk first. The risk score only flags attempts for review; a proctor makes every decision.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input id="queue-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search candidate" className={inputCls + ' h-9 w-56 pl-9 py-1.5 text-sm'} />
            </div>
            <select id="queue-exam" value={exam} onChange={(e) => setExam(e.target.value)} className={inputCls.replace('w-full ', '') + ' h-9 w-auto py-1.5 text-sm'}>
              <option value="all">All exams</option>
              {examsWithAttempts.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.title}</option>)}
            </select>
          </div>
        </div>

        {requests.length > 0 && (
          <Card className="mt-5 ring-amber-300" data-testid="resume-requests">
            <div className="border-b border-amber-100 bg-amber-50 px-4 py-2.5 text-[14px] font-semibold text-amber-900">Learners asking to resume ({requests.length})</div>
            <ul className="divide-y divide-ink-100">
              {requests.map((r) => (
                <li key={r.a.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13.5px]">
                  <button className="font-semibold text-ink-900 hover:underline" onClick={() => actions.navigate({ name: 'proctor-review', attemptId: r.a.id })}>{r.u.name}</button>
                  <span className="font-mono text-[12px] text-ink-500">{r.u.candidateId}</span>
                  <span className="text-ink-500">{r.e.code}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-700">{r.a.resumeNote ? `“${r.a.resumeNote}”` : 'No reason given'}</span>
                  <AllowResumeButton attempt={r.a} />
                </li>
              ))}
            </ul>
          </Card>
        )}

        <div className="mt-5 flex items-center justify-between gap-3">
          <Tabs value={tab} onChange={setTab} items={[{ value: 'pending', label: 'Awaiting decision', count: pending }, { value: 'decided', label: 'Decided', count: rows.length - pending }, { value: 'all', label: 'All', count: rows.length }]} />
        </div>

        <Card className="mt-4 overflow-hidden">
          {filtered.length === 0 ? (
            <Empty icon={<ClipboardCheck size={22} />} title={tab === 'pending' ? 'Nothing waiting for review' : 'No attempts match'} body={tab === 'pending' ? 'All completed attempts have a decision. New submissions will appear here.' : 'Try a different filter or search.'} />
          ) : (
            <div className="overflow-x-auto scrollbar-thin">
              <table className="w-full min-w-[920px] text-sm">
                <thead className="bg-ink-50 text-left text-[12px] font-medium text-ink-500">
                  <tr>
                    <th className="px-4 py-2.5">Candidate</th><th className="px-3 py-2.5">Exam</th><th className="px-3 py-2.5">Submitted</th>
                    <th className="px-3 py-2.5">Score</th><th className="px-3 py-2.5 w-48">Risk</th><th className="px-3 py-2.5">Events</th>
                    <th className="px-3 py-2.5">Identity</th><th className="px-3 py-2.5">Decision</th><th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {filtered.map((r, i) => (
                    <motion.tr key={r.a.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 20) * 0.015 }}
                      className="cursor-pointer hover:bg-brand-50/40" onClick={() => actions.navigate({ name: 'proctor-review', attemptId: r.a.id })}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-semibold text-white" style={{ background: `hsl(${r.a.hue} 45% 42%)` }}>{initials(r.u.name)}</div>
                          <div className="min-w-0">
                            <div className="font-medium text-ink-900">{r.u.name}</div>
                            <div className="font-mono text-[11.5px] text-ink-500">{r.u.candidateId}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3"><div className="text-ink-800">{r.e.code}</div><div className="text-xs text-ink-500">{fmtDate(r.e.date)}</div></td>
                      <td className="px-3 py-3 text-ink-700">{r.a.submittedAt ? fmtShort(r.a.submittedAt) : '—'}{r.a.status === 'terminated' && <Pill tone="red" className="ml-1.5">Ended</Pill>}{r.a.resumeRequestedAt && <Pill tone="amber" className="ml-1.5">Resume requested</Pill>}{r.a.gradingPending && <Pill tone="violet" className="ml-1.5">To mark</Pill>}</td>
                      <td className="px-3 py-3 font-semibold text-ink-900">{r.a.score ?? '—'}%</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <RiskBadge level={r.level} score={r.score} />
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-ink-100"><div className={cx('h-full rounded-full', RISK_STYLE[r.level].bar)} style={{ width: r.score + '%' }} /></div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-ink-700">{r.evs.length}<span className="text-ink-400"> · {r.evs.filter((e) => !e.reviewed).length} unreviewed</span></td>
                      <td className="px-3 py-3">{r.a.identity.status === 'mismatch' ? <Pill tone="red">Mismatch</Pill> : r.a.identity.status === 'verified' ? <Pill tone="green">Verified</Pill> : <Pill>Not checked</Pill>}</td>
                      <td className="px-3 py-3">{r.a.decision ? <Pill tone={DECISION_TONE[r.a.decision.value]}>{DECISION_LABEL[r.a.decision.value]}</Pill> : <span className="text-xs text-ink-400">Pending</span>}</td>
                      <td className="px-4 py-3 text-right"><span className="inline-flex items-center gap-2">{!r.a.live && <SimTag />}<span className="text-[13px] font-medium text-brand-600">Review →</span></span></td>
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </ProctorShell>
  );
}
