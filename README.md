# Techademy

An online certification exam and proctoring platform. Learners sit a timed cloud-certification exam while their browser monitors webcam, microphone level and screen activity. Proctors supervise candidates from a live control room and review flagged attempts with evidence. Admins manage exams, questions, people, risk settings and reports.

The practice questions cover public cloud concepts; the product is not affiliated with, endorsed by or branded as any cloud provider.

## Two ways it runs

| | Hosted portal (Vercel + Supabase) | Demo (single HTML file / no env vars) |
|---|---|---|
| Data | Supabase Postgres. Every laptop sees the same data, kept current with Realtime | This browser only (`localStorage`) |
| Sign-in | Email + password (Supabase Auth). Accounts made by the admin; first sign-in forces a new password | Demo accounts, password `Demo@2026` |
| Other candidates | Only real learners | 48 simulated candidates, labelled *Simulated* |
| Rules (timing, grading, auto-submit, permissions) | SQL functions + row level security | Emulated in the browser (not secure) |

Setting `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` switches the app to the hosted mode. Nothing is simulated there: if something is missing (no snapshot yet, no registered photo) the screen says so.

## Run it

```bash
npm install
npm run dev            # http://localhost:5173 (demo mode unless .env.local has the Supabase keys)
npm run build          # production build in dist/ (what Vercel deploys)
npm run build:single   # one self-contained HTML file in dist-single/ (the demo artifact)
npm run typecheck      # app + server functions
```

## Deploy: GitHub → Supabase → Vercel

### 1. Supabase (database, sign-in, storage)

1. Create a project at supabase.com. From **Project Settings → API** copy the **Project URL**, the **anon public** key and the **service_role** key.
2. Create the schema: either `npx supabase link --project-ref <ref>` then `npx supabase db push`, or paste the nine files in `supabase/migrations/` into **SQL Editor** and run them, oldest first: `20261216000000_techademy.sql`, then `20261217000000_formats_coding_resume.sql` (question formats, coding, marking, resume), then `20261218000000_coding_after_mcqs.sql` (MCQs first, coding questions after them), then `20261219000000_live_video.sql` (live video), then `20261220000000_strict_warnings.sql` (strict warnings), then `20261221000000_batch_schedule.sql` (proctors schedule exams per batch), then `20261222000000_batch_plan.sql` (batch settings: time slots, exam rules, schedule upload), then `20261223000000_plan_copy.sql` (plan an exam for a batch from an existing one), then `20261224000000_practice_restart.sql` (learners may restart practice exams). They create the tables, row level security, the database functions, the two private Storage buckets (`snapshots`, `learner-photos`) and turns on Realtime for the live tables.
3. **Authentication → Sign In / Providers → Email**: turn **off** "Allow new users to sign up" (accounts are made by the admin only). Leave "Confirm email" as it is: admin-made accounts are created already confirmed, so no email is ever sent.
4. **Authentication → Rate Limits**: raise *sign-ups and sign-ins* (default 30 per 5 minutes **per IP address**). A classroom behind one internet connection counts as one IP, so set it above the size of your largest batch, e.g. 300.
5. Optional: **Authentication → Policies** (passwords): minimum length 8.

### 2. Dummy data

Easiest: open `supabase/seed.sql`, paste it into **Supabase → SQL Editor** and click **Run** (after the migrations). No Node needed.

Or, on your own computer (never in the browser), with the keys in `.env.local` (copy `.env.example`):

```bash
npm run seed
```

This creates 1 admin, 2 proctors, 16 dummy learners, the question bank and 7 exams (EX-2412, and EX-2440 *PRG-P01* with every question format including coding, are live today for batch CC-2026-B4). It prints the temporary passwords; each account must choose its own at first sign-in. It is safe to run again.

### 3. GitHub

Push this repository. `.env*` files are git-ignored; only `.env.example` (placeholders) is committed.

### 4. Vercel (hosting + server functions + daily clean-up)

1. **Add New → Project**, import the GitHub repository. Vercel reads `vercel.json` (Vite, `npm run build`, output `dist`).
2. **Settings → Environment Variables** (Production and Preview):

   | Name | Value | Where it is used |
   |---|---|---|
   | `VITE_SUPABASE_URL` | Project URL | browser + server |
   | `VITE_SUPABASE_ANON_KEY` | anon public key | browser (safe: RLS protects every table) |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role key | server functions only, **never** prefixed `VITE_` |
   | `CRON_SECRET` | a long random string | protects the daily clean-up job |
   | `JUDGE0_URL` | optional, e.g. `https://judge0-ce.p.rapidapi.com` | the code runner (see *Coding questions*) |
   | `JUDGE0_KEY` | optional: RapidAPI key, or the `X-Auth-Token` of your own Judge0 | server functions only |

