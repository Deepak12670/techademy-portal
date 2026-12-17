/**
 * Bulk question upload: a CSV (opens in Excel / Google Sheets) or a JSON file.
 * Every question format is supported. Checked in the browser before anything is saved.
 */
import { parseCsv } from '../../shared/learners';
import { LANGUAGE_BY_ID } from '../../shared/languages';
import type { KeyExtra, Question, QType, TestCase } from './types';

export const QUESTION_TYPES: QType[] = ['single', 'multi', 'truefalse', 'fill', 'numeric', 'descriptive', 'coding'];
const TYPE_ALIASES: Record<string, QType> = {
  single: 'single', mcq: 'single', 'single choice': 'single', multi: 'multi', multiple: 'multi', 'multiple choice': 'multi', msq: 'multi',
  truefalse: 'truefalse', 'true/false': 'truefalse', 'true false': 'truefalse', tf: 'truefalse', boolean: 'truefalse',
  fill: 'fill', 'fill in the blank': 'fill', blank: 'fill', short: 'fill', numeric: 'numeric', number: 'numeric', integer: 'numeric',
  descriptive: 'descriptive', essay: 'descriptive', long: 'descriptive', subjective: 'descriptive', coding: 'coding', code: 'coding', program: 'coding', programming: 'coding',
};

export interface ImportedQuestion { line: number | string; question: Question; key: string[]; extra: KeyExtra; problems: string[] }

export const TRUE_FALSE = [{ id: 'T', text: 'True' }, { id: 'F', text: 'False' }];
const LETTERS = 'ABCDEF';
const split = (s: unknown) => String(s ?? '').split('|').map((x) => x.trim()).filter(Boolean);
/** Several tests in one cell: separated by a line holding only "---". */
const blocks = (s: unknown) => String(s ?? '').replace(/\r\n?/g, '\n').split(/\n-{3,}\n/).map((x) => x.replace(/^\n+|\n+$/g, ''));

export function newQuestionId(i = 0) {
  return 'Q' + (Date.now() + i).toString(36).toUpperCase().slice(-6) + Math.floor(Math.random() * 36).toString(36).toUpperCase();
}

/** Checks one question; returns the problems in plain words (empty = fine). */
export function questionProblems(q: Question, key: string[], extra: KeyExtra): string[] {
  const p: string[] = [];
  if (!QUESTION_TYPES.includes(q.type)) p.push(`type must be one of ${QUESTION_TYPES.join(', ')}`);
  if (!q.text.trim()) p.push('question text is empty');
  if (!(q.marks > 0 && q.marks <= 100)) p.push('marks must be between 1 and 100');
  if (!['Easy', 'Medium', 'Hard'].includes(q.difficulty)) p.push('difficulty must be Easy, Medium or Hard');
  if (!q.domain.trim()) p.push('topic is empty');
  if (q.type === 'single' || q.type === 'multi') {
    if (q.options.length < 2) p.push('needs at least 2 options');
    if (q.options.some((o) => !o.text.trim())) p.push('an option is empty');
    const ids = q.options.map((o) => o.id);
    if (key.some((k) => !ids.includes(k))) p.push(`answer must be option letters (${ids.join(', ')})`);
    if (q.type === 'single' && key.length !== 1) p.push('single choice needs exactly one correct option');
    if (q.type === 'multi' && key.length < 2) p.push('multiple choice needs at least two correct options');
  }
  if (q.type === 'truefalse' && !(key.length === 1 && ['T', 'F'].includes(key[0]))) p.push('answer must be True or False');
  if (q.type === 'fill' && !key.length) p.push('give at least one accepted answer');
  if (q.type === 'numeric') {
    if (!/^-?\d+(\.\d+)?$/.test(key[0] ?? '')) p.push('answer must be a number');
    if (key[1] && !/^\d+(\.\d+)?$/.test(key[1])) p.push('tolerance must be a positive number');
  }
  if (q.type === 'coding') {
    const bad = (q.coding?.languages ?? []).filter((l) => !LANGUAGE_BY_ID[l]);
    if (bad.length) p.push(`unknown language: ${bad.join(', ')}`);
    if (!q.coding?.samples.length) p.push('give at least one sample test (input and expected output)');
    if (!extra.tests?.length) p.push('give at least one hidden test for grading');
  }
  return p;
}

