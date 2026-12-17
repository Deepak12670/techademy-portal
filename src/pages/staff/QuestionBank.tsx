import { BookOpen, Check, Download, FileUp, FlaskConical, ListPlus, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { actions, me, toast, useStore, type TestResult } from '../../lib/store';
import type { Exam, KeyExtra, Question, QType, TestCase } from '../../lib/types';
import { newQuestionId, QUESTION_CSV_TEMPLATE, QUESTION_JSON_TEMPLATE, QUESTION_TYPES, questionProblems, TRUE_FALSE, type ImportedQuestion } from '../../lib/questionImport';
import { TYPE_LABEL } from '../../../shared/grading';
import { QUESTION_FILE_ACCEPT, QUESTION_FILE_KINDS, QUESTION_TEXT_TEMPLATE, readQuestionFile } from '../../lib/questionFiles';
import { allowedLanguages, LANGUAGE_BY_ID, LANGUAGES, starterFor } from '../../../shared/languages';
import { Button, Card, Empty, Field, Modal, Pill, cx, inputCls } from '../../components/ui';

const CodeEditor = lazy(() => import('../../components/CodeEditor'));
const LETTERS = 'ABCDEF';
const selCls = inputCls.replace('w-full ', '') + ' h-9 w-auto py-1.5 text-sm';

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Exams this user may add questions to: not live yet, and (for proctors) assigned to them. */
function editableExams(exams: Exam[], userId: string, admin: boolean) {
  return exams.filter((e) => (e.status === 'draft' || e.status === 'scheduled') && (admin || e.proctorIds.includes(userId)));
}

const keySummary = (q: Question, key: string[] | undefined, extra: KeyExtra | undefined) => {
  if (q.type === 'descriptive') return extra?.model ? 'Model answer set' : 'Marked by a proctor';
  if (q.type === 'coding') return `${q.coding?.samples.length ?? 0} sample · ${extra?.tests?.length ?? 0} hidden tests`;
  if (!key?.length) return 'No key';
  if (q.type === 'truefalse') return key[0] === 'T' ? 'True' : 'False';
  if (q.type === 'numeric') return key[0] + (key[1] && +key[1] ? ` ± ${key[1]}` : '');
  if (q.type === 'fill') return key.join(' / ');
  return key.join(', ');
};

/** Question bank: every format, upload from CSV / JSON, and add questions to an exam. Used by admins and proctors. */
export function QuestionBank() {
  const s = useStore();
  const user = me(s)!;
  const admin = user.role === 'admin';
  const [q, setQ] = useState('');
  const [type, setType] = useState<QType | 'all'>('all');
  const [topic, setTopic] = useState('all');
  const [mine, setMine] = useState(false);
  const [edit, setEdit] = useState<Question | null>(null);
  const [upload, setUpload] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [toExam, setToExam] = useState('');
  const topics = useMemo(() => [...new Set(s.questions.map((x) => x.domain))].sort(), [s.questions]);
  const exams = editableExams(s.exams, user.id, admin);
  const canEdit = (x: Question) => admin || x.createdBy === user.id;
  const usedIn = (id: string) => s.exams.filter((e) => e.questionIds.includes(id));
  const rows = s.questions.filter((x) =>
    (type === 'all' || x.type === type) && (topic === 'all' || x.domain === topic) && (!mine || x.createdBy === user.id) &&
    (!q || (x.id + ' ' + x.text + ' ' + x.domain).toLowerCase().includes(q.toLowerCase())));

  const newQ = (): Question => ({ id: newQuestionId(), domain: topic !== 'all' ? topic : '', type: 'single', marks: 1, difficulty: 'Medium', text: '', options: ['A', 'B', 'C', 'D'].map((id) => ({ id, text: '' })), createdBy: user.id });
  const remove = async (x: Question) => {
    const used = usedIn(x.id);
    if (used.length) { toast({ tone: 'warning', title: 'Question is in use', body: `It is part of ${used.map((e) => e.code).join(', ')}. Remove it from those exams first.` }); return; }
    if (!window.confirm(`Delete question ${x.id}? This cannot be undone.`)) return;
    const err = await actions.deleteQuestion(x.id);
    if (err) toast({ tone: 'danger', title: 'Not deleted', body: err }); else toast({ tone: 'success', title: 'Question deleted', body: x.id });
  };
  const addPicked = async () => {
    const e = exams.find((x) => x.id === toExam);
    if (!e) { toast({ tone: 'warning', title: 'Choose an exam' }); return; }
    const err = await actions.addQuestionsToExam(e.id, picked);
    if (err) { toast({ tone: 'danger', title: 'Not added', body: err }); return; }
    toast({ tone: 'success', title: `${picked.length} question${picked.length === 1 ? '' : 's'} added`, body: `${e.code} · ${e.title}` });
    setPicked([]);
  };
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" /><input id="qb-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions" className={inputCls + ' h-9 w-60 py-1.5 pl-9 text-sm'} /></div>
        <select id="qb-type" value={type} onChange={(e) => setType(e.target.value as QType | 'all')} className={selCls}><option value="all">All formats</option>{QUESTION_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select>
        <select id="qb-domain" value={topic} onChange={(e) => setTopic(e.target.value)} className={selCls}><option value="all">All topics</option>{topics.map((d) => <option key={d}>{d}</option>)}</select>
        {!admin && <label className="flex items-center gap-1.5 text-[13px] text-ink-600"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Only mine</label>}
        <span className="text-[13px] text-ink-500">{rows.length} of {s.questions.length}</span>
        <div className="ml-auto flex gap-2">
          <Button id="qb-upload" variant="secondary" onClick={() => setUpload(true)}><Upload size={15} />Upload questions</Button>
          <Button id="qb-add" onClick={() => setEdit(newQ())}><Plus size={15} />Add question</Button>
        </div>
      </div>

      {picked.length > 0 && (
        <div className="sticky top-16 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-[13.5px] text-white shadow-lift">
          <span className="font-semibold">{picked.length} selected</span>
          {exams.length ? (
            <>
              <select id="qb-exam" value={toExam} onChange={(e) => setToExam(e.target.value)} className="h-8 rounded-md bg-white px-2 text-[13px] text-ink-900">
                <option value="">Add to exam…</option>
                {exams.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.title} ({e.status})</option>)}
              </select>
              <Button id="qb-add-to-exam" size="sm" onClick={addPicked}><ListPlus size={14} />Add</Button>
            </>
          ) : <span className="text-slate-300">No draft or scheduled exam {admin ? 'exists' : 'is assigned to you'}. Questions can be added only before an exam goes live.</span>}
          <button className="ml-auto text-slate-300 hover:text-white" onClick={() => setPicked([])}>Clear</button>
        </div>
      )}

      <Card className="divide-y divide-ink-100">
        {rows.map((x) => (
          <div key={x.id} className="flex gap-3 px-4 py-3 hover:bg-ink-50/60" data-qid={x.id}>
            <input type="checkbox" aria-label={`Select ${x.id}`} checked={picked.includes(x.id)} onChange={() => toggle(x.id)} className="mt-1 h-4 w-4 shrink-0 rounded" />
            <span className="w-20 shrink-0 truncate font-mono text-[12px] text-ink-500" title={x.id}>{x.id}</span>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-[13.5px] text-ink-800">{x.text}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                <Pill tone={x.type === 'coding' ? 'violet' : x.type === 'descriptive' ? 'amber' : 'blue'}>{TYPE_LABEL[x.type]}</Pill>
                <Pill>{x.domain}</Pill><Pill>{x.difficulty}</Pill><Pill>{x.marks} mark{x.marks === 1 ? '' : 's'}</Pill>
                {x.type === 'coding' && <Pill>{x.coding?.languages.length ? x.coding.languages.map((l) => LANGUAGE_BY_ID[l]?.label ?? l).join(', ') : 'Any language'}</Pill>}
                <Pill tone="green">{keySummary(x, s.answerKey[x.id], s.keyExtra[x.id])}</Pill>
                {usedIn(x.id).map((e) => <Pill key={e.id}>{e.code}</Pill>)}
              </div>
            </div>
            {canEdit(x) && (
              <div className="flex shrink-0 gap-1 self-start">
                <button onClick={() => setEdit(x)} className="rounded-md p-1.5 text-ink-500 hover:bg-ink-100 hover:text-ink-800" aria-label={`Edit ${x.id}`}><Pencil size={15} /></button>
                <button onClick={() => remove(x)} className="rounded-md p-1.5 text-ink-500 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${x.id}`}><Trash2 size={15} /></button>
              </div>
            )}
          </div>
        ))}
        {rows.length === 0 && <Empty icon={<BookOpen size={22} />} title="No questions match" />}
      </Card>
      <datalist id="qb-topics">{topics.map((d) => <option key={d} value={d} />)}</datalist>
      {edit && <QuestionEditor key={edit.id} q={edit} keyIds={s.answerKey[edit.id] ?? []} extra={s.keyExtra[edit.id] ?? {}} isNew={!s.questions.some((x) => x.id === edit.id)} onClose={() => setEdit(null)} />}
      {upload && <UploadQuestions exams={exams} onClose={() => setUpload(false)} />}
    </>
  );
}

