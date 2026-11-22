import { OpenAPIRegistry, OpenApiGeneratorV3, extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { healthResponseSchema } from './index.js';

extendZodWithOpenApi(z);

const registry = new OpenAPIRegistry();
registry.register('HealthResponse', healthResponseSchema);
registry.registerPath({
  method: 'get',
  path: '/health',
  summary: 'Service health',
  responses: {
    200: {
      description: 'Health status',
      content: {
        'application/json': {
          schema: healthResponseSchema,
        },
      },
    },
  },
});

const generator = new OpenApiGeneratorV3(registry.definitions);
const doc = generator.generateDocument({
  openapi: '3.1.0',
  info: {
    title: 'Sharghi Gold API',
    version: '0.0.0',
  },
});

const out = join(fileURLToPath(new URL('.', import.meta.url)), '../generated/openapi.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
console.log(`Wrote ${out}`);
