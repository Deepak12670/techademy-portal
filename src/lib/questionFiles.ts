/**
 * Reads a question file of almost any kind into questions (checked before anything is saved):
 *   tables   .csv .tsv .xlsx, and tables inside .html / .docx  (one question per row, a header row)
 *   text     .txt .md, .pdf, .docx and .html without a table   (numbered questions, see QUESTION_TEXT_TEMPLATE)
 *   data     .json (this portal's format) and .xml (Moodle XML question export)
 * Everything runs in the browser; the file is never uploaded as it is.
 */
import { fromRecord, parseQuestionFile, type ImportedQuestion } from './questionImport';
import { parseCsv } from '../../shared/learners';

export const QUESTION_FILE_ACCEPT = '.csv,.tsv,.xlsx,.xlsm,.json,.xml,.html,.htm,.docx,.pdf,.txt,.md,.markdown,.text';
export const QUESTION_FILE_KINDS = 'Excel (.xlsx), CSV, TSV, Word (.docx), PDF, HTML, text (.txt), Markdown, JSON and Moodle XML';
export const MAX_QUESTION_FILE = 15_000_000;

export interface FileResult { items: ImportedQuestion[]; note?: string; error?: string }

const ext = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();

export async function readQuestionFile(f: File): Promise<FileResult> {
  const e = ext(f.name);
  if (f.size > MAX_QUESTION_FILE) return { items: [], error: 'The file is larger than 15 MB. Split it into smaller files.' };
  if (['xls', 'ods', 'numbers'].includes(e)) return { items: [], error: 'Old Excel (.xls), OpenDocument (.ods) and Numbers files cannot be read here. Open the file and save it as Excel (.xlsx) or CSV, then upload that.' };
  if (['doc', 'odt', 'rtf', 'pages'].includes(e)) return { items: [], error: 'Old Word (.doc), OpenDocument (.odt), RTF and Pages files cannot be read here. Open the file and save it as Word (.docx) or PDF, then upload that.' };
  if (['ppt', 'pptx', 'key', 'odp'].includes(e)) return { items: [], error: 'Slides cannot be read here. Copy the questions into a Word, text or Excel file and upload that.' };
  if (/^(png|jpe?g|gif|webp|bmp|heic|tiff?)$/.test(e)) return { items: [], error: 'Pictures of questions cannot be read. Type the questions into a Word, text or Excel file and upload that.' };
  if (/^(zip|rar|7z|gz|tar)$/.test(e)) return { items: [], error: 'Archives cannot be read. Unzip it and upload the question file inside.' };
  try {
    if (e === 'xlsx' || e === 'xlsm') return fromSheets(await readXlsx(f));
    if (e === 'docx') return fromHtml(await docxToHtml(f), 'Word file');
    if (e === 'pdf') return fromText(await pdfToText(f), 'PDF');
    const text = await f.text();
    if (e === 'json' || (!e && /^\s*[[{]/.test(text))) return { items: parseQuestionFile('x.json', text) };
    if (e === 'csv') return { items: parseQuestionFile('x.csv', text) };
    if (e === 'tsv') return fromSheets([{ name: '', rows: text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.split('\t')) }]);
    if (e === 'xml' || /^\s*<\?xml|^\s*<quiz/i.test(text)) return fromMoodleXml(text);
    if (e === 'html' || e === 'htm' || /^\s*<(!doctype html|html)/i.test(text)) return fromHtml(text, 'web page');
    return fromText(text, 'text');
  } catch (x) {
    return { items: [], error: `This file could not be read (${(x as Error).message || 'unknown error'}). If it is protected with a password, remove the password and try again.` };
  }
}

/* ---------------------------------- tables ---------------------------------- */
const HEAD_ALIASES: Record<string, string> = {
  question: 'question', question_text: 'question', questions: 'question', text: 'question', stem: 'question', problem: 'question', problem_statement: 'question', q: 'question',
  type: 'type', question_type: 'type', format: 'type', qtype: 'type', kind: 'type',
  topic: 'topic', subject: 'topic', domain: 'topic', category: 'topic', section: 'topic', chapter: 'topic', skill: 'topic',
  difficulty: 'difficulty', level: 'difficulty', difficulty_level: 'difficulty', complexity: 'difficulty',
  marks: 'marks', mark: 'marks', points: 'marks', point: 'marks', score: 'marks', weight: 'marks', weightage: 'marks', max_marks: 'marks',
  answer: 'answer', answers: 'answer', correct: 'answer', correct_answer: 'answer', correct_answers: 'answer', correct_option: 'answer', correct_options: 'answer', key: 'answer', answer_key: 'answer', right_answer: 'answer', solution: 'answer',
  tolerance: 'tolerance', margin: 'tolerance', word_limit: 'word_limit', words: 'word_limit', max_words: 'word_limit',
  model_answer: 'model_answer', explanation: 'model_answer', marking_guide: 'model_answer', reference_answer: 'model_answer', sample_answer: 'model_answer',
  languages: 'languages', language: 'languages', allowed_languages: 'languages', starter_code: 'starter_code', starter: 'starter_code', template: 'starter_code',
  sample_input: 'sample_input', sample_inputs: 'sample_input', sample_output: 'sample_output', sample_outputs: 'sample_output', example_input: 'sample_input', example_output: 'sample_output',
  test_inputs: 'test_inputs', test_input: 'test_inputs', hidden_inputs: 'test_inputs', test_outputs: 'test_outputs', test_output: 'test_outputs', expected_output: 'test_outputs', expected_outputs: 'test_outputs', hidden_outputs: 'test_outputs',
};
function headKey(h: string): string {
  const k = h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const opt = /^(?:option|opt|choice|ans|answer|alternative)_?([a-f1-6])$/.exec(k) ?? /^([a-f])$/.exec(k);
  if (opt) return 'option_' + (/\d/.test(opt[1]) ? 'abcdef'[+opt[1] - 1] : opt[1]);
  return HEAD_ALIASES[k] ?? k;
}
type Sheet = { name: string; rows: string[][] };
function fromSheets(sheets: Sheet[]): FileResult {
  const items: ImportedQuestion[] = [];
  const skipped: string[] = [];
  for (const sh of sheets) {
    const rows = sh.rows.map((r) => r.map((c) => String(c ?? '')));
    const h = rows.findIndex((r) => r.map(headKey).includes('question'));
    if (h < 0) { if (rows.some((r) => r.some((c) => c.trim()))) skipped.push(sh.name || 'the table'); continue; }
    const head = rows[h].map(headKey);
    rows.slice(h + 1).forEach((r, j) => {
      if (!r.some((c) => c.trim())) return;
      const rec: Record<string, unknown> = Object.fromEntries(head.map((k, c) => [k, r[c] ?? '']));
      const it = fromRecord(rec, h + j + 2, items.length);
      items.push(sheets.length > 1 && sh.name ? { ...it, line: `${sh.name} · ${it.line}` } : it);
    });
  }
  const note = skipped.length ? `Skipped ${skipped.join(', ')}: no column called “question”.` : undefined;
  if (!items.length) return { items, error: 'No questions found. The first row of the table must name the columns, with one called “question” (see the Excel / CSV template).' };
  return { items, note };
}

async function readXlsx(f: File): Promise<Sheet[]> {
  const { default: readXlsxFile } = await import('read-excel-file/browser');
  const sheets = await readXlsxFile(f);
  return sheets.map((s) => ({ name: s.sheet, rows: s.data.map((r) => r.map((c) => (c == null ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)))) }));
}

