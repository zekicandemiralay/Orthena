import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader, Page } from '../../components/AppShell';
import { Avatar, Badge, Button, Card, EmptyState, Segmented } from '../../components/ui';
import Icon from '../../components/Icons';
import AddClientDialog from '../../components/AddClientDialog';
import { useDirectory, useOpenPayments, useClients } from '../../lib/hooks';
import { ageFrom } from '../../lib/people';
import { useFmt } from '../../lib/format';
import { api } from '../../lib/api';
import { syncNow } from '../../lib/sync';
import { ask, toast } from '../../store/uiStore';
import { errorText } from '../../lib/errors';

export default function Clients() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const clients = useClients();
  const dir = useDirectory();
  const openPays = useOpenPayments();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('active');
  const adding = params.get('add') === '1';
  const today = fmt.f(new Date(), 'yyyy-MM-dd');

  const overdueBy = useMemo(() => {
    const m = new Map();
    for (const p of openPays) if (p.due_date && p.due_date < today) m.set(p.client_id, (m.get(p.client_id) || 0) + 1);
    return m;
  }, [openPays, today]);

  async function withdraw(p) {
    const ok = await ask({
      title: t('clients.withdrawTitle'),
      message: t('clients.withdrawMsg', { username: p.link.client_username }),
      confirmLabel: t('clients.withdraw'),
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/provider/links/${p.link.id}`, { method: 'DELETE' });
      syncNow();
    } catch (e) {
      toast(errorText(t, e, t('clients.needsConnection')), { kind: 'error' });
    }
  }

  const counts = {
    active: clients.filter((p) => p.link.status === 'active' && !p.link.provider_archived).length,
    requests: clients.filter((p) => p.link.status === 'pending' || p.link.status === 'declined').length,
    archived: clients.filter((p) => p.link.status === 'active' && p.link.provider_archived).length,
  };
  const list = clients.filter((p) => {
    if (filter === 'active' && !(p.link.status === 'active' && !p.link.provider_archived)) return false;
    if (filter === 'requests' && !(p.link.status === 'pending' || p.link.status === 'declined')) return false;
    if (filter === 'archived' && !(p.link.status === 'active' && p.link.provider_archived)) return false;
    if (!q) return true;
    const hay = `${p.name} ${p.link.client_username} ${p.profile?.phone || ''} ${p.profile?.national_id || ''}`.toLocaleLowerCase('tr');
    return hay.includes(q.toLocaleLowerCase('tr'));
  });

  return (
    <>
      <PageHeader
        title={t('nav.clients')}
        subtitle={t('clients.count', { count: counts.active })}
        actions={
          <Button size="sm" icon="user-plus" onClick={() => setParams({ add: '1' })}>
            <span className="hidden sm:inline">{t('clients.add')}</span>
          </Button>
        }
      />
      <Page>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Icon name="search" size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('clients.search')}
              className="w-full rounded-2xl border border-neutral-200 bg-white py-3 pl-11 pr-4 text-[15px] shadow-soft outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 dark:border-neutral-800 dark:bg-neutral-900"
            />
          </div>
          <Segmented
            size="sm"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'active', label: `${t('clients.filterActive')} ${counts.active}` },
              { value: 'requests', label: `${t('clients.filterRequests')} ${counts.requests}` },
              { value: 'archived', label: `${t('clients.filterArchived')} ${counts.archived}` },
            ]}
          />
        </div>

        {!list.length ? (
          <Card>
            <EmptyState
              icon="users"
              title={q ? t('common.nothingFound') : t('clients.none')}
              text={q ? '' : filter === 'active' ? t('clients.noneText') : ''}
              action={
                !q &&
                filter === 'active' && (
                  <Button icon="user-plus" onClick={() => setParams({ add: '1' })}>
                    {t('clients.add')}
                  </Button>
                )
              }
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((p) => {
              const age = ageFrom(p.profile?.birth_date);
              const venue = dir.venues.get(p.link.venue_id);
              const pending = p.link.status === 'pending';
              const declined = p.link.status === 'declined';
              return (
                <Card
                  key={p.link.id}
                  as="button"
                  onClick={() => (pending ? withdraw(p) : !declined && navigate(`/clients/${p.link.client_id}`))}
                  className="flex items-center gap-3 p-3 text-left transition hover:shadow-md"
                >
                  <Avatar name={p.name} photo={p.profile?.photo} size={48} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{p.name}</div>
                    <div className="truncate text-sm text-neutral-500">
                      @{p.link.client_username}
                      {age != null && ` · ${t('clients.age', { count: age })}`}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {pending && <Badge tone="info" icon="send">{t('clients.requestPending')}</Badge>}
                      {declined && <Badge tone="danger">{t('clients.requestDeclined')}</Badge>}
                      {p.link.status === 'active' && !p.link.client_activated && (
                        <Badge tone="warn" icon="qr">
                          {t('clients.waitingActivation')}
                        </Badge>
                      )}
                      {overdueBy.get(p.link.client_id) ? (
                        <Badge tone="danger" icon="wallet">
                          {t('clients.overdue', { count: overdueBy.get(p.link.client_id) })}
                        </Badge>
                      ) : null}
                      {venue && <Badge>{venue.name}</Badge>}
                    </div>
                  </div>
                  {!pending && !declined && <Icon name="chevron-right" size={18} className="text-neutral-300" />}
                </Card>
              );
            })}
          </div>
        )}
      </Page>
      <AddClientDialog open={adding} onClose={() => setParams({})} />
    </>
  );
}
