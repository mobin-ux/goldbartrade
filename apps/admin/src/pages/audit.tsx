import { AUDIT_SECTIONS, type AuditSection, type StaffAuditEvent, type StaffAuditList } from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, hasMessage, t, toPersianDigits } from '@sharghi/i18n';
import { Alert } from '@sharghi/ui';
import { useState } from 'react';
import { useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { AdmPageHead, Flash, LoadError, TableSkeleton, useFlash } from './common.js';
import { saveCsv } from './csv.js';
import { addDays, tehranToday } from './jalali.js';
import { Select } from './orders.js';

const PER_PAGE = 50;
const DAYS = ['today', 'yesterday', 'week'] as const;
type Day = (typeof DAYS)[number];

function dayRange(day: Day, today: string): { from: string; to: string } {
  if (day === 'yesterday') return { from: addDays(today, -1), to: addDays(today, -1) };
  if (day === 'week') return { from: addDays(today, -6), to: today };
  return { from: today, to: today };
}

/** The event's Persian name; codes without one are shown as recorded. */
export function auditEventLabel(action: string): string {
  const key = `admin.audit.act.${action}`;
  return hasMessage(key) ? t(key) : action;
}

function whoText(e: StaffAuditEvent): string {
  if (e.actorType === 'staff') return e.actorName ?? '—';
  if (e.actorType === 'customer') return t('admin.audit.customer');
  if (e.actorType === 'anonymous') return t('admin.audit.anonymous');
  return t('admin.audit.system');
}

const objectOf = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const shortValue = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));

/**
 * The details column: the refusal reason of a failed sign-in, the old and new value of a changed
 * setting, any recorded reason, otherwise the record the event touched.
 */
export function auditDetails(e: StaffAuditEvent): string {
  const after = objectOf(e.after);
  if (e.action === 'staff.login.failed' && typeof after['reason'] === 'string') {
    const key = `admin.audit.why.${after['reason']}`;
    const reason = hasMessage(key) ? t(key) : after['reason'];
    return typeof after['username'] === 'string' ? `${reason} · ${after['username']}` : reason;
  }
  if (e.action === 'setting.changed' && e.entityId) {
    return `${e.entityId}: ${shortValue(e.before)} ← ${shortValue(e.after)}`;
  }
  if (typeof after['reason'] === 'string' && after['reason'] !== '') {
    return fillMessage(t('admin.audit.reason'), { reason: after['reason'] });
  }
  if (e.entityType && e.entityId) return `${e.entityType} · ${e.entityId.slice(-8)}`;
  return '—';
}