/* ------------------------------- html / word ------------------------------- */
async function docxToHtml(f: File): Promise<string> {
  const mammoth = (await import('mammoth/mammoth.browser.min.js')).default as { convertToHtml: (i: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> };
  return (await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() })).value;
}
/** Text of an element with line breaks kept (paragraphs, list items, <br>). */
function blockText(el: Element): string {
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === 3) { out.push((n.textContent ?? '').replace(/\s+/g, ' ')); return; }
    if (n.nodeType !== 1) return;
    const tag = (n as Element).tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'head') return;
    if (tag === 'br') { out.push('\n'); return; }
    if (tag === 'pre') { out.push('\n' + (n.textContent ?? '') + '\n'); return; }
    const block = /^(p|div|li|h[1-6]|tr|table|ul|ol|section|article|blockquote|dt|dd)$/.test(tag);
    if (block) out.push('\n');
    if (/^h[1-6]$/.test(tag)) out.push('# ');
    if (tag === 'li' && (n.parentElement?.tagName === 'OL')) out.push(`${[...n.parentElement.children].indexOf(n as Element) + 1}. `);
    n.childNodes.forEach(walk);
    if (block) out.push('\n');
    if (tag === 'td' || tag === 'th') out.push('\t');
  };
  walk(el);
  return out.join('').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function fromHtml(html: string, what: string): FileResult {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const tables = [...doc.querySelectorAll('table')].map((t, i) => ({
    name: doc.querySelectorAll('table').length > 1 ? `Table ${i + 1}` : '',
    rows: [...t.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('th,td')].map((c) => blockText(c))),
  }));
  const withHead = tables.filter((t) => t.rows.some((r) => r.map(headKey).includes('question')));
  if (withHead.length) return fromSheets(withHead);
  return fromText(blockText(doc.body), what);
}

