import {
  deliveryListResponseSchema,
  depositListResponseSchema,
  orderListResponseSchema,
  SUPPORT_BODY_MAX,
  SUPPORT_TOPICS,
  supportInfoResponseSchema,
  supportTicketListResponseSchema,
  supportTicketResponseSchema,
  supportTicketSummaryResponseSchema,
  tradeTermsResponseSchema,
  withdrawalListResponseSchema,
  type SupportLinkType,
  type SupportLinkView,
  type SupportTicketStatus,
  type SupportTopic,
} from '@sharghi/contracts';
import { fillMessage, formatTehranJalali, formatTomanFromRial, t, tDynamic, toPersianDigits } from '@sharghi/i18n';
import {
  Alert,
  Button,
  CallIcon,
  ChatIcon,
  ChevronIcon,
  ConfirmDialog,
  FieldBox,
  FieldError,
  FieldHead,
  FieldHint,
  FlashToast,
  FormField,
  ScreenFooter,
  SearchIcon,
  StatusBadge,
  TapButton,
  type StatusTone,
} from '@sharghi/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { ApiError, api, useApiQuery, useMoneyMutation } from '../api.js';
import { BackHeader, Empty, ErrorState, Loading, Screen, useFlash } from './common.js';
import { ChipGroup } from './delivery.js';

/* Support.dc.html, plus the ticket screens that have no board (P6-32). */

const INFO_KEY = ['support-info'] as const;
const LIST_KEY = ['support-tickets'] as const;

function useSupportInfo() {
  return useApiQuery(INFO_KEY, '/v1/support/info', supportInfoResponseSchema);
}

/** "۰۲۱ ۰۰۰۰ ۰۰۰۰"-style digits for the call card; the number itself is what the company typed. */
function phoneText(phone: string): string {
  return toPersianDigits(phone);
}

/** Lower-cased text with Persian ی/ک and digits folded, for the FAQ search. */
function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[‌\s]+/g, ' ')
    .trim();
}

function minutesOf(seconds: number): string {
  return toPersianDigits(Math.max(1, Math.ceil(seconds / 60)));
}

/* ───────── /support (Support.dc.html) ───────── */

