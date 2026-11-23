import type { InstrumentCode, StaffPricingView } from '@sharghi/contracts';
import { formatGramsFromMg, formatPpmPercent, formatToman, normaliseDigits, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert, TextField } from '@sharghi/ui';
import { useState } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import { AdminPage, Badge, ConfirmAction, LoadError, TableSkeleton, when } from './common.js';

type InstrumentView = StaffPricingView['instruments'][number];

const PPM = /^(0|[1-9][0-9]{0,5})$/;
const tomanText = (v: string): string => formatToman(BigInt(v));

function capacityText(i: InstrumentView): string {
  const value = BigInt(i.capacity.capacity);
  return i.capacity.unit === 'XAU750_MG' ? `${formatGramsFromMg(value)} ${t('unit.grams')}` : `${toPersianDigits(value.toString())} ${t('unit.coins')}`;
}

function InstrumentPanel({ i }: { i: InstrumentView }) {
  const p = i.latest;
  return (
    <div className="admin__panel" data-testid={`price-${i.instrument}`}>
      <header className="admin__page-head">
        <h2 className="sg-t-title">{t(`instrument.${i.instrument}` as const)}</h2>
        {p ? <Badge tone={p.stale ? 'warning' : 'success'}>{p.stale ? t('admin.pricing.stale') : t('admin.pricing.live')}</Badge> : null}
      </header>
      <p className="sg-t-caption admin__muted">{i.instrument === 'GOLD_750' ? t('unit.perGram') : t('unit.perCoin')}</p>
      {p ? (
        <dl className="admin__list">
          <dt>{t('admin.pricing.mid')}</dt>
          <dd>{tomanText(p.midToman)} {t('common.toman')}</dd>
          <dt>{t('admin.pricing.publishedBuy')}</dt>
          <dd className="sg-t-body-strong">{tomanText(p.customerBuyToman)} {t('common.toman')}</dd>
          <dt>{t('admin.pricing.publishedSell')}</dt>
          <dd className="sg-t-body-strong">{tomanText(p.customerSellToman)} {t('common.toman')}</dd>
          <dt>{t('admin.pricing.buySpread')} / {t('admin.pricing.sellSpread')}</dt>
          <dd>{formatPpmPercent(p.buySpreadPpm)} / {formatPpmPercent(p.sellSpreadPpm)}</dd>
          <dt>{t('admin.pricing.source')}</dt>
          <dd>{tDynamic(`admin.pricing.source.${p.source}`)} · {when(p.publishedAt)}</dd>
        </dl>
      ) : (
        <p className="sg-t-body admin__muted">{t('admin.pricing.none')}</p>
      )}
      {i.manual ? (
        <Alert tone="info" title={`${t('admin.pricing.manual')}: ${tomanText(i.manual.midToman)} ${t('common.toman')}`}>
          {when(i.manual.effectiveUntil)}
        </Alert>
      ) : null}
      <p className="sg-t-caption">
        {t('admin.pricing.capacity')}: <span className="sg-t-body-strong">{capacityText(i)}</span>
      </p>
    </div>
  );
}

function PreviewLine({ instrument, mid, buy, sell }: { instrument: InstrumentCode; mid: string; buy: string; sell: string }) {
  const q = useStaffQuery<{ preview: { customerBuyToman: string; customerSellToman: string } }>(
    ['pricing-preview', instrument, mid, buy, sell],
    `/v1/staff/pricing/preview?instrument=${instrument}&midToman=${mid}&buySpreadPpm=${buy}&sellSpreadPpm=${sell}`,
  );
  if (!q.data) return null;
  return (
    <p className="sg-t-caption">
      {t(`instrument.${instrument}` as const)}: {t('admin.pricing.publishedBuy')} {tomanText(q.data.preview.customerBuyToman)} · {t('admin.pricing.publishedSell')}{' '}
      {tomanText(q.data.preview.customerSellToman)}
    </p>
  );
}