/* ----------------------------------- pdf ----------------------------------- */
async function pdfToText(f: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  // run pdf.js on this page (no separate worker file to load)
  (globalThis as unknown as { pdfjsWorker?: unknown }).pdfjsWorker ??= await import('pdfjs-dist/build/pdf.worker.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, 300); p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    let line = '', lastY: number | null = null;
    const lines: string[] = [];
    for (const it of tc.items as { str: string; hasEOL?: boolean; transform: number[] }[]) {
      const y = it.transform?.[5];
      if (lastY != null && y != null && Math.abs(y - lastY) > 2 && line) { lines.push(line); line = ''; }
      line += it.str;
      if (it.hasEOL) { lines.push(line); line = ''; }
      lastY = y ?? lastY;
    }
    if (line) lines.push(line);
    pages.push(lines.map((l) => l.replace(/\s+/g, ' ').trim()).join('\n'));
  }
  await task.destroy();
  const text = pages.join('\n\n');
  if (!text.replace(/\s/g, '')) throw new Error('the PDF has no text in it; it may be a scan. Use a PDF made from a document, or a Word file');
  return text;
}

/* ------------------------------ plain text ------------------------------ */
const LABEL = /^(type|question type|format|topic|subject|category|domain|marks?|points?|difficulty|level|answers?|ans|correct answers?|correct options?|correct|key|answer key|tolerance|word limit|max words|model answer|marking guide|explanation|languages?|allowed languages|starter code|sample input|sample output|example input|example output|test input|test output|hidden input|hidden output|expected output|input|output)\s*[:=]\s*(.*)$/i;
const MULTILINE = /^(model answer|marking guide|explanation|starter code|sample input|sample output|example input|example output|test input|test output|hidden input|hidden output|expected output|input|output)$/i;
const OPTION = /^(?:\(?([A-Fa-f])[).:\]]|\[([A-Fa-f])\])\s+(.+)$/;
const NUMBERED = /^(?:Q(?:uestion)?\s*\.?\s*)?(\d{1,3})\s*[.):\]-]\s*(.*)$|^Q(?:uestion)?\s*(\d{1,3})\s*$/i;

