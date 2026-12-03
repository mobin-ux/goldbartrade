import type { SmsPort } from './ports.js';

/** Present (non-null) only when the staging inbox is enabled; see `stagingSmsInboxEnabled`. */
export const STAGING_SMS_INBOX = Symbol('STAGING_SMS_INBOX');

export interface InboxMessage {
  mobileE164: string;
  code: string;
  sentAt: Date;
}

/**
 * STAGING ONLY. An SMS adapter that sends nothing and keeps each one-time code in memory for a short
 * time, so a General Manager can read it in the admin panel and test customer login before a real
 * SMS provider is connected. Codes live only in this process (never in the database or the logs),
 * expire after `retentionMs`, and at most `capacity` are kept.
 */
export class StagingSmsInbox implements SmsPort {
  private readonly messages: InboxMessage[] = [];
  private seq = 0;

  constructor(
    private readonly now: () => Date = () => new Date(),
    readonly retentionMs = 15 * 60_000,
    readonly capacity = 200,
  ) {}

  async sendOtp(mobileE164: string, code: string): Promise<{ providerRef: string }> {
    this.prune();
    this.messages.push({ mobileE164, code, sentAt: this.now() });
    if (this.messages.length > this.capacity) this.messages.splice(0, this.messages.length - this.capacity);
    this.seq += 1;
    return { providerRef: `staging-inbox-${this.seq}` };
  }

  /** Newest first; only messages still inside the retention window. */
  list(mobileE164?: string): InboxMessage[] {
    this.prune();
    const out = mobileE164 ? this.messages.filter((m) => m.mobileE164 === mobileE164) : [...this.messages];
    return out.reverse();
  }

  private prune(): void {
    const cutoff = this.now().getTime() - this.retentionMs;
    let drop = 0;
    while (drop < this.messages.length && this.messages[drop]!.sentAt.getTime() < cutoff) drop += 1;
    if (drop > 0) this.messages.splice(0, drop);
  }
}

/**
 * `SMS_ADAPTER=staging-inbox` turns the inbox on, and only together with `DEPLOY_ENV=staging`: a
 * production environment refuses to start with it, so customer codes can never become readable by
 * staff there. Any other SMS_ADAPTER value is refused too, rather than silently ignored.
 */
export function stagingSmsInboxEnabled(env: NodeJS.ProcessEnv): boolean {
  const adapter = env['SMS_ADAPTER']?.trim();
  if (!adapter) return false;
  if (adapter !== 'staging-inbox') throw new Error(`Unknown SMS_ADAPTER "${adapter}"`);
  if (env['DEPLOY_ENV']?.trim() !== 'staging') {
    throw new Error('SMS_ADAPTER=staging-inbox is only allowed with DEPLOY_ENV=staging');
  }
  return true;
}

/** Accepts 09xxxxxxxxx, 989xxxxxxxxx or +989xxxxxxxxx (any digits); `null` when it is none of them. */
export function inboxMobileE164(raw: string): string | null {
  const ascii = raw.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const s = ascii.replace(/[\s-]/g, '');
  if (/^09\d{9}$/.test(s)) return `+98${s.slice(1)}`;
  if (/^989\d{9}$/.test(s)) return `+${s}`;
  if (/^\+[1-9]\d{7,14}$/.test(s)) return s;
  return null;
}
