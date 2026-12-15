import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Eye, GraduationCap, ScanFace, ShieldCheck, Users } from 'lucide-react';
import { actions } from '../lib/store';
import { AnimatedMark, BrandLogo, ORANGE, RING_DONE, Wordmark } from '../components/Brand';
import { BACKEND_MODE } from '../lib/backend';

// Caption under/over each ring, as % of the mark's box (VB in Brand.tsx); each appears as its ring closes.
const RING_LABELS = [
  { label: 'Learn', x: 15.4, y: 82 },
  { label: 'Practise', x: 31.5, y: 23.5 },
  { label: 'Assess', x: 56, y: 100 },
  { label: 'Certify', x: 80.4, y: -3 },
].map((l, i) => ({ ...l, at: RING_DONE[i] + 0.2 }));

const FEATURES = [
  { icon: <GraduationCap size={20} />, title: 'Distraction-free exams', body: 'Timed papers with a question palette, mark-for-review and auto-save. The face cam stays on screen and the keyboard stays locked.' },
  { icon: <Eye size={20} />, title: 'One room, fifty candidates', body: 'A live grid of near-live snapshots, risk levels and instant alerts, with messages and announcements built in.' },
  { icon: <ScanFace size={20} />, title: 'Evidence before verdicts', body: 'Flagged attempts arrive with a timeline and snapshots. A proctor reviews them and makes every decision.' },
];

