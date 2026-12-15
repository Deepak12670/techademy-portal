import { motion, useReducedMotion } from 'framer-motion';
import { useId } from 'react';

/**
 * Techademy mark, redrawn as vector from the supplied logo: a thin tail, then four
 * rings of growing size and weight linked in an up-down zig-zag. Coordinates are
 * the logo's own pixels (200 px artboard), cropped by VB, so it stays crisp at any size.
 */
export const ORANGE = '#ff7a12';
export const ORANGE_HI = '#ffb13d';

export const PINK = '#ff3d9a';
export const PINK_HI = '#ff8fd0';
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

/** Timeline: ring i starts (its link reaches out) at STEP_AT[i]; the ring closes at RING_DONE[i]. */
const STEP_AT = [0.5, 2.0, 3.5, 5.0];
const DRAW = 1.15;
export const RING_DONE = STEP_AT.map((t) => t + 0.35 + DRAW);
/** Where each ring starts drawing (degrees), so it grows out of its incoming link. */
const START_DEG = [160, 150, 205, 140];

type Ease = [number, number, number, number];
const EASE: Ease = [0.65, 0, 0.35, 1];

/** Small deterministic random so sparks are the same every render. */
function rand(seed: number) {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

/** Sparks thrown outward the moment a ring closes. */
function Burst({ r, at, d, idx }: { r: number; at: number; d: (n: number) => number; idx: number }) {
  return (
    <g>
      {Array.from({ length: 14 }, (_, k) => {
        const a = (k / 14) * Math.PI * 2 + rand(k + idx * 5) * 0.3;
        const far = r + 2.5 + rand(k * 3 + idx) * (r * 0.8 + 4);
        return (
          <motion.circle key={k} r={0.28 + rand(k * 17 + idx) * 0.3} fill={k % 3 ? ORANGE_HI : ORANGE}
            initial={{ x: Math.cos(a) * r, y: Math.sin(a) * r, opacity: 0 }}
            animate={{ x: Math.cos(a) * far, y: Math.sin(a) * far, opacity: [0, 1, 0] }}
            transition={{ delay: d(at), duration: 0.8 + rand(k * 29) * 0.5, ease: 'easeOut' }} />
        );
      })}
    </g>
  );
}

/**
 * The mark assembling, one ring at a time: a link reaches out with a spark,
 * the ring draws itself behind a glowing head, pops and throws sparks, then
 * the next one follows. Once complete, highlights orbit each ring, the rings
 * breathe in a wave and a light travels the chain. Respects reduced motion.
 */
export function AnimatedMark({ width = 420, delay = 0.2, loop = true }: { width?: number; delay?: number; loop?: boolean }) {
  const reduce = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const d = (n: number) => (reduce ? 0 : delay + n);
  const draw = (at: number, dur: number, ease: Ease | 'linear' = EASE): object => ({
    initial: { pathLength: reduce ? 1 : 0, opacity: reduce ? 1 : 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: { pathLength: { delay: d(at), duration: reduce ? 0 : dur, ease }, opacity: { delay: d(at), duration: 0.01 } },
  });
  const done = RING_DONE[3];
  const parse = (p: string) => p.match(/[\d.]+/g)!.map(Number);

  return (
    <svg viewBox={VB} style={{ width: '100%', maxWidth: width, height: 'auto' }} role="img" aria-label="Techademy logo forming: four rings draw and link one by one" className="overflow-visible">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor={ORANGE} /><stop offset="1" stopColor={ORANGE_HI} /></linearGradient>
        <filter id={`glow${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.1" result="b" />
          <feComponentTransfer in="b" result="bf"><feFuncA type="linear" slope="0.55" /></feComponentTransfer>
          <feMerge><feMergeNode in="bf" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <radialGradient id={`dot${id}`}><stop offset="0" stopColor="#ffe2bf" /><stop offset=".4" stopColor={ORANGE_HI} /><stop offset="1" stopColor={ORANGE} stopOpacity="0" /></radialGradient>
      </defs>

      <g filter={`url(#glow${id})`} stroke={`url(#g${id})`} fill="none" strokeLinecap="round">
        <motion.path d={TAIL} strokeWidth={1.3} {...draw(0.1, 0.5)} />
        {RINGS.map((r, i) => {
          const at = STEP_AT[i];
          const ringAt = at + 0.35;
          const link = i > 0 ? parse(LINKS[i - 1]) : null;
          const a0 = (START_DEG[i] * Math.PI) / 180;
          const pts = Array.from({ length: 25 }, (_, k) => a0 + (k / 24) * Math.PI * 2);
          return (
            <g key={r.cx}>
              {link && <motion.path d={LINKS[i - 1]} strokeWidth={LINK_SW} {...draw(at, 0.4)} />}
              {/* spark running along the link */}
              {link && !reduce && (
                <motion.circle r={1.1} fill={`url(#dot${id})`} stroke="none"
                  initial={{ cx: link[0], cy: link[1], opacity: 0 }}
                  animate={{ cx: link[2], cy: link[3], opacity: [0, 1, 1, 0] }}
                  transition={{ delay: d(at), duration: 0.45, ease: 'easeInOut' }} />
              )}
              {/* ring: draws, pops, then breathes in a wave with the others */}
              <motion.g style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                initial={{ scale: 1 }}
                animate={reduce ? { scale: 1 } : { scale: [1, 1.14, 0.97, 1] }}
                transition={{ delay: d(RING_DONE[i]), duration: 0.6, ease: 'easeOut' }}>
                <motion.g style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                  animate={reduce || !loop ? undefined : { scale: [1, 1.06, 1] }}
                  transition={{ delay: d(done + 1.2 + i * 0.25), duration: 1.4, repeat: Infinity, repeatDelay: 2.6, ease: 'easeInOut' }}>
                  <motion.circle cx={r.cx} cy={r.cy} r={r.r} strokeWidth={r.sw} transform={`rotate(${START_DEG[i]} ${r.cx} ${r.cy})`} {...draw(ringAt, DRAW, 'linear')} />
                </motion.g>
              </motion.g>
              {/* glowing head leading the stroke as the ring draws */}
              {!reduce && (
                <motion.circle r={r.sw * 0.55 + 0.6} fill={`url(#dot${id})`} stroke="none"
                  initial={{ cx: r.cx + Math.cos(a0) * r.r, cy: r.cy + Math.sin(a0) * r.r, opacity: 0 }}
                  animate={{ cx: pts.map((a) => r.cx + Math.cos(a) * r.r), cy: pts.map((a) => r.cy + Math.sin(a) * r.r), opacity: [0, 1, 1, 0] }}
                  transition={{ delay: d(ringAt), duration: DRAW, ease: 'linear', opacity: { delay: d(ringAt), duration: DRAW + 0.15, times: [0, 0.05, 0.85, 1] } }} />
              )}
              {/* highlight orbiting the finished ring */}
              {loop && !reduce && (
                <motion.circle cx={r.cx} cy={r.cy} r={r.r} strokeWidth={r.sw * 0.55} stroke="#ffd2a0" strokeOpacity={0.85}
                  pathLength={100} strokeDasharray="9 91"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: d(RING_DONE[i] + 0.4), duration: 0.8 }}>
                  <animateTransform attributeName="transform" type="rotate" from={`${START_DEG[i]} ${r.cx} ${r.cy}`} to={`${START_DEG[i] + (i % 2 ? -360 : 360)} ${r.cx} ${r.cy}`} dur={`${3.2 + i * 0.7}s`} repeatCount="indefinite" />
                </motion.circle>
              )}
            </g>
          );
        })}
      </g>

      {!reduce && RINGS.map((r, i) => (
        <g key={r.cx} transform={`translate(${r.cx} ${r.cy})`}><Burst r={r.r + r.sw / 2} at={RING_DONE[i]} d={d} idx={i} /></g>
      ))}

      {loop && !reduce && (
        <motion.circle r="1.8" fill={`url(#dot${id})`} initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }}
          transition={{ delay: d(done + 0.8), duration: 3.2, repeat: Infinity, repeatDelay: 1.6, times: [0, 0.08, 0.9, 1] }}>
          <animateMotion dur="4.8s" begin={`${done + 0.8 + delay}s`} repeatCount="indefinite" path={CHAIN} keyPoints="0;1;1" keyTimes="0;0.667;1" calcMode="linear" />
        </motion.circle>
      )}
    </svg>
  );
}
