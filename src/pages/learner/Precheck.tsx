import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Ban, Camera, Check, CheckCircle2, Earth, Headphones, Loader2, Maximize, Mic, MonitorSmartphone, NotebookPen, ScanFace, ShieldCheck, Smartphone, TriangleAlert, Users, Wifi, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { actions, paperSummary, examOf, me, useStore, toast } from '../../lib/store';
import { browserSupport, isEmbedded, snapshot, useFaceDetector, useMediaStream } from '../../lib/proctoring';
import { BACKEND_MODE } from '../../lib/backend';
import { screenShare, useScreenShare } from '../../lib/liveVideo';
import { aiAvailable, enableLearnerAi } from '../../lib/aiProctor';
import { LearnerShell } from '../../components/Shell';
import { Button, Card, Pill, cx } from '../../components/ui';
import { SimFeed } from '../../components/SimFeed';

const STEPS = ['Consent', 'System check', 'Identity', 'Rules'];

/** The notice the learner agrees to. Stored word for word with each attempt's consent record. */
export const CONSENT_VERSION = '2026-12-v2';
const NOTICE: [string, string][] = [
  ['What is monitored', 'Your webcam is analysed in your browser to check that one face is visible. Tab switches, full-screen exits, copy/paste and connection drops are logged with a timestamp.'],
  ['Live view by your proctor', 'During the exam your proctor can watch your camera, hear your microphone and see your shared screen live. The live video goes directly to the proctor and is not recorded or stored.'],
  ['What is stored', 'Only small, compressed snapshots (at intervals and when an event occurs) and event records. No video or audio is recorded.'],
  ['Microphone', 'If enabled for this exam, the sound level is measured to detect sustained talking. Nothing is recorded or transcribed.'],
  ['Who sees it and for how long', 'Snapshots are visible only to proctors and administrators and are deleted automatically after 30 days.'],
];
const AGREE = {
  monitor: 'I agree to live webcam, screen and (if enabled) microphone monitoring by my proctor during this exam.',
  privacy: 'I have read the privacy notice and understand how snapshots are stored and deleted.',
};

