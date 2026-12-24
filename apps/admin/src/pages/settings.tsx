import {
  EXPIRY_ACTIONS,
  NO_TRADE_RULES,
  type AdminSettingField,
  type AdminSettingsChange,
  type AdminSettingsView,
  type TreasuryPoliciesView,
} from '@sharghi/contracts';
import { fillMessage, formatFeePercent, formatToman, normaliseDigits, t, toPersianDigits, type MessageKey } from '@sharghi/i18n';
import { Alert } from '@sharghi/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { useStaffAction, useStaffQuery } from '../api.js';
import * as I from '../icons.js';
import { useRuleText, wasApplied } from '../two-person.js';
import { AdmCard, AdmPageHead, Flash, LoadError, StatusDot, TableSkeleton, useFlash } from './common.js';
import { Select } from './orders.js';
import { gramsShort } from './treasury.js';
import { TwoPersonCard } from './two-person-card.js';

const KEY = ['staff-settings'] as const;

// ---------------------------------------------------------------------------
// Exact decimal text ⇄ integer units (no floats)

/**
 * Decimal text typed by staff → integer units string with `scale` decimals: grams → mg is
 * scale 3, million toman → toman is 6, percent → ppm is 4. Accepts Persian digits and the Persian
 * decimal mark; anything that would need rounding is refused (null).
 */
export function decimalToUnits(raw: string, scale: number, maxWhole: number): string | null {
  const s = normaliseDigits(raw.trim()).replace(/[٫/]/g, '.').replace(/[\s,٬]/g, '');
  const m = new RegExp(`^(\\d{1,${maxWhole}})(?:\\.(\\d{0,${scale}}))?$`).exec(s);
  if (!m) return null;
  const whole = BigInt(m[1] ?? '0');
  const frac = scale === 0 ? 0n : BigInt((m[2] ?? '').padEnd(scale, '0'));
  return (whole * 10n ** BigInt(scale) + frac).toString();
}

/** Integer units → the decimal text an input starts with: (5000, 3) → "5", (550, 4) → "0.055". */
export function unitsToDecimal(units: string, scale: number): string {
  const v = BigInt(units);
  const base = 10n ** BigInt(scale);
  const frac = scale === 0 ? '' : (v % base).toString().padStart(scale, '0').replace(/0+$/, '');
  return frac === '' ? (v / base).toString() : `${(v / base).toString()}.${frac}`;
}

/** Integer units → the board's input text, Persian digits grouped: (1000000000, 6) → "۱٬۰۰۰", (5500, 4) → "۰٫۵۵". */
export function unitsToInput(units: string, scale: number): string {
  const [whole = '0', frac] = unitsToDecimal(units, scale).split('.');
  return `${formatToman(BigInt(whole))}${frac === undefined ? '' : `٫${toPersianDigits(frac)}`}`;
}

/** Toman → "۲٬۰۰۰ میلیون". */
function millionsLabel(toman: string): string {
  const v = BigInt(toman);
  const frac = (v % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return `${formatToman(v / 1_000_000n)}${frac === '' ? '' : `٫${toPersianDigits(frac)}`} ${t('admin.set.million')}`;
}

// ---------------------------------------------------------------------------
// Form model

type TextField = 'rw' | 'aag' | 'aac' | 'tol' | 'two' | 'mres' | 'tgt' | 'bnd' | 'liq' | 'p2g' | 'lead';
type FormState = Record<TextField, string> & {
  exp: AdminSettingsView['values']['expiryAction'];
  aml: AdminSettingsView['values']['noTradeRule'];
  sup: boolean;
  /** Delivery fee per bar size (mg → Toman text) and per coin; empty = not set. */
  dfee: Record<string, string>;
  dcoin: string;
  gname: string;
  gaddr: string;
  ghours: string;
  /** Support.dc.html facts (P6-35); empty = hidden from customers. */
  scontent: SupportForm;
};

type SupportForm = Record<keyof AdminSettingsView['values']['supportContent'], string>;

/** The phone as stored: ASCII digits, an optional leading +; spaces and dashes dropped. Undefined when invalid. */
export function parsePhone(raw: string): string | null | undefined {
  const v = raw.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[\s-]/g, '');
  if (v === '') return null;
  return /^\+?[0-9]{4,15}$/.test(v) ? v : undefined;
}

