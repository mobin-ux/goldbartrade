import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { uuidv7 } from 'uuidv7';
import { AppModule } from '../app.module.js';
import { allowLargeUploads } from '../server-config.js';

export interface HttpResult {
  status: number;
  json: Record<string, unknown>;
  headers: Record<string, string | string[] | number | undefined>;
  cookie: string | undefined;
  /** Raw first Set-Cookie header (to assert cookie attributes). */
  setCookie: string | undefined;
}

export interface TestApp {
  app: NestFastifyApplication;
  /** Cookie header value (`name=value`) from a Set-Cookie header, for follow-up requests. */
  request(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    options?: { body?: unknown; cookie?: string | undefined; key?: string | null; csrf?: boolean; headers?: Record<string, string> },
  ): Promise<HttpResult>;
  close(): Promise<void>;
}

/** Boots the full AppModule against `databaseUrl` (the DB pool reads DATABASE_URL at creation). */
export async function createTestApp(databaseUrl: string): Promise<TestApp> {
  process.env['DATABASE_URL'] = databaseUrl;
  // Suites drive the order-expiry sweeper explicitly (`OrderExpiryService.sweepOnce`).
  process.env['ORDER_EXPIRY_SWEEP_MS'] ??= '0';
  // ... and the SSE relay (`StreamRelay.pollOnce`); adapter timeouts are short so hang tests stay fast.
  process.env['SSE_RELAY_MS'] ??= '0';
  process.env['SUPERVISORY_TIMEOUT_MS'] ??= '300';
  process.env['PRICE_FEED_TIMEOUT_MS'] ??= '300';
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: false });
  allowLargeUploads(app.getHttpAdapter().getInstance());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  return {
    app,
    async request(method, url, options = {}) {
      const headers: Record<string, string> = { ...(options.headers ?? {}) };
      if (options.csrf !== false) {
        headers['x-requested-with'] = 'sharghi';
      }
      if (method !== 'GET' && options.key !== null) {
        headers['idempotency-key'] = options.key ?? uuidv7();
      }
      if (options.cookie) {
        headers['cookie'] = options.cookie;
      }
      if (options.body !== undefined) {
        headers['content-type'] = 'application/json';
      }
      const res = await app.inject({
        method,
        url,
        headers,
        ...(options.body !== undefined ? { payload: JSON.stringify(options.body) } : {}),
      });
      const setCookie = res.headers['set-cookie'];
      const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
      let json: Record<string, unknown> = {};
      try {
        json = res.body ? (JSON.parse(res.body) as Record<string, unknown>) : {};
      } catch {
        json = {};
      }
      return {
        status: res.statusCode,
        json,
        headers: res.headers,
        cookie: raw ? raw.split(';')[0] : undefined,
        setCookie: raw,
      };
    },
    close: async () => {
      await app.close();
    },
  };
}
