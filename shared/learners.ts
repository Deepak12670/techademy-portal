/**
 * The learner record, and the rules for loading it from a CSV file.
 * Used by the admin screen (to check a file before upload) and by the
 * server function that creates the accounts (which checks again).
 *
 * Fields, exactly as the learner list is supplied:
 *   Learner ID   as printed on the ID card
 *   Full name    as on the ID card
 *   Email        the login ID
 *   Phone        10 digits
 *   Batch
 *   Password     set by the admin; the learner changes it after the first sign-in
 *   Photo        optional; file name of an image uploaded with the CSV, used for the identity check
 */
export interface LearnerInput {
  learner_id: string;
  full_name: string;
  email: string;
  phone: string;
  batch: string;
  password: string;
  photo?: string;
}

export const LEARNER_COLUMNS = ['learner_id', 'full_name', 'email', 'phone', 'batch', 'password', 'photo'] as const;

/** Header spellings accepted in the CSV (case, spaces and punctuation are ignored). */
const ALIASES: Record<string, (typeof LEARNER_COLUMNS)[number]> = {
  learner_id: 'learner_id', learnerid: 'learner_id', id: 'learner_id', id_card_number: 'learner_id', learner_id_as_printed_on_the_id_card: 'learner_id',
  full_name: 'full_name', fullname: 'full_name', name: 'full_name', full_name_as_on_the_id_card: 'full_name',
  email: 'email', email_id: 'email', e_mail: 'email', login_id: 'email',
  phone: 'phone', phone_number: 'phone', mobile: 'phone', mobile_number: 'phone',
  batch: 'batch', batch_code: 'batch',
  password: 'password', initial_password: 'password', temporary_password: 'password',
  photo: 'photo', photo_file: 'photo', photo_filename: 'photo', image: 'photo',
};

export function normaliseHeader(h: string) {
  const k = h.replace(/^﻿/, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return ALIASES[k] ?? null;
}

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  return rows;
}

/** Keeps digits; accepts +91 / 0 prefixes on a 10-digit number. */
export function normalisePhone(p: string) {
  let d = String(p ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

export function passwordProblems(pw: string, email?: string): string[] {
  const out: string[] = [];
  if ((pw ?? '').length < 8) out.push('password must be at least 8 characters');
  if (!/[a-z]/i.test(pw ?? '') || !/\d/.test(pw ?? '')) out.push('password needs a letter and a number');
  if (email && pw && pw.toLowerCase() === email.toLowerCase()) out.push('password must not be the email address');
  if ((pw ?? '').length > 72) out.push('password must be at most 72 characters');
  return out;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normaliseLearner(r: Partial<Record<string, unknown>>): LearnerInput {
  const str = (v: unknown) => String(v ?? '').trim();
  return {
    learner_id: str(r.learner_id).toUpperCase(),
    full_name: str(r.full_name).replace(/\s+/g, ' '),
    email: str(r.email).toLowerCase(),
    phone: normalisePhone(str(r.phone)),
    batch: str(r.batch).toUpperCase(),
    password: String(r.password ?? ''),
    photo: str(r.photo) || undefined,
  };
}

/** Problems with one learner record; empty when it can be loaded. `requirePassword` is false when updating an existing account. */
export function learnerProblems(l: LearnerInput, requirePassword = true): string[] {
  const out: string[] = [];
  if (!l.learner_id) out.push('Learner ID is missing');
  else if (l.learner_id.length > 40) out.push('Learner ID is longer than 40 characters');
  if (!l.full_name) out.push('full name is missing');
  else if (l.full_name.length > 120) out.push('full name is longer than 120 characters');
  if (!EMAIL.test(l.email)) out.push('email is not valid');
  if (!/^\d{10}$/.test(l.phone)) out.push('phone must be 10 digits');
  if (!l.batch) out.push('batch is missing');
  if (requirePassword || l.password) out.push(...passwordProblems(l.password, l.email));
  return out;
}

export interface CsvCheck {
  rows: { line: number; learner: LearnerInput; problems: string[] }[];
  missingColumns: string[];
  unknownColumns: string[];
}

/** Reads a learner CSV and checks every row, including duplicates inside the file. */
export function checkLearnerCsv(text: string): CsvCheck {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], missingColumns: [...LEARNER_COLUMNS].filter((c) => c !== 'photo'), unknownColumns: [] };
  const header = table[0].map(normaliseHeader);
  const unknownColumns = table[0].filter((_, i) => !header[i]).map((h) => h.trim()).filter(Boolean);
  const missingColumns = LEARNER_COLUMNS.filter((c) => c !== 'photo' && !header.includes(c));
  const seenEmail = new Map<string, number>(), seenId = new Map<string, number>();
  const rows = table.slice(1).map((cells, i) => {
    const raw: Record<string, string> = {};
    header.forEach((h, j) => { if (h) raw[h] = cells[j] ?? ''; });
    const learner = normaliseLearner(raw);
    const problems = learnerProblems(learner);
    const line = i + 2;
    if (learner.email) {
      if (seenEmail.has(learner.email)) problems.push(`same email as line ${seenEmail.get(learner.email)}`);
      else seenEmail.set(learner.email, line);
    }
    if (learner.learner_id) {
      if (seenId.has(learner.learner_id)) problems.push(`same Learner ID as line ${seenId.get(learner.learner_id)}`);
      else seenId.set(learner.learner_id, line);
    }
    return { line, learner, problems };
  });
  return { rows, missingColumns, unknownColumns };
}

export const LEARNER_CSV_TEMPLATE =
  'learner_id,full_name,email,phone,batch,password,photo\n' +
  'TL-2026-0001,Ananya Sharma,ananya.sharma@example.com,9876543210,CC-2026-B4,Welcome@2026,TL-2026-0001.jpg\n';
