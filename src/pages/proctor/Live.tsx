import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity, AlertOctagon, ArrowUpRight, Bell, CheckCheck, CheckCircle2, Clock, Flag, Megaphone, MessageSquare, PauseCircle, Radio, ScanFace, Search, Send, Users, WifiOff,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { actions, attemptRisk, toast, useStore, type State } from '../../lib/store';
import { EVENT_META, RISK_ORDER, RISK_STYLE } from '../../lib/risk';
import type { Attempt, ProctorEvent, RiskLevel } from '../../lib/types';
import { ProctorShell } from '../../components/Shell';
import { Button, Counter, Empty, RiskBadge, SeverityBadge, SimTag, Tabs, ago, cx, fmtTime, initials, inputCls } from '../../components/ui';
import { AnnounceModal, MessageModal, QuickReplies } from '../../components/proctor';
import { LiveTile } from '../../components/LiveVideo';
import { leftSentence, phaseOf } from './Batches';

type Filter = 'all' | 'high' | 'medium' | 'low' | 'disconnected';
type Sort = 'risk' | 'progress' | 'name' | 'activity';

export default function Live() {
  const s = useStore();
  const liveExams = s.exams.filter((e) => e.status === 'live');
  const [examId, setExamId] = useState(liveExams[0]?.id ?? '');
  const exam = s.exams.find((e) => e.id === examId);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('risk');
  const [q, setQ] = useState('');
  const [announce, setAnnounce] = useState<false | { initial: string }>(false);
  const [msgTarget, setMsgTarget] = useState<{ attemptId: string; examId: string; name: string } | null>(null);
  const [side, setSide] = useState<'alerts' | 'messages'>('alerts');
  // live camera video in the tiles (each tile connects while it is on screen); remembered on this device
  const [liveVideo, setLiveVideo] = useState(() => localStorage.getItem('techademy-grid-video') !== 'off');
  const toggleVideo = () => setLiveVideo((v) => { localStorage.setItem('techademy-grid-video', v ? 'off' : 'on'); return !v; });

  const rows = useMemo(() => {
    if (!exam) return [];
    return Object.values(s.attempts).filter((a) => a.examId === exam.id && a.status !== 'not_started').map((a) => {
      const u = s.users.find((x) => x.id === a.userId)!;
      const risk = attemptRisk(a, s);
      const evs = s.events.filter((e) => e.attemptId === a.id);
      const last = evs.reduce<ProctorEvent | undefined>((m, e) => (!m || e.at > m.at ? e : m), undefined);
      const multi = a.face === 'multiple' || evs.some((e) => e.type === 'multiple_faces' && !e.reviewed);
      return { a, u, risk, last, multi, section: sectionOf(a, multi), answered: Object.values(a.answers).filter((x) => x.length).length };
    });
  }, [s, exam]);

  const counts = {
    progress: rows.filter((r) => r.a.status === 'in_progress').length,
    submitted: rows.filter((r) => r.a.status === 'submitted' || r.a.status === 'terminated').length,
    high: rows.filter((r) => r.risk.level === 'high' || r.risk.level === 'critical').length,
    disconnected: rows.filter((r) => r.a.status === 'disconnected').length,
  };
  const alerts = useMemo(() => {
    const ids = new Set(rows.map((r) => r.a.id));
    return s.events.filter((e) => ids.has(e.attemptId) && !e.reviewed && e.type !== 'inactivity').sort((x, y) => y.at - x.at);
  }, [s.events, rows]);
  const inbox = s.messages.filter((m) => m.examId === examId && m.from === 'learner');
  const unreadMsgs = inbox.filter((m) => !m.readByProctor).length;

  const shown = rows
    .filter((r) => filter === 'all' ? true : filter === 'disconnected' ? r.a.status === 'disconnected' : filter === 'high' ? r.risk.level === 'high' || r.risk.level === 'critical' : r.risk.level === filter)
    .filter((r) => !q || (r.u.name + ' ' + r.u.candidateId).toLowerCase().includes(q.toLowerCase()))
    .sort((x, y) => {
      const done = (r: typeof x) => (r.a.status === 'submitted' || r.a.status === 'terminated' ? 1 : 0);
      if (done(x) !== done(y)) return done(x) - done(y);
      if (sort === 'risk') return RISK_ORDER[y.risk.level] - RISK_ORDER[x.risk.level] || y.risk.score - x.risk.score;
      if (sort === 'progress') return y.answered - x.answered;
      if (sort === 'activity') return y.a.lastActivityAt - x.a.lastActivityAt;
      return x.u.name.localeCompare(y.u.name);
    });

  // every new event and learner message raises a proctor notification (components/ProctorNotifier)

  return (
    <ProctorShell active="live" right={<span className="hidden items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 md:flex"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />Live · synced {ago(s.now - 1000, s.now)}</span>}>
      {!exam ? <Empty icon={<Radio />} title="No exam is live right now" body="Live exams appear here when their window opens." /> : (
        <>
          {/* sub-header */}
          <div className="border-b border-ink-200 bg-white">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4 lg:px-6">
              <div className="min-w-0">
                <div className="flex items-center gap-2"><span className="flex items-center gap-1.5 rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-600 ring-1 ring-red-200"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-600" />LIVE</span><h1 className="text-[19px] font-semibold tracking-tight text-ink-900">Live proctoring</h1></div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-500">
                  {liveExams.length > 1 ? (
                    <select id="live-exam" value={examId} onChange={(e) => setExamId(e.target.value)} className="rounded-md bg-ink-50 px-2 py-1 ring-1 ring-ink-200">{liveExams.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select>
                  ) : <span className="font-medium text-ink-700">{exam.title}</span>}
                  <span>· {exam.id} · {exam.batch}</span>
                </div>
              </div>
              <div className="ml-auto flex items-center gap-3">
                {(() => {
                  const p = phaseOf(exam, s.now);
                  return (
                    <div className={cx('rounded-lg px-3 py-1.5', p.key === 'running' ? 'bg-red-50 ring-1 ring-red-200' : 'bg-ink-50 ring-1 ring-ink-200')} data-testid="live-time-left">
                      <p className="text-[10.5px] font-medium text-ink-500">{exam.batch} · time left</p>
                      <p className={cx('font-mono text-[17px] font-semibold tabular-nums leading-tight', p.key === 'running' ? 'text-red-700' : 'text-ink-700')}>{p.key === 'running' ? p.label.replace(/ left$/, '') : p.label}</p>
                    </div>
                  );
                })()}
                <Button variant="secondary" id="announce-time" onClick={() => { const p = phaseOf(exam, s.now); setAnnounce({ initial: p.left !== undefined && p.key === 'running' ? leftSentence(p.left) : '' }); }}><Clock size={16} />Announce time left</Button>
                <Button onClick={() => setAnnounce({ initial: '' })}><Megaphone size={16} />Announce to all</Button>
              </div>
            </div>
            {/* stats */}
            <div className="grid grid-cols-2 gap-px border-t border-ink-200 bg-ink-200 sm:grid-cols-3 xl:grid-cols-5 [&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-span-1">
              <Stat icon={<Activity size={17} />} tone="text-brand-600 bg-brand-50" label="In progress" value={counts.progress} sub={`of ${rows.length} checked in`} />
              <Stat icon={<CheckCircle2 size={17} />} tone="text-emerald-600 bg-emerald-50" label="Submitted" value={counts.submitted} sub="attempts closed" />
              <Stat icon={<AlertOctagon size={17} />} tone="text-red-600 bg-red-50" label="High risk" value={counts.high} sub="high or critical" onClick={() => setFilter('high')} />
              <Stat icon={<WifiOff size={17} />} tone="text-ink-600 bg-ink-100" label="Disconnected" value={counts.disconnected} sub="waiting to reconnect" onClick={() => setFilter('disconnected')} />
              <Stat icon={<Bell size={17} />} tone="text-orange-600 bg-orange-50" label="Active alerts" value={alerts.length} sub="not yet reviewed" pulse={alerts.length > 0} />
            </div>
          </div>

          <div className="flex flex-col gap-4 p-4 lg:p-6 xl:flex-row">
            {/* grid */}
            <section className="min-w-0 flex-1">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <Tabs<Filter> value={filter} onChange={setFilter} items={[
                  { value: 'all', label: 'All', count: rows.length },
                  { value: 'high', label: 'High risk', count: counts.high },
                  { value: 'medium', label: 'Medium', count: rows.filter((r) => r.risk.level === 'medium').length },
                  { value: 'low', label: 'Low', count: rows.filter((r) => r.risk.level === 'low').length },
                  { value: 'disconnected', label: 'Disconnected', count: counts.disconnected },
                ]} />
                <div className="relative ml-auto w-full sm:w-56">
                  <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-400" />
                  <input id="live-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or ID" className={inputCls + ' h-9 py-1 pl-8 text-[14px]'} />
                </div>
                <label className="flex h-9 cursor-pointer select-none items-center gap-2 rounded-lg bg-white px-2.5 text-[13px] font-medium text-ink-700 ring-1 ring-ink-200" title="Live camera video in every tile. Open a learner to see their screen live.">
                  <input id="grid-video" type="checkbox" checked={liveVideo} onChange={toggleVideo} className="h-4 w-4 accent-brand-600" />Live video
                </label>
                <select id="live-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-9 rounded-lg bg-white px-2 text-[13px] ring-1 ring-ink-200" aria-label="Sort candidates">
                  <option value="risk">Sort: risk</option><option value="progress">Sort: progress</option><option value="activity">Sort: latest activity</option><option value="name">Sort: name</option>
                </select>
              </div>
              {shown.length === 0 ? <Empty icon={<Users />} title="No candidates match" body="Try another filter or search." /> : (
                <div className="space-y-6">
                  {SECTIONS.map((sec) => {
                    const list = shown.filter((r) => r.section === sec.key);
                    return (
                      <div key={sec.key} data-testid={`section-${sec.key}`}>
                        <div className={cx('mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-4 py-2.5 ring-1', sec.box)}>
                          <span className={cx('grid h-8 w-8 place-items-center rounded-lg', sec.icon)}>{sec.glyph}</span>
                          <h2 className="text-[15px] font-semibold text-ink-900">{sec.title}</h2>
                          <span className={cx('rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums', sec.count)} data-testid={`count-${sec.key}`}>{list.length}</span>
                          <span className="text-[12.5px] text-ink-500">{sec.sub}</span>
                        </div>
                        {list.length === 0 ? <p className="rounded-xl border border-dashed border-ink-200 px-4 py-4 text-center text-[13px] text-ink-400">No learners here right now.</p> : (
                          <motion.div layout className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(228px,1fr))]">
                            <AnimatePresence>
                              {list.map((r) => <Tile key={r.a.id} r={r} total={exam.questionIds.length} now={s.now} liveVideo={liveVideo} onMsg={() => setMsgTarget({ attemptId: r.a.id, examId: exam.id, name: r.u.name })} />)}
                            </AnimatePresence>
                          </motion.div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="mt-4 text-xs text-ink-500">Tiles play the camera live while they are on screen (snapshots when live video is off or not reachable). Flags are prompts for review, not proof of misconduct.</p>
            </section>

            {/* alerts sidebar */}
            <aside className="w-full shrink-0 xl:sticky xl:top-[72px] xl:h-[calc(100vh-96px)] xl:w-[360px]">
              <div className="flex h-full flex-col overflow-hidden rounded-xl bg-white shadow-card ring-1 ring-ink-200/80">
                <div className="flex items-center gap-2 border-b border-ink-100 p-2">
                  <button onClick={() => setSide('alerts')} className={cx('flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-[13px] font-semibold', side === 'alerts' ? 'bg-navy-900 text-white' : 'text-ink-600 hover:bg-ink-100')}><Bell size={14} />Live alerts<span className={cx('rounded px-1.5 text-[11px]', side === 'alerts' ? 'bg-red-500 text-white' : 'bg-ink-200')}>{alerts.length}</span></button>
                  <button onClick={() => setSide('messages')} className={cx('flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-[13px] font-semibold', side === 'messages' ? 'bg-navy-900 text-white' : 'text-ink-600 hover:bg-ink-100')}><MessageSquare size={14} />Messages{unreadMsgs > 0 && <span className="rounded bg-red-500 px-1.5 text-[11px] text-white">{unreadMsgs}</span>}</button>
                </div>
                {side === 'alerts' ? <AlertList alerts={alerts} s={s} /> : <Inbox examId={examId} />}
              </div>
            </aside>
          </div>
          <AnnounceModal examId={exam.id} open={!!announce} initial={announce ? announce.initial : ''} onClose={() => setAnnounce(false)} count={counts.progress} />
          <MessageModal target={msgTarget} onClose={() => setMsgTarget(null)} />
        </>
      )}
    </ProctorShell>
  );
}

function Stat({ icon, tone, label, value, sub, onClick, pulse }: { icon: JSX.Element; tone: string; label: string; value: number; sub: string; onClick?: () => void; pulse?: boolean }) {
  return (
    <button onClick={onClick} disabled={!onClick} className="flex items-center gap-3 bg-white px-4 py-3.5 text-left transition enabled:hover:bg-ink-50 lg:px-6">
      <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-lg', tone, pulse && 'animate-pulsering')}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-[12.5px] font-medium text-ink-500">{label}</span>
        <Counter value={value} className="block text-[24px] font-semibold leading-tight tabular-nums text-ink-900" />
        <span className="block truncate text-[11.5px] text-ink-400">{sub}</span>
      </span>
    </button>
  );
}

type Section = 'multi' | 'stopped' | 'others';
type Row = { a: Attempt; u: { name: string; candidateId?: string }; risk: { score: number; level: RiskLevel }; last?: ProctorEvent; answered: number; multi: boolean; section: Section };

/** The grid is split: a second face in view first, then exams that stopped (by mistake or by the rules), then everyone else. */
function sectionOf(a: Attempt, multi: boolean): Section {
  const open = a.status === 'in_progress' || a.status === 'disconnected';
  if (open && multi && !a.resumePending) return 'multi';
  const autoClosed = a.status === 'submitted' && (a.submitReason ? a.submitReason !== 'learner' : a.lastActivity.startsWith('Auto-submitted'));
  if (a.status === 'disconnected' || a.status === 'terminated' || autoClosed || a.resumeRequestedAt || a.resumePending) return 'stopped';
  return 'others';
}
const SECTIONS: { key: Section; title: string; sub: string; box: string; icon: string; count: string; glyph: JSX.Element }[] = [
  { key: 'multi', title: 'Multiple faces detected', sub: 'Another person may be in view. Check these first.', box: 'bg-red-50 ring-red-200', icon: 'bg-red-600 text-white', count: 'bg-red-600 text-white', glyph: <Users size={16} /> },
  { key: 'stopped', title: 'Exam stopped', sub: 'Disconnected, closed by the warning limit or time, ended, or asking to resume', box: 'bg-amber-50 ring-amber-200', icon: 'bg-amber-500 text-white', count: 'bg-amber-500 text-white', glyph: <PauseCircle size={16} /> },
  { key: 'others', title: 'All other learners', sub: 'Writing the exam, or submitted it themselves', box: 'bg-white ring-ink-200', icon: 'bg-navy-900 text-white', count: 'bg-ink-100 text-ink-700', glyph: <Activity size={16} /> },
];

function Tile({ r, total, now, liveVideo, onMsg }: { r: Row; total: number; now: number; liveVideo: boolean; onMsg: () => void }) {
  const { a, u, risk } = r;
  const st = RISK_STYLE[risk.level];
  const done = a.status === 'submitted' || a.status === 'terminated';
  const faceTxt = a.status === 'disconnected' ? 'Disconnected' : a.camera !== 'on' ? 'Camera off' : a.face === 'ok' ? 'Face detected' : a.face === 'none' ? 'No face' : a.face === 'multiple' ? 'Multiple faces' : a.face === 'away' ? 'Looking away' : '—';
  const faceBad = a.status === 'disconnected' || a.camera !== 'on' || (a.face !== 'ok' && a.face !== 'unknown');
  const open = () => actions.navigate(done ? { name: 'proctor-review', attemptId: a.id } : { name: 'proctor-monitor', attemptId: a.id });
  return (
    <motion.div layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ type: 'spring', stiffness: 400, damping: 34 }}
      className={cx('group overflow-hidden rounded-xl bg-white shadow-card ring-1 transition hover:shadow-lift', risk.level === 'critical' ? 'ring-2 ring-red-500' : risk.level === 'high' ? 'ring-2 ring-orange-400' : 'ring-ink-200/80', done && 'opacity-70')}>
      <button onClick={open} className="relative block aspect-[4/3] w-full overflow-hidden bg-navy-950" aria-label={`Open ${u.name}`}>
        <LiveTile a={a} enabled={liveVideo} className="h-full w-full transition duration-300 group-hover:scale-[1.03]" />
        <div className="absolute inset-x-0 top-0 flex items-start justify-between p-2">
          <RiskBadge level={risk.level} score={risk.score} pulse />
          <span className="flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-[10.5px] font-medium text-white backdrop-blur">
            {a.resumePending ? 'Resume allowed' : done ? (a.resumeRequestedAt ? 'Wants to resume' : 'Submitted') : a.status === 'disconnected' ? <><WifiOff size={10} />Offline</> : <><span className="h-1.5 w-1.5 rounded-full bg-red-500" />{a.liveSnapAt ? ago(a.liveSnapAt, now) : 'LIVE'}</>}
          </span>
        </div>
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-5 text-[11px] font-medium text-white">
          <ScanFace size={12} className={faceBad ? 'text-amber-300' : 'text-emerald-300'} />{faceTxt}
          {a.flagged && <span className="ml-auto flex items-center gap-0.5 rounded bg-red-600 px-1 text-[10px]"><Flag size={9} />Flagged</span>}
          {a.live && <span className={cx('rounded bg-brand-600 px-1 text-[10px]', !a.flagged && 'ml-auto')}>Real session</span>}
        </div>
      </button>
      <div className="p-2.5">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink-100 text-[11px] font-semibold text-ink-600">{initials(u.name)}</span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[13px] font-semibold text-ink-900">{u.name}</p>
            <p className="font-mono text-[11px] text-ink-500">{u.candidateId}</p>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100"><motion.div className={cx('h-full rounded-full', done ? 'bg-emerald-500' : 'bg-brand-500')} animate={{ width: `${(r.answered / total) * 100}%` }} /></div>
          <span className="text-[11px] tabular-nums text-ink-500">{r.answered}/{total}</span>
        </div>
        <p className={cx('mt-2 flex items-center gap-1 truncate text-[12px]', r.last && now - r.last.at < 60000 && !done ? st.text + ' font-medium' : 'text-ink-600')} title={a.lastActivity}>
          <Clock size={11} className="shrink-0 opacity-70" /><span className="truncate">{a.lastActivity}</span><span className="ml-auto shrink-0 text-[11px] text-ink-400">{ago(a.lastActivityAt, now)}</span>
        </p>
        <div className="mt-2.5 grid grid-cols-[1fr_1fr_auto] gap-1.5">
          <button onClick={onMsg} disabled={done} className="flex items-center justify-center gap-1 rounded-md bg-ink-100 py-1.5 text-[12px] font-medium text-ink-700 hover:bg-ink-200 disabled:opacity-40"><Send size={12} />Message</button>
          <button onClick={open} className="flex items-center justify-center gap-1 rounded-md bg-navy-900 py-1.5 text-[12px] font-medium text-white hover:bg-navy-700"><ArrowUpRight size={13} />Open</button>
          <button onClick={() => { actions.flag(a.id, !a.flagged); toast({ tone: a.flagged ? 'info' : 'warning', title: a.flagged ? 'Flag removed' : `${u.name} flagged for review` }); }} title={a.flagged ? 'Remove flag' : 'Flag attempt'} aria-label="Flag attempt"
            className={cx('grid w-8 place-items-center rounded-md', a.flagged ? 'bg-red-50 text-red-600 ring-1 ring-red-200' : 'bg-ink-100 text-ink-500 hover:bg-ink-200')}><Flag size={13} /></button>
        </div>
      </div>
    </motion.div>
  );
}

function AlertList({ alerts, s }: { alerts: ProctorEvent[]; s: State }) {
  const [sev, setSev] = useState<'all' | 'critical' | 'high'>('all');
  const list = alerts.filter((e) => sev === 'all' || e.severity === sev).slice(0, 80);
  return (
    <>
      <div className="flex items-center gap-1.5 border-b border-ink-100 px-3 py-2">
        {(['all', 'critical', 'high'] as const).map((x) => <button key={x} onClick={() => setSev(x)} className={cx('rounded-full px-2.5 py-0.5 text-[12px] font-medium capitalize', sev === x ? 'bg-ink-900 text-white' : 'bg-ink-100 text-ink-600 hover:bg-ink-200')}>{x}</button>)}
        <button onClick={() => { list.forEach((e) => actions.reviewEvent(e.id)); toast({ tone: 'success', title: `${list.length} alerts marked reviewed` }); }} disabled={!list.length} className="ml-auto flex items-center gap-1 text-[12px] font-medium text-brand-600 hover:underline disabled:opacity-40"><CheckCheck size={13} />Mark all</button>
      </div>
      <div className="min-h-[240px] flex-1 overflow-y-auto scrollbar-thin">
        {list.length === 0 ? <Empty icon={<CheckCircle2 />} title="All caught up" body="New alerts appear here the moment they are detected." /> : (
          <ul>
            <AnimatePresence initial={false}>
              {list.map((e) => {
                const a = s.attempts[e.attemptId];
                const u = s.users.find((x) => x.id === a.userId)!;
                return (
                  <motion.li key={e.id} layout initial={{ opacity: 0, height: 0, backgroundColor: '#fff7ed' }} animate={{ opacity: 1, height: 'auto', backgroundColor: '#ffffff' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.35 }} className="border-b border-ink-100">
                    <div className="flex gap-3 px-3 py-2.5">
                      <span className={cx('mt-1 h-2 w-2 shrink-0 rounded-full', e.severity === 'critical' ? 'bg-red-600' : e.severity === 'high' ? 'bg-orange-500' : e.severity === 'medium' ? 'bg-amber-400' : 'bg-ink-300')} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5"><p className="truncate text-[13px] font-semibold text-ink-900">{EVENT_META[e.type].label}</p><SeverityBadge s={e.severity} /></div>
                        <p className="truncate text-[12px] text-ink-600">{u.name} · <span className="font-mono">{u.candidateId}</span></p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap text-[11.5px] text-ink-400">
                          <span>{fmtTime(e.at)}</span>{e.durationSec > 0 && <span>· {e.durationSec}s</span>}{e.simulated && <SimTag />}
                          <span className="ml-auto flex gap-2">
                            <button onClick={() => actions.navigate({ name: a.status === 'in_progress' || a.status === 'disconnected' ? 'proctor-monitor' : 'proctor-review', attemptId: a.id })} className="font-medium text-brand-600 hover:underline">View</button>
                            <button onClick={() => actions.reviewEvent(e.id)} className="font-medium text-ink-500 hover:text-ink-800">Mark reviewed</button>
                          </span>
                        </div>
                      </div>
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </>
  );
}

function Inbox({ examId }: { examId: string }) {
  const s = useStore();
  const threads = useMemo(() => {
    const m = new Map<string, typeof s.messages>();
    s.messages.filter((x) => x.examId === examId && x.attemptId).forEach((x) => m.set(x.attemptId!, [...(m.get(x.attemptId!) ?? []), x]));
    return [...m.entries()].map(([id, list]) => ({ id, list: list.sort((a, b) => a.at - b.at) })).sort((a, b) => b.list[b.list.length - 1].at - a.list[a.list.length - 1].at);
  }, [s.messages, examId]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState('');
  const t = threads.find((x) => x.id === open);
  useEffect(() => { if (t) actions.markRead(t.list.filter((m) => !m.readByProctor).map((m) => m.id), 'proctor'); }, [t]);
  const announcements = s.messages.filter((x) => x.examId === examId && !x.attemptId);

  if (t) {
    const a = s.attempts[t.id];
    const u = s.users.find((x) => x.id === a.userId)!;
    return (
      <div className="flex min-h-[300px] flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-ink-100 px-3 py-2"><button onClick={() => setOpen(null)} className="text-[12px] font-medium text-brand-600">← All</button><p className="text-[13px] font-semibold">{u.name}</p></div>
        <div className="flex-1 space-y-2 overflow-y-auto p-3 scrollbar-thin">
          {t.list.map((m) => (
            <div key={m.id} className={cx('flex', m.from === 'proctor' ? 'justify-end' : 'justify-start')}>
              <div className={cx('max-w-[85%] rounded-xl px-3 py-2 text-[13px]', m.from === 'proctor' ? (m.kind === 'warning' ? 'bg-amber-100 text-amber-900' : 'bg-brand-600 text-white') : 'bg-ink-100 text-ink-800')}>
                {m.text}<p className="mt-0.5 text-[10.5px] opacity-70">{fmtTime(m.at)}{m.needsAck && (m.acked ? ' · acknowledged' : ' · awaiting acknowledgement')}{m.auto ? (m.ai ? ' · AI auto-reply (demo)' : ' · auto-reply (demo)') : ''}</p>
              </div>
            </div>
          ))}
        </div>
        <QuickReplies attemptId={t.id} learnerText={[...t.list].reverse().find((m) => m.from === 'learner')?.text} onPick={(x) => { setText(x); document.getElementById('proctor-reply')?.focus(); }} />
        <form onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; actions.sendMessage({ examId, attemptId: t.id, from: 'proctor', fromName: 'Proctor', kind: 'message', text: text.trim() }); setText(''); }} className="flex gap-2 p-2 pt-1">
          <input id="proctor-reply" value={text} onChange={(e) => setText(e.target.value)} placeholder="Reply…" className="h-9 flex-1 rounded-lg bg-ink-50 px-3 text-[14px] outline-none ring-1 ring-ink-200 focus:ring-2 focus:ring-brand-500" />
          <Button size="sm" className="h-9" aria-label="Send reply"><Send size={14} /></Button>
        </form>
      </div>
    );
  }
  return (
    <div className="min-h-[240px] flex-1 overflow-y-auto scrollbar-thin">
      {threads.length === 0 && <Empty icon={<MessageSquare />} title="No messages yet" body="Questions from learners appear here." />}
      {threads.map((th) => {
        const a = s.attempts[th.id];
        const u = s.users.find((x) => x.id === a.userId)!;
        const last = th.list[th.list.length - 1];
        const unread = th.list.filter((m) => !m.readByProctor).length;
        return (
          <button key={th.id} onClick={() => setOpen(th.id)} className="flex w-full gap-3 border-b border-ink-100 px-3 py-2.5 text-left hover:bg-ink-50">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink-100 text-[11px] font-semibold">{initials(u.name)}</span>
            <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="truncate text-[13px] font-semibold">{u.name}</span><span className="ml-auto text-[11px] text-ink-400">{fmtTime(last.at)}</span></span><span className={cx('block truncate text-[12.5px]', unread ? 'font-medium text-ink-900' : 'text-ink-500')}>{last.text}</span></span>
            {unread > 0 && <span className="mt-1 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">{unread}</span>}
          </button>
        );
      })}
      {announcements.length > 0 && (
        <div className="p-3">
          <p className="mb-1.5 text-[11.5px] font-semibold text-ink-500">Announcements sent</p>
          {announcements.map((m) => <p key={m.id} className="mb-1.5 rounded-lg bg-sky-50 px-3 py-2 text-[12.5px] text-sky-900"><Megaphone size={11} className="mr-1 inline" />{m.text} <span className="text-sky-600">· {fmtTime(m.at)}</span></p>)}
        </div>
      )}
    </div>
  );
}
