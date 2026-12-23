import { t } from '@sharghi/i18n';
import { Alert } from '@sharghi/ui';
import { useHealth } from './health.js';
import { useOnline } from './online.js';

/** Only a problem is shown: the design boards carry no "system is up" banner. */
export function HealthAlert() {
  const { data, isError } = useHealth();
  const online = useOnline();
  // The offline strip already says why nothing answers.
  if (!online) return null;
  if (isError || data?.status === 'down') return <Alert tone="danger" title={t('health.down')} />;
  if (data?.status === 'degraded') return <Alert tone="warning" title={t('health.down')} />;
  return null;
}
