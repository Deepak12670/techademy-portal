# Techademy

An online certification exam and proctoring platform. Learners sit a timed cloud-certification exam while their browser monitors webcam, microphone level and screen activity. Proctors supervise candidates from a live control room and review flagged attempts with evidence. Admins manage exams, questions, people, risk settings and reports.

The practice questions cover public cloud concepts; the product is not affiliated with, endorsed by or branded as any cloud provider.

## Run it

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # production build in dist/
npm run build:single   # one self-contained HTML file in dist-single/ (used for the hosted demo)
```

### Demo accounts

| Role | Sign in with |
|---|---|
| Learner | `alex.morgan@learner.demo` + exam code `CC-4417` |
| Proctor | `jordan.lee@techademy.demo` |
| Admin | `sam.rivera@techademy.demo` |

Open the learner in one tab and the proctor in another tab of the same browser. The two views stay in sync: questions the learner asks, warnings the proctor sends, events and progress all show up on both sides.

## Demo mode vs production

With no environment variables set, the app runs in **demo mode**:

- Data lives in the browser (`localStorage`), and the demo resets with the banner's **Reset demo** link.
- The 48 other candidates and all their events are **simulated**. Every simulated feed, event and identity result carries a *Simulated* label.
- Grading, timing and auto-submit run in `src/lib/store.ts`, which mirrors the SQL functions. This is **not secure** and exists only so the product can be explored without a backend.

Setting `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (see `.env.example`) switches `BACKEND_MODE` to `supabase`. **Only the anon key belongs in the frontend.** The service-role key is never used in this codebase.

## What is real in the browser

| Feature | How |
|---|---|
| Webcam + microphone | `getUserMedia` after explicit consent (`src/lib/proctoring.ts`) |
| Face present / multiple faces / looking away | MediaPipe Face Detector running locally. Head direction is *estimated* from face keypoints, not gaze tracking |
| Talking / sustained noise | Web Audio energy in the 300–3400 Hz voice band, with a per-exam threshold. Nothing is recorded |
| Tab switch, full-screen exit, copy/paste, right-click, offline | Page Visibility, blur, Fullscreen, clipboard and online/offline events |
| Snapshots | 320×240 JPEG (~10–25 KB) at random intervals and at each event, plus a near-live tile every 20 s |

If the face model can't load (blocked CDN, sandboxed preview), the check-in shows a warning rather than blocking. Snapshots still reach the proctor. Inside an embedded preview that blocks the camera, the learner can continue with a clearly labelled **simulated camera** and a demo panel that fires detector events by hand.

**Exam lockdown.** The camera must be on to start. If it stops or is blocked during the exam, the exam locks behind a "Turn camera on" screen, the proctor is notified, and the timer keeps running. Leaving full screen also locks the exam until the learner returns. The keyboard is off during the exam: answers are chosen with the mouse, and Enter moves to the next question. Typing works only in the "Ask the proctor" box. In full screen on Chrome or Edge, Esc is captured so a single press does not leave full screen. Clipboard, print, save, view-source and developer-tool shortcuts are blocked and logged everywhere, and leaving the page asks for confirmation. The face cam stays on screen throughout: pinned in the sidebar on desktop, floating on smaller screens. Every proctoring event and every learner message raises a proctor notification with a sound. The simulated camera is offered only inside an embedded preview, where browsers refuse camera access.

Detector events are signals, not proof. The risk score (0–100, configurable weights and thresholds in **Admin → Risk settings**) only orders the review queue. A proctor makes every decision.

## Production backend (Supabase)

`supabase/migrations/001_schema.sql` contains:

- Tables: profiles (roles), questions, **question_keys** (no learner access), exams, proctor_assignments, exam_access_codes, attempts, answers, proctor_events, proctor_notes, review_decisions (append-only), chat_messages, risk_settings, audit_log.
- Row Level Security on every table. Learners see only their own attempt and only the questions in their own paper. Proctors see only exams they're assigned to.
- `SECURITY DEFINER` functions that use the database clock: `start_attempt` (window check, per-learner shuffle, consent stamp), `save_answer` (rejected after time is up), `submit_attempt` (server-side grading), `remaining_seconds`, `log_event` (auto-submit rule), `proctor_action` (pause, extra time, flag, terminate with reason), `record_decision` (proctor ID + timestamp, malpractice note required).
- `my_results` view: scores appear only when results are released, and never for malpractice.
- A private storage bucket for near-live snapshots, Realtime on attempts/events/chat, and a 30-day retention job.

`src/lib/backend.ts` holds the typed client calls for these functions.

## Status

**Works now (demo):** login by role, learner check-in (consent → system check → identity photo → rules → full screen), exam with 26 questions (single and multi-select, code snippets), palette, mark for review, auto-save, server-style timer with auto-submit, submit confirmation; always-visible *Ask the proctor* message box; live control room with candidate cards, risk badges, filters, search, sort, live alerts, messages, announcements; candidate monitor with warning/message, flag, pause, extra time, end exam; review queue and attempt review with timeline, evidence, identity photos, events by type and a recorded decision; admin overview charts, exam create/edit with question picker and proctor assignment, question bank editor, learners, proctors, exam/batch/question reports with CSV, risk settings, audit log.

**Pending:**
- Wire the UI actions to the Supabase RPCs (`src/lib/backend.ts`) and Realtime channels in place of the demo store.
- Staff Google sign-in (restricted to the company domain) and the `learner-sign-in` Edge Function.
- Evidence upload to Google Drive via Apps Script, with a signed token.
- Face-match model for identity, with no confidence score shown until one is integrated.
- Room and desk scan.

**Known limits:** browser monitoring discourages and flags cheating but cannot prevent it. For example, it can't see a second device outside the camera's view. A learner can tamper with client-side code, which is why grading, timing and decisions live on the server.
