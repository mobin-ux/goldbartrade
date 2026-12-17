import { describe, expect, it } from 'vitest';
import { preferenceFor } from '../../customer-access/notifications/notification.service.js';
import { browserOf, systemOf } from './domain/device.js';

describe('device names for Security.dc.html', () => {
  const cases: Array<[string, string, string]> = [
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'CHROME', 'ANDROID'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'SAFARI', 'IOS'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1', 'CHROME', 'IOS'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'EDGE', 'WINDOWS'],
    ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36', 'SAMSUNG', 'ANDROID'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:132.0) Gecko/20100101 Firefox/132.0', 'FIREFOX', 'MACOS'],
    ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0', 'OPERA', 'LINUX'],
    ['curl/8.5.0', 'OTHER', 'OTHER'],
  ];
  it.each(cases)('%s', (ua, browser, system) => {
    expect(browserOf(ua)).toBe(browser);
    expect(systemOf(ua)).toBe(system);
  });
  it('names nothing from a missing user agent', () => {
    expect([browserOf(null), systemOf(null)]).toEqual(['OTHER', 'OTHER']);
  });
});

describe('which Settings switch silences a notification', () => {
  it('maps kinds to switches; security and verification always go out', () => {
    expect(preferenceFor('DEPOSIT_APPROVED')).toBe('notify_transactions');
    expect(preferenceFor('WITHDRAWAL_PAID')).toBe('notify_transactions');
    expect(preferenceFor('ORDER_COMPLETED')).toBe('notify_transactions');
    expect(preferenceFor('DELIVERY_READY')).toBe('notify_transactions');
    expect(preferenceFor('PRICE_ALERT')).toBe('notify_price_alerts');
    expect(preferenceFor('BROADCAST')).toBe('notify_news');
    expect(preferenceFor('KYC_DECIDED')).toBeNull();
    expect(preferenceFor('NEW_DEVICE_LOGIN')).toBeNull();
  });
});
