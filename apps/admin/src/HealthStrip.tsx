import { t } from '@sharghi/i18n';
import { StatusBadge } from '@sharghi/ui';
import { API_URL, useHealth } from './health.js';

export function HealthStrip() {
  const { data, isPending, isError } = useHealth();

  const badge = isPending ? (
    <StatusBadge tone="neutral" aria-busy="true">
      …
    </StatusBadge>
  ) : isError || data.status === 'down' ? (
    <StatusBadge tone="danger" role="status">
      {t('health.down')}
    </StatusBadge>
  ) : data.status === 'degraded' ? (
    <StatusBadge tone="warning" role="status">
      {t('health.down')}
    </StatusBadge>
  ) : (
    <StatusBadge tone="success" role="status">
      {t('health.ok')}
    </StatusBadge>
  );

  return (
    <div className="admin__health">
      {badge}
      <span className="admin__health-url sg-t-caption sg-ltr">{API_URL}/health</span>
    </div>
  );
}