3. Deploy. Then in Supabase **Authentication → URL Configuration** set *Site URL* to the Vercel address.
4. The cron in `vercel.json` calls `/api/cron/purge-snapshots` every day at 03:17 UTC (allowed on the Hobby plan). Vercel sends `Authorization: Bearer $CRON_SECRET`; other callers get 401.

### Server functions (`api/`, run on Vercel with the service-role key)

| Endpoint | Who | What |
|---|---|---|
| `POST /api/admin/learners` | admin | Create learner accounts (email + password, confirmed, no email sent) or update existing ones; up to 200 per call. Used by the CSV upload |
| `POST /api/admin/staff` | admin | Create a proctor or administrator |
| `POST /api/admin/password` | admin | Set a temporary password (replaces reset emails); the user must change it at next sign-in |
| `POST /api/admin/reset-attempt` | admin | Wipe one attempt (answers, events, consent, chat, decision, snapshot files) so the learner can sit the exam again; for test runs and approved retakes |
| `POST /api/learner/restart` | learner | Restart their own attempt of a practice exam from the first step (only when the exam allows it and is live) |
| `POST /api/code/run` | learner (own running attempt) or staff | Run code on the code runner: a learner against the question's sample tests or their own input; staff against given tests |
| `POST /api/code/grade` | learner (own submitted attempt) or staff | Run coding answers against the hidden tests and store the marks (marks × passed ÷ total). Learners never see hidden tests |
| `GET /api/cron/purge-snapshots` | Vercel Cron | Delete snapshots older than 30 days from Storage and the database; close attempts whose time ran out |

Each admin endpoint checks the caller's Supabase access token and that the caller is an admin.

## Questions, coding and marking

**Formats:** single choice, multiple choice, true/false, fill in the blank (accepted answers, capitals and spaces ignored), numeric (value ± tolerance), descriptive (optional word limit and model answer; marked by a proctor) and coding.

**Exam sections:** every paper shows the MCQs first (section 1) and the coding questions after them (section 2). Add the coding questions to an exam like any other question; the order is set when the learner starts. In the exam, the section tabs and the *Go to coding* tick box switch between the two sections at any time, and each section returns to the question the learner left. The demo data gives every exam 2 coding questions (`src/data/coding.json`, and `scripts/seed-data.json` for the database).

**Question bank** (Admin → Questions, and Proctor → *Question bank*): add or edit questions of every format, or **Upload questions** from a file, with a preview that lists the problems in each question before anything is saved. Download the templates from the upload window. Files are read in the browser:

| File | How questions are written |
|---|---|
| Excel `.xlsx`, CSV, TSV; tables in Word or HTML | one question per row; the first row names the columns (`question`, `option a`…, `answer`, …; common names like *Correct answer*, *Subject*, *Points* are understood). Every sheet is read |
| Word `.docx`, PDF, text `.txt`, Markdown, HTML | numbered questions (`1.`), options on their own lines (`A)` `B)`), then `Answer: B`. Optional lines `Type:`, `Topic:`, `Marks:`, `Tolerance:`, `Word limit:`, `Model answer:`, `Sample input:` / `Sample output:`, `Test input:` / `Test output:` (coding). Aiken format works too |
| JSON | this portal's format (template) |
| XML | Moodle XML export: multiple choice, true/false, short answer, numerical, essay |

When no type is given it is worked out: options → single or multiple choice; True/False → true/false; a number → numeric; text → fill in the blank; no answer → descriptive; samples or tests → coding. Old `.xls`, `.doc`, slides and pictures cannot be read (save them as `.xlsx`, `.docx` or PDF first); scanned PDFs have no text to read.

CSV / Excel columns: `type, topic, difficulty, marks, question, option_a … option_f, answer, tolerance, word_limit, model_answer, languages, starter_code, sample_input, sample_output, test_inputs, test_outputs`. Several correct answers are separated with `|` (`A|C`); several tests in one cell with a line holding only `---`. Proctors edit and delete only their own questions, and add questions to the exams they proctor before those go live; admins can do everything.