/* --------------------------------- editor --------------------------------- */
function QuestionEditor({ q: init, keyIds, extra: initExtra, isNew, onClose }: { q: Question; keyIds: string[]; extra: KeyExtra; isNew: boolean; onClose: () => void }) {
  const [q, setQ] = useState<Question>(init);
  const [key, setKey] = useState<string[]>(keyIds);
  const [extra, setExtra] = useState<KeyExtra>(initExtra);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const up = (p: Partial<Question>) => setQ((x) => ({ ...x, ...p }));

  const setType = (t: QType) => {
    setKey([]);
    setQ((x) => ({
      ...x, type: t,
      options: t === 'truefalse' ? TRUE_FALSE : t === 'single' || t === 'multi' ? (x.options.length >= 2 && x.type !== 'truefalse' ? x.options : ['A', 'B', 'C', 'D'].map((id) => ({ id, text: '' }))) : [],
      coding: t === 'coding' ? (x.coding ?? { languages: [], samples: [{ input: '', output: '' }] }) : undefined,
      marks: t === 'coding' && x.marks < 5 ? 10 : t === 'descriptive' && x.marks < 3 ? 5 : x.marks,
    }));
    if (t === 'coding' && !extra.tests?.length) setExtra((e) => ({ ...e, tests: [{ input: '', output: '' }] }));
  };
  const save = async () => {
    const clean: Question = {
      ...q, domain: q.domain.trim(), text: q.text.trim(),
      selectCount: q.type === 'multi' ? key.length : undefined,
      wordLimit: q.type === 'descriptive' && q.wordLimit ? q.wordLimit : undefined,
      coding: q.type === 'coding' && q.coding ? { ...q.coding, samples: q.coding.samples.filter((t) => t.input.trim() || t.output.trim()) } : undefined,
    };
    const k = q.type === 'single' || q.type === 'multi' ? [...key].sort() : q.type === 'fill' ? key.map((x) => x.trim()).filter(Boolean) : q.type === 'numeric' ? key.map((x) => x.trim()).filter((x, i) => i === 0 || x) : q.type === 'truefalse' ? key : [];
    const ex: KeyExtra = { model: (q.type === 'descriptive' || q.type === 'coding') && extra.model?.trim() ? extra.model.trim() : undefined, tests: q.type === 'coding' ? (extra.tests ?? []).filter((t) => t.input.trim() || t.output.trim()) : [] };
    const p = questionProblems(clean, k, ex);
    setProblems(p);
    if (p.length) return;
    setBusy(true);
    const err = await actions.saveQuestions([{ question: clean, key: k, extra: ex }]);
    setBusy(false);
    if (err) { setProblems([err]); return; }
    toast({ tone: 'success', title: isNew ? 'Question added' : 'Question saved', body: clean.id });
    onClose();
  };

  return (
    <Modal open onClose={onClose} width="max-w-3xl" title={isNew ? 'New question' : `Question ${q.id}`} footer={<>
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button id="q-save" disabled={busy} onClick={save}><Check size={15} />Save question</Button>
    </>}>
      <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1 scrollbar-thin">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Format"><select id="q-type" className={inputCls} value={q.type} onChange={(e) => setType(e.target.value as QType)}>{QUESTION_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></Field>
          <Field label="Topic"><input id="q-topic" className={inputCls} value={q.domain} maxLength={40} onChange={(e) => up({ domain: e.target.value })} placeholder="e.g. Arrays" list="qb-topics" /></Field>
          <Field label="Difficulty"><select className={inputCls} value={q.difficulty} onChange={(e) => up({ difficulty: e.target.value as Question['difficulty'] })}>{['Easy', 'Medium', 'Hard'].map((d) => <option key={d}>{d}</option>)}</select></Field>
          <Field label="Marks"><input id="q-marks" type="number" min={1} max={100} className={inputCls} value={q.marks} onChange={(e) => up({ marks: +e.target.value })} /></Field>
        </div>
        <Field label={q.type === 'coding' ? 'Problem statement (input and output format, constraints)' : 'Question'}><textarea id="q-text" rows={q.type === 'coding' || q.type === 'descriptive' ? 5 : 3} className={inputCls + ' resize-y'} value={q.text} onChange={(e) => up({ text: e.target.value })} /></Field>

        {(q.type === 'single' || q.type === 'multi') && (
          <div>
            <span className="mb-1 block text-[13px] font-medium text-ink-700">Options · tick the correct {q.type === 'multi' ? 'answers (two or more)' : 'answer'}</span>
            <div className="space-y-2">
              {q.options.map((o, i) => (
                <div key={o.id} className="flex items-center gap-2">
                  <button onClick={() => setKey(q.type === 'single' ? [o.id] : key.includes(o.id) ? key.filter((k) => k !== o.id) : [...key, o.id])}
                    className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[13px] font-semibold ring-1', key.includes(o.id) ? 'bg-emerald-600 text-white ring-emerald-600' : 'text-ink-600 ring-ink-200 hover:bg-ink-50')} aria-label={`Mark ${o.id} correct`}>{key.includes(o.id) ? <Check size={15} /> : o.id}</button>
                  <input className={inputCls} value={o.text} onChange={(e) => up({ options: q.options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} placeholder={`Option ${o.id}`} aria-label={`Option ${o.id}`} />
                  {q.options.length > 2 && <button onClick={() => { up({ options: q.options.filter((_, j) => j !== i).map((x, j) => ({ ...x, id: LETTERS[j] })) }); setKey([]); }} className="rounded-md p-1.5 text-ink-400 hover:text-red-600" aria-label="Remove option"><Trash2 size={15} /></button>}
                </div>
              ))}
            </div>
            {q.options.length < 6 && <Button className="mt-2" size="sm" variant="ghost" onClick={() => up({ options: [...q.options, { id: LETTERS[q.options.length], text: '' }] })}><Plus size={14} />Add option</Button>}
          </div>
        )}

        {q.type === 'truefalse' && (
          <Field label="Correct answer">
            <div className="flex gap-2">{TRUE_FALSE.map((o) => <button key={o.id} id={'q-tf-' + o.id} onClick={() => setKey([o.id])} className={cx('h-9 rounded-lg px-5 text-sm font-semibold ring-1', key[0] === o.id ? 'bg-emerald-600 text-white ring-emerald-600' : 'text-ink-700 ring-ink-200 hover:bg-ink-50')}>{o.text}</button>)}</div>
          </Field>
        )}

        {q.type === 'fill' && (
          <Field label="Accepted answers" hint="One per line. Capitals and extra spaces are ignored when comparing.">
            <textarea id="q-accepted" rows={3} className={inputCls + ' resize-y font-mono text-[14px]'} value={key.join('\n')} onChange={(e) => setKey(e.target.value.split('\n'))} />
          </Field>
        )}

        {q.type === 'numeric' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Correct value"><input id="q-num" className={inputCls} inputMode="decimal" value={key[0] ?? ''} onChange={(e) => setKey([e.target.value, key[1] ?? ''])} placeholder="e.g. 36 or 3.14" /></Field>
            <Field label="Tolerance (±)" hint="0 = exact"><input id="q-tol" className={inputCls} inputMode="decimal" value={key[1] ?? ''} onChange={(e) => setKey([key[0] ?? '', e.target.value])} placeholder="0" /></Field>
          </div>
        )}

        {q.type === 'descriptive' && (
          <div className="grid gap-3 sm:grid-cols-[160px_1fr]">
            <Field label="Word limit" hint="Empty = no limit"><input id="q-words" type="number" min={0} className={inputCls} value={q.wordLimit ?? ''} onChange={(e) => up({ wordLimit: +e.target.value || undefined })} /></Field>
            <Field label="Model answer / marking guide" hint="Only proctors see this."><textarea id="q-model" rows={3} className={inputCls + ' resize-y'} value={extra.model ?? ''} onChange={(e) => setExtra({ ...extra, model: e.target.value })} /></Field>
          </div>
        )}

        {q.type === 'coding' && q.coding && <CodingFields q={q} setQ={setQ} extra={extra} setExtra={setExtra} />}

        {problems.length > 0 && (
          <ul className="list-disc rounded-lg bg-red-50 py-2 pl-7 pr-3 text-[13px] text-red-700" id="q-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        )}
        <p className="rounded-lg bg-ink-50 px-3 py-2 text-[12px] text-ink-600">Answers, hidden tests and model answers are stored apart from the question and are never sent to the learner's browser.</p>
      </div>
    </Modal>
  );
}

function TestList({ title, hint, list, onChange, id }: { title: string; hint: string; list: TestCase[]; onChange: (l: TestCase[]) => void; id: string }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between"><span className="text-[13px] font-medium text-ink-700">{title}</span><span className="text-[12px] text-ink-500">{hint}</span></div>
      <div className="space-y-2">
        {list.map((t, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2" data-test={`${id}-${i}`}>
            <textarea aria-label={`${title} ${i + 1} input`} rows={2} className={inputCls + ' resize-y font-mono text-[13px]'} placeholder="Input (stdin)" value={t.input} onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, input: e.target.value } : x)))} />
            <textarea aria-label={`${title} ${i + 1} output`} rows={2} className={inputCls + ' resize-y font-mono text-[13px]'} placeholder="Expected output" value={t.output} onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, output: e.target.value } : x)))} />
            <button onClick={() => onChange(list.filter((_, j) => j !== i))} className="self-start rounded-md p-1.5 text-ink-400 hover:text-red-600" aria-label="Remove test"><Trash2 size={15} /></button>
          </div>
        ))}
      </div>
      <Button id={`${id}-add`} className="mt-1" size="sm" variant="ghost" onClick={() => onChange([...list, { input: '', output: '' }])}><Plus size={14} />Add</Button>
    </div>
  );
}

