import { describe, expect, it, vi } from 'vitest';
import { FakeSmsAdapter } from '../fakes.js';
import { PayamResanOtpAdapter, loginSmsAdapter } from './payam-resan-otp.adapter.js';
import { PayamResanError, PayamResanSmsService, payamResanDestination } from './payam-resan-sms.service.js';

// Every test mocks the HTTP call: nothing here reaches the provider or sends a paid SMS.
const KEY = 'test-key-not-real';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const accepted = {
  success: true,
  result: [{ id: '1850000000000000001', userTraceId: null, parts: 1, credit: 1000, sender: 3000505, finalText: 'کد تایید شما: 482130' }],
  errorCode: null,
  error: null,
};

function serviceWith(fetchImpl: typeof fetch, timeoutMs?: number): PayamResanSmsService {
  return new PayamResanSmsService(KEY, { fetch: fetchImpl, ...(timeoutMs ? { timeoutMs } : {}) });
}

describe('payamResanDestination', () => {
  it.each([
    ['+989121234567', 9121234567],
    ['989121234567', 9121234567],
    ['09121234567', 9121234567],
    ['9121234567', 9121234567],
    ['۰۹۱۲ ۱۲۳ ۴۵۶۷', 9121234567],
  ])('normalises %s', (raw, want) => {
    expect(payamResanDestination(raw)).toBe(want);
  });

  it.each(['+14155550123', '+98212345678', '0912123456', 'abc'])('refuses %s', (raw) => {
    expect(payamResanDestination(raw)).toBeNull();
  });
});

describe('PayamResanSmsService.sendOtp', () => {
  it('POSTs JSON with the key in the body and returns typed messages with string ids', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(accepted));
    const out = await serviceWith(fetchMock).sendOtp({ destination: 9121234567, code: '012345' });

    expect(out).toEqual([{ id: '1850000000000000001', userTraceId: null, parts: 1, credit: 1000, sender: 3000505 }]);
    expect(out[0]).not.toHaveProperty('finalText');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://www.payam-resan.com/uapi/v4/SendOtp');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
    expect(JSON.parse(String(init?.body))).toEqual({ ApiKey: KEY, Destination: 9121234567, Code: '012345' });
  });

  it('checks success even on HTTP 200 and keeps the error code', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({ success: false, result: null, errorCode: 13, error: 'اعتبار کافی نیست برای 9121234567' }),
    );
    const err = await serviceWith(fetchMock).sendOtp({ destination: 9121234567, code: '123456' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PayamResanError);
    expect(err).toMatchObject({ kind: 'api_error', errorCode: '13' });
    // the number the provider echoed is masked
    expect((err as Error).message).not.toContain('9121234567');
  });

  it('reports HTTP errors, bodies that are not the envelope, and network failures', async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(new Response('busy', { status: 503 }));
    await expect(serviceWith(http).sendOtp({ destination: 9121234567, code: '123456' })).rejects.toMatchObject({
      kind: 'http_error',
      errorCode: '503',
    });
    const html = vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>', { status: 200 }));
    await expect(serviceWith(html).sendOtp({ destination: 9121234567, code: '123456' })).rejects.toMatchObject({
      kind: 'bad_response',
    });
    const empty = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ...accepted, result: [] }));
    await expect(serviceWith(empty).sendOtp({ destination: 9121234567, code: '123456' })).rejects.toMatchObject({
      kind: 'bad_response',
    });
    const down = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
    await expect(serviceWith(down).sendOtp({ destination: 9121234567, code: '123456' })).rejects.toMatchObject({
      kind: 'network',
    });
  });

  it('gives up after the timeout and does not retry', async () => {
    const hang = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    await expect(serviceWith(hang, 20).sendOtp({ destination: 9121234567, code: '123456' })).rejects.toMatchObject({
      kind: 'timeout',
    });
    expect(hang).toHaveBeenCalledTimes(1);
  });

  it('refuses bad input before calling the API', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const svc = serviceWith(fetchMock);
    await expect(svc.sendOtp({ destination: 2112345678, code: '123456' })).rejects.toMatchObject({ kind: 'invalid_input' });
    await expect(svc.sendOtp({ destination: 9121234567, code: '12' })).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never puts the key in an error message', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ success: false, errorCode: 1, error: 'bad key' }));
    const err = (await serviceWith(fetchMock).sendOtp({ destination: 9121234567, code: '123456' }).catch((e: unknown) => e)) as Error;
    expect(err.message).not.toContain(KEY);
  });
});

describe('PayamResanOtpAdapter', () => {
  it('sends the E.164 number as 9xxxxxxxxx and returns the provider id', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(accepted));
    const adapter = new PayamResanOtpAdapter(serviceWith(fetchMock));
    await expect(adapter.sendOtp('+989121234567', '482130')).resolves.toEqual({
      providerRef: 'payam-resan:1850000000000000001',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toMatchObject({ Destination: 9121234567, Code: '482130' });
  });

  it('refuses a foreign number without calling the API', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const adapter = new PayamResanOtpAdapter(serviceWith(fetchMock));
    await expect(adapter.sendOtp('+14155550123', '482130')).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('loginSmsAdapter', () => {
  it('keeps the general adapter when LOGIN_SMS_ADAPTER is unset', () => {
    const fallback = new FakeSmsAdapter();
    expect(loginSmsAdapter({}, fallback)).toBe(fallback);
  });

  it('builds the Payam-Resan adapter with a key, and refuses without one or with an unknown value', () => {
    const fallback = new FakeSmsAdapter();
    expect(loginSmsAdapter({ LOGIN_SMS_ADAPTER: 'payam-resan', PAYAM_RESAN_API_KEY: KEY }, fallback)).toBeInstanceOf(
      PayamResanOtpAdapter,
    );
    expect(() => loginSmsAdapter({ LOGIN_SMS_ADAPTER: 'payam-resan' }, fallback)).toThrow(/PAYAM_RESAN_API_KEY/);
    expect(() => loginSmsAdapter({ LOGIN_SMS_ADAPTER: 'kavenegar' }, fallback)).toThrow(/Unknown LOGIN_SMS_ADAPTER/);
  });
});
