# Record one fulfillment per order with Node.js webhooks

If you sell with Stripe, you may already use webhooks to send paid orders to a warehouse. Try the same workflow with Flint Pay. See what happens when a payment notification arrives twice or your server misses it.

This receiver accepts **Flint Pay webhooks**. Keep Stripe events on your existing Stripe endpoint. The example records fulfillment in a local database. It doesn't ship goods, contact a warehouse, or update fulfillment in Flint.

[Sign up for Flint Pay](https://app.withflintpay.com/sign-up?ref=github-node-webhook-receiver) · [Webhook guide](https://developers.withflintpay.com/docs/guides/webhooks?ref=github-node-webhook-receiver) · [All examples](https://github.com/flint-pay/examples)

![A paid order generates two distinct events and a retry. The receiver saves both events and records one fulfillment for the order.](docs/preview.svg)

## Try a duplicate delivery without a key

Use Node.js 24 and npm. Run these commands from the repository root.

```sh
npm ci
npm run demo
```

The [demo](scripts/demo.ts) signs three local requests, sends them through the real receiver, and simulates reading a paid order from Flint. Look for `webhook_duplicate` when the first event arrives again and `already fulfilled` when a second event describes the same order. The demo prints this summary.

```text
3 deliveries, 2 distinct events, 1 local fulfillment record. Nothing was shipped.
```

The demo needs no server, tunnel, API key, or payment. Its in-memory database disappears when the command exits.

## How the receiver avoids duplicate work

1. [The route](src/app.ts) passes the original request bytes to [the verifier](src/receive.ts). It checks the signature, timestamp, event ID, and test mode before accepting a delivery.
2. [The SQLite inbox](src/inbox.ts) records each `webhook_event_id` once. The receiver returns HTTP 200 after the write commits. A retry with the same event ID gets a successful response without a second job.
3. [The worker](src/events.ts) handles `order.paid` by reading the current order. If its status is still paid, the worker records one fulfillment per `order_id`. This second check covers different events for the same sale.
4. [Catch-up](src/catch-up.ts) looks for missed events on startup and every five minutes. It writes to the same inbox, so a late delivery can arrive safely.

To adapt the example, start with `handlers['order.paid']` in [src/events.ts](src/events.ts). If your warehouse API accepts an idempotency key, use a stable identifier for the work you want done once. For split shipments, that might be a shipment ID. A local SQLite transaction alone can't prevent a remote service from acting twice after a lost response.

## Connect a Flint sandbox

Run `cp .env.example .env`. Set `FLINT_API_KEY` to your Flint sandbox test key and `FLINT_SANDBOX_ID` to the matching sandbox ID. The receiver refuses live keys and live deliveries.

| Scope | When you need it |
| --- | --- |
| `merchants.profile.read` | Confirm the merchant and sandbox at setup and startup. |
| `webhooks.read` | Read events, failed deliveries, and delivery attempts. |
| `commerce.orders.read` | Read the order and retrieve order event payloads during catch-up. |
| `webhooks.write` | Register an endpoint, rotate its signing secret, resend a delivery, or send a test event. |

Use a separate database for each sandbox. This receiver verifies [HMAC signatures](https://developers.withflintpay.com/docs/guides/webhooks?ref=github-node-webhook-receiver#verify-an-hmac-delivery). The default Flint CLI listener uses JWTs, so forwarding its events here will fail. Use `npm run demo` for a local test without a public URL.

### Register a public HTTPS endpoint

For delivery attempts and manual resends, use a dedicated sandbox endpoint. You need a public HTTPS URL that forwards to port 4500. For example, if you have `cloudflared`, start a tunnel with `cloudflared tunnel --url http://localhost:4500`. Keep that process running. This exposes the receiver's webhook and health routes publicly.

Set `WEBHOOK_URL` to the HTTPS address followed by `/webhooks/flint`. Run `npm run setup` to preview the change. Check the target sandbox and endpoint. Setup can reactivate an existing endpoint, change its URL, and add `order.paid` to its subscriptions.

```sh
npm run setup -- --apply
npm run dev
```

Setup requests HMAC signing and saves a new endpoint's ID and signing secret in `.env`. The server needs the secret before it can start. If you change the tunnel URL, update `WEBHOOK_URL`, preview setup again, then apply it and restart the server. Disable the test endpoint when you stop using the tunnel.

Send a sample event from another terminal, then inspect the inbox.

```sh
npm run webhooks -- test-event
npm run webhooks -- status
```

A test event checks delivery. Expect `ignored` in the inbox because Flint marks these sample events with `test: true`. Only an actual sandbox order event or the local demo exercises the fulfillment handler.

## Find and recover missed work

| Situation | Command |
| --- | --- |
| Inspect the local inbox and recent fulfillments | `npm run webhooks -- status` |
| Look for missed events now and process due work | `npm run webhooks -- catch-up` |
| See deliveries Flint stopped retrying | `npm run webhooks -- failed --hours 72` |
| Inspect the attempts for a delivery | `npm run webhooks -- attempts <delivery_id>` |
| Ask Flint to deliver the event again | `npm run webhooks -- resend <delivery_id> --reason "fixed the route"` |
| Queue a recorded event for the local worker again | `npm run webhooks -- requeue <webhook_event_id>` |

**Resend** when the receiver never got the event. A resend keeps the original event ID. **Requeue** when the receiver saved the event but processing failed. Keep the server running so the worker can pick up the queued event.

Only HMAC-enabled endpoints have a signing secret. For a JWT-only endpoint, leave it in place, clear `FLINT_WEBHOOK_ENDPOINT_ID` in your local copy and use a different dedicated URL to create an HMAC endpoint. If you lost an HMAC signing secret, preview rotation with `npm run setup -- --rotate-secret`. To rotate, add `--apply`. Restart the receiver with the new secret. It accepts both the current and previous secrets during the transition. Remove `FLINT_WEBHOOK_PREVIOUS_SECRET` after 24 hours and restart again.

## Local checks and limits

- Run `npm run check` for TypeScript and unit tests, then `npm run demo` for the local delivery sequence. Node runs TypeScript directly, so there is no build step.
- **`npm run test:integration` contacts your sandbox.** It requires `FLINT_SANDBOX_ID` and sends one test event if `FLINT_WEBHOOK_ENDPOINT_ID` is set. Keep it out of offline checks.
- Only `order.paid` has a handler. Other event types are recorded as ignored. For transient failures, the worker makes up to 10 attempts in total. Monitor `failed` and `unavailable` records.
- Catch-up initially looks back 72 hours. Set `CATCH_UP_LOOKBACK_HOURS` up to 336 hours (14 days). With an endpoint ID, it only finds events with a delivery for that endpoint. Missing permissions or expired payloads can leave records unavailable.
- SQLite in `data/` is for a single receiver. Protect stored event data and plan retention, monitoring, and a durable queue before using this pattern across servers.
- This example is for test mode only. It pins `@flintpay/node` to `9.0.0-beta.2`. SDK method names and fields can change.

## Related examples and license

See how orders start in the [headless storefront](https://github.com/flint-pay/headless-storefront) and how buyers track them in the [customer account portal](https://github.com/flint-pay/customer-account-portal). Browse the [Flint Pay examples directory](https://github.com/flint-pay/examples).

Adapted from Flint Pay's [original webhook receiver](https://github.com/flint-pay/examples/tree/dab75c4b55cbf2080845f6e4d3b5ac5b6a780e01/integrations/webhook-receiver). Licensed under [Apache 2.0](LICENSE).