/** One row (CSV) or object (JSON) to a question. Column names are case-insensitive. */
export function fromRecord(r: Record<string, unknown>, line: number, i: number): ImportedQuestion {
  const g = (k: string) => String(r[k] ?? '').trim();
  const opts = Array.isArray(r.options) ? (r.options as unknown[]).map(String).filter((x) => x.trim()) : LETTERS.split('').map((l) => g('option_' + l.toLowerCase())).filter(Boolean);
  let ans = Array.isArray(r.answer) ? (r.answer as unknown[]).map((x) => String(x).trim()).filter(Boolean) : split(r.answer);
  // "A, C" or "A;C" or "AC" → letters; "2" → B; the option's own text → its letter
  if (opts.length && ans.length === 1) {
    const parts = ans[0].split(/\s*[,;&/]\s*|\s+and\s+/i).map((x) => x.trim().replace(/^\(?([A-Fa-f])[).]?$/, '$1')).filter(Boolean);
    if (parts.length > 1 && parts.every((x) => /^[A-Fa-f]$/.test(x))) ans = parts;
    else if (/^[A-Fa-f]{2,6}$/.test(ans[0]) && opts.length >= ans[0].length && !opts.some((o) => o.toLowerCase() === ans[0].toLowerCase())) ans = ans[0].split('');
  }
  if (opts.length) ans = ans.map((a) => {
    const m = /^\(?([A-Fa-f])[).]?$/.exec(a); if (m) return m[1].toUpperCase();
    if (/^[1-6]$/.test(a) && +a <= opts.length) return LETTERS[+a - 1];
    const j = opts.findIndex((o) => o.trim().toLowerCase() === a.toLowerCase()); return j >= 0 ? LETTERS[j] : a;
  });
  // no "type" given: work it out from what the row has
  const given = g('type').toLowerCase();
  const isTF = (a: string[]) => a.length === 1 && /^(t|f|true|false|yes|no)$/i.test(a[0]);
  const type: QType = TYPE_ALIASES[given] ?? (given ? (given as QType)
    : r.tests || r.samples || g('test_inputs') || g('sample_input') ? 'coding'
    : opts.length ? (opts.length === 2 && opts.every((o) => /^(true|false)$/i.test(o.trim())) ? 'truefalse' : ans.length > 1 ? 'multi' : 'single')
    : isTF(ans) ? 'truefalse' : ans.length && /^-?\d+(\.\d+)?$/.test(ans[0]) ? 'numeric' : ans.length ? 'fill' : 'descriptive');
  if (type === 'truefalse' && opts.length === 2 && ans.length === 1 && /^[AB]$/.test(ans[0])) ans = [opts[ans[0] === 'A' ? 0 : 1]];
  const diff = g('difficulty') ? g('difficulty')[0].toUpperCase() + g('difficulty').slice(1).toLowerCase() : 'Medium';
  const question: Question = {
    id: g('id') || newQuestionId(i), domain: g('topic') || g('domain') || 'General', type, marks: Number(g('marks') || (type === 'coding' ? 10 : type === 'descriptive' ? 5 : 1)),
    difficulty: diff as Question['difficulty'], text: g('question') || g('text'), options: [],
  };
  let key: string[] = [];
  const extra: KeyExtra = {};
  if (type === 'single' || type === 'multi') {
    question.options = opts.map((text, j) => ({ id: LETTERS[j], text }));
    key = ans.map((a) => a.toUpperCase()).sort();
    if (type === 'multi') question.selectCount = key.length;
  } else if (type === 'truefalse') {
    question.options = TRUE_FALSE;
    const a = (ans[0] ?? '').toLowerCase();
    key = a.startsWith('t') || a === 'yes' ? ['T'] : a.startsWith('f') || a === 'no' ? ['F'] : [];
  } else if (type === 'fill') key = ans;
  else if (type === 'numeric') key = [ans[0] ?? '', ...(g('tolerance') ? [g('tolerance')] : [])];
  else if (type === 'descriptive') {
    if (g('word_limit') || g('wordlimit')) question.wordLimit = Number(g('word_limit') || g('wordlimit'));
    if (g('model_answer') || g('modelanswer')) extra.model = g('model_answer') || g('modelanswer');
  } else if (type === 'coding') {
    const langs = Array.isArray(r.languages) ? (r.languages as unknown[]).map((x) => String(x).trim().toLowerCase()) : split(r.languages).map((x) => x.toLowerCase());
    const pairs = (ins: unknown, outs: unknown): TestCase[] => { const a = blocks(ins), b = blocks(outs); return a.map((input, j) => ({ input, output: b[j] ?? '' })).filter((t) => t.input || t.output); };
    const samples = Array.isArray(r.samples) ? (r.samples as TestCase[]) : pairs(r.sample_input, r.sample_output);
    const tests = Array.isArray(r.tests) ? (r.tests as TestCase[]) : pairs(r.test_inputs, r.test_outputs);
    const starter = typeof r.starter === 'object' && r.starter ? (r.starter as Record<string, string>) : g('starter_code') && langs.length === 1 ? { [langs[0]]: String(r.starter_code) } : undefined;
    question.coding = { languages: langs, samples, ...(starter ? { starter } : {}) };
    extra.tests = tests;
    if (g('model_answer') || g('modelanswer')) extra.model = g('model_answer') || g('modelanswer');
  }
  if (g('code_snippet')) question.code = { lang: g('code_language') || 'text', body: String(r.code_snippet) };
  return { line, question, key, extra, problems: questionProblems(question, key, extra) };
}

