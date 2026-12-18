import { Loader2, Megaphone, Send, Sparkles, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { actions, toast } from '../lib/store';
import type { Attempt, SnapshotSpec } from '../lib/types';
import { Button, Modal, cx, inputCls } from './ui';
import { SimFeed } from './SimFeed';
import { suggestReplies } from '../lib/replies';
import { aiAvailable, draftReply } from '../lib/aiProctor';

export function feedScene(a: Attempt): SnapshotSpec['scene'] {
  if (a.status === 'disconnected' || a.camera !== 'on') return 'dark';
  if (a.status === 'submitted' || a.status === 'terminated') return 'empty';
  return a.face === 'multiple' ? 'two' : a.face === 'none' ? 'empty' : a.face === 'away' ? 'away' : 'normal';
}

/** Tile image: the real near-live snapshot when the learner has a camera, otherwise the labelled simulation. */
export function CandidateFeed({ a, className }: { a: Attempt; className?: string }) {
  if (a.liveSnap && a.status === 'in_progress') return <img src={a.liveSnap} alt="Latest webcam snapshot" className={cx('object-cover scale-x-[-1]', className)} />;
  return <SimFeed snap={{ scene: feedScene(a), hue: a.hue }} className={className} />;
}

const TEMPLATES = ['Please face the camera.', 'Please return to full screen.', 'Please remove the earphones.', 'Please make sure you are alone in the room.', 'Please keep your eyes on the exam screen.'];

export function MessageModal({ target, onClose }: { target: { attemptId: string; examId: string; name: string } | null; onClose: () => void }) {
  const [text, setText] = useState('');
  const [kind, setKind] = useState<'message' | 'warning'>('warning');
  const [ack, setAck] = useState(true);
  useEffect(() => { if (target) { setText(''); setKind('warning'); setAck(true); } }, [target]);
  const send = () => {
    if (!target || !text.trim()) return;
    actions.sendMessage({ examId: target.examId, attemptId: target.attemptId, from: 'proctor', fromName: 'Proctor', kind, text: text.trim(), needsAck: ack });
    toast({ tone: 'success', title: `${kind === 'warning' ? 'Warning' : 'Message'} sent to ${target.name}`, body: ack ? 'They must acknowledge it.' : undefined });
    onClose();
  };
  return (
    <Modal open={!!target} onClose={onClose} title={`Message ${target?.name ?? ''}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={send} disabled={!text.trim()}><Send size={15} />Send</Button></>}>
      <div className="flex gap-2">
        {(['warning', 'message'] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={cx('flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-[13px] font-medium ring-1 transition', kind === k ? (k === 'warning' ? 'bg-amber-50 text-amber-800 ring-amber-300' : 'bg-brand-50 text-brand-700 ring-brand-300') : 'ring-ink-200 text-ink-600 hover:bg-ink-50')}>
            {k === 'warning' ? <TriangleAlert size={15} /> : <Send size={15} />}{k === 'warning' ? 'Warning' : 'Private message'}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {TEMPLATES.map((t) => <button key={t} onClick={() => setText(t)} className="rounded-full bg-ink-100 px-2.5 py-1 text-[12px] text-ink-700 hover:bg-ink-200">{t}</button>)}
      </div>
      <textarea id="msg-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a short, polite message…" className={inputCls + ' mt-3 resize-none'} />
      <label className="mt-3 flex items-center gap-2 text-[13px]"><input id="msg-ack" type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="h-4 w-4 rounded text-brand-600" />Learner must acknowledge (shown as a dialog with a sound)</label>
    </Modal>
  );
}

export function AnnounceModal({ examId, open, onClose, count, initial = '', presets = [] }: { examId: string; open: boolean; onClose: () => void; count: number; initial?: string; presets?: string[] }) {
  const [text, setText] = useState(initial);
  useEffect(() => { if (open) setText(initial); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = () => {
    actions.sendMessage({ examId, from: 'proctor', fromName: 'Proctor', kind: 'announcement', text: text.trim() });
    toast({ tone: 'success', title: 'Announcement sent', body: `Delivered to ${count} candidates in progress.` });
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title={<span className="flex items-center gap-2"><Megaphone size={18} className="text-brand-600" />Announce to all candidates</span>}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={send} disabled={!text.trim()}><Megaphone size={15} />Send to {count}</Button></>}>
      <div className="flex flex-wrap gap-1.5">
        {[...presets, '15 minutes left.', '5 minutes left. Please review your marked questions.', 'Question 7 has been corrected. Please re-read it.', 'Please keep your camera uncovered for the rest of the exam.'].map((t) => (
          <button key={t} onClick={() => setText(t)} className="rounded-full bg-ink-100 px-2.5 py-1 text-[12px] text-ink-700 hover:bg-ink-200">{t}</button>
        ))}
      </div>
      <textarea id="announce-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Message to everyone in this exam…" className={inputCls + ' mt-3 resize-none'} />
      <p className="mt-2 text-xs text-ink-500">Appears on every learner’s screen with a short sound, and is stored in the exam log.</p>
    </Modal>
  );
}

/**
 * Ready answers to common learner questions, shown above the proctor's reply box.
 * The one matching the learner's latest message comes first and is highlighted.
 * "Draft with AI" asks Claude for a reply to the learner's latest message (where this view can).
 * Either way the text goes into the box, so the proctor can edit it before sending.
 */
export function QuickReplies({ learnerText, onPick, disabled, attemptId }: { learnerText?: string; onPick: (text: string) => void; disabled?: boolean; attemptId?: string }) {
  const list = suggestReplies(learnerText);
  const [ai, setAi] = useState(false);
  const [drafting, setDrafting] = useState(false);
  useEffect(() => { let on = true; void aiAvailable().then((v) => on && setAi(v)); return () => { on = false; }; }, []);
  const draft = async () => {
    if (!attemptId) return;
    setDrafting(true);
    const text = await draftReply(attemptId);
    setDrafting(false);
    if (text) onPick(text);
    else toast({ tone: 'warning', title: 'AI draft unavailable', body: 'Claude could not be asked from this view. Use a quick answer or type a reply.' });
  };
  return (
    <div className="border-t border-ink-100 px-2 pt-2">
      <p className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-500">Quick answers</p>
      <div className="flex gap-1.5 overflow-x-auto pb-1.5 scrollbar-thin" data-testid="quick-replies">
        {ai && attemptId && learnerText && (
          <button type="button" disabled={disabled || drafting} onClick={draft} title="Claude drafts a reply to the learner's latest message; you review it before sending"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-violet-600 px-2.5 py-1 text-[12px] font-medium text-white ring-1 ring-violet-600 transition hover:bg-violet-700 disabled:opacity-60">
            {drafting ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}{drafting ? 'Drafting…' : 'Draft with AI'}
          </button>
        )}
        {list.map((r) => (
          <button key={r.label} type="button" disabled={disabled} title={r.text} onClick={() => onPick(r.text)}
            className={cx('shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium ring-1 transition disabled:opacity-40',
              r.match ? 'bg-brand-600 text-white ring-brand-600 hover:bg-brand-700' : 'bg-white text-ink-700 ring-ink-200 hover:bg-ink-50')}>
            {r.match && '★ '}{r.label}
          </button>
        ))}
      </div>
    </div>
  );
}
