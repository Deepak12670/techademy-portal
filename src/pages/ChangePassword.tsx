import { motion } from 'framer-motion';
import { Check, KeyRound, Loader2, X } from 'lucide-react';
import { useState } from 'react';
import { actions, me, useStore } from '../lib/store';
import { Button, Field, inputCls, cx } from '../components/ui';
import { Logo } from '../components/SimFeed';
import { DemoBanner } from '../components/Shell';
import { passwordProblems } from '../../shared/learners';

/** First sign-in: the user replaces the password their administrator set. Also reachable later from the account menu. */
export default function ChangePassword() {
  const s = useStore();
  const u = me(s)!;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problems = passwordProblems(next, u.email);
  const rules = [
    ['At least 8 characters', next.length >= 8],
    ['A letter and a number', /[a-z]/i.test(next) && /\d/.test(next)],
    ['Not your email address', !!next && !problems.some((p) => p.includes('email'))],
    ['Different from the current password', !!next && next !== current],
  ] as const;
  const ok = problems.length === 0 && next === again && next !== current && !!current;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true); setErr(null);
    const r = await actions.changePassword(current, next);
    setBusy(false);
    if (r) setErr(r);
  };

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <DemoBanner />
      <div className="flex flex-1 items-center justify-center px-5 py-10">
        <motion.form onSubmit={submit} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-[420px] rounded-2xl bg-white p-7 shadow-card ring-1 ring-ink-200">
          <Logo />
          <div className="mt-6 grid h-11 w-11 place-items-center rounded-full bg-brand-50 text-brand-600"><KeyRound size={20} /></div>
          <h1 className="mt-3 text-xl font-semibold text-ink-900">{u.mustChangePassword ? 'Choose your own password' : 'Change password'}</h1>
          <p className="mt-1 text-sm text-ink-500">{u.mustChangePassword ? `Welcome, ${u.name}. Your administrator set a temporary password. Replace it before you continue.` : `Signed in as ${u.email}.`}</p>
          <div className="mt-5 space-y-4">
            <Field label={u.mustChangePassword ? 'Temporary password' : 'Current password'}>
              <input id="pw-current" type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} className={inputCls} autoComplete="current-password" />
            </Field>
            <Field label="New password">
              <input id="pw-new" type="password" required value={next} onChange={(e) => setNext(e.target.value)} className={inputCls} autoComplete="new-password" />
            </Field>
            <ul className="grid gap-1 text-[12.5px]">
              {rules.map(([t, pass]) => <li key={t} className={cx('flex items-center gap-1.5', pass ? 'text-emerald-700' : 'text-ink-500')}>{pass ? <Check size={13} /> : <X size={13} />}{t}</li>)}
            </ul>
            <Field label="Repeat new password">
              <input id="pw-again" type="password" required value={again} onChange={(e) => setAgain(e.target.value)} className={inputCls} autoComplete="new-password" />
            </Field>
            {again && again !== next && <p className="text-[13px] text-red-600">The passwords do not match.</p>}
            {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700 ring-1 ring-red-200">{err}</p>}
          </div>
          <div className="mt-6 flex items-center justify-between gap-2">
            {u.mustChangePassword
              ? <Button type="button" variant="ghost" onClick={() => actions.logout()}>Sign out</Button>
              : <Button type="button" variant="ghost" onClick={() => actions.navigate(u.role === 'learner' ? { name: 'learner-home' } : u.role === 'proctor' ? { name: 'proctor-live' } : { name: 'admin', tab: 'overview' })}>Cancel</Button>}
            <Button type="submit" disabled={!ok || busy}>{busy && <Loader2 size={16} className="animate-spin" />}Save password</Button>
          </div>
        </motion.form>
      </div>
    </div>
  );
}
