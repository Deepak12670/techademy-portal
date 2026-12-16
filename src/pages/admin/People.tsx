import { AlertTriangle, Camera, CheckCircle2, Download, FileSpreadsheet, ImagePlus, KeyRound, Loader2, Pencil, Plus, Search, Upload, XCircle } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { actions, toast, useStore, REMOTE, type State } from '../../lib/store';
import { remote } from '../../lib/remote';
import type { User } from '../../lib/types';
import { Button, Card, Field, Modal, Pill, cx, inputCls, initials } from '../../components/ui';
import { checkLearnerCsv, learnerProblems, normaliseLearner, passwordProblems, LEARNER_CSV_TEMPLATE, type CsvCheck, type LearnerInput } from '../../../shared/learners';

/* ------------------------------ helpers ---------------------------------- */
const done = (s: State) => Object.values(s.attempts).filter((a) => a.status === 'submitted' || a.status === 'terminated');

function download(name: string, text: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const csvCell = (v: unknown) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

/** Shrinks a photo to at most 480 px (JPEG) before it is stored. */
async function resizePhoto(file: File): Promise<{ blob: Blob; dataUrl: string }> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i); i.onerror = () => rej(new Error('Not an image: ' + file.name));
    i.src = URL.createObjectURL(file);
  });
  const k = Math.min(1, 480 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  const dataUrl = c.toDataURL('image/jpeg', 0.85);
  const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.85));
  return { blob, dataUrl };
}

async function savePhoto(userId: string, file: File): Promise<string | null> {
  try {
    const { blob, dataUrl } = await resizePhoto(file);
    if (REMOTE) return await remote.uploadLearnerPhoto(userId, blob);
    actions.updateUser(userId, { photoUrl: dataUrl, photoPath: file.name });
    return null;
  } catch (e) { return (e as Error).message; }
}

interface ImportResult { email: string; learner_id: string; status: 'created' | 'updated' | 'error'; user_id?: string; error?: string }

/** Creates or updates learner accounts. Supabase: the admin API (service role, server-side). Demo: local state. */
async function importLearners(list: LearnerInput[], resetExisting: boolean, s: State, progress: (n: number) => void): Promise<ImportResult[]> {
  const out: ImportResult[] = [];
  if (REMOTE) {
    for (let i = 0; i < list.length; i += 25) {
      const chunk = list.slice(i, i + 25).map(({ photo: _p, ...l }) => l);
      const r = await remote.adminApi<{ results: ImportResult[] }>('/api/admin/learners', { learners: chunk, resetExisting });
      if (r.error) out.push(...chunk.map((l) => ({ email: l.email, learner_id: l.learner_id, status: 'error' as const, error: r.error })));
      else out.push(...(r.data?.results ?? []));
      progress(Math.min(list.length, i + 25));
    }
    remote.refreshPeople();
    return out;
  }
  for (const l of list) {
    const existing = s.users.find((u) => u.email === l.email);
    const clash = s.users.find((u) => u.candidateId === l.learner_id && u.email !== l.email);
    if (clash) { out.push({ email: l.email, learner_id: l.learner_id, status: 'error', error: `Learner ID already used by ${clash.email}` }); continue; }
    if (existing && existing.role !== 'learner') { out.push({ email: l.email, learner_id: l.learner_id, status: 'error', error: 'This email belongs to a staff account' }); continue; }
    if (existing) {
      actions.updateUser(existing.id, { name: l.full_name, candidateId: l.learner_id, phone: l.phone, batch: l.batch }, resetExisting ? l.password : undefined);
      out.push({ email: l.email, learner_id: l.learner_id, status: 'updated', user_id: existing.id });
    } else {
      const id = 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      actions.addUser({ id, name: l.full_name, email: l.email, role: 'learner', candidateId: l.learner_id, phone: l.phone, batch: l.batch, avatarHue: Math.floor(Math.random() * 360), mustChangePassword: true }, l.password);
      out.push({ email: l.email, learner_id: l.learner_id, status: 'created', user_id: id });
    }
  }
  progress(list.length);
  return out;
}

