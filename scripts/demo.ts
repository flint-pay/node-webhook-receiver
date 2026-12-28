// Run the actual route, verifier, inbox and worker in one process. No HTTP server or .env.
import assert from 'node:assert/strict';
import { Flint } from '@flintpay/sdk';
import { createApp } from '../src/app.ts';
import { Worker } from '../src/events.ts';
import { createAuth } from '../src/flint.ts';
import { Inbox } from '../src/inbox.ts';
import { envelope, newSecret, signed } from '../tests/unit/support.ts';
const order = { order_id: 'ord_example_one' };
const client = new Flint({
  apiKey:null,
  fetch:async (input, init) => {
    // The worker reads the current order. Answer that read locally and reject anything else.
    assert.equal(init?.method, 'GET');
    assert.equal(new URL(String(input)).pathname, '/v1/orders/' + order.order_id);
    return Response.json({ data: { ...order, payment_status: 'paid' }, request_id: 'req_' + '0'.repeat(26) });
  },
});
const secret = newSecret();
const inbox = new Inbox(':memory:');
try {
  const app = createApp({ client, inbox, secrets: [secret] });
  const worker = new Worker(inbox, { client, auth: createAuth('flint_test_demo') });
  console.info('Simulating a paid order, a retry and a second event for the same order.');
  for (const [id, duplicate] of [
    ['whev_example_one', false],
    ['whev_example_one', true],
    ['whev_example_two', false],
  ] as const) {
    const body = JSON.stringify(envelope({ webhook_event_id: id, data: { object: order } }));
    const { headers } = signed(body, secret);
    const response = await app.request('/webhooks/flint', { method: 'POST', body, headers });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { received: true, duplicate });
    await worker.drain();
  }
  const { counts, fulfillments } = inbox.summary();
  assert.equal(counts.find((row) => row.status === 'processed')?.count, 2);
  assert.equal(fulfillments.length, 1);
  assert.equal(fulfillments[0]?.order_id, order.order_id);
  console.info('3 deliveries, 2 distinct events, 1 local fulfillment record. Nothing was shipped.');
} finally {
  inbox.close();
}
