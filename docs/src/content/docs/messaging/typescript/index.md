---
title: "snodra-messaging (TypeScript)"
---

The TypeScript client library of the Snodra messaging suite, for Node services. An `App` registers handlers for
commands, queries, streaming queries, subscription queries and events, and sends messages to other services through a
Snodra hub: the library keeps the hub streams, permits, reconnects, credentials, timeouts, the opt-in retry policy, the
outbox, the relay, the event consumers and the telemetry, and you write async functions.

The library **claims level 4 (sagas)** of the Snodra library specification as of 0.4.0 (level 2 since 0.2.1, level 3
since 0.3.1): its level 1 is proved by the conformance runner; its level 2 by the add-on kits (the nine
event-store ids on Kafka and RabbitMQ Streams; the nine message-store ids on PostgreSQL, MySQL and MongoDB), the
cross-language `stores` interop run and the library's own tests for the four level-2 rules the runner does not check
yet (`L2-HEADERS`, `L2-OUTBOX`, `L2-CONSUME`, `L2-NO-ADD-ON`); its level 3 by the add-ons' level-3 kit runs and
the level-3 `stores` interop profile; and its level 4 by the message-store kit's 30 checks on `MemoryStore`, PostgreSQL
17.7, MySQL 8.4.7 and MongoDB 8.0.15 and the level-4 `stores` interop profile (39 scenarios with Go, Python and TypeScript), with
the level-3 and level-4 rules the runner does not check yet resting on the library's own tests. It is published on npm
as `snodra-messaging@0.5.0`, `snodra-messaging-observability@0.5.0` and the four add-ons, all at `0.5.0`; it is pre-1.0, so its API is not fixed.
[Feature levels](/docs/library-authors/feature-levels/) defines what each level covers.

## Install

```sh
npm install snodra-messaging@0.5.0
npm install snodra-messaging-observability@0.5.0   # optional: the OpenTelemetry telemetry

# one event store and one message store, chosen from:
npm install snodra-messaging-kafka@0.5.0      # Kafka event store
npm install snodra-messaging-rabbitmq@0.5.0   # RabbitMQ Streams event store
npm install snodra-messaging-sql@0.5.0        # PostgreSQL and MySQL message store
npm install snodra-messaging-mongo@0.5.0      # MongoDB message store
```

It needs Node.js 24 or later. Every package ships JavaScript and declarations under `dist/`, which their `exports`
map points at, and each add-on's `0.5.0` depends on `snodra-messaging@0.5.0`: the six are released together under one
version. The core's runtime dependencies are `@grpc/grpc-js` and `@bufbuild/protobuf`; the JWKS fetch uses Node's own
`fetch` and `node:crypto` verifies RS256. Six packages are published:

| npm name | What it is |
|---|---|
| `snodra-messaging` | the library: messages, the `App`, its handlers, the stores' ports and settings |
| `snodra-messaging-observability` | the OpenTelemetry implementation of the library's `Telemetry` |
| `snodra-messaging-kafka` | the Kafka event store |
| `snodra-messaging-rabbitmq` | the RabbitMQ Streams event store |
| `snodra-messaging-sql` | the PostgreSQL and MySQL message store |
| `snodra-messaging-mongo` | the MongoDB message store |

A service of your own is an ordinary npm project that depends on `snodra-messaging`: a directory with its own
`package.json` (`"type": "module"`) and `tsconfig.json`, where `npm install` puts the package in `node_modules`. The
[quick start](/docs/messaging/typescript/quickstart/) shows both files and the build command.

### From source

To work on the library itself, clone the repository and build the workspace:

```sh
git clone https://github.com/snodra/snodra-messaging-ts
cd snodra-messaging-ts
npm ci
npm run build
```

`npm run build` emits JavaScript and declarations under each package's `dist/`. `npm test` runs the tests,
`npm run typecheck` adds the type-level ones, and `npm run check` runs Biome. `examples/conformance-service`,
`examples/events-service` and `examples/store-interop` are services inside the workspace, resolving `snodra-messaging`
from the workspace's `node_modules`.

## What level 1 gives you

- **The hub connection:** the handshake and its acknowledgement, the heartbeat and silent-hub detection, reconnects
  with jittered backoff, one stream per hub, duplicate-address parking, round-robin and rendezvous routing, the
  `NO_HANDLER` failover walk, permits and `InstanceStatus`.
- **Handlers and every query mode:** commands and point queries, scatter-gather, streaming queries and subscriptions,
  the requests the instance answers in-process, and the caller a handler receives.
