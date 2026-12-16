import { BACKEND_MODE } from '../lib/backend';
import { BrandLogo } from './Brand';
import { actions } from '../lib/store';
import type { ReactNode } from 'react';
import { memo } from 'react';
import type { SnapshotSpec } from '../lib/types';

/**
 * Illustrated stand-in for a webcam frame. Used in Demo mode for simulated
 * candidates (they have no real camera). Never presented as real footage:
 * callers show a "Simulated" label next to it.
 */
function Person({ hue, x = 0, scale = 1, turn = 0, talking = false, shade = 0 }: { hue: number; x?: number; scale?: number; turn?: number; talking?: boolean; shade?: number }) {
  const skin = `hsl(${(hue * 7) % 40 + 18} ${35 + (hue % 25)}% ${38 + (hue % 30) - shade}%)`;
  const hair = `hsl(${(hue * 3) % 40 + 10} 30% ${12 + (hue % 18)}%)`;
  const shirt = `hsl(${hue} 35% ${40 - shade}%)`;
  return (
    <g transform={`translate(${160 + x} 0) scale(${scale})`} className="cc-breathe">
      <path d="M-78 240 C-74 178 -40 160 0 160 C40 160 74 178 78 240 Z" fill={shirt} />
      <rect x="-15" y="128" width="30" height="40" rx="10" fill={skin} />
      <g transform={`translate(${turn * 14} 0)`}>
        <ellipse cx="0" cy="98" rx="38" ry="46" fill={skin} />
        <path d={`M-40 92 C-42 50 -12 40 2 42 C30 42 44 62 40 92 C34 70 ${turn > 0 ? 20 : 8} 62 -4 64 C-22 64 -34 72 -40 92 Z`} fill={hair} />
        {turn === 0 ? (
          <>
            <ellipse cx="-13" cy="98" rx="3.4" ry="3.8" fill="#1e1b19" />
            <ellipse cx="13" cy="98" rx="3.4" ry="3.8" fill="#1e1b19" />
            <path d="M-17 88 q4 -3 8 0 M9 88 q4 -3 8 0" stroke={hair} strokeWidth="2.5" fill="none" strokeLinecap="round" />
            {talking ? <ellipse cx="0" cy="122" rx="7" ry="5" fill="#5b2a25" className="cc-talk" /> : <path d="M-8 121 q8 5 16 0" stroke="#6b3b33" strokeWidth="2.5" fill="none" strokeLinecap="round" />}
          </>
        ) : (
          <>
            <ellipse cx={turn * 22} cy="98" rx="3.2" ry="3.6" fill="#1e1b19" />
            <path d={`M${turn * 22 - 4} 122 q4 2 8 0`} stroke="#6b3b33" strokeWidth="2.5" fill="none" />
            <ellipse cx={turn * -34} cy="100" rx="7" ry="11" fill={skin} />
          </>
        )}
      </g>
    </g>
  );
}

function Room({ hue, dark }: { hue: number; dark?: boolean }) {
  const wall = `hsl(${(hue + 180) % 360} 12% ${dark ? 10 : 82}%)`;
  return (
    <>
      <rect width="320" height="240" fill={wall} />
      <rect x={20 + (hue % 60)} y="26" width="70" height="52" rx="3" fill={`hsl(${(hue + 120) % 360} 18% ${dark ? 14 : 70}%)`} opacity=".8" />
      <rect x="236" y="0" width="84" height="150" fill={`hsl(${(hue + 200) % 360} 10% ${dark ? 8 : 74}%)`} />
      <rect x="250" y="40" width="4" height="30" rx="2" fill={`hsl(0 0% ${dark ? 20 : 60}%)`} />
      <rect y="196" width="320" height="44" fill={`hsl(30 20% ${dark ? 8 : 62}%)`} />
    </>
  );
}

export const SimFeed = memo(function SimFeed({ snap, className, label = true }: { snap: SnapshotSpec; className?: string; label?: boolean }) {
  if (snap.dataUrl) return <img src={snap.dataUrl} alt="Webcam snapshot" className={className + ' object-cover'} />;
  const { scene, hue } = snap;
  // On the real portal nothing is ever illustrated: without a stored snapshot, say so plainly.
  if (BACKEND_MODE === 'supabase') {
    return (
      <svg viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label="No snapshot">
        <rect width="320" height="240" fill="#0b1020" />
        <text x="160" y="126" textAnchor="middle" fill="#64748b" fontSize="14" fontFamily="Inter, sans-serif">{scene === 'dark' ? 'No video signal' : 'No snapshot yet'}</text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label={`Simulated webcam view: ${scene}`}>
      <Room hue={hue} dark={scene === 'dark'} />
      {scene === 'normal' && <Person hue={hue} />}
      {scene === 'talking' && <Person hue={hue} talking />}
      {scene === 'away' && <Person hue={hue} turn={1} />}
      {scene === 'screen' && <Person hue={hue} turn={-1} />}
      {scene === 'two' && (<><Person hue={(hue + 140) % 360} x={92} scale={0.78} shade={6} /><Person hue={hue} x={-20} /></>)}
      {scene === 'empty' && (
        <g>
          <rect x="110" y="120" width="100" height="80" rx="14" fill={`hsl(${hue} 10% 30%)`} />
          <rect x="100" y="180" width="120" height="22" rx="8" fill={`hsl(${hue} 10% 25%)`} />
        </g>
      )}
      {scene === 'dark' && (
        <g>
          <rect width="320" height="240" fill="#05070c" opacity=".88" />
          <text x="160" y="126" textAnchor="middle" fill="#64748b" fontSize="13" fontFamily="Inter, sans-serif">No video signal</text>
        </g>
      )}
      <rect width="320" height="240" fill="url(#cc-vignette)" />
      <defs>
        <radialGradient id="cc-vignette" cx="50%" cy="45%" r="75%">
          <stop offset="60%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity=".35" />
        </radialGradient>
      </defs>
      {label && <text x="10" y="232" fill="#fff" opacity=".75" fontSize="10" fontFamily="Inter, sans-serif">SIMULATED FEED</text>}
    </svg>
  );
});

/** App logo: the Techademy ring mark + wordmark (see Brand.tsx). */
export function Logo({ dark = false, size = 'md' }: { dark?: boolean; size?: 'sm' | 'md' }) {
  return <HomeLink><BrandLogo dark={dark} size={size} /></HomeLink>;
}

/** Wraps the logo so a click goes to the Techademy homepage. */
export function HomeLink({ children }: { children: ReactNode }) {
  return (
    <a href="#home" onClick={(e) => { e.preventDefault(); actions.navigate({ name: 'home' }); }} aria-label="Techademy home" title="Techademy home"
      className="rounded-lg transition hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-orange-500">
      {children}
    </a>
  );
}