/** AdminAudit board: the append-only activity trail, filtered and paged on the server. */
export function AuditPage() {
  const [q, setQ] = useState('');
  const [actorId, setActorId] = useState('');
  const [section, setSection] = useState<AuditSection | ''>('');
  const [day, setDay] = useState<Day>('today');
  const [offset, setOffset] = useState(0);
  const [exportError, setExportError] = useState(false);
  const flash = useFlash();
  const reset = (apply: () => void) => {
    apply();
    setOffset(0);
  };

  const today = tehranToday();
  const range = dayRange(day, today);
  const params = new URLSearchParams({ from: range.from, to: range.to });
  if (actorId) params.set('actorId', actorId);
  if (section) params.set('section', section);
  if (q.trim()) params.set('q', q.trim());
  const filters = params.toString();
  params.set('offset', String(offset));
  params.set('limit', String(PER_PAGE));
  const list = useStaffQuery<StaffAuditList>(['staff-audit', params.toString()], `/v1/staff/audit?${params.toString()}`, { refetchIntervalMs: 30_000 });
  const d = list.data;

  async function exportCsv() {
    setExportError(false);
    try {
      await saveCsv(`/v1/staff/audit/export.csv?${filters}`, `audit-${range.from}-${range.to}.csv`);
      flash.show(t('admin.audit.exported'));
    } catch {
      setExportError(true);
    }
  }

  const timePattern = day === 'week' ? 'MM/dd HH:mm:ss' : 'HH:mm:ss';
  return (
    <>
      <AdmPageHead title={t('admin.nav.audit')} subtitle={t('admin.audit.subtitle')}>
        <button type="button" className="adm-btn adm-btn--secondary" onClick={() => void exportCsv()}>
          <I.DownloadIcon size={18} />
          <span>{t('admin.audit.export')}</span>
        </button>
      </AdmPageHead>
      {exportError ? <Alert tone="danger" title={t('admin.audit.exportFailed')} /> : null}
      <section className="adm-card adm-card--list" aria-label={t('admin.nav.audit')}>
        <div className="adm-ofilters">
          <div className="adm-ofilters__tools">
            <label className="adm-osearch">
              <I.SearchIcon size={16} />
              <input
                value={q}
                onChange={(e) => reset(() => setQ(e.target.value))}
                placeholder={t('admin.audit.search')}
                aria-label={t('admin.audit.search')}
              />
            </label>
            <Select width={160} label={t('admin.audit.who')} value={actorId} onChange={(v) => reset(() => setActorId(v))}>
              <option value="">{t('admin.audit.whoAll')}</option>
              {(d?.staff ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select width={150} label={t('admin.audit.sectionLabel')} value={section} onChange={(v) => reset(() => setSection(v as AuditSection | ''))}>
              <option value="">{t('admin.audit.sectionAll')}</option>
              {AUDIT_SECTIONS.map((s) => (
                <option key={s} value={s}>
                  {t(`admin.audit.section.${s}`)}
                </option>
              ))}
            </Select>
            <Select width={120} label={t('admin.audit.dayLabel')} value={day} onChange={(v) => reset(() => setDay(v as Day))}>
              {DAYS.map((k) => (
                <option key={k} value={k}>
                  {t(`admin.audit.day.${k}`)}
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
              <table className="adm-tbl adm-audit__tbl" aria-label={t('admin.nav.audit')}>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.audit.col.time')}</th>
                    <th scope="col">{t('admin.audit.col.who')}</th>
                    <th scope="col">{t('admin.audit.col.section')}</th>
                    <th scope="col">{t('admin.audit.col.event')}</th>
                    <th scope="col" className="adm-o1">
                      {t('admin.audit.col.details')}
                    </th>
                    <th scope="col" className="adm-o2">
                      {t('admin.audit.col.ip')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.events.map((e) => (
                    <tr key={e.seq}>
                      <td>
                        <span dir="ltr">{formatTehranJalali(new Date(e.createdAt), timePattern)}</span>
                      </td>
                      <td>
                        <span className="adm-tbl__strong">{whoText(e)}</span>
                      </td>
                      <td>
                        <span className="adm-tag">{t(`admin.audit.section.${e.section}`)}</span>
                      </td>
                      <td>
                        <span className="adm-tbl__strong">{auditEventLabel(e.action)}</span>
                      </td>
                      <td className="adm-o1">
                        <span className="adm-audit__details">
                          <bdi>{auditDetails(e)}</bdi>
                        </span>
                      </td>
                      <td className="adm-o2">
                        <span dir="ltr">{e.ip ? toPersianDigits(e.ip) : '—'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {d.events.length === 0 ? <p className="adm-empty adm-card__body">{t('admin.audit.empty')}</p> : null}
            </div>
            <Pager total={d.total} shown={d.events.length} offset={offset} day={day} onOffset={setOffset} />
          </>
        )}
      </section>
      <Flash message={flash.message} />
    </>
  );
}

function Pager({ total, shown, offset, day, onOffset }: { total: number; shown: number; offset: number; day: Day; onOffset: (n: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.floor(offset / PER_PAGE) + 1;
  return (
    <div className="adm-pager">
      <span className="adm-caption">
        {fillMessage(t('admin.audit.count'), {
          shown: toPersianDigits(shown),
          total: toPersianDigits(total.toLocaleString('en-US')).replace(/,/g, '٬'),
          what: t(`admin.audit.what.${day}`),
        })}
      </span>
      <div className="adm-pager__nav">
        <button
          type="button"
          className="adm-iconbtn"
          aria-label={t('admin.audit.prev')}
          title={t('admin.audit.prev')}
          disabled={offset === 0}
          onClick={() => onOffset(Math.max(0, offset - PER_PAGE))}
        >
          <I.ChevronStartIcon />
        </button>
        <span className="adm-pager__page">{fillMessage(t('admin.audit.page'), { page: toPersianDigits(page), pages: toPersianDigits(pages) })}</span>
        <button
          type="button"
          className="adm-iconbtn"
          aria-label={t('admin.audit.next')}
          title={t('admin.audit.next')}
          disabled={offset + PER_PAGE >= total}
          onClick={() => onOffset(offset + PER_PAGE)}
        >
          <I.ChevronIcon />
        </button>
      </div>
    </div>
  );
}
