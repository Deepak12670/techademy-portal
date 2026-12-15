import { motion, useReducedMotion } from 'framer-motion';
import { useId } from 'react';

/**
 * Techademy mark, redrawn as vector from the supplied logo: a thin tail, then four
 * rings of growing size and weight linked in an up-down zig-zag. Coordinates are
 * the logo's own pixels (200 px artboard), cropped by VB, so it stays crisp at any size.
 */
export const ORANGE = '#f5761a';
export const ORANGE_HI = '#ff9a4a';
export const INK = '#0a061f'; // the logo's deep navy-violet ground

export const RINGS = [
  { cx: 67.5, cy: 91.6, r: 3.4, sw: 1.6 },
  { cx: 82.6, cy: 81.9, r: 7.0, sw: 3.0 },
  { cx: 105.6, cy: 93.6, r: 9.1, sw: 4.6 },
  { cx: 128.6, cy: 74.6, r: 11.4, sw: 6.2 },
];
const TAIL = 'M56.4 88.2 L63.4 90.2';
const LINKS = ['M70.6 89.6 L75.9 86.4', 'M89.6 85.3 L96.0 87.7', 'M113.4 87.2 L118.2 82.5'];
const LINK_SW = 1.9;
export const VB = '53 57.5 94 49';
const RATIO = 49 / 94;
const CHAIN = `M56.4 88.2 L${RINGS.map((r) => `${r.cx} ${r.cy}`).join(' L')}`;

function Defs({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor={ORANGE} /><stop offset="1" stopColor={ORANGE_HI} /></linearGradient>
    </defs>
  );
}

/** Static mark for headers, tiles and favicons. */
export function TechademyMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size * RATIO} viewBox={VB} className={className} aria-hidden>
      <Defs id={id} />
      <g stroke={`url(#g${id})`} fill="none" strokeLinecap="round">
        <path d={TAIL} strokeWidth={1.3} />
        {LINKS.map((d) => <path key={d} d={d} strokeWidth={LINK_SW} />)}
        {RINGS.map((r) => <circle key={r.cx} cx={r.cx} cy={r.cy} r={r.r} strokeWidth={r.sw} />)}
      </g>
    </svg>
  );
}

/** The two-weight wordmark from the logo: TECH bold, ADEMY regular. */
export function Wordmark({ className = '', light = true }: { className?: string; light?: boolean }) {
  return (
    <span className={`font-brand uppercase tracking-[0.02em] ${light ? 'text-white' : 'text-ink-900'} ${className}`}>
      <span className="font-bold">Tech</span><span className="font-normal">ademy</span>
    </span>
  );
}

/** App logo: mark on the logo's dark tile + wordmark. */
export function BrandLogo({ dark = false, size = 'md' }: { dark?: boolean; size?: 'sm' | 'md' }) {
  const t = size === 'sm' ? 32 : 38;
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid shrink-0 place-items-center rounded-lg ring-1 ring-white/10" style={{ width: t, height: t, background: INK }}>
        <TechademyMark size={t - 6} />
      </div>
      <div className="leading-none">
        <Wordmark light={dark} className="text-[15.5px]" />
        {size === 'md' && <div className={`mt-1 text-[11px] ${dark ? 'text-slate-400' : 'text-ink-500'}`}>Assessments & Proctoring</div>}
      </div>
    </div>
  );
}

/** When each ring finishes drawing (seconds after `delay`), for captions placed around the mark. */
export const RING_DONE = [1.05, 1.95, 2.95, 4.15];

/**
 * The mark assembling itself: the tail draws in, ring 1 draws, a link reaches ring 2,
 * ring 2 draws, and so on to the large ring 4. Each ring flashes as it closes, then a
 * light keeps travelling along the chain. Respects reduced motion.
 */
export function AnimatedMark({ width = 420, delay = 0.2, loop = true }: { width?: number; delay?: number; loop?: boolean }) {
  const reduce = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const d = (n: number) => (reduce ? 0 : delay + n);
  const draw = (at: number, dur: number): object => ({
    initial: { pathLength: reduce ? 1 : 0, opacity: reduce ? 1 : 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: { pathLength: { delay: d(at), duration: reduce ? 0 : dur, ease: [0.65, 0, 0.35, 1] as [number, number, number, number] }, opacity: { delay: d(at), duration: 0.01 } },
  });
  const flash = (at: number): object => ({
    initial: { scale: 1, opacity: 0 },
    animate: reduce ? { opacity: 0 } : { scale: [1, 1.45], opacity: [0.9, 0] },
    transition: { delay: d(at), duration: 0.9, ease: 'easeOut' as const },
  });
  // ring i starts after the link that reaches it
  const ringAt = [0.35, 1.2, 2.1, 3.15];
  const ringDur = [0.7, 0.75, 0.85, 1.0];
  const linkAt = [1.0, 1.9, 2.9];
  const done = RING_DONE[3];

  return (
    <svg viewBox={VB} style={{ width: '100%', maxWidth: width, height: 'auto' }} role="img" aria-label="Techademy logo forming: four rings connecting one by one" className="overflow-visible">
      <Defs id={id} />
      <defs>
        <filter id={`glow${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <radialGradient id={`dot${id}`}><stop offset="0" stopColor="#fff" /><stop offset=".45" stopColor={ORANGE_HI} /><stop offset="1" stopColor={ORANGE} stopOpacity="0" /></radialGradient>
      </defs>

      <g filter={`url(#glow${id})`} stroke={`url(#g${id})`} fill="none" strokeLinecap="round">
        <motion.path d={TAIL} strokeWidth={1.3} {...draw(0, 0.4)} />
        {RINGS.map((r, i) => (
          <g key={r.cx}>
            {i > 0 && <motion.path d={LINKS[i - 1]} strokeWidth={LINK_SW} {...draw(linkAt[i - 1], 0.3)} />}
            <motion.circle cx={r.cx} cy={r.cy} r={r.r} strokeWidth={r.sw} transform={`rotate(${[160, 150, 205, 140][i]} ${r.cx} ${r.cy})`} {...draw(ringAt[i], ringDur[i])} />
            <motion.circle cx={r.cx} cy={r.cy} r={r.r + r.sw / 2} strokeWidth={0.6} style={{ transformOrigin: `${r.cx}px ${r.cy}px` }} {...flash(ringAt[i] + ringDur[i])} />
          </g>
        ))}
      </g>

      {loop && !reduce && (
        <motion.circle r="1.9" fill={`url(#dot${id})`} initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }}
          transition={{ delay: done + 0.5, duration: 3.2, repeat: Infinity, repeatDelay: 1.6, times: [0, 0.08, 0.9, 1] }}>
          <animateMotion dur="4.8s" begin={`${done + 0.5 + delay}s`} repeatCount="indefinite" path={CHAIN} keyPoints="0;1;1" keyTimes="0;0.667;1" calcMode="linear" />
        </motion.circle>
      )}
    </svg>
  );
}
