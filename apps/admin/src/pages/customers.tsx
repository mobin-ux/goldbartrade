import { STAFF_CUSTOMER_GROUPS, STAFF_CUSTOMER_SORTS, type StaffCustomerGroup, type StaffCustomerList, type StaffCustomerRow, type StaffCustomerSort } from '@sharghi/contracts';
import { fillMessage, formatDayLabel, formatGramsFromMg, formatMaskedMobile, formatTehranJalali, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import { Alert } from '@sharghi/ui';
import { Link, useSearch } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';
import { useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { AdmPageHead, Flash, LoadError, StatusDot, TableSkeleton, toman, useFlash, type StatusDotTone } from './common.js';
import { saveCsv } from './csv.js';
import { OrderCard, Select } from './orders.js';

const PER_PAGE = 10;

/** The boards' status cell: blocked red, restricted / watched amber, below level 2 grey, else green. */
export function customerStatus(c: Pick<StaffCustomerRow, 'status' | 'level' | 'watched'>): { tone: StatusDotTone; label: string } {
  if (c.status === 'BLOCKED') return { tone: 'danger', label: t('admin.cust.st.blocked') };
  if (c.status === 'RESTRICTED') return { tone: 'warning', label: t('admin.cust.st.restricted') };
  if (c.level === 'L0' || c.level === 'L1') return { tone: 'neutral', label: t('admin.cust.st.pending') };
  if (c.watched) return { tone: 'warning', label: t('admin.cust.st.watched') };
  return { tone: 'success', label: t('admin.cust.st.active') };
}

/** "امروز ۱۹:۳۸", "دیروز ۲۲:۱۰", older days without the time ("۲۰ آبان"). */
export function lastSeen(iso: string): string {
  const d = new Date(iso);
  const day = formatDayLabel(d);
  const recent = day === formatDayLabel(new Date()) || day === formatDayLabel(new Date(Date.now() - 86_400_000));
  return recent ? `${day} ${formatTehranJalali(d, 'HH:mm')}` : day;
}

/** AdminCustomers, drawn as the board: four figures, chips, search / level / sort, ten rows a page, CSV export. */
export function CustomersPage() {
  // the top-bar search lands here as ?q= (a mobile number or a name)
  const fromUrl = useSearch({ strict: false }).q ?? '';
  const [q, setQ] = useState(fromUrl);
  const [seen, setSeen] = useState(fromUrl);
  const [group, setGroup] = useState<StaffCustomerGroup>('all');
  const [level, setLevel] = useState('');
  const [sort, setSort] = useState<StaffCustomerSort>('activity');
  const [offset, setOffset] = useState(0);
  if (fromUrl !== seen) {
    setSeen(fromUrl);
    setQ(fromUrl);
    setOffset(0);
  }
  const search = useDeferredValue(q.trim());
  const flash = useFlash();
  const [exportError, setExportError] = useState(false);

  const params = new URLSearchParams({ group, sort });
  if (level) params.set('level', level);
  if (search) params.set('q', search);
  const filters = params.toString();
  params.set('offset', String(offset));
  params.set('limit', String(PER_PAGE));
  const list = useStaffQuery<StaffCustomerList>(['staff-customers', params.toString()], `/v1/staff/customers?${params.toString()}`);
  const d = list.data;
  const reset = (fn: () => void) => {
    fn();
    setOffset(0);
  };

  async function exportCsv() {
    setExportError(false);
    try {
      await saveCsv(`/v1/staff/customers/export.csv?${filters}`, 'customers.csv');
      flash.show(t('admin.cust.exported'));
    } catch {
      setExportError(true);
    }
  }

  return (
    <>
      <AdmPageHead title={t('admin.customers')} subtitle={t('admin.cust.subtitle')}>
        <button type="button" className="adm-btn adm-btn--secondary" onClick={() => void exportCsv()}>
          <I.DownloadIcon />
          <span>{t('admin.orders.export')}</span>
        </button>
      </AdmPageHead>
      {exportError ? <Alert tone="danger" title={t('common.error')} /> : null}
      {d ? (
        <div className="adm-ocards">
          <OrderCard label={t('admin.cust.kpi.all')} value={count(d.kpis.total)} hint={fillMessage(t('admin.cust.kpi.allHint'), { n: count(d.kpis.verified) })} />
          <OrderCard label={t('admin.cust.kpi.active')} value={count(d.kpis.activeThisMonth)} hint={t('admin.cust.kpi.activeHint')} />
          <OrderCard label={t('admin.cust.kpi.signups')} value={count(d.kpis.signupsToday)} hint={fillMessage(t('admin.cust.kpi.signupsHint'), { n: count(d.kpis.signupsTodayL1) })} />
          <OrderCard label={t('admin.cust.kpi.blocked')} value={`${count(d.kpis.blocked)} / ${count(d.kpis.watched)}`} hint={t('admin.cust.kpi.blockedHint')} />
        </div>
      ) : null}

      <section className="adm-card adm-card--list" aria-label={t('admin.cust.list')}>
        <div className="adm-ofilters">
          <div role="radiogroup" aria-label={t('admin.cust.filter')} className="adm-chips">
            {STAFF_CUSTOMER_GROUPS.map((g) => (
              <label key={g} className="adm-chip">
                <input type="radio" name="cst" checked={group === g} onChange={() => reset(() => setGroup(g))} />
                <span>
                  {t(`admin.cust.tab.${g}`)}
                  {d ? (
                    <>
                      {' '}
                      <span className="adm-chip__count">{count(d.counts[g])}</span>
                    </>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
          <div className="adm-ofilters__tools">
            <label className="adm-osearch">
              <I.SearchIcon size={16} />
              <input value={q} onChange={(e) => reset(() => setQ(e.target.value))} placeholder={t('admin.cust.search')} aria-label={t('admin.cust.search')} />
            </label>
            <Select width={130} label={t('admin.level')} value={level} onChange={(v) => reset(() => setLevel(v))}>
              <option value="">{t('admin.cust.allLevels')}</option>
              <option value="L1">{t('level.L1')}</option>
              <option value="L2">{t('level.L2')}</option>
              <option value="L3">{t('level.L3')}</option>
            </Select>
            <Select width={170} label={t('admin.cust.sort')} value={sort} onChange={(v) => reset(() => setSort(v as StaffCustomerSort))}>
              {STAFF_CUSTOMER_SORTS.map((s) => (
                <option key={s} value={s}>
                  {t(`admin.cust.sort.${s}`)}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {list.isPending ? (
          <TableSkeleton />
        ) : list.isError || !d ? (
          <LoadError error={list.error} />
        ) : (
          <>
            <div className="adm-hscroll">
              <table className="adm-tbl adm-cust__tbl" aria-label={t('admin.cust.list')}>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.customer')}</th>
                    <th scope="col">{t('admin.level')}</th>
                    <th scope="col" className="adm-tbl__end">
                      {t('admin.cust.col.wallet')}
                    </th>
                    <th scope="col" className="adm-tbl__end">
                      {t('admin.cust.col.gold')}
                    </th>
                    <th scope="col" className="adm-tbl__end adm-o1">
                      {t('admin.cust.col.coins')}
                    </th>
                    <th scope="col" className="adm-o2">
                      {t('admin.cust.col.last')}
                    </th>
                    <th scope="col">{t('admin.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.customers.map((c) => {
                    const st = customerStatus(c);
                    return (
                      <tr key={c.id}>
                        <td>
                          <span className="adm-who">
                            <Link to="/customers/$id" params={{ id: c.id }} className="adm-who__name adm-wd__name">
                              {c.name ?? formatMaskedMobile(c.mobileMasked)}
                            </Link>
                            <span className="adm-who__sub">
                              <span dir="ltr">{formatMaskedMobile(c.mobileMasked)}</span>
                            </span>
                          </span>
                        </td>
                        <td>{tDynamic(`level.${c.level}`)}</td>
                        <td className="adm-tbl__end">
                          <span className="adm-tbl__mid">{toman(c.walletIrr)}</span>
                        </td>
                        <td className="adm-tbl__end">{formatGramsFromMg(BigInt(c.goldMg))}</td>
                        <td className="adm-tbl__end adm-o1">{toPersianDigits(c.coins)}</td>
                        <td className="adm-o2">{lastSeen(c.lastActivityAt)}</td>
                        <td>
                          <StatusDot tone={st.tone}>{st.label}</StatusDot>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {d.customers.length === 0 ? <p className="adm-empty adm-card__body">{t('common.empty')}</p> : null}
            </div>
            <div className="adm-pager">
              <span className="adm-caption">{fillMessage(t('admin.cust.showing'), { n: count(d.customers.length), total: count(d.total) })}</span>
              <div className="adm-pager__nav">
                <button type="button" className="adm-iconbtn" aria-label={t('admin.orders.prevPage')} title={t('admin.orders.prevPage')} disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PER_PAGE))}>
                  <I.ChevronStartIcon />
                </button>
                <span className="adm-pager__page">
                  {fillMessage(t('admin.orders.page'), { page: count(Math.floor(offset / PER_PAGE) + 1), pages: count(Math.max(1, Math.ceil(d.total / PER_PAGE))) })}
                </span>
                <button type="button" className="adm-iconbtn" aria-label={t('admin.orders.nextPage')} title={t('admin.orders.nextPage')} disabled={offset + PER_PAGE >= d.total} onClick={() => setOffset(offset + PER_PAGE)}>
                  <I.ChevronIcon />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      <Flash message={flash.message} />
    </>
  );
}

/** A whole count with the Persian thousands separator ("۴٬۸۱۲"). */
const count = (n: number): string => toPersianDigits(n.toLocaleString('en-US').replace(/,/g, '٬'));