/** Questions written as text: numbered, options A) B) …, then "Answer: B". See QUESTION_TEXT_TEMPLATE. */
export function parseQuestionText(raw: string): { items: ImportedQuestion[]; skipped: number } {
  let headings = 0;
  const lines = raw.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n')
    .map((l) => l.replace(/^\s*[-*•]\s+(?=\(?[A-Fa-f][).])/, '').replace(/\*\*/g, '').replace(/\s+$/, ''));
  // 1) cut into blocks: a numbered line starts a question; so does a blank line after an answer
  const blocks: string[][] = [];
  let cur: string[] = [];
  let sawAnswer = false, inCode = false;
  const push = () => { if (cur.some((l) => l.trim())) blocks.push(cur); cur = []; sawAnswer = false; };
  for (const l of lines) {
    const t = l.trim();
    if (t.startsWith('```')) { inCode = !inCode; continue; }
    if (inCode) { cur.push(l); continue; }
    if (/^#{1,6}\s+/.test(t) && !(NUMBERED.test(t.replace(/^#+\s+/, '')))) { push(); headings++; continue; } // a heading is never part of a question
    if (/^#{1,6}\s+/.test(t)) { push(); cur.push(t.replace(/^#+\s+/, '')); continue; }
    const num = NUMBERED.exec(t);
    if (num && !OPTION.test(t) && !(cur.length && /^(input|output|sample|test|expected|starter)/i.test(cur[cur.length - 1]?.trim() ?? '') && !LABEL.test(t))) {
      // "1." only starts a question when it is not part of a multi-line sample / test
      const lastLabel = [...cur].reverse().find((x) => LABEL.test(x.trim()));
      const inMulti = lastLabel && MULTILINE.test(LABEL.exec(lastLabel.trim())![1]) && !LABEL.exec(lastLabel.trim())![2] && !sawAnswer;
      if (!inMulti) { push(); cur.push(t); continue; }
    }
    if (!t) { if (sawAnswer) push(); else if (cur.length) cur.push(''); continue; }
    if (/^(answers?|ans|correct answers?|correct|key)\s*[:=]/i.test(t)) sawAnswer = true;
    cur.push(l);
  }
  push();

  // 2) each block to a record
  const items: ImportedQuestion[] = [];
  let skipped = 0;
  for (const b of blocks) {
    const rec: Record<string, unknown> = {};
    const qText: string[] = [];
    const options: string[] = [];
    const starred: string[] = [];
    const samples: { input: string; output: string }[] = [];
    const tests: { input: string; output: string }[] = [];
    let label: string | null = null;
    let buf: string[] = [];
    let numbered = false;
    const flush = () => {
      if (!label) return;
      const v = buf.join('\n').replace(/^\n+|\n+$/g, '');
      const k = label.toLowerCase();
      if (/^(sample|example) input$|^input$/.test(k)) samples.push({ input: v, output: '' });
      else if (/^(sample|example) output$|^output$/.test(k)) { const s = samples[samples.length - 1]; if (s && !s.output) s.output = v; else samples.push({ input: '', output: v }); }
      else if (/^(test|hidden) input$/.test(k)) tests.push({ input: v, output: '' });
      else if (/^(test|hidden|expected) output$/.test(k)) { const s = tests[tests.length - 1]; if (s && !s.output) s.output = v; else tests.push({ input: '', output: v }); }
      else if (/model answer|marking guide|explanation/.test(k)) rec.model_answer = v;
      else if (k === 'starter code') rec.starter_code = v;
      label = null; buf = [];
    };
    b.forEach((l, idx) => {
      const t = l.trim();
      const lab = LABEL.exec(t);
      if (lab && (idx > 0 || !NUMBERED.test(t))) {
        flush();
        const k = lab[1].toLowerCase(), v = lab[2].trim();
        if (MULTILINE.test(k)) { label = k; buf = v ? [v] : []; return; }
        if (/^(type|question type|format)$/.test(k)) rec.type = v;
        else if (/^(topic|subject|category|domain)$/.test(k)) rec.topic = v;
        else if (/^(marks?|points?)$/.test(k)) rec.marks = v.replace(/[^\d.]/g, '');
        else if (/^(difficulty|level)$/.test(k)) rec.difficulty = v;
        else if (/^(tolerance)$/.test(k)) rec.tolerance = v.replace(/^[±+-]\s*/, '');
        else if (/word limit|max words/.test(k)) rec.word_limit = v.replace(/\D/g, '');
        else if (/language/.test(k)) rec.languages = v.split(/[,|/]/).map((x) => x.trim()).filter(Boolean).join('|');
        else rec.answer = v; // answer, ans, correct, key
        return;
      }
      if (label) { buf.push(l); return; }
      const opt = OPTION.exec(t);
      if (opt && (options.length || qText.length)) {
        let text = opt[3].trim();
        const id = (opt[1] ?? opt[2]).toUpperCase();
        if (/^\*|\*$|\(correct\)$|✓$|✔$/i.test(text)) { starred.push(id); text = text.replace(/^\*\s*|\s*\*$|\s*\(correct\)$|\s*[✓✔]$/gi, ''); }
        options.push(text);
        return;
      }
      if (options.length && t && !opt) { options[options.length - 1] += ' ' + t; return; } // option text on two lines
      if (idx === 0) {
        const m = NUMBERED.exec(t);
        if (m) { numbered = true; if (m[2]) qText.push(m[2]); return; }
      }
      qText.push(l);
    });
    flush();
    rec.question = qText.join('\n').replace(/^\n+|\n+$/g, '').replace(/\n{3,}/g, '\n\n');
    if (options.length) rec.options = options;
    if (!rec.answer && starred.length) rec.answer = starred.join('|');
    if (samples.length) rec.samples = samples;
    if (tests.length) rec.tests = tests;
    if (samples.length || tests.length) rec.type ??= 'coding';
    const text = String(rec.question).trim();
    // headings, instructions and page footers are not questions
    const looksLike = numbered || options.length > 0 || rec.answer != null || rec.type != null || /\?\s*$/.test(text);
    if (!text || !looksLike) { if (text) skipped++; continue; }
    if (typeof rec.answer === 'string' && options.length) rec.answer = rec.answer.replace(/\s*\|\s*/g, '|');
    else if (typeof rec.answer === 'string' && !options.length) rec.answer = rec.answer.split(/\s*\|\s*|\s+or\s+/i).join('|');
    items.push(fromRecord(rec, items.length + 1, items.length));
  }
  return { items, skipped: skipped + headings };
}
function fromText(text: string, what: string): FileResult {
  const { items, skipped } = parseQuestionText(text);
  if (!items.length) return { items, error: `No questions found in this ${what}. Number each question (1. 2. 3.), put options on their own lines as A) B) C) D), and add a line “Answer: B”. See the text template.` };
  return { items, note: skipped ? `${skipped} heading${skipped === 1 ? '' : 's'} or instruction${skipped === 1 ? '' : 's'} that ${skipped === 1 ? 'is' : 'are'} not a question ${skipped === 1 ? 'was' : 'were'} left out.` : undefined };
}

/* ----------------------------- Moodle XML ----------------------------- */
const htmlToText = (s: string) => blockText(new DOMParser().parseFromString(s, 'text/html').body);
function fromMoodleXml(xml: string): FileResult {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return { items: [], error: 'The XML file is not valid.' };
  const qs = [...doc.querySelectorAll('question')].filter((q) => q.getAttribute('type') !== 'category');
  if (!qs.length) return { items: [], error: 'No questions found. XML files must be a Moodle XML question export (<quiz><question …>).' };
  let category = '';
  const items: ImportedQuestion[] = [];
  const unsupported: string[] = [];
  doc.querySelectorAll('question').forEach((q) => {
    const kind = q.getAttribute('type') ?? '';
    if (kind === 'category') { category = (q.querySelector('category > text')?.textContent ?? '').split('/').filter((x) => x && !/^\$\w+\$$/.test(x)).pop() ?? ''; return; }
    const txt = (sel: string) => q.querySelector(sel)?.textContent ?? '';
    const answers = [...q.querySelectorAll(':scope > answer')].map((a) => ({ text: htmlToText(a.querySelector('text')?.textContent ?? ''), fraction: Number(a.getAttribute('fraction') ?? 0), tol: a.querySelector('tolerance')?.textContent ?? '' }));
    const rec: Record<string, unknown> = { topic: category || 'General', question: htmlToText(txt('questiontext > text')), marks: txt('defaultgrade').trim() || undefined };
    if (kind === 'multichoice') { rec.options = answers.map((a) => a.text); rec.answer = answers.flatMap((a, i) => (a.fraction > 0 ? ['ABCDEF'[i]] : [])).join('|'); rec.type = txt('single').trim() === 'false' ? 'multi' : 'single'; }
    else if (kind === 'truefalse') { rec.type = 'truefalse'; rec.answer = answers.find((a) => a.fraction > 0)?.text ?? ''; }
    else if (kind === 'shortanswer') { rec.type = 'fill'; rec.answer = answers.filter((a) => a.fraction >= 100).map((a) => a.text).join('|'); }
    else if (kind === 'numerical') { const a = answers.find((x) => x.fraction >= 100) ?? answers[0]; rec.type = 'numeric'; rec.answer = a?.text ?? ''; rec.tolerance = a?.tol ?? ''; }
    else if (kind === 'essay') { rec.type = 'descriptive'; rec.model_answer = htmlToText(txt('graderinfo > text')) || undefined; }
    else { unsupported.push(kind); return; }
    items.push(fromRecord(rec, items.length + 1, items.length));
  });
  const kinds = [...new Set(unsupported)];
  return { items, note: kinds.length ? `${unsupported.length} question${unsupported.length === 1 ? '' : 's'} of a kind this portal does not have (${kinds.join(', ')}) ${unsupported.length === 1 ? 'was' : 'were'} left out.` : undefined, error: items.length ? undefined : 'No questions of a supported kind in this file.' };
}

export const QUESTION_TEXT_TEMPLATE = `Techademy question upload: text format
Use this layout in a .txt file, a Word document (.docx) or a PDF.
Number every question. Lines such as "Topic:", "Marks:" and "Type:" are optional.
The format is worked out by itself when "Type:" is left out.

1. Which protocol resolves domain names to IP addresses?
A) DNS
B) DHCP
C) FTP
D) SMTP
Answer: A
Topic: Networking
Marks: 1

2. Which TWO are multi-factor authentication factors?
A) A password
B) The colour of your car
C) A code from an authenticator app
D) Your username
Answer: A, C
Marks: 2

3. A primary key column can contain duplicate values.
Answer: False

4. The command that lists the files in a directory is ____.
Answer: ls | ls -l

5. What is 15% of 240?
Answer: 36
Tolerance: 0

6. Explain the difference between scaling up and scaling out.
Type: Descriptive
Marks: 5
Word limit: 200
Model answer: Scaling up adds resources to one machine; scaling out adds more machines.

7. Read N, then N integers on the next line. Print their sum.
Type: Coding
Marks: 10
Sample input:
3
1 2 3
Sample output:
6
Test input:
1
5
Test output:
5
Test input:
4
-1 -2 10 3
Test output:
10
`;

/* ------------------------------ plain tables ------------------------------- */
export const TABLE_FILE_ACCEPT = '.csv,.tsv,.txt,.xlsx,.xlsm';
/** The first sheet of a CSV, TSV or Excel file as rows of text. Excel dates become YYYY-MM-DD and times HH:MM. */
export async function readTable(f: File): Promise<string[][]> {
  const e = ext(f.name);
  if (f.size > MAX_QUESTION_FILE) throw new Error('The file is larger than 15 MB.');
  if (e === 'xlsx' || e === 'xlsm') {
    const { default: readXlsxFile } = await import('read-excel-file/browser');
    const sheets = await readXlsxFile(f);
    const pad = (n: number) => String(n).padStart(2, '0');
    const cell = (c: unknown): string => {
      if (c == null) return '';
      if (c instanceof Date) {
        // Excel keeps a time of day as a date on 30 Dec 1899
        if (c.getUTCFullYear() < 1901) return `${pad(c.getUTCHours())}:${pad(c.getUTCMinutes())}`;
        const t = c.getUTCHours() || c.getUTCMinutes() ? ` ${pad(c.getUTCHours())}:${pad(c.getUTCMinutes())}` : '';
        return c.toISOString().slice(0, 10) + t;
      }
      if (typeof c === 'number' && c > 0 && c < 1) { const m = Math.round(c * 1440); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; }
      return String(c);
    };
    return (sheets[0]?.data ?? []).map((r) => r.map(cell));
  }
  if (!['csv', 'tsv', 'txt', ''].includes(e)) throw new Error('Upload a CSV or Excel (.xlsx) file.');
  const text = (await f.text()).replace(/^\uFEFF/, '');
  if (e === 'tsv' || (!text.split('\n')[0].includes(',') && text.split('\n')[0].includes('\t'))) return text.split(/\r?\n/).map((l) => l.split('\t'));
  return parseCsv(text);
}