export function parseQuestionFile(name: string, text: string): ImportedQuestion[] {
  if (/\.json$/i.test(name) || text.trim().startsWith('[') || text.trim().startsWith('{')) {
    let data: unknown;
    try { data = JSON.parse(text); } catch (e) { return [{ line: 0, question: { id: '', domain: '', type: 'single', marks: 1, difficulty: 'Medium', text: '', options: [] }, key: [], extra: {}, problems: ['The file is not valid JSON: ' + (e as Error).message] }]; }
    const list = Array.isArray(data) ? data : (data as { questions?: unknown[] }).questions ?? [];
    return list.map((r, i) => fromRecord(Object.fromEntries(Object.entries(r as object).map(([k, v]) => [k.toLowerCase(), v])), i + 1, i));
  }
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  return rows.slice(1).filter((r) => r.some((c) => c.trim())).map((r, i) => fromRecord(Object.fromEntries(head.map((h, j) => [h, r[j] ?? ''])), i + 2, i));
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const QUESTION_CSV_COLUMNS = ['type', 'topic', 'difficulty', 'marks', 'question', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'option_f', 'answer', 'tolerance', 'word_limit', 'model_answer', 'languages', 'starter_code', 'sample_input', 'sample_output', 'test_inputs', 'test_outputs'];
const row = (o: Partial<Record<string, string>>) => QUESTION_CSV_COLUMNS.map((c) => csvCell(o[c] ?? '')).join(',');

export const QUESTION_CSV_TEMPLATE = [
  QUESTION_CSV_COLUMNS.join(','),
  row({ type: 'single', topic: 'Networking', difficulty: 'Easy', marks: '1', question: 'Which protocol resolves domain names to IP addresses?', option_a: 'DNS', option_b: 'DHCP', option_c: 'FTP', option_d: 'SMTP', answer: 'A' }),
  row({ type: 'multi', topic: 'Security', difficulty: 'Medium', marks: '2', question: 'Which TWO are examples of multi-factor authentication factors?', option_a: 'A password', option_b: 'The colour of your car', option_c: 'A code from an authenticator app', option_d: 'Your username', answer: 'A|C' }),
  row({ type: 'truefalse', topic: 'Databases', difficulty: 'Easy', marks: '1', question: 'A primary key column can contain duplicate values.', answer: 'False' }),
  row({ type: 'fill', topic: 'Linux', difficulty: 'Easy', marks: '1', question: 'The command that lists the files in a directory is ____.', answer: 'ls|ls -l' }),
  row({ type: 'numeric', topic: 'Maths', difficulty: 'Medium', marks: '2', question: 'What is 15% of 240?', answer: '36', tolerance: '0' }),
  row({ type: 'descriptive', topic: 'Cloud', difficulty: 'Medium', marks: '5', question: 'Explain the difference between scaling up and scaling out, with one example of each.', word_limit: '200', model_answer: 'Scaling up adds resources to one machine (bigger instance); scaling out adds more machines (more instances behind a load balancer).' }),
  row({ type: 'coding', topic: 'Arrays', difficulty: 'Easy', marks: '10', question: 'Read N on the first line and N integers on the second line. Print their sum.', languages: '', sample_input: '3\n1 2 3', sample_output: '6', test_inputs: '1\n5\n---\n4\n-1 -2 10 3\n---\n5\n100 200 300 400 500', test_outputs: '5\n---\n10\n---\n1500' }),
].join('\r\n') + '\r\n';

export const QUESTION_JSON_TEMPLATE = JSON.stringify([
  { type: 'single', topic: 'Networking', difficulty: 'Easy', marks: 1, question: 'Which protocol resolves domain names to IP addresses?', options: ['DNS', 'DHCP', 'FTP', 'SMTP'], answer: 'A' },
  { type: 'truefalse', topic: 'Databases', marks: 1, question: 'A primary key column can contain duplicate values.', answer: 'False' },
  { type: 'numeric', topic: 'Maths', marks: 2, question: 'What is 15% of 240?', answer: '36', tolerance: '0' },
  {
    type: 'coding', topic: 'Strings', difficulty: 'Easy', marks: 10, question: 'Read one line of text and print it reversed.',
    languages: [], samples: [{ input: 'hello', output: 'olleh' }],
    tests: [{ input: 'abc', output: 'cba' }, { input: 'racecar', output: 'racecar' }, { input: 'Techademy', output: 'ymedahceT' }],
  },
], null, 2) + '\n';
