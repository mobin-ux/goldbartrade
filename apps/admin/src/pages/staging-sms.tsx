import { t, toPersianDigits } from '@sharghi/i18n';
import { Alert, TextField } from '@sharghi/ui';
import { useState } from 'react';
import { ApiError, useStaffQuery } from '../api.js';
import { AdminPage, LoadError, TableSkeleton, when } from './common.js';

interface InboxMessage {
  mobile: string;
  code: string;
  sentAt: string;
}

/** Built into the admin panel only for staging (VITE_STAGING=1); the API answers 404 elsewhere. */
export const STAGING_TOOLS = import.meta.env.VITE_STAGING === '1';

/**
 * STAGING ONLY: one-time codes the staging SMS inbox received instead of sending them, so the
 * General Manager can test customer login before a real SMS provider is connected.
 */
export function StagingSmsPage() {
  const [mobile, setMobile] = useState('');
  const filter = mobile.trim();
  const path = filter ? `/v1/staff/staging/sms-inbox?mobile=${encodeURIComponent(filter)}` : '/v1/staff/staging/sms-inbox';
  const inbox = useStaffQuery<{ retentionMinutes: number; messages: InboxMessage[] }>(['staging-sms', filter], path, { refetchIntervalMs: 10_000 });
  const disabled = inbox.error instanceof ApiError && inbox.error.status === 404;

  return (
    <AdminPage title={t('admin.stagingSms')}>
      <Alert tone="warning" title={t('admin.stagingSms.notice')} />
      <div className="admin__filters">
        <TextField label={t('admin.stagingSms.mobile')} value={mobile} onChange={setMobile} inputMode="tel" inputDir="ltr" />
      </div>
      {disabled ? (
        <Alert tone="info" title={t('admin.stagingSms.disabled')} />
      ) : inbox.isPending ? (
        <TableSkeleton />
      ) : inbox.isError ? (
        <LoadError error={inbox.error} />
      ) : inbox.data.messages.length === 0 ? (
        <p className="sg-t-body">{t('admin.stagingSms.empty')}</p>
      ) : (
        <div className="admin__table-wrap">
          <table className="admin__table">
            <thead>
              <tr>
                <th>{t('admin.stagingSms.mobile')}</th>
                <th>{t('admin.stagingSms.code')}</th>
                <th>{t('admin.stagingSms.sentAt')}</th>
              </tr>
            </thead>
            <tbody>
              {inbox.data.messages.map((m) => (
                <tr key={`${m.mobile}-${m.sentAt}-${m.code}`}>
                  <td className="sg-ltr">{toPersianDigits(m.mobile)}</td>
                  <td className="sg-ltr sg-t-title">{toPersianDigits(m.code)}</td>
                  <td>{when(m.sentAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPage>
  );
}
