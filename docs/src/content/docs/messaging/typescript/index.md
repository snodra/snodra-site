---
title: "snodra-messaging (TypeScript)"
---

The TypeScript client library of the Snodra messaging suite, for Node services. An `App` registers handlers for
commands, queries, streaming queries and subscription queries, and sends messages to other services through a Snodra
hub: the library keeps the hub streams, permits, reconnects, credentials, timeouts, the opt-in retry policy and the
telemetry, and you write async functions.

The library implements **level 1 (core)** of the Snodra library specification and claims no higher level. It is
published on npm as `snodra-messaging@0.1.1` and `snodra-messaging-observability@0.1.1`; it is pre-1.0, so its API is
not fixed. [Feature levels](/docs/library-authors/feature-levels/) defines what level 1 covers.

## Install

```sh
npm install snodra-messaging@0.1.1
npm install snodra-messaging-observability@0.1.1   # optional: the OpenTelemetry telemetry
```

It needs Node.js 24 or later. Both packages ship JavaScript and declarations under `dist/`, which their `exports`
map points at, and the add-on's `0.1.1` depends on `snodra-messaging@0.1.1`. There are two packages:

| npm name | What it is |
|---|---|
| `snodra-messaging` | the library: messages, the `App`, its handlers and settings |
| `snodra-messaging-observability` | the OpenTelemetry implementation of the library's `Telemetry` |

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
`npm run typecheck` adds the type-level ones, and `npm run check` runs Biome. `examples/conformance-service` is a
service inside the workspace, resolving `snodra-messaging` from the workspace's `node_modules`.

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

Not implemented: **levels 2–4** — events and the event store, the message store, processors and dead letters, sagas
and deadlines, the outbox and external calls — and the add-on kits that prove them. The library declares no event
contract, and it ships no event- or message-store add-on.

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

A request is a value its own definition built: `app.send` finds the wire type and shape from the value, so pass
`PlaceOrder({...})`, not a hand-built object.

```ts
import { App, settingsFromEnv } from 'snodra-messaging';
import { OrderReceipt, PlaceOrder } from './messages.js';

const app = new App(settingsFromEnv());
await app.start();
await app.ready(5000); // the hub acknowledged the registration

const receipt = await app.send(
  PlaceOrder({ orderId: 'o-1', quantity: 2, placedAt: new Date() }),
  OrderReceipt,
);
console.log(receipt.orderId, receipt.total);

await app.stop();
```

The reply is decoded and validated against `OrderReceipt`. A handler that throws answers its stable code, which the
caller receives as an error class with a matching `code` ([Errors](/docs/messaging/typescript/api/#errors)).

## The OpenTelemetry add-on

`snodra-messaging-observability` implements the library's `Telemetry` interface on `@opentelemetry/api`: the
six `snodra.hub.client.*` instruments on the meter scope `snodra`, and a server span per handled request, named after
the message type and parented from the request's valid `traceparent`.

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

- [Quick start](/docs/messaging/typescript/quickstart/): two services, a command and a query, against a local hub.
- [Configuration](/docs/messaging/typescript/configuration/): every `SNODRA_*` setting the library reads, with its
  default, the retry policy, TLS and mutual TLS, and every credential.
- [API](/docs/messaging/typescript/api/): messages and contracts, handlers, guards, sending, the four query modes,
  errors, identity, lifecycle, several hubs and telemetry.
- [Testing](/docs/messaging/typescript/testing/): testing a handler with the exported surface, the conformance
  service as the reference, and trace assertions.

The library's source, its `SPEC-GAPS.md` (the specification questions the library had to decide) and its CI are in the
[repository](https://github.com/snodra/snodra-messaging-ts).

## Limitations

- Levels 2–4 are absent: no events, event contracts, event or message store, processors, dead letters, sagas, outbox
  or external calls.
- There is no public in-process hub helper for tests yet ([Testing](/docs/messaging/typescript/testing/)).
- A gather, a stream and a subscription need a hub; without one they fail `NEVER_SENT`.
- Integers are held as JavaScript numbers in the safe range; a wider integer is refused rather than rounded.

The full list is in [API](/docs/messaging/typescript/api/#limits).
