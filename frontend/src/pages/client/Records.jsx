import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, Page } from '../../components/AppShell';
import { Avatar, Card, EmptyState, Segmented } from '../../components/ui';
import ProviderFilter from '../../components/ProviderFilter';
import Plans from '../../components/Plans';
import PaymentPlans from '../../components/PaymentPlans';
import ClientNotes from '../../components/ClientNotes';
import { useMe, useMyProviders } from '../../lib/hooks';
import useSettings from '../../store/settingsStore';

const TABS = ['plan', 'payments', 'notes'];

/** The client's records from their providers: plan, payments, notes shared with them (read only). */
export default function Records() {
  const { t } = useTranslation();
  const me = useMe();
  const { providers } = useMyProviders();
  const selected = useSettings((s) => s.selectedProvider);
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'plan';
  const shown = selected !== 'all' && providers.some((d) => d.link.provider_id === selected) ? providers.filter((d) => d.link.provider_id === selected) : providers;

  const Section = { plan: Plans, payments: PaymentPlans, notes: ClientNotes }[tab];

  return (
    <>
      <PageHeader title={t('nav.records')} />
      <Page className="max-w-3xl">
        <div className="mb-4 flex flex-col gap-3">
          <Segmented
            className="w-full"
            value={tab}
            onChange={(v) => setParams(v === 'plan' ? {} : { tab: v }, { replace: true })}
            options={[
              { value: 'plan', label: t('records.plan'), icon: 'clipboard' },
              { value: 'payments', label: t('records.payments'), icon: 'wallet' },
              { value: 'notes', label: t('records.notes'), icon: 'note' },
            ]}
          />
          <ProviderFilter />
        </div>
        {!providers.length && (
          <Card>
            <EmptyState icon="stethoscope" title={t('records.noProviders')} text={t('home.noProvidersText')} />
          </Card>
        )}
        <div className="flex flex-col gap-8">
          {shown.map((d) => (
            <section key={d.link.id}>
              {shown.length > 1 && (
                <div className="mb-3 flex items-center gap-2">
                  <Avatar name={d.name} photo={d.profile?.photo} size={28} />
                  <h2 className="font-semibold">{d.name}</h2>
                </div>
              )}
              <Section clientId={me.id} providerId={d.link.provider_id} editable={false} />
            </section>
          ))}
        </div>
      </Page>
    </>
  );
}