function CodingFields({ q, setQ, extra, setExtra }: { q: Question; setQ: (f: (x: Question) => Question) => void; extra: KeyExtra; setExtra: (e: KeyExtra) => void }) {
  const c = q.coding!;
  const setC = (p: Partial<typeof c>) => setQ((x) => ({ ...x, coding: { ...x.coding!, ...p } }));
  const allowed = allowedLanguages(c.languages);
  const [starterLang, setStarterLang] = useState(allowed[0]?.id ?? 'python');
  const [tryLang, setTryLang] = useState(allowed.find((l) => l.id === 'python')?.id ?? allowed[0]?.id ?? 'python');
  const [code, setCode] = useState(() => starterFor(tryLang, c.starter));
  const [results, setResults] = useState<TestResult[] | null>(null);
  const [runErr, setRunErr] = useState('');
  const [running, setRunning] = useState(false);
  const toggleLang = (id: string) => setC({ languages: c.languages.includes(id) ? c.languages.filter((l) => l !== id) : [...c.languages, id] });

  const run = async () => {
    const tests = [...c.samples, ...(extra.tests ?? [])].filter((t) => t.input.trim() || t.output.trim());
    if (!tests.length) { setRunErr('Add sample or hidden tests first.'); return; }
    setRunning(true); setRunErr(''); setResults(null);
    const r = await actions.runCode({ language: tryLang, code, tests });
    setRunning(false);
    if (r.error) setRunErr(r.error); else setResults(r.results ?? []);
  };

  return (
    <div className="space-y-4 rounded-xl p-3 ring-1 ring-ink-200">
      <div>
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-[13px] font-medium text-ink-700">Languages the learner may use</span>
          <span className="text-[12px] text-ink-500">{c.languages.length ? `${c.languages.length} chosen` : 'None ticked = all languages'}</span>
        </div>
        <div className="grid max-h-40 grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto rounded-lg p-2 ring-1 ring-ink-100 scrollbar-thin sm:grid-cols-4" id="q-langs">
          {LANGUAGES.map((l) => (
            <label key={l.id} className="flex items-center gap-1.5 text-[13px] text-ink-700">
              <input type="checkbox" checked={c.languages.includes(l.id)} onChange={() => toggleLang(l.id)} />{l.label}
            </label>
          ))}
        </div>
        {c.languages.length > 0 && <button className="mt-1 text-[12px] font-medium text-brand-700 hover:underline" onClick={() => setC({ languages: [] })}>Allow all languages</button>}
      </div>

      <div>
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[13px] font-medium text-ink-700">Starter code (optional)</span>
          <select value={starterLang} onChange={(e) => setStarterLang(e.target.value)} className="h-7 rounded-md bg-white px-1.5 text-[12.5px] ring-1 ring-ink-200">{allowed.map((l) => <option key={l.id} value={l.id}>{l.label}{c.starter?.[l.id] ? ' ✓' : ''}</option>)}</select>
          <span className="text-[12px] text-ink-500">Empty = the default template for that language</span>
        </div>
        <textarea aria-label="Starter code" rows={4} spellCheck={false} className="w-full resize-y rounded-lg bg-black p-2.5 font-mono text-[12.5px] text-slate-100 outline-none ring-1 ring-ink-300 focus:ring-2 focus:ring-brand-500" placeholder={starterFor(starterLang)}
          value={c.starter?.[starterLang] ?? ''} onChange={(e) => { const st = { ...c.starter }; if (e.target.value.trim()) st[starterLang] = e.target.value; else delete st[starterLang]; setC({ starter: Object.keys(st).length ? st : undefined }); }} />
      </div>

      <TestList id="q-samples" title="Sample tests" hint="Shown to the learner; “Run” checks these" list={c.samples} onChange={(samples) => setC({ samples })} />
      <TestList id="q-tests" title="Hidden tests" hint="Used for marks: marks × passed ÷ total" list={extra.tests ?? []} onChange={(tests) => setExtra({ ...extra, tests })} />
      <Field label="Reference solution / notes for proctors (optional)"><textarea rows={2} className={inputCls + ' resize-y font-mono text-[13px]'} value={extra.model ?? ''} onChange={(e) => setExtra({ ...extra, model: e.target.value })} /></Field>

      <div className="rounded-lg bg-ink-50 p-2.5">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1 text-[13px] font-semibold text-ink-800"><FlaskConical size={14} />Test a solution</span>
          <select value={tryLang} onChange={(e) => { setTryLang(e.target.value); setCode(starterFor(e.target.value, c.starter)); setResults(null); }} className="h-7 rounded-md bg-white px-1.5 text-[12.5px] ring-1 ring-ink-200">{allowed.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select>
          <Button id="q-try" size="sm" className="ml-auto" disabled={running} onClick={run}>{running ? 'Running…' : 'Run against all tests'}</Button>
        </div>
        <div className="h-56 overflow-hidden rounded-lg">
          <Suspense fallback={<div className="h-full bg-black" />}><CodeEditor value={code} language={tryLang} onChange={setCode} label="Solution" /></Suspense>
        </div>
        {runErr && <p className="mt-2 text-[13px] text-red-600">{runErr}</p>}
        {results && (
          <div className="mt-2 flex flex-wrap gap-1" id="q-try-results">
            {results.map((r, i) => <Pill key={i} tone={r.passed ? 'green' : 'red'}>{i < c.samples.length ? `Sample ${i + 1}` : `Hidden ${i - c.samples.length + 1}`}: {r.passed ? 'passed' : r.status === 'ok' ? `got “${r.stdout.trim().slice(0, 30)}”` : r.statusText ?? r.status}</Pill>)}
            <span className="text-[12.5px] font-medium text-ink-700">{results.filter((r) => r.passed).length} of {results.length} passed</span>
          </div>
        )}
      </div>
    </div>
  );
}

/* --------------------------------- upload --------------------------------- */
function UploadQuestions({ exams, onClose }: { exams: Exam[]; onClose: () => void }) {
  const user = me()!;
  const [file, setFile] = useState('');
  const [items, setItems] = useState<ImportedQuestion[]>([]);
  const [toExam, setToExam] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [reading, setReading] = useState(false);
  const [drag, setDrag] = useState(false);
  const good = items.filter((x) => !x.problems.length);
  const bad = items.length - good.length;

  const read = async (f: File | undefined) => {
    if (!f) return;
    setErr(''); setNote(''); setItems([]); setFile(f.name); setReading(true);
    const r = await readQuestionFile(f);
    setReading(false);
    if (r.error) { setErr(r.error); return; }
    const list = r.items;
    if (!list.length) { setErr('No questions found in the file.'); return; }
    if (list.length > 500) { setErr('At most 500 questions per upload. Split the file.'); return; }
    setNote(r.note ?? '');
    setItems(list.map((x) => ({ ...x, question: { ...x.question, createdBy: user.id } })));
  };
  const save = async () => {
    if (!good.length) return;
    setBusy(true);
    const e = await actions.saveQuestions(good.map((x) => ({ question: x.question, key: x.key, extra: x.extra })));
    if (e) { setBusy(false); setErr(e); return; }
    let added = '';
    if (toExam) {
      const ex = exams.find((x) => x.id === toExam);
      const e2 = await actions.addQuestionsToExam(toExam, good.map((x) => x.question.id));
      if (e2) { setBusy(false); setErr(`Questions saved, but not added to the exam: ${e2}`); return; }
      added = ` and added to ${ex?.code}`;
    }
    setBusy(false);
    toast({ tone: 'success', title: `${good.length} question${good.length === 1 ? '' : 's'} saved${added}`, body: bad ? `${bad} row${bad === 1 ? '' : 's'} with problems were skipped.` : undefined });
    onClose();
  };

  return (
    <Modal open onClose={onClose} width="max-w-4xl" title="Upload questions" footer={<>
      {items.length > 0 && <span className="mr-auto self-center text-[13px] text-ink-600">{good.length} ready{bad ? ` · ${bad} with problems (skipped)` : ''}</span>}
      <Button variant="secondary" onClick={onClose}>Cancel</Button>
      <Button id="qb-import" disabled={!good.length || busy} onClick={save}><Check size={15} />Save {good.length || ''} question{good.length === 1 ? '' : 's'}</Button>
    </>}>
      <div className="space-y-3">
        <div className="rounded-lg bg-ink-50 p-3 text-[13px] text-ink-700">
          <p>Upload <b>{QUESTION_FILE_KINDS}</b>. Every question format is supported: single choice, multiple choice, true/false, fill in the blank, numeric, descriptive and coding. You check every question in the preview before anything is saved.</p>
          <p className="mt-1"><b>Word, PDF, text, web page:</b> number each question (1. 2. 3.), put options on their own lines as <code className="rounded bg-white px-1">A)</code> <code className="rounded bg-white px-1">B)</code>, and add a line <code className="rounded bg-white px-1">Answer: B</code>. The format is worked out by itself; see the text template for written and coding questions.</p>
          <p className="mt-1"><b>Excel, CSV, tables in Word or a web page:</b> one question per row; the first row names the columns. Several correct answers are separated with <code className="rounded bg-white px-1">|</code> (e.g. <code className="rounded bg-white px-1">A|C</code>); for coding, several tests in one cell are separated by a line with only <code className="rounded bg-white px-1">---</code>. Leave <i>languages</i> empty to allow every language, or list ids such as <code className="rounded bg-white px-1">python|java|cpp</code>.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => download('questions-template.csv', QUESTION_CSV_TEMPLATE, 'text/csv')}><Download size={14} />Excel / CSV template</Button>
            <Button size="sm" variant="secondary" onClick={() => download('questions-template.txt', QUESTION_TEXT_TEMPLATE, 'text/plain')}><Download size={14} />Word / PDF / text template</Button>
            <Button size="sm" variant="secondary" onClick={() => download('questions-template.json', QUESTION_JSON_TEMPLATE, 'application/json')}><Download size={14} />JSON template</Button>
          </div>
        </div>
        <label onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void read(e.dataTransfer.files?.[0]); }}
          className={cx('flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center text-[14px] text-ink-600 hover:border-brand-400 hover:bg-brand-50/30', drag ? 'border-brand-500 bg-brand-50/50' : 'border-ink-200')}>
          <span className="flex items-center gap-2"><FileUp size={18} />{reading ? <span>Reading <b>{file}</b>…</span> : file ? <span><b>{file}</b> · choose another file</span> : 'Choose a file, or drop it here'}</span>
          <span className="text-[12px] text-ink-500">.xlsx · .csv · .tsv · .docx · .pdf · .html · .txt · .md · .json · .xml (Moodle)</span>
          <input id="qb-file" type="file" accept={QUESTION_FILE_ACCEPT} className="sr-only" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {err && <p className="rounded-lg bg-red-50 p-2 text-[13px] text-red-700" id="qb-err">{err}</p>}
        {note && <p className="rounded-lg bg-amber-50 p-2 text-[13px] text-amber-800" id="qb-note">{note}</p>}
        {items.length > 0 && (
          <>
            <div className="max-h-[40vh] overflow-auto rounded-lg ring-1 ring-ink-200 scrollbar-thin">
              <table className="w-full text-left text-[13px]" id="qb-preview">
                <thead className="sticky top-0 bg-ink-50 text-[12px] text-ink-500"><tr><th className="px-2 py-1.5">Row</th><th className="px-2 py-1.5">Format</th><th className="px-2 py-1.5">Topic</th><th className="px-2 py-1.5">Marks</th><th className="px-2 py-1.5">Question</th><th className="px-2 py-1.5">Answer / check</th></tr></thead>
                <tbody className="divide-y divide-ink-100">
                  {items.map((x, i) => (
                    <tr key={i} className={x.problems.length ? 'bg-red-50/60' : ''}>
                      <td className="px-2 py-1.5 font-mono text-ink-500">{x.line}</td>
                      <td className="px-2 py-1.5">{TYPE_LABEL[x.question.type] ?? x.question.type}</td>
                      <td className="px-2 py-1.5">{x.question.domain}</td>
                      <td className="px-2 py-1.5">{x.question.marks}</td>
                      <td className="max-w-[320px] px-2 py-1.5"><span className="line-clamp-2">{x.question.text || <i className="text-ink-400">empty</i>}</span></td>
                      <td className="px-2 py-1.5">{x.problems.length ? <span className="text-red-700">{x.problems.join('; ')}</span> : <span className="text-emerald-700">{keySummary(x.question, x.key, x.extra)}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {exams.length > 0 && (
              <label className="flex items-center gap-2 text-[13.5px] text-ink-700">Also add them to
                <select id="qb-upload-exam" value={toExam} onChange={(e) => setToExam(e.target.value)} className={selCls}>
                  <option value="">— no exam (question bank only) —</option>
                  {exams.map((e) => <option key={e.id} value={e.id}>{e.code} · {e.title} ({e.status})</option>)}
                </select>
              </label>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