export default function Precheck({ attemptId }: { attemptId: string }) {
  const s = useStore();
  const a = s.attempts[attemptId];
  const exam = examOf(a, s);
  const u = me(s)!;
  const [step, setStep] = useState(0);
  const [agree, setAgree] = useState({ monitor: false, privacy: false });
  // demo: optional AI proctor assistant for the chat, offered only where Claude can be asked from this view
  const [aiOffer, setAiOffer] = useState(false);
  const [aiWanted, setAiWanted] = useState(true);
  const [aiState, setAiState] = useState<'off' | 'asking' | 'on' | 'unavailable'>('off');
  useEffect(() => { let on = true; if (BACKEND_MODE === 'demo') void aiAvailable().then((v) => on && setAiOffer(v)); return () => { on = false; }; }, []);
  const [saving, setSaving] = useState(false);
  const acceptConsent = async () => {
    if (aiOffer && aiWanted && aiState === 'off') {
      setAiState('asking');
      void enableLearnerAi().then((ok) => setAiState(ok ? 'on' : 'unavailable'));
    }
    // recorded per attempt: version, full text, AI choice, time and browser
    setSaving(true);
    const statement = [...NOTICE.map(([h, b]) => `${h}: ${b}`), AGREE.monitor, AGREE.privacy].join('\n');
    await actions.recordConsent(attemptId, CONSENT_VERSION, statement, aiOffer && aiWanted);
    setSaving(false);
    setStep(1);
  };
  const [simCam, setSimCam] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [starting, setStarting] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);

  const [retry, setRetry] = useState(0);
  const media = useMediaStream({ video: exam.rules.webcam, audio: exam.rules.microphone }, step >= 1, retry);
  // The simulated camera exists only for the embedded demo preview, where browsers refuse the camera.
  const canSimulate = BACKEND_MODE === 'demo' && isEmbedded();
  const face = useFaceDetector(videoEl, step >= 1 && !!media.stream);
  const sys = browserSupport();

  // Attach the camera to whichever <video> is on screen. A callback ref, because each step's
  // video appears only after the previous step has animated out.
  const attachVideo = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && media.stream) {
      if (el.srcObject !== media.stream) { el.srcObject = media.stream; el.play().catch(() => {}); }
      setVideoEl(el);
    }
  }, [media.stream]);

  const camOk = media.cam === 'on' || simCam;
  const micOk = !exam.rules.microphone || media.mic === 'on' || simCam;
  const checks: { label: string; icon: ReactNode; ok: boolean | null; detail: string; warn?: boolean }[] = [
    { label: 'Camera', icon: <Camera size={18} />, ok: media.cam === 'requesting' ? null : camOk, detail: media.cam === 'on' ? 'Camera stream active' : simCam ? 'Simulated camera (demo mode)' : media.cam === 'requesting' ? 'Waiting for permission…' : media.error ?? 'Not available' },
    { label: 'Microphone', icon: <Mic size={18} />, ok: !exam.rules.microphone ? true : media.mic === 'requesting' ? null : micOk, detail: !exam.rules.microphone ? 'Not required for this exam' : media.mic === 'on' ? 'Microphone active — sound level only, nothing recorded' : simCam ? 'Simulated (demo mode)' : 'Not available' },
    { label: 'Browser', icon: <Earth size={18} />, ok: sys.chromium && !sys.mobile, detail: sys.mobile ? 'Mobile devices are not supported for proctored exams' : sys.chromium ? 'Chrome / Edge detected' : 'Please use Chrome or Edge on a laptop or desktop' },
    { label: 'Full screen', icon: <Maximize size={18} />, ok: sys.fullscreen, detail: sys.fullscreen ? 'Supported' : 'Not supported by this browser' },
    { label: 'Internet connection', icon: <Wifi size={18} />, ok: navigator.onLine, detail: navigator.onLine ? 'Online' : 'Offline' },
    { label: 'Face detection', icon: <ScanFace size={18} />, ok: face.status === 'loading' || (face.status === 'off' && !!media.stream) ? null : true, warn: face.status === 'unavailable' && !simCam, detail: face.status === 'running' ? `Model running in your browser · ${face.reading?.faces ?? 0} face(s) in view` : face.status === 'loading' || (face.status === 'off' && !!media.stream) ? 'Loading model…' : simCam ? 'Simulated detection (demo mode)' : 'Model could not load (network or browser). You can continue: snapshots still go to the proctor, who checks them by eye.' },
  ];
  const sysPass = checks.every((c) => c.ok !== false) || (canSimulate && simCam && !sys.mobile);

  const capture = () => {
    setCapturing(true);
    window.setTimeout(() => {
      const shot = media.stream ? snapshot(videoRef.current, 0.7) : undefined;
      setCapturing(false);
      if (shot) setPhoto(shot);
      else if (simCam) setPhoto('sim');
      else toast({ tone: 'warning', title: 'The camera is not ready yet', body: 'Wait a moment and take the photo again.' });
    }, 900);
  };

  const confirmIdentity = () => {
    // No face-recognition model is integrated, so the photo is stored for a proctor to compare.
    actions.setIdentity(attemptId, 'pending', photo && photo !== 'sim' ? photo : undefined, photo === 'sim');
    setStep(3);
  };

  // the whole screen is shared before the exam starts, and stays shared until it ends
  const needScreen = exam.rules.screenShare !== false;
  const shared = useScreenShare();
  const [screenErr, setScreenErr] = useState<string | null>(null);
  const [skipScreen, setSkipScreen] = useState(false);
  const shareScreen = async () => { setScreenErr(null); setScreenErr(await screenShare.start()); };
  const screenReady = !needScreen || !!shared || skipScreen;

  const start = async () => {
    setStarting(true);
    // Full screen is asked for in the same click (browsers need that) but never waited on, so a browser or an
    // embedding page that holds the request cannot hold the exam. If it is refused, the exam asks again.
    if (document.fullscreenEnabled) {
      try { Promise.resolve(document.documentElement.requestFullscreen?.()).catch(() => {}); } catch { /* not supported */ }
    }
    const err = await actions.startAttempt(attemptId);
    if (err) { toast({ tone: 'danger', title: err }); setStarting(false); return; }
    actions.navigate({ name: 'exam', attemptId });
  };

  return (
    <LearnerShell>
      <div className="mx-auto max-w-4xl">
        <button onClick={() => actions.navigate({ name: 'learner-home' })} className="mb-4 inline-flex items-center gap-1 text-[13px] text-ink-500 hover:text-ink-800"><ArrowLeft size={14} />Back to exams</button>
        <h1 className="text-2xl font-semibold tracking-tight text-ink-900">Check-in · {exam.title}</h1>
        <p className="mt-1 text-sm text-ink-500">{u.name} · Candidate {u.candidateId}</p>

        <ol className="mt-6 flex items-center gap-2">
          {STEPS.map((t, i) => (
            <li key={t} className="flex flex-1 items-center gap-2">
              <span className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold transition', i < step ? 'bg-emerald-600 text-white' : i === step ? 'bg-brand-600 text-white ring-4 ring-brand-100' : 'bg-ink-200 text-ink-500')}>{i < step ? <Check size={14} /> : i + 1}</span>
              <span className={cx('hidden text-[13px] font-medium sm:block', i === step ? 'text-ink-900' : 'text-ink-500')}>{t}</span>
              {i < STEPS.length - 1 && <span className={cx('h-px flex-1', i < step ? 'bg-emerald-500' : 'bg-ink-200')} />}
            </li>
          ))}
        </ol>

        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2 }} className="mt-6">
            {step === 0 && (
              <Card className="p-6">
                <h2 className="text-lg font-semibold text-ink-900">Proctoring and privacy notice</h2>
                <div className="mt-4 grid gap-3 text-[14px] leading-relaxed text-ink-600 sm:grid-cols-2">
                  {NOTICE.map(([h, b]) => (
                    <div key={h} className="rounded-lg bg-ink-50 p-4 ring-1 ring-ink-100"><p className="font-semibold text-ink-800">{h}</p><p className="mt-1">{b}</p></div>
                  ))}
                </div>
                <p className="mt-4 rounded-lg bg-brand-50 px-4 py-3 text-[13px] text-brand-700">Automated flags never decide an outcome. A proctor reviews the evidence and makes every decision.</p>
                <div className="mt-5 space-y-2.5">
                  {(Object.entries(AGREE) as ['monitor' | 'privacy', string][]).map(([k, t]) => (
                    <label key={k} className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-ink-50">
                      <input id={'consent-' + k} type="checkbox" checked={agree[k]} onChange={(e) => setAgree({ ...agree, [k]: e.target.checked })} className="mt-0.5 h-5 w-5 rounded border-ink-300 text-brand-600 focus:ring-brand-500" />
                      <span className="text-[14px] text-ink-700">{t}</span>
                    </label>
                  ))}
                  {aiOffer && (
                    <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-violet-50 p-2 ring-1 ring-violet-200 hover:bg-violet-100/60">
                      <input id="consent-ai" type="checkbox" checked={aiWanted} onChange={(e) => setAiWanted(e.target.checked)} className="mt-0.5 h-5 w-5 rounded border-violet-300 text-violet-600 focus:ring-violet-500" />
                      <span className="text-[14px] text-ink-700"><b className="font-semibold text-violet-800">Optional (demo):</b> let the AI proctor assistant answer my chat questions during the exam. Your messages go to Claude on your account. You may be asked to allow this now; without it, standard answers are sent.</span>
                    </label>
                  )}
                </div>
                <div className="mt-6 flex justify-end"><Button size="lg" disabled={!agree.monitor || !agree.privacy || saving} onClick={() => void acceptConsent()}>{saving && <Loader2 size={16} className="animate-spin" />}Accept and continue<ArrowRight size={16} /></Button></div>
              </Card>
            )}

            {step === 1 && (
              <div className="grid items-start gap-5 md:grid-cols-[1.1fr_1fr]">
                <Card className="overflow-hidden">
                  <div className="relative aspect-[4/3] bg-navy-950">
                    {media.stream ? <video ref={attachVideo} muted playsInline className="h-full w-full scale-x-[-1] object-cover" /> : simCam ? <SimFeed snap={{ scene: 'normal', hue: a.hue }} className="h-full w-full" /> : (
                      <div className="grid h-full place-items-center p-6 text-center text-slate-400">
                        {media.cam === 'requesting' ? <Loader2 className="animate-spin" /> : (
                          <div>
                            <Camera className="mx-auto mb-3" />
                            <p className="text-sm text-slate-300">{media.error ?? 'Camera not available'}</p>
                            {canSimulate ? (
                              <>
                                <p className="mx-auto mt-2 max-w-xs text-xs">This preview page cannot use your camera. For the demo, continue with a simulated camera. On the real portal the camera must be on to take the exam.</p>
                                <Button size="sm" variant="dark" className="mt-4" onClick={() => setSimCam(true)}>Use simulated camera</Button>
                              </>
                            ) : (
                              <>
                                <p className="mx-auto mt-2 max-w-xs text-xs">Your camera must be on to take this exam. Click the camera icon in the address bar, choose <b>Allow</b>, then try again.</p>
                                <Button size="sm" variant="dark" className="mt-4" onClick={() => setRetry((n) => n + 1)}><Camera size={14} />Turn camera on</Button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {(media.stream || simCam) && <div className="absolute left-3 top-3 flex gap-1.5"><Pill tone="green">● Live preview</Pill>{simCam && <Pill tone="violet">Simulated</Pill>}</div>}
                  </div>
                </Card>
                <Card className="p-5">
                  <h2 className="font-semibold text-ink-900">System check</h2>
                  <ul className="mt-3 divide-y divide-ink-100">
                    {checks.map((c) => (
                      <li key={c.label} className="flex items-start gap-3 py-2.5">
                        <span className="mt-0.5 text-ink-400">{c.icon}</span>
                        <div className="flex-1"><p className="text-sm font-medium text-ink-800">{c.label}</p><p className="text-xs text-ink-500">{c.detail}</p></div>
                        {c.ok === null ? <Loader2 size={18} className="animate-spin text-ink-400" /> : c.warn ? <TriangleAlert size={18} className="text-amber-500" /> : c.ok ? <CheckCircle2 size={18} className="text-emerald-600" /> : <XCircle size={18} className="text-red-500" />}
                      </li>
                    ))}
                  </ul>
                  {sys.mobile && <p className="mt-3 flex items-center gap-2 rounded-lg bg-red-50 p-3 text-[13px] text-red-700"><MonitorSmartphone size={16} />Please switch to a laptop or desktop computer.</p>}
                  <div className="mt-4 flex justify-between">
                    <Button variant="ghost" onClick={() => setStep(0)}>Back</Button>
                    <Button disabled={!sysPass} onClick={() => setStep(2)}>Continue<ArrowRight size={16} /></Button>
                  </div>
                </Card>
              </div>
            )}

            {step === 2 && (
              <Card className="p-6">
                <h2 className="text-lg font-semibold text-ink-900">Identity check</h2>
                <p className="mt-1 text-sm text-ink-500">Look at the camera in good light, remove hats or sunglasses, and take your photo. A proctor compares it with your registered photo.</p>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-medium text-ink-500">Registered photo</p>
                    <div className="relative overflow-hidden rounded-xl ring-1 ring-ink-200">
                      {u.photoUrl ? <img src={u.photoUrl} alt="Registered photo" className="block aspect-[4/3] w-full object-cover" />
                        : BACKEND_MODE === 'demo' ? <><SimFeed snap={{ scene: 'normal', hue: a.hue }} className="block aspect-[4/3] w-full" label={false} /><span className="absolute left-2 top-2"><Pill tone="violet">Demo reference</Pill></span></>
                        : <div className="grid aspect-[4/3] w-full place-items-center bg-ink-50 p-4 text-center text-[13px] text-ink-500">No registered photo on file yet. The proctor compares your photo with your ID card instead.</div>}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-medium text-ink-500">Your photo now</p>
                    <div className="relative overflow-hidden rounded-xl bg-navy-950 ring-1 ring-ink-200">
                      {photo ? (photo === 'sim' ? <SimFeed snap={{ scene: 'normal', hue: a.hue }} className="block aspect-[4/3] w-full" /> : <img src={photo} alt="Captured" className="block aspect-[4/3] w-full scale-x-[-1] object-cover" />)
                        : media.stream ? <video ref={attachVideo} muted playsInline className="block aspect-[4/3] w-full scale-x-[-1] object-cover" /> : <SimFeed snap={{ scene: 'normal', hue: a.hue }} className="block aspect-[4/3] w-full" />}
                      {capturing && <motion.div initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.6 }} className="absolute inset-0 bg-white" />}
                      {!photo && <div className="pointer-events-none absolute inset-[18%_28%] rounded-[50%] border-2 border-dashed border-white/70" />}
                    </div>
                  </div>
                </div>
                <div className="mt-4 rounded-lg bg-ink-50 p-3 text-[13px] text-ink-600 ring-1 ring-ink-100">
                  {photo ? <span className="flex items-center gap-2"><ShieldCheck size={16} className="text-brand-600" />Photo captured. Status: <b>pending proctor verification</b>. No automatic face-match score is shown because no face-recognition model is configured.</span> : 'You can continue even if the proctor later flags a mismatch; they will contact you through the exam chat.'}
                </div>
                <div className="mt-5 flex flex-wrap justify-between gap-2">
                  <Button variant="ghost" onClick={() => setStep(1)}>Back</Button>
                  <div className="flex gap-2">
                    {photo && <Button variant="secondary" onClick={() => setPhoto(null)}>Retake</Button>}
                    {!photo ? <Button onClick={capture} disabled={capturing}><Camera size={16} />Take photo</Button> : <Button onClick={confirmIdentity}>Use this photo<ArrowRight size={16} /></Button>}
                  </div>
                </div>
              </Card>
            )}

            {step === 3 && (
              <Card className="p-6">
                <h2 className="text-lg font-semibold text-ink-900">Before you start</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[[<Smartphone key="p" />, 'No phones', 'Keep phones and other devices out of reach.'], [<Headphones key="h" />, 'No earphones', 'Earbuds and headphones are not allowed.'], [<Users key="u" />, 'Nobody else', 'You must be alone in the room.'], [<NotebookPen key="n" />, 'No notes', 'No books, notes or other screens.']].map(([i, t, b]) => (
                    <div key={t as string} className="rounded-xl bg-ink-50 p-4 ring-1 ring-ink-100">
                      <div className="flex items-center gap-2 text-red-600"><Ban size={16} />{i}</div>
                      <p className="mt-2 font-semibold text-ink-900">{t}</p><p className="mt-0.5 text-[13px] text-ink-500">{b}</p>
                    </div>
                  ))}
                </div>
                <ul className="mt-5 grid gap-2 text-[14px] text-ink-600 sm:grid-cols-2">
                  <li>• {paperSummary(exam.questionIds, s)} · {exam.durationMin} minutes · pass mark {exam.passMark}%</li>
                  <li>• Answers save automatically as you go</li>
                  {paperSummary(exam.questionIds, s).includes('coding') && <li>• MCQs come first, then the coding questions. Switch between the two sections at any time</li>}
                  <li>• Stay in full screen; leaving is logged</li>
                  <li>• {exam.rules.tabSwitchLimit ? `Every rule break is a warning (another face, leaving the window, talking…). After ${exam.rules.tabSwitchLimit} warnings the exam closes automatically` : 'Every rule break is a warning and is recorded'}</li>
                  <li>• Use “Ask the proctor” for any problem</li>
                  <li>• The keyboard is off: use the mouse to answer, Enter for next question</li>
                  <li>• If you lose connection, sign back in to resume</li>
                </ul>
                {needScreen && (
                  <div className={cx('mt-5 flex flex-wrap items-center gap-3 rounded-xl p-4 ring-1', shared ? 'bg-emerald-50 ring-emerald-200' : 'bg-amber-50 ring-amber-200')} data-testid="screen-share-step">
                    <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-full', shared ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white')}>{shared ? <Check size={18} /> : <MonitorSmartphone size={18} />}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink-900">{shared ? 'Your screen is shared' : 'Share your entire screen'}</p>
                      <p className="text-[13px] text-ink-600">{shared ? 'Your proctor can see your screen live during the exam. Keep it shared until you submit.' : 'Your proctor watches your screen live. In the window that opens, choose “Entire screen”, then Share.'}</p>
                      {screenErr && <p className="mt-1 text-[13px] font-medium text-red-600" id="screen-error">{screenErr}</p>}
                    </div>
                    {!shared && <Button id="share-screen" onClick={() => void shareScreen()}><MonitorSmartphone size={16} />Share screen</Button>}
                    {!shared && screenErr && canSimulate && <Button variant="secondary" onClick={() => setSkipScreen(true)}>Continue without (demo)</Button>}
                  </div>
                )}
                <div className="mt-6 flex justify-between">
                  <Button variant="ghost" onClick={() => setStep(2)}>Back</Button>
                  {aiOffer && aiWanted && aiState !== 'off' && (
                    <p data-testid="ai-status" className={cx('mr-auto self-center text-[12.5px]', aiState === 'on' ? 'text-violet-700' : 'text-ink-500')}>
                      {aiState === 'on' ? 'AI proctor assistant is on for chat questions.' : aiState === 'asking' ? 'Waiting for you to allow Claude…' : 'AI proctor assistant unavailable: standard answers will be used.'}
                    </p>
                  )}
                  <Button size="lg" onClick={() => void start()} disabled={starting || !screenReady}>{starting ? <Loader2 size={16} className="animate-spin" /> : <Maximize size={16} />}Start exam in full screen</Button>
                </div>
              </Card>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </LearnerShell>
  );
}
