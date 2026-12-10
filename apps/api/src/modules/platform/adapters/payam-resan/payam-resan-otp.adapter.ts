import { Logger } from '@nestjs/common';
import type { SmsPort } from '../ports.js';
import { PayamResanError, PayamResanSmsService, payamResanDestination } from './payam-resan-sms.service.js';

/**
 * SmsPort over Payam-Resan's SendOtp. Failures are logged (kind and provider code only: never the
 * mobile number, the code or the key) and rethrown; the caller sends after its transaction commits
 * and treats the SMS as best effort, so the customer simply asks for a new code after the cooldown.
 */
export class PayamResanOtpAdapter implements SmsPort {
  private readonly logger = new Logger('PayamResanSms');

  constructor(private readonly sms: PayamResanSmsService) {}

  async sendOtp(mobileE164: string, code: string): Promise<{ providerRef: string }> {
    try {
      const destination = payamResanDestination(mobileE164);
      if (destination === null) {
        throw new PayamResanError('invalid_input', 'only Iranian mobile numbers can receive codes');
      }
      const [first] = await this.sms.sendOtp({ destination, code });
      return { providerRef: `payam-resan:${first!.id}` };
    } catch (err) {
      const e = err instanceof PayamResanError ? err : new PayamResanError('network', 'unexpected failure');
      this.logger.warn(`one-time code not sent (${e.kind}${e.errorCode ? ` ${e.errorCode}` : ''}): ${e.message}`);
      throw e;
    }
  }
}

/**
 * Which adapter sends customer sign-in and sign-up codes. `LOGIN_SMS_ADAPTER=payam-resan` (with
 * `PAYAM_RESAN_API_KEY`) sends real SMS; unset keeps the general SMS adapter (fake, or the staging
 * inbox). Withdrawal codes always use the general adapter. Unknown values and a missing key refuse
 * to start rather than silently falling back.
 */
export function loginSmsAdapter(env: NodeJS.ProcessEnv, fallback: SmsPort): SmsPort {
  const adapter = env['LOGIN_SMS_ADAPTER']?.trim();
  if (!adapter) return fallback;
  if (adapter !== 'payam-resan') throw new Error(`Unknown LOGIN_SMS_ADAPTER "${adapter}"`);
  const key = env['PAYAM_RESAN_API_KEY']?.trim();
  if (!key) throw new Error('LOGIN_SMS_ADAPTER=payam-resan needs PAYAM_RESAN_API_KEY');
  return new PayamResanOtpAdapter(new PayamResanSmsService(key));
}
