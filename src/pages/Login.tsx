import { motion } from 'framer-motion';
import { ArrowRight, Eye, GraduationCap, KeyRound, Lock, Mail, ShieldCheck, UserCog } from 'lucide-react';
import { useState } from 'react';
import { actions } from '../lib/store';
import { DEMO } from '../data/seed';
import { BACKEND_MODE, api } from '../lib/backend';
import { Button, Field, inputCls, cx } from '../components/ui';
import { Logo, SimFeed } from '../components/SimFeed';
import { DemoBanner } from '../components/Shell';
import type { Role } from '../lib/types';

const ROLES: { r: Role; label: string; icon: JSX.Element; hint: string }[] = [
  { r: 'learner', label: 'Learner', icon: <GraduationCap size={16} />, hint: 'Registered email and the one-time exam code from your schedule.' },
  { r: 'proctor', label: 'Proctor', icon: <Eye size={16} />, hint: 'Company Google account.' },
  { r: 'admin', label: 'Administrator', icon: <UserCog size={16} />, hint: 'Company Google account.' },
];

export default function Login() {
  const [role, setRole] = useState<Role>('learner');
  const [email, setEmail] = useState(DEMO.learnerEmail);
  const [code, setCode] = useState(DEMO.examCode);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pickRole = (r: Role) => {
    setRole(r); setErr(null);
    setEmail(r === 'learner' ? DEMO.learnerEmail : r === 'proctor' ? DEMO.proctorEmail : DEMO.adminEmail);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    window.setTimeout(() => { setErr(actions.login(role, email, code)); setBusy(false); }, 450);
  };

  return (
    <div className="flex min-h-full flex-col">
      <DemoBanner />
      <div className="grid flex-1 lg:grid-cols-[1.05fr_1fr]">
        {/* brand panel */}
        <div className="relative hidden overflow-hidden bg-navy-900 p-10 text-white lg:flex lg:flex-col">
          <Logo dark />
          <div className="mt-auto max-w-lg">
            <h1 className="text-[40px] font-semibold leading-[1.08] tracking-tight">Certification exams, proctored in the browser.</h1>
            <p className="mt-4 text-[15px] leading-relaxed text-slate-300">Learners sit their exam from any laptop. Proctors supervise fifty or more candidates from one live control room and review every flagged attempt with evidence before a person decides.</p>
          </div>
          {/* product vignette */}
          <div className="relative mt-10 rounded-2xl bg-navy-800 p-4 ring-1 ring-white/10">
            <div className="mb-3 flex items-center gap-2 text-xs text-slate-400"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />Live proctoring · 48 candidates</div>
            <div className="grid grid-cols-4 gap-2">
              {[{ s: 'normal', h: 20 }, { s: 'away', h: 200 }, { s: 'normal', h: 120 }, { s: 'two', h: 310 }].map((x, i) => (
                <div key={i} className={cx('relative overflow-hidden rounded-lg ring-2', i === 3 ? 'ring-red-500' : i === 1 ? 'ring-amber-400' : 'ring-transparent')}>
                  <SimFeed snap={{ scene: x.s as never, hue: x.h }} className="block aspect-[4/3] w-full" label={false} />
                </div>
              ))}
            </div>
          </div>
          <p className="mt-6 text-xs text-slate-500">Techademy online assessments · practice questions on public cloud concepts, not affiliated with any cloud provider.</p>
        </div>

        {/* form */}
        <div className="flex items-center justify-center bg-white px-5 py-10">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-[400px]">
            <div className="lg:hidden"><Logo /></div>
            <h2 className="mt-8 text-2xl font-semibold tracking-tight text-ink-900 lg:mt-0">Sign in</h2>
            <p className="mt-1 text-sm text-ink-500">Choose how you are taking part today.</p>

            <div className="mt-6 grid grid-cols-3 gap-1 rounded-xl bg-ink-100 p-1" role="tablist">
              {ROLES.map((x) => (
                <button key={x.r} role="tab" aria-selected={role === x.r} onClick={() => pickRole(x.r)} className={cx('relative flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[13px] font-medium transition', role === x.r ? 'text-ink-900' : 'text-ink-500 hover:text-ink-800')}>
                  {role === x.r && <motion.span layoutId="role" className="absolute inset-0 rounded-lg bg-white shadow-sm ring-1 ring-ink-200" />}
                  <span className="relative flex items-center gap-1.5">{x.icon}{x.label}</span>
                </button>
              ))}
            </div>
            <p className="mt-3 text-[13px] text-ink-500">{ROLES.find((x) => x.r === role)!.hint}</p>

            {role !== 'learner' && (
              <>
                <Button type="button" variant="secondary" size="lg" className="mt-5 w-full" disabled={BACKEND_MODE === 'demo'} onClick={() => api.signInStaffWithGoogle()}>
                  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
                  Continue with company Google account
                </Button>
                {BACKEND_MODE === 'demo' && <p className="mt-2 text-center text-xs text-ink-500">Google sign-in needs a connected Supabase project. In demo mode use the email below.</p>}
                <div className="my-5 flex items-center gap-3 text-xs text-ink-400"><span className="h-px flex-1 bg-ink-200" />demo sign-in<span className="h-px flex-1 bg-ink-200" /></div>
              </>
            )}

            <form onSubmit={submit} className={cx('space-y-4', role === 'learner' && 'mt-5')}>
              <Field label={role === 'learner' ? 'Registered email' : 'Work email'}>
                <div className="relative">
                  <Mail size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                  <input id="login-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls + ' pl-9'} autoComplete="email" />
                </div>
              </Field>
              {role === 'learner' && (
                <Field label="Exam code" hint="Shown on your exam schedule. Valid only during the exam window.">
                  <div className="relative">
                    <KeyRound size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                    <input id="login-code" required value={code} onChange={(e) => setCode(e.target.value)} className={inputCls + ' pl-9 font-mono uppercase tracking-wider'} />
                  </div>
                </Field>
              )}
              {err && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700 ring-1 ring-red-200">{err}</motion.p>}
              <Button type="submit" size="lg" className="w-full" disabled={busy}>
                {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <>Sign in <ArrowRight size={16} /></>}
              </Button>
            </form>

            <div className="mt-8 rounded-xl bg-ink-50 p-4 ring-1 ring-ink-200">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-800"><ShieldCheck size={15} className="text-emerald-600" />Demo accounts</p>
              <ul className="mt-2 space-y-1 text-[13px] text-ink-600">
                <li>Learner: <span className="font-mono text-xs">{DEMO.learnerEmail}</span> · code <span className="font-mono text-xs">{DEMO.examCode}</span></li>
                <li>Proctor: <span className="font-mono text-xs">{DEMO.proctorEmail}</span></li>
                <li>Admin: <span className="font-mono text-xs">{DEMO.adminEmail}</span></li>
              </ul>
              <p className="mt-2 flex items-start gap-1.5 text-xs text-ink-500"><Lock size={12} className="mt-0.5 shrink-0" />Tip: open the learner in one tab and the proctor in another. Both views update together.</p>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
