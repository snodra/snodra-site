---
title: "Testing"
---

## What exists today

The package exports two conformance kits and two in-memory stores, and no in-process hub. A test has five things to
work with:

- the public surface itself — a handler is an ordinary function, and an `App` with no hub answers its own unary calls
  in-process, through the same mode table, decoding, guards and error mapping a forwarded request goes through;
- `MemoryStore` and `MemoryEventStore`, which run the store contract in the process: an `App` with both
  publishes an event, relays it and consumes it, with no broker and no database
  ([A service on the in-memory stores](#a-service-on-the-in-memory-stores));
- the two kits, `runEventStoreConformance` and `runStoreConformance` from `snodra-messaging/testing`, which prove an
  add-on's port ([Proving an add-on](#proving-an-add-on));
- `app.contracts()`, which returns the message and event contracts the app would declare, so a test can assert the type
  names, versions and schema bytes it sends;
- `snodra-messaging-observability`, which records a server span per handled request, the call outcome of every call
  through the hub and the outbox and event instruments, for trace and metric assertions.

Since 0.4.0, `snodra-messaging/testing` also exports `sagaFixture`, which
drives one saga step by step in memory over the production saga stage and deadline firing, with no hub, timer or
background loop ([Testing sagas](#testing-sagas)).

The library's own tests use an in-memory duplex pair, a fake clock, a scripted hub and a local JWKS fixture
(`packages/snodra-messaging/tests/memory-duplex.mjs`, `fake-clock.mjs`, `scripted-hub.mjs` and `jwks-fixture.mjs`);
the scripted hub's `notify(fields)` writes a hub notice on the stream, as a hub with the `snodra-catalog` add-on does.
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

const app = new App({ serviceName: 'orders-tests', hubEnabled: false });
app.commandHandler(PlaceOrder, OrderReceipt, placeOrder);
app.queryHandler(GetOrder, Order, (query) => Order({ orderId: query.orderId, total: 2500 }));

await app.start();

const answered = await app.commands.send(PlaceOrder({ orderId: 'o-1', quantity: 2 }), OrderReceipt);
assert.equal(answered.total, 2500);

// A type the app does not serve: NO_HANDLER, as through a hub with no owner.
await assert.rejects(
  () => app.queries.send(CancelOrder({ orderId: 'o-1' }), Order),
  (error: unknown) => error instanceof NoHandlerError,
);

// A multi-part call needs a hub, so a hubless app refuses it before anything is written.
await assert.rejects(
  () => app.queries.scatterGather(GetOrder({ orderId: 'o-1' }), Order),
  (error: unknown) => error instanceof NeverSentError,
);

await app.shutdown();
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

## A service on the in-memory stores

`MemoryStore` and `MemoryEventStore` implement the full store ports in the process, so a test exercises the real event
runtime — `publish` into the outbox, the relay, the consumer, the processed-event marker — without a broker, a
database or a hub:

```ts
import assert from 'node:assert/strict';
import { App, MemoryEventStore, MemoryStore } from 'snodra-messaging';
import { OrderPlaced, OrderReceipt, PlaceOrder } from './orders.js';

const handled: string[] = [];
const app = new App(
  { serviceName: 'orders-tests', hubEnabled: false },
  { store: new MemoryStore(), eventStore: new MemoryEventStore() },
);

app.commandHandler(PlaceOrder, OrderReceipt, async (cmd) => {
  await app.events.publish(OrderPlaced({ orderId: cmd.orderId, total: cmd.quantity * 1250 }), { key: cmd.orderId });
  return OrderReceipt({ orderId: cmd.orderId, total: cmd.quantity * 1250 });
});
app.eventHandler(OrderPlaced, (event) => { handled.push(event.orderId); }, { processingGroup: 'projections' });

await app.start();
await app.commands.send(PlaceOrder({ orderId: 'o-1', quantity: 2 }), OrderReceipt);
// The relay publishes, the projections processor handles; poll until the handler ran.
for (let i = 0; i < 100 && handled.length === 0; i += 1) {
  await new Promise((resolve) => setTimeout(resolve, 10));
}
assert.deepEqual(handled, ['o-1']);
await app.shutdown();
```

Both stores are in memory and not durable; `MemoryEventStore` warns once when it is built, and `MemoryStore`
does not. `MemoryStore` has real transactions:
a rollback leaves no outbox entry and no marker, a second live transaction writing one record is a
`MessageStoreConflictError`, and the relay is woken after every committed append. `MemoryEventStore` keeps one log per
source in four segments (`new MemoryEventStore({ segments })`), shares one subscription per name among the
`subscribe` calls of that name, and declares `lag` and `replay`. The stores are in
[Stores](/docs/messaging/typescript/api/#stores).

What this covers: the event's headers and payload, the outbox append inside a transaction, the relay's publish, the
consumer's marker, the handler's transaction and the duplicate skip. What it does not cover: a real broker's ordering
and delivery, a real database's transactions and schema, and the partitions or consumer groups — an add-on's own kit
run is for those.

## Testing sagas

`sagaFixture(definition, { now? })` from `snodra-messaging/testing` drives one saga step by step, in memory, with no
hub, timer or background loop. It runs the production saga stage and deadline firing over a `MemoryStore`, with one
attempt per step, and checks the definition as `app.saga` does (`SagaError`). The clock starts at
`SAGA_FIXTURE_DEFAULT_TIME` (2026-01-01T00:00:00.000Z) unless `now` is given.

```ts
import { sagaFixture } from 'snodra-messaging/testing';

const fixture = sagaFixture(orderPayment, { now: new Date('2026-11-03T10:00:00Z') });
await fixture.whenEvent(OrderPlaced({ orderId: 'o-1', amount: 42 }));
await fixture.expectDispatchedCommands(ChargeCard({ orderId: 'o-1', paymentRef: 'pay-o-1', amount: 42 }));
await fixture.expectScheduledDeadline('charge-timeout', new Date('2026-11-03T10:15:00Z'));
await fixture.whenTimeElapses(15 * 60_000);
await fixture.expectSagaEnded();
```

The steps are `givenEvents`, `givenCurrentTime`, `whenEvent`, `whenCommandFailed`, `whenTimeElapses` and the checks
`expectActiveSagas`, `expectAssociation`, `expectDispatchedCommands`, `expectPublishedEvents`,
`expectScheduledDeadline`, `expectNoScheduledDeadlines` and `expectSagaEnded`. Every step returns a promise and must
be awaited. A step called before the previous one settled is refused, so a missing `await` fails the next step; a
missing `await` on the last step is therefore not detected.

- A step fails with an `Error` naming the saga and the event when a handler throws or the state does not round-trip
  through its shape. The step's saga state, dispatch entries and deadlines are rolled back and the parked event is
  removed, but the processed-event marker that parking wrote stays. Each `whenEvent` uses a fresh event id, so this
  does not affect it. A `whenCommandFailed` notice always has the id `failed:<entryId>`, so calling it again for the
  same command (after fixing the handler, say) is a duplicate: it resolves without running the handler. Kotlin's
  fixture behaves the same.
- `whenCommandFailed(command, reason, message?)` delivers the `snodra.SagaCommandFailed` notice `failed:<entryId>` for
  the last recorded command of that type and payload. It refuses a command no saga sent.
- `whenTimeElapses(ms)` fires each due deadline at its own due time, in due order. In the fixture, deadlines due at the
  same instant fire in the order they were scheduled, as in the Kotlin and Go fixtures; production promises no order
  for them (the in-memory store claims ties by deadline id, which is random). It fails after 10 000 deadlines in one
  step.
- `expectDispatchedCommands` and `expectPublishedEvents` compare type and canonical JSON, in order, with what the
  `when…` steps recorded since the last `given…` step. Expectations fail with an `AssertionError` saying what was
  expected and found.

## Proving an add-on

The two kits under the `snodra-messaging/testing` subpath run the specification's checks against an add-on, with the
ids of the specification:

```ts
import { runEventStoreConformance, runStoreConformance } from 'snodra-messaging/testing';
import { kafka, kafkaConfigFromEnv } from 'snodra-messaging-kafka';
import { MemoryStore } from 'snodra-messaging';

// The nine event-store checks, then the capability ones; `open()` returns one service instance
// per call and `markers` is the message store's processed-events port.
await runEventStoreConformance({
  source: 'snodra.events',
  open: () => kafka(kafkaConfigFromEnv()),
  markers: new MemoryStore().processed,
}, { level: 3 });

// The nine message-store checks, then the nine dead-letter and processor-control ones; `open()` returns the store once.
await runStoreConformance(() => new MemoryStore(), { level: 3 });
```

`EVENT_STORE_CHECKS` and `MESSAGE_STORE_CHECKS` are the nine event-store and nine message-store check ids
(`checks.txt` and `store-checks.txt` in the
source hold the same ids, and a test compares them), `EVENT_STORE_L3_CHECKS` (six possible ids) and
`MESSAGE_STORE_L3_CHECKS` (nine) the capability and processor/dead-letter ids (`checks-l3.txt`, `store-checks-l3.txt`), and `MESSAGE_STORE_L4_CHECKS`
(twelve) the saga and external-call ones (`store-checks-l4.txt`). A kit runs the checks in order and stops at the first failure,
naming the check and the store, with the check's own failure as the cause. The event-store kit accepts `level` 2
or 3, the message-store kit 2 to 4. The ids are the specification's; the two nine-check columns are independent lists, not pairs:

| The nine event-store ids | The nine message-store ids |
|---|---|
| `headers_round_trip` | `appended_entry_is_claimed_in_created_seq_order` |
| `same_key_arrives_in_publish_order` | `outbox_rejects_a_payload_that_is_not_a_json_object` |
| `every_processor_gets_every_event` | `pending_counts_entries_neither_sent_nor_failed` |
| `instances_share_a_processor` | `rolled_back_transaction_leaves_no_outbox_entry` |
| `a_joining_instance_announces_its_first_assignment` | `rolled_back_handler_leaves_no_processed_marker` |
| `an_instance_left_without_segments_closes_its_change` | `processed_marker_records_once` |
| `unacked_delivery_is_redelivered` | `concurrent_relays_publish_each_entry_once` |
| `redelivered_after_commit_is_skipped` | `expired_lease_is_reclaimed` |
| `paused_subscription_receives_nothing_and_resumes_in_place` | `purge_removes_only_sent_before` |

Beyond the nine base checks, Kafka and RabbitMQ Streams each pass three capability checks: lag,
native dead letters, and either replay (Kafka) or refusal of replay (RabbitMQ Streams). Both add-ons
declare `browse`, so the kit skips the positive browser checks and `no_browser_without_capability`;
`MemoryEventStore` declares `replay`, `browse` and `lag` and passes nine checks plus two. PostgreSQL,
MySQL and MongoDB each pass the nine base checks plus nine for marker ranges, dead letters and
processor control.

Since 0.4.0, the message-store kit also accepts `runStoreConformance(() => new MemoryStore(), { level: 4 })`.
That adds the twelve `MESSAGE_STORE_L4_CHECKS` for sagas, deadlines and idempotent external calls, after the nine
outbox and marker and nine dead-letter and processor-control checks: 30 in all. `MemoryStore` (`packages/snodra-messaging/tests/store-kit.test.mjs`), the
SQL add-on on PostgreSQL 17.7 and MySQL 8.4.7 (`packages/snodra-messaging-sql/tests/sql-kit.test.mjs`) and the MongoDB
add-on on MongoDB 8.0.15 (`packages/snodra-messaging-mongo/tests/mongo-kit.test.mjs`) pass all 30 checks.

The ten store and runtime rules the runner does not check yet rest on the library's own tests, under
`packages/snodra-messaging/tests/`:

| Rule | Proved by | What the test asserts |
|---|---|---|
| `L4-SAGA-DISPATCH` | `saga-dispatch.test.mjs`, `saga-stage.test.mjs` | sent only after commit, in order per saga, retried; `idempotency-key` `<sagaId>:<seq>` and `saga-id`, no `authorization` (dispatch); recorded in the saga's transaction (stage) |
| `L4-SAGA-ONCE` | `saga-stage.test.mjs` | the `saga:<type>:<eventId>` marker makes a redelivery a duplicate; a concurrent second event on one instance conflicts and is applied after the first |
| `L4-SAGA-RETRIES` | `saga-stage.test.mjs` | five conflict attempts with the jittered waits, two handler attempts 50 ms apart, then parked with its marker |
| `L4-COMMAND-FAILED` | `saga-dispatch.test.mjs` | a command given up reaches the saga as the local `SagaCommandFailed`, never published |
| `L4-DEADLINES` | `saga-deadline.test.mjs` | two schedulers fire a due deadline once; a cancelled one never fires |
| `L4-ADAPTER-MARKERS` | `idempotent.test.mjs`, `saga-dispatch.test.mjs` | the adapter writes both markers' exact bytes and the saga relay reads them locally (idempotent); read across the scripted hub (dispatch) |
| `L4-INGRESS` | `ingress.test.mjs` | id `<source>:<dedupeKey>`, ordinary handlers then sagas, never the event store or the outbox, the `ingress:` marker after a successful dispatch, a repeat answers duplicate, blank and reserved names refused before any marker is read |
| `L4-WEBHOOK` | `webhook.test.mjs` | both headers, hex in any case with an optional `sha256=`, rotation, case-insensitive names, the timing-safe compare, an empty secret verifying nothing |
| `L4-SOURCES` | `external-source.test.mjs`, and the Kafka add-on's `packages/snodra-messaging-kafka/tests/external-source.test.mjs` | local dispatch under `<name>:<dedupeKey>` or `<name>:<segment>:<position>`, handlers then sagas, an ignored record, retries then a skip with no dead letter; never republished (every event-store publish and outbox append during source deliveries is recorded, and there are none, and the outbox stays empty); `<name>:<partition>:<offset>` on Kafka |
| `L4-SAGA-FIXTURE` | `saga-fixture.test.mjs` | events, a current time, a command failure, deadlines fired by moving time, and the expectations on instances, associations, dispatches, deadlines and the end |

The remaining limits on RabbitMQ Streams — a delivery's time is the event's `timestamp` header rather than the
chunk's, its consumer's connection may be a replica, and the add-on declares no `replay` — are in
[API limits](/docs/messaging/typescript/api/#limits) and on the
[differences page](/docs/messaging/differences/).

The conformance runner checks the hub protocol (40 checks): the CI `conformance` job runs it on every push (runner v0.10.0 against
`snodra/snodra-server:0.13.1`) and fails on any failed or skipped check ([below](#the-conformance-service-as-the-reference)).

## The conformance service as the reference

`examples/conformance-service` is a complete service written with the public API, and the one the conformance runner
drives. It is the worked example to copy from: the `conformance.*` message definitions, a command, a query, a shared
query, a stream handler, a subscription handler with its `Updates`, a handler that throws `HandlerError` with details,
a guarded handler registered only when the runner gives a JWKS, a handler that sends another request with the app, and
a query that reports `hubIds()`, `rejection()`, the retry policy and the
[hub notices](/docs/messaging/typescript/api/#hub-notices) its `onNotice` callback received. It reads the runner's
`CONFORMANCE_*` variables into an `AppSettings` object, turns `alwaysRouteThroughHub` on so that every send is visible
to the hub, and stops within 5 s of `SIGTERM`.

`scripts/conformance.sh` builds the workspace and the service, starts one or two `snodra/snodra-server` containers,
runs the runner and removes the containers it created:

```sh
scripts/conformance.sh                       # every conformance check, text report
scripts/conformance.sh --hubs 2              # the two-hub part of the check set
scripts/conformance.sh --only L1-CONTRACTS   # one check
SNODRA_HUB_PORT=17000 scripts/conformance.sh # when port 7000 is taken
```

The runner is v0.10.0 and the hub image defaults to `snodra/snodra-server:0.13.1` (`SNODRA_SERVER_VERSION`); the report
names one line per check, and a skipped check means the run did not pass, not that it passed. Against this
service it reports 40 passed, 0 failed, 0 skipped: every check passed. The same script is the model for testing a service
against a real hub: start the hub, point `SNODRA_SERVER_ADDRESS` at it, and drive the service through its own types.

For the stores and cross-language interop there is a second reference: `examples/store-interop` is the TypeScript probe of the snodra-conformance
interoperability harness's `stores` profile. It runs one `App` per store family — the in-memory
message store with Kafka and RabbitMQ Streams, and the SQL and MongoDB add-ons — serves the profile's shared
`orders.interop.*` commands and the three processor-control ones, and consumes `orders.OrderPlaced` in the processor
the other languages' probes share, so the harness proves that events published here are read elsewhere and the reverse
through one Kafka consumer group, one RabbitMQ Streams consumer name and one set of shared databases. The
processor-control run passes in three languages: 21 scenarios. The probe also serves the saga commands, and the
saga run passes in three languages: 39 scenarios, with TypeScript starting, continuing, leasing, scheduling,
firing and notifying sagas across languages. CI runs both on every push. It runs with Docker,
the harness's driver and
`TS_SRC`/`TS_REF`; the library's own tests of the probe need none of them.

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
  { serviceName: 'orders-tests', hubEnabled: false },
  { telemetry: observability({ tracerProvider: provider }) },
);
app.commandHandler(PlaceOrder, OrderReceipt, placeOrder);

await app.start();
await app.commands.send(PlaceOrder({ orderId: 'o-1', quantity: 2 }), OrderReceipt);
await app.shutdown();

const spans = exporter.getFinishedSpans();
assert.equal(spans[0]?.name, 'orders.PlaceOrder'); // the message type
assert.equal(spans[0]?.kind, SpanKind.SERVER);
```

The OpenTelemetry SDK, the exporter and the context manager are the application's to add; the add-on depends on the
API only. `AsyncLocalStorageContextManager` must be installed before the app is built if a handler's span is to be
current across its `await`s. For metrics, the add-on's twenty-four instruments (the nine saga, deadline and idempotent-call
ones since 0.4.0, and `snodra.hub.client.notices` since 0.6.0) are recorded on the meter scope `snodra` —
the seven `snodra.hub.client.*` ones, plus `snodra.outbox.published`, `snodra.events.consumed`,
`snodra.event.handler.duration` and the `snodra.outbox.pending`/`snodra.outbox.oldest.age` gauges, plus
`snodra.processor.state`, `snodra.processor.lag` and `snodra.dead.letters`, plus the nine saga ones — with `kind`, `type` and `outcome` on the
request-duration histogram, `result` on the token counter and `kind` and `type` on the notices counter; an in-memory metric reader asserts on them the same way,
and an app on the in-memory stores plus a relay produces the outbox and event ones. See
[Telemetry](/docs/messaging/typescript/api/#telemetry).

## Limits

- No in-process hub, no fake clock and no JWKS fixture are exported, so a test cannot exercise the wire, a reconnect
  or a token fetch without a real hub and a real issuer. The in-memory stores do not need one.
- A guarded handler cannot be tested in a hubless app without a JWKS, because `start()` refuses it.
- The kits prove an add-on's port; they do not start the broker or the database, so the add-on's own tests run them
  against real infrastructure (Testcontainers, in the library's repository).
- `app.contracts()` lets a test assert the declared contracts, but the library offers no helper that compares two
  services' schemas.
- The add-on starts no metric export and installs no provider: a metric assertion needs the SDK and a reader of the
  test's own.
- The in-memory stores are not durable and keep everything until the process ends; they are for tests and local runs,
  never a fallback for a missing store.
