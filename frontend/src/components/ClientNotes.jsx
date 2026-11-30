import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { Badge, Button, Card, EmptyState, Input, Modal, Textarea, Toggle, DateInput } from './ui';
import Icon from './Icons';
import { useClientNotes } from '../lib/hooks';
import { useFmt } from '../lib/format';
import { deleteRow, saveClientNote, updateRow } from '../lib/data';
import { ask } from '../store/uiStore';

/** The provider's notes about a client. Private unless shared; the client sees only shared ones. */
export default function ClientNotes({ clientId, providerId, editable }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const notes = useClientNotes(clientId, providerId);
  const [editor, setEditor] = useState(null);
  const [q, setQ] = useState('');
  const shown = q ? notes.filter((n) => `${n.title} ${n.body}`.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr'))) : notes;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {editable && (
          <Button icon="plus" onClick={() => setEditor({})}>
            {t('notes.new')}
          </Button>
        )}
        {notes.length > 3 && (
          <div className="relative min-w-[12rem] flex-1">
            <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('notes.search')}
              className="w-full rounded-xl border border-neutral-200 bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-accent dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
        )}
      </div>
      {!notes.length && <EmptyState icon="note" title={t('notes.noneTitle')} text={editable ? t('notes.noneProvider') : t('notes.noneClient')} />}
      {shown.map((n) => (
        <Card key={n.id} as={editable ? 'button' : 'div'} onClick={editable ? () => setEditor({ note: n }) : undefined} className="p-4 text-left transition enabled:hover:shadow-md">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {n.pinned ? <Icon name="pushpin" size={15} className="text-amber-500" /> : null}
                <h3 className="font-semibold">{n.title || t('notes.untitled')}</h3>
                {editable &&
                  (n.shared ? (
                    <Badge tone="accent" icon="eye">
                      {t('notes.sharedBadge')}
                    </Badge>
                  ) : (
                    <Badge tone="neutral" icon="lock">
                      {t('notes.privateBadge')}
                    </Badge>
                  ))}
              </div>
              <p className="mt-0.5 text-xs text-neutral-500">{fmt.date(n.note_date || n.created_at)}</p>
            </div>
          </div>
          <p className="mt-2 line-clamp-6 whitespace-pre-wrap text-[15px] leading-relaxed text-neutral-700 dark:text-neutral-200">{n.body}</p>
        </Card>
      ))}
      {editor && <NoteEditor note={editor.note} clientId={clientId} providerId={providerId} onClose={() => setEditor(null)} />}
    </div>
  );
}

function NoteEditor({ note, clientId, providerId, onClose }) {
  const { t } = useTranslation();
  const [v, setV] = useState({
    title: note?.title || '',
    body: note?.body || '',
    note_date: note?.note_date || format(new Date(), 'yyyy-MM-dd'),
    shared: !!note?.shared,
    pinned: !!note?.pinned,
  });
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e?.target ? e.target.value : e }));
  async function save() {
    const fields = { ...v, title: v.title.trim(), shared: v.shared ? 1 : 0, pinned: v.pinned ? 1 : 0 };
    if (note) {
      const changed = Object.fromEntries(Object.entries(fields).filter(([k, x]) => note[k] !== x));
      if (Object.keys(changed).length) await updateRow('client_notes', note.id, changed);
    } else await saveClientNote(providerId, clientId, fields);
    onClose();
  }
  async function remove() {
    const ok = await ask({ title: t('notes.deleteTitle'), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    await deleteRow('client_notes', note.id);
    onClose();
  }
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={note ? t('notes.edit') : t('notes.new')}
      footer={
        <>
          {note && <Button variant="ghost" icon="trash" onClick={remove} aria-label={t('common.delete')} />}
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button className="flex-1" onClick={save} disabled={!v.body.trim() && !v.title.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <Input label={t('notes.title')} optional value={v.title} onChange={set('title')} placeholder={t('notes.titlePh')} />
          <DateInput label={t('notes.date')} value={v.note_date} onChange={set('note_date')} />
        </div>
        <Textarea label={t('notes.body')} rows={9} value={v.body} onChange={set('body')} autoFocus={!note} />
        <Toggle checked={v.shared} onChange={set('shared')} label={t('notes.shareToggle')} description={t('notes.shareHint')} />
        <Toggle checked={v.pinned} onChange={set('pinned')} label={t('notes.pinToggle')} />
      </div>
    </Modal>
  );
}
