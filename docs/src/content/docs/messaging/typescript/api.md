---
title: "API"
---

The package is `snodra-messaging`, imported by its npm name. Its entry point exports `message`, `t`, `App`,
`settingsFromEnv`, `RetryPolicy`, the buses (`CommandBus`, `QueryBus`, `EventBus`) and `DeadLetterAdmin`, the guards (`authenticated`, `role`, `callerMatches`, `messageMatches`), the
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
  type Notice,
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
    ledgerId: t.int64(),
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
| `t.integer()` | `number` | a JSON integer in the safe range (`±(2^53 - 1)`) |
| `t.int64()` | `bigint` | a signed 64-bit JSON integer, every digit exact |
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
  ledgerId: 9007199254740993n,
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
  than rounded. A field declared with `t.int64()` takes a `bigint` over the full signed 64-bit range
  (`-9223372036854775808n` to `9223372036854775807n`): every digit is kept exactly, a plain number is refused for it,
  and its bytes on the wire and generated schema (`{"type":"integer"}`) are the same as every other library's.
- A nullable field (`t.nullable(X)`) is also optional: it may be omitted as well as set to `null`. An optional field
  (`t.optional(X)`) may be omitted; an optional field given `null` reads as absent and builds as absent (an omitted
  field), unless its inner type is nullable (`t.optional(t.nullable(X))`), in which case `null` stays `null`. An
  optional field without a value is left out when written; an absent nullable field is written as `null`.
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

A definition given a `responseSchema` carries it the same way, as `responseSchema`, `responseSchemaBytes` and
`responseSchemaOverride`; it describes the whole response of a handler whose reply is not a message type of its own —
a reply without content, a reply that carries no definition, or a subscription's initial-and-update pair titled
`<request type>.Response`.

The generated document follows the published rules: the `{"$schema":…,"title":…}` envelope merged with the body,
`required` sorted by code point and omitted when empty, a nullable field also optional and allowed `null` (`anyOf`
with `{type: "null"}`, one null alternative when wrapped in both `optional` and `nullable`), an optional field
keeping the inner `X` schema while staying out of `required` (`t.optional` leaves the field out when absent), a
nested object without `$schema` or `title`, and the field schemas of the specification (timestamp `date-time`, UUID
`uuid`, bytes `contentEncoding: base64`, a set with `uniqueItems`, a map with `additionalProperties`, any-JSON `{}`).
A recursive shape without an override is refused.

A checked-in `schema` (a string, a `Uint8Array` or a file `URL`) replaces generation and is kept byte for byte; the
hub's local limits are checked without reformatting it: UTF-8 without a byte order mark, at most 64 KiB, a JSON
object, at most 100 levels, and no repeated key in an object. `responseSchema` takes the same forms and is kept byte
for byte too. A reply type that carries its own checked-in schema, or a subscription whose initial or update type
does, cannot also give a `responseSchema`: `InvalidContractError` names the conflict.

## Payload codec

A payload on the wire is a plain UTF-8 JSON object. The library reads and writes it through an internal codec and
validates every field against the extended codec rules, so a JavaScript `number` never rounds an integer on the way:

- **Integers.** A field declared with `t.integer()` is read from its exact JSON number token, not from the rounded
  `number` that `JSON.parse` gives. Any number token whose value is an integer in the range `-(2^53 - 1)` to
  `2^53 - 1` is accepted, `1.20e1` and `90071992547409910e-1` included; a fractional value (`1.5`, `1.5e0`), a
  string, boolean, other non-number or a value outside that range is refused (`INVALID_REQUEST`), never rounded. Only
  a value that already is a safe integer is written (`100`, never `1e2` or `100.0`); `-0` reads and writes as `0`.
- **64-bit integers.** A field declared with `t.int64()` is read from its exact token as a `bigint` (integer-valued
  forms included) and written as its exact decimal digits. The program's value must be a `bigint` in the signed 64-bit
  range; a plain number is refused, as is a token outside the range.
- **Numbers.** A `t.number()` field is a finite JSON number on read and write; a value that is not finite is refused
  when building and when encoding, and the bare tokens `NaN`/`Infinity` or the strings `"NaN"`, `"Infinity"` and
  `"-Infinity"` are refused on read.
- **Timestamps.** A `t.timestamp()` field is read as an RFC 3339 string with `Z` or a numeric offset (`+02:00`),
  0 to 9 fraction digits after a dot, and a real calendar and clock value; a date-time without a zone or offset, a
  comma fraction, more than 9 fraction digits, a numeric epoch or an invalid date is refused. Finer fraction digits
  than milliseconds are truncated, never rounded. It is written as UTC with `Z`: no fraction when the second is whole,
  else three fraction digits (`2026-10-28T14:03:22Z`, `2026-10-28T14:03:22.120Z`).
- **Enums.** A `t.enum([...])` value is one of the declared strings exactly, case included; a number is refused.
- **Sets.** A `t.set(item)` is a JSON array, unique after each item is converted to its native value (`1` and `1.0`
  collide; two equal objects collide), written in the set's iteration order; a repeat is refused.
- **Bytes.** A `t.bytes()` field is standard base64 with its padding (`AQIDBA==`), with no white space and no URL-safe
  alphabet; a JSON array of numbers, missing padding or another spelling is refused.
- **Optional and nullable fields.** An optional field (`t.optional(X)`) that is absent or `null` reads as absent; an
  optional field without a value is left out when written and its schema keeps `X` (not required). A nullable field
  (`t.nullable(X)`) is also optional in the schema (`anyOf [X, {"type": "null"}]`, not required): absent or `null`
  is written as `null`. `t.optional(t.nullable(X))` leaves an absent field out and writes `null` when present as
  `null`. A required field given `null` is refused unless it is nullable. Unknown fields are ignored on read.
- **The payload.** Malformed UTF-8, malformed JSON, a root that is not an object, and an encoding input that is not a
  plain object are refused. A leading UTF-8 byte order mark is stripped, and a repeated key keeps its last value, as
  `JSON.parse` does.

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
type's version. A checked-in schema on the reply type, or on a subscription's initial or update type, is refused; the
whole pair document is overridden on the request definition with `responseSchema`, kept byte for byte, and sets
`schemaOverride`.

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

`commandHandler`, `queryHandler`, `streamingQueryHandler` and `subscriptionQueryHandler` register one type each. Registration is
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
it, while a mode value hub.proto does not define is served as unary.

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

`app.commands.send(...)` sends a command and `app.queries.send(...)` a point query; both resolve with the decoded reply. The request's
wire type and shape are the definition that built the value, so pass `PlaceOrder({...})`, not a hand-built object.

```ts
const receipt = await app.commands.send(PlaceOrder({ orderId: 'o-1', quantity: 2, placedAt: new Date() }), OrderReceipt, {
  routingKey: 'o-1',
  timeoutMs: 3000,
  headers: { 'tenant-id': 'acme' },
  retry: new RetryPolicy({ maxAttempts: 3, initialBackoffMs: 100 }),
});
```

| Option | Meaning |
|---|---|
| `routingKey` | requests of one type with the same key reach the same instance |
| `priority` | `Request.priority` (a 32-bit integer): higher first when the hub queues requests for a busy handler; absent uses `AppSettings.priorities` for the type, else 0 |
| `timeoutMs` | this call's timeout, an integer from 0 to 4294967295; `0` or absent uses the app's setting, and with none the hub applies its per-type override or its default |
| `signal` | an `AbortSignal`; after the request was written, aborting sends the hub a `Cancel` |
| `headers` | extra headers the handler sees; a name the library sets itself is refused with `ReservedHeaderError` before anything is sent |
| `initialCredit` | the credit window of a stream or subscription, 64 when absent; a gather, a command and a point query ignore it |
| `maxResults` | ends a gather after that many successful parts, a stream after that many items, a subscription after that many updates; `0` or absent means no limit |
| `retry` | this call's policy (a `RetryPolicy` or its options), or `false` for no retry whatever the app's policy |

The reserved header names are `authorization`, `traceparent`, `tracestate`, `correlationId`, `correlation-id`,
`snodra-schema-version` and `snodra-response-schema-version`, in any letter case.

