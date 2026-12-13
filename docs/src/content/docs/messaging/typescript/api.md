---
title: "API"
---

The package is `snodra-messaging`, imported by its npm name. Its entry point exports `message`, `t`, `App`,
`settingsFromEnv`, `RetryPolicy`, the guards (`authenticated`, `role`, `callerMatches`, `messageMatches`), the
event-store and message-store ports with their errors, `MemoryEventStore` and `MemoryStore`, the `Telemetry` interface
with `NoTelemetry`, the stable errors and the types their signatures need; the `snodra-messaging/testing` subpath
exports the two conformance kits and the saga fixture `sagaFixture`. Everything else is internal. This
page is the tour; the snippets are checked against the built package's declarations, and the fragments below share this
preamble:

```ts
import {
  App,
  HandlerError,
  NoHandlerError,
  NeverSentError,
  RemoteHandlerError,
  RetryPolicy,
  authenticated,
  callerMatches,
  message,
  messageMatches,
  role,
  settingsFromEnv,
  t,
} from 'snodra-messaging';
import { observability } from 'snodra-messaging-observability';

// The app the snippets use: build it once, register handlers, then start it.
const app = new App(settingsFromEnv());
```

## Messages

A message is a wire type name, a version and a field shape. `message(name, options)` declares it and returns a
callable definition: calling the definition builds and validates a value, and the definition carries the wire name,
the version and the generated JSON Schema.

```ts
// The types this page's examples use.
export const PlaceOrder = message('orders.PlaceOrder', {
  version: 2,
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

export const GetOrder = message('orders.GetOrder', { shape: t.object({ orderId: t.string() }) });
export type GetOrder = t.Infer<typeof GetOrder>;

export const Order = message('orders.Order', {
  shape: t.object({ orderId: t.string(), total: t.integer(), placedAt: t.timestamp() }),
});
export type Order = t.Infer<typeof Order>;
```

The whole field table, on one type:

```ts
export const OrderRecord = message('orders.OrderRecord', {
  shape: t.object({
    orderId: t.string(),
    quantity: t.integer(),
    note: t.nullable(t.string()),
    lines: t.array(t.object({ sku: t.string(), count: t.integer() })),
    tags: t.set(t.string()),
    labels: t.map(t.string()),
    channel: t.enum(['web', 'mobile']),
    placedAt: t.timestamp(),
    receipt: t.bytes(),
    requestId: t.uuid(),
    extra: t.anyJson(),
    discount: t.optional(t.number()),
    accepted: t.boolean(),
  }),
});
export type OrderRecord = t.Infer<typeof OrderRecord>;
```

`t` offers exactly the specification's field table. A shape is a frozen value, and `t.Infer<typeof M>` (or
`t.Infer<typeof M.shape>`) is the TypeScript type of the message it describes, with nullable and optional fields
marked optional.

| Builder | TypeScript value | Written on the wire |
|---|---|---|
| `t.string()` | `string` | a JSON string |
| `t.integer()` | `number` | a JSON integer in the safe range |
| `t.number()` | `number` | a finite JSON number |
| `t.boolean()` | `boolean` | a JSON boolean |
| `t.timestamp()` | `Date` | an ISO 8601 string in UTC |
| `t.uuid()` | `string` | a JSON string, checked as a UUID |
| `t.bytes()` | `Uint8Array` | base64 text |
| `t.array(item)` | `item[]` | a JSON array |
| `t.set(item)` | `Set<item>` | an array with `uniqueItems` |
| `t.map(value)` | `Record<string, value>` | a JSON object |
| `t.enum([...])` | the union of the values | a JSON string |
| `t.object({...})` | the field record's type | a JSON object |
| `t.anyJson()` | `t.JsonValue` | the JSON value as it is |
| `t.nullable(inner)` | `inner \| null` | the value or `null` |
| `t.optional(inner)` | `inner \| undefined` | the field, or absent |

A value is validated when the definition builds it:

```ts
const order = OrderRecord({
  orderId: 'o-1',
  quantity: 2,
  note: null,
  lines: [{ sku: 'sku-1', count: 2 }],
  tags: new Set(['gift']),
  labels: { source: 'checkout' },
  channel: 'web',
  placedAt: new Date(),
  receipt: new Uint8Array([1, 2, 3]),
  requestId: 'f0f6a1f2-3f1e-4f2a-9f5e-1c2b3a4d5e6f',
  extra: { anything: [1, 'two', true, null] },
  accepted: true,
});
```

- A value that does not match the shape is refused with `InvalidRequestError` (`INVALID_REQUEST`), whose `path` names
  the field: a missing required field, a field the shape does not declare, a fractional integer, a string where an
  integer is declared, a `bigint`, an invalid `Date` or a `Uint8Array` where something else is declared.
- An integer is a safe integer (`-(2^53 - 1)` to `2^53 - 1`); `-0` reads as `0`. A wider integer is refused rather
  than rounded.
- A nullable field is also optional: it may be omitted as well as set to `null`. An optional field may be omitted.
- A value built by a definition is linked to it internally, which is how a send finds the request's wire type and
  shape. A hand-built object has no such link and is refused by a send with a `TypeError`.

The definition carries:

```ts
PlaceOrder.type;            // 'orders.PlaceOrder'
PlaceOrder.version;         // 2
PlaceOrder.shape;           // the field table
PlaceOrder.schema;          // the generated JSON Schema, canonical text
PlaceOrder.schemaBytes;     // the same document as UTF-8 bytes
PlaceOrder.schemaOverride;  // false when the document is generated
```

The generated document follows the published rules: the `{"$schema":…,"title":…}` envelope merged with the body,
`required` sorted by code point and omitted when empty, a nullable field also optional, a nested object without
`$schema` or `title`, and the field schemas of the specification (timestamp `date-time`, UUID `uuid`, bytes
`contentEncoding: base64`, a set with `uniqueItems`, a map with `additionalProperties`, any-JSON `{}`). A recursive
shape without an override is refused.

A checked-in `schema` (a string, a `Uint8Array` or a file `URL`) replaces generation and is kept byte for byte; the
hub's local limits are checked without reformatting it: UTF-8 without a byte order mark, at most 64 KiB, a JSON
object, at most 100 levels, and no repeated key in an object. `responseSchema` describes the whole response of a
handler whose reply is not a message type of its own: a reply without content, a reply that carries no definition, or
a subscription's initial-and-update pair. A reply type that carries its own checked-in schema cannot also have one.

## Contracts and versions

A message type has a version, a positive integer that is 1 by default. A changed schema needs a new version. The
library declares one contract per handled command, query, streaming query or subscription type in every `Register`,
and one event contract per consumed event type in `Register.event_contracts`; the hub's schema catalogue holds them,
so a request reaches only an instance that serves exactly the contract it names.

`app.contracts()` returns what the app declares, before or after `start()`:

```ts
const contracts = app.contracts();
for (const contract of contracts.messages) {
  console.log(
    contract.type,          // the wire type
    contract.kind,          // 'command' or 'query'
    contract.shared,        // in Register.shared_query_types
    contract.subscription,  // in Register.subscription_query_types
    contract.payloadVersion,
    contract.responseVersion,
    contract.payloadSchema,  // Uint8Array, as sent
    contract.responseSchema, // Uint8Array, as sent
    contract.schemaOverride,
  );
}
contracts.events; // one contract per event type the app consumes
```

The entries are sorted by type. A streaming query's response is its item type; a subscription's response is the pair
document titled `<request type>.Response`, with the initial and update types nested under `$defs`, at the initial
type's version. A checked-in schema on a subscription's initial or update type is refused, because the pair document
is what the contract carries and neither type can override it (`SPEC-GAPS.md`, SG-11).