/** Spread / fee change: always maker-checker (UPDATE_SPREAD_FEE), never a direct write. */
function SpreadFeeForm({ view }: { view: StaffPricingView }) {
  const [buy, setBuy] = useState(view.settings.buySpreadPpm);
  const [sell, setSell] = useState(view.settings.sellSpreadPpm);
  const [fee, setFee] = useState(view.settings.feePpm);
  const [submitted, setSubmitted] = useState(false);
  const action = useStaffAction(['staff-approvals']);
  const values = { buySpreadPpm: normaliseDigits(buy), sellSpreadPpm: normaliseDigits(sell), feePpm: normaliseDigits(fee) };
  const valid = Object.values(values).every((v) => PPM.test(v));
  const current = view.settings;
  const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== current[k as keyof typeof values]));
  const summary = `${t('admin.pricing.buySpread')} ${valid ? formatPpmPercent(values.buySpreadPpm) : '—'} · ${t('admin.pricing.sellSpread')} ${
    valid ? formatPpmPercent(values.sellSpreadPpm) : '—'
  } · ${t('admin.pricing.fee')} ${valid ? formatPpmPercent(values.feePpm) : '—'}`;

  return (
    <div className="admin__panel">
      <h2 className="sg-t-title">{t('admin.pricing.buySpread')} / {t('admin.pricing.sellSpread')} / {t('admin.pricing.fee')}</h2>
      <p className="sg-t-caption admin__muted">{t('admin.pricing.hint')}</p>
      <TextField label={t('admin.pricing.buySpread')} description={t('admin.pricing.ppmHint')} value={buy} onChange={setBuy} inputDir="ltr" inputMode="numeric" />
      <TextField label={t('admin.pricing.sellSpread')} description={t('admin.pricing.ppmHint')} value={sell} onChange={setSell} inputDir="ltr" inputMode="numeric" />
      <TextField label={t('admin.pricing.fee')} description={t('admin.pricing.feeHint')} value={fee} onChange={setFee} inputDir="ltr" inputMode="numeric" />
      {valid
        ? view.instruments
            .filter((i) => i.latest)
            .map((i) => <PreviewLine key={i.instrument} instrument={i.instrument} mid={i.latest!.midToman} buy={values.buySpreadPpm} sell={values.sellSpreadPpm} />)
        : null}
      {submitted ? <Alert tone="success" title={t('admin.pricing.submitted')} /> : null}
      <ConfirmAction
        label={t('admin.pricing.submitSecond')}
        title={t('admin.pricing.submitSecond')}
        description={summary}
        isDisabled={!valid || Object.keys(changed).length === 0}
        busy={action.busy}
        extra={action.error ? <Alert tone="danger" title={action.error} /> : undefined}
        onConfirm={async () => {
          const res = await action.run('/v1/staff/approvals', { type: 'UPDATE_SPREAD_FEE', payload: changed });
          setSubmitted(res !== null);
          return res !== null;
        }}
      />
    </div>
  );
}

export function PricingPage() {
  const q = useStaffQuery<{ pricing: StaffPricingView }>(['staff-pricing'], '/v1/staff/pricing');
  const publish = useStaffAction(['staff-pricing']);
  const ingest = useStaffAction(['staff-pricing']);
  const view = q.data?.pricing;
  const settingsLine = view
    ? `${t('admin.pricing.buySpread')} ${formatPpmPercent(view.settings.buySpreadPpm)} · ${t('admin.pricing.sellSpread')} ${formatPpmPercent(
        view.settings.sellSpreadPpm,
      )} · ${t('admin.pricing.fee')} ${formatPpmPercent(view.settings.feePpm)}`
    : '';

  return (
    <AdminPage
      title={t('admin.pricing')}
      actions={
        <div className="admin__actions">
          <ConfirmAction
            label={t('admin.pricing.ingest')}
            title={t('admin.pricing.ingest')}
            description={`${t('instrument.GOLD_750')} · ${t('instrument.EMAMI_COIN')}`}
            variant="secondary"
            busy={ingest.busy}
            extra={ingest.error ? <Alert tone="danger" title={ingest.error} /> : undefined}
            onConfirm={async () => (await ingest.run('/v1/staff/pricing/ingest', {})) !== null}
          />
          <ConfirmAction
            label={t('admin.pricing.publish')}
            title={t('admin.pricing.publish')}
            description={settingsLine}
            isDisabled={!view}
            busy={publish.busy}
            extra={publish.error ? <Alert tone="danger" title={publish.error} /> : undefined}
            onConfirm={async () => (await publish.run('/v1/staff/pricing/publish', {})) !== null}
          />
        </div>
      }
    >
      {q.isPending ? <TableSkeleton /> : q.isError || !view ? <LoadError /> : (
        <>
          <div className="admin__grid">
            {view.instruments.map((i) => <InstrumentPanel key={i.instrument} i={i} />)}
          </div>
          <SpreadFeeForm view={view} />
        </>
      )}
    </AdminPage>
  );
}
