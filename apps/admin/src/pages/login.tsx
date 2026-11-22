import { newIdempotencyKey } from '@sharghi/contracts';
import { normaliseDigits, t } from '@sharghi/i18n';
import { Alert, Button, TextField } from '@sharghi/ui';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { ApiError, staffApi } from '../api.js';

export function StaffLoginPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = normaliseDigits(totp).replace(/\D/g, '');

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await staffApi('/v1/staff/auth/login', {
        method: 'POST',
        body: { username: username.trim().toLowerCase(), password, totp: code },
        idempotencyKey: newIdempotencyKey(),
      });
      void navigate({ to: '/deposits' });
    } catch (err) {
      setError(err instanceof ApiError ? err.code : t('health.down'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin__login">
      <h1 className="sg-t-title-lg">{t('admin.login.title')}</h1>
      <p className="sg-t-body admin__muted">{t('admin.login.subtitle')}</p>
      <TextField label={t('admin.login.username')} value={username} onChange={setUsername} inputDir="ltr" autoComplete="username" />
      <TextField label={t('admin.login.password')} value={password} onChange={setPassword} type="password" inputDir="ltr" autoComplete="current-password" />
      <TextField label={t('admin.login.totp')} description={t('admin.login.totpHint')} value={totp} onChange={setTotp} inputDir="ltr" inputMode="numeric" autoComplete="one-time-code" />
      {error ? <Alert tone="danger" title={error} /> : null}
      <Button variant="primary" fullWidth loading={busy} isDisabled={busy || !username || !password || code.length !== 6} onPress={() => void submit()}>
        {t('admin.login.submit')}
      </Button>
    </section>
  );
}
