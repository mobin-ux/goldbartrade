import type { SupportContent } from '@sharghi/contracts';
import type { JsonValue } from '../../../db/types.js';

const text = (v: JsonValue | undefined): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** `content.support` as Support.dc.html uses it: each fact a trimmed text, or null (not shown). */
export function supportContentOf(raw: JsonValue | undefined): SupportContent {
  const o = raw !== null && raw !== undefined && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    phone: text(o['phone']),
    hours: text(o['hours']),
    goldStorage: text(o['goldStorage']),
    tradingHours: text(o['tradingHours']),
    terms: text(o['terms']),
    privacy: text(o['privacy']),
  };
}
