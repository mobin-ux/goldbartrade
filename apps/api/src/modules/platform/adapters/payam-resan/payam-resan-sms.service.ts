import { z } from 'zod';

/**
 * Client for the Payam-Resan SMS API (https://www.payam-resan.com/uapi/v4).
 *
 * Server-side only: the API key is given once to the constructor (from the API's environment,
 * never from a client) and added to every request body here, so callers never handle it. Only the
 * methods the app uses are implemented: one-time codes for customer sign-in (SendOtp).
 *
 * Every call is a POST with a JSON body. The API answers `{ success, result, errorCode, error }`
 * and `success` is checked even on HTTP 200. Nothing is retried: a timed-out send may already have
 * been accepted, so a retry could deliver a second code.
 */

// #region Models

/** The envelope every Payam-Resan response is wrapped in. */
const envelopeSchema = z.object({
  success: z.boolean(),
  result: z.unknown().optional(),
  // The documentation gives no failure example, so the type is left open and read as text.
  errorCode: z.union([z.number(), z.string()]).nullable().optional(),
  error: z.string().nullable().optional(),
});

/** POST /SendOtp request (the key is added by the service). */
export interface SendOtpRequest {
  /** Iranian mobile as the API wants it: 9xxxxxxxxx. */
  destination: number;
  /** 4–8 digits, as a string so leading zeros survive. */
  code: string;
}

/** One accepted message in a send response. */
export const sentMessageSchema = z.object({
  /** Message ID, kept as a string (the API sends 64-bit IDs as strings). */
  id: z.string(),
  userTraceId: z.string().nullable().optional(),
  parts: z.number().optional(),
  /** Provider credit used, in the provider's own unit; informational only. */
  credit: z.number().optional(),
  sender: z.number().optional(),
  // `finalText` (the message, including the code) is deliberately not modelled: it must never be
  // kept or logged.
});
export type SentMessage = z.infer<typeof sentMessageSchema>;

const sendResultSchema = z.array(sentMessageSchema).min(1);

/** Why a call failed, without the mobile number, the code or the key. */
export type PayamResanFailureKind =
  | 'invalid_input' // rejected before any request was sent
  | 'api_error' // the API answered success: false
  | 'http_error' // a non-2xx HTTP status
  | 'bad_response' // a body that is not the documented envelope
  | 'timeout' // no answer in time; the message may still have been accepted
  | 'network'; // the request could not be sent

export class PayamResanError extends Error {
  constructor(
    readonly kind: PayamResanFailureKind,
    message: string,
    /** The API's errorCode, or the HTTP status for `http_error`. */
    readonly errorCode: string | null = null,
  ) {
    super(message);
    this.name = 'PayamResanError';
  }
}

export interface PayamResanOptions {
  baseUrl?: string;
  /** Per request; a send that takes longer is reported as `timeout`, never retried. */
  timeoutMs?: number;
  /** Injectable for tests. */
  fetch?: typeof fetch;
}

// #endregion

export const PAYAM_RESAN_BASE_URL = 'https://www.payam-resan.com/uapi/v4';
const DEFAULT_TIMEOUT_MS = 10_000;

/** Long digit runs (a mobile number or a code) are masked in any text we keep from the provider. */
function redact(text: string): string {
  return text.replace(/\d{4,}/g, '…').slice(0, 200);
}

/**
 * The API's destination form: 9xxxxxxxxx. Accepts +989…, 989…, 09… and 9…, with Persian or Arabic
 * digits; `null` for anything that is not an Iranian mobile number.
 */
export function payamResanDestination(raw: string): number | null {
  const ascii = raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s-]/g, '');
  const m = /^(?:\+98|0098|98|0)?(9\d{9})$/.exec(ascii);
  return m ? Number(m[1]) : null;
}

export class PayamResanSmsService {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly apiKey: string,
    options: PayamResanOptions = {},
  ) {
    if (!apiKey.trim()) throw new Error('Payam-Resan API key is empty');
    this.baseUrl = (options.baseUrl ?? PAYAM_RESAN_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetch ?? fetch;
  }

  /**
   * Sends a one-time code by SMS from the provider's own service line; no sender or template is
   * needed, and the provider writes the text. The app generates, stores and checks the code.
   * Success means accepted, not delivered.
   */
  async sendOtp(request: SendOtpRequest): Promise<SentMessage[]> {
    if (!/^9\d{9}$/.test(String(request.destination))) {
      throw new PayamResanError('invalid_input', 'destination must be an Iranian mobile (9xxxxxxxxx)');
    }
    if (!/^\d{4,8}$/.test(request.code)) {
      throw new PayamResanError('invalid_input', 'code must be 4 to 8 digits');
    }
    const result = await this.post('SendOtp', { Destination: request.destination, Code: request.code });
    const parsed = sendResultSchema.safeParse(result);
    if (!parsed.success) throw new PayamResanError('bad_response', 'SendOtp result is not a list of messages');
    return parsed.data;
  }

  /** POSTs `body` plus the key and returns the envelope's `result`, or throws PayamResanError. */
  private async post(method: string, body: Record<string, unknown>): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ApiKey: this.apiKey, ...body }),
        signal: controller.signal,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        throw new PayamResanError('timeout', `${method} timed out after ${this.timeoutMs} ms; it may have been accepted`);
      }
      throw new PayamResanError('network', `${method} could not be sent (${err instanceof Error ? err.name : 'error'})`);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new PayamResanError('http_error', `${method} answered HTTP ${response.status}`, String(response.status));
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new PayamResanError('bad_response', `${method} answered with a body that is not JSON`);
    }
    const envelope = envelopeSchema.safeParse(json);
    if (!envelope.success) throw new PayamResanError('bad_response', `${method} answered without the envelope`);
    if (!envelope.data.success) {
      const code = envelope.data.errorCode == null ? null : String(envelope.data.errorCode);
      const text = envelope.data.error ? redact(envelope.data.error) : 'no message';
      throw new PayamResanError('api_error', `${method} refused (${code ?? 'no code'}): ${text}`, code);
    }
    return envelope.data.result;
  }
}