Every request carries `snodra-schema-version` (the request type's version) and `snodra-response-schema-version` (the
reply type's version), always explicit also for version 1. A handler sees both in `ctx.headers`, and a request
answered in-process carries them too.

A version below 1 or a schema outside the hub's limits raises `InvalidContractError` (`INVALID_CONTRACT`) naming the
type, before anything connects. `message()` itself already refuses a version below 1 with a `RangeError` and such a
schema with a `TypeError`; the contract error is what a definition that bypassed `message()` gets.

A hub that refuses a `Register` because a contract is live with another schema answers `FAILED_PRECONDITION`. The
refusal is retried at the backoff cap and the registration attempt stays alive: `app.rejection()` keeps it,
`app.ready()` reports it as `ContractRejected` (`CONTRACT_REJECTED`, distinct from the other `Rejected` refusals),
and a call made while it is retried waits for a hub and fails `NEVER_SENT` rather than carrying the refusal.

## Handlers

`commandHandler`, `queryHandler`, `streamHandler` and `subscriptionHandler` register one type each. Registration is
closed once `start()` is called: a later registration throws `RegistrationClosedError`, and a second handler for the
same type throws a `TypeError`.

```ts
app.commandHandler(PlaceOrder, OrderReceipt, async (cmd, ctx) => {
  // A request sent while a request is handled carries its correlation id, its trace context and,
  // with forwardJwt on, its caller's token.
  if (ctx.signal.aborted) {
    throw new HandlerError('the caller gave up');
  }
  if (cmd.quantity < 1) {
    throw new HandlerError('quantity must be at least 1', { details: { orderId: cmd.orderId } });
  }
  return OrderReceipt({ orderId: cmd.orderId, total: cmd.quantity * 1250 });
}, { guard: authenticated() });
```

The handler receives the decoded payload and a `HandlerContext`:

- `signal` aborts when the hub cancels the request or the app stops;
- `correlationId` is the request's `correlationId` header, or its id when the header is absent;
- `caller` is the verified caller — its `subject`, `roles` and `claims` — or `undefined` for an anonymous one;
- `headers` holds every header of the request, the two schema-version headers included.

The handler's return is not inferred against the reply definition, because of a compiler instantiation-depth limit.
Write `return OrderReceipt({ ... })`: the definition's own call is compiler-checked, and the library re-encodes the
same value. A hand-built return that does not match the reply answers `HANDLER_ERROR` at run time.

A query type registered with `{ shared: true }` may be owned by several services, and a gather asks every instance of
every owner. Commands are never shared: `shared: true` on a command handler is a `TypeError` at the call site.

### Handler errors

A handler's throw becomes the protocol's failure. `HandlerError(message, { code, details })` answers `HANDLER_ERROR`
by default, with its JSON `details`; it answers `UNAUTHENTICATED`, `PERMISSION_DENIED` or `INVALID_REQUEST` when it
names one of those codes. Any other error — a received error that escaped the handler included — is `HANDLER_ERROR`
with its message on one line. The caller receives the matching class, `RemoteHandlerError` for a `HANDLER_ERROR`.

To refuse a request as invalid, throw `new HandlerError(message, { code: 'INVALID_REQUEST' })`. Throwing
`InvalidRequestError` from a handler answers `HANDLER_ERROR`, because `InvalidRequestError` is the error a caller
receives. For a command a saga sent, that makes the saga's failure notice `FAILED` instead of `INVALID`.

A request for a type the instance does not handle answers `NO_HANDLER`. The request's kind and mode are checked too: a
query sent to a command handler, or a command sent to a query handler, answers `NO_HANDLER`; a streaming or
subscription request sent to a unary query handler answers `INVALID_REQUEST`; a subscription request for a type the
instance does not serve answers `INVALID_REQUEST` naming the type; an unknown kind answers `INVALID_REQUEST` naming
it.

### Guards

A handler's `guard` decides who may call it:

```ts
app.commandHandler(PlaceOrder, OrderReceipt, placeOrder, { guard: authenticated() });
app.queryHandler(GetOrder, Order, getOrder, { guard: role('orders:read') });
app.commandHandler(
  PlaceOrder,
  OrderReceipt,
  placeOrder,
  { guard: callerMatches((caller) => caller.roles.includes('orders:write')) },
);
app.commandHandler(
  PlaceOrder,
  OrderReceipt,
  placeOrder,
  { guard: messageMatches<PlaceOrder>((caller, cmd) => cmd.orderId !== '' && caller.subject !== '') },
);
```

The two handler functions are ordinary functions, so the registration is the only wiring:

```ts
function placeOrder(cmd: PlaceOrder): OrderReceipt {
  return OrderReceipt({ orderId: cmd.orderId, total: cmd.quantity * 1250 });
}

function getOrder(query: GetOrder): Order {
  return Order({ orderId: query.orderId, total: 0, placedAt: new Date() });
}
```

- `authenticated()` allows any caller with a verified token; `role(name)` requires the role in the configured roles
  claim; `callerMatches(rule)` takes a plain function of the caller; `messageMatches<Message>(rule)` takes a function
  of the caller and the decoded message — give its type parameter explicitly, since the default is `unknown`.
- Several guards may be given; every one must allow.
- An anonymous caller is answered `UNAUTHENTICATED` before the payload is decoded, so it cannot probe the payload's
  shape. A caller a rule refuses is `PERMISSION_DENIED` once the payload decoded, and a payload that does not decode
  is `INVALID_REQUEST` for any authenticated caller.
- Only the literal `true` allows a caller: a truthy value of another type refuses, and so does a rule that throws. An
  async rule returns a promise, which is not `true`, so it refuses every caller rather than allowing them all.
- A guard needs a JWKS: a guarded handler in a service without one fails `start()` with a `ConfigurationError` naming
  the handler, so no handler acts on claims nobody verified.

## Sending

`app.send(...)` sends a command and `app.query(...)` a point query; both resolve with the decoded reply. The request's
wire type and shape are the definition that built the value, so pass `PlaceOrder({...})`, not a hand-built object.

```ts
const receipt = await app.send(PlaceOrder({ orderId: 'o-1', quantity: 2, placedAt: new Date() }), OrderReceipt, {
  routingKey: 'o-1',
  timeoutMs: 3000,
  headers: { 'tenant-id': 'acme' },
  retry: new RetryPolicy({ maxAttempts: 3, initialBackoffMs: 100 }),
});
```

| Option | Meaning |
|---|---|
| `routingKey` | requests of one type with the same key reach the same instance |
| `timeoutMs` | this call's timeout, an integer from 0 to 4294967295; `0` or absent uses the app's setting, and with none the hub applies its per-type override or its default |
| `signal` | an `AbortSignal`; after the request was written, aborting sends the hub a `Cancel` |
| `headers` | extra headers the handler sees; a name the library sets itself is refused with `ReservedHeaderError` before anything is sent |
| `initialCredit` | the credit window of a stream or subscription, 64 when absent; a gather, a command and a point query ignore it |
| `maxResults` | ends a gather after that many successful parts, a stream after that many items, a subscription after that many updates; `0` or absent means no limit |
| `retry` | this call's policy (a `RetryPolicy` or its options), or `false` for no retry whatever the app's policy |

The reserved header names are `authorization`, `traceparent`, `tracestate`, `correlationId`, `correlation-id`,
`snodra-schema-version` and `snodra-response-schema-version`, in any letter case.

Every call is also guarded locally: the hub's own bound for the request plus 1 s, whether or not the call chose a
timeout. A call that never reached the wire — the wait for an acknowledged stream ran out, or the caller aborted
before the write — fails `NEVER_SENT`, so sending it again is safe. A request that was written but whose answer never
arrived fails `OUTCOME_UNKNOWN`.

A request sent inside a handler carries the handled request's correlation id, its valid `traceparent` and
`tracestate`, and, with `SNODRA_FORWARD_JWT` on, its `authorization` header.

### Requests answered in-process

The instance answers some calls itself, without going on the wire:

- With a hub and `alwaysRouteThroughHub` off, a command or a point query of a type that is not shared is answered by
  this instance's own handler. A shared query goes through the hub even when this instance serves it, and so does
  every multi-part call (`gather`, `stream`, `subscribe`).
- With no hub (`hubEnabled: false`, `SNODRA_SERVER_ENABLED=false`, or an explicitly empty address) and the flag off,
  a command, a point query, and a shared query of a type this instance serves are all answered in-process.
- With `alwaysRouteThroughHub` on (`SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB=true`) every command and query goes
  through a hub. It needs a hub: on together with the hub turned off, `new App` refuses it with a
  `ConfigurationError` naming both settings.

A local call goes through the same mode table, decoding, guards, caller and error mapping a forwarded request goes
through, with the headers a request through the hub would carry and nothing on the wire: no permit, no routing key,
no timeout of the library's own and no retry. The caller of a local call made inside a handler is the handled
request's caller, so its guards see the same identity the hub path would give them. The app must be started: a local
call before `start()` throws `RegistrationClosedError`.

### A service without a hub

A type this instance does not serve fails `NO_HANDLER`; `gather`, `stream` and `subscribe` fail `NEVER_SENT`, because
no hub can take them. `ready()` refuses to wait (`RegistrationClosedError`): nothing can acknowledge a registration.

### Retries

Retries are opt-in. An app has no policy unless its settings name one (`SNODRA_SERVER_RETRY_ENABLED`), and a call may
take its own with `retry: new RetryPolicy({...})` or switch the app's off with `retry: false`.

```ts
const policy = new RetryPolicy({ maxAttempts: 3, initialBackoffMs: 100, multiplier: 2, maxBackoffMs: 2000 });
```

`new RetryPolicy()` is the reference default: 3 attempts, 100 ms doubling to 2 s. `maxAttempts: 1` is no retry.

Only a failure where the handler never ran is retried for a command: the request was never sent, `NO_HANDLER` and
`RESOURCE_EXHAUSTED`. A query is also retried after an unknown outcome: `TIMEOUT`, `HANDLER_DISCONNECTED` and a hub
stream broken after the request was written (`OUTCOME_UNKNOWN`). Anything else — a handler's own error, an auth
refusal, an invalid request — is the answer, never retried.

Every attempt is a new request with a fresh id, and all attempts share one budget, sent as the remaining
`Request.timeout_ms` (never 0). The budget is the caller's timeout, else the library's configured default, else the
hub's per-type override or its default request timeout, else 5 s. The wait before attempt *n* is
`initialBackoffMs × multiplier^(n-2)`, jittered by ±20 %, at the cap downward only (80–100 %), and a retry starts
only with at least `max(initialBackoffMs, 250 ms)` of the budget left after its wait; otherwise the last error is the
answer. A gather, a stream and a subscription are bound to the hub they were written to and are never replayed, so
the policy applies to `send` and `query` (`SPEC-GAPS.md`, SG-18). The outcome the call reports is the one of its last
attempt, with every attempt in its duration.

## The four query modes

| Mode | Asking | Serving | Answer |
|---|---|---|---|
| point | `query` | `queryHandler` | one result from one instance |
| scatter-gather | `gather` | `queryHandler` with `{ shared: true }` | the answers of every instance of every owner |
| streaming | `stream` | `streamHandler` | many items, under the caller's credit |
| subscription | `subscribe` | `subscriptionHandler` | an initial result, then updates until it is closed |

The query types the rest of this section uses:

```ts
export const Inventory = message('stock.Inventory', { shape: t.object({ item: t.string() }) });
export const InventoryLevel = message('stock.InventoryLevel', {
  shape: t.object({ item: t.string(), level: t.integer() }),
});
export const ListOrders = message('orders.ListOrders', { shape: t.object({ customerId: t.string() }) });
export const OrderLine = message('orders.OrderLine', {
  shape: t.object({ orderId: t.string(), total: t.integer() }),
});
export const WatchOrder = message('orders.WatchOrder', { shape: t.object({ orderId: t.string() }) });
export const OrderStatus = message('orders.OrderStatus', {
  shape: t.object({ orderId: t.string(), status: t.enum(['placed', 'shipped']) }),
});
```

### Scatter-gather

```ts
const gathered = await app.gather(Inventory({ item: 'sku-1' }), InventoryLevel, { timeoutMs: 2000 });
for (const part of gathered.parts) {
  if (part.error !== undefined) {
    console.error(part.service, part.instance, part.error.message);
  } else if (part.value !== undefined) {
    console.log(part.service, part.instance, part.value.level);
  }
}
console.log(gathered.targets, 'targets,', gathered.failed, 'failed,', gathered.timedOut, 'timed out');
```

A gather sends `RequestMode.SCATTER_GATHER` and resolves with `{ parts, targets, failed, timedOut }` when the hub's
`ReplyEnd` arrives. Partial answers are answers: a gather where some targets failed or timed out still succeeds. A
part carries the target's `service` and `instance` and either its decoded `value` or its `error`; the two are typed
independently, so narrow both. The hub's own error (no live target, a command type, a subscription type) rejects the
call. The local guard is the hub's bound plus 1 s; a timeout or an abort after the write sends the hub a `Cancel`.

### Streaming

```ts
const lines = app.stream(ListOrders({ customerId: 'c-1' }), OrderLine, { initialCredit: 16, maxResults: 100 });
for await (const line of lines) {
  console.log(line.orderId, line.total);
}
```

`app.stream` sends `RequestMode.STREAMING` on the first `next()`, numbers the parts from 1, and yields the decoded
items under the credit it grants: `initialCredit` (64 when absent) before the first `Flow`, then half the window
after that many parts were consumed. A `break`, `return()`, an abort or a lost reader sends the hub a `Cancel`. The
local guard waits the hub's bound plus 1 s between parts, and twice the hub's bound plus that margin for the first,
then answers `TIMEOUT` and cancels. A gap in the parts' numbers is `LOST_PARTS` and cancels the stream; a clean
`ReplyEnd` that counts more parts than arrived is `LOST_PARTS` too, but it writes no `Cancel`, because the hub already
ended the stream. A `ReplyEnd` with an error answers its code; a lost hub stream is `OUTCOME_UNKNOWN`.

### Subscription

```ts
const subscription = await app.subscribe(WatchOrder({ orderId: 'o-1' }), OrderStatus, OrderStatus);
console.log('initial:', subscription.initial.status);
for await (const update of subscription) {
  console.log('update:', update.status);
}
```

`app.subscribe` sends `RequestMode.SUBSCRIPTION` and waits for the initial result (`ReplyPart.seq` 1) before it
returns `{ initial, ... }`; the updates follow as an async iterator. A quiet subscription has no idle timeout. The
initial part takes one credit, and the library refills half the window as the caller consumes, the initial part
included. Breaking out, `sub.cancel()`, `return()` or an abort cancels the subscription at the hub. A gap in the parts
is `LOST_PARTS`; a lost hub stream is `OUTCOME_UNKNOWN`.

### Serving a stream or a subscription

`streamHandler(request, item, handler)` runs an async generator: each yielded item is one `ReplyPart` numbered 1, 2,
3, …, written only under the caller's credit, and one `ReplyEnd` follows.

```ts
const orders = new Map<string, number>(); // order id to total, for the example

app.streamHandler(ListOrders, OrderLine, async function* (query, ctx) {
  for (const [orderId, total] of orders) {
    if (ctx.signal.aborted) {
      return;
    }
    yield OrderLine({ orderId, total });
  }
});
```

A streaming handler's items are `unknown` to the compiler, so build each with its item definition; the library
re-encodes it. A handler that waits for credit past `SNODRA_SERVER_STREAM_CREDIT_TIMEOUT_MS` (10 minutes) ends the
stream with `TIMEOUT`; a hub `Cancel` stops it with nothing more written.

`subscriptionHandler(request, { initial, update }, handler)` answers the initial request `<id>#0` like a query and
returns an `Updates` handle:

```ts
const watches = app.subscriptionHandler(
  WatchOrder,
  { initial: OrderStatus, update: OrderStatus },
  (query) => OrderStatus({ orderId: query.orderId, status: 'placed' }),
);

watches.emit((query) => query.orderId === 'o-1', OrderStatus({ orderId: 'o-1', status: 'shipped' }));
watches.complete((query) => query.orderId === 'o-1');
watches.fail((query) => query.orderId === 'o-2', new HandlerError('watch failed'));
```

`emit(match, update)` pushes one update to every served subscription of the type whose query the match accepts;
`complete(match?)` ends them with a clean `ReplyEnd`; `fail(match?, error)` ends them with `HANDLER_ERROR`. A `match`
left out or `undefined` selects every served subscription of the type. A target is registered when its request is
read, before its admission; an update emitted meanwhile is held and written first, or dropped when the admission is
refused or the hub cancels it. `SNODRA_SERVER_MAX_SUBSCRIPTIONS` (1024) bounds them, and one more is
`RESOURCE_EXHAUSTED`. `stop()` ends every served subscription with a `ReplyEnd` before it half-closes.

The subscription type is declared in `Register.subscription_query_types` on every `Register`, so the hub serves it in
mode `SUBSCRIPTION` only. A unary request of a streaming or subscription type answers `INVALID_REQUEST` naming the
mode to use. A streaming request to a handler that is not a streaming handler answers `INVALID_REQUEST` naming the
mode the handler answers, except that a command handler answers `NO_HANDLER`, because no instance serves the type as a
streaming query. A subscription request to a handler that is not a subscription handler answers `INVALID_REQUEST`; for
a command handler the message is `no subscription handler for <type> on this instance`.

### `maxResults`

`maxResults` (`Request.max_results`; absent or 0 means no limit) ends a gather after that many successful parts, a
stream after that many items, or a subscription after that many updates, the initial result not counted. The hub then
ends the request and cancels the targets or the handler still working; `Gathered.targets` counts the parts it ended
with.

## Events

An event is a message a service publishes to the event store, and any number of services handle it asynchronously.
Publishing needs a message store (the outbox) and an event store, both `AppOptions` fields; the in-memory ones run in
the process ([Stores](#stores)).

```ts
export const OrderPlaced = message('orders.OrderPlaced', {
  shape: t.object({ orderId: t.string(), total: t.integer() }),
});
export type OrderPlaced = t.Infer<typeof OrderPlaced>;

// The handler of one event type, in the `projections` processor.
app.eventHandler(OrderPlaced, async (event, ctx) => {
  // ctx is a HandlerContext: the event's correlationId and headers, no caller, a signal aborted at shutdown.
  await projections.apply(event);
}, { processor: 'projections' });

// Appends the event to the outbox in the transaction bound to the current context.
await app.publish(OrderPlaced({ orderId: 'o-1', total: 2500 }), { key: 'o-1' });
```

### Registering an event handler

`app.eventHandler(definition, handler, options?)` registers the handler of one event type. `options.processor` names
the processor (`[a-z0-9][a-z0-9-]{0,47}`; `default` when absent): a processor has its own subscription
`<prefix>.<processor>` and its own processed-event markers, so one event type handled in two processors reaches both,
and a failure in one does not affect the other. Several handlers of one type in one processor all run, in
registration order. Registration is closed once `start()` is called: a later registration throws
`RegistrationClosedError`. A handler receives the decoded event and a `HandlerContext`:

- `signal` aborts at shutdown;
- `correlationId` is the event's `correlationId` header, or its id when the header is absent or empty;
- `caller` is always `undefined`: an event carries a `userId` header, never a token;
- `headers` holds every header of the record, the seven standard ones and `snodra-schema-version` included.

An event handler's contract is declared too: `app.contracts().events` holds one `EventContract` per event type the app
consumes, sorted by type, and the `Register` carries the same entries in `Register.event_contracts`. One event type
carries one contract whatever processors consume it: a handler whose version differs from another handler's of the same
type is refused, naming both (`SPEC-GAPS.md`, SG-21).

### Publishing

`app.publish(value, { key, signal })` builds the event from the definition that built `value` and appends it to the
service's outbox. A hand-built object is refused (`ConfigurationError`), because the event type cannot be recovered
from it, and so is a publish without a store or an event store (the message names the missing add-on). `key` is the
event's order key, typically the aggregate id: events of one key reach a processor in publish order, and an absent key
spreads them over the event store's segments. An aborted `signal` refuses with `NeverSentError` before anything is
appended.

**The transaction is the point.** The append happens in the transaction bound to the current context — a handler's, or
`store.transaction(body)`'s — so the event and the handler's own writes commit together or not at all; outside any
transaction it appends at once. The library builds the headers of the specification: `type` (the definition's), `id` (a
fresh UUID), `correlationId` (the handled message's, a fresh UUID outside any handling, and never empty),
`timestamp` (its creation time), `source` (`SNODRA_EVENTS_SOURCE`, `snodra.events`), `userId` (the verified caller's
subject, empty when anonymous) and `traceparent` when the work that publishes carries one, plus
`snodra-schema-version`. The payload is checked when it is appended: a JSON object of at most 100 levels, and an
integer outside `±(2^53 - 1)` is refused with `MessageStoreInvalidMessageError` (`checkOutboxPayload` is the same
check, exported).

### The outbox relay

Every instance runs a relay unless `SNODRA_OUTBOX_ENABLED` is false. It claims pending entries under a lease in
`(createdAt, seq)` order, publishes them to the event store, and marks each sent or failed; a store that wakes the
relay when an append commits (`MemoryStore` and the SQL and MongoDB add-ons do) is published at once, and the others at
`SNODRA_OUTBOX_POLL_INTERVAL_MS`. One send may take at most 45 s; an entry the store rejects
(`EventStoreRejectedError`) is given up at once, and any other failure is one attempt, retried at the next claim up to
`SNODRA_OUTBOX_MAX_ATTEMPTS` (`SPEC-GAPS.md`, SG-19 and SG-20). The lease must be longer than one send, or `new App`
refuses the settings.

### The consumer

Every processor reads its own subscription `<prefix>.<processor>` (`SNODRA_EVENTS_SUBSCRIPTION_PREFIX`, the service
name when absent) unless `SNODRA_CONSUMER_ENABLED` is false. For every record it delivers:

- **Stage 1 in one transaction.** The consumer records the processed-event marker
  `processor:<processor>:<eventId>` and runs the processor's handlers in one transaction, so the marker and the
  handler's writes — an event it publishes included — commit together, and it acknowledges the record only after the
  commit. A crash in between leaves the record to the next subscription of the same name.
- **A duplicate is skipped.** An existing marker means the handlers are not run and the record is acknowledged.
- **Another version is skipped.** A record whose `snodra-schema-version` is not the version this processor consumes is
  counted `skipped`, logged once per type and version, and acknowledged: a newer publisher and an older consumer
  coexist. An absent header reads as version 1.
- **A failing handler is retried.** `SNODRA_CONSUMER_MAX_ATTEMPTS` attempts in all (5), one fixed second apart, then
  the record is parked as a dead letter, or logged and counted `failed` in the `log` mode
  ([Dead letters](#dead-letters); `SPEC-GAPS.md`, SG-23).
- **A record that cannot be read is not retried.** No `type` header, a payload that is not a JSON object, or a value
  the handler's message cannot hold (a shape mismatch, an integer above `2^53 - 1`) is logged, counted `failed` and
  acknowledged at once; no retry can change it (`SPEC-GAPS.md`, SG-1). The decode attempt is timed once, so the
  handler-duration histogram sees it.
- **A failing subscription is joined again.** A subscription whose read fails is closed and joined again on 1 s
  doubling to 30 s, starting over after a record or 30 s of life.

`stop()` drains the record in hand (at most 5 s) before it closes the subscriptions, so a record is never abandoned
mid-handling; one that is left unacknowledged comes again to the next subscription of the name.

### Dead letters

A record the processor cannot handle goes where `SNODRA_EVENTS_DEAD_LETTER_MODE` says: `collection` parks it in the
message store's dead letters (the default), `event-store` publishes it to the event store's dead-letter destination
(the store declares `native-dead-letter`), and `log` logs it, counts it `failed` and acknowledges it. A letter is
sequenced per `(processor, key)`, so one key's records stay in order, and a letter parked in `collection` is kept for
`SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` (30 days). A record found in the destination already, or parked already, is a
duplicate and is acknowledged; the hub's dead-letter controls — list, retry, retry all and discard — are served by the
processor control plane ([Processor control](#processor-control)).

### Processor control

`app.pauseProcessor(processor, { signal, timeoutMs })` pauses a processor on every instance of the service: the pause
is written to the message store as `local`, this instance stops delivering at once without leaving the processor's
subscription, and the other instances follow within the 5 s control poll. `app.resumeProcessor(processor, options?)`
clears the stored pause and delivers again from where it stopped. Both are idempotent, bounded at `timeoutMs` (5 s by
default), and refused with `InvalidRequestError` before `start()`, after `stop()` and for a processor this instance
does not run.

`app.resetHandler(handler, { processor })` registers what a reset of one processor clears before its replay rebuilds
the rest. The handler receives a `ResetContext`, runs before any marker or position moves, in registration order with
the processor's other reset handlers, and if it fails the reset stops with nothing moved. Its processor needs an event
handler (`ConfigurationError` otherwise), and registration closes at `start()` as every registration does. A handler
registered with `EventHandlerOptions.replay: false` is skipped on a replayed delivery while its stage-1 marker is still
recorded and the record still acknowledged: it is for the effects a reset's replay must not repeat.

The instance answers the hub's `ControlRequest`s off the read loop, one per processor at a time, with exactly one
`ControlReply` on its arrival stream, and the leased reset follows prepare, execute and finish, with
`CONTROL_REFUSAL_LOCKED`, `CONTROL_REFUSAL_NOT_PREPARED`, `CONTROL_REFUSAL_SUBSCRIBERS_ACTIVE` and
`CONTROL_REFUSAL_UNSUPPORTED` (no `replay`) refusing as
[Processor control](/docs/server/processor-control/) specifies. The processor status and the three processor
instruments report each started processor's state, its assigned segments' lag and its sampled letters
([Telemetry](#telemetry)).

## Sagas

Since 0.4.0, the saga event stage registers definitions with `app.saga(definition)` before startup. Build a definition
with `saga(name, { state }).initial(factory)`, then add routes with `.start()` and `.on()`. Each route matches live
instances by its own event field, header or derived association. If any route matches a live instance, no normal
start creates another. Otherwise, the first eligible normal start creates one instance. Every eligible `forceNew`
start creates its own instance independently. A new instance runs the handlers matching its start association in
registration order. Use `.commandFailed()` for the reserved `snodra.SagaCommandFailed` notice.

The default consumer runs the saga event stage in a separate transaction for each saga type. The marker, state and
recorded effects commit together, even when ordinary handlers fail or wait behind a dead letter. Replays and
dead-letter retries skip this stage. An enabled saga requires a saga-capable message store and an event store.
The dispatch relay sends recorded commands in saga order after commit and appends recorded events to the outbox.
It delivers permanent command failures as local `snodra.SagaCommandFailed` notices to interested ordinary handlers
and the originating live saga. Notice attempts use the first half of their reservation; if an attempt times out
while the reservation is still valid, it counts toward the retry limit. Committed markers deduplicate effects on
redelivery.

The deadline scheduler claims up to 100 due deadlines per poll. A firing commits the deadline status, saga state
and recorded effects in one transaction. If the saga instance is missing or ended, or no handler is registered
for that deadline name, the scheduler cancels the deadline. A failed firing leaves the claim to expire so it can
be retried. Handler invocation is at least once; any effects outside the transaction need their own idempotency.
Shutdown waits for an in-flight firing and outstanding store operations. A handler that ignores its signal gets
five seconds, then is abandoned: its firing rolls back and the deadline fires again once its claim expires. A
deadline handler cannot stop its own app: `stop()` rejects with `SagaError`.

While the app is started, `app.sagaFailures.list(sagaType?)` lists parked events oldest last failure first.
`retry(id)` attempts one event and `retryAll(sagaType)` returns the number applied. An incompatible event stays
parked. A successful retry removes the failure in the same transaction as the saga effects;
`discard(id)` removes only the failure record. Both leave the original marker in place so ordinary redelivery
does not apply the event again. Shutdown waits for admitted administration operations before closing the store;
a retry handler that ignores its signal gets five seconds, then is abandoned and its retry rolls back.
An active retry handler cannot call `retry` or `retryAll`, even on another app, or stop its own app; those calls
reject with `SagaError`. If the store still rejects the bookkeeping write after bounded backoff, the retry rejects
and the attempt may remain unrecorded.

## Idempotent adapters

Register an adapter with `app.idempotentCommandHandler(request, reply, handler, options?)` or
`app.idempotentEventHandler(event, handler, options?)`. Both require a message store with an external-call port.
Command guards and event `processor` and `replay` options work as they do for ordinary handlers.

The default key comes from the `idempotency-key` header. Use `options.key(payload, context)` to derive a key,
especially for events. Missing or blank keys fail before the handler runs. A key identifies one call across all
handlers sharing the store, so distinct calls need distinct keys.

A repeated call replays a recorded success without running the handler, rethrows a stored failure, or reports an
unknown outcome. A live lease makes the call retryable. After expiry, the adapter records an unknown outcome unless
`externalIdempotent: true` allows a new owner to try again using the same key. Set that option only when the partner
deduplicates by that key. Use `retryable(cause?)` to release the record for another attempt and `unknownOutcome(cause?)`
when the partner may already have acted.

The adapter records the outcome independently of the event handler's transaction. The external-call lease bounds
the wait for acquisition and settlement; a timed-out acquisition is retryable and does not run the handler. A store
operation already issued can still finish after a timeout. If a completed effect cannot be recorded, the adapter
reports an unknown outcome with a separate five-second best-effort write, or reports a retryable failure if the
partner deduplicates.

## Webhook ingress

In your HTTP endpoint, call `verifyWebhook(secret, previousSecret, headers, rawBody)` before parsing the body.
It accepts a matching `X-Snodra-Webhook-Secret` or an `X-Snodra-Signature` containing the HMAC-SHA256 hex digest of
the raw body, optionally prefixed with `sha256=`. The optional previous secret supports rotation.

After verification and translation, call `app.acceptExternal(source, deliveryId, event, { headers, signal })`
on a started app with a message store. Use a stable partner delivery ID and build the event with its message
definition. Ingress waits for local processors and sagas without publishing to the event store. Extra headers
can route a saga; caller identity is not forwarded.
Call `acceptExternal` from the external delivery boundary, such as a webhook endpoint. A saga handler cannot use
it to start a delivery outside its transaction.

Both `'accepted'` and `'duplicate'` let the sender stop retrying. Events with no interested processor or saga,
or whose version is skipped by all interested processors and sagas, are accepted without reserving the delivery
ID. If dispatch rejects, the sender can retry. The processor and saga markers protect effects that already committed.

An ingress handler cannot start another delivery of the same key or stop its own app. On cancellation, ingress
stops waiting for the handler. Tracked operations on the handler's transaction settle before that transaction
rolls back, and transactions the handler began itself start rolling back at once. Work on other sessions is
awaited after the delivery's transactions end, before `acceptExternal` settles and before shutdown closes the
store. A queued SQL connection checkout is dropped without running its statement. Once a SQL transaction starts
to commit or roll back, its session refuses new statements. Completed idempotent effects are still recorded
within their own bound.

Direct database-driver calls and uninstrumented custom stores are outside this tracking. A lock held outside the
app, or a database that stops responding, can still extend shutdown.

## Partner sources

A partner that publishes to a stream of its own is read through a partner source. Register it before `start()` with
`app.externalSource(name, provider, translate)`. `name` is the source's stable logical name: it prefixes the
dedupe ids and names the default consumer group. A blank name, surrounding spaces, the reserved names `processor`,
`saga`, `ingress` and `failed`, a name whose first `:`-separated part is one of them (`failed:x`, stricter than the
other libraries; `SPEC-GAPS.md` SG-41), a name registered twice, and a provider whose own `name` differs are refused
with `ConfigurationError`. `acceptExternal` refuses such a source the same way, with `InvalidRequestError`.

```ts
import { kafkaExternalSource } from 'snodra-messaging-kafka';

app.externalSource(
  'partner',
  kafkaExternalSource('partner', 'orders-service', { topic: 'partner.orders' }),
  (record) => ({ event: OrderPlaced(JSON.parse(new TextDecoder().decode(record.payload))) }),
);
```

The translator gets each record's key, headers, raw payload, segment and position, and returns one of the service's
events, optionally with the partner's own id as `dedupeKey`, or `undefined` to ignore the record. The dedupe id is
`<name>:<dedupeKey>`, or `<name>:<segment>:<position>` without one. Each event is dispatched locally the way
`acceptExternal` dispatches it: the ordinary handlers of every processor, then the sagas, never the event store.

One reader per source runs from `start()` to `stop()`, whatever `SNODRA_CONSUMER_ENABLED` says. A translator or
handler error retries the record up to `SNODRA_CONSUMER_MAX_ATTEMPTS` times, one second apart, then logs it and skips
it. An `InvalidRequestError` or `MessageStoreInvalidMessageError` skips it at once. An event whose version no
interested handler or saga consumes is acknowledged without running anything. A record is never dead-lettered. A
failed subscription is closed and joined again after a backoff. A reader stopped by any other error stays stopped
and is listed by `app.stoppedSources()`. On stop, the app ends the readers, settles their in-flight dispatch, then
closes the subscriptions and providers.

The Kafka add-on's `kafkaExternalSource(name, service, { topic, groupId?, bootstrapServers?, startAt?, options? })`
reads in group `<service>.external.<name>` by default, with the partition as segment and the offset as position. It
commits an offset only after the core applied, ignored or gave up the record, and never creates the topic. `options`
are librdkafka's client options for a partner cluster that needs TLS or SASL (`security.protocol`, `sasl.*`, `ssl.*`),
the source's own; `kafka({ options })` takes the same for the event store
([Kafka event store](/docs/add-ons/kafka-event-store/) lists the keys the add-on refuses). The RabbitMQ add-on ships no
partner source; neither does any reference library.

## Stores

`new App(settings, { eventStore, store })` takes the two stores a service's events go through. Both ports are declared
in full, so a third-party add-on compiles once against the level-2 and level-3 surface, and the library ships an in-memory
implementation of each for tests and local runs.

### The event store

`EventStore` (`snodra-messaging`'s `eventstore.ts`) is the event log: `name`, `capabilities` (`replay`, `lag`,
`native-dead-letter`, `browse`), `publish(event)`, `subscribe(spec)` and `compare(a, b)`. A subscription hands out
`Assigned`, `Revoked` and `Delivery` events through `next()`, and offers `ack`, `redeliver`, `pause`, `resume`,
`segments` and `close`. `admin(spec)` is the reset side: the subscription's `EventStoreAdmin`, whose `members()` lists
the group's members, `plan(target)` the ranges to apply and `apply(ranges)` the write, and a store without `replay`
throws `EventStoreUnsupportedError('replay')` there, so a store declares no capability it does not honour. A publish
the store will never take is `EventStoreRejectedError` (the relay gives it up at once), any other failure is
`EventStoreFailedError`, and a subscription or position the store cannot read is `EventStoreInvalidError`.

`MemoryEventStore` runs the whole contract in one process: one log per source in a fixed number of segments (four by
default, `new MemoryEventStore({ segments })`), a key placed on one segment so its events keep their order, positions
as the decimal indexes of a segment, one subscription per name shared by every `subscribe` of that name in the process
(competing instances), and both `lag` and `replay`. It is not durable — it warns once at construction — and is for
tests and local runs.

### The message store

`MessageStore` (`store.ts`) is the service's own database: `name`, `transaction(body)` (a nested call joins the bound
transaction; `begin`/`commit`/`rollback`/`plain` are the manual forms, and `Tx.inner` is the add-on's own session type),
and the ports `outbox`, `processed`, `deadLetters`, `control`, `external` and `sagas`. The last two belong to level 4
(since 0.4.0); a store without them throws `MessageStoreUnsupportedError`. A store may also implement `StoreLifecycle` (`useClock`,
`initSchema`, `checkSchema`, `background`), which `start()` calls around its life; `SNODRA_STORE_INIT_SCHEMA` decides
whether the schema is applied or only checked.

`MemoryStore` implements the level-2 to level-4 contract with real transactions: what a transaction writes is visible
to others only when it commits and is gone after a rollback, a second live transaction writing one record is a
`MessageStoreConflictError` at once, a commit is refused when a record it wrote changed meanwhile, and the outbox is
claimed under a lease with the relay woken after every committed append. One marker per id, the dead letters and the
processors' control state, the payload check, and `new MemoryStore({ clock })` for a clock of your own. It is not
durable.

`MemoryStore` also implements `external` and `sagas` and passes all 28 message-store conformance checks.
External-call writes, relay operations such as claiming a lease, and scheduler claims commit independently of the
caller’s transaction. Saga state, dispatch recording and `markDispatched`, deadline scheduling and completion,
failure records, and saga markers can join it.

### The add-ons

The four add-ons implement the ports against real infrastructure, and each ships its own README:

| Store | Package | Kinds |
|---|---|---|
| Kafka | `snodra-messaging-kafka` | event store |
| RabbitMQ Streams | `snodra-messaging-rabbitmq` | event store |
| SQL (PostgreSQL, MySQL) | `snodra-messaging-sql` | message store |
| MongoDB | `snodra-messaging-mongo` | message store |

All four are packages of this library's workspace, and all four are on npm at `0.4.0`. Their settings, guarantees and
tested platforms are on the [add-ons pages](/docs/add-ons/).

### The conformance kits

`snodra-messaging/testing` exports the two kits an add-on runs to prove its port, with the specification's check ids:
`runEventStoreConformance(kit)` with `EVENT_STORE_CHECKS` (the nine event-store ids) and
`runStoreConformance(open)` with `MESSAGE_STORE_CHECKS` (the nine message-store ids). Each also takes `{ level: 3 }`,
which adds the event store's level-3 capability checks (`EVENT_STORE_L3_CHECKS`, the six possible ids of which a run
picks the ones its declarations call for) and the message store's eight processor-control ones
(`MESSAGE_STORE_L3_CHECKS`, seventeen ids in all); the message store's kit also takes `{ level: 4 }`, which adds the
eleven external-call and saga checks (`MESSAGE_STORE_L4_CHECKS`, 28 ids in all). Each runs its checks in order and stops at the first failure,
naming the check and the store. A kit imports Node's standard library and the core only, so an add-on depends on the
core and never the reverse. [Testing](/docs/messaging/typescript/testing/#proving-an-add-on) shows the two calls.

## Errors

Every error the library raises has a stable `code`; match the code, not the message text.

| Class | `code` | Raised when |
|---|---|---|
| `NoHandlerError` | `NO_HANDLER` | no connected instance serves the type |
| `MessageTimeoutError` | `TIMEOUT` | no reply arrived within the timeout |
| `HandlerDisconnectedError` | `HANDLER_DISCONNECTED` | the instance handling it went away |
| `RemoteHandlerError` | `HANDLER_ERROR` | a handler failed; `details` is its JSON when it gave any |
| `UnauthenticatedError` | `UNAUTHENTICATED` | a verified caller was required and the request carried none |
| `InvalidRequestError` | `INVALID_REQUEST` | a value or payload does not match its shape; `path` names the field |
| `ReservedHeaderError` | `INVALID_REQUEST` | a caller set a header the library sets itself |
| `PermissionDeniedError` | `PERMISSION_DENIED` | a guard refused the caller |
| `HandlerBusyError` | `RESOURCE_EXHAUSTED` | the target instance cannot take the request now |
| `CancelledError` | `CANCELLED` | the hub ended the request, or the caller aborted after the write |
| `LostPartsError` | `LOST_PARTS` | a gap in a stream's or subscription's parts, or a short end |
| `NeverSentError` | `NEVER_SENT` | the request was not written, so sending it again is safe |
| `OutcomeUnknownError` | `OUTCOME_UNKNOWN` | it was written, but no answer came |
| `Rejected` | `REJECTED` | a hub refused the `Register` |
| `ContractRejected` | `CONTRACT_REJECTED` | the hub refused it because a contract is live with another schema |
| `RegistrationClosedError` | `REGISTRATION_CLOSED` | a handler registered after `start()`, or a call made when the app cannot take it |
| `InvalidContractError` | `INVALID_CONTRACT` | a contract cannot be declared |
| `ConfigurationError` | `CONFIGURATION` | a bad setting, or a call option out of range |
| `HandlerError` | `HANDLER_ERROR`, `UNAUTHENTICATED`, `PERMISSION_DENIED` or `INVALID_REQUEST` | a handler throws it, to answer that code |

`SnodraError` is the base of all of them and carries `code` and, where the class has them, `details`.
`ContractRejected` extends `Rejected`, so a caller that catches the base still catches it. The `StableCode` union
also names `CONNECTION_FAILED`; no call reports it today.

```ts
try {
  await app.send(PlaceOrder({ orderId: 'o-1', quantity: 2, placedAt: new Date() }), OrderReceipt);
} catch (error) {
  if (error instanceof NoHandlerError) {
    console.error('no instance serves', error.type);
  } else if (error instanceof RemoteHandlerError) {
    console.error('the handler answered', error.code, error.details);
  } else if (error instanceof NeverSentError) {
    console.error('nothing was written: safe to send again');
  }
}
```

## Identity

The hub forwards the caller's `authorization` header (`Bearer <JWT>`) untouched. A request sent while a request is
handled carries the same header on when `forwardJwt` (`SNODRA_FORWARD_JWT`, true by default) is on; the handler sees
the token in `ctx.headers.authorization`.

With `jwksUrl` and `issuer` (`SNODRA_JWKS_URL`, `SNODRA_ISSUER`) every forwarded token is verified against the
issuer's signing keys — RS256, the `iss` claim and the expiry, key selection by `kid`, a 60 s clock skew, a cached
JWKS refetched for an unknown `kid` at most once a minute — and `ctx.caller` carries the token's `sub`, its
roles (from `SNODRA_SECURITY_ROLES_CLAIM`, `roles` by default, a dotted path or `scope`) and its claims only after
the signature held. A token that fails is `UNAUTHENTICATED` before the handler is looked up, also for an unserved
type and also when the keys cannot be fetched.

Without a JWKS no token is an identity: `ctx.caller` stays `undefined`, while a header that is not `Bearer <token>`
or a token that is not a signed JWS is still answered `UNAUTHENTICATED`. A guard in such a service fails `start()`.

`app.authStatus()` reports how the instance authenticates and the health of its credential, never a token, a secret
or a key:

```ts
const status = app.authStatus();
status.kind;                     // 'none' | 'token' | 'jwt' | 'certificate'
status.tokenExpiresAt;           // epoch milliseconds for an OAuth2 access token
status.lastTokenError;           // why the latest fetch failed, if it did
status.tokenFetches;             // fetches that ended, with a token or a failure
status.credentialsRefreshesSent; // ClientMessage.credentials written to a hub
status.certificateFingerprint;   // first 8 hex characters of the certificate's SHA-256
status.certificateNotAfter;      // the client certificate's end, epoch milliseconds
status.certificateRotations;     // renewed pairs presented since the app was built
```

## Lifecycle

Build the app with `new App(settingsFromEnv())`, register its handlers, then:

```ts
await app.start();   // opens the streams and registers; returns at once
await app.ready();   // resolves once a hub acknowledged the registration
// ...
await app.stop();    // the empty Register and its ack, the handler drain, the half-close
```

Inside another program's lifecycle, `await app.run()` starts, serves until `SIGTERM`/`SIGINT` or another `stop()`,
then stops.

`start()` and `stop()` are idempotent: a second call returns the same promise. `start()` after `stop()` rejects with
`RegistrationClosedError`. `stop()` follows the protocol's shutdown order: the empty `Register` and its
acknowledgement (at most 1 s), then every served subscription ends with a `ReplyEnd` and the handlers in flight finish
with their replies still going out (at most 5 s), then whatever is still running is aborted through its `signal`, then
the heartbeat stops and the stream half-closes (at most 2 s more), and only then do calls still waiting for an answer
fail with `OUTCOME_UNKNOWN`. A handler that finishes during `stop()` still gets its reply.

`ready(timeoutMs?)` resolves once a hub acknowledged the registration. It rejects at once on a refusal, as
`Rejected` or `ContractRejected`, while the connection keeps retrying it; it rejects with `NeverSentError` after
`timeoutMs` without an acknowledgement; and it refuses with `RegistrationClosedError` before `start()`, after
`stop()`, and when the app has no hub. Call it after `start()`.

Three reads describe the connection:

```ts
app.hubIds();              // RegisterAck.hub_id of every hub that acknowledged the registration now
app.rejection();           // the latest registration refusal, or undefined
app.subscriptionsServed;   // the subscriptions this instance serves now
```

`hubIds()` is in target order without repeats, an empty acknowledged id reading as the configured `host:port`; a hub
still connecting, refused or parked is not listed. `rejection()` keeps the latest refusal even after a later
acceptance, and `ready()` reports it while it waits.

## Several hubs

`SNODRA_SERVER_ADDRESS` takes a comma-separated list of `host:port` targets (a `static://` prefix optional), or one
`dns:///name:port` that is resolved again every 30 s. A `dns:///` target is exclusive: it cannot be mixed with fixed
targets.

The app opens one `Hub.Connect` stream per hub, all with the identical `Register` except `Register.initial_permits`,
and knows each hub by its `RegisterAck.hub_id`, or its target as `host:port` for an empty id. A target that answers an
id another target keeps is closed and parked, out of the routing, the permit split and the status, and connected
again as soon as no kept target owns that id.

Routing follows the protocol's "Several hubs": an unkeyed request goes round-robin over the acknowledged hubs, a
reconnecting hub skipped, and a request with a `routingKey` goes to the live hub with the highest
`fmix64(fnv1a64(hub_id ++ 0x00 ++ key))`, compared as an unsigned 64-bit number, equal scores to the smaller hub id
as bytes. The function is part of the protocol, so a key keeps one hub whichever instance sends the request.

Flow control is split: N counts the hubs that are live or still on their first connect attempt, and every stream
offers `ceil(maxConcurrentHandlers / N)`. When N shrinks every live stream is topped up to the new share with one
`Permits{count, grant}`; nothing is ever revoked, and the local bound stays `maxConcurrentHandlers`. Every live stream
gets an `InstanceStatus` with the acknowledged hub ids and the handlers in flight every `statusIntervalMs`, and at
once whenever the set of live hubs changes.

A unary request that was never written — the write threw because the stream had closed — moves to the next hub with
the same id and its full timeout, at most 8 moves. A hub that answers `NO_HANDLER` was never delivered, so the other
live hubs get the request in turn, each at most once, and when every live hub declined the last `NO_HANDLER` is the
answer. The candidates are the hubs that were live when the call started; a hub that joins later is not added
(`SPEC-GAPS.md`, SG-16). A request already written — a unary call, a gather, a stream or a subscription — stays on its
hub: a lost stream fails it as `OUTCOME_UNKNOWN` (`LOST_PARTS` for a gap), and no new hop starts after the call's
deadline. A single-hub address keeps the one-stream routing: no split, no top-up and no move.

## Telemetry

`new App(settings, { telemetry })` takes a `Telemetry`; without one the app reports nothing (`NoTelemetry`). An
implementation must return quickly and never throw.

| Method | Reported |
|---|---|
| `requestDone(kind, type, outcome, seconds)` | one call through the hubs, from the call to its result, every hop, retry and wait for a live hub included |
| `tokenFetched(result)` | one access token fetch: `ok`, `http_error`, `oauth_error`, `io_error` or `bad_response` |
| `certificateRotated()` | a renewed client certificate presented after another one |
| `credentialsRefreshSent()` | a `ClientMessage.credentials` written to a hub |
| `outboxPublished(outcome)` | one relay send attempt of one outbox entry: `ok` or `failed` |
| `eventConsumed(processor, type, outcome)` | one consumed record, once: `handled`, `duplicate`, `skipped`, `failed` or `parked` |
| `eventHandled(processor, type, seconds)` | one stage-1 attempt of one record, a decode that fails included |
| `countsOutbox` | whether the relay counts the outbox for the two gauges (read once, when the relay starts) |
| `observeGauges(read)` | called once by `start()`; `read()` returns `{ handlersInFlight, connectedHubs, outboxCounted, outboxPending, outboxOldestAgeSeconds, processors }` from memory at each collection |
| `handle(handling, run)` | runs a served request's handler with the request's span active |
| `inject(headers)` | puts the trace context of the current span on a request about to be sent |

`requestDone`'s `outcome` is `ok`, `no_handler`, `timeout`, `handler_disconnected`, `resource_exhausted`,
`handler_error`, `denied`, `invalid_request`, `cancelled`, `unavailable` or `error`. A call that cannot reach a hub is
reported too: `no_handler` for a hubless app, `unavailable` for a stopped or not-started one and for a wait that ran
out. A call answered in-process, a call whose options refuse, and a call its caller cancels report nothing.
`eventConsumed` reports a record under its type when the processor handles it, else `other`; `eventHandled` gets one
sample per stage-1 attempt, whether the handlers ran, failed or found the marker, and one for a record whose payload
its handler's message cannot hold (the decode attempt that fails, which is not retried). `observeGauges`'
`processors` holds one entry per started processor — its state, its assigned segments' lag and its sampled letters.
`handle` gets the type, the kind and the request's valid `traceparent`/`tracestate`; `inject` may set only a valid W3C
`traceparent` and its `tracestate`, and the library takes back only those.

`NoTelemetry` implements every method as a no-op; subclass it to override only the methods a service needs. The
OpenTelemetry implementation is the separate package `snodra-messaging-observability`:

```ts
const traced = new App(settingsFromEnv(), { telemetry: observability() });
```

`observability()` reads the global meter and tracer providers and the globally installed propagator, and writes the W3C
trace context itself when none is installed; pass `meterProvider`, `tracerProvider` or `propagator` to choose them. It
records twenty-three instruments on the meter scope `snodra` (the nine level-4 ones since 0.4.0, below) and a server span per handled
request, named after the message type and parented from its valid `traceparent`. The SDK, its exporters and its
`AsyncLocalStorageContextManager` are the application's to install before the app is built: the API's own context
manager is a no-op, so without it a handler's span is not current across its `await`s.

| Instrument | Type | Attributes |
|---|---|---|
| `snodra.hub.client.request.duration` | histogram, s | `kind`, `type`, `outcome` |
| `snodra.hub.client.handlers.in.flight` | gauge | — |
| `snodra.hub.client.connected.hubs` | gauge | — |
| `snodra.hub.client.token.fetches` | counter | `result` |
| `snodra.hub.client.certificate.rotations` | counter | — |
| `snodra.hub.client.credentials.refreshes.sent` | counter | — |
| `snodra.outbox.published` | counter | `outcome` |
| `snodra.events.consumed` | counter | `processor`, `type`, `outcome` |
| `snodra.event.handler.duration` | histogram, s | `processor`, `type` |
| `snodra.outbox.pending` | gauge | — |
| `snodra.outbox.oldest.age` | gauge, s | — |
| `snodra.processor.state` | gauge | `processor`, `state` |
| `snodra.processor.lag` | gauge | `processor`, `segment` |
| `snodra.dead.letters` | gauge | `processor` |

Every hub-client counter series exists at 0 from the start. The outbox counter and its two gauges exist from the
relay's first count, and both send outcomes are there at 0 then: a service that never counted its outbox has no
series, so an uncounted outbox never reads as an empty one. The consumed counter and the handler duration appear with
the first consumed record. The three processor instruments appear with the first started processor: its state, its
assigned segments' lag (unknown reads as -1) and its sampled letters (0 outside the `collection` mode).
Custom telemetry can opt in to saga counts with `countsSagas: true` before startup. The core samples
`sagasActive` and `sagaDispatchPending` at startup and then every 15 seconds, and `deadlinesDue` reuses the
scheduler's counts. `sagasSampled` indicates whether a live-and-pending sample has succeeded. Collecting the gauges
does not query the store.

Since 0.4.0 the OpenTelemetry add-on exports the level-4 instruments, with the same names and attributes as the other
libraries:

| Instrument | Kind | Attributes |
|---|---|---|
| `snodra.sagas.started`, `snodra.sagas.ended` | counter | `type` |
| `snodra.saga.events` | counter | `type`, `outcome` |
| `snodra.saga.command.failures` | counter | `type`, `reason` |
| `snodra.deadlines.fired` | counter | `name` |
| `snodra.external.calls` | counter | `handler` (the handled message type), `outcome` |
| `snodra.sagas.active` | gauge | `type` |
| `snodra.saga.dispatch.pending` | gauge | none |
| `snodra.deadlines.due` | gauge | `name` |

The add-on sets `countsSagas`, so the three gauges appear after the app's first successful saga sample, never before.
After shutdown the add-on observes no outbox or saga series; a cumulative metric reader may keep exporting the last
observed value, so a dashboard should rely on the service's liveness, not on the gauge alone.
The Kotlin and Python libraries name the `handler` of `snodra.external.calls` after the handler function, not the
message type, so a dashboard that filters on it sees different values per language.

The interface's method names, the outcome and result values and the instrument names are not in the library-author
specification yet (`SPEC-GAPS.md`, SG-17).

## Limits

- **Level 4 is claimed as of 0.4.0 through its kits and tests, not the runner.** The in-memory, SQL and MongoDB
  message stores pass the 28 level-4 kit checks, the level-4 cross-language `stores` interop profile passes with Go,
  Python and TypeScript (39 scenarios), and the ten level-4 rules the runner does not check yet rest on the library's
  own tests. Since 0.4.0 a MongoDB transaction's body runs once: a transient error surfaces as
  `MessageStoreConflictError` ([MongoDB message store](/docs/add-ons/mongodb-message-store/)).
- **Level 3 is claimed (since 0.3.1).** The add-ons' level-3 kit runs and the level-3
  cross-language `stores` interop profile prove it; the level-3 rules the runner does not check yet rest on the
  library's own tests.
- **Level 2 is claimed through its kits and tests, not the runner.** The conformance runner checks level 1 only; the
  four level-2 rules it does not check yet (`L2-HEADERS`, `L2-OUTBOX`, `L2-CONSUME`, `L2-NO-ADD-ON`) rest on the
  library's own tests, and the two kit checks are proved by the add-ons.
- **The add-ons declare no `browse`.** The library has no event browser; the RabbitMQ Streams add-on declares no
  `replay` either, because its client cannot read what a reset needs (`SPEC-GAPS.md`, SG-32).
- **No public in-process hub helper.** The library's own tests use fixtures that are not exported
  ([Testing](/docs/messaging/typescript/testing/)).
- **Retries cover unary calls only.** A gather, a stream and a subscription are bound to the hub they were written to
  (`SPEC-GAPS.md`, SG-18).
- **A subscription's pair document cannot be overridden.** A checked-in schema on its initial or update type is
  refused (`SPEC-GAPS.md`, SG-11).
- **Integers stay in the JavaScript safe range.** A wider integer is refused rather than represented, on the read path
  and in an outbox payload (`SPEC-GAPS.md`, SG-1).
- **The handler's return is checked at run time, not by the compiler**, and a stream handler's items are `unknown`;
  build them with their definitions. `app.send`'s request is `unknown` at the type level, so the request/reply pairing
  is not checked.
- **`app.stream` returns `AsyncIterableIterator`**, so `await using` is refused by the compiler even though the object
  implements `Symbol.asyncDispose`; use `break`, `return()` or an abort.
- **A drained `dns:///` address is closed before its in-flight work ends**: calls already written to it fail
  `OUTCOME_UNKNOWN` rather than being awaited (`SPEC-GAPS.md`, SG-15).
- **No `SNODRA_*` variable configures the shutdown.** `stop()` uses the protocol's own bounds.
- **Six packages are published, all at `0.4.0`.** `snodra-messaging`, `snodra-messaging-observability` and the four
  add-ons (`snodra-messaging-kafka`, `snodra-messaging-rabbitmq`, `snodra-messaging-sql`, `snodra-messaging-mongo`)
  are on npm.