- **Identity and credentials:** forwarded tokens verified against a JWKS with the handler guards, a static token or
  token file, an OAuth2 JWT with its renewal, and TLS or mutual TLS with a client certificate.
- **Several hubs and message contracts:** the routing and failover above across one or several hubs, the contract of
  every handled type, both schema-version headers, and the refusal of a version the instance does not serve.
- **The opt-in send retry policy and telemetry:** retries as the protocol's "Never sent or outcome unknown" defines
  them, and the telemetry interface with the OpenTelemetry add-on implementing it.

## What level 2 gives you

- **Events:** `app.eventHandler(definition, handler, { processingGroup })` registers the handler of one event type in a
  processor (`default`, or a name of `[a-z0-9][a-z0-9-]{0,47}`); `app.events.publish(value, { key, signal })` appends the event
  to the service's outbox in the transaction bound to the current context, so a handler's publish commits with its rows
  or not at all ([Events](/docs/messaging/typescript/api/#events)).
- **The outbox relay:** every instance's relay claims pending entries under a lease and publishes them to the event
  store at least once, retries a failed send, and gives up at once on an entry the store rejects. Its poll interval,
  batch size, attempts and lease are settings.
- **The consumer:** each processor reads its own subscription `<prefix>.<processor>`, records the processed-event
  marker in the same transaction as the handler's writes, acknowledges only after the commit, skips a duplicate and a
  record of another event version, retries a failing handler a fixed number of times, and acknowledges — never retrying
  — a record whose payload its handler's message cannot hold.
- **The stores:** the `EventStore` and `MessageStore` ports are declared in full, so a third-party add-on compiles
  once; `MemoryEventStore` and `MemoryStore` implement them in one process, for tests and local runs.
- **The kits:** `runEventStoreConformance` and `runStoreConformance` under the `snodra-messaging/testing` subpath, with
  the specification's check ids, so an add-on proves its port ([Testing](/docs/messaging/typescript/testing/)).
- **The telemetry:** the five level-2 instruments — `snodra.outbox.published`, `snodra.events.consumed`,
  `snodra.event.handler.duration`, `snodra.outbox.pending` and `snodra.outbox.oldest.age`.

## What level 3 gives you

Proved by the add-on kits, cross-language interop and library tests. It adds:

- **The consumer's dead letters:** a record that exhausts its attempts goes where `SNODRA_EVENTS_DEAD_LETTER_MODE`
  says — `collection` (the message store's dead letters, the default), `event-store` (the event store's native
  dead-letter destination) or `log` (logged and skipped) — kept for `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` and
  sequenced per `(processor, key)`.
- **Processor control:** `app.processorControl.pause(processor, { signal, timeoutMs })` and `app.processorControl.resume(processor)`
  write the pause to the message store, bounded at 5 s and refused before `start()`, after `shutdown()` and for a
  processor the instance does not run; `app.resetHandler(handler, { processingGroup })` runs before any marker or position
  moves; `EventHandlerOptions.replay: false` marks a handler whose effects a replay must not repeat. The instance
  answers the hub's control requests — the leased reset, the pause and resume, the dead-letter actions — off the read
  loop, and converges from the message store within 5 s.
- **The status and the three instruments:** the processor status on the wire, and `snodra.processor.state`,
  `snodra.processor.lag` and `snodra.dead.letters` beside level 2's five.
- **The kits at level 3:** `runEventStoreConformance(kit, { level: 3 })` and `runStoreConformance(open, { level: 3 })`
  add the capability checks the event store's declarations pick and the nine level-3 store checks.
- **The stores' level-3 side:** the in-memory stores, the Kafka event store's reset (`admin(spec)` is the
  subscription's `EventStoreAdmin`: `members()`, `plan(target)` and `apply(ranges)`), and the dead letters and
  processors' control state of the SQL and MongoDB message stores. The RabbitMQ Streams add-on declares no `replay`:
  its client cannot obtain a chunk's timestamp or a stream's first record, which a reset needs.

## What level 4 gives you

Claimed as of 0.4.0, and proved by the message-store kit, the cross-language interop run and the library's tests:

- **Sagas and deadlines:** the [saga event stage, dispatch relay and deadline scheduler](/docs/messaging/typescript/api/#sagas),
  with the [eleven level-4 settings](/docs/messaging/typescript/configuration/#level-4-settings).
- **Idempotent external calls, ingress and partner sources:** the
  [idempotent adapters](/docs/messaging/typescript/api/#idempotent-adapters),
  [webhook ingress](/docs/messaging/typescript/api/#webhook-ingress) and
  [partner sources](/docs/messaging/typescript/api/#partner-sources).
- **The saga fixture and the nine saga instruments:** `sagaFixture` from `snodra-messaging/testing`, and the saga,
  deadline and idempotent-call instruments of the OpenTelemetry add-on.
- **The stores' level-4 side:** the in-memory, SQL and MongoDB message stores pass all 30 kit checks (nine level-2,
  nine level-3 and twelve level-4), with the SQL
  purge and the MongoDB TTLs driven by the seven retention settings; the Kafka add-on's `options` carry TLS and SASL.
- **The interop run:** the probe passes the level-4 `stores` profile with Go, Python and TypeScript, 39 scenarios, in CI.

## Add-ons

| Add-on | Package | Published |
|---|---|---|
| Kafka event store | `snodra-messaging-kafka` | yes, `0.4.0` |
| RabbitMQ Streams event store | `snodra-messaging-rabbitmq` | yes, `0.4.0` |
| MongoDB message store | `snodra-messaging-mongo` | yes, `0.4.0` |
| SQL message store (PostgreSQL, MySQL) | `snodra-messaging-sql` | yes, `0.4.0` |

A service needs one event store and one message store, passed to `new App(settings, { eventStore, store })`. Each
add-on is a package of its own on npm at `0.5.0`, depending on `snodra-messaging@0.5.0` and on its client; its
capabilities, settings and tested platforms are on the [add-ons pages](/docs/add-ons/).

## A first handler

Two message definitions and a command handler. `message()` declares a wire type and its shape; calling the definition
builds and validates a value, and `t.Infer<typeof M>` is that value's TypeScript type.

```ts
// messages.ts
import { message, t } from 'snodra-messaging';

export const PlaceOrder = message('orders.PlaceOrder', {
  shape: t.object({
    orderId: t.string(),
    quantity: t.integer(),
    placedAt: t.timestamp(),
  }),
});
export type PlaceOrder = t.Infer<typeof PlaceOrder>;

export const OrderReceipt = message('orders.OrderReceipt', {
  shape: t.object({ orderId: t.string(), total: t.integer() }),
});
export type OrderReceipt = t.Infer<typeof OrderReceipt>;
```

```ts
// orders-service.ts
import { App, settingsFromEnv } from 'snodra-messaging';
import { OrderReceipt, PlaceOrder } from './messages.js';

const app = new App(settingsFromEnv());

app.commandHandler(PlaceOrder, OrderReceipt, (cmd) => {
  return OrderReceipt({ orderId: cmd.orderId, total: cmd.quantity * 1250 });
});

// Connects to every hub in SNODRA_SERVER_ADDRESS, serves until SIGTERM or SIGINT, then stops.
await app.run();
```

`settingsFromEnv()` reads the `SNODRA_*` variables, materialises every default and validates every value; the service
name (`SNODRA_SERVICE_NAME`) is required. A field passed to `new App` wins over the environment. Every setting is in
[Configuration](/docs/messaging/typescript/configuration/).

## A first call

A request is a value its own definition built: `app.commands.send` finds the wire type and shape from the value, so pass
`PlaceOrder({...})`, not a hand-built object.

```ts
import { App, settingsFromEnv } from 'snodra-messaging';
import { OrderReceipt, PlaceOrder } from './messages.js';

const app = new App(settingsFromEnv());
await app.start();
await app.ready(5000); // the hub acknowledged the registration

const receipt = await app.commands.send(
  PlaceOrder({ orderId: 'o-1', quantity: 2, placedAt: new Date() }),
  OrderReceipt,
);
console.log(receipt.orderId, receipt.total);

await app.shutdown();
```

The reply is decoded and validated against `OrderReceipt`. A handler that throws answers its stable code, which the
caller receives as an error class with a matching `code` ([Errors](/docs/messaging/typescript/api/#errors)).

## A first event

An event needs a message store (the outbox) and an event store. The in-memory ones run in the process, with no
infrastructure; a real service passes the add-ons instead.

```ts
import { App, MemoryEventStore, MemoryStore, message, settingsFromEnv, t } from 'snodra-messaging';

const OrderPlaced = message('orders.OrderPlaced', {
  shape: t.object({ orderId: t.string(), total: t.integer() }),
});

const app = new App(settingsFromEnv(), {
  store: new MemoryStore(),
  eventStore: new MemoryEventStore(),
});

app.eventHandler(OrderPlaced, (event) => {
  console.log('handled', event.orderId, event.total);
}, { processingGroup: 'projections' });

await app.start();
// Outside a handler the append commits at once; inside one it joins the handler's transaction.
// The relay publishes it afterwards and the projections processor consumes it.
await app.events.publish(OrderPlaced({ orderId: 'o-1', total: 2500 }), { key: 'o-1' });
```

`app.events.publish` appends to the outbox in the transaction bound to the current context; the relay in every instance
publishes it to the event store, and the `projections` processor reads it from its own subscription, skips a duplicate
and acknowledges it after the handler's transaction committed ([Events](/docs/messaging/typescript/api/#events)).

## The OpenTelemetry add-on

`snodra-messaging-observability` implements the library's `Telemetry` interface on `@opentelemetry/api`: the six
`snodra.hub.client.*` instruments, the five level-2 ones and the three level-3 processor ones on the meter scope
`snodra`, and since 0.4.0 the nine saga, deadline and idempotent-call ones, and a server span per handled request,
named after the message type and parented from the request's valid `traceparent`.

```ts
import { App, settingsFromEnv } from 'snodra-messaging';
import { observability } from 'snodra-messaging-observability';

const app = new App(settingsFromEnv(), { telemetry: observability() });
```

The application installs the OpenTelemetry SDK, its exporters and its context manager before the app is built; the
package creates no provider, reads no configuration and opens no socket. `observability()` reads the global meter and
tracer providers, or the ones passed to it. See [Telemetry](/docs/messaging/typescript/api/#telemetry) and
[trace assertions](/docs/messaging/typescript/testing/#trace-assertions).

## Pages

- [Quick start](/docs/messaging/typescript/quickstart/): two services, a command and a query against a local hub, then
  an event through the in-memory stores.
- [Configuration](/docs/messaging/typescript/configuration/): every `SNODRA_*` setting the library reads, with its
  default, the retry policy, TLS and mutual TLS, every credential, and the events, outbox, consumer and dead-letter
  settings.
- [API](/docs/messaging/typescript/api/): messages and contracts, handlers, guards, sending, the four query modes,
  events, the processor control and dead letters, the stores, errors, identity, lifecycle, several hubs and telemetry.
- [Testing](/docs/messaging/typescript/testing/): testing a handler with the exported surface, a service on the
  in-memory stores, the conformance kits, the conformance service as the reference, and trace assertions.
- [Kafka event store](/docs/add-ons/kafka-event-store/),
  [RabbitMQ Streams event store](/docs/add-ons/rabbitmq-streams-event-store/),
  [MongoDB message store](/docs/add-ons/mongodb-message-store/) and
  [SQL message store](/docs/add-ons/sql-message-store/): the four add-ons.

The library's source, its add-on READMEs and its CI are in the [repository](https://github.com/snodra/snodra-messaging-ts).

## Limitations

- Level 4 is claimed as of 0.4.0: the message-store kit's 30 checks and the level-4 cross-language `stores` interop
  profile prove it, while the ten level-4 rules the runner does not check yet rest on the library's own tests.
- Level 3 is claimed (since 0.3.1): the add-ons' level-3 kit runs and the level-3 cross-language
  `stores` interop profile prove it, while the level-3 rules the runner does not check yet rest on the library's own
  tests.
- Level 2 is claimed through the add-on kits, the cross-language stores interop run and the library's own tests; the
  conformance runner checks level 1 only, so the four level-2 rules it does not check yet (`L2-HEADERS`, `L2-OUTBOX`,
  `L2-CONSUME`, `L2-NO-ADD-ON`) rest on the library's own tests.
- The library has no event browser interface; its event-store add-ons declare `browse`, as the Kotlin capability set
  does, because another program can read their records. The RabbitMQ Streams add-on declares no `replay`: its client
  cannot obtain a chunk's timestamp or a stream's first record, which a reset needs.
- On RabbitMQ Streams a delivery's time is the event's `timestamp` header, not the chunk's, and the consumer's
  connection may be a replica.
- There is no public in-process hub helper for tests ([Testing](/docs/messaging/typescript/testing/)).
- A gather, a stream and a subscription need a hub; without one they fail `NEVER_SENT`.
- Integers are held as JavaScript numbers in the safe range; a wider integer is refused rather than rounded.

The full list is in [API](/docs/messaging/typescript/api/#limits). The accepted differences from the other official
libraries — 64-bit integers as `bigint`, RabbitMQ Streams without `replay` until its client release, duration units in
code — are on [Differences between the official libraries](/docs/messaging/differences/).
