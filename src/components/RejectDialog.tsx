import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Button, cx, Field, Modal, Textarea, useAction } from './ui';

const PROBLEMS = ['Voice sounds fake', 'Music not right', 'Picture cut off', 'Wrong or unrelated picture', 'Wording', 'Design or colors', 'Too long', 'Too short', 'Weak ending', 'Not for US customers', 'Repeated idea'];
export interface Rejecting { post?: string; ad?: string; media?: string; title: string }

/** Turn something down and say why. Claude reads the reasons before making the next posts. */
export function RejectDialog({ item, onClose, onDone }: { item: Rejecting | null; onClose: () => void; onDone: () => void }) {
  const [tags, setTags] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const { busy, run } = useAction();
  useEffect(() => { setTags([]); setReason(''); }, [item?.post, item?.ad]);
  const send = () => run(async () => {
    await api('/marketing/feedback', { body: { post: item?.post, ad: item?.ad, media: item?.media, tags, reason } });
    onClose(); onDone();
  }, 'Rejected. Claude will see your reason.');
  return (
    <Modal open={!!item} onClose={onClose} title="What is wrong with it?" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} disabled={!tags.length && !reason.trim()} onClick={send}>Reject</Button></>}>
      <p className="mb-3 text-sm text-ink-soft">{item?.title}</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {PROBLEMS.map((t) => {
          const on = tags.includes(t);
          return <button key={t} type="button" aria-pressed={on} onClick={() => setTags(on ? tags.filter((x) => x !== t) : [...tags, t])} className={cx('min-h-[40px] rounded-full border px-3 text-sm', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-[#e6e1e9] bg-white hover:bg-brand-50')}>{t}</button>;
        })}
      </div>
      <Field label="In your own words" hint="The more exact, the better the next one. For example: the person's legs are cut off at 0:05."><Textarea rows={4} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <p className="mt-3 text-sm text-ink-soft">It won't be posted. Claude reads your reason before it makes the next posts.</p>
    </Modal>
  );
}