export function SupportPage() {
  const navigate = useNavigate();
  const info = useSupportInfo();
  const terms = useApiQuery(['trade-terms', 'GOLD_750', 'BUY'], '/v1/quotes/terms?instrument=GOLD_750&side=BUY', tradeTermsResponseSchema);
  const [q, setQ] = useState('');
  const header = <BackHeader title={t('support.title')} backTo="/account" />;
  if (info.isPending) return <Screen header={header}><Loading /></Screen>;
  if (info.isError) return <Screen header={header}><ErrorState onRetry={() => void info.refetch()} /></Screen>;
  const c = info.data.content;
  const tm = terms.data?.terms;

  const faq: Array<{ q: string; a: string }> = [
    ...(c.goldStorage ? [{ q: t('support.faq.storageQ'), a: c.goldStorage }] : []),
    { q: t('support.faq.waitQ'), a: fillMessage(t('support.faq.waitA'), { minutes: tm ? minutesOf(tm.reviewWindowSeconds) : '…' }) },
    { q: t('support.faq.depositQ'), a: t('support.faq.depositA') },
    ...(c.tradingHours ? [{ q: t('support.faq.hoursQ'), a: fillMessage(t('support.faq.hoursA'), { hours: c.tradingHours }) }] : []),
    { q: t('support.faq.deliveryQ'), a: t('support.faq.deliveryA') },
    { q: t('support.faq.payoutQ'), a: t('support.faq.payoutA') },
    { q: t('support.faq.feeQ'), a: t('support.faq.feeA') },
    { q: t('support.faq.spreadQ'), a: t('support.faq.spreadA') },
  ];
  const needle = fold(q);
  const shown = needle ? faq.filter((item) => fold(`${item.q} ${item.a}`).includes(needle)) : faq;

  return (
    <Screen header={header} gap={20}>
      <div className="sg-field-box sup-search">
        <SearchIcon size={20} className="sup-search__icon" />
        <input
          type="search"
          className="sup-search__input"
          placeholder={t('support.search')}
          aria-label={t('support.search')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className={`sup-cards${c.phone ? '' : ' sup-cards--one'}`}>
        {c.phone ? (
          <a className="sup-card sg-focusable" href={`tel:${c.phone}`}>
            <span className="sup-card__icon">
              <CallIcon size={22} />
            </span>
            <span className="sup-card__title">{t('support.call')}</span>
            <span className="sup-card__sub">
              <span dir="ltr">{phoneText(c.phone)}</span>
              {c.hours ? <span className="sup-card__hours">{c.hours}</span> : null}
            </span>
          </a>
        ) : null}
        <TapButton className="sup-card sg-focusable" onPress={() => void navigate({ to: '/support/tickets' })}>
          <span className="sup-card__icon">
            <ChatIcon size={22} />
          </span>
          <span className="sup-card__title">{t('support.ticket')}</span>
          <span className="sup-card__sub">{t('support.ticketSub')}</span>
        </TapButton>
      </div>
      <section className="set-group">
        <h2 className="set-group__title">{t('support.faq')}</h2>
        {shown.length === 0 ? (
          <p className="app__muted sg-t-body">{t('support.faqNone')}</p>
        ) : (
          <div className="price-faq">
            {shown.map((item) => (
              <details key={item.q} className="price-faq__item">
                <summary className="price-faq__q sg-focusable">
                  <span>{item.q}</span>
                  <span className="price-faq__chev">
                    <ChevronIcon direction="down" size={18} />
                  </span>
                </summary>
                <p className="price-faq__a">{item.a}</p>
              </details>
            ))}
          </div>
        )}
      </section>
      {c.terms || c.privacy ? (
        <div className="menu-list">
          {c.terms ? <LinkRow title={t('support.terms')} onPress={() => void navigate({ to: '/support/terms' })} /> : null}
          {c.privacy ? <LinkRow title={t('support.privacy')} onPress={() => void navigate({ to: '/support/privacy' })} /> : null}
        </div>
      ) : null}
    </Screen>
  );
}

function LinkRow({ title, sub, end, onPress }: { title: ReactNode; sub?: ReactNode; end?: ReactNode; onPress: () => void }) {
  return (
    <TapButton onPress={onPress} className="menu-row sg-focusable">
      <span className="menu-row__body">
        <span className="set-row__text">
          <span className="menu-row__title">{title}</span>
          {sub ? <span className="set-row__sub">{sub}</span> : null}
        </span>
        <span className="menu-row__end">
          {end}
          <ChevronIcon direction="end" size={18} className="menu-row__chevron" />
        </span>
      </span>
    </TapButton>
  );
}

/* ───────── /support/terms, /support/privacy ───────── */

function ContentPage({ field }: { field: 'terms' | 'privacy' }) {
  const info = useSupportInfo();
  const header = <BackHeader title={t(field === 'terms' ? 'support.terms' : 'support.privacy')} backTo="/support" />;
  if (info.isPending) return <Screen header={header}><Loading /></Screen>;
  if (info.isError) return <Screen header={header}><ErrorState onRetry={() => void info.refetch()} /></Screen>;
  const text = info.data.content[field];
  return <Screen header={header}>{text ? <div className="sup-doc">{text}</div> : <Empty />}</Screen>;
}

export function TermsPage() {
  return <ContentPage field="terms" />;
}

export function PrivacyPage() {
  return <ContentPage field="privacy" />;
}

/* ───────── /support/tickets ───────── */

function statusLook(status: SupportTicketStatus): { tone: StatusTone; label: string } {
  if (status === 'WAITING_CUSTOMER') return { tone: 'success', label: t('support.status.WAITING_CUSTOMER') };
  if (status === 'CLOSED') return { tone: 'neutral', label: t('support.status.CLOSED') };
  return { tone: 'warning', label: t('support.status.OPEN') };
}

function StatusWordOf({ status }: { status: SupportTicketStatus }) {
  const look = statusLook(status);
  return <StatusBadge tone={look.tone}>{look.label}</StatusBadge>;
}

function numberText(n: string): string {
  return fillMessage(t('support.number'), { n: toPersianDigits(n) });
}

export function TicketsPage() {
  const navigate = useNavigate();
  const list = useApiQuery(LIST_KEY, '/v1/support/tickets', supportTicketListResponseSchema);
  const header = <BackHeader title={t('support.myTickets')} backTo="/support" />;
  if (list.isPending) return <Screen header={header}><Loading /></Screen>;
  if (list.isError) return <Screen header={header}><ErrorState onRetry={() => void list.refetch()} /></Screen>;
  const { tickets, maxOpen } = list.data;
  const open = tickets.filter((x) => x.status !== 'CLOSED').length;
  const full = open >= maxOpen;
  const footer = (
    <ScreenFooter gap={8}>
      {full ? <FieldHint>{fillMessage(t('support.limit'), { n: toPersianDigits(maxOpen) })}</FieldHint> : null}
      <Button variant="primary" size="lg" fullWidth isDisabled={full} onPress={() => void navigate({ to: '/support/new' })}>
        {t('support.newTicket')}
      </Button>
    </ScreenFooter>
  );
  return (
    <Screen header={header} footer={footer}>
      {tickets.length === 0 ? (
        <p className="app__muted sg-t-body">{t('support.ticketsEmpty')}</p>
      ) : (
        <div className="menu-list set-group">
          {tickets.map((x) => (
            <LinkRow
              key={x.id}
              title={x.subject}
              sub={`${numberText(x.number)} · ${tDynamic(`support.topic.${x.topic}`)} · ${formatTehranJalali(new Date(x.lastMessageAt), 'd MMMM HH:mm')}`}
              end={<StatusWordOf status={x.status} />}
              onPress={() => void navigate({ to: '/support/tickets/$id', params: { id: x.id } })}
            />
          ))}
        </div>
      )}
    </Screen>
  );
}

/* ───────── /support/new ───────── */

const LINK_OF_TOPIC: Partial<Record<SupportTopic, SupportLinkType>> = {
  TRADE: 'order',
  DEPOSIT: 'deposit',
  WITHDRAWAL: 'withdrawal',
  DELIVERY: 'delivery',
};

const toman = (irr: string) => formatTomanFromRial(irr);

/** The customer's recent items of one kind, for the optional link (latest 20). */
function useLinkOptions(type: SupportLinkType | undefined): { options: Array<{ id: string; label: string }>; pending: boolean } {
  const orders = useApiQuery(['orders'], '/v1/orders', orderListResponseSchema, { enabled: type === 'order' });
  const deposits = useApiQuery(['deposits'], '/v1/deposits', depositListResponseSchema, { enabled: type === 'deposit' });
  const withdrawals = useApiQuery(['withdrawals'], '/v1/withdrawals', withdrawalListResponseSchema, { enabled: type === 'withdrawal' });
  const deliveries = useApiQuery(['deliveries'], '/v1/deliveries', deliveryListResponseSchema, { enabled: type === 'delivery' });
  const when = (iso: string) => formatTehranJalali(new Date(iso), 'd MMMM');
  if (type === 'order') {
    return {
      pending: orders.isPending,
      options: (orders.data?.orders ?? []).slice(0, 20).map((o) => ({ id: o.id, label: `${fillMessage(t('support.link.order'), { code: o.humanCode })} · ${when(o.createdAt)}` })),
    };
  }
  if (type === 'deposit') {
    return {
      pending: deposits.isPending,
      options: (deposits.data?.deposits ?? []).slice(0, 20).map((d) => ({ id: d.id, label: `${fillMessage(t('support.link.deposit'), { amount: toman(d.amountIrr) })} · ${when(d.paidAt)}` })),
    };
  }
  if (type === 'withdrawal') {
    return {
      pending: withdrawals.isPending,
      options: (withdrawals.data?.withdrawals ?? []).slice(0, 20).map((w) => ({ id: w.id, label: `${fillMessage(t('support.link.withdrawal'), { amount: toman(w.amountIrr) })} · ${when(w.createdAt)}` })),
    };
  }
  if (type === 'delivery') {
    return {
      pending: deliveries.isPending,
      options: (deliveries.data?.deliveries ?? []).slice(0, 20).map((d) => ({ id: d.id, label: fillMessage(t('support.link.delivery'), { code: d.code }) })),
    };
  }
  return { options: [], pending: false };
}

function supportErrorText(err: unknown, maxOpen?: number): string {
  if (err instanceof ApiError && err.code === 'SUPPORT_TICKET_LIMIT') {
    return fillMessage(t('support.limit'), { n: maxOpen === undefined ? '…' : toPersianDigits(maxOpen) });
  }
  if (err instanceof ApiError && err.code === 'TICKET_CLOSED') return t('support.closedNote');
  return t('support.failed');
}

function BodyField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <FormField>
      <FieldHead htmlFor={id} label={label} />
      <textarea id={id} className="sup-textarea" rows={5} maxLength={SUPPORT_BODY_MAX} value={value} onChange={(e) => onChange(e.target.value)} />
      <FieldHint>{fillMessage(t('support.count'), { n: toPersianDigits(value.length), max: toPersianDigits(SUPPORT_BODY_MAX) })}</FieldHint>
    </FormField>
  );
}

