---
title: "API"
---

The package is `snodra`, installed via `pip install snodra-messaging~=0.23.0`. This page is the tour of the API.

## Messages

A message is a dataclass (or Pydantic model) decorated with `@snodra.message_type("...")`, which specifies the type name
every handler registers for and every sender addresses, for example `orders.PlaceOrder`. The payload is JSON
(`JsonCodec`, unknown fields ignored on read), the same JSON every Snodra library reads and writes; `Codec` changes the
codec, and only a codec that writes the same JSON keeps the services of other languages working. A result type is any
class, or `None` (which answers `{}`).

`@snodra.message_type("...", version=2, schema=..., response_schema=...)` also declares the message's contract with the
hub. `version` is a positive integer (1 by default) and a promise about the schema: a changed schema needs a new version.
`schema` replaces the JSON Schema the library generates from the dataclass with a checked-in one, given as a dict or as the
path of a JSON file (a relative path is read from the directory of the module that defines the class), and the library
sends it as written. `response_schema` does the same for the whole response document of a request type whose response
has no `message_type` name of its own: a handler that answers with `None`, with a list or a plain dataclass, and every
subscription. A schema the library cannot generate (a recursive type, a union of several types, a date without a time
zone), one over the hub's limits (64 KiB, 100 levels), a version below 1 and a `response_schema` on a class that is not a
request type raise `snodra.InvalidContract`, naming the type, before the app connects: at `message_type(...)` for a bad
version or a bad override, at `app.start()` for the rest. See [Message contracts](/docs/library-authors/contracts/) for
the rules.