**Coding:** the learner chooses the language (38 languages; a question may allow only some), writes in a black editor next to the white problem statement, and presses **Run** to check the sample tests or their own input. After submit, the answer is run against the hidden tests and gets marks × passed ÷ total. A proctor can re-run the hidden tests or override the marks.

- With `JUDGE0_URL` set (Judge0 CE on RapidAPI, or your own Judge0 server), every language runs there. Learners' code never runs on the portal's servers.
- Without it, JavaScript and Python run in the learner's browser (a sandboxed worker; Python via Pyodide), and answers in other languages are marked by a proctor.

**Marking:** objective questions are marked by the database. Descriptive and coding answers are marked in the proctor's review page (*Answers & marking*); until then the score is shown as provisional and results are not shown to the learner.

## Resuming a stopped exam

If an exam stops by mistake (power cut, crash, auto-submit, ended by a proctor), the learner presses **Ask to resume** on their result page and can say what happened. This box only appears when the exam closed without the learner pressing Submit (time ran out, the tab-switch limit, or a proctor ended it); a learner who submitted normally sees the plain result page. A proctor can still allow any attempt to continue. The request appears in the proctor's review queue and review page. The proctor presses **Allow resume** and can add extra minutes and reset the tab-switch count. The learner then continues from the question where they stopped with all their answers; the timer stays frozen until they press **Resume exam**, then runs from the time that was left. Only while the exam is live. Every step is in the audit log.

## Practising a full exam (reset an attempt)

To try an exam as a learner more than once: sign in as **admin**, open the attempt (Review queue → the learner, or Live proctoring → the learner), press **Reset attempt** and type `RESET`. The learner's exam shows **Begin check-in** again with the full time. This deletes that attempt's answers, score, events, snapshots and chat, and is recorded in the audit log. Proctors cannot reset attempts.

## The learner record

Exactly the fields of the learner list, so the real list loads without code changes:

| Field | Column in CSV | Stored in | Rule |
|---|---|---|---|
| Learner ID (as printed on the ID card) | `learner_id` | `learners.learner_id` | required, unique |
| Full name (as on the ID card) | `full_name` | `learners.full_name` | required |
| Email (the login ID) | `email` | `learners.email` + Supabase Auth | valid, unique |
| Phone number | `phone` | `learners.phone` | exactly 10 digits (`+91` / leading `0` are stripped) |
| Batch | `batch` | `learners.batch` | required; learners see the exams of their batch |
| Password | `password` | **Supabase Auth only** (hashed) | ≥ 8 characters with a letter and a number; set by the admin, changed by the learner at first sign-in |
| Photo (optional) | `photo` | private bucket `learner-photos` | file name of a photo uploaded with the CSV (a photo named after the Learner ID also matches); shown to the proctor at the identity check |

**Admin → Learners → Upload CSV** checks every row before anything is loaded (missing columns, bad phone numbers, weak passwords, duplicates inside the file), loads the good rows, and offers a downloadable report of the rest. Learners already registered (same email) get their details updated; their passwords change only if you tick the box. Header names are forgiving (`Learner ID`, `Phone number`, `Full name`… all work). A template is under the upload button. There is no sign-up page and no password-reset email: the admin sets passwords (**Admin → Learners → key icon**).

## What is real in the browser

| Feature | How |
|---|---|
| Webcam + microphone | `getUserMedia` after explicit consent (`src/lib/proctoring.ts`) |
| Face present / multiple faces / looking away | MediaPipe Face Detector running locally. Head direction is *estimated* from face keypoints, not gaze tracking |
| Talking / sustained noise | Web Audio energy in the 300–3400 Hz voice band, with a per-exam threshold. Nothing is recorded |
| Tab switch, full-screen exit, copy/paste, right-click, offline | Page Visibility, blur, Fullscreen, clipboard and online/offline events |
| Live video | The learner's camera, microphone and whole screen go **directly** from their browser to the proctor's browser (WebRTC, encrypted), see *Live video* below |
| Snapshots | 320×240 JPEG (~10–25 KB) at each event and every *snapshot interval* set on the exam, plus a near-live tile every 20 s, stored in a private Supabase Storage bucket and deleted after 30 days |

The hosted portal serves the face model itself (`/mediapipe`, copied from `node_modules` at build time), so it does not depend on outside CDNs. If the model can't load (old browser, no WebAssembly), the check-in shows a warning rather than blocking. Snapshots still reach the proctor. Inside an embedded preview that blocks the camera, the learner can continue with a clearly labelled **simulated camera** and a demo panel that fires detector events by hand.

