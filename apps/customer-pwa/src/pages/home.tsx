import { publishedPriceListResponseSchema, type PublishedPriceView } from '@sharghi/contracts';
import { formatToman, t } from '@sharghi/i18n';
import { HomeActionButton, Icons, ListRow, PriceChange, RowList, Skeleton, StatusBadge } from '@sharghi/ui';
import { useNavigate } from '@tanstack/react-router';
import { useApiQuery, useCustomerStream } from '../api.js';

const SLUG = { GOLD_750: 'gold', EMAMI_COIN: 'coin' } as const;

function change(p: PublishedPriceView) {
  if (p.change24hToman === null) return null;
  const v = BigInt(p.change24hToman);
  const direction = v > 0n ? 'up' : v < 0n ? 'down' : 'flat';
  return <PriceChange direction={direction} value={formatToman(v < 0n ? -v : v)} />;
}

/** Home price strip: the published BUY price per instrument (server figures only), live over SSE. */
export function PriceStrip() {
  const navigate = useNavigate();
  const prices = useApiQuery(['prices', 'BUY'], '/v1/prices', publishedPriceListResponseSchema, { refetchInterval: 30_000 });
  useCustomerStream({ price: [['prices', 'BUY']] });
  if (prices.isPending) return <Skeleton height={72} />;
  if (prices.isError || prices.data.prices.length === 0) return null;
  return (
    <RowList>
      {prices.data.prices.map((p) => (
        <ListRow
          key={p.instrument}
          title={t(`instrument.${p.instrument}`)}
          subtitle={
            <>
              {t('trade.buyPrice')} {p.stale ? <StatusBadge tone="warning">{t('trade.priceStale')}</StatusBadge> : null}
            </>
          }
          trailing={
            <span className="app__stack">
              <span className="sg-t-body-strong">
                {formatToman(BigInt(p.priceToman))} {t('common.toman')}
              </span>
              {change(p)}
            </span>
          }
          onPress={() => void navigate({ to: '/buy/$instrument', params: { instrument: SLUG[p.instrument] } })}
        />
      ))}
    </RowList>
  );
}

export function Home() {
  const navigate = useNavigate();
  return (
    <section className="app__section app__stack">
      <h2 className="sg-t-title-lg">{t('nav.home')}</h2>
      <PriceStrip />
      <div className="app__row">
        <HomeActionButton icon={<Icons.ArrowDown />} label={t('wallet.deposit')} onPress={() => void navigate({ to: '/deposit' })} />
        <HomeActionButton icon={<Icons.ArrowUp />} label={t('wallet.withdraw')} onPress={() => void navigate({ to: '/withdraw' })} />
        <HomeActionButton icon={<Icons.Wallet />} label={t('wallet.title')} onPress={() => void navigate({ to: '/wallet' })} />
      </div>
      <div className="app__row">
        <HomeActionButton icon={<Icons.Trade />} label={t('trade.buy')} onPress={() => void navigate({ to: '/buy/$instrument', params: { instrument: 'gold' } })} />
        <HomeActionButton icon={<Icons.Trade />} label={t('trade.sell')} onPress={() => void navigate({ to: '/sell/$instrument', params: { instrument: 'gold' } })} />
      </div>
    </section>
  );
}
