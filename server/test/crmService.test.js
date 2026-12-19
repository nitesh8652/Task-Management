// Needs no database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCrmService } from '../src/business/crmService.js';

test('the CRM is read again only when the copy is old or someone asks, and never twice at once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  let reads = 0;
  const none = async () => [];
  const service = createCrmService({ crm: { isConfigured: true, calls: none, endingMandates: none, openProposals: async () => { reads += 1; return []; } } });
  const after = async (ms, ...options) => {
    t.mock.timers.tick(ms);
    await Promise.all(options.map((o) => service.followups(o)));
    return reads;
  };
  assert.equal(await after(0, undefined, { fresh: true }), 1);
  assert.equal(await after(3_000, { fresh: true }), 1, 'clicked twice');
  assert.equal(await after(10_000, undefined), 1);
  assert.equal(await after(0, { fresh: true }, { fresh: true }), 2);
  assert.equal(await after(61_000, undefined), 3);
});