export function NewTicketPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [topic, setTopic] = useState<SupportTopic | null>(null);
  const [linkId, setLinkId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const linkType = topic ? LINK_OF_TOPIC[topic] : undefined;
  const links = useLinkOptions(linkType);

  const create = useMoneyMutation((_vars: undefined, key) =>
    api(
      '/v1/support/tickets',
      {
        method: 'POST',
        idempotencyKey: key,
        body: {
          topic,
          subject: subject.trim(),
          body: body.trim(),
          ...(linkType && linkId ? { link: { type: linkType, id: linkId } } : {}),
        },
      },
      supportTicketSummaryResponseSchema,
    ),
  );
  const canSend = topic !== null && subject.trim().length > 0 && body.trim().length > 0 && !create.isPending;
  const submit = () =>
    create.mutate(undefined, {
      onSuccess: (res) => {
        void queryClient.invalidateQueries({ queryKey: LIST_KEY });
        void navigate({ to: '/support/tickets/$id', params: { id: res.ticket.id }, replace: true });
      },
    });

  const header = <BackHeader title={t('support.newTicket')} backTo="/support/tickets" />;
  const footer = (
    <ScreenFooter gap={8}>
      {create.isError ? <FieldError id="support-error">{supportErrorText(create.error, queryClient.getQueryData<{ maxOpen: number }>(LIST_KEY)?.maxOpen)}</FieldError> : null}
      <Button variant="primary" size="lg" fullWidth isDisabled={!canSend} loading={create.isPending} onPress={submit}>
        {t('support.send')}
      </Button>
    </ScreenFooter>
  );
  return (
    <Screen header={header} gap={24} footer={footer}>
      <FormField>
        <FieldHead id="support-topic" label={t('support.topic')} />
        <ChipGroup<SupportTopic>
          name="topic"
          label={t('support.topic')}
          options={SUPPORT_TOPICS.map((x) => ({ value: x, label: tDynamic(`support.topic.${x}`) }))}
          value={topic}
          onChange={(v) => {
            setTopic(v);
            setLinkId('');
          }}
        />
      </FormField>
      {linkType ? (
        <FormField>
          <FieldHead htmlFor="support-link" label={t('support.link')} />
          <FieldBox>
            <select id="support-link" className="sup-select" value={linkId} disabled={links.pending} onChange={(e) => setLinkId(e.target.value)}>
              <option value="">{t('support.linkNone')}</option>
              {links.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </FieldBox>
          <FieldHint>{t('support.linkHint')}</FieldHint>
        </FormField>
      ) : null}
      <FormField>
        <FieldHead htmlFor="support-subject" label={t('support.subject')} />
        <FieldBox>
          <input id="support-subject" className="sg-field-box__input" maxLength={120} placeholder={t('support.subjectPlaceholder')} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </FieldBox>
      </FormField>
      <BodyField id="support-body" label={t('support.body')} value={body} onChange={setBody} />
    </Screen>
  );
}

/* ───────── /support/tickets/$id ───────── */

function linkText(link: SupportLinkView): string {
  if (link.type === 'order') return fillMessage(t('support.link.order'), { code: link.code ?? '' });
  if (link.type === 'delivery') return fillMessage(t('support.link.delivery'), { code: link.code ?? '' });
  const amount = link.amountIrr ? toman(link.amountIrr) : '—';
  return fillMessage(t(link.type === 'deposit' ? 'support.link.deposit' : 'support.link.withdrawal'), { amount });
}

export function TicketPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const flash = useFlash();
  const key = ['support-ticket', id] as const;
  const ticket = useApiQuery(key, `/v1/support/tickets/${id}`, supportTicketResponseSchema, { refetchInterval: 30_000 });
  const [reply, setReply] = useState('');
  const [confirming, setConfirming] = useState(false);

  const send = useMoneyMutation((text: string, k) =>
    api(`/v1/support/tickets/${id}/messages`, { method: 'POST', idempotencyKey: k, body: { body: text } }, supportTicketSummaryResponseSchema),
  );
  const close = useMoneyMutation((_vars: undefined, k) =>
    api(`/v1/support/tickets/${id}/close`, { method: 'POST', idempotencyKey: k, body: {} }, supportTicketSummaryResponseSchema),
  );

  const header = <BackHeader title={ticket.data ? numberText(ticket.data.ticket.number) : t('support.myTickets')} backTo="/support/tickets" />;
  if (ticket.isPending) return <Screen header={header}><Loading /></Screen>;
  if (ticket.isError) return <Screen header={header}><ErrorState onRetry={() => void ticket.refetch()} /></Screen>;
  const { ticket: x, messages } = ticket.data;
  const closed = x.status === 'CLOSED';

  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: key });
    void queryClient.invalidateQueries({ queryKey: LIST_KEY });
  };
  const openLink = (link: SupportLinkView) => {
    if (link.type === 'order') void navigate({ to: '/orders/$id', params: { id: link.id } });
    else if (link.type === 'deposit') void navigate({ to: '/deposit/$id', params: { id: link.id } });
    else if (link.type === 'withdrawal') void navigate({ to: '/withdrawals/$id', params: { id: link.id } });
    else void navigate({ to: '/delivery/$id', params: { id: link.id } });
  };

  const footer = closed ? null : (
    <ScreenFooter gap={8}>
      {send.isError ? <FieldError id="support-reply-error">{supportErrorText(send.error)}</FieldError> : null}
      <Button
        variant="primary"
        size="lg"
        fullWidth
        isDisabled={reply.trim().length === 0 || send.isPending}
        loading={send.isPending}
        onPress={() =>
          send.mutate(reply.trim(), {
            onSuccess: () => {
              settle();
              setReply('');
              flash.show(t('support.replied'));
            },
          })
        }
      >
        {t('support.replySend')}
      </Button>
    </ScreenFooter>
  );

  return (
    <Screen header={header} gap={20} {...(footer ? { footer } : {})}>
      <div className="sup-head">
        <div className="sup-head__top">
          <h1 className="sup-head__subject">{x.subject}</h1>
          <StatusWordOf status={x.status} />
        </div>
        <span className="set-row__sub">
          {tDynamic(`support.topic.${x.topic}`)} · {formatTehranJalali(new Date(x.createdAt), 'd MMMM yyyy، HH:mm')}
        </span>
        {x.link ? (
          <div className="menu-list">
            <LinkRow title={linkText(x.link)} onPress={() => openLink(x.link!)} />
          </div>
        ) : null}
      </div>
      <ol className="sup-thread" aria-label={t('support.title')}>
        {messages.map((m) => (
          <li key={m.id} className={`sup-msg sup-msg--${m.author}`}>
            <span className="sup-msg__who">{m.author === 'customer' ? t('support.you') : t('support.staff')}</span>
            <p className="sup-msg__body">{m.body}</p>
            <time className="sup-msg__time" dateTime={m.createdAt}>
              {formatTehranJalali(new Date(m.createdAt), 'd MMMM HH:mm')}
            </time>
          </li>
        ))}
      </ol>
      {closed ? (
        <Alert tone="info" title={t('support.closedNote')} />
      ) : (
        <>
          {x.status === 'OPEN' ? <p className="app__muted sg-t-body">{t('support.waitNote')}</p> : null}
          <BodyField id="support-reply" label={t('support.reply')} value={reply} onChange={setReply} />
          <Button variant="ghost" fullWidth onPress={() => setConfirming(true)}>
            {t('support.close')}
          </Button>
        </>
      )}
      {flash.message ? <FlashToast>{flash.message}</FlashToast> : null}
      <ConfirmDialog
        isOpen={confirming}
        onCancel={() => setConfirming(false)}
        icon={<ChatIcon size={28} />}
        title={t('support.closeConfirm')}
        description={t('support.closeConfirmBody')}
        cancelLabel={t('common.cancel')}
        confirmLabel={t('support.close')}
        busy={close.isPending}
        error={close.isError ? <FieldError id="support-close-error">{supportErrorText(close.error)}</FieldError> : null}
        onConfirm={() =>
          close.mutate(undefined, {
            onSuccess: () => {
              settle();
              setConfirming(false);
              flash.show(t('support.closedToast'));
            },
          })
        }
      />
    </Screen>
  );
}