/* ------------------------------ learners --------------------------------- */
export function Learners() {
  const s = useStore();
  const [q, setQ] = useState('');
  const [batch, setBatch] = useState('all');
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const [pwFor, setPwFor] = useState<User | null>(null);
  const [importing, setImporting] = useState(false);
  const learners = s.users.filter((u) => u.role === 'learner');
  const batches = [...new Set(learners.map((u) => u.batch!).filter(Boolean))].sort();
  const rows = learners.filter((u) => (batch === 'all' || u.batch === batch) && (!q || (u.name + u.email + u.candidateId + (u.phone ?? '')).toLowerCase().includes(q.toLowerCase())));
  const statsFor = (u: User) => { const at = done(s).filter((a) => a.userId === u.id); const sc = at.filter((a) => a.score != null); const avg = sc.length ? Math.round(sc.reduce((x, a) => x + (a.score ?? 0), 0) / sc.length) : null; return { n: at.length, avg, mal: at.some((a) => a.decision?.value === 'malpractice') }; };
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoFor, setPhotoFor] = useState<User | null>(null);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" /><input id="ln-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, ID or phone" className={inputCls + ' h-9 w-64 py-1.5 pl-9 text-sm'} /></div>
        <select id="ln-batch" value={batch} onChange={(e) => setBatch(e.target.value)} className={inputCls.replace('w-full ', '') + ' h-9 w-auto py-1.5 text-sm'}><option value="all">All batches</option>{batches.map((b) => <option key={b}>{b}</option>)}</select>
        <span className="text-[13px] text-ink-500">{rows.length} learners</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => download('learners.csv', toCsv([['learner_id', 'full_name', 'email', 'phone', 'batch', 'photo'], ...rows.map((u) => [u.candidateId, u.name, u.email, u.phone ?? '', u.batch, u.photoPath ? 'yes' : ''])]))}><Download size={15} />Export</Button>
          <Button id="ln-import" variant="secondary" onClick={() => setImporting(true)}><FileSpreadsheet size={15} />Upload CSV</Button>
          <Button id="ln-add" onClick={() => setEditing('new')}><Plus size={15} />Add learner</Button>
        </div>
      </div>
      <Card className="overflow-hidden">
        <div className="max-h-[640px] overflow-auto scrollbar-thin">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="sticky top-0 z-10 bg-ink-50 text-left text-[12px] font-medium text-ink-500">
              <tr><th className="px-4 py-2.5">Learner</th><th className="px-3 py-2.5">Learner ID</th><th className="px-3 py-2.5">Phone</th><th className="px-3 py-2.5">Batch</th><th className="px-3 py-2.5">Photo</th><th className="px-3 py-2.5">Account</th><th className="px-3 py-2.5">Exams</th><th className="px-3 py-2.5">Average</th><th className="px-3 py-2.5">Integrity</th><th className="px-3 py-2.5" /></tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((u) => { const st = statsFor(u); return (
                <tr key={u.id} className="hover:bg-ink-50/60">
                  <td className="px-4 py-2.5"><div className="flex items-center gap-2.5">
                    {u.photoUrl ? <img src={u.photoUrl} alt="" className="h-8 w-8 rounded-full object-cover ring-1 ring-ink-200" /> : <div className="grid h-8 w-8 place-items-center rounded-full text-[11px] font-semibold text-white" style={{ background: `hsl(${u.avatarHue ?? 210} 45% 42%)` }}>{initials(u.name)}</div>}
                    <div><div className="font-medium text-ink-900">{u.name}</div><div className="text-xs text-ink-500">{u.email}</div></div></div></td>
                  <td className="px-3 py-2.5 font-mono text-[12.5px] text-ink-700">{u.candidateId}</td>
                  <td className="px-3 py-2.5 font-mono text-[12.5px] text-ink-700">{u.phone ?? '—'}</td>
                  <td className="px-3 py-2.5 text-ink-700">{u.batch}</td>
                  <td className="px-3 py-2.5"><button onClick={() => { setPhotoFor(u); photoInput.current?.click(); }} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-700 hover:underline">{u.photoUrl || u.photoPath ? <><CheckCircle2 size={13} className="text-emerald-600" />Replace</> : <><ImagePlus size={13} />Add</>}</button></td>
                  <td className="px-3 py-2.5">{u.mustChangePassword ? <Pill tone="amber">Temporary password</Pill> : <Pill tone="green">Active</Pill>}</td>
                  <td className="px-3 py-2.5 text-ink-700">{st.n}</td>
                  <td className="px-3 py-2.5 font-medium text-ink-900">{st.avg !== null ? st.avg + '%' : '—'}</td>
                  <td className="px-3 py-2.5">{st.mal ? <Pill tone="red">Malpractice on record</Pill> : <Pill tone="green">Clear</Pill>}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    <button title="Edit details" onClick={() => setEditing(u)} className="rounded p-1.5 text-ink-500 hover:bg-ink-100 hover:text-ink-800"><Pencil size={15} /></button>
                    <button title="Set a new password" onClick={() => setPwFor(u)} className="rounded p-1.5 text-ink-500 hover:bg-ink-100 hover:text-ink-800"><KeyRound size={15} /></button>
                  </td>
                </tr>
              ); })}
              {!rows.length && <tr><td colSpan={10} className="px-4 py-10 text-center text-ink-500">No learners yet. Upload the batch as a CSV file, or add learners one by one.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
      <input ref={photoInput} type="file" accept="image/*" className="hidden" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (!f || !photoFor) return;
        const err = await savePhoto(photoFor.id, f);
        toast(err ? { tone: 'danger', title: 'Photo not saved', body: err } : { tone: 'success', title: 'Photo saved', body: photoFor.name });
      }} />
      {editing && <LearnerModal user={editing === 'new' ? null : editing} batches={batches} onClose={() => setEditing(null)} />}
      {pwFor && <PasswordModal user={pwFor} onClose={() => setPwFor(null)} />}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
    </>
  );
}

