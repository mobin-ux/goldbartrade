import { customerBroadcastResponseSchema, homeBannerResponseSchema, newIdempotencyKey } from '@sharghi/contracts';
import { formatDateTimeLine, t } from '@sharghi/i18n';
import { CloseIcon, IconButton, TapButton } from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { api, useApiQuery } from '../api.js';
import { BackHeader, ErrorState, Loading, Screen } from './common.js';

/* Messages staff send from AdminBroadcast (slice 6d). Neither the banner nor this page has a board (P6-46). */

const BANNER_KEY = ['home-banner'] as const;

/** The newest staff message on the home screen, until the customer closes it or its days are over. */
export function HomeBanner() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useApiQuery(BANNER_KEY, '/v1/broadcasts/banner', homeBannerResponseSchema);
  const [closing, setClosing] = useState<string | null>(null);
  const banner = query.data?.banner;
  if (!banner || banner.id === closing) return null;

  async function close(id: string) {
    setClosing(id);
    try {
      await api(`/v1/broadcasts/${id}/dismiss`, { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() });
      await queryClient.invalidateQueries({ queryKey: BANNER_KEY });
    } catch {
      // not saved: show it again rather than hide it only here
      setClosing(null);
    }
  }

  return (
    <section className="news-banner" aria-label={t('news.banner')}>
      <TapButton className="news-banner__open sg-focusable" onPress={() => void navigate({ to: '/news/$id', params: { id: banner.id } })}>
        <span className="news-banner__title">{banner.title}</span>
        <span className="news-banner__body">{banner.body}</span>
      </TapButton>
      <IconButton aria-label={t('news.close')} icon={<CloseIcon size={18} />} onPress={() => void close(banner.id)} />
    </section>
  );
}

/** `/news/$id`: the full message. Opening it is what AdminBroadcast counts as "باز شده". */
export function NewsPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const queryClient = useQueryClient();
  const query = useApiQuery(['news', id], `/v1/broadcasts/${id}`, customerBroadcastResponseSchema);
  const loaded = query.data !== undefined;
  useEffect(() => {
    if (!loaded) return;
    api(`/v1/broadcasts/${id}/open`, { method: 'POST', body: {}, idempotencyKey: newIdempotencyKey() })
      .then(() => queryClient.invalidateQueries({ queryKey: ['notifications'] }))
      .catch(() => undefined); // only a statistic and the unread dot: the message is already on screen
  }, [id, loaded, queryClient]);

  const header = <BackHeader title={t('news.title')} backTo="/notifications" />;
  if (query.isPending) return <Screen header={header}><Loading /></Screen>;
  if (query.isError) return <Screen header={header}><ErrorState onRetry={() => void query.refetch()} /></Screen>;
  const m = query.data.broadcast;
  return (
    <Screen header={header} gap={16}>
      <article className="news">
        <h2 className="news__title">{m.title}</h2>
        <p className="news__time">{formatDateTimeLine(new Date(m.sentAt))}</p>
        <p className="news__body">{m.body}</p>
      </article>
    </Screen>
  );
}
