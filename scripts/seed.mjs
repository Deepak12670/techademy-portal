#!/usr/bin/env node
/**
 * Loads DUMMY data into a Supabase project, for testing before the real learner list arrives:
 *   1 administrator, 2 proctors, 16 dummy learners, the question bank and 7 exams (one with every question format, including coding)
 *   (one live today, so a learner can sit it straight away).
 *
 *   node scripts/seed.mjs
 *
 * Needs SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY, from the
 * environment or from .env.local / .env. Run it on your own machine only: the
 * service-role key bypasses row level security. Safe to run again (it updates).
 *
 * Every account gets a temporary password and must choose its own at first sign-in.
 * Override the temporary passwords with SEED_ADMIN_PASSWORD, SEED_PROCTOR_PASSWORD,
 * SEED_LEARNER_PASSWORD.
 */
import { createClient } from '@supabase/supabase-js';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const f of ['.env.local', '.env']) {
  const p = join(root, f);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY first (see .env.example).');
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const data = JSON.parse(readFileSync(join(root, 'scripts/seed-data.json'), 'utf8'));

const PW = {
  admin: process.env.SEED_ADMIN_PASSWORD ?? 'Admin@2026',
  proctor: process.env.SEED_PROCTOR_PASSWORD ?? 'Proctor@2026',
  learner: process.env.SEED_LEARNER_PASSWORD ?? 'Learner@2026',
};

const STAFF = [
  { full_name: 'Sam Rivera', email: 'sam.rivera@techademy.demo', role: 'admin' },
  { full_name: 'Jordan Lee', email: 'jordan.lee@techademy.demo', role: 'proctor' },
  { full_name: 'Mira Kapoor', email: 'mira.kapoor@techademy.demo', role: 'proctor' },
];

// Dummy learners with exactly the fields of the real learner record.
const NAMES = ['Alex Morgan', 'Aarav Patel', 'Bea Thompson', 'Chen Wei', 'Daniela Cruz', 'Elif Yilmaz', 'Farah Hassan', 'Gabriel Costa',
  'Hana Suzuki', 'Ivan Petrov', 'Jaya Nair', 'Kofi Mensah', 'Lucia Romano', 'Mateo Silva', 'Nadia Karim', 'Oscar Lindqvist'];
const LEARNERS = NAMES.map((full_name, i) => ({
  learner_id: `TL-2026-${String(i + 1).padStart(4, '0')}`,
  full_name,
  email: full_name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, '').replace(' ', '.') + '@learner.demo',
  phone: String(9876500000 + i * 137).slice(0, 10),
  batch: i < 12 ? 'CC-2026-B4' : 'CC-2026-B5',
}));

async function allUsers() {
  const out = [];
  for (let page = 1; ; page++) {
    const { data: d, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    out.push(...d.users);
    if (d.users.length < 1000) return out;
  }
}

async function ensureUser(email, password, meta) {
  const found = existing.find((u) => u.email === email);
  if (found) return found.id;
  const { data: d, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta });
  if (error) throw new Error(`${email}: ${error.message}`);
  return d.user.id;
}

const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };

const existing = await allUsers();
const ids = {};
for (const s of STAFF) {
  const id = await ensureUser(s.email, PW[s.role], { full_name: s.full_name, role: s.role });
  must(await db.from('staff').upsert({ user_id: id, ...s, must_change_password: true }, { onConflict: 'user_id', ignoreDuplicates: true }), 'staff ' + s.email);
  ids[s.email] = id;
}
for (const l of LEARNERS) {
  const id = await ensureUser(l.email, PW.learner, { full_name: l.full_name, role: 'learner' });
  must(await db.from('learners').upsert({ user_id: id, ...l, must_change_password: true }, { onConflict: 'user_id', ignoreDuplicates: true }), 'learner ' + l.email);
}

must(await db.from('questions').upsert(data.questions.map((q) => ({
  id: q.id, domain: q.domain, type: q.type, marks: q.marks, difficulty: q.difficulty, text: q.text, code: q.code ?? null, options: q.options, select_count: q.selectCount ?? null,
  coding: q.coding ?? null, word_limit: q.wordLimit ?? null,
}))), 'questions');
must(await db.from('answer_key').upsert(data.questions.map((q) => ({
  question_id: q.id, correct: data.answerKey[q.id] ?? [], tests: data.keyExtra?.[q.id]?.tests ?? [], model_answer: data.keyExtra?.[q.id]?.model ?? null,
}))), 'answer key');

const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
must(await db.from('exams').upsert(data.exams.map((e) => ({
  id: e.id, code: e.code, title: e.title, batch: e.batch, exam_date: day(e.dayOffset), window_start: e.windowStart, window_end: e.windowEnd,
  duration_min: e.durationMin, question_ids: e.questionIds, shuffle: e.shuffle, rules: e.rules, status: e.status, pass_mark: e.passMark,
}))), 'exams');
const proctors = STAFF.filter((s) => s.role === 'proctor').map((s) => ids[s.email]);
must(await db.from('exam_proctors').upsert(data.exams.flatMap((e) => proctors.map((proctor_id) => ({ exam_id: e.id, proctor_id }))), { ignoreDuplicates: true }), 'proctor assignments');
await db.from('audit').insert({ actor_name: 'Seed script', role: 'system', action: 'seed.load', target: `${LEARNERS.length} dummy learners`, detail: 'dummy data' });

console.log(`\nLoaded dummy data into ${url}\n`);
console.log('Sign in with (every account must choose its own password at first sign-in):');
console.table([
  ...STAFF.map((s) => ({ role: s.role, email: s.email, temporary_password: PW[s.role] })),
  ...LEARNERS.slice(0, 3).map((l) => ({ role: 'learner', email: l.email, temporary_password: PW.learner })),
  { role: 'learner', email: `… ${LEARNERS.length - 3} more (*@learner.demo)`, temporary_password: PW.learner },
]);
console.log('\nExam EX-2412 is live today for batch CC-2026-B4 (12 learners).');