/* ---------------------------- CSV import --------------------------------- */
function ImportModal({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [check, setCheck] = useState<CsvCheck | null>(null);
  const [fileName, setFileName] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [resetExisting, setResetExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<ImportResult[] | null>(null);
  const [photoErrors, setPhotoErrors] = useState<string[]>([]);

  const photoFor = (l: LearnerInput) => {
    const want = [l.photo, l.learner_id].filter(Boolean).map((x) => x!.toLowerCase());
    return photos.find((p) => want.includes(p.name.toLowerCase()) || want.includes(p.name.toLowerCase().replace(/\.[^.]+$/, '')));
  };
  const good = check?.rows.filter((r) => !r.problems.length) ?? [];
  const bad = check?.rows.filter((r) => r.problems.length) ?? [];
  const existing = new Set(s.users.map((u) => u.email));
  const updates = good.filter((r) => existing.has(r.learner.email)).length;
  const blocked = !check || !!check.missingColumns.length || !good.length;

  const run = async () => {
    setBusy(true); setProgress(0);
    const res = await importLearners(good.map((r) => r.learner), resetExisting, s, setProgress);
    const errs: string[] = [];
    for (const r of res) {
      const l = good.find((g) => g.learner.email === r.email)?.learner;
      const f = l && photoFor(l);
      if (f && r.user_id && r.status !== 'error') { const e = await savePhoto(r.user_id, f); if (e) errs.push(`${r.learner_id}: ${e}`); }
    }
    setPhotoErrors(errs); setResults(res); setBusy(false);
    const ok = res.filter((r) => r.status !== 'error').length;
    toast({ tone: ok === res.length ? 'success' : 'warning', title: `${ok} of ${res.length} learners loaded` });
  };

  const report = () => download('learner-import-report.csv', toCsv([['line', 'learner_id', 'email', 'result', 'problem'],
    ...bad.map((r) => [r.line, r.learner.learner_id, r.learner.email, 'not loaded (file check)', r.problems.join('; ')]),
    ...(results ?? []).map((r) => ['', r.learner_id, r.email, r.status, r.error ?? '']),
  ]));

  return (
    <Modal open onClose={busy ? () => {} : onClose} width="max-w-3xl" title="Upload learners from a CSV file"
      footer={results ? <><Button variant="secondary" onClick={report}><Download size={15} />Download report</Button><Button onClick={onClose}>Done</Button></>
        : <><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button id="import-run" onClick={run} disabled={blocked || busy}>{busy ? <><Loader2 size={15} className="animate-spin" />Loading {progress}/{good.length}</> : <><Upload size={15} />Load {good.length} learner{good.length === 1 ? '' : 's'}</>}</Button></>}>
      {!results ? (
        <div className="space-y-4">
          <div className="rounded-lg bg-ink-50 p-3 text-[13px] text-ink-600 ring-1 ring-ink-100">
            Columns: <span className="font-mono text-[12px]">learner_id, full_name, email, phone, batch, password, photo</span>. One row per learner; <b>photo</b> is optional (the file name of a photo you add below; a photo named after the Learner ID also matches).
            Learners sign in with their email and this password, and must choose their own at the first sign-in. No emails are sent.
            <button onClick={() => download('learners-template.csv', LEARNER_CSV_TEMPLATE)} className="ml-1 font-medium text-brand-700 hover:underline">Download the template</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="CSV file">
              <input id="import-csv" type="file" accept=".csv,text/csv" className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:font-medium file:text-brand-700" onChange={async (e) => {
                const f = e.target.files?.[0]; if (!f) return;
                setFileName(f.name); setCheck(checkLearnerCsv(await f.text()));
              }} />
            </Field>
            <Field label="Photos (optional, select many)">
              <input id="import-photos" type="file" accept="image/*" multiple className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-ink-100 file:px-3 file:py-1.5 file:font-medium file:text-ink-700" onChange={(e) => setPhotos([...(e.target.files ?? [])])} />
            </Field>
          </div>
          {check && (
            <>
              {check.missingColumns.length > 0 && <p className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700 ring-1 ring-red-200"><XCircle size={15} />{fileName} is missing column{check.missingColumns.length > 1 ? 's' : ''}: {check.missingColumns.join(', ')}</p>}
              {check.unknownColumns.length > 0 && <p className="text-[12.5px] text-ink-500">Ignored columns: {check.unknownColumns.join(', ')}</p>}
              <div className="flex flex-wrap gap-2 text-[13px]">
                <Pill tone="green">{good.length} ready</Pill>
                {updates > 0 && <Pill tone="blue">{updates} already registered: details will be updated</Pill>}
                {bad.length > 0 && <Pill tone="red">{bad.length} with problems (not loaded)</Pill>}
                {photos.length > 0 && <Pill>{good.filter((r) => photoFor(r.learner)).length} of {photos.length} photos matched</Pill>}
              </div>
              {updates > 0 && (
                <label className="flex items-start gap-2 text-[13px] text-ink-700">
                  <input type="checkbox" checked={resetExisting} onChange={(e) => setResetExisting(e.target.checked)} className="mt-0.5 h-4 w-4 rounded" />
                  Also reset the passwords of already-registered learners to the password in the file (they must change it again at their next sign-in).
                </label>
              )}
              <div className="max-h-72 overflow-auto rounded-lg ring-1 ring-ink-200 scrollbar-thin">
                <table className="w-full text-[12.5px]">
                  <thead className="sticky top-0 bg-ink-50 text-left text-ink-500"><tr><th className="px-2 py-1.5">Line</th><th className="px-2 py-1.5">Learner ID</th><th className="px-2 py-1.5">Name</th><th className="px-2 py-1.5">Email</th><th className="px-2 py-1.5">Phone</th><th className="px-2 py-1.5">Batch</th><th className="px-2 py-1.5">Check</th></tr></thead>
                  <tbody className="divide-y divide-ink-100">
                    {check.rows.map((r) => (
                      <tr key={r.line} className={r.problems.length ? 'bg-red-50/50' : ''}>
                        <td className="px-2 py-1.5 text-ink-500">{r.line}</td><td className="px-2 py-1.5 font-mono">{r.learner.learner_id}</td><td className="px-2 py-1.5">{r.learner.full_name}</td>
                        <td className="px-2 py-1.5">{r.learner.email}</td><td className="px-2 py-1.5 font-mono">{r.learner.phone}</td><td className="px-2 py-1.5">{r.learner.batch}</td>
                        <td className="px-2 py-1.5">{r.problems.length ? <span className="text-red-700">{r.problems.join('; ')}</span> : <span className="flex items-center gap-1 text-emerald-700"><CheckCircle2 size={12} />{existing.has(r.learner.email) ? 'update' : 'new'}{photoFor(r.learner) && <Camera size={12} className="ml-1 text-ink-400" />}</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3 text-center">
            {(['created', 'updated', 'error'] as const).map((k) => (
              <div key={k} className="rounded-xl bg-ink-50 p-3 ring-1 ring-ink-100"><p className={cx('text-2xl font-semibold', k === 'error' ? 'text-red-600' : 'text-ink-900')}>{results.filter((r) => r.status === k).length}</p><p className="text-xs capitalize text-ink-500">{k === 'error' ? 'Failed' : k}</p></div>
            ))}
          </div>
          {[...results.filter((r) => r.status === 'error').map((r) => `${r.learner_id} (${r.email}): ${r.error}`), ...photoErrors, ...bad.map((r) => `Line ${r.line}: ${r.problems.join('; ')}`)].slice(0, 50).map((t) => (
            <p key={t} className="flex items-start gap-2 text-[13px] text-red-700"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{t}</p>
          ))}
        </div>
      )}
    </Modal>
  );
}

/* --------------------------- add / edit learner -------------------------- */
function LearnerModal({ user, batches, onClose }: { user: User | null; batches: string[]; onClose: () => void }) {
  const s = useStore();
  const [f, setF] = useState({ learner_id: user?.candidateId ?? '', full_name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? '', batch: user?.batch ?? batches[0] ?? '', password: '' });
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const l = useMemo(() => normaliseLearner(f), [f]);
  const problems = learnerProblems(l, !user);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    if (problems.length) return setErr(problems.join('; '));
    setBusy(true); setErr('');
    let id = user?.id;
    if (!user) {
      const [r] = await importLearners([l], false, s, () => {});
      if (r.status === 'error') { setBusy(false); return setErr(r.error ?? 'Not saved'); }
      if (r.status === 'updated') { setBusy(false); return setErr('That email is already registered.'); }
      id = r.user_id;
    } else {
      if (s.users.some((u) => u.id !== user.id && u.candidateId === l.learner_id)) { setBusy(false); return setErr('That Learner ID is already used.'); }
      if (REMOTE) {
        const e = await remote.updateLearner(user.id, { learner_id: l.learner_id, full_name: l.full_name, phone: l.phone, batch: l.batch });
        if (e) { setBusy(false); return setErr(e); }
        if (l.password) { const r = await remote.adminApi('/api/admin/password', { user_id: user.id, password: l.password }); if (r.error) { setBusy(false); return setErr(r.error); } }
      } else actions.updateUser(user.id, { candidateId: l.learner_id, name: l.full_name, phone: l.phone, batch: l.batch }, l.password || undefined);
    }
    if (photo && id) { const e = await savePhoto(id, photo); if (e) toast({ tone: 'warning', title: 'Photo not saved', body: e }); }
    setBusy(false);
    toast({ tone: 'success', title: user ? 'Learner updated' : 'Learner added', body: `${l.full_name} · sign-in ${l.email}` });
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={user ? 'Edit learner' : 'Add learner'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button id="ln-save" onClick={save} disabled={busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : user ? <Check /> : <Plus size={15} />}{user ? 'Save' : 'Add learner'}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Learner ID (as on the ID card)"><input id="ln-id" className={inputCls + ' font-mono uppercase'} value={f.learner_id} onChange={set('learner_id')} /></Field>
        <Field label="Full name (as on the ID card)"><input id="ln-name" className={inputCls} value={f.full_name} onChange={set('full_name')} /></Field>
        <Field label="Email (login ID)" hint={user ? 'The login email cannot be changed here.' : undefined}><input id="ln-email" type="email" className={inputCls} value={f.email} onChange={set('email')} disabled={!!user} /></Field>
        <Field label="Phone number (10 digits)"><input id="ln-phone" inputMode="numeric" className={inputCls + ' font-mono'} value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Batch"><input id="ln-batch-in" list="batch-list" className={inputCls + ' uppercase'} value={f.batch} onChange={set('batch')} /><datalist id="batch-list">{batches.map((b) => <option key={b} value={b} />)}</datalist></Field>
        <Field label={user ? 'New password (optional)' : 'Password'} hint="The learner must change it after signing in.">
          <input id="ln-password" type="text" autoComplete="off" className={inputCls + ' font-mono'} value={f.password} onChange={set('password')} placeholder={user ? 'leave empty to keep' : 'at least 8, a letter and a number'} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Photo (optional, used for the identity check)"><input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-ink-100 file:px-3 file:py-1.5 file:font-medium file:text-ink-700" /></Field>
        </div>
      </div>
      {(err || (problems.length > 0 && (f.email || f.learner_id))) && <p className="mt-3 text-[13px] text-red-600">{err || problems.join('; ')}</p>}
    </Modal>
  );
}
const Check = () => <CheckCircle2 size={15} />;

/* ------------------------------ passwords -------------------------------- */
export function PasswordModal({ user, onClose }: { user: User; onClose: () => void }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const problems = passwordProblems(pw, user.email);
  const save = async () => {
    if (problems.length) return setErr(problems.join('; '));
    setBusy(true);
    if (REMOTE) {
      const r = await remote.adminApi('/api/admin/password', { user_id: user.id, password: pw });
      setBusy(false);
      if (r.error) return setErr(r.error);
      remote.refreshPeople();
    } else actions.updateUser(user.id, {}, pw);
    setBusy(false);
    toast({ tone: 'success', title: 'Password set', body: `Give it to ${user.name}. They must change it after signing in.` });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={`Set a new password · ${user.name}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button id="pw-save" onClick={save} disabled={busy || !pw}>{busy && <Loader2 size={15} className="animate-spin" />}Set password</Button></>}>
      <p className="text-[13.5px] text-ink-600">Password-reset emails are not used. Set a temporary password here and give it to {user.name} yourself. They must choose their own at the next sign-in.</p>
      <Field label="Temporary password"><input id="pw-temp" className={inputCls + ' mt-3 font-mono'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" /></Field>
      {(err || (pw && problems.length > 0)) && <p className="mt-2 text-[13px] text-red-600">{err || problems.join('; ')}</p>}
    </Modal>
  );
}

/* ---------------------------- staff accounts ----------------------------- */
export function StaffModal({ role, onClose }: { role: 'proctor' | 'admin'; onClose: () => void }) {
  const s = useStore();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    const e = email.trim().toLowerCase();
    const probs = [!name.trim() && 'enter a name', !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && 'enter a valid email', ...passwordProblems(pw, e)].filter(Boolean) as string[];
    if (probs.length) return setErr(probs.join('; '));
    if (s.users.some((u) => u.email === e)) return setErr('That email is already registered.');
    setBusy(true);
    if (REMOTE) {
      const r = await remote.adminApi('/api/admin/staff', { full_name: name.trim(), email: e, role, password: pw });
      setBusy(false);
      if (r.error) return setErr(r.error);
      remote.refreshPeople();
    } else actions.addUser({ id: 'u-' + Date.now().toString(36), name: name.trim(), email: e, role, mustChangePassword: true }, pw);
    setBusy(false);
    toast({ tone: 'success', title: `${role === 'admin' ? 'Administrator' : 'Proctor'} added`, body: `${name} signs in with ${e}` });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={role === 'admin' ? 'Add administrator' : 'Add proctor'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button id="staff-save" onClick={save} disabled={busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Add</Button></>}>
      <div className="space-y-3">
        <Field label="Full name"><input id="p-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Work email (login ID)"><input id="p-email" type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Temporary password" hint="They must choose their own after signing in. No email is sent."><input id="p-password" className={inputCls + ' font-mono'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" /></Field>
        {err && <p className="text-[13px] font-medium text-red-600">{err}</p>}
      </div>
    </Modal>
  );
}
