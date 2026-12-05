import { t } from '@sharghi/i18n';
import { Alert } from '@sharghi/ui';
import { useHealth } from './health.js';

/** Only a problem is shown: the design boards carry no "system is up" banner. */
export function HealthAlert() {
  const { data, isError } = useHealth();
  if (isError || data?.status === 'down') return <Alert tone="danger" title={t('health.down')} />;
  if (data?.status === 'degraded') return <Alert tone="warning" title={t('health.down')} />;
  return null;
}
