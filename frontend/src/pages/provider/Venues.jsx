import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader, Page } from '../../components/AppShell';
import { Button, Card, EmptyState, Input, Modal, Textarea } from '../../components/ui';
import Icon from '../../components/Icons';
import { useVenues, useMe, useClients } from '../../lib/hooks';
import { deleteRow, saveVenue } from '../../lib/data';
import { ask } from '../../store/uiStore';

const COLORS = ['#7e22ce', '#db2777', '#e11d48', '#ea580c', '#ca8a04', '#475569', '#0284c7', '#4f46e5', '#16a34a', '#0d9488'];

/** The provider's venues — the list clients pick "where am I treated" from. */
export default function Venues() {
  const { t } = useTranslation();
  const me = useMe();
  const venues = useVenues(me.id);
  const clients = useClients();
  const [editing, setEditing] = useState(null);
  const countBy = (id) => clients.filter((p) => p.link.venue_id === id && p.link.status === 'active').length;

  return (
    <>
      <PageHeader
        title={t('venues.title')}
        back="/settings"
        actions={
          <Button size="sm" icon="plus" onClick={() => setEditing({})}>
            <span className="hidden sm:inline">{t('venues.add')}</span>
          </Button>
        }
      />
      <Page className="max-w-2xl">
        <p className="mb-4 text-sm text-neutral-500">{t('venues.intro')}</p>
        {!venues.length ? (
          <Card>
            <EmptyState
              icon="venue"
              title={t('venues.none')}
              text={t('venues.noneText')}
              action={
                <Button icon="plus" onClick={() => setEditing({})}>
                  {t('venues.add')}
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="flex flex-col gap-2">
            {venues.map((c) => (
              <Card key={c.id} as="button" onClick={() => setEditing(c)} className="flex items-center gap-3 p-3.5 text-left transition hover:shadow-md">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl text-white" style={{ background: c.color || COLORS[0] }}>
                  <Icon name="venue" size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{c.name}</div>
                  <div className="truncate text-sm text-neutral-500">{[c.address, c.phone].filter(Boolean).join(' · ') || '—'}</div>
                </div>
                <span className="text-xs text-neutral-500">{t('venues.clients', { count: countBy(c.id) })}</span>
                <Icon name="chevron-right" size={18} className="text-neutral-300" />
              </Card>
            ))}
          </div>
        )}
      </Page>
      {editing && <VenueEditor venue={editing} count={venues.length} providerId={me.id} onClose={() => setEditing(null)} />}
    </>
  );
}

function VenueEditor({ venue, count, providerId, onClose }) {
  const { t } = useTranslation();
  const [v, setV] = useState({
    name: venue.name || '',
    address: venue.address || '',
    phone: venue.phone || '',
    color: venue.color || COLORS[count % COLORS.length],
  });
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e?.target ? e.target.value : e }));
  async function save() {
    const fields = { ...v, name: v.name.trim(), address: v.address.trim(), phone: v.phone.trim() };
    if (venue.id) {
      const changed = Object.fromEntries(Object.entries(fields).filter(([k, x]) => venue[k] !== x));
      if (Object.keys(changed).length) await saveVenue(providerId, { id: venue.id, ...changed });
    } else await saveVenue(providerId, { ...fields, sort_order: count });
    onClose();
  }
  async function remove() {
    const ok = await ask({ title: t('venues.deleteTitle'), message: t('venues.deleteMsg', { name: venue.name }), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    await deleteRow('venues', venue.id);
    onClose();
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={venue.id ? t('venues.edit') : t('venues.add')}
      footer={
        <>
          {venue.id && <Button variant="ghost" icon="trash" onClick={remove} aria-label={t('common.delete')} />}
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button className="flex-1" onClick={save} disabled={!v.name.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label={t('venues.name')} value={v.name} onChange={set('name')} placeholder={t('venues.namePh')} autoFocus={!venue.id} />
        <Textarea label={t('venues.address')} optional rows={2} value={v.address} onChange={set('address')} />
        <Input label={t('venues.phone')} optional type="tel" value={v.phone} onChange={set('phone')} />
        <div>
          <div className="mb-2 text-sm font-medium text-neutral-700 dark:text-neutral-300">{t('venues.color')}</div>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => set('color')(c)}
                className={`h-9 w-9 rounded-full transition ${v.color === c ? 'scale-110 ring-2 ring-offset-2 ring-offset-white dark:ring-offset-neutral-900' : 'hover:scale-105'}`}
                style={{ background: c, '--tw-ring-color': c }}
                aria-label={c}
              />
            ))}
          </div>
          <p className="mt-2 text-xs text-neutral-500">{t('venues.colorHint')}</p>
        </div>
      </div>
    </Modal>
  );
}
