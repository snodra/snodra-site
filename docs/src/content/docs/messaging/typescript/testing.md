---
title: "Testing"
---

## What exists today

The package exports no test kit and no in-process hub. A test has three things to work with:

- the public surface itself — a handler is an ordinary function, and an `App` with no hub answers its own unary calls
  in-process, through the same mode table, decoding, guards and error mapping a forwarded request goes through;
- `app.contracts()`, which returns the contracts the app would declare, so a test can assert the type names, versions
  and schema bytes it sends;
- `snodra-messaging-observability`, which records a server span per handled request and the call outcome of every
  call through the hub, for trace and metric assertions.

The library's own tests use an in-memory duplex pair, a fake clock, a scripted hub and a local JWKS fixture
(`packages/snodra-messaging/tests/memory-duplex.mjs`, `fake-clock.mjs`, `scripted-hub.mjs` and `jwks-fixture.mjs`).
Those files are internal: they are not exported by the package, and a service cannot import them. `npm test` at the
workspace root runs the library's tests; they are a reference for what to assert, not a kit to reuse.

## Testing a handler as a function

Keep each handler a named function of the decoded message and its context, then call it with a message and a context
of your own. A `HandlerContext` has four fields, so a test builds one without the library:

```ts
import assert from 'node:assert/strict';
import { App, type HandlerContext, HandlerError, message, NeverSentError, NoHandlerError, t } from 'snodra-messaging';

export const PlaceOrder = message('orders.PlaceOrder', {
  shape: t.object({ orderId: t.string(), quantity: t.integer() }),
});
export const OrderReceipt = message('orders.OrderReceipt', {
  shape: t.object({ orderId: t.string(), total: t.integer() }),
});
export const GetOrder = message('orders.GetOrder', { shape: t.object({ orderId: t.string() }) });
export const Order = message('orders.Order', {
  shape: t.object({ orderId: t.string(), total: t.integer() }),
});

export async function placeOrder(
  cmd: t.Infer<typeof PlaceOrder>,
  ctx: HandlerContext,
): Promise<t.Infer<typeof OrderReceipt>> {
  if (cmd.quantity < 1) {
    throw new HandlerError('quantity must be at least 1');
  }
  return OrderReceipt({ orderId: cmd.orderId, total: cmd.quantity * 1250 });
}

const context: HandlerContext = {
  signal: new AbortController().signal,
  correlationId: 'test-1',
  caller: undefined,
  headers: {},
};

const receipt = await placeOrder(PlaceOrder({ orderId: 'o-1', quantity: 2 }), context);
assert.equal(receipt.total, 2500);
await assert.rejects(() => placeOrder(PlaceOrder({ orderId: 'o-1', quantity: 0 }), context), HandlerError);
```

The definition validates the message as the test builds it, so a test that wants a payload the definition refuses must
construct it by hand, with a cast: the definition throws `InvalidRequestError` before the handler sees it.

## Testing the app without a hub

An `App` with `hubEnabled: false` opens no stream. `start()` returns at once, and a command or a point query of a type
the app serves is answered in-process: the handler runs, its guards and the caller are applied, the reply is encoded
and decoded, and the caller gets the same error classes a hub path would produce. `start()` is still required — a call
before it throws `RegistrationClosedError`. In the same test file:

```ts
const CancelOrder = message('orders.CancelOrder', { shape: t.object({ orderId: t.string() }) });

const app = new App({ service: 'orders-tests', hubEnabled: false });
app.commandHandler(PlaceOrder, OrderReceipt, placeOrder);
app.queryHandler(GetOrder, Order, (query) => Order({ orderId: query.orderId, total: 2500 }));

await app.start();

const answered = await app.send(PlaceOrder({ orderId: 'o-1', quantity: 2 }), OrderReceipt);
assert.equal(answered.total, 2500);

// A type the app does not serve: NO_HANDLER, as through a hub with no owner.
await assert.rejects(
  () => app.query(CancelOrder({ orderId: 'o-1' }), Order),
  (error: unknown) => error instanceof NoHandlerError,
);

// A multi-part call needs a hub, so a hubless app refuses it before anything is written.
await assert.rejects(
  () => app.gather(GetOrder({ orderId: 'o-1' }), Order),
  (error: unknown) => error instanceof NeverSentError,
);

await app.stop();
```