export default function Landing() {
  const reduce = useReducedMotion();
  const after = reduce ? 0 : RING_DONE[2] + 0.4;
  const go = () => actions.navigate({ name: 'login' });

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#07051a] text-white">
      {/* atmosphere: dotted field + warm glow where the rings form */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:radial-gradient(rgba(255,255,255,.14)_1px,transparent_1px)] [background-size:28px_28px] [mask-image:radial-gradient(ellipse_at_50%_35%,black,transparent_70%)]" />
      {/* the logo's violet haze, bottom right */}
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-[720px] w-[720px] rounded-full blur-3xl" style={{ background: 'radial-gradient(circle, #3b168a55, transparent 65%)' }} />
      <div className="pointer-events-none absolute left-1/2 top-[300px] h-[680px] w-[680px] -translate-x-1/2 -translate-y-1/2">
        <motion.div className="h-full w-full rounded-full blur-3xl" style={{ background: `radial-gradient(circle, ${ORANGE}55, #ff3d9a24 42%, transparent 66%)` }}
          initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: [0, 0.35, 0.7, 1], scale: [0.5, 0.7, 0.85, 1] }} transition={{ duration: reduce ? 0 : RING_DONE[3], ease: 'easeOut' }} />
      </div>

      {BACKEND_MODE === 'demo' && <div className="relative z-10 bg-white/[0.04] px-4 py-1.5 text-center text-[12px] text-slate-400">Demo mode · sample data in this browser</div>}

      <header className="relative z-10 mx-auto flex max-w-6xl items-center px-5 py-5">
        <BrandLogo dark size="sm" />
        <nav className="ml-10 hidden gap-7 text-[14px] text-slate-400 md:flex">
          <a href="#platform" className="hover:text-white">Platform</a>
          <a href="#integrity" className="hover:text-white">Integrity</a>
        </nav>
        <button onClick={go} className="ml-auto rounded-lg px-4 py-2 text-[14px] font-medium text-white ring-1 ring-white/15 transition hover:bg-white/10">Sign in</button>
      </header>

      <main className="relative z-10">
        {/* hero: the mark assembles, ring by ring */}
        <section className="mx-auto flex max-w-6xl flex-col items-center px-5 pb-16 pt-6 text-center sm:pt-10">
          <div className="relative mt-6 w-[min(540px,82vw)]">
            <AnimatedMark width={540} />
            {RING_LABELS.map((r) => (
              <motion.span key={r.label} className="absolute -translate-x-1/2 rounded-full bg-[#07051a]/80 px-2 py-0.5 text-[11px] font-semibold tracking-[0.2em] text-[#ffd59a] ring-1 ring-[#ff5fae]/40 backdrop-blur-sm sm:text-[13px]"
                style={{ left: `${r.x}%`, top: `${r.y}%`, textShadow: '0 0 10px rgba(255,140,40,.6)' }}
                initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reduce ? 0 : r.at + 0.2, duration: 0.5 }}>
                {r.label.toUpperCase()}
              </motion.span>
            ))}
          </div>

          <motion.h1 className="mt-16 text-[44px] leading-[1.02] sm:text-[72px]"
            initial={{ opacity: 0, y: 14, filter: 'blur(8px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ delay: after, duration: 0.8 }}>
            <Wordmark />
          </motion.h1>
          <motion.p className="mt-4 max-w-xl text-[17px] leading-relaxed text-slate-400"
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: after + 0.3, duration: 0.7 }}>
            Online exams with in-browser proctoring. Learners sit from any laptop, proctors supervise a full batch from one live room, and every flagged attempt is reviewed by a person.
          </motion.p>
          <motion.div className="mt-8 flex flex-wrap justify-center gap-3"
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: after + 0.55, duration: 0.6 }}>
            <button onClick={go} className="group inline-flex h-12 items-center gap-2 rounded-xl px-6 text-[15px] font-semibold text-[#1a0d03] shadow-[0_0_40px_-8px_rgba(245,118,26,.75)] transition hover:brightness-110" style={{ background: ORANGE }}>
              Sign in <ArrowRight size={17} className="transition group-hover:translate-x-0.5" />
            </button>
            <button onClick={go} className="inline-flex h-12 items-center rounded-xl px-6 text-[15px] font-medium text-white ring-1 ring-white/15 transition hover:bg-white/5">Try the demo exam</button>
          </motion.div>

          <motion.dl className="mt-14 grid w-full max-w-3xl grid-cols-3 divide-x divide-white/10 rounded-2xl bg-white/[0.03] py-5 ring-1 ring-white/10"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: after + 0.8, duration: 0.8 }}>
            {[['50+', 'candidates per proctor'], ['0', 'video streams uploaded'], ['100%', 'decisions made by people']].map(([n, l]) => (
              <div key={l} className="px-3">
                <dt className="text-[26px] font-semibold tracking-tight sm:text-[32px]" style={{ color: ORANGE }}>{n}</dt>
                <dd className="mt-0.5 text-[12.5px] text-slate-400 sm:text-[13.5px]">{l}</dd>
              </div>
            ))}
          </motion.dl>
        </section>

        <section id="platform" className="mx-auto max-w-6xl px-5 pb-16">
          <h2 className="text-center text-[28px] font-semibold tracking-tight sm:text-[34px]">Three rooms, one connected flow</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {FEATURES.map((f, i) => (
              <motion.div key={f.title} initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ delay: i * 0.12, duration: 0.5 }}
                className="rounded-2xl bg-white/[0.03] p-6 ring-1 ring-white/10 transition hover:bg-white/[0.05] hover:ring-[#f5761a]/40">
                <div className="grid h-10 w-10 place-items-center rounded-xl text-[#ff9f5c] ring-1 ring-[#f5761a]/40" style={{ background: `${ORANGE}1a` }}>{f.icon}</div>
                <h3 className="mt-4 text-[17px] font-semibold">{f.title}</h3>
                <p className="mt-2 text-[14.5px] leading-relaxed text-slate-400">{f.body}</p>
              </motion.div>
            ))}
          </div>
        </section>

        <section id="integrity" className="mx-auto max-w-6xl px-5 pb-20">
          <div className="flex flex-col items-start gap-6 rounded-2xl bg-gradient-to-br from-white/[0.05] to-transparent p-7 ring-1 ring-white/10 md:flex-row md:items-center">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/5 text-emerald-400 ring-1 ring-white/10"><ShieldCheck size={24} /></div>
            <div className="flex-1">
              <h2 className="text-[20px] font-semibold">Private by design</h2>
              <p className="mt-1 max-w-2xl text-[14.5px] leading-relaxed text-slate-400">Face and sound checks run inside the learner’s browser. Only small snapshots and event records leave the device, they are seen only by proctors and admins, and they are deleted after 30 days.</p>
            </div>
            <button onClick={go} className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-[14px] font-medium text-white ring-1 ring-white/15 hover:bg-white/10"><Users size={16} />Staff sign in</button>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/10 py-6 text-center text-[12.5px] text-slate-400">© {new Date().getFullYear()} Techademy · Assessments & Proctoring</footer>
    </div>
  );
}