Every call is also guarded locally: the hub's own bound for the request plus 1 s, whether or not the call chose a
timeout. The bound is the hub's per-type override, else the maximum its acknowledgement names, else 60 s. A call that
never reached the wire — the wait for an acknowledged stream (5 s, or the call's own timeout when shorter) ran out, or
the caller aborted before the write — fails `NEVER_SENT`, so sending it again is safe. A request that was written but
whose answer never arrived fails `OUTCOME_UNKNOWN`.

A request sent inside a handler carries the handled request's correlation id, its valid `traceparent` and
`tracestate`, and, with `SNODRA_SECURITY_FORWARD_JWT` on, its `authorization` header. A valid `traceparent` is a W3C one of
version `00` in lower-case hex whose trace id and parent id are not all zeros; an invalid one is dropped, never passed
on. A request sent outside any handling carries neither.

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
no timeout of the library's own and no retry. A point query of a type served by a streaming or subscription handler
is `INVALID_REQUEST`, as it is through a hub. The caller of a local call made inside a handler is the handled
request's caller, so its guards see the same identity the hub path would give them. The app must be started: a local
call before `start()` throws `RegistrationClosedError`.

### A service without a hub

A type this instance does not serve fails `NO_HANDLER`; `gather`, `stream` and `subscribe` fail `NEVER_SENT`, because
no hub can take them. `ready()` waits to its timeout and resolves `false`: nothing can acknowledge a registration.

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

Every attempt is a new request with a fresh id, and all attempts share one budget. The budget is the caller's
timeout, else the library's configured default, else the hub's per-type override or its default request timeout,
else 5 s. The wait before attempt *n* is `initialBackoffMs × multiplier^(n-2)`, jittered by ±20 %, at the cap
downward only (80–100 %), and a retry starts only with at least `max(initialBackoffMs, 250 ms)` of the budget left
after its wait; otherwise the last error is the answer. Unary calls and subscriptions send the remaining budget as
`Request.timeout_ms` (never 0); a streaming query sends the caller's chosen idle timeout whole on every attempt,
since that timeout is an idle bound rather than a deadline, while the budget bounds only the wait for a hub and the
retries.

The policy covers every call: commands, point queries, scatter-gather (retried whole, as a new gather with a fresh
id, keeping no parts of the failed attempt), `scatterGatherStream` and `queries.stream` until the first part reaches
the caller, and `queries.subscribe` until its initial result arrives. After a gather stream has emitted a part, or a
stream or subscription has delivered its first part or initial result, nothing is retried and a failure ends it. The
outcome the call reports is the one of its last attempt, with every attempt in its duration.

## The four query modes

| Mode | Asking | Serving | Answer |
|---|---|---|---|
| point | `queries.send` | `queryHandler` | one result from one instance |
| scatter-gather | `queries.scatterGather`, `queries.scatterGatherStream` | `queryHandler` with `{ shared: true }` | the answers of every instance of every owner |
| streaming | `queries.stream` | `streamingQueryHandler` | many items, under the caller's credit |
| subscription | `queries.subscribe` | `subscriptionQueryHandler` | an initial result, then updates until it is closed |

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
const gathered = await app.queries.scatterGather(Inventory({ item: 'sku-1' }), InventoryLevel, { timeoutMs: 2000 });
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

`app.queries.scatterGatherStream(...)` reads the same gather as the parts arrive: an async iterable of each target's
answer, nothing sent until the first `next()`, a failure of the whole gather raised after the parts that came before
it, and leaving the loop early drops the later parts without sending a `Cancel`.

```ts
for await (const part of app.queries.scatterGatherStream(Inventory({ item: 'sku-1' }), InventoryLevel)) {
  console.log(part.service, part.value?.level, part.error?.message);
}
```

### Streaming

```ts
const lines = app.queries.stream(ListOrders({ customerId: 'c-1' }), OrderLine, { initialCredit: 16, maxResults: 100 });
for await (const line of lines) {
  console.log(line.orderId, line.total);
}
```

`app.queries.stream` sends `RequestMode.STREAMING` on the first `next()`, numbers the parts from 1, and yields the decoded
items under the credit it grants: `initialCredit` (64 when absent) before the first `Flow`, then half the window
after that many parts were consumed. The retry policy applies until the first part arrives; each attempt sends the
chosen idle timeout whole. A `break`, `return()`, an abort or a lost reader sends the hub a `Cancel`; a `return()`
before the first part also aborts the pending opening attempt. The local guard waits the hub's bound plus 1 s
between parts, and twice the hub's bound plus that margin for the first, then answers `TIMEOUT` and cancels. A gap
in the parts' numbers is `InvalidRequestError` (`INVALID_REQUEST`); a clean `ReplyEnd` that counts more parts than
arrived is `INVALID_REQUEST` too, but writes no `Cancel`, because the hub already ended the stream. A `ReplyEnd` with
an error answers its code; a lost hub stream is `OUTCOME_UNKNOWN`.

### Subscription

```ts
const subscription = await app.queries.subscribe(WatchOrder({ orderId: 'o-1' }), OrderStatus, OrderStatus);
console.log('initial:', subscription.initial.status);
for await (const update of subscription) {
  console.log('update:', update.status);
}
```

`app.queries.subscribe` sends `RequestMode.SUBSCRIPTION` and waits for the initial result (`ReplyPart.seq` 1) before it
returns `{ initial, ... }`; the updates follow as an async iterator. A quiet subscription has no idle timeout. The
initial part takes one credit, and the library refills half the window as the caller consumes, the initial part
included. Breaking out, `sub.cancel()`, `return()` or an abort cancels the subscription at the hub. The retry policy
applies until the initial result arrives, each attempt sending the remaining budget. A gap in the parts is
`INVALID_REQUEST`, and an end before the initial result is `INVALID_REQUEST` too; a lost hub stream is
`OUTCOME_UNKNOWN`.

### Serving a stream or a subscription

`streamingQueryHandler(request, item, handler)` runs an async generator: each yielded item is one `ReplyPart` numbered 1, 2,
3, …, written only under the caller's credit, and one `ReplyEnd` follows.

```ts
const orders = new Map<string, number>(); // order id to total, for the example

app.streamingQueryHandler(ListOrders, OrderLine, async function* (query, ctx) {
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

`subscriptionQueryHandler(request, { initial, update }, handler)` answers the initial request `<id>#0` like a query and
returns an `Updates` handle:

```ts
const watches = app.subscriptionQueryHandler(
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
`RESOURCE_EXHAUSTED`. `shutdown()` ends every served subscription with a `ReplyEnd` before it half-closes.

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
}, { processingGroup: 'projections' });

// Appends the event to the outbox in the transaction bound to the current context.
await app.events.publish(OrderPlaced({ orderId: 'o-1', total: 2500 }), { key: 'o-1' });
```

### Registering an event handler

`app.eventHandler(definition, handler, options?)` registers the handler of one event type. `options.processingGroup` names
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
type is refused, naming both.

### Publishing

`app.events.publish(value, { key, signal })` builds the event from the definition that built `value` and appends it to the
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
integer outside the signed 64-bit range is refused with `MessageStoreInvalidMessageError` (`checkOutboxPayload` is the
same check, exported). A 64-bit field's `bigint` is written as the exact integer digits.

### The outbox relay

Every instance runs a relay unless `SNODRA_OUTBOX_ENABLED` is false. It claims pending entries under a lease in
`(createdAt, seq)` order, publishes them to the event store, and marks each sent or failed; a store that wakes the
relay when an append commits (`MemoryStore` and the SQL and MongoDB add-ons do) is published at once, and the others at
`SNODRA_OUTBOX_POLL_INTERVAL_MS`; the MongoDB wake is in-process, so an append another instance committed waits for
the poll. One send may take at most 45 s; an entry the store rejects (`EventStoreRejectedError`, or
`EventStoreInvalidError`) is given up at once, and any other failure is one attempt, retried at the next claim up to
`SNODRA_OUTBOX_MAX_ATTEMPTS`. The lease must be longer than one send, or `new App`
refuses the settings.

The relay publishes at least once: it publishes, then marks the entry sent, so a crash between the two leaves the entry
pending and another instance publishes it again after the lease, and the consumers skip the duplicate by its marker.
One relay never sends one entry twice while it runs.

### The consumer

Every processor reads its own subscription `<prefix>.<processor>` (`SNODRA_EVENTS_SUBSCRIPTION_PREFIX`, the service
name when absent) unless `SNODRA_EVENTS_CONSUMER_ENABLED` is false. For every record it delivers:

- **Stage 1 in one transaction.** The consumer records the processed-event marker
  `processor:<processor>:<eventId>` and runs the processor's handlers in one transaction, so the marker and the
  handler's writes — an event it publishes included — commit together, and it acknowledges the record only after the
  commit. A crash in between leaves the record to the next subscription of the same name.
- **A duplicate is skipped.** An existing marker means the handlers are not run and the record is acknowledged.
- **Another version is skipped.** A record whose `snodra-schema-version` is not the version this processor consumes is
  counted `skipped`, logged once per type and version, and acknowledged: a newer publisher and an older consumer
  coexist. An absent header reads as version 1.
- **A failing handler is retried.** `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` attempts in all (5), one fixed second apart, then
  the record is parked as a dead letter, or logged and counted `failed` in the `log` mode
  ([Dead letters](#dead-letters)).
- **A record that cannot be read is not retried.** No `type` header, a malformed `snodra-schema-version` or a payload
  that is not a JSON object goes to the dead-letter sink as an `INVALID` letter (no attempts; it never blocks its
  key), and a JSON object whose value the handler's message cannot hold (a shape mismatch, an integer above
  `2^53 - 1`) as a `HANDLER_FAILED` letter with one attempt; either is acknowledged once the sink took it, and no retry
  can change it. In the `log` mode such a record is logged, counted `failed` and acknowledged.
  The decode attempt is timed once, so the handler-duration histogram sees it.
- **A failing subscription is joined again.** A subscription whose read fails is closed and joined again on 1 s
  doubling to 30 s, starting over after a record or 30 s of life.

A processor handles one record at a time. Its handlers receive the decoded event and a `HandlerContext` filled from
the record. `shutdown()` drains the record in hand (at most 5 s) before it closes the subscriptions, so a record is never
abandoned mid-handling; one that is left unacknowledged comes again to the next subscription of the name.

### Dead letters

A record the processor cannot handle goes where `SNODRA_EVENTS_DEAD_LETTER_MODE` says: `collection` parks it in the
message store's dead letters (the default), `event-store` publishes it to the event store's dead-letter destination
(the store declares `native-dead-letter`), and `log` logs it, counts it `failed` and acknowledges it. A letter is
sequenced per `(processor, key)`, so one key's records stay in order, and a letter parked in `collection` is kept for
`SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` (30 days). A record found in the destination already, or parked already, is a
duplicate and is acknowledged; the hub's dead-letter controls — list, retry, retry all and discard — are served by the
processor control plane ([Processor control](#processor-control)).

From the service's own code, `app.deadLetters` administers the same letters once the app is started:
`list(processor?, limit?)`, `get(id)`, `count(processor?)`, `retry(id)`, `retryAll(processor)` and `discard(id)`.
`retry` returns `{ result, detail }` with `result` one of `Retried`, `Duplicate`, `Failed`, `Blocked`, `Skipped`,
`NotRetriable` or `NotFound`; `retryAll` counts `retried`, `failed`, `blocked` and `skipped`. A retry runs the
processor's handlers in the transaction that deletes the letter; `discard` deletes it. Every call needs the
`collection` mode and a message store, and refuses otherwise.

### Processor control

`app.processorControl.pause(processor, { signal, timeoutMs })` pauses a processor on every instance of the service: the pause
is written to the message store as `local`, this instance stops delivering at once without leaving the processor's
subscription, and the other instances follow within the 5 s control poll. `app.processorControl.resume(processor, options?)`
clears the stored pause and delivers again from where it stopped. Both are idempotent, bounded at `timeoutMs` (5 s by
default), and refused with `InvalidRequestError` before `start()`, after `shutdown()` and for a processor this instance
does not run.

`app.resetHandler(handler, { processingGroup })` registers what a reset of one processor clears before its replay rebuilds
the rest. The handler receives a `ResetContext`, runs before any marker or position moves, in registration order with
the processor's other reset handlers, and if it fails the reset stops with nothing moved. Its processor needs an event
handler (`ConfigurationError` otherwise), and registration closes at `start()` as every registration does. A handler
registered with `EventHandlerOptions.replay: false` is skipped on a replayed delivery while its stage-1 marker is still
recorded and the record still acknowledged: it is for the effects a reset's replay must not repeat.

The instance answers the hub's `ControlRequest`s off the read loop, one per processor at a time, with exactly one
`ControlReply` on its arrival stream, and the leased reset follows prepare, execute and finish, with
`CONTROL_REFUSAL_LOCKED`, `CONTROL_REFUSAL_NOT_PREPARED`, `CONTROL_REFUSAL_SUBSCRIBERS_ACTIVE` and
`CONTROL_REFUSAL_UNSUPPORTED` (no `replay`) refusing as
[Processor control](/docs/server/processor-control/) specifies. A reset prepare — and a renewal of the held
operation — waits at most 8 s from its arrival, queue wait included, for the subscription to stop: a handler still
running at the bound is left behind, the prepare answers `CONTROL_REFUSAL_FAILED` with
`the subscription did not stop within 8s: ...` and keeps the lock, and it never answers ok while a handler may still
read or acknowledge records. A control poll stopping a processor for another instance's lock uses the same 8 s
bound, and a reader left behind is not joined by a new consumer until it has ended. The processor status and the
three processor instruments report each started processor's state, its assigned segments' lag and its sampled
letters ([Telemetry](#telemetry)).

## Sagas

Since 0.4.0, the saga event stage registers definitions with `app.saga(definition)` before startup. Build a definition
with `saga(name, { state }).initial(factory)`, then add routes with `.start()` and `.on()`. Each route matches live
instances by its own event field, header or derived association. If any route matches a live instance, no normal
start creates another. Otherwise, the first eligible normal start creates one instance. Every eligible `forceNew`
start creates its own instance independently. A new instance runs the handlers matching its start association in
registration order. Use `.commandFailed()` for the reserved `snodra.SagaCommandFailed` notice; that type cannot be
used in `.start()` or `.on()`.

A handler mutates the state and uses its `SagaContext`: `associateWith(key, value)` and
`removeAssociationWith(key, value)` add and remove associations, `end()` ends the instance, `send(command, options?)`
and `publish(event, options?)` record commands and events, and `deadlines` (a `SagaDeadlines`) schedules and cancels
deadlines with `deadlines.schedule(name, { afterMs } | { at }, payload?)`, `deadlines.cancel(id)` and
`deadlines.cancelAll(name)`. The `App`'s own `commands.send`, `queries.send`, `queries.scatterGather`,
`queries.stream`, `queries.subscribe` and `events.publish` are refused in a saga handler with `SagaError`: an effect
is recorded through the context.

The default consumer runs the saga event stage in a separate transaction for each saga type. The marker, state and
recorded effects commit together, even when ordinary handlers fail or wait behind a dead letter. Replays and
dead-letter retries skip this stage. An enabled saga requires a saga-capable message store and an event store, and
consumes in the `default` processor even when the app has no ordinary event handler there. A store conflict is
retried up to `SNODRA_SAGAS_MAX_ATTEMPTS` attempts in all, with jittered waits from 200 ms doubling to 5 s; a failing
handler gets two attempts 50 ms apart; then the event is parked with its saga marker. `SNODRA_SAGAS_ENABLED=false`
still validates the registrations but subscribes to and applies no saga event.

The dispatch relay sends recorded commands in saga order after commit, each with the `idempotency-key`
`<sagaId>:<seq>` and the `saga-id` header and without the caller's credentials, to this instance's own command
handler when it has one (unless `alwaysRouteThroughHub` is on); it appends recorded events to the outbox in the
transaction that marks those entries dispatched. A transient error holds back only its own saga; a command given up
(attempts exhausted, or a permanent failure) is recorded before that saga's later commands run.
It delivers permanent command failures as local `snodra.SagaCommandFailed` notices (id `failed:<sagaId>:<seq>`) to
interested ordinary handlers — `app.eventHandler(SagaCommandFailed, handler)` in any processor — and the originating
live saga's `.commandFailed(...)`. A notice is never published to the event store; when nobody takes it, or its
delivery runs out of attempts, the relay logs and counts it. A notice retries independently of the failed command.
Notice attempts use the first half of their reservation (the configured `sagasRelayLease`, which must be longer than
the 10 ms heartbeat floor), and a transaction checks that deadline again before it returns for commit; an attempt
that times out while the reservation is still valid counts toward the retry limit. A delivery a stall carries past the reservation's end is left pending without counting an attempt, for a later poll
or another relay, so two deliveries may overlap. Committed markers deduplicate effects on redelivery; the store cannot
fence a bookkeeping write already issued.

At shutdown the saga relay takes no new work and waits up to five seconds for the handlers in flight before it
signals and abandons them; it still awaits the store operations already issued, so slow store I/O can extend the
shutdown. An abandoned ordinary notice handler cannot write again through its rolled-back transaction in the bundled
stores; its explicit plain writes and external side effects are outside that protection.

The deadline scheduler claims up to 100 due deadlines per poll, one at a time. A firing commits the deadline status,
saga state and recorded effects in one transaction. A `.deadline(...)` handler gets the scheduling message's
correlation id (or the deadline's id when it had none), empty headers, and the payload decoded by the handler's
declared definition when both are present. If the saga instance is missing or ended, or no handler is registered
for that deadline name, the scheduler cancels the deadline. A failed firing leaves the claim to expire so it can
be retried. The scheduler skips a claim it knows expired or changed owner; the store cannot fence a commit already
in progress. Handler invocation is at least once; any effects outside the transaction need their own idempotency.
Shutdown aborts the handler's signal and waits for an in-flight firing, an issued claim and outstanding store
operations before it stops the consumers; a claim that returns during shutdown is left to expire. A handler that
ignores its signal gets five seconds, then is abandoned: its firing rolls back and the deadline fires again once its
claim expires. A deadline handler cannot stop its own app: `shutdown()` rejects with `SagaError`.

While the app is started, `app.sagaFailures.list(sagaType?)` lists parked events oldest last failure first.
`retry(id)` attempts one event and `retryAll(sagaType)` returns the number applied, each to the event's original saga
type; a retry of a saga type this app does not run is refused (`InvalidRequestError`). An incompatible event — its
handler gone, or another event version — stays parked unchanged. A successful retry removes the failure in the same
transaction as the saga effects; a failed one records the latest error and adds its attempts, keeping newer failure
details, and a replacement with other event data or another first-failure time is left alone.
`discard(id)` removes only the failure record. Both leave the original marker in place so ordinary redelivery
does not apply the event again. Concurrent retries of one row through a shared local store are ordered through the
failure bookkeeping, and exhausted store conflicts reach the caller while the same parked row still exists.
Shutdown refuses new administration calls, signals running retries to stop and waits for admitted operations before
closing the store; a retry handler that ignores its signal gets five seconds, then is abandoned and its retry rolls
back. An active retry handler cannot call `retry` or `retryAll`, even on another app and for another parked id, or
stop its own app; those calls reject with `SagaError` (work that runs after the handler returned retries normally).
The bookkeeping retries a store conflict up to twice with backoff; if the store still rejects the write, the retry
rejects and the attempt may remain unrecorded.

[Testing sagas](/docs/messaging/typescript/testing/#testing-sagas) drives one saga step by step with `sagaFixture`.

## Idempotent adapters

Register an adapter with `app.idempotentCommandHandler(request, reply, handler, options?)` or
`app.idempotentEventHandler(event, handler, options?)`. Both require a message store with an external-call port
(`MemoryStore` for local runs). Command guards (which run before the record is looked up) and event `processingGroup` and
`replay` options work as they do for ordinary handlers.

The default key comes from the `idempotency-key` header (`IDEMPOTENCY_KEY_HEADER`); a saga's command carries it as
`<sagaId>:<seq>`. Use `options.key(payload, context)` to derive a key, especially for events. Missing or blank keys
fail before any record is written. A key identifies one call across all handlers sharing the store, so distinct calls
need distinct keys; pass the same key to the partner when it deduplicates.

A repeated call replays a recorded success without running the handler (an event handler's success counts as
handled), rethrows a stored failure, or reports an unknown outcome. A live lease makes the call retryable. After
expiry, the adapter records an unknown outcome unless `externalIdempotent: true` allows a new owner to try again using
the same key. Set that option only when the partner deduplicates by that key. Use `retryable(cause?)` to release the
record for another attempt and `unknownOutcome(cause?)` when the partner may already have acted; both travel as
`HANDLER_ERROR` with their marker in `details`, so the saga relay tells the outcomes apart.

The adapter records the outcome independently of the event handler's transaction; the event handler's body itself
still runs in that transaction. The external-call lease (`SNODRA_EXTERNAL_CALLS_LEASE_MS`) bounds the wait for
acquisition and settlement; a timed-out acquisition is retryable and does not run the handler. A store operation
already issued can still finish after a timeout, and a settlement is checked against its owner token. If a completed
effect cannot be recorded, the adapter reports an unknown outcome with a separate five-second best-effort write, or
reports a retryable failure if the partner deduplicates.

The caller's cancellation does not cut short the settlement of a completed effect. On shutdown, `shutdown()` keeps the
store available for settlement already admitted, that follow-up write included, and waits only within those bounds;
the ordinary handler drain still applies, so an abandoned handler cannot start bookkeeping after the adapters'
drain closed. Shutdown does not wait past those bounds for a store operation that cannot be cancelled, and leaves no
adapter timer running.

## Webhook ingress

In your HTTP endpoint, call `verifyWebhook(secret, previousSecret, headers, rawBody)` before parsing the body.
It accepts a matching `X-Snodra-Webhook-Secret` or an `X-Snodra-Signature` containing the HMAC-SHA256 hex digest of
the raw body, optionally prefixed with `sha256=`. The optional previous secret supports rotation. Header names match in
any letter case, the hex in any case, and the comparison is timing-safe; an empty secret verifies nothing.
`webhookHmacHex(secret, rawBody)` computes the signature from the same raw bytes (`WEBHOOK_SECRET_HEADER` and
`WEBHOOK_SIGNATURE_HEADER` name the two headers).

After verification and translation, call `app.acceptExternal(source, deliveryId, event, { headers, signal })`
on a started app with a message store. Use a stable partner delivery ID and build the event with its message
definition. The event's id is `<source>:<deliveryId>`; a blank source or delivery id, and a reserved source name (as
for [partner sources](#partner-sources)), are refused with `InvalidRequestError` before any marker is read. Ingress
waits for local processors and sagas without publishing to the event store or the outbox. Extra headers can route a
saga, but cannot supply a caller or user identity: the app sets the event's id, type, source and schema version
itself, and its correlation id is the partner's `correlationId` header or else the event id. The `ingress:` marker is
written only after a successful dispatch.
Call `acceptExternal` from the external delivery boundary, such as a webhook endpoint. A saga handler cannot use
it to start a delivery outside its transaction.

Both `'accepted'` and `'duplicate'` let the sender stop retrying. Events with no interested processor or saga,
or whose version is skipped by all interested processors and sagas, are accepted without reserving the delivery
ID. If dispatch rejects, the sender can retry. The processor and saga markers protect effects that already committed.
Concurrent deliveries of one key on one app are ordered; across instances the store's markers protect committed
effects, and a store conflict can still need a redelivery.

An ingress handler cannot start another delivery of the same key, directly or through another delivery, or stop its
own app: call `app.shutdown()` outside the active ingress chain. On cancellation, ingress stops waiting for the handler
and refuses new tracked store work. Tracked operations on the handler's transaction settle before that transaction
rolls back, and transactions the handler began itself start rolling back at once. Work on other sessions is
awaited after the delivery's transactions end, before `acceptExternal` settles and before shutdown closes the
store, so a row lock held between the handler's transaction and an independent one cannot hold shutdown open. This
covers the bundled message-store ports and the calls the library makes through the ports. A queued SQL connection
checkout is dropped without running its statement, and a late checkout goes back to the pool. Once a SQL transaction
starts to commit or roll back, its session refuses new statements, so a retained `tx.inner` cannot reach a recycled
connection. The idempotent adapters' acquisition runs independently of the caller's transaction: a bundled store call
made inside a custom `ExternalCallStore` follows the caller's cancellation and the lease bound, so a queued pool
checkout there is dropped without writing; a custom port's own driver promise is not cancelled, and the adapter only
stops waiting for it. Completed idempotent effects are still recorded within their own bound, until app shutdown
closes settlement admission.

Direct database-driver calls and uninstrumented custom stores are outside this tracking. A lock held outside the
app, or a database that stops responding, can still extend shutdown: the ports cannot cancel it.

## Partner sources

A partner that publishes to a stream of its own is read through a partner source. Register it before `start()` with
`app.externalSource(name, provider, translate)`. `name` is the source's stable logical name: it prefixes the
dedupe ids and names the default consumer group. A blank name, surrounding spaces, the reserved names `processor`,
`saga`, `ingress` and `failed`, a name whose first `:`-separated part is one of them (`failed:x`, stricter than the
other libraries), a name registered twice, and a provider whose own `name` differs are refused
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

The event carries no caller and no user. A source needs a message store (`ConfigurationError` otherwise), and the
record is acknowledged once it was applied, ignored or given up.

One reader per source runs from `start()` to `shutdown()`, whatever `SNODRA_EVENTS_CONSUMER_ENABLED` says. A translator or
handler error retries the record up to `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` times, one second apart, then logs it and skips
it. The warning names the source and the position and carries the error's message, never the record's payload as
such, though an error's own message (a JSON `SyntaxError`, say) can quote part of it, as in the Go and Python
libraries, which log the error without the payload too. An `InvalidRequestError` or
`MessageStoreInvalidMessageError` skips it at once. An event whose version no interested handler or saga consumes is
acknowledged without running anything. A record is never dead-lettered. A failed subscription is closed and joined
again after a backoff of 1 s doubling to 30 s. A reader ended by an error outside the translator and the handlers, or
by a provider whose `next()` resolves no event, stays stopped with a warning naming the source and is listed by
`app.stoppedSources()`. On stop, the app aborts the record in hand (it is not acknowledged and comes again), settles
the readers' in-flight dispatch, then leaves the subscriptions and closes the providers.

The Kafka add-on's `kafkaExternalSource(name, service, { topic, groupId?, bootstrapServers?, startAt?, options? })`
reads in group `<service>.external.<name>` by default, with the partition as segment and the offset as position. It
commits an offset only after the core applied, ignored or gave up the record, and never creates the topic. `options`
are librdkafka's client options for a partner cluster that needs TLS or SASL (`security.protocol`, `sasl.*`, `ssl.*`),
the source's own; `kafka({ options })` takes the same for the event store
([Kafka event store](/docs/add-ons/kafka-event-store/) lists the keys the add-on refuses). The RabbitMQ add-on ships no
partner source; neither does any reference library.

## Stores

`new App(settings, { eventStore, store })` takes the two stores a service's events go through. Both ports are declared
in full, so a third-party add-on compiles once against the store ports, and the library ships an in-memory
implementation of each for tests and local runs.

### The event store

`EventStore` (`snodra-messaging`'s `eventstore.ts`) is the event log: `name`, `capabilities` (`replay`, `lag`,
`native-dead-letter`, `browse`), `publish(event)`, `subscribe(spec)` and `compare(a, b)`. A subscription hands out
`Assigned`, `Revoked` and `Delivery` events through `next()`, and offers `ack`, `redeliver`, `pause`, `resume`,
`segments` and `close`. `admin(spec)` is the reset side: the subscription's `EventStoreAdmin`, whose `members()` lists
the group's members, `plan(target)` the ranges to apply and `apply(ranges)` the write, and a store without `replay`
throws `EventStoreUnsupportedError('replay')` there, so a store declares no capability it does not honour. A publish
the store will never take is `EventStoreRejectedError` (the relay gives it up at once), any other failure is
`EventStoreFailedError`, a subscription or position the store cannot read is `EventStoreInvalidError`, and an `apply`
while instances read the subscription is `EventStoreSubscribersActiveError` naming them. `EVENT_HEADERS` names the
seven standard headers and `snodra-schema-version`, and `segmentOrder` is the order of segments and positions.

`MemoryEventStore` runs the whole contract in one process: one log per source in a fixed number of segments (four by
default, `new MemoryEventStore({ segments })`), a key placed on one segment so its events keep their order, positions
as the decimal indexes of a segment, one subscription per name shared by every `subscribe` of that name in the process
(competing instances), and the `browse`, `lag` and `replay` capabilities. It is not durable — it warns once at
construction — and is for tests and local runs.

### The message store

`MessageStore` (`store.ts`) is the service's own database: `name`, `transaction(body)` (a nested call joins the bound
transaction; `begin`/`commit`/`rollback`/`plain` are the manual forms, and `Tx.inner` is the add-on's own session type),
and the ports `outbox`, `processed`, `deadLetters`, `control`, `external` and `sagas`. The last two are the
external-call and saga ports (since 0.4.0); a store without them throws `MessageStoreUnsupportedError`. A store may also implement `StoreLifecycle` (`useClock`,
`initSchema`, `checkSchema`, `background`), which `start()` calls around its life; `SNODRA_STORE_INIT_SCHEMA` decides
whether the schema is applied or only checked.

`MemoryStore` implements the whole store contract with real transactions: what a transaction writes is visible
to others only when it commits and is gone after a rollback, a second live transaction writing one record is a
`MessageStoreConflictError` at once, a commit is refused when a record it wrote changed meanwhile, and the outbox is
claimed under a lease with the relay woken after every committed append. One marker per id, the dead letters and the
processors' control state, the payload check, and `new MemoryStore({ clock })` for a clock of your own. It is not
durable, and unlike `MemoryEventStore` it does not warn.

`MemoryStore` also implements `external` and `sagas` and passes all 30 message-store conformance checks (nine
outbox and marker, nine dead-letter and processor-control and twelve saga and external-call).
External-call writes, relay operations such as claiming a lease, and scheduler claims commit independently of the
caller’s transaction. Saga state, dispatch recording and `markDispatched`, deadline scheduling and completion,
failure records, and saga markers can join it.

### The add-ons

The four add-ons implement the ports against real infrastructure, and each ships its own README:

| Store | Package | Kinds | Client, its only new dependency |
|---|---|---|---|
| Kafka | `snodra-messaging-kafka` | event store; partner source (`kafkaExternalSource`) | `@confluentinc/kafka-javascript` |
| RabbitMQ Streams | `snodra-messaging-rabbitmq` | event store | `rabbitmq-stream-js-client` |
| SQL (PostgreSQL, MySQL) | `snodra-messaging-sql` | message store | `pg` and `mysql2` |
| MongoDB | `snodra-messaging-mongo` | message store | `mongodb` |

All four are packages of this library's workspace, and all four are on npm at `0.6.1`; the core never loads their
clients. Their settings, guarantees and tested platforms are on the [add-ons pages](/docs/add-ons/).

### The conformance kits

`snodra-messaging/testing` exports the two kits an add-on runs to prove its port, with the specification's check ids:
`runEventStoreConformance(kit)` with `EVENT_STORE_CHECKS` (the nine event-store ids) and
`runStoreConformance(open)` with `MESSAGE_STORE_CHECKS` (the nine message-store ids). Each also takes `{ level: 3 }`,
which adds the event store's capability checks (`EVENT_STORE_L3_CHECKS`, the six possible ids of which a run
picks the ones its declarations call for) and the message store's nine processor and dead-letter ones (`MESSAGE_STORE_L3_CHECKS`, 18
ids in all); the message store's kit also takes `{ level: 4 }`, which adds the twelve saga and external-call checks
(`MESSAGE_STORE_L4_CHECKS`, 30 ids in all). Each runs its checks in order and stops at the first failure,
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
| `InvalidRequestError` | `INVALID_REQUEST` | a value or payload does not match its shape (`path` names the field), or a stream or subscription lost parts, or a subscription ended before its initial result |
| `ReservedHeaderError` | `INVALID_REQUEST` | a caller set a header the library sets itself |
| `PermissionDeniedError` | `PERMISSION_DENIED` | a guard refused the caller |
| `HandlerBusyError` | `RESOURCE_EXHAUSTED` | the target instance cannot take the request now |
| `CancelledError` | `CANCELLED` | the hub ended the request, or the caller aborted after the write |
| `NeverSentError` | `NEVER_SENT` | the request was not written — including a call once shutdown began, with `'<type>' not sent: the app is shutting down` — so sending it again is safe |
| `OutcomeUnknownError` | `OUTCOME_UNKNOWN` | it was written, but no answer came |
| `Rejected` | `REJECTED` | a hub refused the `Register` |
| `ContractRejected` | `CONTRACT_REJECTED` | the hub refused it because a contract is live with another schema |
| `RegistrationClosedError` | `REGISTRATION_CLOSED` | a handler registered after `start()`, a call before `start()`, or `start()` after `shutdown()` |
| `InvalidContractError` | `INVALID_CONTRACT` | a contract cannot be declared |
| `ConfigurationError` | `CONFIGURATION` | a bad setting, or a call option out of range |
| `HandlerError` | `HANDLER_ERROR`, `UNAUTHENTICATED`, `PERMISSION_DENIED` or `INVALID_REQUEST` | a handler throws it, to answer that code |

`SnodraError` is the base of all of them and carries `code` and, where the class has them, `details`.
`ContractRejected` extends `Rejected`, so a caller that catches the base still catches it. The `StableCode` union
also names `CONNECTION_FAILED`; no call reports it today.

```ts
try {
  await app.commands.send(PlaceOrder({ orderId: 'o-1', quantity: 2, placedAt: new Date() }), OrderReceipt);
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
handled carries the same header on when `forwardJwt` (`SNODRA_SECURITY_FORWARD_JWT`, true by default) is on; the handler sees
the token in `ctx.headers.authorization`.

With `jwksUrl` and `issuer` (`SNODRA_JWKS_URL`, `SNODRA_ISSUER`) every forwarded token is verified against the
issuer's signing keys — RS256, the `iss` claim, the expiry and an optional not-before (60 s clock skew), key
selection by `kid` — and `ctx.caller` carries the token's `sub`, its roles (from
`SNODRA_SECURITY_ROLES_CLAIM`, `roles` by default, a dotted path or `scope`) and its claims only after the signature
held. The keys are cached after the first load; an unknown `kid` refetches at most once per 30 s since the last
fetch (a token arriving sooner is checked against the cached keys and fails). One fetch is bounded at 5 s and follows
no redirect, and a failed first load is retried after 500 ms, doubling to 5 s. A token that fails is
`UNAUTHENTICATED` before the handler is looked up, also for an unserved type and also when the keys cannot be
fetched.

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
await app.ready();   // true once every kept hub acknowledged, false at the timeout
// ...
await app.shutdown();    // the empty Register and its ack, the handler drain, the half-close
```

Inside another program's lifecycle, `await app.run()` starts, serves until `SIGTERM`/`SIGINT` or another `shutdown()`,
then stops.

`start()` and `shutdown()` are idempotent: a second call returns the same promise. `start()` after `shutdown()` rejects with
`RegistrationClosedError`. `shutdown()` follows the protocol's shutdown order: the empty `Register` and its
acknowledgement (at most 1 s), then every served subscription ends with a `ReplyEnd` and the handlers in flight finish
with their replies still going out (at most 5 s), then whatever is still running is aborted through its `signal`, then
the heartbeat stops and the stream half-closes (at most 2 s more), and only then do calls still waiting for an answer
fail with `OUTCOME_UNKNOWN`. A handler that finishes during `shutdown()` still gets its reply. A call made once
shutdown began — or still waiting for a hub when it begins — fails `NeverSentError` with
`'<type>' not sent: the app is shutting down` when made outside a handler still draining, so sending it again under a
new app is safe.

`ready(timeoutMs?)` resolves `true` once every kept (active) hub acknowledged the registration, and `false` after
`timeoutMs` (5 s by default) without that: before `start()`, after `shutdown()`, in a hubless app, or when a hub has
not acknowledged yet. A parked duplicate and a draining address are not kept, so they do not hold it back. It rejects
at once on a registration refusal, as `Rejected` or `ContractRejected`, while the connection keeps retrying it, and
throws `ConfigurationError` for a timeout outside 1 to 2147483647 ms.

Three reads describe the connection:

```ts
app.hubIds();              // RegisterAck.hub_id of every hub that acknowledged the registration now
app.rejection();           // the latest registration refusal, or undefined
app.subscriptionsServed;   // the subscriptions this instance serves now
```

`hubIds()` is in target order without repeats, an empty acknowledged id reading as the configured `host:port`; a hub
still connecting, refused, parked or rolling over to a renewed certificate is not listed. `rejection()` keeps the
latest refusal even after a later acceptance, and `ready()` reports it while it waits.

Each stream follows the protocol's [connection rules](/docs/library-authors/protocol/): the `Register` followed at
once by the first `Heartbeat`, at most 10 s for the `RegisterAck`, a heartbeat on the acknowledged cadence, and a
stream closed when the hub stays silent for three unanswered intervals. A request the hub routes before the
`RegisterAck` is served at once on the stream it arrived on. A lost stream is dialled again after 500 ms doubling to
5 s, jittered by ±20 % (at the cap downward only), with a fresh `Register`; a stream that reached its acknowledgement
starts the wait over at 500 ms, and a registration refusal is retried as
[Rejections](/docs/messaging/typescript/configuration/#rejections) says. `UNAVAILABLE` and `DEADLINE_EXCEEDED` are
ordinary closures, not refusals. A finished request gives its permit back on the stream it arrived on, at once while
the hub holds `min(16, initial_permits / 2)` or fewer, or in a batch of 16 or after 50 ms otherwise; a subscription
takes no permit.

### Hub notices

A hub with the `snodra-catalog` add-on writes a `Notice` on an instance's stream when a contract the instance sends,
serves or consumes is deprecated (`DEPRECATED`) or breaks its type's compatibility policy (`INCOMPATIBLE`); see
[the protocol](/docs/server/protocol/). A notice is informational: the instance keeps working. On every notice, before
the `RegisterAck` as after it, the library (from 0.6.0)

- warns about it with `process.emitWarning` under the code `SNODRA_NOTICE`, once per (kind, type, payload version,
  response version, event) per stream session (the hub itself sends a contract's notice at most once per session per
  hour), with the hub id, the contract and the hub's message: `Hub hub-1 sent a deprecated notice for orders.PlaceOrder
  v1 (response v1): use v2 (retires at 2027-03-01T00:00:00.000Z)` (no `retires at` without a retirement date; an event
  contract reads `event orders.OrderPlaced v3`);
- counts it with `Telemetry.noticeReceived(kind, type)` (optional on the interface: an implementation of your own
  written before 0.6.0 counts nothing until it adds it), which `Observability` exports as `snodra.hub.client.notices`
  (Prometheus `snodra_hub_client_notices_total`): `kind` is `deprecated`, `incompatible` or `unknown` (a kind a later
  hub added, never an error), `type` the contract's message type;
- hands it, as a `Notice` (`kind`: a `NoticeKind`, `'deprecated'`, `'incompatible'` or `'unknown'`; `type`,
  `payloadVersion`, `responseVersion` (0 for an event contract), `event`, `message`, `retireAt` (a `Date`, `null` for
  none or for a value past what a `Date` holds), `hubId` (the hub's `RegisterAck.hub_id`; its address before the ack)),
  to the `onNotice` callback of `new App(settings, { onNotice })`:

```ts
const noticed = new App(settingsFromEnv(), {
  onNotice: (notice: Notice) => {
    if (notice.kind === 'deprecated') {
      console.warn(`${notice.type} v${notice.payloadVersion} is deprecated: ${notice.message}`);
      if (notice.retireAt !== null) console.warn(`it retires at ${notice.retireAt.toISOString()}`);
    }
  },
});
```

The callback is a plain function. It runs one notice at a time, in arrival order over every hub, off the stream's read
path (one notice per turn of the event loop): one that throws, or returns a promise that rejects, is reported with its
stack under `SNODRA_NOTICE` and the next notice is delivered as usual. `app.shutdown()` waits at most 1 s for the
notices still queued, after the streams closed; past it no callback starts and the rest are dropped, their count
written to the `snodra` debug log (`NODE_DEBUG=snodra`). A notice never stops the instance or its stream.

## Several hubs

`SNODRA_SERVER_ADDRESS` takes a comma-separated list of `host:port` targets (a `static://` prefix optional), or one
`dns:///name:port` that is resolved again every 30 s, to its IPv4 addresses when it has any, else its IPv6 ones,
without repeats. A `dns:///` target is exclusive: it cannot be mixed with fixed targets.

The app opens one `Hub.Connect` stream per hub, all with the identical `Register` except `Register.initial_permits`,
and knows each hub by its `RegisterAck.hub_id`, or its target as `host:port` for an empty id. A target that answers an
id another target keeps is closed and parked, out of the routing, the permit split and the status, and connected
again as soon as no kept target owns that id: the owner's address leaves a `dns:///` answer, or the owner acknowledges
another id (even when that makes the owner a parked duplicate itself). A parked address that itself leaves the DNS
answer is dropped instead. An address that leaves a `dns:///` answer leaves the routing at once, gets the empty
`Register`, and its stream is closed once nothing of the instance is in flight on it — a request waiting for its
answer, a gather, an outbound stream or subscription, a served stream or subscription, or a handler running — or
after one DNS refresh interval (30 s), whichever comes first. Work already written to it finishes or fails on its own
deadline, never because of the drain.

Routing follows the protocol's "Several hubs": an unkeyed request goes round-robin over the acknowledged hubs, a
reconnecting hub skipped, and a request with a `routingKey` goes to the live hub with the highest
`fmix64(fnv1a64(utf8(hub_id) ++ 0x00 ++ utf8(key)))`, compared as an unsigned 64-bit number, equal scores to the
smaller hub id as bytes. The function is part of the protocol and the same in every official library, so a key keeps
one hub whichever instance, in whatever language, sends the request; the shared test vectors are pinned in the
library's `packages/snodra-messaging/tests/hubs.test.mjs`. The round-robin counter is shared by every call and every
hop: among the untried live hubs in target order, an unkeyed pick takes `untried[turn % length]` and advances the
counter at each pick. A hub being rolled over to a renewed certificate is skipped while another steady live hub
exists.

Flow control is split: N counts the hubs that are live or still on their first connect attempt, not a hub being
rolled over; every stream offers `ceil(maxConcurrentHandlers / N)`. When N shrinks — and when a hub being rolled
over leaves the routing, before its old stream has drained — every other live stream is topped up to the new share
with one `Permits{count, grant}`; nothing is ever revoked, and the local bound stays `maxConcurrentHandlers`. The
rolled hub's new stream counts itself again and offers `ceil(maxConcurrentHandlers / N)` like any new stream. Every
live stream gets an `InstanceStatus` with the acknowledged hub ids and the handlers in flight every `statusInterval`,
and at once whenever the set of live hubs changes.

Every hop reads the live hubs again, so a hub that joins, reconnects or leaves during a call is considered, and a hub
is tried at most once in a walk. A unary request that was never written — the write threw because the stream had
closed — moves to the next untried live hub with the same id and its full timeout, at most 8 such moves. A hub that
answers `NO_HANDLER` was never delivered, so the request continues on the untried live hubs with the same id; when
every live hub declined and none is left untried, the last `NO_HANDLER` is the answer, unless the set of live hubs
changed meanwhile, in which case the walk starts over on the new hubs while the deadline allows. A call still waiting
for a live hub when its deadline passes fails `NeverSentError`. A request already written — a unary call, a gather, a
stream or a subscription — stays on its hub: a lost stream fails it as `OUTCOME_UNKNOWN` (`INVALID_REQUEST` for a
lost part), and no new hop starts after the call's deadline (its timeout, else 5 s). A single-hub address keeps the
one-stream routing: no split, no top-up and no move.

## Telemetry

`new App(settings, { telemetry })` takes a `Telemetry`; without one the app reports nothing (`NoTelemetry`). An
implementation must return quickly and never throw.

| Method | Reported |
|---|---|
| `requestDone(kind, type, outcome, seconds)` | one call through the hubs, from the call to its result, every hop, retry and wait for a live hub included |
| `tokenFetched(result)` | one access token fetch: `ok`, `http_error`, `oauth_error`, `io_error` or `bad_response` |
| `certificateRotated()` | a renewed client certificate presented after another one |
| `credentialsRefreshSent()` | a `ClientMessage.credentials` written to a hub |
| `noticeReceived(kind, type)` | optional: a [hub notice](#hub-notices), every one: `deprecated`, `incompatible` or `unknown`, and the contract's type (since 0.6.0) |
| `outboxPublished(outcome)` | one relay send attempt of one outbox entry: `ok` or `failed` |
| `eventConsumed(processor, type, outcome)` | one consumed record, once: `handled`, `duplicate`, `skipped`, `failed` or `parked` |
| `eventHandled(processor, type, seconds)` | one stage-1 attempt of one record, a decode that fails included |
| `countsOutbox` | whether the relay counts the outbox for the two gauges (read once, when the relay starts) |
| `observeGauges(read)` | called once by `start()`; `read()` returns `{ handlersInFlight, connectedHubs, outboxCounted, outboxPending, outboxOldestAgeSeconds, processors }` from memory at each collection |
| `handle(handling, run)` | runs a served request's handler with the request's span active |
| `inject(headers)` | puts the trace context of the current span on a request about to be sent |

`requestDone`'s `outcome` is `ok`, `no_handler`, `timeout`, `handler_disconnected`, `resource_exhausted`,
`handler_error`, `denied`, `invalid_request`, `cancelled`, `unavailable` or `error`. A call that cannot reach a hub is
reported too: `no_handler` for a hubless app, `unavailable` for a stopped or not-started one, for a wait that ran
out and for a hub stream that broke before the answer. A call answered in-process, a call whose options refuse (a
reserved header, a timeout out of range, an unencodable payload), and a call its caller cancels report nothing. The
app reports each call once, after it settles, not per hop.
`eventConsumed` reports a record under its type when the processor handles it, else `other`; `eventHandled` gets one
sample per stage-1 attempt, whether the handlers ran, failed or found the marker, and one for a record whose payload
its handler's message cannot hold (the decode attempt that fails, which is not retried). `observeGauges`'
`processors` holds one entry per started processor — its state, its assigned segments' lag and its sampled letters.
`handle` gets the type, the kind and the request's valid `traceparent`/`tracestate`, and runs a stream handler's items
too; a call answered in-process opens its own handling context, a child of the request being handled. `inject` may
set only a valid W3C `traceparent` and its `tracestate`, and the library takes back only those.

The saga hooks are optional — `sagaStarted`, `sagaEnded`, `sagaEvent`, `sagaCommandFailure`, `deadlineFired` and
`externalCall` — beside the `countsSagas` flag and the saga fields of the gauges' read (`sagasSampled`, `sagasActive`,
`sagaDispatchPending`, `deadlinesDue`); an implementation written before 0.4.0 may leave the saga hooks out.
`externalCall(handler, outcome)` reports the handler's name — its function name trimmed, or `<anonymous>` when it has
none — never the message type.

`NoTelemetry` implements every method as a no-op; subclass it to override only the methods a service needs. The
OpenTelemetry implementation is the separate package `snodra-messaging-observability`:

```ts
const traced = new App(settingsFromEnv(), { telemetry: observability() });
```

`observability()` reads the global meter and tracer providers and the globally installed propagator, and writes the W3C
trace context itself when none is installed; pass `meterProvider`, `tracerProvider` or `propagator` to choose them. It
records twenty-four instruments on the meter scope `snodra` (the nine saga and external-call ones since 0.4.0, below, and `snodra.hub.client.notices` since 0.6.0) and a server span per handled
request, named after the message type and parented from its valid `traceparent`. The SDK, its exporters and its
`AsyncLocalStorageContextManager` (from `@opentelemetry/context-async-hooks`) are the application's to install before
the app is built, with the SDK's `service.name` set to the Snodra service name: the API's own context manager is a
no-op, so without it a handler's span is not current across its `await`s and the requests it sends carry no trace
context. The add-on creates no provider, reads no configuration, opens no socket, installs nothing globally and
creates no span for the connection itself. The providers are taken as they are when the app is built; a `propagator`
passed to `observability({...})` wins over the global one, and the global propagator is looked up at the first
handled or sent request, so one installed after that is not seen, while one replaced later is (the API's facade
delegates to the current global). Without a propagator the add-on writes the W3C `traceparent`/`tracestate` itself,
version `00` only, as the core does.

One `Observability` serves one app: the gauges it observes are that app's, and nothing unregisters them when the app
shuts down; from then on its callback observes the hub-client gauges at zero. A call answered in-process gets its own
handling span, a child of the request being handled (the other libraries open none), and is recorded as a call
outcome nowhere.

| Instrument | Type | Attributes |
|---|---|---|
| `snodra.hub.client.request.duration` | histogram, s | `kind`, `type`, `outcome` |
| `snodra.hub.client.handlers.in.flight` | gauge | — |
| `snodra.hub.client.connected.hubs` | gauge | — |
| `snodra.hub.client.token.fetches` | counter | `result` |
| `snodra.hub.client.certificate.rotations` | counter | — |
| `snodra.hub.client.credentials.refreshes.sent` | counter | — |
| `snodra.hub.client.notices` | counter | `kind` (`deprecated`, `incompatible`, `unknown`), `type` ([Hub notices](#hub-notices)) |
| `snodra.outbox.published` | counter | `outcome` |
| `snodra.events.consumed` | counter | `processor`, `type`, `outcome` |
| `snodra.event.handler.duration` | histogram, s | `processor`, `type` |
| `snodra.outbox.pending` | gauge | — |
| `snodra.outbox.oldest.age` | gauge, s | — |
| `snodra.processor.state` | gauge | `processor`, `state` (`starting`, `running`, `paused`, `failing`, `stopped`; each 0 or 1) |
| `snodra.processor.lag` | gauge | `processor`, `segment` |
| `snodra.dead.letters` | gauge | `processor` |

Every hub-client counter series exists at 0 from the start, but `snodra.hub.client.notices`, whose series start with
the first notice. The outbox counter and its two gauges exist from the
relay's first count, and both send outcomes are there at 0 then: a service that never counted its outbox has no
series, so an uncounted outbox never reads as an empty one. The consumed counter and the handler duration appear with
the first consumed record. The three processor instruments appear with the first started processor: its state, its
assigned segments' lag (one series per segment; the interface reports an unknown lag as -1, and such a segment has no
series, while a segment this instance stopped holding reports 0 once, then its series ends) and its sampled letters
(0 outside the `collection` mode).
Custom telemetry can opt in to saga counts with `countsSagas: true` before startup. With enabled saga registrations
the core samples `sagasActive` and `sagaDispatchPending` at startup and then 15 seconds after each sample settles;
every registered saga type is there at zero from the start, and `sagaDispatchPending` is 0 before the first sample, so
a failed first sample keeps the zeros. `deadlinesDue` reuses the scheduler's counts, refreshed each poll, and a name
once counted stays at zero when nothing is overdue. `sagasSampled` is true while the app keeps saga gauges.
Collecting the gauges does not query the store. Shutdown waits for a sample in progress, then drops the snapshots,
so a stopped app reports `sagasSampled: false` and no saga or deadline counts.

Since 0.4.0 the OpenTelemetry add-on exports the saga, deadline and external-call instruments, with the same names and attributes as the other
libraries:

| Instrument | Kind | Attributes |
|---|---|---|
| `snodra.sagas.started`, `snodra.sagas.ended` | counter | `type` |
| `snodra.saga.events` | counter | `type`, `outcome` (`handled`, `no_match`, `conflict`, `parked`) |
| `snodra.saga.command.failures` | counter | `type`, `reason` (`NO_HANDLER`, `DENIED`, `INVALID`, `FAILED`, `UNKNOWN_OUTCOME`, `EXHAUSTED`) |
| `snodra.deadlines.fired` | counter | `name` |
| `snodra.external.calls` | counter | `handler` (the handler function's name, `<anonymous>` when none), `outcome` (`succeeded`, `replayed`, `failed`, `retryable`, `unknown`) |
| `snodra.sagas.active` | gauge | `type` |
| `snodra.saga.dispatch.pending` | gauge | none |
| `snodra.deadlines.due` | gauge | `name` |

The add-on sets `countsSagas`, so `snodra.sagas.active` (one series per registered saga type) and
`snodra.saga.dispatch.pending` exist at zero from the start, before the first sample, and `snodra.deadlines.due` per
name from the scheduler's first count. The six saga counters exist from their first count: `conflict` once per lost attempt, `parked` once per parked event,
nothing for a duplicate; `snodra.saga.command.failures` also counts an event a saga handler published that the outbox
refused (`INVALID`, under the event's type). A saga hook that fails inside the meter is dropped, never thrown into
the app, and the package starts no timer of its own.
After shutdown the add-on observes no outbox or saga series; a cumulative metric reader may keep exporting the last
observed value, so a dashboard should rely on the service's liveness, not on the gauge alone. The `handler` attribute
of `snodra.external.calls` is the handler function's name, never the message type.

## Limits

- **The conformance runner checks the hub client; the stores and sagas rest on the kits, the interop run and tests.**
  The in-memory, SQL and MongoDB message stores pass all 30 message-store kit checks (nine outbox and marker, nine
  processor and dead-letter and twelve saga and external-call); the cross-language `stores` interop profile passes
  with Go, Python and TypeScript (39 scenarios); and the ten store and runtime rules the runner does not check yet
  rest on the library's own tests. Since 0.4.0 a MongoDB transaction's body runs
  once: a transient error surfaces as `MessageStoreConflictError`, and an unknown commit is an ordinary failure, never
  committed again ([MongoDB message store](/docs/add-ons/mongodb-message-store/)).
- **The runner checks the hub protocol only.** The four wire-level rules it does not check yet (`L2-HEADERS`, `L2-OUTBOX`,
  `L2-CONSUME`, `L2-NO-ADD-ON`) rest on the library's own tests, and the two kit checks are proved by the add-ons.
- **No event browser interface.** The library ships none; its event-store add-ons declare `browse` because another
  program can read their records. The RabbitMQ Streams add-on declares no `replay`: its client cannot obtain a
  chunk's timestamp or a stream's first record, which a reset needs. On that add-on a delivery's time is the event's
  `timestamp` header, not the chunk's, and the consumer's connection may be a replica.
- **No public in-process hub helper.** The library's own tests use fixtures that are not exported
  ([Testing](/docs/messaging/typescript/testing/)).
- **Retries cover a call up to its first part or initial result.** A gather is retried whole, a gather stream, stream
  or subscription until its first part or initial result; after that a failure ends it.
- **A subscription's response can only be overridden as a whole pair.** A checked-in schema on its initial or update
  type is refused; the pair document is given on the request definition with `responseSchema`.
- **Differences from the other libraries.** The accepted language-specific differences (64-bit integers as `bigint`,
  RabbitMQ Streams without `replay` until its client release, duration units in code and client-tuning options) are on
  the [differences page](/docs/messaging/differences/).
- **Plain integers stay in the JavaScript safe range.** A field declared with `t.integer()` refuses a value beyond
  `±(2^53 - 1)` rather than rounding it; a field declared 64-bit with `t.int64()` holds the full signed 64-bit range as
  a `bigint` with the same bytes on the wire.
- **The handler's return is checked at run time, not by the compiler**, and a stream handler's items are `unknown`;
  build them with their definitions. `app.commands.send`'s request is `unknown` at the type level, so the request/reply pairing
  is not checked; a phantom brand on the value `message()` returns is the improvement planned before v1.
- **`app.queries.stream` returns `AsyncIterableIterator`, and `app.queries.subscribe` a `Subscription` that extends it**, so
  `await using` on either is refused by the compiler even though the objects implement `Symbol.asyncDispose`; use
  `break`, `return()`, `sub.cancel()` or an abort.
- **No `SNODRA_*` variable configures the shutdown.** `shutdown()` uses the protocol's own bounds.
- **Six packages are published, all at `0.6.1`.** `snodra-messaging`, `snodra-messaging-observability` and the four
  add-ons (`snodra-messaging-kafka`, `snodra-messaging-rabbitmq`, `snodra-messaging-sql`, `snodra-messaging-mongo`)
  are on npm.
