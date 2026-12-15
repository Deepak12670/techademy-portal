import { motion, useReducedMotion } from 'framer-motion';
import { useId } from 'react';

/**
 * Techademy mark, redrawn as vector from the supplied logo: a thin tail, then four
 * rings of growing size and weight linked in an up-down zig-zag. Coordinates are
 * the logo's own pixels (200 px artboard), cropped by VB, so it stays crisp at any size.
 */
export const ORANGE = '#ff7a12';
export const ORANGE_HI = '#ffb13d';
export const GOLD = '#ffd98a';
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

/** Timeline: ring i's spell circle starts at STEP_AT[i]; the ring closes at RING_DONE[i]. */
const STEP_AT = [0.6, 2.7, 4.8, 6.9];
export const RING_DONE = STEP_AT.map((t) => t + 1.9);

type Ease = [number, number, number, number];
const EASE: Ease = [0.65, 0, 0.35, 1];

/** Small deterministic random so sparks are the same every render. */
function rand(seed: number) {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

/** Path for a regular polygon of n sides, radius R, centred on 0,0. */
function poly(n: number, R: number, rot = 0) {
  return Array.from({ length: n }, (_, k) => {
    const a = rot + (k / n) * Math.PI * 2;
    return `${k ? 'L' : 'M'}${(R * Math.cos(a)).toFixed(2)} ${(R * Math.sin(a)).toFixed(2)}`;
  }).join(' ') + 'Z';
}

/**
 * A rotating "spell circle" that conjures one ring: concentric rune bands and
 * inscribed squares spin up around the ring's centre, sparks swirl in, then it
 * settles into a faint, slowly turning halo.
 */
function SpellCircle({ r, at, d, reduce, idx }: { r: number; at: number; d: (n: number) => number; reduce: boolean | null; idx: number }) {
  const R = r * 1.55 + 5;
  const dir = idx % 2 ? -1 : 1;
  const draw = (delay: number, dur: number): object => ({
    initial: { pathLength: reduce ? 1 : 0 },
    animate: { pathLength: 1 },
    transition: { delay: d(at + delay), duration: reduce ? 0 : dur, ease: EASE },
  });
  const spin = (sec: number, sense: number) =>
    reduce ? null : <animateTransform attributeName="transform" type="rotate" from="0" to={`${360 * sense}`} dur={`${sec}s`} repeatCount="indefinite" />;
  const sparks = reduce ? [] : Array.from({ length: 14 }, (_, k) => {
    const a = rand(idx * 31 + k) * Math.PI * 2;
    const from = R * (1.5 + rand(k * 7 + idx) * 0.8);
    return { a, from, delay: rand(k * 13 + idx * 3) * 0.9, size: 0.25 + rand(k + idx * 11) * 0.35 };
  });

  return (
    <motion.g
      initial={{ opacity: reduce ? 0.35 : 0 }}
      animate={reduce ? { opacity: 0.35 } : { opacity: [0, 1, 1, 0.32] }}
      transition={{ delay: d(at), duration: 3.2, times: [0, 0.12, 0.6, 1] }}
      stroke={GOLD} fill="none"
    >
      <g>
        {spin(28, dir)}
        <motion.circle r={R} strokeWidth={0.32} {...draw(0, 1.1)} />
        <motion.circle r={R - 1.3} strokeWidth={0.9} strokeDasharray="0.35 0.9" {...draw(0.15, 1.1)} />
        <motion.path d={poly(4, R - 2.1)} strokeWidth={0.3} {...draw(0.35, 1)} />
        <motion.path d={poly(4, R - 2.1, Math.PI / 4)} strokeWidth={0.3} {...draw(0.45, 1)} />
      </g>
      <g>
        {spin(18, -dir)}
        <motion.circle r={(R - 2.1) * 0.72} strokeWidth={0.28} strokeDasharray="2 0.8 0.4 0.8" {...draw(0.3, 1.1)} />
        <motion.path d={poly(3, (R - 2.1) * 0.72, -Math.PI / 2)} strokeWidth={0.25} {...draw(0.55, 0.9)} />
        <motion.path d={poly(3, (R - 2.1) * 0.72, Math.PI / 2)} strokeWidth={0.25} {...draw(0.65, 0.9)} />
      </g>
      {sparks.map((s, k) => (
        <motion.circle key={k} r={s.size} fill="#fff6dc" stroke="none"
          initial={{ x: Math.cos(s.a) * s.from, y: Math.sin(s.a) * s.from, opacity: 0 }}
          animate={{ x: Math.cos(s.a + 1.6 * dir) * r, y: Math.sin(s.a + 1.6 * dir) * r, opacity: [0, 1, 0] }}
          transition={{ delay: d(at + s.delay), duration: 1.2, ease: 'easeIn' }} />
      ))}
    </motion.g>
  );
}

/** Sparks thrown outward the moment a ring closes. */
function Burst({ r, at, d, idx }: { r: number; at: number; d: (n: number) => number; idx: number }) {
  return (
    <g>
      {Array.from({ length: 16 }, (_, k) => {
        const a = (k / 16) * Math.PI * 2 + rand(k + idx * 5) * 0.3;
        const far = r + 3 + rand(k * 3 + idx) * (r + 6);
        return (
          <motion.circle key={k} r={0.3 + rand(k * 17 + idx) * 0.35} fill="#fff1c9"
            initial={{ x: Math.cos(a) * r, y: Math.sin(a) * r, opacity: 0 }}
            animate={{ x: Math.cos(a) * far, y: Math.sin(a) * far, opacity: [0, 1, 0] }}
            transition={{ delay: d(at), duration: 0.9 + rand(k * 29) * 0.5, ease: 'easeOut' }} />
        );
      })}
    </g>
  );
}

/**
 * The mark being conjured, one ring at a time: a spell circle of rotating rune
 * bands opens where each ring will be, sparks swirl in, the ring burns itself
 * into place, bursts, and the next link reaches out. The halos keep turning and
 * a light travels the chain. Respects reduced motion.
 */
export function AnimatedMark({ width = 420, delay = 0.2, loop = true }: { width?: number; delay?: number; loop?: boolean }) {
  const reduce = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const d = (n: number) => (reduce ? 0 : delay + n);
  const draw = (at: number, dur: number): object => ({
    initial: { pathLength: reduce ? 1 : 0, opacity: reduce ? 1 : 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: { pathLength: { delay: d(at), duration: reduce ? 0 : dur, ease: EASE }, opacity: { delay: d(at), duration: 0.01 } },
  });
  const flash = (at: number): object => ({
    initial: { scale: 1, opacity: 0 },
    animate: reduce ? { opacity: 0 } : { scale: [1, 1, 1.7], opacity: [0, 1, 0] },
    transition: { delay: d(at), duration: 1.1, times: [0, 0.04, 1], ease: 'easeOut' as const },
  });
  const done = RING_DONE[3];

  return (
    <svg viewBox={VB} style={{ width: '100%', maxWidth: width, height: 'auto' }} role="img" aria-label="Techademy logo being conjured: four rings form one by one inside rotating spell circles" className="overflow-visible">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor={ORANGE} /><stop offset=".6" stopColor={ORANGE_HI} /><stop offset="1" stopColor={GOLD} /></linearGradient>
        <filter id={`glow${id}`} x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="2.6" result="wide" />
          <feGaussianBlur in="SourceGraphic" stdDeviation="0.8" result="near" />
          <feMerge><feMergeNode in="wide" /><feMergeNode in="near" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <filter id={`soft${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.5" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <radialGradient id={`dot${id}`}><stop offset="0" stopColor="#fff" /><stop offset=".45" stopColor={GOLD} /><stop offset="1" stopColor={ORANGE} stopOpacity="0" /></radialGradient>
      </defs>

      {/* spell circles behind the rings */}
      <g filter={`url(#soft${id})`}>
        {RINGS.map((r, i) => (
          <g key={r.cx} transform={`translate(${r.cx} ${r.cy})`}>
            <SpellCircle r={r.r} at={STEP_AT[i]} d={d} reduce={reduce} idx={i} />
          </g>
        ))}
      </g>

      <g filter={`url(#glow${id})`} stroke={`url(#g${id})`} fill="none" strokeLinecap="round">
        <motion.path d={TAIL} strokeWidth={1.3} {...draw(0.1, 0.6)} />
        {RINGS.map((r, i) => (
          <g key={r.cx}>
            {i > 0 && <motion.path d={LINKS[i - 1]} strokeWidth={LINK_SW} {...draw(STEP_AT[i] + 0.2, 0.6)} />}
            <motion.circle cx={r.cx} cy={r.cy} r={r.r} strokeWidth={r.sw} transform={`rotate(${[160, 150, 205, 140][i]} ${r.cx} ${r.cy})`} {...draw(STEP_AT[i] + 0.6, 1.3)} />
            {/* white-hot core along the ring */}
            <motion.circle cx={r.cx} cy={r.cy} r={r.r} strokeWidth={Math.max(0.35, r.sw * 0.28)} stroke="#fff4d6" strokeOpacity={0.85} transform={`rotate(${[160, 150, 205, 140][i]} ${r.cx} ${r.cy})`} {...draw(STEP_AT[i] + 0.6, 1.3)} />
            <motion.circle cx={r.cx} cy={r.cy} r={r.r + r.sw / 2} strokeWidth={0.7} stroke={GOLD} style={{ transformOrigin: `${r.cx}px ${r.cy}px` }} {...flash(RING_DONE[i])} />
          </g>
        ))}
      </g>

      {!reduce && RINGS.map((r, i) => (
        <g key={r.cx} transform={`translate(${r.cx} ${r.cy})`}><Burst r={r.r} at={RING_DONE[i]} d={d} idx={i} /></g>
      ))}

      {loop && !reduce && (
        <motion.circle r="2.1" fill={`url(#dot${id})`} initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }}
          transition={{ delay: done + 0.8, duration: 3.2, repeat: Infinity, repeatDelay: 1.6, times: [0, 0.08, 0.9, 1] }}>
          <animateMotion dur="4.8s" begin={`${done + 0.8 + delay}s`} repeatCount="indefinite" path={CHAIN} keyPoints="0;1;1" keyTimes="0;0.667;1" calcMode="linear" />
        </motion.circle>
      )}
    </svg>
  );
}