function supportContent(f: SupportForm): AdminSettingsView['values']['supportContent'] | null {
  const phone = parsePhone(f.phone);
  if (phone === undefined) return null;
  const text = (v: string) => (v.trim() === '' ? null : v.trim());
  return { phone, hours: text(f.hours), goldStorage: text(f.goldStorage), tradingHours: text(f.tradingHours), terms: text(f.terms), privacy: text(f.privacy) };
}

/** A delivery fee input: empty is "not set" (null); otherwise whole Toman, or undefined when invalid. */
function parseFee(raw: string): string | null | undefined {
  if (raw.trim() === '') return null;
  return decimalToUnits(raw, 0, 12) ?? undefined;
}

/** JSON with sorted keys, so objects compare by value. */
function same(a: unknown, b: unknown): boolean {
  const canon = (v: unknown): string =>
    v === null || typeof v !== 'object'
      ? JSON.stringify(v)
      : Array.isArray(v)
        ? `[${v.map(canon).join(',')}]`
        : `{${Object.keys(v as Record<string, unknown>)
            .sort()
            .map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`)
            .join(',')}}`;
  return canon(a) === canon(b);
}

/** Each text field: its parse (to the wire value) and how its stored value prints in the input. */
const PARSE: Record<TextField, (raw: string) => string | null> = {
  rw: (raw) => {
    const v = decimalToUnits(raw, 0, 5);
    return v !== null && Number(v) >= 1 && Number(v) <= 86_400 ? v : null;
  },
  aag: (raw) => decimalToUnits(raw, 3, 9),
  aac: (raw) => decimalToUnits(raw, 0, 9),
  tol: (raw) => decimalToUnits(raw, 4, 2),
  two: (raw) => decimalToUnits(raw, 6, 9),
  mres: (raw) => decimalToUnits(raw, 3, 12),
  tgt: (raw) => decimalToUnits(raw, 3, 12),
  bnd: (raw) => decimalToUnits(raw, 3, 12),
  liq: (raw) => decimalToUnits(raw, 6, 9),
  p2g: (raw) => {
    const v = decimalToUnits(raw, 4, 3);
    return v !== null && BigInt(v) <= 1_000_000n ? v : null;
  },
  lead: (raw) => {
    const v = decimalToUnits(raw, 0, 3);
    return v !== null && Number(v) <= 336 ? v : null;
  },
};

function initialState(view: AdminSettingsView, p: TreasuryPoliciesView): FormState {
  const v = view.values;
  return {
    rw: unitsToInput(String(v.reviewWindowSeconds), 0),
    aag: unitsToInput(v.autoApprovalCapMg, 3),
    aac: unitsToInput(v.autoApprovalCapCoins, 0),
    tol: unitsToInput(v.priceTolerancePpm, 4),
    two: unitsToInput(v.singleApproverCapToman, 6),
    mres: unitsToInput(p.minCompanyGoldMg, 3),
    tgt: unitsToInput(p.targetMg, 3),
    bnd: unitsToInput(p.bandMg, 3),
    liq: unitsToInput(p.freeLiquidityToman, 6),
    p2g: unitsToInput(p.profitToGoldPpm, 4),
    lead: unitsToInput(String(v.deliveryLeadHours), 0),
    exp: v.expiryAction,
    aml: v.noTradeRule,
    sup: v.supervisoryEnabled,
    dfee: Object.fromEntries(
      view.deliverySizesMg.map((size) => {
        const fee = v.deliveryFees.bars[size];
        return [size, fee ? unitsToInput(fee, 0) : ''];
      }),
    ),
    dcoin: v.deliveryFees.coin ? unitsToInput(v.deliveryFees.coin, 0) : '',
    gname: v.deliveryGallery.name,
    gaddr: v.deliveryGallery.address ?? '',
    ghours: v.deliveryGallery.hours ?? '',
    scontent: {
      phone: v.supportContent.phone ?? '',
      hours: v.supportContent.hours ?? '',
      goldStorage: v.supportContent.goldStorage ?? '',
      tradingHours: v.supportContent.tradingHours ?? '',
      terms: v.supportContent.terms ?? '',
      privacy: v.supportContent.privacy ?? '',
    },
  };
}

/** The fees as the API takes them, or null when any input is invalid. */
function deliveryFees(view: AdminSettingsView, f: FormState): AdminSettingsView['values']['deliveryFees'] | null {
  const bars: Record<string, string | null> = {};
  for (const size of view.deliverySizesMg) {
    const fee = parseFee(f.dfee[size] ?? '');
    if (fee === undefined) return null;
    bars[size] = fee;
  }
  const coin = parseFee(f.dcoin);
  return coin === undefined ? null : { bars, coin };
}

type Parsed = Record<TextField, string | null>;

/** Only the settings the member changed, or null when a field is invalid. */
function settingsChange(view: AdminSettingsView, f: FormState, p: Parsed): AdminSettingsChange | null {
  const next = {
    reviewWindowSeconds: p.rw === null ? null : Number(p.rw),
    autoApprovalCapMg: p.aag,
    autoApprovalCapCoins: p.aac,
    priceTolerancePpm: p.tol,
    expiryAction: f.exp,
    singleApproverCapToman: p.two,
    noTradeRule: f.aml,
    supervisoryEnabled: f.sup,
    deliveryFees: deliveryFees(view, f),
    deliveryGallery: f.gname.trim() === '' ? null : { name: f.gname.trim(), address: f.gaddr.trim() || null, hours: f.ghours.trim() || null },
    deliveryLeadHours: p.lead === null ? null : Number(p.lead),
    supportContent: supportContent(f.scontent),
  } satisfies Record<AdminSettingField, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(next)) {
    if (v === null) return null;
    if (!same(v, view.values[k as AdminSettingField])) out[k] = v;
  }
  return out as AdminSettingsChange;
}

/** The full treasury policy set when any value changed (the endpoint takes all five). */
function treasuryChange(pol: TreasuryPoliciesView, p: Parsed): Record<string, string> | null | 'invalid' {
  const body = { minCompanyGoldMg: p.mres, freeLiquidityToman: p.liq, profitToGoldPpm: p.p2g, targetMg: p.tgt, bandMg: p.bnd };
  if (Object.values(body).some((v) => v === null)) return 'invalid';
  const changed = (Object.keys(body) as Array<keyof typeof body>).some((k) => BigInt(body[k] ?? '0') !== BigInt(pol[k]));
  return changed ? (body as Record<string, string>) : null;
}

// ---------------------------------------------------------------------------
// Page

const SECTIONS = [
  { id: 's-desk', label: 'admin.set.nav.desk', icon: I.DeskIcon },
  { id: 's-lim', label: 'admin.set.nav.limits', icon: I.PercentIcon },
  { id: 's-dlv', label: 'admin.set.nav.delivery', icon: I.DeliveryIcon },
  { id: 's-sup', label: 'admin.set.nav.support', icon: I.MessageIcon },
  { id: 's-pay', label: 'admin.set.nav.payments', icon: I.BankIcon },
  { id: 's-two', label: 'admin.set.nav.twoPerson', icon: I.ApprovalsIcon },
  { id: 's-tre', label: 'admin.set.nav.treasury', icon: I.TreasuryIcon },
  { id: 's-int', label: 'admin.set.nav.connections', icon: I.PlugIcon },
] as const satisfies ReadonlyArray<{ id: string; label: MessageKey; icon: unknown }>;

/** AdminSettings: desk rules, limits and fee, payments, treasury policies and connections. */
export function SettingsPage() {
  const settings = useStaffQuery<{ settings: AdminSettingsView }>([...KEY, 'admin'], '/v1/staff/settings/admin');
  const policies = useStaffQuery<{ policies: TreasuryPoliciesView }>([...KEY, 'treasury'], '/v1/staff/treasury/policies');
  const me = useStaffQuery<{ staff: { permissions: string[] } }>(['staff-me'], '/v1/staff/auth/me');
  const flash = useFlash();
  const rule = useRuleText();

  const head = (children?: ReactNode) => (
    <AdmPageHead title={t('admin.nav.settings')} subtitle={rule('admin.set.subtitle')}>
      {children}
    </AdmPageHead>
  );
  if (settings.isPending || policies.isPending) {
    return (
      <>
        {head()}
        <TableSkeleton />
      </>
    );
  }
  if (settings.isError || policies.isError || !settings.data?.settings || !policies.data?.policies) {
    return (
      <>
        {head()}
        <LoadError error={settings.error ?? policies.error} />
      </>
    );
  }
  const canEdit = me.data?.staff.permissions.includes('settings_staff') ?? false;
  return (
    <>
      <SettingsForm
        key={`${settings.dataUpdatedAt}-${policies.dataUpdatedAt}`}
        view={settings.data.settings}
        policies={policies.data.policies}
        canEdit={canEdit}
        head={head}
        onFlash={flash.show}
      />
      <Flash message={flash.message} />
    </>
  );
}

function SettingsForm({
  view,
  policies,
  canEdit,
  head,
  onFlash,
}: {
  view: AdminSettingsView;
  policies: TreasuryPoliciesView;
  canEdit: boolean;
  head: (children?: ReactNode) => ReactNode;
  onFlash: (m: string) => void;
}) {
  const [form, setForm] = useState<FormState>(() => initialState(view, policies));
  const rule = useRuleText();
  const settingsAction = useStaffAction(KEY);
  const treasuryAction = useStaffAction(KEY);
  const parsed = Object.fromEntries((Object.keys(PARSE) as TextField[]).map((k) => [k, PARSE[k](form[k])])) as Parsed;
  const change = settingsChange(view, form, parsed);
  const treasury = treasuryChange(policies, parsed);
  const invalid = change === null || treasury === 'invalid';
  const dirty = (change !== null && Object.keys(change).length > 0) || (treasury !== null && treasury !== 'invalid');
  const busy = settingsAction.busy || treasuryAction.busy;

  const pendingFields = new Set(view.pending.map((p) => p.field));
  const pendingPolicy = new Set(policies.pending.map((p) => p.key));
  const locked = (field: AdminSettingField) => !canEdit || pendingFields.has(field);
  const floorsLocked = !canEdit || pendingPolicy.has('treasury.floors');
  const hedgeLocked = !canEdit || pendingPolicy.has('hedging.policy');

  async function save() {
    if (invalid || !dirty) return;
    const waiting: boolean[] = [];
    if (change !== null && Object.keys(change).length > 0) {
      const res = await settingsAction.run('/v1/staff/settings/admin', change);
      if (res === null) return;
      waiting.push(Array.isArray(res['approvals']) && res['approvals'].length > 0 && !wasApplied(res));
    }
    if (treasury !== null) {
      const res = await treasuryAction.run('/v1/staff/treasury/policies', treasury);
      if (res === null) return;
      waiting.push(Array.isArray(res['approvals']) && res['approvals'].length > 0 && !wasApplied(res));
    }
    onFlash(t(waiting.includes(true) ? 'admin.set.sent' : 'admin.set.saved'));
  }

  const supText = (k: keyof SupportForm, v: string) => setForm((st) => ({ ...st, scontent: { ...st.scontent, [k]: v } }));
  const text = (k: TextField) => ({
    value: form[k],
    invalid: parsed[k] === null,
    onChange: (v: string) => setForm((s) => ({ ...s, [k]: v })),
  });
  const error = settingsAction.error ?? treasuryAction.error;
  const minOrder = fillMessage(t('admin.set.minOrder'), {
    g: gramsShort(view.minOrder['GOLD_750'] ?? '0'),
    c: toPersianDigits(view.minOrder['EMAMI_COIN'] ?? '0'),
  });
  const fees = [...new Set(Object.values(view.feePpm))];

  return (
    <>
      {head(
        canEdit ? (
          <button type="button" className="adm-btn adm-btn--primary" disabled={busy || invalid || !dirty} onClick={() => void save()}>
            <I.ApprovalsIcon />
            <span>{rule('admin.set.save')}</span>
          </button>
        ) : null,
      )}
      {invalid ? <Alert tone="danger" title={t('admin.set.invalid')} /> : null}
      {error ? <Alert tone="danger" title={error} /> : null}
      <div className="adm-set">
        <SectionNav />
        <div className="adm-set__main">
          <AdmCard titleId="s-desk" title={t('admin.set.nav.desk')}>
            <div className="adm-card__body adm-card__body--flush">
              <Rule id="rw" title="admin.set.rw" hint="admin.set.rw.hint" pending={pendingFields.has('reviewWindowSeconds')}>
                <NumberInput id="rw" width={130} unit={t('admin.set.seconds')} label={t('admin.set.rw')} disabled={locked('reviewWindowSeconds')} {...text('rw')} />
              </Rule>
              <Rule id="aag" title="admin.set.autoCap" hint="admin.set.autoCap.hint" pending={pendingFields.has('autoApprovalCapMg') || pendingFields.has('autoApprovalCapCoins')}>
                <NumberInput id="aag" width={110} unit={t('admin.set.gram')} label={t('admin.set.autoCap.grams')} disabled={locked('autoApprovalCapMg')} {...text('aag')} />
                <NumberInput id="aac" width={100} unit={t('admin.set.coin')} label={t('admin.set.autoCap.coins')} disabled={locked('autoApprovalCapCoins')} {...text('aac')} />
              </Rule>
              <Rule id="tol" title="admin.set.tol" hint="admin.set.tol.hint" pending={pendingFields.has('priceTolerancePpm')}>
                <NumberInput id="tol" width={110} unit="٪" label={t('admin.set.tol')} disabled={locked('priceTolerancePpm')} {...text('tol')} />
              </Rule>
              <Rule title="admin.set.expiry" hint="admin.set.expiry.hint" pending={pendingFields.has('expiryAction')}>
                <Select
                  width={220}
                  label={t('admin.set.expiry.label')}
                  value={form.exp}
                  onChange={(v) => setForm((s) => ({ ...s, exp: v as FormState['exp'] }))}
                  disabled={locked('expiryAction')}
                >
                  {EXPIRY_ACTIONS.map((a) => (
                    <option key={a} value={a}>
                      {t(`admin.set.expiry.${a}`)}
                    </option>
                  ))}
                </Select>
              </Rule>
              <Rule title="admin.set.unknown" hint="admin.set.unknown.hint">
                <span className="adm-tag">{t('admin.set.manualReview')}</span>
              </Rule>
            </div>
          </AdmCard>

          <AdmCard titleId="s-lim" title={t('admin.set.nav.limits')} flushTable>
            <div className="adm-hscroll">
              <table className="adm-tbl" aria-label={t('admin.set.tiers')}>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.set.tier')}</th>
                    <th scope="col" className="adm-tbl__end">{t('admin.set.tier.min')}</th>
                    <th scope="col" className="adm-tbl__end">{t('admin.set.tier.max')}</th>
                    <th scope="col" className="adm-tbl__end">{t('admin.set.tier.buy')}</th>
                    <th scope="col" className="adm-tbl__end adm-o1">{t('admin.set.tier.withdraw')}</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(view.tiers)
                    .sort()
                    .map((level) => {
                      const tier = view.tiers[level];
                      if (!tier) return null;
                      return (
                        <tr key={level}>
                          <td>{fillMessage(t('admin.set.level'), { n: toPersianDigits(level.replace(/^L/, '')) })}</td>
                          <td className="adm-tbl__end">{minOrder}</td>
                          <td className="adm-tbl__end">{tier.maxOrderMg === null ? '—' : `${gramsShort(tier.maxOrderMg)} ${t('admin.set.gram')}`}</td>
                          <td className="adm-tbl__end">{tier.dailyBuyToman === null ? '—' : millionsLabel(tier.dailyBuyToman)}</td>
                          <td className="adm-tbl__end adm-o1">{tier.dailyWithdrawalToman === null ? '—' : millionsLabel(tier.dailyWithdrawalToman)}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
            <div className="adm-set__after-table">
              <Rule title="admin.set.fee" hint="admin.set.fee.hint">
                <span className="adm-set__value">
                  {fees.length === 1 && fees[0] !== undefined
                    ? formatFeePercent(fees[0])
                    : fillMessage(t('admin.set.fee.each'), {
                        g: formatFeePercent(view.feePpm['GOLD_750'] ?? '0'),
                        c: formatFeePercent(view.feePpm['EMAMI_COIN'] ?? '0'),
                      })}
                </span>
                <Link to="/pricing" className="adm-btn adm-btn--ghost adm-btn--sm">
                  <span>{t('admin.set.manage')}</span>
                </Link>
              </Rule>
              <Rule title="admin.set.rounding" hint="admin.set.rounding.hint">
                <span className="adm-tag">{t('admin.set.fixed')}</span>
              </Rule>
            </div>
          </AdmCard>

          <AdmCard titleId="s-dlv" title={t('admin.set.nav.delivery')}>
            <div className="adm-card__body adm-card__body--flush">
              <Rule title="admin.set.dlv.sizes" hint="admin.set.dlv.sizes.hint">
                <span className="adm-set__chips">
                  {view.deliverySizesMg.map((size) => (
                    <span key={size} className="adm-tag">
                      {fillMessage(t('admin.set.dlv.size'), { g: gramsShort(size) })}
                    </span>
                  ))}
                </span>
              </Rule>
              <Rule title="admin.set.dlv.fee" hint="admin.set.dlv.fee.hint" pending={pendingFields.has('deliveryFees')}>
                <span className="adm-set__fees">
                  {view.deliverySizesMg.map((size) => {
                    const raw = form.dfee[size] ?? '';
                    return (
                      <span key={size} className="adm-set__fee">
                        <span className="adm-set__sub">{fillMessage(t('admin.set.dlv.size'), { g: gramsShort(size) })}</span>
                        <NumberInput
                          id={`dfee-${size}`}
                          width={150}
                          unit={t('admin.set.toman')}
                          label={fillMessage(t('admin.set.dlv.fee.bar'), { g: gramsShort(size) })}
                          disabled={locked('deliveryFees')}
                          value={raw}
                          invalid={parseFee(raw) === undefined}
                          onChange={(v) => setForm((st) => ({ ...st, dfee: { ...st.dfee, [size]: v } }))}
                        />
                      </span>
                    );
                  })}
                  <span className="adm-set__fee">
                    <span className="adm-set__sub">{t('admin.set.dlv.coin')}</span>
                    <NumberInput
                      id="dfee-coin"
                      width={150}
                      unit={t('admin.set.toman')}
                      label={t('admin.set.dlv.fee.coin')}
                      disabled={locked('deliveryFees')}
                      value={form.dcoin}
                      invalid={parseFee(form.dcoin) === undefined}
                      onChange={(v) => setForm((st) => ({ ...st, dcoin: v }))}
                    />
                  </span>
                  {view.values.deliveryFees.coin === null || Object.values(view.values.deliveryFees.bars).some((v) => v === null) ? (
                    <span className="adm-set__sub">{t('admin.set.dlv.fee.unset')}</span>
                  ) : null}
                </span>
              </Rule>
              <Rule id="gname" title="admin.set.dlv.place" pending={pendingFields.has('deliveryGallery')}>
                <span className="adm-set__fees">
                  <TextInput id="gname" width={260} label={t('admin.set.dlv.place.name')} value={form.gname} invalid={form.gname.trim() === ''} disabled={locked('deliveryGallery')} onChange={(v) => setForm((st) => ({ ...st, gname: v }))} />
                  <TextInput id="gaddr" width={260} label={t('admin.set.dlv.place.address')} value={form.gaddr} invalid={false} disabled={locked('deliveryGallery')} onChange={(v) => setForm((st) => ({ ...st, gaddr: v }))} />
                  <TextInput id="ghours" width={260} label={t('admin.set.dlv.place.hours')} value={form.ghours} invalid={false} disabled={locked('deliveryGallery')} onChange={(v) => setForm((st) => ({ ...st, ghours: v }))} />
                </span>
              </Rule>
              <Rule id="lead" title="admin.set.dlv.lead" hint="admin.set.dlv.lead.hint" pending={pendingFields.has('deliveryLeadHours')}>
                <NumberInput id="lead" width={110} unit={t('admin.set.hours')} label={t('admin.set.dlv.lead')} disabled={locked('deliveryLeadHours')} {...text('lead')} />
              </Rule>
            </div>
          </AdmCard>

          <AdmCard titleId="s-sup" title={t('admin.set.nav.support')} caption={t('admin.set.sup.caption')}>
            <div className="adm-card__body adm-card__body--flush">
              <Rule id="sphone" title="admin.set.sup.phone" hint="admin.set.sup.phone.hint" pending={pendingFields.has('supportContent')}>
                <span className="adm-set__fees">
                  <span className="adm-inp adm-set__text" style={{ inlineSize: 200 }} data-invalid={parsePhone(form.scontent.phone) === undefined ? 'true' : undefined}>
                    <input
                      id="sphone"
                      dir="ltr"
                      inputMode="tel"
                      aria-label={t('admin.set.sup.phone')}
                      placeholder="021…"
                      maxLength={20}
                      aria-invalid={parsePhone(form.scontent.phone) === undefined || undefined}
                      value={form.scontent.phone}
                      disabled={locked('supportContent')}
                      onChange={(e) => supText('phone', e.target.value)}
                    />
                  </span>
                  <TextInput id="shours" width={260} label={t('admin.set.sup.hours')} value={form.scontent.hours} invalid={false} disabled={locked('supportContent')} onChange={(v) => supText('hours', v)} />
                </span>
              </Rule>
              <Rule id="strade" title="admin.set.sup.tradingHours" hint="admin.set.sup.tradingHours.hint" pending={pendingFields.has('supportContent')}>
                <TextInput id="strade" width={320} label={t('admin.set.sup.tradingHours')} value={form.scontent.tradingHours} invalid={false} disabled={locked('supportContent')} onChange={(v) => supText('tradingHours', v)} />
              </Rule>
              {(['goldStorage', 'terms', 'privacy'] as const).map((k) => (
                <Rule key={k} id={`s-${k}`} title={`admin.set.sup.${k}`} hint={`admin.set.sup.${k}.hint`} pending={pendingFields.has('supportContent')}>
                  <textarea
                    id={`s-${k}`}
                    className="adm-textarea adm-set__area"
                    aria-label={t(`admin.set.sup.${k}`)}
                    rows={k === 'goldStorage' ? 3 : 6}
                    maxLength={k === 'goldStorage' ? 1000 : 20000}
                    value={form.scontent[k]}
                    disabled={locked('supportContent')}
                    onChange={(e) => supText(k, e.target.value)}
                  />
                </Rule>
              ))}
            </div>
          </AdmCard>

          <AdmCard titleId="s-pay" title={t('admin.set.nav.payments')}>
            <div className="adm-card__body adm-card__body--flush">
              <Rule title="admin.set.account" hint="admin.set.account.hint">
                {view.receivingAccount ? (
                  <span className="adm-set__account">
                    <span className="adm-set__value">
                      {t('admin.set.account.iban')} <span dir="ltr">•••• {toPersianDigits(view.receivingAccount.ibanLast4)}</span>
                    </span>
                    <span className="adm-set__sub">{fillMessage(t('admin.set.account.holder'), { name: view.receivingAccount.holderName })}</span>
                  </span>
                ) : (
                  <span className="adm-set__value">—</span>
                )}
              </Rule>
              <Rule id="two" title="admin.set.single" hint="admin.set.single.hint" pending={pendingFields.has('singleApproverCapToman')}>
                <NumberInput id="two" width={170} unit={t('admin.set.millionToman')} label={t('admin.set.single')} disabled={locked('singleApproverCapToman')} {...text('two')} />
              </Rule>
              <Rule title="admin.set.noTrade" hint="admin.set.noTrade.hint" pending={pendingFields.has('noTradeRule')}>
                <Select
                  width={170}
                  label={t('admin.set.noTrade.label')}
                  value={form.aml}
                  onChange={(v) => setForm((s) => ({ ...s, aml: v as FormState['aml'] }))}
                  disabled={locked('noTradeRule')}
                >
                  {NO_TRADE_RULES.map((r) => (
                    <option key={r} value={r}>
                      {r === 'hold_24h'
                        ? fillMessage(t('admin.set.noTrade.hold'), { h: toPersianDigits(view.noTradeHoldHours) })
                        : t(`admin.set.noTrade.${r}`)}
                    </option>
                  ))}
                </Select>
              </Rule>
            </div>
          </AdmCard>

          <TwoPersonCard onFlash={onFlash} />

          <AdmCard titleId="s-tre" title={t('admin.set.nav.treasury')}>
            <div className="adm-card__body adm-card__body--flush">
              <Rule id="mres" title="admin.set.minGold" hint="admin.set.minGold.hint" pending={pendingPolicy.has('treasury.floors')}>
                <NumberInput id="mres" width={120} unit={t('admin.set.gram')} label={t('admin.set.minGold')} disabled={floorsLocked} {...text('mres')} />
              </Rule>
              <Rule id="tgt" title="admin.set.target" pending={pendingPolicy.has('hedging.policy')}>
                <NumberInput id="tgt" width={110} unit={t('admin.set.gram')} label={t('admin.set.target.value')} disabled={hedgeLocked} {...text('tgt')} />
                <NumberInput id="bnd" width={110} unit={t('admin.set.band')} label={t('admin.set.target.band')} disabled={hedgeLocked} {...text('bnd')} />
              </Rule>
              <Rule id="liq" title="admin.set.liquidity" hint="admin.set.liquidity.hint" pending={pendingPolicy.has('treasury.floors')}>
                <NumberInput id="liq" width={170} unit={t('admin.set.millionToman')} label={t('admin.set.liquidity')} disabled={floorsLocked} {...text('liq')} />
              </Rule>
              <Rule id="p2g" title="admin.set.p2g" hint="admin.set.p2g.hint" pending={pendingPolicy.has('treasury.floors')}>
                <NumberInput id="p2g" width={140} unit={t('admin.set.monthlyPercent')} label={t('admin.set.p2g')} disabled={floorsLocked} {...text('p2g')} />
              </Rule>
            </div>
          </AdmCard>

          <AdmCard titleId="s-int" title={t('admin.set.nav.connections')}>
            <div className="adm-card__body adm-card__body--flush">
              <Rule title="admin.set.sup" hint="admin.set.sup.hint" pending={pendingFields.has('supervisoryEnabled')}>
                <label className="adm-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    className="adm-switch__input"
                    aria-label={t('admin.set.sup')}
                    checked={form.sup}
                    disabled={locked('supervisoryEnabled')}
                    onChange={(e) => setForm((s) => ({ ...s, sup: e.target.checked }))}
                  />
                  <span className="adm-switch__track" aria-hidden="true">
                    <span className="adm-switch__knob" />
                  </span>
                </label>
              </Rule>
              <Rule title="admin.set.sources" hint="admin.set.sources.hint">
                <Link to="/pricing" className="adm-btn adm-btn--ghost adm-btn--sm">
                  <span>{t('admin.set.manage')}</span>
                </Link>
              </Rule>
            </div>
          </AdmCard>
        </div>
      </div>
    </>
  );
}

export function Rule({
  id,
  title,
  hint,
  pending = false,
  children,
}: {
  id?: string;
  title: MessageKey;
  hint?: MessageKey;
  pending?: boolean;
  children: ReactNode;
}) {
  const rule = useRuleText();
  return (
    <div className="adm-rule">
      <div className="adm-rule__text">
        {id ? (
          <label htmlFor={id} className="adm-rule__title">
            {t(title)}
          </label>
        ) : (
          <span className="adm-rule__title">{t(title)}</span>
        )}
        {hint ? <p className="adm-rule__hint">{rule(hint)}</p> : null}
      </div>
      <div className="adm-rule__control">
        {pending ? <StatusDot tone="warning">{t('admin.set.pending')}</StatusDot> : null}
        {children}
      </div>
    </div>
  );
}

export function NumberInput({
  id,
  width,
  unit,
  label,
  value,
  invalid,
  disabled,
  onChange,
}: {
  id: string;
  width: number;
  unit: string;
  label: string;
  value: string;
  invalid: boolean;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className="adm-inp" style={{ inlineSize: width }} data-invalid={invalid ? 'true' : undefined}>
      <input
        id={id}
        dir="ltr"
        inputMode="decimal"
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="adm-inp__suffix">{unit}</span>
    </div>
  );
}

/** A free-text setting (the gallery's name, address and hours), labelled by its placeholder. */
function TextInput({
  id,
  width,
  label,
  value,
  invalid,
  disabled,
  onChange,
}: {
  id: string;
  width: number;
  label: string;
  value: string;
  invalid: boolean;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <span className="adm-inp adm-set__text" style={{ inlineSize: width }} data-invalid={invalid ? 'true' : undefined}>
      <input id={id} aria-label={label} placeholder={label} maxLength={300} aria-invalid={invalid || undefined} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </span>
  );
}

/** Sticky section menu; the section nearest the top is marked current. */
function SectionNav() {
  const [active, setActive] = useState<string>(SECTIONS[0].id);
  useEffect(() => {
    const onScroll = () => {
      let current: string = SECTIONS[0].id;
      for (const s of SECTIONS) {
        const el = document.getElementById(s.id)?.closest('section');
        if (el && el.getBoundingClientRect().top <= 120) current = s.id;
      }
      setActive(current);
    };
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', onScroll, { capture: true });
  }, []);
  return (
    <nav className="adm-set__nav" aria-label={t('admin.set.nav')}>
      {SECTIONS.map((s) => {
        const Icon = s.icon;
        return (
          <a
            key={s.id}
            href={`#${s.id}`}
            className="adm-set__navi"
            aria-current={active === s.id ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(s.id)?.closest('section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              setActive(s.id);
            }}
          >
            <Icon />
            {t(s.label)}
          </a>
        );
      })}
    </nav>
  );
}