> **Services in different languages.** Python generates its own schema for a type, and the generators of the libraries differ.
> Two services in different languages that serve one type must therefore declare the same checked-in schema for it (`schema=` and `response_schema=` on `message_type`, above),
> with the same version; otherwise the hub refuses the second `Register` as a conflict. A service whose peers all use
> Python needs no override. The conformance types are the worked example: every language's service declares their
> [shared schemas](https://github.com/snodra/snodra-conformance/blob/main/docs/contract.md#shared-schemas) as overrides ([Services in different languages](/docs/library-authors/contracts/#services-in-different-languages)).
>
> This library declares contracts from 0.10.0; use the latest release.

A hub with its [schema catalogue](/docs/server/catalog/) on, which is the default since Snodra Server 0.7, keeps one
contract for each handled type, routes a request only to an instance that serves exactly the contract it names, and
refuses a `Register` without contracts. The library declares them in every `Register`, so the hub's
`SNODRA_SERVER_CATALOG=off` is for libraries that declare none, not for this one (the library itself needs Snodra
Server **0.8 or later**, whose `hub.proto` it speaks). Two versions of one type are
served by instances of one service, as in a rolling deploy: the old instances serve `(1, 1)` and the new ones `(2, 2)`,
and each request reaches the ones that serve the contract it names. One that names a version nobody serves is answered
`NO_HANDLER`, and the hub's text, which names the live versions, is the `HubError`'s `detail` and ends its message
(`No handler registered for 'orders.PlaceOrder': no handler for orders.PlaceOrder (payload 1, response 1); live:
(payload 2, response 2)`). `detail` is `None` for every other error.

## Handlers

`@app.command_handler`, `@app.query_handler`, `@app.streaming_query_handler` and `app.subscription_query_handler` register a handler for
a type on the `snodra.App`. Handlers are registered before `app.start()` (or `run()`). Registering after startup raises
`snodra.RegistrationClosed`.

- A handler runs in an asyncio task that is cancelled when the hub cancels the request (the caller gave up, or the request
  timed out). A handler that ignores cancellation keeps its permit and its concurrency slot until it returns.
- Handler code must never block the event loop: run blocking synchronous work in `asyncio.to_thread`.
- An unhandled exception in a handler is caught and answered as `HANDLER_ERROR` with a safe message.
- `max_concurrent_handlers` handlers run at once; further requests wait at the hub.

### The return annotation

A handler's return annotation is required: it declares the response in the contract the app registers for the handler's
type, and a handler without one raises `TypeError`, naming it, when it is registered.

- A command or query handler is annotated with its reply type. `-> None` means no content (it answers `{}`).
- A stream handler is annotated with the type of its items: `AsyncIterator[T]`, `AsyncGenerator[T, None]` or
  `AsyncIterable[T]`.
- A subscription handler is annotated with the initial result's type, and `update=` names the class of the updates.
- The annotation is resolved when the app starts, in the module that defines the handler, so every name in it must be
  defined at module level (a class defined inside a function does not resolve). An annotation that cannot be resolved
  raises `snodra.InvalidContract`.

### Handler errors

A handler's error is answered `HANDLER_ERROR` unless it was raised with `snodra.Unauthenticated`,
`snodra.PermissionDenied` or `snodra.InvalidRequest`, which answer `UNAUTHENTICATED`, `PERMISSION_DENIED` and
`INVALID_REQUEST`. Raising `snodra.HandlerError(message, details={...})` attaches machine-readable details (JSON),
which only a `HANDLER_ERROR` carries.

### Guards

```python
# An anonymous caller is refused before the payload is decoded; a guard needs Settings.jwks_url.
@app.command_handler(guard=snodra.role("orders-admin"))
async def archive_order(cmd: ArchiveOrder) -> None:
    caller = snodra.current_caller()
    print("archived by", caller.subject if caller else "unknown")
```

`authenticated()`, `role()` and `caller_matches()` answer an anonymous caller `UNAUTHENTICATED`, before the payload is
decoded, and a caller they refuse `PERMISSION_DENIED`, once the payload is decoded. Every guard needs `jwks_url` and
`issuer` in `Settings`: registering a guarded handler without them raises `ConfigurationError`.

`message_matches(rule)` adds the decoded message to the rule: `rule(caller, message)` returns `True` for the calls it
allows, and a rule that raises refuses the caller. It applies to every request kind a handler serves — unary, streaming
and subscription, and the in-process answers — after the payload decoded and before the handler runs. The rule is a
plain function: an `async` one is a `TypeError`, and a rule written for another message class is refused when it runs.

`@app.query_handler(shared=True)` registers a query type as shared: many services may own it, and a `scatter_gather` asks every
instance of every owner. Every owner must register it shared. `@app.streaming_query_handler(shared=True)` shares a streaming type
the same way (its name goes to `Register.shared_query_types`): many services may own it, and a `stream` goes to one live
instance that owns it; a point query of the type is still refused with `INVALID_REQUEST`.

## Sending

Any service, including one that owns no handler, sends a command on the command bus, `app.commands.send` (to the one
instance that handles its type), and a point query on the query bus, `app.queries.send`:

```python
receipt = await app.commands.send(
    PlaceOrder(order_id="o-1", items=[Item(sku="sku-1", quantity=2)]),
    OrderReceipt,
    routing_key="o-1",
    timeout=3.0,
)

order = await app.queries.send(
    GetOrder(order_id=receipt.order_id),
    Order,
)
```

The options of a call:

| Option | Meaning |
|---|---|
| `timeout` | this call's timeout in seconds, sent as `Request.timeout_ms`; wins over `Settings.request_timeout`; with none, the hub applies the type's own timeout or its default |
| `routing_key` | commands of one type with the same key go to the same instance of the owning service, typically the aggregate id; queries, streams and scatter-gathers ignore it |
| `priority` | the request's priority (an integer), higher first while the target's queue at the hub is not empty; wins over `priorities` |
| `headers` | adds headers, which the handler sees in `MessageInfo.headers`; the names the library sets itself (`authorization`, `traceparent`, `tracestate`, `correlationId`, `correlation-id`, `snodra-schema-version`, `snodra-response-schema-version`, in any letter case) raise `ReservedHeader` |
| `retry` | this call's retry policy (`RetryPolicy(...)` or `False` for no retry); wins over `Settings.retry` |
| `initial_credit` | the credit window of a `stream` or `subscribe` (default 64) |
| `max_results` | ends a `scatter_gather` after `n` successful parts, a `stream` after `n` items, a `subscribe` after `n` updates |

A request sent while a handler runs carries that request's correlation id, its caller's token (see `forward_jwt`) and
its trace context. Outside a handler it carries a new correlation id.

While no hub can take a request (none connected yet, a hub restarting), the call waits for one within its timeout (5 s
without one), and only then fails with `NeverSent`. One deadline bounds the call: a request moved to another hub sends
its full timeout again, and no new hub is tried once that deadline has passed.

### Version headers

Every request the library sends carries two headers, **always explicit** (also for version 1), taken from the message
class: `snodra-schema-version` (the `version` of the request type) and `snodra-response-schema-version` (the version of
the response the call expects: the `result` of `app.commands.send`, `app.queries.send` and `scatter_gather`, the item of `stream`, the initial type of
`subscribe`; 1 for a response that is a list, `None` or a plain dataclass, and the version of `R` for `R | None`). They
are on the request in every mode (unary, scatter-gather, stream, subscription) and on the in-process path, where the
handler's `MessageInfo.headers` holds them. A command `send` that names no `result` expects what this instance's handler of the
command answers, else version 1. The hub routes a request only to an instance that serves exactly that contract
([Message contracts](/docs/library-authors/contracts/)), and the response version is the one the handler's return
annotation declares, so a caller and a handler that name the same reply type always agree.

The two names are **reserved**: `headers={"Snodra-Schema-Version": "2"}`, in any letter case, raises `ReservedHeader`
before anything is sent, on every call and on the in-process path alike.

### Requests answered in-process

A command, or a query that is not shared, of a type this instance handles itself is answered in-process: its handler
runs on the caller's task with no hub, no permit and no handler slot, also before `start`; once `shutdown` has drained the
handlers, such a call fails as `NeverSent` instead. It sees a fresh request id, the caller's `headers` and the
correlation id, and acts for the caller the hub path would carry
(the handled request's caller when `forward_jwt` is on; anonymous outside a handler or with it off). The routing key,
timeout, priority and retry do not apply, no request metric is recorded (the handler's span still is), and its errors
are those a hub would have relayed.
Setting `always_route_through_hub=True` (`SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB=true`) sends every request through a
hub, so a routing key keeps its instance affinity across the instances of the service. `scatter_gather`, `stream` and
`subscribe` always go through a hub. `Settings(hub_enabled=False)` (`SNODRA_SERVER_ENABLED=false`) turns the hub off
entirely: see [A service without a hub](#a-service-without-a-hub).

### A service without a hub

`Settings(hub_enabled=False)` (`SNODRA_SERVER_ENABLED=false`) runs the service without a hub: no stream is opened and no
address is needed (`hub_address=()` is accepted). Every command and point query of a type it handles itself is answered
in-process, a shared query type included (there is no hub to spread it over every owner), and a saga's command to one
of its own types is answered the same way. A type without a local handler fails as no handler (`HubError` with
`NO_HANDLER`), and a `scatter_gather`, a `stream` or a `subscribe` fails promptly with `NeverSent`: those always need a hub.
`await app.ready()` fails at once with `RuntimeError`, since nothing can acknowledge the registration.

`always_route_through_hub=True` together with `hub_enabled=False` is refused when the settings are built
(`ConfigurationError`), naming both options and their variables, whether they came from code or from the environment:
a service without a hub cannot route every request through one. The event side (outbox, processors, sagas, deadlines,
external sources) runs on its stores as with a hub. `snodra.testing.InMemory` uses this mode.

### Retries

Retries are opt-in: `Settings(retry=RetryPolicy())` for every call, or `retry=RetryPolicy(...)` per call. The
default policy is 3 attempts, 100 ms doubling up to 2 s, each wait jittered by +/-20 %. A command is retried only when
its handler never ran (`NeverSent`, `NO_HANDLER`, `RESOURCE_EXHAUSTED`); a query is also retried after an unknown outcome
(`OutcomeUnknown`, `TIMEOUT`, `HANDLER_DISCONNECTED`). Every attempt has a fresh request id and all attempts share one
time budget.

## The four query modes

| Mode | Asking | Serving | Answer |
|---|---|---|---|
| point | `app.queries.send` | `@app.query_handler` | one result from one instance |
| scatter-gather | `app.queries.scatter_gather`, `scatter_gather_stream` | `@app.query_handler(shared=True)` | the answers of every instance of every owner |
| streaming | `app.queries.stream` | `@app.streaming_query_handler` | many items, under the caller's credit |
| subscription | `app.queries.subscribe` | `app.subscription_query_handler` | an initial result, then updates until it is closed |

```python
# Serving a stream: an async generator whose yielded items go out under the caller's credit. Its annotation is the
# type of the items (from collections.abc import AsyncIterator).
@app.streaming_query_handler
async def list_orders(q: ListOrders) -> AsyncIterator[OrderReceipt]:
    for r in [OrderReceipt("o-1", 1250), OrderReceipt("o-2", 80)]:
        yield r

# Reading one: leaving the async with block cancels the stream at the hub.
async with app.queries.stream(ListOrders(), OrderReceipt) as items:
    async for r in items:
        print(r.order_id, r.total)

# Asking every instance of every owner of a shared query type.
gathered = await app.queries.scatter_gather(GetOrder("o-1"), Order, timeout=2.0)
print(len(gathered.parts), "answers from", gathered.targets, "targets")
```

- **Scatter-gather.** Partial answers are answers: a gather where some targets failed or timed out still succeeds, and
  `Gathered` says what was missing (`parts`, each with its `service`, `instance`, `value` or `error`; `failed`;
  `timed_out`; `targets`). `timeout` is the deadline of the whole gather. `scatter_gather_stream` yields each `Part` as
  it arrives instead: `async with app.queries.scatter_gather_stream(GetOrder("o-1"), Order) as parts:` then
  `async for part in parts:`; a failure of the whole gather is raised from the loop after the parts before it, the
  retry policy applies until the first part, and the counts are left out (use `scatter_gather` when they matter).
- **Stream.** `async with app.queries.stream(...) as items:` opens the stream, and `async for item in items:` reads each part.
  Leaving the block early, an item that does not decode, lost parts and task cancellation cancel the stream at the hub,
  so credit and tasks are released. A stream is retried only until its first item; after that nothing is retried, and a
  lost hub stream raises `OutcomeUnknown`. A handler waiting for credit longer than `stream_credit_timeout` (10 minutes)
  is ended with `TIMEOUT` and cancelled.
- **Subscribe.** Updates are hot: the hub relays them from the open on, up to the credit window.

```python
# Serving a subscription: the decorated name is the Updates that pushes to the open subscriptions.
@app.subscription_query_handler(update=OrderStatus)
async def watch_order(q: WatchOrder) -> OrderStatus:
    return OrderStatus(status="placed")

# emit, complete and fail run on the app's event loop
watch_order.emit(lambda q: q.order_id == "o-1", OrderStatus(status="shipped"))

# Following one:
async with app.queries.subscribe(WatchOrder("o-1"), OrderStatus, OrderStatus) as sub:
    print("initial:", sub.initial.status)
    async for u in sub:
        print("update:", u.status)
```

`app.subscription_query_handler(...)` is a decorator whose result is the `Updates[Q, U]` bound to the handler's name:
`emit(match, update)` reaches every open subscription whose match function returns `True` and returns how many it
reached; `complete(match)` and `fail(match, error)` end them. `emit`
runs on the app's event loop. A subscription takes no permit and no handler slot, bounded by `max_subscriptions`. The
`async with` block bounds the whole subscription: when it exits, the subscription is cancelled at the hub.

## Errors

A failed call raises one of:

| Error | Meaning |
|---|---|
| `HubError` | the hub's or the handler's answer, with `code` (`NO_HANDLER`, `TIMEOUT`, `HANDLER_DISCONNECTED`, `HANDLER_ERROR`, `UNAUTHENTICATED`, `INVALID_REQUEST`, `PERMISSION_DENIED`, `RESOURCE_EXHAUSTED`, `CANCELLED`), `message` and optional `details` (the handler's JSON, as bytes) |
| `NeverSent` | the request was written to no hub within the call's timeout (5 s without one): sending it again is safe |
| `OutcomeUnknown` | the request was written and no answer arrived: the handler may or may not have run |
| `LostParts` | a stream or gather lost parts that were already announced |
| `ReservedHeader` | a header name the library sets itself; nothing was sent |
| `DecodeError` | the payload could not be decoded as the requested result class |
| `asyncio.CancelledError` | the calling task was cancelled |

The library's own `TIMEOUT` is raised as `HubError` when no answer came within the hub's bound for the request plus 1 s.

## Identity

`snodra.current_caller()` returns the verified caller of the request being handled: `Caller(subject=..., roles=...)`.
It returns `None` for an anonymous caller and outside a handler. Without `jwks_url` and `issuer` in `Settings`, no
token is an identity: every caller is anonymous. A header that is not a bearer token, or a token that is not a signed
JWS, is answered `UNAUTHENTICATED` before the handler is looked up.

`snodra.current_message()` returns the current `MessageInfo(id=..., type=..., correlation_id=..., headers=...)`.
`roles_claim` sets where roles are read in the token, and `forward_jwt` controls whether outgoing requests carry the
handled request's token.

## Lifecycle

`snodra.App(settings)` builds an application and connects to nothing; it fails on missing or invalid settings. Then:

- `await app.start()` opens a connection to every hub and returns at once; each registers and reconnects on its own.
  No handler can be registered after it.
- `await app.ready(timeout=None)` waits until **every** hub acknowledged the registration; one hub being enough to
  serve is not enough here, so a configured hub that is down holds the wait until the timeout. A hub that refuses the
  registration while waiting ends it at once with `RegistrationRejected`, whose `rejection` is the hub, its code and its
  reason (a token failure included). Once the app was shut down, the wait fails at once with `RuntimeError`: nothing can
  ever acknowledge the registration. Call it after `start()`: before it nothing has connected yet, so it waits to the
  timeout. A refusal kept from an attempt a hub has since acknowledged is cleared when this instance processes that
  ack, so a call made in that window can report the previous refusal.
- `await app.run()` starts, serves until SIGTERM or SIGINT (or task cancellation), then shuts down within 15 s.
- `await app.shutdown(timeout=15.0)` leaves the hubs in order: an empty registration so requests route elsewhere at
  once, then ends every subscription served here, then drains handlers in flight (at most 5 s), then half-closes each
  stream. A handler that ignores cancellation outlives `shutdown`: the library cannot force a task to stop, so it
  logs a warning and stops waiting for it.
- `async with app:` starts the app on entry and shuts it down on exit.
- `app.hub_ids()`, `app.rejection` and `app.subscriptions_served` report the state of the connections.

### Hub notices

A hub with the `snodra-catalog` add-on writes a `Notice` on an instance's stream when a contract the instance sends,
serves or consumes is deprecated (`DEPRECATED`) or breaks its type's compatibility policy (`INCOMPATIBLE`); see
[the protocol](/docs/server/protocol/). A notice is informational: the instance keeps working. On every notice, before
the `RegisterAck` as after it, the library

- logs it at WARN on the `snodra._connection` logger, once per (kind, type, payload version, response version, event)
  per stream session (the hub itself sends a contract's notice at most once per session per hour), with the hub id, the
  contract and the hub's message: `Hub hub-1 sent a deprecated notice for orders.PlaceOrder v1 (response v1): use v2
  (retires at 2027-03-01T00:00:00.000Z)` (no `retires at` without a retirement date; an event contract reads
  `event orders.OrderPlaced v3`);
- counts it with `Telemetry.notice_received(kind, type_)` (added in 0.23.0: a `Telemetry` of your own that subclasses
  `NoTelemetry` counts nothing until it implements it, one that does not gets one warning for the missing hook), which
  `Observability` exports as `snodra.hub.client.notices` (Prometheus `snodra_hub_client_notices_total`): `kind` is
  `deprecated`, `incompatible` or `unknown` (a kind a later hub added, never an error), `type` the contract's message
  type;
- hands it, as a frozen `snodra.Notice` (`kind`: a `snodra.NoticeKind`, `DEPRECATED`, `INCOMPATIBLE` or `UNKNOWN`, a
  `StrEnum` whose value is the label; `type`, `payload_version`, `response_version` (0 for an event contract), `event`,
  `message`, `retire_at` (a UTC `datetime`, `None` for none or for a date past year 9999), `hub_id` (the hub's
  `RegisterAck.hub_id`; its address before the ack)), to the callback given as `App(on_notice=...)`:

```python
def on_notice(n: snodra.Notice) -> None:
    if n.kind is snodra.NoticeKind.DEPRECATED:
        print(f"{n.type} v{n.payload_version} is deprecated: {n.message}")
        if n.retire_at is not None:  # None: no retirement date
            print(f"it retires at {n.retire_at.isoformat()}")


app = snodra.App(settings, on_notice=on_notice)
```

The callback is a plain function (an `async def` one, or an object whose `__call__` is `async def`, is refused with
`ConfigurationError`). It runs one notice at a
time, in arrival order over every hub, on a thread of the library (`snodra:notices`), never on the event loop: a slow
callback holds up only the notices behind it, and one that raises is logged at WARN with its traceback and the next
notice is delivered as usual. To touch asyncio objects from it, use `loop.call_soon_threadsafe`. `app.shutdown()` waits
at most 1 s for the notices still queued, after the streams closed; past it no callback starts (one already running is
not interrupted) and the rest are dropped, logged at DEBUG with their count.

### Connection status and declared contracts

`app.auth_status` reads how the instance authenticates to the hubs and the health of that credential. It is cheap
enough for a health endpoint and holds no token, secret or key: the kind, an access token's expiry and last fetch
error, how many fetches ended with a token or a failure, the credential refreshes written to the streams, and a client
certificate's fingerprint, end and rotations.

```python
status = app.auth_status
print(status.kind)              # "none", "token", "jwt" or "certificate"
print(status.token_expires_at)  # an access token's end, in seconds since the epoch
print(status.last_token_error, status.token_fetches, status.credentials_refreshes_sent)
if status.kind == "certificate":
    print(status.certificate_fingerprint, status.certificate_not_after, status.certificate_rotations)
```

`app.handlers_in_flight` counts the handlers of hub requests running now, over every hub;
`await app.handlers_idle(timeout=None)` waits for them to end (`TimeoutError` after the timeout).

`app.contracts()` returns what the app declares to the hubs, before or after `start()`, sorted by type: one
`MessageContract` per handled type (`type`, `kind`, `version`, `schema`, `response_schema`) and one `EventContract` per
consumed event type (`type`, `version`, `schema`). `kind` is `"command"`, `"query"`, `"streaming-query"` or
`"subscription-query"`; the schemas are the JSON Schema documents every `Register` carries.

```python
contracts = app.contracts()
for message in contracts.messages:
    print(message.type, message.kind, message.version, message.schema["title"])
for event in contracts.events:
    print(event.type, event.version)
```

The saga failure notice `snodra.SagaCommandFailed` is dispatched inside the instance, so it has no event contract; with
`sagas_enabled=False` the events only a registered saga consumes are left out, as they are from every `Register`. A
schema that cannot be generated, or two consumers of one event type that disagree, raises `InvalidContract` there, as
it would fail `start()`.

### Several hubs

An instance opens one stream to every hub it is given, each with the identical registration, and knows a hub by its
`RegisterAck.hub_id`. A second address that answers a hub id already served is parked and takes over if the first goes
away. With one `dns:///name:port` target, every address is a hub, resolved again every 30 s: an address that leaves the
answer is drained and closed, a new one is connected.

A unary request a hub answers `NO_HANDLER` goes to the other live hubs in turn, with the same id and its full timeout;
a hub that declined or did not take the request is not tried again in the same call. When every live hub declined, the
last `NO_HANDLER` is the answer at once; when the call's deadline passes with a live hub still untried, it fails with
`NeverSent`. Without a routing key, the next untried hub is picked as `untried[shared_counter % len(untried)]`, one
counter shared by every call.

## Telemetry

The core only defines an interface (`snodra.Telemetry`) and defaults to `snodra.NoTelemetry()`. The separate package
`snodra-messaging-observability` implements it on the OpenTelemetry API:

```python
from snodra_observability import Observability

app = snodra.App(
    settings,
    telemetry=Observability(),  # uses the global providers; or meter_provider, tracer_provider, propagator
)
```

```sh
pip install snodra-messaging-observability~=0.23.0
```

One `Observability` serves one `App`. The library exports the hub client's, the outbox's, the event processors', the
dead letters', the sagas' and the idempotent handlers' metrics below. Through an OTLP to Prometheus pipeline the dots
become underscores, a unit `s` adds `_seconds` and a counter `_total` (`snodra_events_consumed_total`,
`snodra_outbox_oldest_age_seconds`, `snodra_event_handler_duration_seconds_bucket`, `snodra_saga_events_total`).

| Instrument | Kind | Labels |
|---|---|---|
| `snodra.hub.client.request.duration` | histogram, s | `kind`, `type`, `outcome` |
| `snodra.hub.client.handlers.in.flight` | gauge | |
| `snodra.hub.client.connected.hubs` | gauge | |
| `snodra.hub.client.token.fetches` | counter | `result` |
| `snodra.hub.client.certificate.rotations` | counter | |
| `snodra.hub.client.credentials.refreshes.sent` | counter | |
| `snodra.hub.client.notices` | counter | `kind` (`deprecated`, `incompatible`, `unknown`), `type` ([Hub notices](#hub-notices)) |
| `snodra.outbox.published` | counter | `outcome` (`ok`, `failed`) |
| `snodra.outbox.pending` | gauge | |
| `snodra.outbox.oldest.age` | gauge, s | |
| `snodra.events.consumed` | counter | `processor`, `type`, `outcome` |
| `snodra.event.handler.duration` | histogram, s | `processor`, `type` |
| `snodra.processor.state` | gauge | `processor`, `state` |
| `snodra.processor.lag` | gauge | `processor`, `segment` |
| `snodra.dead.letters` | gauge | `processor` |
| `snodra.sagas.started` | counter | `type` |
| `snodra.sagas.ended` | counter | `type` |
| `snodra.saga.events` | counter | `type`, `outcome` (`handled`, `no_match`, `conflict`, `parked`) |
| `snodra.sagas.active` | gauge | `type` |
| `snodra.saga.dispatch.pending` | gauge | |
| `snodra.saga.command.failures` | counter | `type`, `reason` |
| `snodra.deadlines.fired` | counter | `name` |
| `snodra.deadlines.due` | gauge | `name` |
| `snodra.external.calls` | counter | `handler`, `outcome` (`succeeded`, `replayed`, `failed`, `retryable`, `unknown`) |

The request duration covers a command or point-query `send` from the call to its result, retries included; a call its caller cancels,
a call its options refuse and a call answered in-process record no metric. Both histograms have the buckets 0.001,
0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30 and 60 seconds.

- **Outbox.** Every send attempt of the relay counts once, `ok` when the event store took the event, else `failed` (a
  refusal, a failure, no answer within the send timeout, or a send the shutdown cut); both series exist at 0 from the
  relay's first count of the outbox. The relay counts the outbox after a poll, at most every 5 seconds: the entries
  neither sent nor given up, whichever instance holds them (`pending`), and the age of the oldest of them
  (`oldest.age`, 0 when none). It counts only for a telemetry that asks for it, whose `counts_outbox` is true, as
  `Observability`'s is: counting costs two message store queries every 5 seconds, and a `Telemetry` of your own that
  does not ask (a tracing-only one, or a `NoTelemetry` subclass) never triggers them. An instance whose relay is off
  (`outbox_enabled=False`) has no outbox gauges.
- **Consumed events.** Each record counts once per processor at its final outcome: `handled` (its handlers ran, or
  the default processor's sagas took it, even when its marker existed), `duplicate` (its marker existed and no saga
  takes it, or its own dead letter existed), `skipped` (a type the processor does not handle, or another version of
  one it does), `failed` (given up without a dead letter: an exhausted or invalid record in mode `log`) or `parked`
  (taken by the dead letters, in
  mode `collection` or `event-store`). `type` is the record's type when the processor handles it, else `other`, a
  record without a type included, so the label set stays bounded. A record left unacknowledged for a redelivery, or
  cut by a stop, counts nothing until it comes back. Each attempt of a processor's handlers for a delivered record
  (its transaction, marker and handlers) is timed into `snodra.event.handler.duration`, whether the handlers ran,
  failed or found the marker.
- **Processors.** Sampled every 5 seconds from the status the instance reports to the hubs, for every processor it
  started: `state` is 1 for the current one of `starting`, `running`, `paused`, `failing` and `stopped` and 0 for the
  others; `lag` has one series per segment assigned here whose lag is known (0 means caught up), and a segment that
  leaves the assignment reads 0 at the next collection, then its series ends; `dead.letters` is the processor's letter
  count in mode `collection`, 0 in the other modes. With several metric readers on one meter provider, only the
  reader that collects first sees a departed segment's 0.
- **Sagas.** `type` is the saga type's name. An instance an event creates counts `started`, one an event or a
  deadline ends counts `ended`, once the handling committed. Each handling of an event by a saga type counts one
  `snodra.saga.events`: `handled` (applied to an instance, or one started), `no_match` (no live instance matched and
  the event starts none), `conflict` (an attempt lost a race for an instance, its start key or its marker: one per
  lost attempt; the last is then parked) or `parked` (its attempts failed and it was parked); a duplicate counts
  nothing. A deadline whose handler ran counts `snodra.deadlines.fired` under its name, once its handling committed.
  `snodra.saga.command.failures` counts a `SagaCommandFailed` nothing in the service handled (no saga took it and no
  ordinary handler handles it) or whose delivery was given up, `type` the failed command's type and `reason` its
  stored reason (`NO_HANDLER`, `DENIED`, `INVALID`, `FAILED`, `UNKNOWN_OUTCOME`, `EXHAUSTED`); a saga's event that
  cannot be published (not a JSON object, a malformed recorded version, or refused by the outbox) counts there too,
  under the event's type with `INVALID`, and one given up for a store failure the relay does not retry under its
  reason. The saga counters have no description, and a series starts with its first count.
- **Saga gauges.** In an instance with saga types, the live (not ended) instances per saga type (`sagas.active`,
  every saga type of the service included, at 0 when it has none) and the commands and events saga handlers recorded
  that the relay has not dispatched yet (`saga.dispatch.pending`) are counted in the message store at once and then
  every 15 seconds, whichever instance holds them; the scheduled deadlines past their due time per name
  (`deadlines.due`) are counted after a poll of the deadline scheduler that found nothing more to fire, and at most
  every poll interval while it keeps firing. A type or a name counted once keeps its series, at 0 when it has
  nothing. The library counts only for a telemetry that asks for it, whose `counts_sagas` is true, as
  `Observability`'s is: counting costs two store queries every 15 seconds and one after a deadline poll (every second
  by default), and a `Telemetry` of your own that does not ask never triggers them. An instance without sagas has no
  saga gauges.
- **Idempotent handlers.** Each call of an `idempotent_command_handler` or `idempotent_event_handler` counts one
  `snodra.external.calls`, `handler` the handler's registered name (its function's qualified name without
  `<locals>.`, such as `Payments.charge`, or the handled message's type for a callable that has none): `succeeded`
  (the body ran and its success was recorded), `replayed` (the stored reply of an earlier success was returned),
  `failed` (the body failed for good, or a stored failure was returned), `retryable` (the body asked for a later
  attempt, another call of the key is in flight, or a de-duplicating partner's success could not be recorded) or
  `unknown` (the external system may or may not have acted, a panic included). A call whose record could not be
  written before its body, whose body was cancelled, or whose reset or `FAILED` could not be written counts nothing.

The gauges are read from memory at each collection, never from a store. The instrumentation scope is `snodra`. A
request a handler serves gets a server span named after the message type, a child of the request's `traceparent`, and
the requests the handler sends carry its trace context.

A `Telemetry` of your own receives the same reports: `notice_received(kind, type_)`, `outbox_published(outcome)`,
`event_consumed(processor, type_, outcome)`, `event_handled(processor, type_, seconds)`, `saga_started(type_)`,
`saga_ended(type_)`, `saga_event(type_, outcome)`, `deadline_fired(name)`, `external_call(handler, outcome)`,
`saga_command_failure(command_type, reason)`, and through `observe_gauges(read)` a `snodra.Gauges` with
`outbox_counted`, `outbox_pending`, `outbox_oldest_age`, `processors` (one `snodra.ProcessorGauges` per started
processor: `processor`, `state`, `lag` per assigned segment with `-1` when unknown, and `dead_letters`),
`sagas_counted`, `sagas_active`, `saga_dispatch_pending` and `deadlines_due`. `read` may be called from the exporter's
thread; it takes no lock and reads no store. A telemetry that does not subclass `NoTelemetry` and lacks a hook gets
one warning per missing hook, which is then not called; a missing `counts_outbox` or `counts_sagas` reads as false.

## Events

An event is a message type like a command or a query: a class decorated with `@snodra.message_type("...")` (a
dataclass or Pydantic model), whose payload is serialized as a JSON object. `app.events.publish` builds it and appends it to
the service's outbox, for example
`await app.events.publish(OrderPlaced(order_id=cmd.order_id, total=cmd.total), key=cmd.order_id)`.

`publish` needs the message store and the event store ([Add-ons](#event-stores-and-message-stores)); without them the
first call raises `ConfigurationError`, naming the missing add-on. It returns once the entry is appended, not when the
event reaches the event store. The event's type is the class's `@message_type` name, its id a fresh UUID, its timestamp
the creation time in UTC, and `key` is its order key (an empty key is a key; without `key` the event has none). A
payload that is not a JSON object, or that is invalid, raises `InvalidMessage` and nothing is appended.

### Event headers

Every published event carries the first six headers and `snodra-schema-version`; `traceparent` is added when the work
that published it carries a trace context. `publish` stores the correlation id, the user id and the trace context in the outbox; the relay adds
the type, id, timestamp and source from the entry, so a store never holds a stale copy of them.

| Header | Content |
|---|---|
| `type` | the event's type name, for example `orders.OrderPlaced` |
| `id` | the event's id (a UUID): the key of every duplicate check |
| `correlationId` | the correlation id of the message being handled when the event was published; a new UUID when there is none |
| `timestamp` | when the event was created, RFC 3339 in UTC with milliseconds (`2026-10-28T14:03:22.000Z`) |
| `source` | the publishing service's name, not the event store's source |
| `userId` | the acting user's id: the verified caller's subject, or the userId of the event being handled; empty for a system event. A token never crosses into an event |
| `traceparent` | the W3C trace context of the work that published it, when that work carries one |
| `snodra-schema-version` | the `version` of the event type, always explicit (`EventHeaders.SCHEMA_VERSION`); an event a saga publishes carries the version recorded with it |

`snodra.EventHeaders.ALL` lists the seven names in order; `SCHEMA_VERSION` is not one of them. Outside any handling an event has no traceparent and its
correlation id is a fresh UUID.

### The outbox and the relay

`publish` appends in the transaction bound to the current context: the one `async with store.transaction():` began,
the service's own transaction bound with the SQL add-on's `conn=` or the MongoDB add-on's `session=`, or a short
transaction of its own when no transaction is bound. A rolled-back transaction leaves no event. A committed one leaves
an entry the relay will publish.

Every instance runs one relay unless `Settings(outbox_enabled=False)` (`SNODRA_OUTBOX_ENABLED=false`):

- **Claimed under a lease.** A relay claims pending entries in `(created_at, seq)` order, up to the batch size, and
  holds them for the lease (`SNODRA_OUTBOX_LEASE_MS`, 2 minutes by default). A crashed relay's entries are claimed
  again once its lease has passed; nothing is lost.
- **Sent one after the other.** The relay publishes an entry, then marks it sent. A crash between the two publishes
  the event again after the lease, and consumers skip the duplicate by its marker.
- **Order per key, per relay.** Events with one key reach the event store in publish order while one relay sends
  them. Several relays can claim different batches, so batches of different instances are not ordered against each
  other; run the relay on one instance (`Settings(outbox_enabled=False)` on the others) when the order of everything one
  instance publishes must hold.
- **Failures.** An event the store rejects for good (`Rejected`) is given up at once; another failure counts an
  attempt and ends the batch, so the next claim retries that entry before the later ones. After
  `SNODRA_OUTBOX_MAX_ATTEMPTS` sends the entry is marked failed and logged.

### Event handlers

`@app.event_handler` registers a handler of the event type annotated on its first parameter;
`@app.event_handler(processing_group="...")` puts it in a named processor. As for the other handlers, registration happens
before `start` (or `run`) and an error is raised at once or during startup.

A handler runs inside the processor's transaction, together with the event's processed-event marker:

1. the store records the marker (`processor:<processor>:<eventId>`) in a transaction;
2. a marker that exists already means the event is a duplicate: no handler runs and the record is acknowledged;
3. every handler of the type, in registration order, runs in the same transaction (an error in one fails the record);
4. the transaction commits, and only then the record is acknowledged.

So the handler's own writes and the marker commit together, and a record that comes again after a crash is skipped
instead of handled twice. An event type the processor has no handler for is acknowledged and runs nothing. A record
without a `type` header, or whose payload is not a JSON object for a type the processor handles, can never be handled:
in mode `collection` it is parked as an `INVALID` letter, in `event-store` it is published to the dead-letter source,
and in `log` it is logged and skipped. A payload that does not decode as the handler's type is not retried either: in
`collection` it is parked as a `HANDLER_FAILED` letter with `InvalidMessage` as its error type, and in the other modes
it is published or logged like any other exhausted record. A handler that fails is tried up to
`SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` times (5 by default), the first included, one second apart; after that the record
becomes a dead letter, according to [`dead_letter_mode`](#dead-letters). A subscription that fails is reopened after
1 s, doubling up to 30 s, and the wait starts over after a delivery or a subscription that lived 30 s.

An event handler that calls an external system is registered with `@app.idempotent_event_handler`, so its body runs
once per key whatever the redeliveries ([Idempotent event handlers](#idempotent-event-handlers)).

### Event versions

A service consumes **one version** of an event type: the `version` of the event class its handlers take (the class of
its sagas, in `default`). Two handlers of one type in one processor with different versions raise
`snodra.InvalidContract` when the second is registered, naming both, and the contracts the app declares to a hub
refuse two consumers of one type that disagree, in any processor or saga, before it connects. After the interest check, a record whose
`snodra-schema-version` header names **another version** is acknowledged and skipped, before its payload is read: it is
counted by the processor (`consumer.skipped_total`), never retried and never dead-lettered, and the position advances,
so a newer publisher and an older consumer coexist. Each skipped record is logged at debug, and the first skip of a
processor, type and version at info. An **absent** header reads as version 1. A **malformed** one (not `[1-9][0-9]*`
within an unsigned 32-bit integer) is an `INVALID` record, parked like any other. The order is: the type, the interest,
the version, then the payload.

An event an external source or a webhook ingress takes in carries the version of the class it is translated into,
whatever header the partner sent.

An event handler has no caller: `current_caller()` is `None` (an event carries a user id, never a token).
`current_message()` returns the event's id, type, correlation id and headers. What the handler publishes carries that
correlation id, that user id and its trace context.

### Processors

| Processor | Registered with | Subscription | Markers |
|---|---|---|---|
| `default` | `@app.event_handler` without `processor` | `<prefix>.default` | `processor:default:<eventId>` |
| `<name>` | `@app.event_handler(processing_group=name)` | `<prefix>.<name>` | `processor:<name>:<eventId>` |

The prefix is the service name unless `Settings.subscription_prefix` (`SNODRA_EVENTS_SUBSCRIPTION_PREFIX`) sets one; a
changed prefix is a new subscription, which starts from the earliest position.

A processor name matches `[a-z0-9][a-z0-9-]{0,47}` (at most 48 characters) and is never `default`. One event type in
two processors reaches both, each in its own transaction and marker family: a failure in one does not affect the
other. Every instance of a service that registers a handler for a processor reads that subscription; the instances
share its segments, so a segment is read by one instance at a time.

Naming `processing_group="default"` explicitly is refused (`ValueError`): leave `processing_group` out to register in
the default processor.

**A new processor reads from the beginning of what the event store keeps.** Moving a handler from `default` to a
named processor, or adding a handler of an event type that has history, runs it over every event still in the store's
retention: the new subscription and its marker family are new. That is what a projection wants when it can rebuild;
a handler with effects outside the database repeats every one of them. Leave such a handler in `default`, or move the
new subscription to the end of the source before you deploy it with the event store's own tooling (for Kafka, reset
the consumer group `<prefix>.<name>` to `latest` while it has no member).

`Settings(consumer_enabled=False)` (`SNODRA_EVENTS_CONSUMER_ENABLED=false`) stops the instances reading event subscriptions,
for a tool that only publishes.

## Processor status

Every status report (`SNODRA_SERVER_STATUS_INTERVAL_MS`, 5 s by default) carries one `ProcessorStatus` per processor
that has started on this instance, and the whole list every time. The status is built from memory and never waits on
the event store, the message store or a handler, so it cannot delay a tick or a consumer. The hub shows it in its
topology, `GET /api/v1/processors` and the dashboard's Processors page; this library has no local status method.

| Field | Content |
|---|---|
| `name`, `subscription`, `source` | the processor, its subscription `<prefix>.<processor>`, and the event store's source |
| `state` | `PROCESSOR_STOPPED` while its consumer does not run (stopping, or out of its subscription for a reset, with `operation_id` set); else `PROCESSOR_PAUSED` while [paused](#pause-and-resume); else `PROCESSOR_FAILING` for 60 s after a record exhausted its attempts, a letter could not be parked or the subscription reported an error; else `PROCESSOR_STARTING` before the first assignment and between a `Revoked` and the next `Assigned` (an empty assignment counts as assigned: such an instance is running); else `PROCESSOR_RUNNING` |
| `segments` | the assignment, sorted by `segment_order`; per segment `position` (the next position this instance delivers), `committed` (after its last acknowledgement), `head` and `lag` (`committed` to `head`, `position` to `head` without a commit; `-1` when unknown, never negative otherwise), and `replay_until` while an open replay range has not been passed |
| `processed_total`, `failed_total` | records whose delivery completed, a skipped duplicate included, and records that exhausted their attempts, since start (`SEQUENCED` and `INVALID` letters count in neither) |
| `dead_letters` | the store's dead-letter count at start, every 30 s and right after this instance parked a letter; `0` unless the mode is `collection` |
| `last_error`, `last_error_at_ms` | the last failure's error message, never the payload, cut at 512 bytes (a handler's exception class is prefixed, `TypeError: ...`; a subscription or park failure is plain text) |
| `event_types`, `dead_letter_mode` | the types with a handler in the processor, sorted; the [dead-letter mode](#dead-letters) |
| `operation_id` | the reset operation holding the processor's lock, empty when none |
| `replaying` | an open replay range on this instance's subscription has not been passed |
| `event_store`, `capabilities` | the event store's `name` and `capabilities`, distinct and sorted, each within the protocol's 64-byte name bound |

## Processor control

The hub is the control plane: its dashboard and HTTP API pause, resume and reset a processor on every instance, and
work its dead letters (see [the hub's processor control](/docs/server/processor-control/), which owns the routes and
the write credential). The hub keeps nothing. Each processor's pause, reset lock and replay ranges live in the service's
message store, in the processor-control port, which every instance reads once at start and then every 5 s; a
`ControlRequest` is only the fast path, and an instance that missed one converges on its next poll.

Every request is handled off the hub stream's read loop — the read loop only queues it, so heartbeats and request
dispatch keep flowing — one at a time per processor, in arrival order, and answered with **exactly one** `ControlReply`
carrying the request's `control_id`, on the stream the request arrived on (a reply for a stream that is gone is
dropped). An unknown action is `CONTROL_REFUSAL_INVALID`; a processor this instance does not run is
`CONTROL_REFUSAL_UNKNOWN_PROCESSOR`; an exception inside an action is `CONTROL_REFUSAL_FAILED`. Every action is logged at
INFO with its control id, processor, action and result. The actions are `pause`, `resume`, `reset_prepare`,
`reset_execute`, `reset_finish`, `dead_letter_list`, `dead_letter_retry`, `dead_letter_retry_all` and
`dead_letter_discard`; a refusal is one of `INVALID`, `LOCKED`, `NOT_PREPARED`, `SUBSCRIBERS_ACTIVE`,
`RESET_HANDLER_FAILED`, `UNKNOWN_PROCESSOR`, `NOT_FOUND`, `UNSUPPORTED` or `FAILED`, with a message cut at 512 bytes.

A renewal of the operation an execute holds and a `dead_letter_list` are answered beside the execute, never behind it
(the hub renews every 10 s and waits at most 10 s for an answer). A dead-letter change (`retry`, `retry_all`, `discard`)
during an execute is refused `LOCKED` at once, so it cannot race the reset handlers and the marker deletion.

### Pause and resume

A pause is written to the message store first, with the request's control id as its author (`local` for a local
write), and then applied here: the processor's subscription stops delivering **without leaving it** (the event store
keeps the assigned segments, and a record handed out before the pause comes again on the resume), and the status reads
`PROCESSOR_PAUSED`. A resume clears the stored pause and delivers from where it stopped. The state is idempotent, so a
repeated pause is not an error.

From code, `await app.processor_control.pause("orders")` and `await app.processor_control.resume("orders")` do the same
with `local` as the author: the write goes to the message store first (bounded at 5 s, `TimeoutError`), then applies here, and the
other instances follow within a poll; a reconnect to the hub does not undo it. Pauses from code and from the hub mix
freely: the last write wins and names its author. Both raise `RuntimeError` before `App.start` and once the shutdown
began, and `snodra.NotRunHere` (a `ValueError`) for a processor this instance does not run.

A processor that starts while the stored state says paused starts paused; it reads the state before it subscribes, so a
pause is never missed between a restart and the first poll. A service with event handlers or sagas needs the message
store's processor-control port and, in dead-letter mode `collection`, its dead-letter port: a store without either fails
`App.start` naming the port and the store, never leaving processors unpaused or acknowledging a record it cannot park.

A pause stops subscription delivery only: dead-letter actions keep working (a retry runs the handler directly), and the
status tick, the control workers and the rest of the library are unaffected. A reset lock is separate from a pause: a
reset leaves the processor stopped, and the finish resumes consumption still paused if it was paused before.

## Reset and replay

A reset moves the subscription of a processor to a new position as a **leased operation**, in three control actions.
The state lives in the message store's `processor_control` state (the `snodra_processor_control` table in SQL, the
`processor_control` collection in MongoDB, one row or document per processor): its pause, its operation
`{id, kind: "reset", lease_until, prepared_at}`, and its open replay ranges. `ProcessorControlStore` is the port
(`get`, `set_paused`, `lock`, `extend`, `release`, `expire`, `set_replay`, `remove_range`), and
`ProcessorControlState`, `ControlOperation` and `Locked` are its values; every write is a write of its own, outside any
transaction.

A replay reads the old records again, and the [version rule](#event-versions) applies to each of them: after a type
changed version, a replay or a reset skips the records of the older version (acknowledged, counted as skipped, their
handlers not run). A service consumes one version of an event type, so to migrate either publish the changed shape
under a new event type name and consume that, or finish consuming the older records before the new version is
deployed.

1. **Prepare.** `reset_prepare` takes the processor's lock for the operation id until the requested lease (at least
   1 s) and leaves the subscription: the consumer finishes the record in hand and stops reading, and the status reads
   `PROCESSOR_STOPPED` with `operation_id`. The stop is bounded at 8 s from the request's arrival: a record's handler
   still running at 5 s is cancelled (its transaction rolls back, the record is unacknowledged and delivered again), and
   a prepare that still cannot stop answers `FAILED` ("the subscription did not stop within 8s: ...") and keeps the
   lock. A control poll stopping a processor for a foreign lock uses the same bound, and a reader left behind is never
   joined by a second one. Preparing the same operation again renews its lease; another operation
   holding an unexpired lease is `CONTROL_REFUSAL_LOCKED`, and an operation that already ended on this instance is
   `CONTROL_REFUSAL_NOT_PREPARED`. An instance that starts, or polls, while a foreign lock it was not prepared for is
   unexpired keeps out of the subscription too.
2. **Execute.** `reset_execute` must be answered by the instance that prepared the operation (`NOT_PREPARED`
   otherwise). The event store's admin plans the target per segment; a plan with members still reading is
   `CONTROL_REFUSAL_SUBSCRIBERS_ACTIVE` and nothing changes. Then, in this order: the processor's reset handlers (only
   when something replays), the deletion of its stage-1 markers in the ranges, the ranges written to the state, a
   second check that no instance reads the subscription, and the commit of the new positions. The execute renews its
   lease every 10 s (at most a third of it) and refuses with `FAILED` "lease lost: ..." after 120 s or when the lease
   cannot be renewed, before moving anything more. Its reply (`ResetDone`) carries the ranges, the markers deleted and
   the number of reset handlers that ran.
3. **Finish.** `reset_finish` releases the lock, remembers that the operation ended on this instance and consumes
   again, still paused if it was paused before. A finish for an operation nothing holds is OK (it never claims to have
   released a lock); another operation's lock is `NOT_PREPARED`. A late renewal after the finish never takes the lock
   again: an operation that ended here (finished, aborted, its lease passed or its lock lost) is remembered for at
   least `max(2 x lease, 60 s)`, at most a day, and a prepare or renewal of it is refused `NOT_PREPARED`.

A hub that dies mid-reset stops renewing: the lease passes, and every instance releases the operation on its next poll
(`expire`) and consumes again by itself; an execute in flight gives up at its limit and refuses. A refusal after the
reset handlers ran is **not "nothing changed"**: their effects stay, and the message says what else happened, for
example `reset handlers ran (2), 37 markers deleted, replay ranges written, positions not moved: retry the reset`.

**Targets.** `Earliest()` moves every segment to its first position (everything the event store still keeps is a
replay); `Latest()` moves it to its head (nothing is replayed); `Timestamp(timestamp_ms)` to the first position
appended at or after that time (else the head); `Positions((segment, position), ...)` moves the listed segments, each
once, and leaves a segment it does not list at its committed position. An unknown segment or a position past the head is
`INVALID`. These are the same values the hub's reset target carries; an add-on's `EventStoreAdmin.plan(target)` returns
one `ReplayRange` per segment it addresses.

**Ranges and replay.** A `ReplayRange(source, segment, start, until)` means the records of `segment` at positions
`start` (inclusive) to `until` (exclusive) are a replay; `start` is the target, `until` the subscription's committed
position before the reset (empty when it had none). Only a range with `until` set and `start` before it replays
anything; `latest` makes none. In a replay the processor's handlers run again except those registered with
`replay=False`, the stage-1 marker is still recorded (and the record acknowledged), and the sagas are never run.
The range closes once the committed position of a segment this instance holds (or its next
position while nothing is committed) reaches its `until`: the instance removes it from the state, and the status stops
showing `replaying`; another instance's range is left to that instance. A reset never touches the dead letters.

```python
# Once per reset that replays anything, on the instance that executes it, before any marker
# or position moves. An exception stops the reset with RESET_HANDLER_FAILED; the handlers
# that ran have run.
@app.reset_handler("orders")
async def clear_orders(reset: snodra.ResetContext) -> None:
    if isinstance(reset.target, snodra.Earliest):
        await orders.delete_all()   # the projection is rebuilt from the replay

# Never again in a replay: an effect outside the database.
@app.event_handler(processing_group="orders", replay=False)
async def on_order_placed(event: OrderPlaced) -> None:
    await mail.confirm(event)
```

`@app.reset_handler` takes the `default` processor; `@app.reset_handler("orders")` a named one, and the name matches
`[a-z0-9][a-z0-9-]{0,47}`. A reset handler whose processor has no event handler (and, for `default`, no saga) fails
`App.start` naming the processor and the handler, as it would never run. The function is an `async def` taking a
`ResetContext` or nothing, and the handlers of a
processor run in registration order. Registration happens before `start` (`RegistrationClosed` after it), and a
function that is not such an `async def` raises `TypeError`. `ResetContext` is `(processor, operation_id, target,
ranges)`; `ranges` is never empty when the handlers run. `replay=False` is an argument of
`@app.event_handler`/`@app.event_handler(...)`, alongside `processing_group=`.

## Dead letters

A record a processor cannot handle is kept, not only logged. `Settings.dead_letter_mode`
(`SNODRA_EVENTS_DEAD_LETTER_MODE`) chooses where it goes:

| Mode | What happens | Sequenced per key | Hub control |
|---|---|---|---|
| `collection` (default) | parked in the message store's dead letters (`dead_letters` in MongoDB, `snodra_dead_letters` in SQL), then the record is acknowledged | yes | list, retry, retry-all and discard |
| `event-store` | published to the event store's dead-letter source `<source>.dlt` (`dead_letter_source(source)`), which needs `Capability.NATIVE_DEAD_LETTER`; the record is acknowledged once the store took it. **The topic or stream must exist** | no | none (the destination is the operator's) |
| `log` | logged (never the payload) and skipped | no | none |

Mode `collection` is the default: a store without the dead-letter port fails `App.start` naming the port and the store.

The three reasons, per processor and stage 1 only:

- `DeadLetterReason.HANDLER_FAILED`: the processor's handlers failed on every attempt (`attempts` is the invocations
  made; one for a payload the type cannot be read from). It blocks its key.
- `DeadLetterReason.SEQUENCED`: the record's key has an earlier letter in this processor; it is parked without running
  the handlers, and `blocked_by` names the key's head letter. A record without a key is never sequenced. It blocks its
  key.
- `DeadLetterReason.INVALID`: no `type` header, a value that is not a JSON object for a type the processor handles, or a
  `snodra-schema-version` header that is not a version. It blocks nothing and can only be discarded. A type no handler
  of the processor knows, and a record of another version of a type it handles ([Event versions](#event-versions)), is
  skipped, not a letter.

A letter's id is `letter_id(processor, source, segment, position)`, that is
`<processor>:<source>:<segment>:<position>` (`<processor>:<topic>:<partition>:<offset>` on Kafka), so a redelivered
record finds its own letter and is acknowledged instead of parked twice. A `DeadLetter` has `parked_at_ms`,
`last_attempt_at_ms` and `expire_at_ms` (`Settings.dead_letter_retention`, 30 days by default; the store's retention
removes it), and its `replay` flag says it was parked while its processor replayed the record, so its retry is a replay
too. The document keeps the record's `key`, `headers`, `event_id` (the `id` header), `event_type` (the `type` header)
and `payload` byte for byte.

In `event-store` mode the published event carries the record's key, value and headers (minus the six the library
writes) and six `snodra-dlt-*` headers: `snodra-dlt-processor`, `snodra-dlt-reason`,
`snodra-dlt-error` (`<type>: <message>`, at most 2000 characters), `snodra-dlt-original-topic`,
`snodra-dlt-original-partition` and `snodra-dlt-original-offset`.

**Working the letters through the hub.** These actions answer only in mode `collection`; in `event-store` and `log`
every one is refused `INVALID` ("there is nothing to list, retry or discard").

- `dead_letter_list` takes a limit of 1 to 100 and answers the oldest letters first, without payloads or headers, with
  the processor's total count.
- `dead_letter_retry` retries one letter: the processor's handlers for its type run in stage 1 under the record's
  marker, and the letter's deletion is in the same transaction, so a failure keeps the letter (`attempts + 1`, the new
  error and last attempt, reason `HANDLER_FAILED`) and a crash can neither handle it twice nor handle it and keep it.
  The outcome is `Retried`, `Duplicate` (a marker existed already: the letter is deleted), `Failed`, `Blocked` (the
  key's earlier letter must go first; the detail names it), `Skipped`, `NotRetriable` (`INVALID`, no event type, or a `snodra-schema-version` that is not a version) or `NotFound`. A letter
  whose record names another version of its type than the processor consumes is deleted without running a handler,
  counted as skipped, and answers `Skipped` with a detail that names both versions (`letter is version 9, the processor consumes version 2`). No back-off; the sagas are not re-run.
- `dead_letter_retry_all` goes per key in position order, keys by their head letter's `parked_at_ms`, a key stopping at
  its first failure (its later letters count as `blocked`), then the keyless letters by `parked_at_ms`; `INVALID`
  letters and letters of another version are `skipped`. It answers the counts `retried`, `failed`, `blocked` and `skipped`.
- `dead_letter_discard` deletes a letter (`NOT_FOUND` when it is gone); discarding a key's head unblocks its next
  letter. A letter that expires unblocks its key too.

A retry reaches only the processors this instance runs; a letter of another processor is `NotFound` (retry) or
`NOT_FOUND` (discard). `DeadLetterStore` is the port an add-on implements (`park`, `head`, `earlier`, `parked_keys`,
`get`, `list`, `summaries`, `count`, `delete`, `delete_in`, `record_failure`); the in-memory message store implements it
and the control state, for tests.

**Working the letters from code.** `app.dead_letters` (a `snodra.DeadLetters`) is the same administration for a
service's own admin endpoints; the hub's actions above run its code.

```python
letters = await app.dead_letters.list()  # every processor's, oldest parked first; list("orders", limit=20)
outcome = await app.dead_letters.retry(letter_id)  # RetryOutcome(result="Blocked", detail=<the head's id>), ...
counts = await app.dead_letters.retry_all("orders")  # RetryAllOutcome(retried, failed, blocked, skipped)
await app.dead_letters.discard(letter_id)  # False when it was gone
```

- `list(processor=None, limit=100)` answers the letters by `parked_at_ms`, then id, of one processor or of every
  processor (`None`), at most `limit` (at least 1, else `ValueError`; no upper bound). `get(id)` answers the letter or
  `None`, `count(processor=None)` counts one processor's letters or all of them.
- `retry(id)` answers a `RetryOutcome` whose `result` is one of the outcomes above, with the failure's message, the
  blocking head's id or the two versions in `detail`; a blocked retry changes nothing. `retry_all(processor)` goes in
  the order above and answers a `RetryAllOutcome`. `discard(id)` answers false for an unknown letter.
- Every call raises `snodra.DeadLettersNotKept` (a `RuntimeError`) when the app keeps no letters: mode `event-store` or
  `log`, or no message store. A processor this instance does not run, or a letter of one, raises `snodra.NotRunHere`
  (a `ValueError`) and changes nothing. A call before `App.start` or once the shutdown began raises `RuntimeError`,
  checked right after the mode and the store. A failure is raised, never answered as an outcome.
- Each store call outside a retry's transaction is bounded at 5 s (`TimeoutError`). A retry runs the handlers as a
  delivery's stage 1 does (an idempotent handler's succeeded record answers without running its body again) and records
  no consumed-record count or handler time, as the hub's retry does.
- On one instance the retries and discards of one letter take turns: a local call waits for its turn until it is
  cancelled, and a hub action waits at most 2 s, then is refused `LOCKED` ("dead letter … is being retried on this
  instance; try again"; a `retry_all` waits 2 s for all its letters together, and one refused part-way says how many it
  had retried). The wait is not re-entrant: a
  handler must not retry or discard its own letter. Across instances the transaction is the guard: the marker and the
  letter's deletion commit once, so a letter is applied at most once.
- A call runs as a task of its own, outside the caller's transaction. Cancelling the caller rolls the retry back and
  records no failure; the app's shutdown cancels a call in flight the same way, and the caller gets `RuntimeError`.

## Sagas and deadlines

A saga is a long-running process that reacts to events, keeps its own state, sends commands and events, waits, and
ends. It is the shared saga model, for integrations with external systems: the saga records
what it wants done, a relay sends it after the transaction commits, and the external system's answer comes back as an
event or as the local `SagaCommandFailed` notice. A saga runs inside the service, against its message store and its
event-store consumer; the hub only carries the commands it sends to another service. Sagas run in the `default`
processor only.

```python
@snodra.message_type("payments.ChargeCard")
@dataclass
class ChargeCard:
    order_id: str


@app.saga("orders")
class OrderSaga:
    # State: annotated fields, persisted as JSON after every handled message. A dataclass also works.
    order_id: str = ""
    payment_ref: str = ""
    step: str = ""

    @snodra.saga_start("order_id")
    async def placed(self, event: OrderPlaced, ctx: snodra.SagaContext) -> None:
        self.order_id = event.order_id
        self.payment_ref = f"pay-{event.order_id}"
        ctx.associate_with("payment_ref", self.payment_ref)
        ctx.send(ChargeCard(order_id=event.order_id), routing_key=event.order_id)
        ctx.deadlines.schedule(15 * 60, "charge-timeout")

    @snodra.saga_event("payment_ref", end=True)
    async def charged(self, event: ChargeSucceeded, ctx: snodra.SagaContext) -> None:
        self.step = "charged"

    @snodra.saga_deadline("charge-timeout", end=True)
    async def timed_out(self, ctx: snodra.SagaContext) -> None:
        self.step = "timed-out"
        ctx.publish(OrderPaymentFailed(order_id=self.order_id), key=self.order_id)

    @snodra.saga_command_failed(end=True)
    async def failed(self, event: snodra.SagaCommandFailed, ctx: snodra.SagaContext) -> None:
        self.step = event.reason
        ctx.publish(OrderPaymentFailed(order_id=self.order_id, reason=event.reason),
                    key=self.order_id)
```

The definition:

| Element | Meaning |
|---|---|
| `@app.saga(name=None)` | Registers the class. It needs a no-argument constructor, at least one `@saga_start` handler, and fields that round-trip through the codec as JSON. The name defaults to `module.Class`; give it one to keep stored sagas valid when the class moves. A duplicate name or a handler the library cannot serve raises `SagaError` naming the saga and handler. |
| `@saga_start(association, *, key=None, header=None, force_new=False, end=False)` | A handler that may create an instance. `association` is a field of the event (or `header=` names a message header); `key=` names the association differently. The event starts one when no live instance matches; at most one live instance exists per start key. `force_new=True` always starts one, without a start key. `end=True` ends the instance after the handler. |
| `@saga_event(association, *, key=None, header=None, end=False)` | A handler of an event on the live instances associated with the value. |
| `@saga_deadline(name, *, end=False)` | A handler of deadlines named `name`. A payload parameter receives the scheduled payload, or `None` when none was scheduled; a context-only handler receives the `SagaContext`. One handler per name. |
| `@saga_command_failed(*, end=False)` | The handler of the local `SagaCommandFailed`; it is routed to the sending instance by `saga_id`, no association needed. |

Handlers are `async def`; the event handler's first parameter is the event class and the `SagaContext` parameter is
optional. A deadline handler's first parameter is either the payload type, which receives `None` when no payload was
scheduled, or the `SagaContext`, in which case it always receives the context. Postponed
annotations (`from __future__ import annotations`) are resolved, so `ctx: snodra.SagaContext` works. Handlers of one
event type run in declaration order. The state is persisted as JSON: a field the codec cannot carry fails registration
and names the saga.

`SagaContext` is the only supported way to act from a handler:

| Member | Meaning |
|---|---|
| `saga_id`, `version`, `message_id`, `event_type`, `correlation_id`, `headers` | The instance and the delivered message. A deadline's message id is the deadline id, its type `deadline:<name>`, its headers empty and its correlation the scheduling message's. |
| `associations`, `ended`, `dispatch`, `deadline_ops` | What the handling has recorded so far (read-only views). |
| `associate_with(key, value)`, `remove_association_with(key, value)` | Add or remove an association. Removing the start association frees the start key. |
| `end()` | Ends the instance after the handler returns and cancels its scheduled deadlines. |
| `send(command, routing_key=None, *, reply=None)`, `publish(event, key=None)` | **Record** a command or event in the saga's transaction, sent after the commit, in order. A command is recorded with its two schema versions: the version of its type, and the response version of `reply` (the class its reply is read as, never read by the saga), else of this instance's handler of the command, else 1; the relay sends exactly these, also after a restart. Name `reply=` for a command another service handles whose reply is a versioned message. An event is recorded with its type's version and published with it. `publish` only encodes here: an event the outbox refuses is given up by the relay as `INVALID`, with no notice, and the later entries go on. |
| `deadlines.schedule(after, name, payload=None, *, at=None)` | Record a deadline after a number of seconds, a `timedelta` or an instant, or `at=` an instant; returns its id. The payload is JSON with its type name. |
| `deadlines.cancel(id)`, `deadlines.cancel_all(name)` | Cancel a deadline, or every scheduled deadline of that name. |

A handling records at most 999 messages. Nothing is sent or published while the handler runs. `app.commands.send` and
`app.events.publish` raise `ConfigurationError` naming `SagaContext` inside a saga handler; do not keep a sender or bus to use
there either.

**Start keys and matching.** A start key is `"<type>|<key>=<value>"` with `%`, `|` and `=` escaped. It lives with its
association: removing that association, or ending the instance, releases it, so a later start event for the same value
creates a new instance. Every live instance an event matches runs its handlers, oldest first: by creation time, then by
id, across all the associations the event matched, not association by association. When no live instance matched any
handler, a start handler whose association value is present creates one; the new instance then runs every handler of
that event whose association is that key and value.

### Stage 2

The saga stage runs in the `default` processor in every attempt of a record, **after** stage 1, also when stage 1
failed, before the record is acknowledged. A record inside an open replay range is skipped: a replay never runs a
saga again. A record parked `SEQUENCED` behind an earlier dead letter runs the saga stage before it is parked, in the
reference order (duplicate check, stage 2, park).

A record whose saga stage alone failed (the message store is down, say) is tried for the consumer's attempts
(`consumer_max_attempts`, 5, one second apart), then logged at error and acknowledged, counted `failed`: such a record
never becomes a dead letter, as stage 1 is done or had nothing to do and a letter would have nothing to retry. A record
that only sagas handle follows the same attempts; a `SEQUENCED` record's saga stage too, after which it is parked
anyway. A record whose stage 1 also fails on the last attempt is dead-lettered with stage 1's error, as any record is.

Per (event, saga type), one message-store transaction:

1. inserts the marker `saga:<type>:<eventId>` (a conflict retries the event, it is not a duplicate);
2. resolves every live instance of the type by each handler's association, and a `SagaCommandFailed` by its `saga_id`;
3. runs the matching handlers, in one transaction with the state writes, the dispatch entries and the deadline changes;
4. commits, then acknowledges the record.

The state uses optimistic version 0 at creation and `+1` per write. Every attempt of an event, a version or start-key
conflict and a handler failure alike, uses one of the stage's 5 attempts in all: a conflict waits 200 ms doubling to 5 s
(jittered), a handler failure 50 ms, and a handler that keeps failing is tried twice at most whatever the limit. An
event that fails every attempt is parked in `saga_failures` with its marker, in a separate transaction, and the
consumer moves on. The marker is committed even when no instance matched.

### Parked saga events

`app.saga_failures` (a `snodra.SagaFailures`) works the parked events from code, once the cause is fixed:

```python
parked = await app.saga_failures.list("payment")  # every type with list(); the longest waiting first
applied = await app.saga_failures.retry(parked[0].id)  # "<sagaType>:<eventId>"
count = await app.saga_failures.retry_all("payment")  # how many were applied
await app.saga_failures.discard(parked[0].id)  # False when unknown
```

A retry re-delivers the event to the saga type that failed, through the same handler selection and with the same
attempts as a delivery; it ignores the marker that parking left and deletes the failure in the transaction that applies
the event, so two retries, on one instance or two, apply it once. It answers true when the event was applied, or
matched no instance (the failure is deleted); false for an unknown id, and when it failed again: the failure stays with
the attempts of this try added, the new error and `last_failed_at_ms`, and is not counted `parked` a second time. A
retry counts as a delivery in the saga metrics. A retry of a type this instance does not run raises `snodra.NotRunHere`
and writes nothing, as does `retry_all` of such a type that has parked events. A discarded event keeps its marker, so a
redelivery does not apply it either. The calls need a started app with a message store (`ConfigurationError` without
one, the library's usual answer for a missing store, where the dead letters answer `DeadLettersNotKept`), bound each store call outside the applying transaction at 5 s, take turns on one parked event (not re-entrant),
and a cancelled or shut-down retry rolls back and records nothing.

### The dispatch relay

Every instance runs the relay (unless `sagas_enabled` is off). It polls every 500 ms (`sagas_relay_poll_interval`): it
reads the sagas with a pending entry, starts a task per saga (at most 100 per pass, 4 dispatching at once), claims
a saga's dispatch lease for 30 seconds (`sagas_relay_lease`). One saga's entries go strictly in `seq` order under the
lease; a slow send holds only its own saga, not the polling pass. The lease is renewed before each entry (a lease lost
by then ends the saga's turn, its entry untouched) and every third of the lease while a send runs, so a send longer than
the lease keeps it and no other instance sends the same entry meanwhile. A failure notice a relay claims is reserved
for it for the same lease.

- **An event entry** is appended to the ordinary outbox and marked sent in one transaction, with a fresh event id, the
  entry's key, the recording message's correlation id, a valid trace and the `snodra-schema-version` the saga recorded.
  An event the outbox refuses is given up at once as `INVALID`, with no notice, and the later entries go on. Any other
  failure (the store is down) leaves the entry untouched, its attempts unchanged, for the next poll: an event entry is
  never given up for it and never has a notice.
- **The recorded versions are read one by one.** Each version header of a stored entry is read on its own: an **absent**
  one (an entry stored before versions were recorded) reads as version 1, so a stored `3` with no response version is
  sent as 3 and 1; one that is **present and no version** (not `[1-9][0-9]*` within an unsigned 32-bit integer) makes the
  entry invalid, never version 1: an event entry is given up as `INVALID` with no notice, a command is never sent and is
  given up as `INVALID` with its notice, and the later entries go on.
- **A command entry** is sent by its wire type with its stored JSON, routing key, `idempotency-key`
  (`<sagaId>:<seq>`), `saga-id`, the recording message's correlation id and traceparent, the two schema version headers
  the saga recorded with the command, and **no authorization** or caller identity. The sender uses `retry=False`: the relay owns every retry. A local handler is preferred unless
  `always_route_through_hub` is on; a command with no local handler and no configured hub is `NO_HANDLER` at once.
- **At least once.** An entry is marked sent after its reply. A crash in between sends it again with the same
  idempotency key, so every handler of a command a saga sends must be idempotent by `idempotency-key` (or by a key
  derived from the command that is the same on every send).
- **The send bound.** A send to a local handler is waited for at most 60 seconds (`sagas_relay_send_timeout`). Through
  the hub the bound is never shorter than the longest the call can take: the wait for a hub (the default timeout, or
  5 s), the largest bound any live hub gives the command type, the 1 s guard, plus 10 s, so a command type whose hub
  bound is above 60 s is not cut at 60 s. A send past its bound is cancelled and abandoned (logged as abandoned), and the
  entry is retried with the same key as a transient failure.

A failed attempt is classified as **transient** or **permanent**:

| Transient (retried) | Permanent (notice at once) |
|---|---|
| never sent; unknown outcome; hub `NO_HANDLER`; `TIMEOUT`; `HANDLER_DISCONNECTED`; `RESOURCE_EXHAUSTED`; `{"snodra":"retryable"}`; a non-messaging sender failure | local `NO_HANDLER`; `UNAUTHENTICATED`/`PERMISSION_DENIED` (`DENIED`); `INVALID_REQUEST` (`INVALID`); `{"snodra":"unknown-outcome"}` (`UNKNOWN_OUTCOME`); any other `HANDLER_ERROR` or `CANCELLED` (`FAILED`) |

A transient failure waits 1 s, doubling to 5 minutes (±20 %), 10 attempts in all, then becomes `EXHAUSTED`
(`sagas_relay_initial_backoff`, `sagas_relay_max_backoff`, `sagas_relay_max_attempts`); each failed attempt is logged
once at warning with the command, the attempt and the next time. The failure and its pending notice are written before
the notice is delivered, and the saga's later entries are still sent. A permanent failure is recorded at once, with
the attempts made before it unchanged.

### `SagaCommandFailed`

`snodra.SagaCommandFailed` has `saga_id`, `command_type`, `idempotency_key`, `reason` and `message`; its
`notice_id` is `failed:<sagaId>:<seq>` and it carries the command's correlation id. The runtime routes it to the live
instance of its type that handles it, by `saga_id`, without an association, and also runs the ordinary
`@app.event_handler` handlers of every processor that has one, each under its own marker
`processor:<processor>:failed:<sagaId>:<seq>` (no source, segment or position, so no reset deletes it), through the same
local dispatch as [an event from outside](#events-from-outside). It is **never** published to the event store.

| Reason | When |
|---|---|
| `NO_HANDLER` | Nobody handles the command type in a service with no hub. A hub's `NO_HANDLER` is transient and ends as `EXHAUSTED`. |
| `DENIED` | The handler requires an authenticated caller (or denies the caller): a saga command has no caller. |
| `INVALID` | The handler could not read the payload. |
| `FAILED` | The handler failed with any other error, including an idempotent adapter's permanent failure. |
| `UNKNOWN_OUTCOME` | An idempotent adapter cannot tell whether its external call happened. |
| `EXHAUSTED` | A transient failure lasted through all 10 attempts. |

A notice that cannot be delivered (an ordinary handler raised, or the store failed) is retried on the command backoff
and given up after 10 attempts, logged at error. A notice nothing in the service handles, or that no live saga instance
took and no ordinary handler handles, is logged at error and cleared at once: a retry would find nothing either. When
an ordinary handler raises, the saga still takes the notice and the other processors still run; the retry applies only
what did not commit. A permanently failed command does not hold back the saga's later entries.

### Deadlines

`ctx.deadlines.schedule` and the cancel operations are recorded in the saga's transaction. Every instance runs a scheduler every
second (`deadlines_poll_interval`): it claims the due deadlines one at a time, up to 100 per poll, each with a
30-second lease (`deadlines_lease`), then runs the handler, writes the state, its dispatch
entries and the deadline changes, and marks the deadline fired, all in one transaction. A deadline no longer scheduled
is left alone; one whose saga ended, is gone or has no handler of that name is cancelled. A failed firing retries like
an event and leaves the claim to expire, so the deadline fires again after the lease: **at least once**, never before
its due time, never for a cancelled deadline or an ended saga. Ending the instance cancels its scheduled deadlines.
A deadline handler sees empty `headers`, the scheduling message's `correlation_id` and no trace; the commands it
records carry that correlation and no traceparent.

Leases are timestamps written by one instance and compared with another instance's clock: keep the instances' clocks
in step (NTP or the platform's time sync).

## Idempotent external calls

`@app.idempotent_command_handler` and `@app.idempotent_event_handler` make a handler that calls an external system
safe to run again with the same key: each call is recorded in the message store's `external_calls` before the body
runs, and a repeat of the key never runs the body twice.

```python
@app.idempotent_command_handler(external_idempotent=True)
async def charge_card(cmd: ChargeCard) -> ChargeReceipt:
    key = snodra.current_message().headers["idempotency-key"]
    try:
        return await gateway.charge(cmd.order_id, key)
    except GatewayUnavailable as error:
        raise snodra.Retryable(str(error)) from error      # nothing was charged: try again later
    except GatewayAmbiguous as error:
        raise snodra.UnknownOutcome(str(error)) from error  # it may have charged


# A poll: one call per job and attempt, whatever the deliveries.
@app.idempotent_command_handler(key=lambda cmd, info: f"poll:{cmd.job_id}:{cmd.attempt}")
async def poll_job(cmd: PollJob) -> JobStatus:
    return await printer.status(cmd.job_id)


# An event that drives an external call: once per job, however often the event comes.
@app.idempotent_event_handler(key=lambda event, info: f"label:{event.order_id}")
async def print_label(event: OrderShipped) -> None:
    await printer.print_label(event.order_id)
```

- **The key** is the `idempotency-key` header, or what `key=` derives: a plain function of the decoded message and
  its `snodra.MessageInfo` (`info.headers` included) that returns the key as text. A saga's relay sets the header to
  `<sagaId>:<seq>`; an adapter that polls puts the attempt in a derived key. Events rarely carry the header, so an
  idempotent event handler usually derives its key. A key that is missing, blank, not text, or that the function
  cannot derive (it raised) is a plain `HandlerError` naming the handler, before any record or body. A `key=` that is
  not callable, or is `async`, is a `TypeError` at registration; so is `key=` or `external_idempotent=` on a plain
  `command_handler` or `event_handler`.
- **Keys are shared.** The record is keyed by the key alone, not by the handler: two handlers (or an event handler and
  a command handler) that derive the same key share one record, and the second never runs its body. Give each handler
  keys of its own, with a prefix (`label:`, `poll:`).
- **The record lifecycle.** The first call inserts `IN_PROGRESS` with a fresh owner and a 5-minute lease
  (`external_calls_lease`, `SNODRA_EXTERNAL_CALLS_LEASE_MS`);
  the first insert wins. A concurrent call sees the owner's in-flight record and
  raises `Retryable`. A repeat after `SUCCEEDED` returns the stored reply without running the body (an event handler's
  repeat does nothing). A repeat after `FAILED` raises a plain `HandlerError` with the stored message. `UNKNOWN`
  raises `UnknownOutcome` again.
- **A lapsed call.** An `IN_PROGRESS` record past its lease is expired to `UNKNOWN` by default, or taken over and run
  again with `external_idempotent=True` (the partner de-duplicates by the key). A record that changes between the read
  and the write is read again (three rounds at most), and the caller is asked to come back; a slow call's success is
  returned rather than overwritten.
- **Settlements are owner-conditional.** A body failure with `Retryable` resets the record (the next call runs the body
  again; the relay owns the backoff), `UnknownOutcome` marks it unknown, and any other exception stores `FAILED` with
  the `HANDLER_ERROR` JSON and is raised unchanged. A settlement matches the owner token, so a call whose lease ran
  out never overwrites the record of the call that took it over.
- **A cancelled caller.** A body cancelled with its caller (`asyncio.CancelledError`: a shutdown, a caller's timeout, a
  webhook client that went away from `accept_external`) leaves the record `IN_PROGRESS` until its lease lapses:
  whether the external system acted is unknown. A `Retryable` or `UnknownOutcome` the body raises instead wins and
  settles the record as above. A timeout inside the body (`asyncio.timeout` around the external call) while the
  handler itself is not cancelled is an ordinary failure: `FAILED`. The writes after the body (success, failure,
  reset, unknown) are not cut short by a cancellation: they run apart from the caller, and a cancelled caller waits for
  the write before its cancellation goes on.
- **Bounded writes.** Every write of the record, before or after the body, gives up after the record's lease (5
  minutes): a write that takes longer could not hold the record anyway. A begin that runs out of it fails the attempt
  with a `HandlerError` (the store did not answer) and the body does not run; a settlement that runs out of it is
  logged and leaves the record to its lease, or makes a success unrecorded (below).
- **A panic** — a `BaseException` that is not an `Exception`, `asyncio.CancelledError` excepted — is settled `UNKNOWN`
  and answered with the unknown-outcome marker, not a failure: the external call
  may have happened, so the safe answer is unknown.
- **An unrecorded success** (the body returned but its reply could not be encoded or stored) is never reported as
  success: with a de-duplicating partner it is `Retryable` and the record stays `IN_PROGRESS`; otherwise it is
  `UnknownOutcome` and the record is marked `UNKNOWN`.
- **Store failures before the body** are a plain permanent `HandlerError`; the body never runs and a saga records
  `FAILED`.
- **The records are their own short writes**, outside the caller's transaction: a rolled-back caller never forgets a
  call that happened. The adapter never retries a call itself; the saga relay owns the retry.
- **The markers.** `snodra.Retryable` and `snodra.UnknownOutcome` write `Error.details` exactly
  `{"snodra":"retryable"}` or `{"snodra":"unknown-outcome"}`. `snodra.is_retryable` and `snodra.is_unknown_outcome`
  read the marker from the exceptions, a `HandlerError` or `HubError` details value, an explicit `__cause__` chain and
  a `BaseExceptionGroup`, trimming surrounding whitespace.
- **Startup.** The handler needs a message store and its external-calls port: `start` probes it after schema
  preparation and raises `ConfigurationError` naming the handler and the port when it is missing or `Unsupported`. An
  idempotent-command-only service needs no event store.

### Idempotent event handlers

`@app.idempotent_event_handler` takes `processing_group=` and `replay=` as `@app.event_handler` does, and its handler runs
like any other event handler of its processor: for the events of the event store, for `accept_external` and for a
partner's topic.

- **Its body runs in the processor's transaction**, with the event's stage-1 marker; the record's writes are their
  own. A redelivery after the transaction rolled back (another handler of the processor failed) finds the record and
  does not run the body again.
- **Two connections.** While the body runs, the processor's transaction holds one store connection and each record
  write takes a second. With the SQL store, size the pool for two connections per idempotent event in flight: one per
  processor that runs idempotent handlers, one per concurrent `accept_external` call and per partner source, on top of
  the service's other work (`SqlConfig.max_size`, at least 2). When the pool has no connection left, the record write
  waits until the bound above, the attempt fails, and the processor retries it.
- **In progress.** A second event whose key is still in flight, or one that comes again within the lease after a body
  was cancelled (a shutdown past its budget, a reset past the handler drain, a caller that went away) or the instance
  stopped, fails as "in progress" (`Retryable`).
- **Its failures** — "in progress", a stored `FAILED`, an unknown outcome — are handled where the event came from:
  - **a processor** retries the event with its attempts and backoff, then parks it as a dead letter, which can be
    retried once the lease lapsed and the record says what happened;
  - **`accept_external`** raises the failure to its caller (answer 5xx; the partner retries later);
  - **a partner's source** (`@app.external_source`) retries the record its attempts, then logs it, skips it and
    commits its offset, like any record that keeps failing.
- **A webhook client that disconnects** mid-delivery cancels `accept_external`: the record stays `IN_PROGRESS` until
  its lease lapses, no `ingress:` marker is written, and the partner's retry within the lease is refused as in
  progress.
- **Known limit: a partner's record and a cancelled body.** A source's body cancelled mid-call (a shutdown) leaves the
  record `IN_PROGRESS`; the record read again from the partner's topic within the lease fails as "in progress" on every
  attempt and is skipped for good (its offset is committed), so whether its external call happened stays unknown and
  the handler never learns it.

## Events from outside

A partner that answers by webhook calls an endpoint the service writes itself (authentication, body shape and response
codes differ per partner). The library gives the two pieces around it: `snodra.verify_webhook` checks the request, and
`app.accept_external` applies the event once, by the partner's own delivery id, to the service's event handlers and
sagas. An endpoint in [FastAPI](https://fastapi.tiangolo.com/), with the app started in the web server's lifespan so
both share one event loop:

```python
import json
from contextlib import asynccontextmanager
from dataclasses import dataclass

from fastapi import FastAPI, Request, Response

import snodra


@snodra.message_type("printing.PostcardPrinted")
@dataclass(frozen=True)
class PostcardPrinted:
    job_id: str
    name: str


@asynccontextmanager
async def lifespan(_: FastAPI):
    async with app:                                   # the snodra.App: started here, shut down on exit
        yield


web = FastAPI(lifespan=lifespan)


@web.post("/partner/webhook")
async def partner_webhook(request: Request) -> Response:
    body = await request.body()                       # the raw bytes: verify them before parsing
    if not snodra.verify_webhook(PARTNER_SECRET, PARTNER_PREVIOUS_SECRET, request.headers, body):
        return Response(status_code=401)
    notice = json.loads(body)
    try:
        await app.accept_external(
            "printer", notice["deliveryId"], PostcardPrinted(notice["jobId"], notice["name"])
        )                                             # ACCEPTED or DUPLICATE: both are a 200
    except Exception:
        return Response(status_code=503)              # the partner retries; the retry applies what did not commit
    return Response(status_code=200)
```

### Verifying the request

`snodra.verify_webhook(secret, previous_secret, headers, body)` is true when the request proves it holds the secret:

- `X-Snodra-Webhook-Secret` (`snodra.WEBHOOK_SECRET_HEADER`) holds the secret itself, or
- `X-Snodra-Signature` (`snodra.WEBHOOK_SIGNATURE_HEADER`) holds `sha256=<hex>`, the HMAC-SHA256 of the **raw** body
  keyed by the secret's UTF-8 bytes. The `sha256=` prefix is optional and the hex may be in either case.
  `snodra.webhook_hmac_hex(secret, body)` computes it (lower-case hex), for a test or a partner simulator; it raises
  `ValueError` for an empty secret.

The current secret or, during a rotation, `previous_secret` (`None` or `""` for none) verifies. Header names are
case-insensitive, so a plain `dict` and a web framework's headers both do. Every comparison is constant time
(`hmac.compare_digest`), a short signature included. An empty secret verifies nothing: a service with no secret
configured accepts no request, not even one with an empty header. Verify the body exactly as it arrived, before any
JSON parsing.

### Applying the event once

`await app.accept_external(source, dedupe_key, event, *, headers=None)` returns `snodra.IngressResult.ACCEPTED` or
`snodra.IngressResult.DUPLICATE`:

- **The dedupe id** is `<source>:<dedupe_key>`. `source` names the partner; `dedupe_key` is the partner's own delivery
  or event id, stable across its retries. A blank `source` or `dedupe_key`, and the source names `processor`, `saga`,
  `ingress` and `failed` (their markers would collide with the library's own), raise `ValueError` before anything runs.
- **What the handlers see.** `current_message()` has the dedupe id as its id, the event's type, and as correlation id
  the `correlationId` of `headers` or else the dedupe id. The headers are `headers` with `id`, `type`, `source` (the
  `source` argument) and `snodra-schema-version` (the event class's version) set over them; a saga's `header=`
  association reads them.
- **No caller, no user.** An event from outside carries no identity: `current_caller()` is `None`, the events a handler
  publishes carry an empty `userId`, and the commands it sends forward no token. The `authorization` and `userId`
  headers of `headers` (in any letter case) are dropped, so passing a partner's request headers through cannot give
  the event one.
- **Synchronous.** The ordinary `@app.event_handler` handlers of every processor that has one for the type run first
  (`default`, then the others by name), each in its own transaction of the message store under its marker
  `processor:<processor>:<dedupe id>`; then the sagas, under `saga:<sagaType>:<dedupe id>`. When the call returns,
  all of it has committed. Nothing goes to the event store, and a paused processor's handlers still run.
- **Once.** After a dispatch that succeeded, the marker `ingress:<dedupe id>` (`snodra.INGRESS_MARKER_PREFIX`) is
  recorded in the processed events; a later call finds it and answers `DUPLICATE` without running anything. It is not
  one transaction: the handlers' and the sagas' transactions are their own, and the marker comes after them, so a
  retry after a crash in between applies nothing twice, by the handlers' markers.
- **At the same time.** Two simultaneous deliveries of one dedupe id, in one instance or in two, may both dispatch:
  the markers apply the event once, and only one caller is told `ACCEPTED`. The other gets the message store's answer
  for the marker both write at once: `DUPLICATE` with the SQL store (the second write waits for the first and finds
  it), a `snodra.Conflict` with the in-memory and MongoDB stores. The sample answers that error with 503: the partner
  retries, and the retry is a `DUPLICATE`.
- **A handler failure** is raised, after the other processors and the sagas ran (it carries a note for each further
  failure), and records no `ingress:` marker. Answer 5xx: the partner retries, and the retry applies only what did not
  commit. A call that returned is final.
- **An event nobody here handles** (no handler and no saga for its type) is `ACCEPTED` with a warning and no marker:
  the partner must not retry what this service never uses.
- **Another version.** The event carries the version of its class. When the handlers and the sagas of its type consume
  another version, it is skipped and `ACCEPTED`, with no marker, logged at info at most once a minute per source, type
  and version.
- **Where to call it.** On a started app with a message store (`RuntimeError` before `start`, `ConfigurationError`
  without `store=`), on the app's event loop, outside a transaction of the message store. The markers live in the
  message store's processed events, next to the processors' own, and expire with them.

## Partner topics

A partner that produces to **a topic of its own** (not the service's events topic) is read by an external source: a
provider reads the topic in a subscription of the service's, and a translator turns each record into one of the
service's events. With the Kafka add-on:

```python
import json

import snodra
from snodra_kafka import ExternalSourceConfig, KafkaConfig, KafkaExternalSource

printer_topic = KafkaExternalSource(
    "printer",                                          # the source's name
    "orders-service",                                   # the service: the group is orders-service.external.printer
    ExternalSourceConfig(topic="printer.events"),       # bootstrap_servers=, group_id=, auto_offset_reset="latest"
    kafka=KafkaConfig.from_env(),                       # the client settings; the default
)


@app.external_source("printer", printer_topic)
def printer(record: snodra.ExternalRecord) -> snodra.TranslatedEvent | None:
    notice = json.loads(record.payload)
    if notice["kind"] != "printed":
        return None                                     # ignored: acknowledged, nothing runs
    return snodra.TranslatedEvent(
        PostcardPrinted(notice["jobId"], notice["name"]), dedupe_key=notice["deliveryId"]
    )
```

- **Registration.** `app.external_source(name, provider)` decorates the translator, a plain function of an
  `snodra.ExternalRecord` (`source`, `key`, `headers`, `payload`, `segment`, `position`, as the partner produced the
  record) returning a `snodra.TranslatedEvent` or `None`. Register before `start`. A blank name, the names
  `processor`, `saga`, `ingress` and `failed`, a name registered twice, and a `KafkaExternalSource` made with another
  name raise `ValueError`; `start` raises `ConfigurationError` without a message store. Any object with `source`,
  `subscription` and an async `subscribe()` returning an event-store subscription is a provider
  (`snodra.ExternalSourceProvider`); one that also has a string `name` attribute is taken to name its source, and must
  be registered under that name.
- **A plain, cheap function.** The translator runs on the event loop, between two reads of the source: keep it to
  decoding and mapping, with no blocking I/O. An `async def` translator (or an object with an async `__call__`) is a
  `TypeError` at registration; a translator that returns an awaitable anyway has it closed, and the record fails
  with a `TypeError` that says so.
- **One reader per source**, from `start` to `shutdown`, whatever `consumer_enabled` says and whatever the service's
  own event store is. A subscription that fails is closed and joined again after a backoff (1 s doubling to 30 s). The
  sources are not processors: the hub's processor status and control do not list them.
- **Applied locally, once.** The event goes through the same local dispatch as `accept_external`: the
  `@app.event_handler` handlers of every processor that has one for its type, each in its own transaction under
  `processor:<processor>:<dedupe id>`, then the sagas under `saga:<sagaType>:<dedupe id>`; never the event store. The
  dedupe id is `<name>:<dedupe_key>` when the translator gives a key (the partner's own event id), else
  `<name>:<segment>:<position>` (`<name>:<partition>:<offset>` on Kafka): a record read twice, or two records with one
  key, apply once. A source writes no `ingress:` marker.
- **What the handlers see.** `current_message()` has the dedupe id as its id and as the `id` header, the `type`,
  `source` (the source's name) and `snodra-schema-version` (the version of the class the record became) headers over
  the record's own, and the record's `correlationId` header, or else the dedupe id, as the correlation id. A record
  from outside has no caller and no user: its `authorization` and `userId` headers, in any letter case, are dropped.
- **Acknowledged after it was handled.** A record is acknowledged once it was applied, ignored or given up, never
  before. A failed acknowledgement is logged and the reading goes on; a record that comes again is a no-op by its
  markers.
- **Retries, never a dead letter.** An exception from the translator or a handler retries the record every second, up
  to `consumer_max_attempts` invocations in all (`SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS`, 5), each with a fresh record; then
  it is logged at error, without its payload, and skipped. A `snodra.DecodeError` (a record that can never be read)
  skips it at once. The source never stops for a record.
- **A reader that stops.** A `BaseException` that is not an `Exception` ends the source's reader: it is logged at
  error and listed in `app.stopped_sources` until the service starts again.

The Kafka source reads the topic as a processor reads the events topic: the partition in decimal is the segment, the
offset in decimal the position, and the group commits an offset only when the record is acknowledged. A new group
starts at the earliest offset, or at the latest with `auto_offset_reset="latest"`; a group that committed resumes after
its offset. The source never creates the partner's topic, whatever the partner's broker allows: it subscribes by a
pattern that matches the topic's name alone, so its client only ever asks for every topic's metadata. A topic that does
not exist yet is read once it does, found at the next metadata refresh (`metadata_max_age_ms`, 30 s by default). One
known limit: when a partition already assigned to the source loses its leader (the partner deletes the topic while the
source reads it, for example), the Kafka client may ask for that topic by name, and a broker with topic auto-creation
on could then create it again.

A partner's cluster that needs TLS or SASL takes the Kafka consumer's own options in `consumer_options` (keyword
arguments of `aiokafka.AIOKafkaConsumer`); an option the source sets itself (servers, group, offset reset, metadata
refresh, auto-commit, timeouts and poll bounds, deserializers, topic matching: `snodra_kafka.FIXED_OPTIONS`) or one
the consumer does not take is refused with `snodra.ConfigurationError`, naming it. The `repr` of the config and of the source
names the options, never their values:

```python
from aiokafka.helpers import create_ssl_context

ExternalSourceConfig(
    topic="printer.events",
    bootstrap_servers="kafka.printer.example:9093",
    consumer_options={
        "security_protocol": "SASL_SSL",
        "ssl_context": create_ssl_context(cafile="/etc/printer/ca.pem"),
        "sasl_mechanism": "SCRAM-SHA-512",
        "sasl_plain_username": "orders-service",
        "sasl_plain_password": PRINTER_PASSWORD,
    },
)
```

Its settings are on the [Kafka event store](/docs/add-ons/kafka-event-store/#partner-topics) page.

## Event stores and message stores

The two stores are add-ons: the core ships neither and imports neither. A service passes one of each to `App`, with
`store=` and `event_store=`:

```python
app = snodra.App(settings, store=store, event_store=event_store)
```

| Add-on | Package | Interface |
|---|---|---|
| Kafka | `snodra-messaging-kafka` | event store (`KafkaEventStore`) |
| RabbitMQ Streams | `snodra-messaging-rabbitmq` | event store (`RabbitMQEventStore`) |
| MongoDB | `snodra-messaging-mongo` | message store (`MongoStore`) |
| SQL (PostgreSQL, MySQL) | `snodra-messaging-sql` | message store (`SqlStore`) |

The event-store interface expects one subscription per processor, competing instances sharing its segments, order per
key, at-least-once delivery with acknowledgement, pause and resume, the headers as the store's native metadata, and the
admin side of a reset (`admin`, `members`, `plan`, `apply`). The message-store interface is frozen: its
outbox, processed-event, dead-letter, processor-control, external-call and saga ports are implemented by both official
stores (the dead-letter and control ports since 0.7.0, the external-call and saga ports since 0.8.0), which pass
every check of the store kit. A third-party add-on implements the same interfaces and depends on the core only;
`snodra.testing` is its conformance kit (see [Testing](/docs/messaging/python/testing/)).

`App.start` hands the message store the application's clock, then prepares its schema (`init_schema`) or, with
`SNODRA_STORE_INIT_SCHEMA=false`, checks it (`check_schema`); a failure fails `start`. An event store with an
asynchronous `open()` is opened there too: RabbitMQ Streams asks its management API's overview once, and a failure fails
`start`. A store that also implements
`StoreLifecycle` starts its own background work there (the SQL add-on's purge, for example). A publish or an event
handler without the two stores fails: an event handler at `start`, naming the missing add-on, and a publish at its
first call, because a service that only publishes cannot be told apart at build time.

The in-memory stores, `snodra.MemoryEventStore()` and `snodra.MemoryStore()`, are not durable and are for tests and
local runs; `start` warns once for each. The [add-ons pages](/docs/add-ons/) list the artifacts, settings,
guarantees and capabilities of each store.

### Public helpers for add-ons

- `snodra.duration_text(seconds)` and `snodra.duration_text_ms(millis)` return the shared duration text every error and
  log message uses: the largest exact unit with no space (`300ms`, `5s`, `2m`, `90s`, `1h`, `1d`), with zero and
  anything below 1 ms written `0ms`.
- `snodra.StoreRetentions(external_calls, sagas_dispatch)` holds the two message-store retentions that guard a lease of
  the core (seconds). The `snodra.RetentionReporter` protocol is its `retentions()` method: a store that purges by
  retention implements it, and `App` then refuses a retention not longer than the lease it guards
  (`SNODRA_EXTERNAL_CALLS_RETENTION_MS` against `SNODRA_EXTERNAL_CALLS_LEASE_MS`,
  `SNODRA_SAGAS_DISPATCH_RETENTION_MS` against `SNODRA_SAGAS_RELAY_LEASE_MS`), naming both settings and their duration
  values.

### Transactions and context binding

A message store implements `async with store.transaction():`. `publish` and the consumer's marker use the transaction
bound to the current task context; the service's own writes join it through the store's transaction helpers:

- **SQL.** `async with store.transaction():` begins a transaction (at READ COMMITTED) and binds it.
  `store.transaction(conn=conn)` binds a connection the service began (an `asyncpg.Connection` or `asyncmy`
  connection). A pool with at least two connections is required; the default is ten.
- **MongoDB.** `async with store.transaction():` runs on a session transaction. `store.transaction(session=session)`
  binds a session the service began. `store.session(tx)` or `store.session()` returns the `AsyncClientSession` of the
  current transaction. The database must be a replica set.

Transactions are managed across async tasks using Python's `contextvars`:
- `snodra.bind_transaction(tx)` binds a `Tx` to the current task context, returning a token.
- `snodra.current_transaction()` returns the currently bound `Tx`, or `None`.
- `snodra.unbind_transaction(token)` restores the previous binding.

Outside any transaction, a store call runs in a short transaction of its own.

### Event errors

| Error | Meaning |
|---|---|
| `Invalid` / `InvalidMessage` | the event or a store argument is invalid: a payload that is not a JSON object, an integer too large, an unknown segment or position. Nothing was appended |
| `Rejected` | the event store will never take the event; the relay gives it up at once |
| `Failed` / `MessageStoreFailed` | the store failed; another try may succeed, and the relay retries within its attempts |
| `Conflict` | another writer got to the record first; the caller retries the operation as a whole, in a new transaction |
| `Unsupported` / `MessageStoreUnsupported` | the port or the operation is not implemented by this store |

## Limits

The library has these documented limits:

- **No event browser.** The library has no browser interface; its event-store add-ons still declare `browse` (another
  program can read them), and its event-store kit skips the four positive `browse` checks and does not run
  `no_browser_without_capability` for them.
- **An adapter panic is an unknown outcome.** A `BaseException` that is not an `Exception` (other than
  `CancelledError`) is settled `UNKNOWN` and answered with the unknown-outcome marker, not a failure; the call
  may have happened.
- **Leases need synchronised clocks.** The dispatch lease, the deadline claim and the external-call lease compare one
  instance's timestamp with another's; keep the clocks in step.
