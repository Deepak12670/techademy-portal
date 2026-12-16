import { AnimatePresence, motion, animate, useMotionValue, useTransform } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useEffect, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
import { RISK_STYLE, SEVERITY_STYLE } from '../lib/risk';
import type { RiskLevel, Severity } from '../lib/types';
import { useStore } from '../lib/store';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'dark';
const V: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm',
  secondary: 'bg-white text-ink-700 ring-1 ring-inset ring-ink-200 hover:bg-ink-50',
  ghost: 'text-ink-700 hover:bg-ink-100',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm',
  dark: 'bg-white/10 text-white hover:bg-white/15 ring-1 ring-inset ring-white/10',
};

export function Button({ variant = 'primary', size = 'md', className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-1 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap',
        size === 'sm' ? 'h-8 px-2.5 text-[13px]' : size === 'lg' ? 'h-11 px-5 text-[15px]' : 'h-9 px-3.5 text-sm',
        V[variant], className,
      )}
    >
      {children}
    </button>
  );
}

export function Card({ className, children, ...p }: { className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={cx('rounded-xl bg-white ring-1 ring-ink-200/80 shadow-card', className)}>{children}</div>;
}

export function CardHeader({ title, sub, right, icon }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-4 py-3">
      <div className="flex items-center gap-2 min-w-0">
        {icon && <span className="text-ink-500">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink-900 truncate">{title}</h3>
          {sub && <p className="text-xs text-ink-500 truncate">{sub}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

export function RiskBadge({ level, score, pulse }: { level: RiskLevel; score?: number; pulse?: boolean }) {
  const st = RISK_STYLE[level];
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', st.chip)}>
      <span className={cx('h-1.5 w-1.5 rounded-full', st.dot, pulse && (level === 'critical' || level === 'high') && 'animate-pulse')} />
      {st.label}{score !== undefined && <span className="font-mono font-medium opacity-80">{score}</span>}
    </span>
  );
}

export function SeverityBadge({ s }: { s: Severity }) {
  return <span className={cx('inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-semibold capitalize ring-1 ring-inset', SEVERITY_STYLE[s])}>{s}</span>;
}

export function Pill({ tone = 'slate', children, className }: { tone?: 'slate' | 'green' | 'red' | 'amber' | 'blue' | 'violet'; children: ReactNode; className?: string }) {
  const t = {
    slate: 'bg-ink-100 text-ink-700', green: 'bg-emerald-50 text-emerald-700', red: 'bg-red-50 text-red-700',
    amber: 'bg-amber-50 text-amber-700', blue: 'bg-brand-50 text-brand-700', violet: 'bg-violet-50 text-violet-700',
  }[tone];
  return <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium', t, className)}>{children}</span>;
}

export function SimTag() {
  return <Pill tone="violet" className="uppercase-none">Simulated</Pill>;
}

export function Counter({ value, className }: { value: number; className?: string }) {
  const mv = useMotionValue(value);
  const rounded = useTransform(mv, (v) => Math.round(v).toString());
  useEffect(() => { const c = animate(mv, value, { duration: 0.8, ease: 'easeOut' }); return c.stop; }, [value, mv]);
  return <motion.span className={className}>{rounded}</motion.span>;
}

export function Modal({ open, onClose, title, children, footer, width = 'max-w-lg' }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-navy-950/50 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div role="dialog" aria-modal="true"
            className={cx('relative w-full rounded-2xl bg-white shadow-2xl ring-1 ring-ink-200 max-h-[90vh] flex flex-col', width)}
            initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.98 }} transition={{ type: 'spring', stiffness: 380, damping: 32 }}>
            <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
              <h2 className="text-base font-semibold text-ink-900">{title}</h2>
              <button onClick={onClose} className="rounded-md p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700" aria-label="Close"><X size={18} /></button>
            </div>
            <div className="overflow-y-auto px-5 py-4 text-sm text-ink-700">{children}</div>
            {footer && <div className="flex justify-end gap-2 border-t border-ink-100 bg-ink-50/60 px-5 py-3 rounded-b-2xl">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Toasts() {
  const { toasts } = useStore();
  const icon = { info: <Info size={18} className="text-brand-600" />, success: <CheckCircle2 size={18} className="text-emerald-600" />, warning: <AlertTriangle size={18} className="text-amber-500" />, danger: <XCircle size={18} className="text-red-600" /> };
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[min(380px,calc(100vw-32px))] flex-col gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div key={t.id} layout initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }}
            className="pointer-events-auto flex gap-3 rounded-xl bg-white p-3.5 shadow-lift ring-1 ring-ink-200">
            {icon[t.tone]}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink-900">{t.title}</p>
              {t.body && <p className="mt-0.5 text-[13px] text-ink-500">{t.body}</p>}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('relative overflow-hidden rounded-md bg-ink-100', className)}><div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" /></div>;
}

export function Empty({ icon, title, body, action }: { icon: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-ink-100 text-ink-400">{icon}</div>
      <p className="text-sm font-semibold text-ink-900">{title}</p>
      {body && <p className="mt-1 max-w-sm text-[13px] text-ink-500">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] font-medium text-ink-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-500">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full rounded-lg border-0 bg-white px-3 py-2 text-[15px] text-ink-900 ring-1 ring-inset ring-ink-200 placeholder:text-ink-400 focus:ring-2 focus:ring-brand-500 outline-none transition';

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-lg bg-ink-100 p-1">
      {items.map((it) => (
        <button key={it.value} onClick={() => onChange(it.value)}
          className={cx('relative flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-medium transition', value === it.value ? 'text-ink-900' : 'text-ink-500 hover:text-ink-800')}>
          {value === it.value && <motion.span layoutId={'tab-' + items.map((i) => i.value).join('')} className="absolute inset-0 rounded-md bg-white shadow-sm ring-1 ring-ink-200" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          <span className="relative">{it.label}</span>
          {it.count !== undefined && <span className="relative rounded bg-ink-200/80 px-1.5 text-[11px] font-semibold text-ink-700">{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

export const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const fmtShort = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const fmtDate = (t: number | string) => new Date(typeof t === 'string' ? t + 'T00:00:00' : t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
export const ago = (t: number, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
};
export const hms = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? `${h}:` : '') + `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
export const initials = (n: string) => n.split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase();
