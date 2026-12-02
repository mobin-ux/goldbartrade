import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { createPool } from './pool.js';

// Unreachable on purpose: these tests never open a connection.
const NOWHERE = 'postgres://nobody:nothing@127.0.0.1:1/none';
const killed = (): Error => Object.assign(new Error('terminating connection due to administrator command'), { code: '57P01' });

describe('createPool', () => {
  it('a bare pg.Pool throws an idle-client error as an uncaught exception (the failure mode)', async () => {
    const raw = new pg.Pool({ connectionString: NOWHERE, max: 1 });
    try {
      expect(() => raw.emit('error', killed())).toThrow(/administrator command/);
    } finally {
      await raw.end();
    }
  });

  it('handles idle-client errors instead of crashing the process', async () => {
    const pool = createPool({ connectionString: NOWHERE, max: 1 });
    try {
      expect(pool.listenerCount('error')).toBe(1);
      expect(() => pool.emit('error', killed())).not.toThrow();
    } finally {
      await pool.end();
    }
  });
});
