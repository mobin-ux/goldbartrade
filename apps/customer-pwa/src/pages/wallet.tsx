import { transactionListResponseSchema, walletResponseSchema } from '@sharghi/contracts';
import { formatGramsFromMg, formatTehranJalali, formatTomanFromRial, t, toPersianDigits } from '@sharghi/i18n';
import { Alert, Button, Icons, RowList, SummaryRow, TransactionRow } from '@sharghi/ui';
import { useNavigate } from '@tanstack/react-router';
import { useApiQuery } from '../api.js';
import { Empty, ErrorState, Loading, Page, stateBadge } from './common.js';

export function WalletPage() {
  const navigate = useNavigate();
  const wallet = useApiQuery(['wallet'], '/v1/wallet', walletResponseSchema);
  if (wallet.isPending) return <Page header="large" title={t('wallet.title')}><Loading /></Page>;
  if (wallet.isError) return <Page header="large" title={t('wallet.title')}><ErrorState onRetry={() => void wallet.refetch()} /></Page>;
  const w = wallet.data.wallet;
  const toman = (irr: string) => `${formatTomanFromRial(irr)} ${t('common.toman')}`;

  return (
    <Page header="large" title={t('wallet.title')}>
      <h3 className="sg-t-title">{t('wallet.cashWallet')}</h3>
      <SummaryRow label={t('wallet.available')} value={toman(w.irr.available)} strong />
      <SummaryRow label={t('wallet.pendingDeposit')} value={toman(w.irr.pendingDeposits)} />
      <SummaryRow label={t('wallet.reservedWithdrawal')} value={toman(w.irr.reservedWithdrawal)} divider />
      {w.irr.pendingDeposits !== '0' ? <Alert tone="info" title={t('wallet.pendingNote')} /> : null}
      <div className="app__row">
        <Button variant="primary" fullWidth iconStart={<Icons.ArrowDown />} onPress={() => void navigate({ to: '/deposit' })}>
          {t('wallet.deposit')}
        </Button>
        <Button variant="secondary" fullWidth iconStart={<Icons.ArrowUp />} onPress={() => void navigate({ to: '/withdraw' })}>
          {t('wallet.withdraw')}
        </Button>
      </div>
      <RowList>
        <SummaryRow label={t('wallet.gold')} value={`${formatGramsFromMg(BigInt(w.goldMg.available))} ${t('wallet.gram')}`} />
        <SummaryRow label={t('wallet.coin')} value={`${toPersianDigits(w.coins.available)} ${t('wallet.piece')}`} />
      </RowList>
    </Page>
  );
}

export function TransactionsPage() {
  const navigate = useNavigate();
  const txs = useApiQuery(['transactions'], '/v1/transactions', transactionListResponseSchema);
  if (txs.isPending) return <Page header="large" title={t('tx.title')}><Loading /></Page>;
  if (txs.isError) return <Page header="large" title={t('tx.title')}><ErrorState onRetry={() => void txs.refetch()} /></Page>;
  const rows = txs.data.transactions;
  return (
    <Page header="large" title={t('tx.title')}>
      {rows.length === 0 ? (
        <Empty />
      ) : (
        <RowList>
          {rows.map((r) => (
            <TransactionRow
              key={r.id}
              kind={r.kind}
              icon={r.kind === 'deposit' ? <Icons.ArrowDown /> : <Icons.ArrowUp />}
              title={r.kind === 'deposit' ? t('tx.deposit') : t('tx.withdraw')}
              subtitle={formatTehranJalali(new Date(r.createdAt))}
              amount={`${r.kind === 'deposit' ? '+' : '–'}${formatTomanFromRial(r.amountIrr)} ${t('common.toman')}`}
              status={stateBadge(r.kind, r.state)}
              onPress={() =>
                void navigate(r.kind === 'deposit' ? { to: '/deposit/$id', params: { id: r.id } } : { to: '/withdrawals/$id', params: { id: r.id } })
              }
            />
          ))}
        </RowList>
      )}
    </Page>
  );
}
