import { motion } from 'framer-motion';
import { ArrowRight, Eye, EyeOff, GraduationCap, Info, Lock, Mail, ShieldCheck, UserCog } from 'lucide-react';
import { useState } from 'react';
import { actions, DEMO_PASSWORD } from '../lib/store';
import { DEMO } from '../data/seed';
import { BACKEND_MODE } from '../lib/backend';
import { Button, Field, inputCls } from '../components/ui';
import { Logo } from '../components/SimFeed';
import { AnimatedMark } from '../components/Brand';
import { DemoBanner } from '../components/Shell';

const DEMO_ACCOUNTS = [
  { label: 'Learner', email: DEMO.learnerEmail, icon: <GraduationCap size={14} /> },
  { label: 'Proctor', email: DEMO.proctorEmail, icon: <Eye size={14} /> },
  { label: 'Admin', email: DEMO.adminEmail, icon: <UserCog size={14} /> },
];

/** One sign-in for learners, proctors and admins: email + password. The account decides where you land. */
export default function Login() {
  const demo = BACKEND_MODE === 'demo';
  const [email, setEmail] = useState(demo ? DEMO.learnerEmail : '');
  const [password, setPassword] = useState(demo ? DEMO_PASSWORD : '');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { setErr(await actions.login(email, password)); } catch (x) { setErr((x as Error).message || 'Sign-in failed. Check your connection.'); }
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <DemoBanner />
      <div className="grid flex-1 lg:grid-cols-[1.05fr_1fr]">
        {/* brand panel */}
        <div className="relative hidden overflow-hidden bg-[#07051a] p-10 text-white lg:flex lg:flex-col">
          <div className="pointer-events-none absolute inset-0 opacity-30 [background-image:radial-gradient(rgba(255,255,255,.14)_1px,transparent_1px)] [background-size:28px_28px] [mask-image:radial-gradient(ellipse_at_50%_45%,black,transparent_70%)]" />
          <div className="pointer-events-none absolute left-1/2 top-[45%] h-[460px] w-[460px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl" style={{ background: 'radial-gradient(circle, #f5761a30, transparent 65%)' }} />
          <div className="relative self-start"><Logo dark /></div>
          <div className="relative my-auto flex justify-center py-8"><div className="w-[min(400px,80%)]"><AnimatedMark width={400} delay={0.1} /></div></div>
          <div className="relative max-w-lg">
            <h1 className="text-[36px] font-semibold leading-[1.08] tracking-tight">Learn. Assess. Certify.</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-slate-400">Sit your exam from any laptop. Proctors supervise the whole batch from one live room, and every flagged attempt is reviewed by a person.</p>
          </div>
          <p className="relative mt-8 text-xs text-slate-500">© Techademy · Assessments & Proctoring</p>
        </div>

        {/* form */}
        <div className="flex items-center justify-center bg-white px-5 py-10">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-[400px]">
            <button onClick={() => actions.navigate({ name: 'home' })} className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-500 hover:text-ink-800">← Home</button>
            <div className="lg:hidden"><Logo /></div>
            <h2 className="mt-8 text-2xl font-semibold tracking-tight text-ink-900 lg:mt-0">Sign in</h2>
            <p className="mt-1 text-sm text-ink-500">Learners, proctors and administrators all sign in here.</p>

            <form onSubmit={submit} className="mt-6 space-y-4">
              <Field label="Email">
                <div className="relative">
                  <Mail size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                  <input id="login-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls + ' pl-9'} autoComplete="username" placeholder="you@example.com" />
                </div>
              </Field>
              <Field label="Password">
                <div className="relative">
                  <Lock size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                  <input id="login-password" type={show ? 'text' : 'password'} required value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls + ' px-9'} autoComplete="current-password" />
                  <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded text-ink-400 hover:text-ink-700">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                </div>
              </Field>
              {err && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700 ring-1 ring-red-200">{err}</motion.p>}
              <Button type="submit" size="lg" className="w-full" disabled={busy}>
                {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <>Sign in <ArrowRight size={16} /></>}
              </Button>
            </form>
            <p className="mt-4 flex items-start gap-2 text-[13px] text-ink-500"><Info size={14} className="mt-0.5 shrink-0" />Forgot your password, or first time here? Your administrator creates your account and sets your password. You choose your own after the first sign-in.</p>

            {demo && (
              <div className="mt-8 rounded-xl bg-ink-50 p-4 ring-1 ring-ink-200">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-800"><ShieldCheck size={15} className="text-emerald-600" />Demo accounts · password <span className="font-mono text-xs">{DEMO_PASSWORD}</span></p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {DEMO_ACCOUNTS.map((d) => (
                    <button key={d.label} type="button" onClick={() => { setEmail(d.email); setPassword(DEMO_PASSWORD); setErr(null); }} className="flex items-center justify-center gap-1.5 rounded-lg bg-white px-2 py-2 text-[12.5px] font-medium text-ink-700 ring-1 ring-ink-200 hover:bg-ink-100">{d.icon}{d.label}</button>
                  ))}
                </div>
                <p className="mt-2 flex items-start gap-1.5 text-xs text-ink-500"><Lock size={12} className="mt-0.5 shrink-0" />Tip: open the learner in one tab and the proctor in another. Both views update together.</p>
              </div>
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
}