What this covers: the handler body, the decoded payload, the reply's encoding, the guards and their refusal codes,
the correlation id and headers the handler sees, and the error mapping. What it does not cover: anything on the wire —
the permits, the credit of a stream or subscription, reconnects, the `NO_HANDLER` walk across hubs, a registration
refusal, the routing key, or a version the hub routes by. For those, run a hub.

A guarded handler still needs a JWKS: `start()` fails with a `ConfigurationError` naming the handler in a service
without `jwksUrl` and `issuer`, so a test that exercises a guard needs a real issuer and JWKS, or the guard stays
untested. The same rule applies to an in-process call: an anonymous caller of a guarded handler is `UNAUTHENTICATED`.

An in-process call is not reported by `requestDone`, because nothing went through a hub. A telemetry test that counts
calls sees only the calls that reached a hub.

## The conformance service as the reference

`examples/conformance-service` is a complete service written with the public API, and the one the conformance runner
drives. It is the worked example to copy from: the `conformance.*` message definitions, a command, a query, a shared
query, a stream handler, a subscription handler with its `Updates`, a handler that throws `HandlerError` with details,
a guarded handler registered only when the runner gives a JWKS, a handler that sends another request with the app, and
a query that reports `hubIds()`, `rejection()` and the retry policy. It reads the runner's `CONFORMANCE_*` variables
into an `AppSettings` object, turns `alwaysRouteThroughHub` on so that every send is visible to the hub, and stops
within 5 s of `SIGTERM`.

`scripts/conformance.sh` builds the workspace and the service, starts one or two `snodra/snodra-server` containers,
runs the runner and removes the containers it created:

```sh
scripts/conformance.sh                       # every level-1 check, text report
scripts/conformance.sh --hubs 2              # the two-hub part of the check set
scripts/conformance.sh --only L1-CONTRACTS   # one check
SNODRA_HUB_PORT=17000 scripts/conformance.sh # when port 7000 is taken
```

The runner is v0.6.0 and the hub image defaults to `snodra/snodra-server:0.8.1` (`SNODRA_SERVER_VERSION`); the report
names one line per check, and a skipped check means the level was not reached, not that it passed. Against this
service it reports 39 passed, 0 failed, 0 skipped: level 1 reached. The same script is the model for testing a service
against a real hub: start the hub, point `SNODRA_SERVER_ADDRESS` at it, and drive the service through its own types.

## Trace assertions

The add-on records a server span for every request a handler serves, named after the message type, and one outcome
per call through the hub. Pass a tracer provider with an in-memory exporter to `observability()`, and assert on the
finished spans. The definitions and `placeOrder` are the ones above, in `./orders.js`:

```ts
import assert from 'node:assert/strict';
import { SpanKind } from '@opentelemetry/api';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { App } from 'snodra-messaging';
import { observability } from 'snodra-messaging-observability';
import { OrderReceipt, PlaceOrder, placeOrder } from './orders.js';

const exporter = new InMemorySpanExporter();
const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });

const app = new App(
  { service: 'orders-tests', hubEnabled: false },
  { telemetry: observability({ tracerProvider: provider }) },
);
app.commandHandler(PlaceOrder, OrderReceipt, placeOrder);

await app.start();
await app.send(PlaceOrder({ orderId: 'o-1', quantity: 2 }), OrderReceipt);
await app.stop();

const spans = exporter.getFinishedSpans();
assert.equal(spans[0]?.name, 'orders.PlaceOrder'); // the message type
assert.equal(spans[0]?.kind, SpanKind.SERVER);
```

The OpenTelemetry SDK, the exporter and the context manager are the application's to add; the add-on depends on the
API only. `AsyncLocalStorageContextManager` must be installed before the app is built if a handler's span is to be
current across its `await`s. For metrics, the add-on's six `snodra.hub.client.*` instruments are recorded on the meter
scope `snodra`, with `kind`, `type` and `outcome` on the request-duration histogram and `result` on the token counter;
an in-memory metric reader asserts on them the same way. See
[Telemetry](/docs/messaging/typescript/api/#telemetry).

## Limits

- No in-process hub, no fake clock and no JWKS fixture are exported, so a test cannot exercise the wire, a reconnect
  or a token fetch without a real hub and a real issuer.
- A guarded handler cannot be tested in a hubless app without a JWKS, because `start()` refuses it.
- `app.contracts()` lets a test assert the declared contracts, but the library offers no helper that compares two
  services' schemas.
- The add-on starts no metric export and installs no provider: a metric assertion needs the SDK and a reader of the
  test's own.
