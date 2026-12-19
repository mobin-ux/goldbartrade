import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { allowLargeUploads, listenAddress, trustedProxies } from './server-config.js';

async function bootstrap(): Promise<void> {
  const proxies = trustedProxies(process.env);
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    // Behind a reverse proxy the client IP (audit trail, staff IP allowlist) comes from
    // X-Forwarded-For, but only when the hop is one of the configured proxies.
    new FastifyAdapter({ logger: true, ...(proxies ? { trustProxy: proxies } : {}) }),
  );

  allowLargeUploads(app.getHttpAdapter().getInstance());

  app.enableCors({
    origin: [
      process.env['CUSTOMER_ORIGIN'] ?? 'http://localhost:5173',
      process.env['ADMIN_ORIGIN'] ?? 'http://localhost:5174',
    ],
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
  });

  await app.listen(listenAddress(process.env));
}

void bootstrap();