**Exam lockdown.** The camera must be on to start. If it stops or is blocked during the exam, the exam locks behind a "Turn camera on" screen, the proctor is notified, and the timer keeps running. Leaving full screen also locks the exam until the learner returns. The keyboard is off during the exam: answers are chosen with the mouse, and Enter moves to the next question. Typing works only in the "Ask the proctor" box. In full screen on Chrome or Edge, Esc is captured so a single press does not leave full screen. Clipboard, print, save, view-source and developer-tool shortcuts are blocked and logged everywhere, and leaving the page asks for confirmation. The face cam stays on screen throughout: pinned in the sidebar on desktop, floating on smaller screens. Every proctoring event and every learner message raises a proctor notification with a sound. The simulated camera is offered only inside an embedded preview, where browsers refuse camera access.

Detector events are signals, not proof. The risk score (0–100, configurable weights and thresholds in **Admin → Risk settings**) only orders the review queue. A proctor makes every decision.

## Live video

Proctors watch every learner live:

- **Live grid** (*Live proctoring*): each tile plays the learner's camera live (a small, low-bandwidth picture) while the tile is on screen, with a *Live video* label. The **Live video** tick box above the grid turns this off (the tiles then show the 20-second snapshots).
- **One learner** (*Open*): the learner's **whole screen** live, with their camera in the corner (click it to swap), **Listen** for the microphone (muted until pressed), and full screen. It shows *Screen not shared* the moment the learner stops sharing.
- **Screen sharing.** At check-in the learner must press **Share screen** and choose *Entire screen* (a window or a tab is refused) before *Start exam* works. If they stop sharing during the exam, the exam locks behind a "Share your entire screen" screen, a *Screen sharing stopped* event is logged and the proctor is alerted; the timer keeps running. The share stops by itself when the exam is submitted. Turn it off for an exam with the **Screen sharing (live)** switch in the exam's rules. Screen sharing needs Chrome, Edge or Firefox on a laptop or desktop.
- **Privacy.** Nothing is recorded: the video goes straight to the proctor and is not stored anywhere. The consent notice says so (version `2026-12-v2`). Only proctors of that exam and admins can connect: the connection messages (`live_signals`) are protected by row level security and written only through `live_signal()`, which checks the role.
- **Networks.** Most connections work directly (Google's public STUN server finds the route). Strict company or school networks can block direct connections; the proctor then sees *Live video not reachable · retrying · showing snapshots*. To make every network work, add a TURN server (for example Cloudflare Calls TURN, Twilio or your own coturn) in Vercel: `VITE_TURN_URLS` (comma-separated, e.g. `turns:turn.example.com:443`), `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`.
- **Bandwidth.** Each learner sends about 0.1 Mbit/s per grid viewer and about 2 Mbit/s to a proctor who opens them. A proctor watching a grid of 50 tiles receives about 5–6 Mbit/s.

## Monitoring, consent and safeguards

- **Consent per attempt.** Before the system check the learner accepts the proctoring notice. The exact text, its version, the time, the browser and the optional AI-assistant choice are stored in `consents` for that attempt; `start_attempt` refuses to start without it.
- **System check (mandatory).** Camera, microphone (if the exam uses it), browser, full screen, connection and the face model. The learner cannot continue until the camera and browser checks pass.
- **Identity.** A photo is taken at check-in and stored privately. The proctor compares it with the registered photo and marks *Photos match* or *Mismatch* (no automatic face-match score is claimed).
- **Strict warnings.** Every rule break is a warning, counted together: another face, no face, looking away, talking, switching tabs, leaving full screen, copy/paste, camera, microphone or screen share off. Each one shows a red alert at the top of the page ("Warning *n* of 5", e.g. *Multiple faces detected — only you should be visible on camera*), the exam stays usable and the alert hides after 10 seconds; the header shows "Warnings n/5", and the 5th warning closes the exam. The same kind of warning within 10 seconds counts once (every tab switch counts). The **database** counts and closes the exam (`log_event`); the limit is the exam's "Close the exam after warnings" setting (5 in the seed).
- **Live grid sections.** The proctor's grid is split, top to bottom: **Multiple faces detected**, **Exam stopped** (disconnected, closed by the warning limit or time, or asking to resume), then **All other learners**.
- **Batches (proctor).** In the proctor menu, **Batches** replaces Question bank. Filter by batch to see each batch's exams with a live countdown (*hh:mm:ss left*, per slot when the exam has slots; *Starts in …* before it opens). The timer was removed from the Live proctoring header.
- **Time left, batch-wise.** Live proctoring shows the exam's batch and the time left (to the end of the window, or of the current slot) instead of an elapsed timer. **Announce time left** fills in "2 hours 14 minutes left until the exam closes." for every learner; the Batches page has the same button on running exams.
- **Restart demo exam (practice).** On exams with the rule *Practice: learners may restart* (on for the two practice exams of the sample data), a learner can press **Restart demo exam** on their results page or exam card. Their attempt (answers, warnings, photos) is deleted and they start again from step 1: consent, system check, identity photo, screen share, then the exam. On a live site this runs in `api/learner/restart`, which checks the owner, the rule and that the exam is live.
- **Plan exam.** Every batch has a **Plan exam** button. Pick an exam that is not live yet to plan it, or **copy** any exam (live, closed or another proctor's) into a new exam for the batch with the same questions, length, rules and pass mark; the proctor is assigned to the copy and goes straight to its timings and slots. Exams that cannot be planned directly show **Plan a copy**. When an exam moves to another batch, learners of the old batch who have not started lose it.
- **Batch settings.** **Open batch** shows five tabs, for exams the proctor is assigned to, until they go live:
  - **Exams**: the batch's exams, slots and time left.
  - **Timings & slots**: the exam day, and either one window for everyone or **time slots** (e.g. 09:00–10:30 and 11:00–12:30). Learners are split evenly with one click or moved one by one; each learner sees *Your slot* and can start only during it (the database checks this too). Choosing an exam from another batch moves it to this batch.
  - **Exam rules**: exam length, pass mark, warning limit, camera, microphone, full screen, screen share.
  - **Upload schedule**: a CSV or Excel file `exam_code, date, slot, start, end, learner_id` (one row per learner and slot; no slot = one window; no learners = split evenly). Everything is checked and shown before it is saved. A template is offered.
  - **Questions**: the question bank, to upload questions for the exam.
  
  Every window and slot must be at least as long as the exam. Saving goes through `plan_exam`, which checks the proctor, the status, the slots and the learners again.
- **Confirmation before submit.** A review screen lists unanswered and marked questions (click to jump back) and needs a tick on "I cannot change my answers after submitting".
- **Disconnects.** The learner's browser reports every 15 s; proctors see a learner as *Disconnected* after 45 s of silence. Attempts whose time runs out while the learner is away are closed by the server.
- **Chat.** Learners message their proctor. If no proctor has opened the message within 30 s, a standard answer is sent and labelled *auto-reply*.

## Database (`supabase/migrations/`)

- **Tables:** `learners`, `staff`, `questions`, `answer_key` (staff only), `exams`, `exam_proctors`, `attempts`, `answers`, `consents`, `events`, `snapshots`, `notes`, `decisions` (append-only), `messages`, `settings`, `audit`, `live_signals` (live-video connection messages, deleted after 10 minutes).
- **Row level security on every table.** Learners see only themselves, their own attempts, the exams of their batch and the questions of a paper they have started; they cannot read the answer key or their score before results are released. Proctors see the exams they are assigned to; admins see everything. The anon role sees nothing.
- **Functions (SECURITY DEFINER, database clock):** `record_consent`, `start_attempt`, `save_answer` (rejected after time is up), `submit_attempt` / server-side grading, `log_event` (warning count, closes the exam at the limit), `update_attempt_state` (heartbeat, position, devices), `register_snapshot`, `auto_reply`, `mark_read`, `review_events`, `proctor_action` (pause, extra time, flag, identity, end exam), `record_decision`, `close_expired_attempts`, `my_results`, `staff_scores`, `password_changed`; and (part 2) `mark_answer`, `set_code_result` (service only), `request_resume`, `allow_resume`, `resume_attempt`, `add_questions_to_exam`; and (part 4) `live_signal`; and (part 5) `is_warning_type`; and (part 6) `schedule_exam`; and (part 8) `copy_exam`; and (part 7) `plan_exam`, plus a trigger that lets a learner of a slotted exam start only in their own slot (`exams.slots`, `exams.time_zone`).
- **Storage:** `snapshots/<attempt>/…` (the learner may only write into their own running attempt; proctors of that exam may read) and `learner-photos/<user>.jpg` (admin writes; staff and the learner read).

## Known limits

Browser monitoring discourages and flags cheating but cannot prevent it: it can't see a second device outside the camera's view. A learner can tamper with code in their own browser, which is why grading, timing, auto-submit and permissions live in the database.
