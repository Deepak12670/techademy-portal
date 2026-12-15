import { motion, useReducedMotion } from 'framer-motion';
import { useId } from 'react';

/**
 * Techademy mark, redrawn as vector from the supplied logo: a small tail, then three
 * linked rings growing in size along a rising chain. Drawn in the logo's own
 * coordinates (viewBox 14 7 33 19) so it stays crisp at any size.
 */
export const ORANGE = '#ec823a';
export const ORANGE_HI = '#ffa45c';

const R1 = { cx: 25.2, cy: 15.6, r: 2.0 };
const R2 = { cx: 32.4, cy: 19.8, r: 2.7 };
const R3 = { cx: 39.4, cy: 13.2, r: 3.5 };
const TAIL = 'M16.2 18.9 L20.6 17.5 L20.3 19.9 Z';
const TAIL_LINK = 'M20.4 18.6 L23.5 16.9';
const LINK1 = 'M27.0 16.5 L30.0 17.9';
const LINK2 = 'M34.7 18.1 L36.6 15.9';
const SW = 1.15;
// tight box around the drawn mark
export const VB = '15.4 8.9 28.4 14.6';
const RATIO = 14.6 / 28.4;

/** Static mark for headers and favicons. */
export function TechademyMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size * RATIO} viewBox={VB} className={className} aria-hidden>
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor={ORANGE} /><stop offset="1" stopColor={ORANGE_HI} /></linearGradient>
      </defs>
      <g stroke={`url(#g${id})`} strokeWidth={SW} fill="none" strokeLinecap="round">
        <path d={TAIL} fill={ORANGE} stroke="none" />
        <path d={TAIL_LINK} /><path d={LINK1} /><path d={LINK2} />
        <circle {...R1} /><circle {...R2} /><circle {...R3} />
      </g>
    </svg>
  );
}

/** App logo: mark on a deep tile + wordmark. */
export function BrandLogo({ dark = false, size = 'md' }: { dark?: boolean; size?: 'sm' | 'md' }) {
  const t = size === 'sm' ? 32 : 38;
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid place-items-center rounded-lg bg-[#0b0d1c] ring-1 ring-white/10" style={{ width: t, height: t }}>
        <TechademyMark size={t - 7} />
      </div>
      <div className="leading-none">
        <div className={`text-[15px] font-bold tracking-tight ${dark ? 'text-white' : 'text-ink-900'}`}>Techademy</div>
        {size === 'md' && <div className={`mt-0.5 text-[11px] ${dark ? 'text-slate-400' : 'text-ink-500'}`}>Assessments & Proctoring</div>}
      </div>
    </div>
  );
}

/**
 * The mark assembling itself: tail, then ring 1 draws, the link reaches ring 2,
 * ring 2 draws, the link reaches ring 3, ring 3 draws, then a light pulse keeps
 * running along the chain. Respects reduced motion.
 */
export function AnimatedMark({ width = 420, delay = 0.2, loop = true }: { width?: number; delay?: number; loop?: boolean }) {
  const reduce = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const d = (n: number) => (reduce ? 0 : delay + n);
  const draw = (at: number, dur = 0.7): object => ({
    initial: { pathLength: reduce ? 1 : 0, opacity: reduce ? 1 : 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: { pathLength: { delay: d(at), duration: reduce ? 0 : dur, ease: [0.65, 0, 0.35, 1] as [number, number, number, number] }, opacity: { delay: d(at), duration: 0.01 } },
  });
  const pop = (at: number): object => ({
    initial: { scale: reduce ? 1 : 0.4, opacity: reduce ? 0.9 : 0 },
    animate: { scale: [null, 1.35, 1], opacity: [null, 1, 0] },
    transition: { delay: d(at), duration: reduce ? 0 : 0.9, ease: 'easeOut' as const },
  });
  const done = 4.1;
  // the pulse follows tail → ring1 → ring2 → ring3
  const chain = `M16.2 18.9 L23.5 16.9 A2 2 0 1 1 27.0 16.5 L30.0 17.9 A2.7 2.7 0 1 0 34.7 18.1 L36.6 15.9 A3.5 3.5 0 1 1 42.9 13.2`;

  return (
    <svg viewBox={VB} style={{ width: '100%', maxWidth: width, height: 'auto' }} role="img" aria-label="Techademy logo forming: three rings connecting one by one" className="overflow-visible">
      <defs>
        <linearGradient id={`s${id}`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor={ORANGE} /><stop offset="1" stopColor={ORANGE_HI} /></linearGradient>
        <filter id={`glow${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.55" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <radialGradient id={`dot${id}`}><stop offset="0" stopColor="#fff" /><stop offset=".4" stopColor={ORANGE_HI} /><stop offset="1" stopColor={ORANGE} stopOpacity="0" /></radialGradient>
      </defs>

      <g filter={`url(#glow${id})`} stroke={`url(#s${id})`} strokeWidth={0.95} fill="none" strokeLinecap="round">
        <motion.path d={TAIL} fill={ORANGE} stroke="none" initial={{ opacity: reduce ? 1 : 0, x: reduce ? 0 : -2 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: d(0), duration: 0.5 }} />
        <motion.path d={TAIL_LINK} {...draw(0.35, 0.35)} />
        {/* ring 1 */}
        <motion.circle {...R1} transform={`rotate(150 ${R1.cx} ${R1.cy})`} {...draw(0.7, 0.75)} />
        <motion.circle cx={R1.cx} cy={R1.cy} r={R1.r} strokeWidth={0.4} style={{ transformOrigin: `${R1.cx}px ${R1.cy}px` }} {...pop(1.4)} />
        <motion.path d={LINK1} {...draw(1.5, 0.4)} />
        {/* ring 2 */}
        <motion.circle {...R2} transform={`rotate(200 ${R2.cx} ${R2.cy})`} {...draw(1.9, 0.8)} />
        <motion.circle cx={R2.cx} cy={R2.cy} r={R2.r} strokeWidth={0.4} style={{ transformOrigin: `${R2.cx}px ${R2.cy}px` }} {...pop(2.65)} />
        <motion.path d={LINK2} {...draw(2.75, 0.4)} />
        {/* ring 3 */}
        <motion.circle {...R3} transform={`rotate(130 ${R3.cx} ${R3.cy})`} {...draw(3.15, 0.9)} />
        <motion.circle cx={R3.cx} cy={R3.cy} r={R3.r} strokeWidth={0.4} style={{ transformOrigin: `${R3.cx}px ${R3.cy}px` }} {...pop(done)} />
      </g>

      {/* travelling light once formed */}
      {loop && !reduce && (
        <motion.circle r="0.75" fill={`url(#dot${id})`} initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }}
          transition={{ delay: done + 0.6, duration: 3.2, repeat: Infinity, repeatDelay: 1.6, times: [0, 0.08, 0.9, 1] }}>
          <animateMotion dur="4.8s" begin={`${done + 0.6 + delay}s`} repeatCount="indefinite" path={chain} keyPoints="0;1;1" keyTimes="0;0.667;1" calcMode="linear" />
        </motion.circle>
      )}
    </svg>
  );
}
