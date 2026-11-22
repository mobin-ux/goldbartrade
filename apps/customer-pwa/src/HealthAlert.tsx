import { t } from '@sharghi/i18n';
import { Alert, Skeleton } from '@sharghi/ui';
import { useHealth } from './health.js';

export function HealthAlert() {
  const { data, isPending, isError } = useHealth();

  if (isPending) {
    return (
      <div aria-busy="true" className="app__health">
        <Skeleton height={56} />
      </div>
    );
  }

  if (isError || data.status === 'down') {
    return (
      <div className="app__health">
        <Alert tone="danger" title={t('health.down')} />
      </div>
    );
  }

  if (data.status === 'degraded') {
    return (
      <div className="app__health">
        <Alert tone="warning" title={t('health.down')} />
      </div>
    );
  }

  return (
    <div className="app__health">
      <Alert tone="success" title={t('health.ok')} />
    </div>
  );
}
