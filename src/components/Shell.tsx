import { motion } from 'framer-motion';
import { BarChart3, BookOpen, CalendarClock, ClipboardCheck, FileText, Gauge, LayoutGrid, LogOut, Menu, RotateCcw, ScrollText, Settings2, ShieldCheck, Users, X, KeyRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { actions, me, useStore, type AdminTab, type Route } from '../lib/store';
import { BACKEND_MODE } from '../lib/backend';
import { Logo } from './SimFeed';
import { ProctorNotifier } from './ProctorNotifier';
import { cx, initials } from './ui';

export function DemoBanner({ dark = false }: { dark?: boolean }) {
  if (BACKEND_MODE !== 'demo') return null;
  return (
    <div className={cx('flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-1.5 text-center text-xs', dark ? 'bg-violet-950/60 text-violet-200' : 'bg-violet-50 text-violet-800')}>
      <span><b className="font-semibold">Demo mode</b> · data lives in this browser · 48 candidates and their events are simulated and labelled as such</span>
      <button onClick={() => { actions.resetDemo(); }} className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"><RotateCcw size={12} />Reset demo</button>
    </div>
  );
}

function UserChip({ dark }: { dark?: boolean }) {
  const s = useStore();
  const u = me(s)!;
  return (
    <div className="flex items-center gap-2">
      <div className={cx('grid h-8 w-8 place-items-center rounded-full text-xs font-semibold', dark ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-700')}>{initials(u.name)}</div>
      <div className="hidden leading-tight sm:block">
        <div className={cx('text-[13px] font-semibold', dark ? 'text-white' : 'text-ink-900')}>{u.name}</div>
        <div className={cx('text-[11px] capitalize', dark ? 'text-slate-400' : 'text-ink-500')}>{u.role === 'admin' ? 'Administrator' : u.role}</div>
      </div>
      <button onClick={() => actions.navigate({ name: 'change-password' })} title="Change password" aria-label="Change password" className={cx('ml-1 rounded-md p-1.5', dark ? 'text-slate-400 hover:bg-white/10 hover:text-white' : 'text-ink-400 hover:bg-ink-100 hover:text-ink-700')}><KeyRound size={16} /></button>
      <button onClick={actions.logout} title="Sign out" aria-label="Sign out" className={cx('ml-1 rounded-md p-1.5', dark ? 'text-slate-400 hover:bg-white/10 hover:text-white' : 'text-ink-400 hover:bg-ink-100 hover:text-ink-700')}><LogOut size={16} /></button>
    </div>
  );
}

export function ProctorShell({ children, active, right }: { children: ReactNode; active: 'live' | 'queue' | 'batches' | 'questions'; right?: ReactNode }) {
  const s = useStore();
  const u = me(s)!;
  const nav: { key: 'live' | 'queue' | 'batches'; label: string; icon: ReactNode; to: Route }[] = [
    { key: 'live', label: 'Live proctoring', icon: <LayoutGrid size={16} />, to: { name: 'proctor-live' } },
    { key: 'queue', label: 'Review queue', icon: <ClipboardCheck size={16} />, to: { name: 'proctor-queue' } },
    { key: 'batches', label: 'Batches', icon: <CalendarClock size={16} />, to: { name: 'proctor-batches' } },
  ];
  return (
    <div className="flex min-h-screen flex-col bg-[#f4f6f9]">
      <DemoBanner dark />
      <header className="sticky top-0 z-40 bg-navy-900 text-white shadow-[0_1px_0_rgba(255,255,255,.06)]">
        <div className="flex h-14 items-center gap-4 px-4 lg:px-6">
          <Logo dark size="sm" />
          <nav className="ml-2 flex items-center gap-1 overflow-x-auto">
            {nav.map((n) => (
              <button key={n.key} onClick={() => actions.navigate(n.to)} className={cx('relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium transition', active === n.key ? 'text-white' : 'text-slate-400 hover:text-white')}>
                {active === n.key && <motion.span layoutId="pnav" className="absolute inset-0 rounded-md bg-white/10" />}
                <span className="relative flex items-center gap-1.5">{n.icon}{n.label}</span>
              </button>
            ))}
            {u.role === 'admin' && <button onClick={() => actions.navigate({ name: 'admin', tab: 'overview' })} className="rounded-md px-3 py-1.5 text-[13px] font-medium text-slate-400 hover:text-white">Admin</button>}
          </nav>
          <div className="ml-auto flex items-center gap-3">{right}<UserChip dark /></div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <ProctorNotifier />
    </div>
  );
}

const ADMIN_NAV: { tab: AdminTab; label: string; icon: ReactNode }[] = [
  { tab: 'overview', label: 'Overview', icon: <Gauge size={17} /> },
  { tab: 'exams', label: 'Exams & schedules', icon: <CalendarClock size={17} /> },
  { tab: 'questions', label: 'Question bank', icon: <BookOpen size={17} /> },
  { tab: 'learners', label: 'Learners', icon: <Users size={17} /> },
  { tab: 'proctors', label: 'Proctors', icon: <ShieldCheck size={17} /> },
  { tab: 'reports', label: 'Reports', icon: <BarChart3 size={17} /> },
  { tab: 'settings', label: 'Risk settings', icon: <Settings2 size={17} /> },
  { tab: 'audit', label: 'Audit log', icon: <ScrollText size={17} /> },
];

export function AdminShell({ tab, children, title, actionsSlot }: { tab: AdminTab; children: ReactNode; title: string; actionsSlot?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const side = (
    <div className="flex h-full flex-col bg-navy-900 text-slate-300">
      <div className="flex h-14 items-center px-5"><Logo dark size="sm" /></div>
      <nav className="mt-2 flex-1 space-y-0.5 px-3">
        {ADMIN_NAV.map((n) => (
          <button key={n.tab} onClick={() => { actions.navigate({ name: 'admin', tab: n.tab }); setOpen(false); }}
            className={cx('relative flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium transition', tab === n.tab ? 'text-white' : 'hover:bg-white/5 hover:text-white')}>
            {tab === n.tab && <motion.span layoutId="anav" className="absolute inset-0 rounded-lg bg-white/10 ring-1 ring-inset ring-white/10" />}
            <span className="relative">{n.icon}</span><span className="relative">{n.label}</span>
          </button>
        ))}
        <div className="pt-4">
          <p className="px-3 pb-1 text-[11px] font-medium text-slate-500">Proctoring</p>
          <button onClick={() => actions.navigate({ name: 'proctor-live' })} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium hover:bg-white/5 hover:text-white"><LayoutGrid size={17} />Live control room</button>
          <button onClick={() => actions.navigate({ name: 'proctor-queue' })} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium hover:bg-white/5 hover:text-white"><FileText size={17} />Review queue</button>
        </div>
      </nav>
      <div className="border-t border-white/10 p-4"><UserChip dark /></div>
    </div>
  );
  return (
    <div className="flex min-h-screen flex-col">
      <DemoBanner />
      <div className="flex flex-1">
        <aside className="sticky top-0 hidden h-screen w-60 shrink-0 lg:block">{side}</aside>
        {open && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 bg-navy-950/50" onClick={() => setOpen(false)} />
            <motion.aside initial={{ x: -260 }} animate={{ x: 0 }} className="relative h-full w-64">{side}</motion.aside>
            <button className="absolute right-3 top-3 rounded-md bg-white p-1.5" onClick={() => setOpen(false)} aria-label="Close menu"><X size={18} /></button>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col bg-[#f4f6f9]">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink-200 bg-white/90 px-4 backdrop-blur lg:px-8">
            <button className="rounded-md p-1.5 text-ink-500 hover:bg-ink-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
            <h1 className="text-[17px] font-semibold text-ink-900">{title}</h1>
            <div className="ml-auto flex items-center gap-2">{actionsSlot}</div>
          </header>
          <main className="flex-1 px-4 py-6 lg:px-8">{children}</main>
        </div>
      </div>
    </div>
  );
}

export function LearnerShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#f4f6f9]">
      <DemoBanner />
      <header className="border-b border-ink-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center px-4"><Logo /><div className="ml-auto"><UserChip /></div></div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
      <footer className="border-t border-ink-200 bg-white py-4 text-center text-xs text-ink-500">Techademy online assessments · practice questions on public cloud concepts, not affiliated with any cloud provider.</footer>
    </div>
  );
}
