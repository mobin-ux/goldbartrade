import { describe, expect, it } from 'vitest';
import { listenAddress, trustedProxies } from './server-config.js';

describe('server config', () => {
  it('listens on all interfaces at 3001 by default, or where configured', () => {
    expect(listenAddress({})).toEqual({ host: '0.0.0.0', port: 3001 });
    expect(listenAddress({ HOST: '127.0.0.1', PORT: '3400' })).toEqual({ host: '127.0.0.1', port: 3400 });
    expect(() => listenAddress({ PORT: 'x' })).toThrow();
    expect(() => listenAddress({ PORT: '70000' })).toThrow();
  });

  it('trusts no proxy unless listed, and never every hop', () => {
    expect(trustedProxies({})).toBeUndefined();
    expect(trustedProxies({ TRUST_PROXY: ' 127.0.0.1 , ::1 ' })).toEqual(['127.0.0.1', '::1']);
    expect(() => trustedProxies({ TRUST_PROXY: 'true' })).toThrow(/forge/);
    expect(() => trustedProxies({ TRUST_PROXY: '*' })).toThrow(/forge/);
  });
});
