import { describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { trustProxy } from '../../security';

/** The address the server sees for a request with this X-Forwarded-For, behind the given settings. */
async function seen(env: NodeJS.ProcessEnv, xff?: string): Promise<string> {
  const app = express();
  app.set('trust proxy', trustProxy(env));
  app.get('/', (req, res) => { res.send(req.ip); });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  try {
    const { port } = server.address() as AddressInfo;
    const r = await fetch(`http://127.0.0.1:${port}/`, { headers: xff ? { 'X-Forwarded-For': xff } : {} });
    return await r.text();
  } finally {
    server.close();
  }
}

const LB = '34.120.1.2';

describe('the visitor\'s address (trust proxy)', () => {
  it('directly behind Cloud Run: the last forwarded address, as before', async () => {
    expect(await seen({}, '203.0.113.9')).toBe('203.0.113.9');
    expect(await seen({}, '198.51.100.1, 203.0.113.9')).toBe('203.0.113.9');
  });

  it('behind the load balancer: skips its listed address to reach the visitor', async () => {
    expect(await seen({ TRUSTED_PROXY_IPS: LB }, `203.0.113.9, ${LB}`)).toBe('203.0.113.9');
    // Without the list, everyone would look like the load balancer.
    expect(await seen({}, `203.0.113.9, ${LB}`)).toBe(LB);
  });

  it('can\'t be fooled by a forged header', async () => {
    // A visitor going straight to Cloud Run with a made-up address in front.
    expect(await seen({ TRUSTED_PROXY_IPS: LB }, '10.0.0.1, 203.0.113.9')).toBe('203.0.113.9');
    // A visitor through the load balancer who forged one: the forged part is ignored.
    expect(await seen({ TRUSTED_PROXY_IPS: LB }, `10.0.0.1, 203.0.113.9, ${LB}`)).toBe('203.0.113.9');
  });

  it('reads several addresses, separated by commas or spaces', () => {
    const t = trustProxy({ TRUSTED_PROXY_IPS: ' 34.1.1.1, 34.2.2.2 ' });
    expect([t('34.1.1.1', 1), t('34.2.2.2', 2), t('203.0.113.9', 1), t('anything', 0)]).toEqual([true, true, false, true]);
  });
});
