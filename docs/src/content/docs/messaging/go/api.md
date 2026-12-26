---
title: "API"
---

The package is `snodra`, imported as `snodra "github.com/snodra/snodra-messaging-go"`. `go doc -all` on it is the
complete reference; this page is the tour. Every snippet below is compiled by the library's tests, except the
reset and dead-letter handlers, which call the service's own store and mail functions, and the saga and adapter sketches, which are
condensed from the library's saga and external-call tests.

## Messages

A message is a Go type with a `MessageType() string` method (a value or a pointer receiver), which returns the type name
every handler registers for and every sender addresses, for example `orders.PlaceOrder`. The payload is JSON
(`snodra.JSON`, on `encoding/json`), the same JSON every Snodra library reads and writes: it decodes by the
[case table](/docs/library-authors/messages/#decoding-a-field), coercing nothing (an integer field takes a whole JSON
number only, `1.0` and `1e2` read exactly and `1.5` refused; a string is never a number), refusing a required field
(not a pointer, not `omitempty` or `omitzero`, as the generated schema lists it) that is missing or `null` (`null` reads
as empty for a slice, map or interface field), reading an optional field given `null` as absent, refusing a `null`
payload, a timestamp without a zone,
with a comma before its fraction or with more than 9 fraction digits, bytes that are not padded standard base64, and an enum value its `EnumValues` does not
list; a field the type does not declare is ignored, also one in another letter case. It writes a `time.Time` in UTC
with `Z` and 0, 3, 6 or 9 fraction digits, and refuses a NaN or an infinity. Go has no set type, so the set rows do not
apply; `snodra.Codec`
changes the codec, and only a codec that writes the same JSON keeps the services of other languages working. A result
type `R` is any type; `snodra.Empty` answers `{}`, and so does a nil pointer.

## Contracts and versions

A message type may have a version, a positive integer that is 1 by default. A hub with the
[schema catalogue](/docs/server/catalog/) on (the default since Snodra Server 0.7) holds one **contract** per handled type,
`(type, payload version, response version)` with the JSON Schema of the request and of the response, and routes a
request only to an instance that serves exactly the contract the request names. The library builds the contracts when
the handlers are registered and declares them in every `Register`; the rules are the
[contract rules](/docs/library-authors/contracts/) every Snodra library follows.

> **Services in different languages.** Go generates its own schema for a type, and the generators of the libraries differ.
> Two services in different languages that serve one type must therefore declare the same checked-in schema for it (`JSONSchema()` and `ResponseJSONSchema()`, below),
> with the same version; otherwise the hub refuses the second `Register` as a conflict. A service whose peers all use
> Go needs no override. The conformance types are the worked example: every language's service declares their
> [shared schemas](https://github.com/snodra/snodra-conformance/blob/main/docs/contract.md#shared-schemas) as overrides ([Services in different languages](/docs/library-authors/contracts/#services-in-different-languages)).
>
> This library declares contracts from 0.9.0; use the latest release.

```go
func (PlaceOrder) MessageType() string    { return "orders.PlaceOrder" }
func (PlaceOrder) MessageVersion() uint32 { return 2 }   // optional; a type without it is version 1
```

- **Versions.** `MessageVersion() uint32` (the `snodra.Versioned` interface) is a promise about the type's schema: a
  changed schema needs a new version, because a hub refuses a live contract with another schema at the same versions.
  A version of 0 is a registration error. The response version is the version of the reply type (the `R` of a command or
  query handler), of the item type of a streaming query and of the initial type of a subscription query; a reply that
  is not a message with a version (`snodra.Empty`, a list, a plain struct, `any`) is version 1.
- **Generated schemas.** The library writes the JSON Schema of every request, reply, item, subscription type and consumed
  event from the Go types with `reflect` alone, following `encoding/json`: the `json` tag names, `omitempty` and
  `omitzero` (a field with either is optional), a pointer (nullable and optional), embedded structs flattened,
  `json.RawMessage` and `any` as any JSON value, `time.Time` as a date-time, `[]byte` as base64, `map[string]T`. A
  slice or map field without `omitempty` is described as a required array or object: send it non-nil, because
  `encoding/json` writes a nil one as `null` (or make it a pointer, which is nullable). The document is limited to
  64 KiB and 100 levels. A type outside that subset (a channel, a recursive type, a
  `time.Duration`, a map with a non-string key) fails the registration, and so `Start`, naming the type and field and
  pointing at the override, before any connection opens.
- **Overrides.** `JSONSchema() []byte` (`snodra.SchemaOverride`) on a message type replaces the generated document of
  that type with a checked-in one, sent exactly as written; `ResponseJSONSchema() []byte`
  (`snodra.ResponseSchemaOverride`) on a request type replaces the whole response document of a reply that is not a
  message (a list, `Empty`, a plain struct, a subscription's initial and update pair). `EnumValues() []string`
  (`snodra.EnumValuer`) on a string type makes its field a string enum. An override is never ignored: two overrides for
  one document, or one the library would never read, are registration errors.
- **Headers.** Every request carries `snodra-schema-version` and `snodra-response-schema-version`, always explicit
  ([Sending](#sending)), and every published event carries `snodra-schema-version`
  ([Event headers](#event-headers)).
- **Events.** A consumed event type has an event contract (version and schema) listed by the catalogue. Every handler of
  one event type, in every processor and saga, declares the same version and schema, or registration fails.
- **Refusals.** A hub refuses a `Register` whose contract is live with another schema (`FAILED_PRECONDITION`, "a changed
  schema needs a new version"), one that lacks a contract, or one whose schema breaks the limits (`INVALID_ARGUMENT`).
  The instance keeps running and retries at the backoff cap; `App.Rejection` has the hub's message
  ([Rejections](/docs/messaging/go/configuration/#rejections)).
- **Reading them.** `App.Contracts()` returns what the app declares, before or after `Start`: `Messages`, one
  `MessageContract` per handled type (`Type`, `Kind` `"command"`, `"query"`, `"streaming-query"` or
  `"subscription-query"`, `Version`, `Schema`, `ResponseSchema`), and `Events`, one `EventContract` per consumed event
  type (`Type`, `Version`, `Schema`), each sorted by type; `SagaCommandFailed` is never among them. Its error is the
  registration's, as `Start` would return it. A test can check the schemas it publishes against them.

Two versions of one type are served by instances of the same service (a command or query type is owned by one service),
as in a rolling deploy: the old instances serve `(1, 1)` and the new ones `(2, 2)`, and each request reaches the ones
that serve the contract it names. Hubs route by contract since Snodra Server 0.7; this library needs 0.8 or later.

## Handlers

`CommandHandler`, `QueryHandler`, `StreamingQueryHandler` and `SubscriptionQueryHandler` register a handler for a type, taking the
`*snodra.App`, a function and handler options. Handlers are registered before `App.Start` (or `Run`). A registration
error is returned at once and kept: `Start` returns every one of them, joined, and does not start. The errors are: a
registration after `Start` (`ErrRegistrationClosed`), a type registered twice (as a command and a query, say), an empty
type name, a nil handler, a `RequireCaller` or `RequireMessage` without a function, a `RequireMessage` written for
another message type, a command with `Shared`, and a guard (`RequireAuthenticated`, `RequireRole`, `RequireCaller`,
`RequireMessage`) without `snodra.JWKS`.

- A handler runs with a context that is cancelled when the hub cancels the request (the caller gave up, or the request
  timed out). A handler that ignores its context keeps its permit and its concurrency slot until it returns.
- A panic in a handler is recovered and answered as `HANDLER_ERROR` with the message `handler panicked`.
- `MaxConcurrentHandlers` handlers run at once; the rest wait at the hub.

### Handler errors

A handler's error is answered `HANDLER_ERROR` unless it was made with `snodra.Unauthenticated`,
`snodra.PermissionDenied` or `snodra.InvalidRequest`, which answer `UNAUTHENTICATED`, `PERMISSION_DENIED` and
`INVALID_REQUEST`. `snodra.WithDetails(err, details)` attaches machine-readable details (JSON), which only a
`HANDLER_ERROR` carries.

### Guards

```go
// An anonymous caller is refused before the payload is decoded; a guard needs snodra.JWKS.
_ = snodra.CommandHandler(app, func(ctx context.Context, cmd ArchiveOrder) (snodra.Empty, error) {
	caller, _ := snodra.CallerFrom(ctx)
	fmt.Println("archived by", caller.Subject)
	return snodra.Empty{}, nil
}, snodra.RequireRole("orders-admin"))
```

A guard may read the message the caller sent: `RequireMessage` takes a rule of the caller and the decoded message, of
the handler's own message type.

```go
// Only the customer who owns the order may cancel it.
_ = snodra.CommandHandler(app, cancelOrder, snodra.RequireMessage(func(c snodra.Caller, cmd CancelOrder) bool {
	return cmd.CustomerID == c.Subject
}))
```

`RequireAuthenticated`, `RequireRole`, `RequireCaller` and `RequireMessage` answer an anonymous caller
`UNAUTHENTICATED`, before the payload is decoded, and a caller they refuse `PERMISSION_DENIED`, once the payload is
decoded; the handler does not run. When a handler has
several, every one must accept. Every guard needs `snodra.JWKS` (or `SNODRA_JWKS_URL` and `SNODRA_ISSUER`): registering a
guarded handler without it is an error, and `Start` and `Run` fail. `snodra.Shared()` registers a query
type (also a streaming or subscription query) as shared: many services may own it, and a `ScatterGather` asks every instance
of every owner. Every owner must register it shared.

## Sending

Any service, including one that owns no handler, sends with `snodra.Send` on a bus: `app.Commands()` for a command, to
the one instance that handles its type, and `app.Queries()` for a point query. Go has no generic methods, so the bus is
the call's argument; the query bus also takes `ScatterGather`, `ScatterGatherStream`, `Stream` and `Subscribe`, and
`app.Events()` takes `Publish`. The names are the ones every official library uses.

```go
receipt, err := snodra.Send[Receipt](ctx, app.Commands(), PlaceOrder{OrderID: "o-1", Cents: 1250},
	snodra.RoutingKey("o-1"), snodra.Timeout(3*time.Second))
if err != nil {
	var e *snodra.Error
	switch {
	case errors.As(err, &e):
		fmt.Println("the hub or the handler answered", e.Code, e.Message)
	case errors.Is(err, snodra.ErrNeverSent):
		fmt.Println("no handler saw it: sending it again is safe")
	case errors.Is(err, snodra.ErrOutcomeUnknown):
		fmt.Println("it may or may not have run")
	}
	return
}
order, err := snodra.Send[Receipt](ctx, app.Queries(), GetOrder{OrderID: receipt.OrderID})
```

The options of a call (`SendOption`):

| Option | Meaning |
|---|---|
| `Timeout(d)` | this call's timeout, sent as `Request.timeout_ms`; wins over `RequestTimeout`; a context deadline that comes sooner is the timeout instead; with none, the hub applies the type's own timeout or its default |
| `RoutingKey(key)` | commands of one type with the same key go to the same instance of the owning service, typically the aggregate id; queries, streams and gathers ignore it |
| `Priority(p)` | the request's priority, higher first while the target's queue at the hub is not empty; wins over `Priorities` |
| `Header(name, value)` | adds a header, which the handler sees in `MessageInfo.Headers`; the names the library sets itself (`authorization`, `traceparent`, `tracestate`, `correlationId`, `correlation-id`, `snodra-schema-version`, `snodra-response-schema-version`, in any letter case) fail with `ErrReservedHeader` |
| `SendRetry(policy)`, `NoRetry()` | this call's retry policy; wins over the app's `Retry` option |
| `InitialCredit(n)` | the credit window of a `Stream` or `Subscribe` (default 64) |
| `MaxResults(n)` | ends a `ScatterGather` after `n` successful parts, a `Stream` after `n` items, a `Subscribe` after `n` updates |

Every request carries both version headers, always explicit, also for version 1: `snodra-schema-version` is the
`MessageVersion` of the request type, and `snodra-response-schema-version` the version of the answer the call expects
(the `R` of `Send` and `ScatterGather`, the item type of `Stream`, the initial type of `Subscribe`; 1 when that type
is not a message with a `MessageVersion`). This holds for every mode and for a call answered in-process, whose handler
sees both in `MessageInfo.Headers`. The hub routes only to an instance that serves exactly that contract
([Message contracts](/docs/library-authors/contracts/)).

A request sent while a handler runs (with the handler's context, or one derived from it) carries that request's
correlation id, its caller's token (see `ForwardJWT`) and its trace context. Outside a handler it carries a new
correlation id.

While no hub can take a request (none connected yet, a hub restarting), the call waits for one within its timeout (5 s
without one), and only then fails with `ErrNeverSent`. One deadline bounds the call: a request moved to another hub
sends its full timeout again, and no new hub is tried once that timeout has passed.

### Requests answered in-process

A command, or a query that is not shared, of a type this instance handles itself is answered in-process: its handler
runs on the caller's goroutine with no hub, no permit and no handler slot, also before `Start` and after `Shutdown`.
It sees a fresh request id, the caller's `Header`s and the correlation id, and acts for the caller the hub path would
carry (the handled request's caller when `ForwardJWT` is on; anonymous outside a handler or with it off). The routing
key, timeout, priority and retry do not apply (the caller's context bounds the call), nothing goes to the telemetry,
and its errors are those a hub would have relayed. `snodra.AlwaysRouteThroughHub(true)`
(`SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB=true`) sends every request through a hub, so a routing key keeps its instance
affinity across the instances of the service. `ScatterGather`, `Stream` and `Subscribe` always go through a hub.

### A service without a hub

`snodra.HubEnabled(false)` (`SNODRA_SERVER_ENABLED=false`) runs the service without a hub: it needs no hub address, opens
no stream and registers nowhere. A `Send` of a type it handles itself, a shared query type too, is
answered in-process as above; a command or point query of any other type fails at once with `NO_HANDLER` (`no handler
for type <type>`, never retried: no hub will bring an owner), and `ScatterGather`, `ScatterGatherStream`, `Stream` and `Subscribe` fail at once with
`ErrNeverSent` (no hub can take them, never retried). Its events, processors, sagas and external sources run on its
stores as with a hub, and a saga command
that none of its handlers takes fails at once with the permanent reason `NO_HANDLER`. `App.Ready` never reports ready
(there is no hub to acknowledge the registration). `snodra.New` refuses `HubEnabled(false)` together with
`AlwaysRouteThroughHub(true)` (`SNODRA_SERVER_ENABLED=false` with `SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB=true`, from
options or from the environment): the service does not start, and the error names both settings.

### Retries

Retries are opt-in: the option `snodra.Retry(snodra.RetryNeverRan)` for every call, or `snodra.SendRetry(...)` per call.
`RetryNeverRan` is 3 attempts, 100 ms doubling up to 2 s, each wait jittered by +/-20 %. A command is retried only
when its handler never ran (`ErrNeverSent`, `NO_HANDLER`, `RESOURCE_EXHAUSTED`); a query is also retried after an
unknown outcome (`ErrOutcomeUnknown`, `TIMEOUT`, `HANDLER_DISCONNECTED`). Every attempt has a fresh request id and all
attempts share one time budget; never use `MessageInfo.ID` to detect a retried command.

## The four query modes

| Mode | Asking | Serving | Answer |
|---|---|---|---|
| point | `Send` | `QueryHandler` | one result from one instance |
| scatter-gather | `ScatterGather`, `ScatterGatherStream` | `QueryHandler` with `Shared()` | the answers of every instance of every owner |
| streaming | `Stream` | `StreamingQueryHandler` | many items, under the caller's credit |
| subscription | `Subscribe` | `SubscriptionQueryHandler` | an initial result, then updates until it is closed |

```go
// Serving a stream: the items go out under the caller's credit.
_ = snodra.StreamingQueryHandler(app, func(ctx context.Context, _ ListOrders, w *snodra.StreamWriter[Receipt]) error {
	for _, r := range []Receipt{{OrderID: "o-1", Total: 1250}, {OrderID: "o-2", Total: 80}} {
		if err := w.Send(ctx, r); err != nil {
			return err // the caller stopped reading, or the hub stream is gone
		}
	}
	return nil
})

// Reading one: breaking out of the loop cancels the stream at the hub.
for r, err := range snodra.Stream[Receipt](ctx, app.Queries(), ListOrders{}) {
	if err != nil {
		return // the last thing the sequence yields
	}
	fmt.Println(r.OrderID, r.Total)
}

// Asking every instance of every owner of a shared query type.
gathered, err := snodra.ScatterGather[Receipt](ctx, app.Queries(), GetOrder{OrderID: "o-1"}, snodra.Timeout(2*time.Second))
if err == nil {
	fmt.Println(len(gathered.Parts), "answers from", gathered.Targets, "targets")
}

// The same gather, each part as it arrives.
for part, err := range snodra.ScatterGatherStream[Receipt](ctx, app.Queries(), GetOrder{OrderID: "o-1"}) {
	if err != nil {
		return // the gather failed as a whole: the last thing the sequence yields
	}
	fmt.Println(part.Service, part.Instance, part.Value, part.Err)
}
```

- **ScatterGather.** Partial answers are answers: a gather where some targets failed or timed out still succeeds, and
  `Gathered` says what was missing (`Parts`, each with its `Service`, `Instance`, `Value` or `Err`; `Failed`;
  `TimedOut`; `Targets`). `Timeout` is the deadline of the whole gather. `ScatterGatherStream` yields the parts as they
  arrive instead; the retry policy applies until the first part, and breaking out of the loop drops the later parts.
- **Stream.** Nothing is sent until the range starts, and each range sends the query anew. An error is the last thing the
  sequence yields. Breaking out of the loop, an item that does not decode, lost parts and the local guard cancel the
  stream at the hub, which tells the handler, so credit and goroutines are released. A stream is retried only until its
  first item; after that nothing is retried, and a lost hub stream ends the sequence with `ErrOutcomeUnknown`.
  `StreamWriter.Send` waits for credit at most `StreamCreditTimeout` (10 minutes), after which the stream ends with
  `TIMEOUT` and the handler's context is cancelled; its permit and slot return only when the handler returns.
- **Subscribe.** Updates are hot: the hub relays them from the open on, up to the credit window.

```go
// Serving a subscription: the initial result now, updates whenever you emit them. The type
// arguments are the query, its initial result and its updates, as Subscribe[I, U] reads them.
updates, _ := snodra.SubscriptionQueryHandler[WatchOrder, OrderStatus, OrderStatus](app, func(_ context.Context, q WatchOrder) (OrderStatus, error) {
	return OrderStatus{Status: "placed"}, nil
})
updates.Emit(func(q WatchOrder) bool { return q.OrderID == "o-1" }, OrderStatus{Status: "shipped"})

// Following one.
sub, err := snodra.Subscribe[OrderStatus, OrderStatus](ctx, app.Queries(), WatchOrder{OrderID: "o-1"})
if err != nil {
	return
}
defer sub.Close()
fmt.Println(sub.Initial.Status)
for u, err := range sub.Updates() {
	if err != nil {
		return
	}
	fmt.Println(u.Status)
}
```

`SubscriptionQueryHandler[Q, I, U]` returns `*Updates[Q, U]`, typed by the query and its update:
`Emit(match func(Q) bool, update U) int` reaches every open subscription whose match function accepts and returns how
many it reached; `Complete` and `Fail` end them. The type is declared to the hubs as a subscription type
(`Register.subscription_query_types`) on every registration, so a hub serves it with `Subscribe` only: a `Send`,
`Stream` or `ScatterGather` of it, and a `Subscribe` of a query type that is not declared a subscription type, fail
with `INVALID_REQUEST` (a type nobody registered is `NO_HANDLER`). A subscription takes no permit and no handler slot, and `MaxSubscriptions` bounds
them. The caller's context bounds the whole subscription: when it ends, the subscription is cancelled at the hub.
`Updates()` can be ranged over once.

## Errors

A failed `Send`, `ScatterGather`, `ScatterGatherStream`, `Stream` or `Subscribe` is one of:

| Error | Test with | Meaning |
|---|---|---|
| `*snodra.Error` | `errors.As` | the hub's, the handler's or, in a service without a hub, the library's own answer, by `Code` (`CodeNoHandler`, `CodeTimeout`, `CodeHandlerDisconnected`, `CodeHandlerError`, `CodeUnauthenticated`, `CodeInvalidRequest`, `CodePermissionDenied`, `CodeResourceExhausted`, `CodeCancelled`), with `Message` and, for `CodeHandlerError`, `Details`; a `CodeNoHandler` whose hub message names the live contracts (`; live: (payload 2, response 2)`) keeps it in `Detail`, which `Error()` appends after the fixed text |
| `ErrNeverSent` | `errors.Is` | the request was written to no hub within the call's timeout (5 s without one): sending it again is safe |
| `ErrOutcomeUnknown` | `errors.Is` | the request was written and no answer arrived: the handler may or may not have run |
| `ErrLostParts` | `errors.Is` | a stream or gather lost parts that were already announced |
| `ErrReservedHeader` | `errors.Is` | a `Header` name the library sets itself; nothing was sent |
| the context's error | `errors.Is` | the context ended first; once the request was written it comes with `ErrOutcomeUnknown`, else with `ErrNeverSent` |

A request for a contract nobody serves, with the schema catalogue on, fails with `CodeNoHandler` and a `Detail` such as
`no handler for orders.PlaceOrder (payload 1, response 1); live: (payload 2, response 2)`: the versions an instance
serves now, to set against the `MessageVersion` of the request type and of the reply type. In a service without a hub
(`HubEnabled(false)`), a command or point query of a type none of its handlers takes fails at once with `CodeNoHandler` and
the message `no handler for type <type>`, never retried.

A context deadline is the caller's timeout; a cancelled context returns at once with `context.Canceled`, together with
`ErrOutcomeUnknown` once the request was written (or, for a request answered in-process, once its handler failed after
the cancel). The library's
own `TIMEOUT` is returned when no answer came within the hub's bound for the request plus 1 s.

## Identity

`snodra.CallerFrom(ctx)` returns who sent the request being handled, read from its forwarded token once it is
verified against `snodra.JWKS`: `Subject` and `Roles`. It returns false for an anonymous caller and outside a handler.
Without a JWKS no token is an identity: every caller is anonymous, and the token only goes on with the requests the
handler sends. A header that is not a bearer token (the `Bearer` scheme is read in any letter case), or a token that is
not a signed JWS, is answered `UNAUTHENTICATED` with or without a JWKS, before the handler is looked up.
`snodra.MessageFrom(ctx)` returns the request's id, type, correlation id and headers. `RolesClaim`
says where roles are read in the token, and `ForwardJWT` whether outgoing requests carry the handled request's token.

## Lifecycle

`snodra.New` builds an `App` from options and connects to nothing; it fails on missing or invalid settings. Then:

- `App.Start(ctx)` opens a connection to every hub and returns at once; each registers and reconnects on its own. No
  handler can be registered after it.
- `App.Ready(ctx)` waits until every hub has acknowledged the registration: one hub being enough to serve is not enough
  here, so while a configured hub is down `Ready` waits (`App.HubIDs` tells which hubs serve). When a hub that has not
  acknowledged it refuses the registration, or no access token can be had, `Ready` fails at once with a
  `*snodra.RegistrationRejectedError` carrying the `Rejection`. Without a hub (`HubEnabled(false)`) it never reports ready.
- `App.Run(ctx)` starts, waits for `ctx` to end, then shuts down within 15 s.
- `App.Shutdown(ctx)` leaves the hubs in order: an empty registration so requests route elsewhere at once, then every
  subscription served here ends, then the handlers in flight (at most 5 s), then the stream half-close. It returns by
  `ctx`'s deadline. A handler that ignores its context outlives `Shutdown`: the library cannot stop a goroutine, so it
  stops waiting for it.
- `App.HubIDs`, `App.Rejection` and `App.SubscriptionsServed` report the state of the connections;
  `App.HandlersInFlight()` counts the requests from the hubs being served, and `App.AwaitHandlersIdle(ctx)` waits until
  there is none. `App.AuthStatus()` reports the credential ([Credential status](/docs/messaging/go/configuration/#credential-status)).

### Hub notices

A hub with the `snodra-catalog` add-on writes a `Notice` on an instance's stream when a contract the instance sends,
serves or consumes is deprecated (`DEPRECATED`) or breaks its type's compatibility policy (`INCOMPATIBLE`); see
[the protocol](/docs/server/protocol/). A notice is informational: the instance keeps working. On every notice, before
the `RegisterAck` as after it, the library

- logs it at WARN, once per (kind, type, payload version, response version, event) per stream session (the hub itself
  sends a contract's notice at most once per session per hour), with the hub id, the contract and the hub's message:
  `msg="the hub sent a notice about a contract this instance uses" hub_id=hub-1 kind=deprecated type=orders.PlaceOrder
  contract="orders.PlaceOrder v1 (response v1)" message="use v2" retire_at=2027-03-01T00:00:00.000Z` (no `retire_at`
  without a retirement date; an event contract reads `contract="event orders.OrderPlaced v3"`);
- counts it with `Instrumentation.NoticeReceived(kind, type)` (added in v0.25.0: an `Instrumentation` of your own
  that embeds `snodra.NopInstrumentation` keeps compiling, one that does not must add the method), which
  `observability` exports as
  `snodra.hub.client.notices` (Prometheus `snodra_hub_client_notices_total`): `kind` is `deprecated`, `incompatible`
  or `unknown` (a kind a later hub added, never an error), `type` the contract's message type;
- hands it, as a `snodra.Notice` (`Kind`: `NoticeDeprecated`, `NoticeIncompatible` or `NoticeUnknown`, whose `String()`
  is the label; `Type`, `PayloadVersion`, `ResponseVersion` (0 for an event contract), `Event`, `Message`, `RetireAt`
  (the zero `time.Time` for none), `HubID` (the hub's address before the ack)), to every callback given with
  `snodra.OnNotice`, in the order given:

```go
app, err := snodra.New(
	snodra.ServiceName("orders-service"),
	snodra.FromEnv(),
	snodra.OnNotice(func(n snodra.Notice) {
		if n.Kind == snodra.NoticeDeprecated {
			fmt.Printf("%s v%d is deprecated: %s\n", n.Type, n.PayloadVersion, n.Message)
			if !n.RetireAt.IsZero() { // the zero time: no retirement date
				fmt.Printf("it retires at %s\n", n.RetireAt.Format(time.RFC3339))
			}
		}
	}),
)
```

The callbacks run one notice at a time, in arrival order over every hub, on a goroutine of the library, never on the
stream's read loop: a slow callback holds up only the notices behind it, and one that panics is logged at WARN with its
stack and the next one runs as usual. `App.Shutdown` waits at most 1 s for the notices still queued, after the streams
closed; past it no callback starts (one already running is not interrupted) and the rest are dropped, logged at DEBUG
with their count.

### Several hubs

An instance opens one stream to every hub it is given, each with the identical registration, and knows a hub by its
`RegisterAck.hub_id`. A second address that answers a hub id already served is parked and takes over if the first goes
away. With one `dns:///name:port` target, every address is a hub, resolved again every 30 s: an address that leaves the
answer is drained and closed, a new one is connected.

A unary request a hub answers `NO_HANDLER` goes to the other live hubs in turn, with the same id and its full timeout;
a hub that declined or did not take the request is not tried again in the same call. When every live hub declined, the
last `NO_HANDLER` is the answer at once; when the call's deadline passes with a live hub still untried, it fails with
`ErrNeverSent`. Without a routing key, the next hub is `list[counter % size]` of the untried live hubs, the counter
being the one round-robin counter of unkeyed requests (a caller must not rely on which hub comes next). Every later registration is followed by a heartbeat, which counts toward
the silent-hub rule.

## Telemetry

The core only defines an interface (`snodra.Instrumentation`, installed with `snodra.Telemetry`) and costs nothing
without one. The separate module `github.com/snodra/snodra-messaging-go/observability` (package `observability`) implements it on
the OpenTelemetry API
(the application installs the SDK and its exporters):

```go
app, err := snodra.New(
	snodra.ServiceName("orders-service"),
	snodra.HubAddress("snodra-server:7000"),
	snodra.Telemetry(observability.New()), // uses the global OpenTelemetry providers
)
```

```sh
go get github.com/snodra/snodra-messaging-go/observability@v0.25.0
```

`observability.New` takes `WithMeterProvider`, `WithTracerProvider` and `WithPropagator` to use others than the global ones. One
instrumentation serves one `App`. The library exports the hub client's, the outbox's, the event processors', the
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

The request duration covers a `Send` from the call to its result, retries included; a call its caller
cancels, a call its options refuse and a call answered in-process record no metric.

- **Outbox.** Every send attempt of the relay counts once, `ok` when the event store took the event, else `failed`; both
  series exist at 0 from the relay's first count of the outbox. The relay counts the outbox after a poll, at most every
  5 seconds: the entries neither sent nor given up, whichever instance holds them (`pending`), and the age of the
  oldest of them (`oldest.age`, 0 when none). The relay counts only for an instrumentation that asks for it, a
  `snodra.OutboxCounter` whose `CountsOutbox()` answers true, as `observability.New` does: counting costs two message
  store queries every 5 seconds, and an `Instrumentation` of your own that does not ask (a tracing-only one, for
  example) never triggers them. An instance whose relay is off (`OutboxEnabled(false)`) has no outbox gauges.
- **Consumed events.** Each record counts once per processor at its final outcome: `handled` (its handlers ran, or
  only the default processor's sagas), `duplicate` (its marker or its own dead letter existed), `skipped` (a type the
  processor does not handle, or another version of one it does), `failed` (given up without a dead letter: mode
  `log`, a message store without the dead-letter port, or a saga stage that failed every attempt) or `parked` (taken by the dead letters). `type` is the record's type when the processor handles it, else
  `other`, a record without a type included, so the label set stays bounded. A record left unacknowledged for a
  redelivery counts nothing until then. Each attempt of a processor's handlers for a delivered record (its transaction,
  marker and handlers) is timed into `snodra.event.handler.duration`, whether the handlers ran, failed or found the
  marker.
- **Processors.** Sampled every 5 seconds from the status the instance reports to the hubs, for every processor it
  started: `state` is 1 for the current one of `starting`, `running`, `paused`, `failing` and `stopped` and 0 for the
  others; `lag` has one series per segment assigned here whose lag is known (0 means caught up), and a segment that
  leaves the assignment reads 0 at the next collection, then its series ends; `dead.letters` is the processor's letter
  count in mode `collection`, 0 in the other modes. With several metric readers on one meter provider, only the
  reader that collects first sees a departed segment's 0.
- **Sagas.** `type` is the saga type's name. An instance an event creates counts `started`, one an event or a
  deadline ends counts `ended`, once the handling committed. Each handling of an event by a saga type counts one
  `snodra.saga.events`: `handled` (applied to an instance, or one started), `no_match` (no live instance matched and
  the event starts none), `conflict` (an attempt lost a race for an instance or its marker: one per lost
  attempt; the last is then parked) or `parked` (its attempts failed and it was parked); a duplicate counts nothing. A deadline whose
  handler ran counts `snodra.deadlines.fired` under its name. `snodra.saga.command.failures` counts a
  `SagaCommandFailed` nothing in the service handled (no saga took it and no ordinary handler handles it) or whose
  delivery was given up, `type` the failed command's type and `reason` its stored reason (`NO_HANDLER`, `DENIED`,
  `INVALID`, `FAILED`, `UNKNOWN_OUTCOME`, `EXHAUSTED`); a saga's event the outbox refused counts there too, under the
  event's type with `INVALID`. The saga counters have no description, and a series starts with its first count.
- **Saga gauges.** In an instance with saga types, the live (not ended) instances per saga type (`sagas.active`,
  every saga type of the service included, at 0 when it has none) and the commands and events saga handlers recorded
  that the relay has not dispatched yet (`saga.dispatch.pending`) are counted in the message store every 15 seconds,
  whichever instance holds them; the scheduled deadlines past their due time per name (`deadlines.due`) are counted
  after every poll of the deadline scheduler. A type or a name counted once keeps its series, at 0 when it has
  nothing. The library counts only for an instrumentation that asks for it, a `snodra.SagaCounter` whose
  `CountsSagas()` answers true, as `observability.New` does: counting costs two store queries every 15 seconds and one
  after every deadline poll (every second by default), and an `Instrumentation` of your own that does not ask never
  triggers them.
- **Idempotent handlers.** Each call of a `IdempotentCommandHandler` or `IdempotentEventHandler` handler counts one
  `snodra.external.calls`, `handler` the handled message's type: `succeeded` (the body ran and its success was
  recorded), `replayed` (the stored reply of an earlier success was returned), `failed` (the body failed for good, or
  a stored failure was returned), `retryable` (the body asked for a later attempt, another call of the key is in
  flight, or a de-duplicating partner's success could not be recorded) or `unknown` (the external system may or may
  not have acted). A call whose record could not be written before its body, or whose body was cancelled, counts
  nothing.

The instrumentation scope is `snodra` (`observability.ScopeName`), as in every official library. A request a handler
serves gets a server span named after the message type, a child of the request's `traceparent`, and the requests the
handler sends and the events it publishes carry its trace context.

## Events

An event is a message type like a command or a query: a Go type with `MessageType() string`, whose payload is a JSON
object. `Publish` builds it and appends it to the service's outbox, for example
`snodra.Publish(ctx, app.Events(), OrderPlaced{OrderID: cmd.OrderID, Total: cmd.Cents}, snodra.Key(cmd.OrderID))`.

`Publish` needs the message store and the event store ([Add-ons](#event-stores-and-message-stores)); without them the
first call fails, naming the missing one. It returns once the entry is appended, not when the event reaches the event
store. The event's type is `E`'s `MessageType`, its id a fresh UUID, its timestamp the creation time, and `Key` is its
order key (an empty key is a key; without `Key` the event has none). A payload that is not a JSON object, or whose
integers do not fit in a signed 64-bit integer, fails with `ErrInvalid` and nothing is appended.

### Event headers

Every published event carries the first six headers and `snodra-schema-version`; `traceparent` is added when the work
that published it carries a trace context. `Publish` stores the correlation id, the user id and the trace context in the outbox; the relay adds
the type, id, timestamp and source from the entry, so a store never holds a stale copy of them.

| Header | Content |
|---|---|
| `type` | the event's type name, for example `orders.OrderPlaced` |
| `id` | the event's id (a UUID): the key of every duplicate check |
| `correlationId` | the correlation id of the message being handled when the event was published; a new UUID when there is none |
| `timestamp` | when the event was created, RFC 3339 in UTC with milliseconds (`2026-10-28T14:03:22.000Z`) |
| `source` | the publishing service's name, not the event store's source |
| `userId` | the acting user's id: the verified caller's subject, or the userId of the event being handled; empty for a system event. A token never crosses into an event |
| `traceparent` | the W3C trace context of the work that published it, when that work carries one; with a `Telemetry` instrumentation, the one its `Inject` writes (the handling's span, or the application's own, with its `tracestate`), as for a sent request |
| `snodra-schema-version` | the `MessageVersion` of the event type, always explicit (`HeaderSchemaVersion`); not one of the seven in `EventHeaders` |

`snodra.EventHeaders` lists the seven names in order, and `snodra.HeaderID`, `HeaderType`, `HeaderCorrelationID`,
`HeaderTimestamp`, `HeaderSource`, `HeaderUserID` and `HeaderTraceparent` are the constants, with `HeaderSchemaVersion` beside them. The names are
header keys of `snodra.OutgoingEvent` and `snodra.Delivery`; the event key is not a header, it is the event store's
key. Outside any handling an event has no traceparent (unless the instrumentation writes the application's own span)
and its correlation id is a fresh UUID.

### The outbox and the relay

`Publish` appends in the transaction carried by its context: the one `store.Begin` started, the service's own
transaction bound with the SQL add-on's `WithTx` or the MongoDB add-on's `WithSession`, or a short transaction of its
own when the context carries none. A rolled-back transaction leaves no event. A committed one leaves an entry the
relay will publish.

Every instance runs one relay unless `OutboxEnabled(false)` (`SNODRA_OUTBOX_ENABLED=false`):

- **Claimed under a lease.** A relay claims pending entries in `(CreatedAt, Seq)` order, up to the batch size, and
  holds them for the lease (`SNODRA_OUTBOX_LEASE_MS`, 2 minutes by default). A crashed relay's entries are claimed
  again once its lease has passed; nothing is lost.
- **Sent one after the other.** The relay publishes an entry, then marks it sent. A crash between the two publishes
  the event again after the lease, and consumers skip the duplicate by its marker.
- **Order per key, per relay.** Events with one key reach the event store in publish order while one relay sends
  them. Several relays can claim different batches, so batches of different instances are not ordered against each
  other; run the relay on one instance (`OutboxEnabled(false)` on the others) when the order of everything one
  instance publishes must hold.
- **Failures.** An event the store rejects for good (`ErrRejected`) or finds invalid (`ErrInvalid`) is given up at
  once; any other failure, `ErrUnsupported` included, counts an attempt and ends the batch, so the next claim retries
  that entry before the later ones. After `SNODRA_OUTBOX_MAX_ATTEMPTS` sends the entry is marked failed and logged.

### Event handlers

`EventHandler[E Message](app, func(ctx context.Context, e E) error, opts ...EventOption)` registers a handler of the
event type `E`; `ProcessingGroup(name)` puts it in a named processor. As for the other handlers, registration happens
before `Start` (or `Run`) and an error is returned at once and again by `Start`.
An event handler that calls an external system can be registered with `IdempotentEventHandler` instead
([Idempotent event handlers](#idempotent-event-handlers)).

A handler runs inside the processor's transaction, together with the event's processed-event marker:

1. the store records the marker (`processor:<processor>:<eventId>`) in a transaction;
2. a marker that exists already means the event is a duplicate: no handler runs and the record is acknowledged;
3. every handler of the type, in registration order, runs in the same transaction (an error in one fails the record);
4. the transaction commits, and only then the record is acknowledged.

So the handler's own writes and the marker commit together, and a record that comes again after a crash is skipped
instead of handled twice. An event type the processor has no handler for is acknowledged and runs nothing.

A record of a type the processor handles whose `snodra-schema-version` names another version than the handlers'
`MessageVersion` is skipped the same way: acknowledged, never retried and never parked, with the processor's position
advancing, so a newer publisher and an older consumer coexist. Skips are counted by the processor; each record is
logged at debug, and the first skip of a (type, version) at info. The saga stage applies the same rule to its events. An
absent header reads as version 1. A value that is not a version (`[1-9][0-9]*` in an unsigned 32-bit range) makes the
record invalid, like the next case.

A record without a `type` header, or whose payload is not a JSON object for a type the processor handles, can never be handled:
in mode `collection` it is parked as an `INVALID` letter, in `event-store` it is published to the dead-letter source,
and in `log` it is logged and skipped. A payload that does not decode as the handler's type is not retried either: in
`collection` it is parked as a `HANDLER_FAILED` letter with `InvalidMessage` as its error type, and in the other modes
it is published or logged like any other exhausted record. A handler that fails is tried up to
`SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` times (5 by default), the first included, one second apart; after that the record
becomes a dead letter, according to [`DeadLetterMode`](#dead-letters). A subscription that fails is reopened after 1 s,
doubling up to 30 s, and the wait starts over after a delivery or a subscription that lived 30 s.

An event handler has no caller: `CallerFrom` reports false (an event carries a user id, never a token).
`MessageFrom` returns the event's id, type, correlation id and headers. What the handler publishes carries that
correlation id, that user id and its trace context.

### Processors

| Processor | Registered with | Subscription | Markers |
|---|---|---|---|
| `default` | `EventHandler` without `ProcessingGroup` | `<prefix>.default` | `processor:default:<eventId>` |
| `<name>` | `EventHandler` with `ProcessingGroup(name)` | `<prefix>.<name>` | `processor:<name>:<eventId>` |

The prefix is the service name unless `SubscriptionPrefix` (`SNODRA_EVENTS_SUBSCRIPTION_PREFIX`) sets one.

A processor name matches `[a-z0-9][a-z0-9-]{0,47}` (at most 48 characters) and is never `default`. One event type in
two processors reaches both, each in its own transaction and marker family: a failure in one does not affect the
other. `ProcessorSubscription(prefix, name)` and `ProcessorMarker(processor, eventID)` return the strings above.
Every instance of a service that registers a handler for a processor reads that subscription; the instances share its
segments, so a segment is read by one instance at a time.

**A new processor reads from the beginning of what the event store keeps.** Moving a handler from `default` to a
named processor, or adding a handler of an event type that has history, runs it over every event still in the store's
retention: the new subscription and its marker family are new. That is what a projection wants when it can rebuild;
a handler with effects outside the database repeats every one of them. Leave such a handler in `default`, or move the
new subscription to the end of the source before you deploy it with the event store's own tooling (for Kafka, reset
the consumer group `<prefix>.<name>` to `latest` while it has no member). A changed prefix makes every processor's
subscription new in the same way.

`ConsumerEnabled(false)` (`SNODRA_EVENTS_CONSUMER_ENABLED=false`) stops the instances reading event subscriptions, for a tool
that only publishes.

## Processor status

Every status report (`SNODRA_SERVER_STATUS_INTERVAL_MS`, 5 s by default) carries one `ProcessorStatus` per processor
that has started on this instance, and the whole list every time. The status is built from memory and never waits on the
event store, the message store or a handler, so it cannot delay a tick or a consumer. The hub shows it in its topology,
`GET /api/v1/processors` and the dashboard's Processors page; this library has no local status method.

| Field | Content |
|---|---|
| `name`, `subscription`, `source` | the processor, its subscription `<prefix>.<processor>`, and the event store's source |
| `state` | `PROCESSOR_STOPPED` while its consumer does not run (stopping, or out of its subscription for a reset, with `operation_id` set); else `PROCESSOR_PAUSED` while [paused](#pause-and-resume); else `PROCESSOR_FAILING` for 60 s after a record exhausted its attempts, a letter could not be parked or the subscription reported an error; else `PROCESSOR_STARTING` before the first assignment and between a `Revoked` and the next `Assigned` (an empty assignment counts as assigned: such an instance is running); else `PROCESSOR_RUNNING` |
| `segments` | the assignment, sorted by `SegmentOrder`; per segment `position` (the next position this instance delivers), `committed` (after its last acknowledgement), `head` and `lag` (`committed` to `head`, `position` to `head` without a commit; `-1` when unknown, never negative otherwise), and `replay_until` while an open replay range has not been passed |
| `processed_total`, `failed_total` | records whose delivery completed, a skipped duplicate included, and records that exhausted their attempts, since start (`SEQUENCED` and `INVALID` letters count in neither) |
| `dead_letters` | `DeadLetterStore.Count` at start, every 30 s and right after this instance parked a letter; `0` unless the mode is `collection` |
| `last_error`, `last_error_at_ms` | the last failure's error message (a plain `err.Error()`, with no type prefix), never the payload, cut at 512 bytes |
| `event_types`, `dead_letter_mode` | the types with a handler in the processor, sorted; the [dead-letter mode](#dead-letters) |
| `operation_id` | the reset operation holding the processor's lock, empty when none |
| `replaying` | an open replay range on this instance's subscription has not been passed |
| `event_store`, `capabilities` | the event store's `Name()` and its `Capabilities()`, distinct and sorted, each within the protocol's 64-byte name bound |

## Processor control

The hub is the control plane: its dashboard and HTTP API pause, resume and reset a processor on every instance, and
work its dead letters (see [the hub's processor control](/docs/server/processor-control/), which owns the routes and
the write credential). The hub keeps nothing. Each processor's pause, reset lock and replay ranges live in the service's
message store, in the processor-control port, which every instance reads once at start and then every 5 s; a
`ControlRequest` is only the fast path, and an instance that missed one converges on its next poll.

Every request is handled off the hub stream's read loop, one at a time per processor, in arrival order, and answered
with **exactly one** `ControlReply` carrying the request's `control_id`, on the stream the request arrived on (a
reply for a stream that is gone is dropped and logged at debug). An unknown action is `CONTROL_REFUSAL_INVALID`; a
processor this instance does not run is `CONTROL_REFUSAL_UNKNOWN_PROCESSOR`; a panic or a store failure inside an
action is `CONTROL_REFUSAL_FAILED`. Every action is logged at INFO with its control id, processor, action and result.
The actions are `pause`, `resume`, `reset_prepare`, `reset_execute`, `reset_finish`, `dead_letter_list`,
`dead_letter_retry`, `dead_letter_retry_all` and `dead_letter_discard`; a refusal is one of `INVALID`, `LOCKED`,
`NOT_PREPARED`, `SUBSCRIBERS_ACTIVE`, `RESET_HANDLER_FAILED`, `UNKNOWN_PROCESSOR`, `NOT_FOUND`, `UNSUPPORTED` or
`FAILED`, with a message cut at 512 bytes.

### Pause and resume

A pause is written to the message store first, with the request's control id as its author (`local` for a local
write), and then applied here: the processor's subscription stops delivering **without leaving it** (the event store
keeps the assigned segments, and a record fetched before the pause comes again on the resume), and the status reads
`PROCESSOR_PAUSED`. A resume clears the stored pause and delivers from where it stopped. The state is idempotent, so a
repeated pause is not an error.

The service's own code does the same with `app.ProcessorControl().Pause(ctx, processor)` and
`app.ProcessorControl().Resume(ctx, processor)`, by `local`: the pause is written to the message store (every instance follows at its next poll) and applied
here at once, so the status reads `PROCESSOR_PAUSED`, then `PROCESSOR_RUNNING` again once resumed. Each fails, changing
nothing, with an error wrapping `snodra.ErrInvalid` that names the processor when this instance does not run it (or has
not started), with the store's error when the message store cannot keep the pause, or with `ctx`'s when it ended; the
store write is bounded at 5 s.

A processor that starts while the stored state says paused starts paused; it reads the state before it subscribes, so a
pause is never missed between a restart and the first poll. A service with event processors whose message store lacks
the processor-control port, or the dead-letter port in dead-letter mode `collection`, fails `Start` naming the port
and the store.

A pause stops subscription delivery only: dead-letter actions keep working (a retry runs the handler directly), and the
status tick, the control queue and the rest of the library are unaffected. A reset lock is separate from a pause: a
reset leaves the processor stopped, and the finish resumes consumption still paused if it was paused before.

## Reset and replay

A reset moves the subscription of a processor to a new position as a **leased operation**, in three control actions.
The state lives in the message store's `processor_control` state (the `snodra_processor_control` table in SQL, the
`processor_control` collection in MongoDB, one row or document per processor): its pause, its operation
`{id, kind: "reset", lease_until, prepared_at}`, and its open replay ranges. `ProcessorControlStore` is the port
(`Get`, `SetPaused`, `Lock`, `Extend`, `Release`, `Expire`, `SetReplay`, `RemoveRange`), and `ProcessorControlState`,
`ControlOperation` and `LockOutcome` are its values; every write is a write of its own, outside any transaction.

1. **Prepare.** `reset_prepare` takes the processor's lock for the operation id until the requested lease (at least
   1 s) and leaves the subscription: the consumer cancels its subscription and waits until it has left it (a record
   still in flight is not acknowledged and comes again after the reset), and the status reads `PROCESSOR_STOPPED` with
   `operation_id`. Preparing the same operation again renews its lease; another operation holding an unexpired lease is
   `CONTROL_REFUSAL_LOCKED`, and an operation that already ended on this instance is
   `CONTROL_REFUSAL_NOT_PREPARED`. An instance that starts, or polls, while a foreign lock it was not prepared for is
   unexpired keeps out of the subscription too.

   The prepare waits at most 8 s, counted from its arrival, for the consumer to leave: the handler of the record in hand
   is cancelled at 5 s (its context ends, its transaction rolls back, the record stays unacknowledged). It answers ok
   only when nothing still runs; a handler that ignores its cancellation and still runs at 8 s makes it refuse
   `CONTROL_REFUSAL_FAILED` ("the subscription did not stop within 8s: ..."), and the operation keeps the lock. Every
   other stop of a consumer for a reset lock (the control poll's included) is bounded the same way and never holds the
   processor's control requests: a reader still running is left behind, told to stop, and the processor reads again
   only once it has ended.
2. **Execute.** `reset_execute` must be answered by the instance that prepared the operation (`NOT_PREPARED`
   otherwise). The event store's admin plans the target per segment; a plan with members still reading is
   `CONTROL_REFUSAL_SUBSCRIBERS_ACTIVE` and nothing changes. Then, in this order: the processor's reset handlers (only
   when something replays), the deletion of its stage-1 markers in the ranges, the ranges written to the state, a
   second check that no instance reads the subscription, and the commit of the new positions. The execute renews its
   lease every 10 s (at most a third of it) and refuses with `FAILED` "lease lost: ..." after 120 s or when the lease
   cannot be renewed, before moving anything more. Its reply carries the ranges, the markers deleted and the number of
   reset handlers that ran.
3. **Finish.** `reset_finish` releases the lock, remembers that the operation ended on this instance and consumes
   again, still paused if it was paused before. A finish for an operation nothing holds is OK (it never claims to have
   released a lock); another operation's lock is `NOT_PREPARED`. A late renewal after the finish never takes the lock
   again: an operation that ended here (finished, aborted, its lease passed or its lock lost) is remembered for at
   least `max(2 x lease, 60 s)`, at most a day, and a prepare or renewal of it is refused `NOT_PREPARED`.

A hub that dies mid-reset stops renewing: the lease passes, and every instance releases the operation on its next poll
(`Expire`) and consumes again by itself; an execute in flight gives up at its limit and refuses. A refusal after the
reset handlers ran is **not "nothing changed"**: their effects stay, and the message says what else happened, for
example `reset handlers ran (2), 37 markers deleted, replay ranges written, positions not moved: retry the reset`.

**Targets.** `ResetEarliest` moves every segment to its first position (everything the event store still keeps is a
replay); `ResetLatest` moves it to its head (nothing is replayed); `ResetTimestamp{TimestampMs}` to the first position
appended at or after that time (else the head); `ResetPositions{Positions: []SegmentPosition{{"0", "42"}}}`
moves the listed segments, each once, and leaves a segment it does not list at its committed position. An
unknown segment or a position past the head is `INVALID`. These are the same values the hub's reset target carries,
and an add-on's `SubscriptionAdmin.Plan` returns one `ReplayRange` per segment it addresses.

**Ranges and replay.** A `ReplayRange{Source, Segment, From, Until}` means the records of `Segment` at positions
`From` (inclusive) to `Until` (exclusive) are a replay; `From` is the target, `Until` the subscription's committed
position before the reset (empty when it had none). Only a range with `Until` set and `From` before it replays
anything; `latest` makes none. A replay reads the old records again, and the [version rule](#event-handlers) applies to
each of them: after a type changed version, a replay or a reset skips the records of the older version (acknowledged,
counted as skipped, their handlers not run). A service consumes one version of an event type, so to migrate either
publish the changed shape under a new event type name and consume that, or finish consuming the older records before
the new version is deployed. In a replay the processor's handlers run again except those registered with
`DisallowReplay()`, the stage-1 marker is still recorded (and the record acknowledged), and the sagas are never run.
The range closes once the committed position of a segment this instance holds (or its next
position while nothing is committed) reaches its `Until`: the instance removes it from the state, and the status stops
showing `replaying`; another instance's range is left to that instance. A reset never touches the dead letters.

```go
// Once per reset that replays anything, on the instance that executes it, before any marker
// or position moves. An error (or a panic) stops the reset with RESET_HANDLER_FAILED; the
// handlers that ran have run.
err := snodra.ResetHandler(app, "orders", func(ctx context.Context, reset snodra.ResetContext) error {
	if _, whole := reset.Target.(snodra.ResetEarliest); whole {
		return orders.DeleteAll(ctx) // the projection is rebuilt from the replay
	}
	return nil
})

// Never again in a replay: an effect outside the database.
err = snodra.EventHandler(app, func(ctx context.Context, e OrderPlaced) error {
	return mail.Confirm(ctx, e)
}, snodra.ProcessingGroup("orders"), snodra.DisallowReplay())
```

`ResetHandler` registers before `App.Start` (like every handler; a late call is `ErrRegistrationClosed`), takes the
`default` processor or a name matching `[a-z0-9][a-z0-9-]{0,47}`, and runs its handlers in registration order. A
processor with a reset handler must also have an event handler, or `Start` fails: no reset of it could ever run.
`ResetContext` is `{Processor string, OperationID string, Target ResetTarget, Ranges []ReplayRange}`; `Ranges` is never
empty when the handlers run.

## Dead letters

A record a processor cannot handle is kept, not only logged. `DeadLetterMode` (`SNODRA_EVENTS_DEAD_LETTER_MODE`) chooses
where it goes:

| Mode | What happens | Sequenced per key | Hub control |
|---|---|---|---|
| `collection` (default) | parked in the message store's dead letters (`dead_letters` in MongoDB, `snodra_dead_letters` in SQL), then the record is acknowledged | yes | list, retry, retry-all and discard |
| `event-store` | published to the event store's dead-letter source `<source>.dlt` (`DeadLetterSource`), which needs `CapabilityNativeDeadLetter`; the record is acknowledged once the store took it (one publish waits at most 30 s; a failed one is tried again on the record's redelivery). **The topic or stream must exist** | no | none (the destination is the operator's) |
| `log` | logged (never the payload) and skipped | no | none |

The three reasons, per processor and stage 1 only:

- `DeadLetterHandlerFailed` (`HANDLER_FAILED`): the processor's handlers failed on every attempt (`Attempts` is the
  invocations made; one for a payload the type cannot be read from). It blocks its key.
- `DeadLetterSequenced` (`SEQUENCED`): the record's key has an earlier letter in this processor; it is parked without
  running the handlers, and `BlockedBy` names the key's head letter. A record without a key is never sequenced. It
  blocks its key.
- `DeadLetterInvalid` (`INVALID`): no `type` header, or a value that is not a JSON object for a type the processor
  handles. It blocks nothing and can only be discarded. A type no handler of the processor knows is skipped, not a
  letter.

A letter's id is `LetterID(processor, source, segment, position)`, that is
`<processor>:<source>:<segment>:<position>` (`<processor>:<topic>:<partition>:<offset>` on Kafka), so a redelivered
record finds its own letter and is acknowledged instead of parked twice. A letter has `ParkedAt`, `LastAttemptAt` and
`ExpireAt` (30 days after it is parked; the store's retention removes it), and its `Replay` flag says it was parked
while its processor replayed the record, so its retry is a replay too. The document keeps the record's `Key`, `Headers`,
`EventID` (the `id` header), `EventType` (the `type` header) and `Payload` byte for byte.

In `event-store` mode the published event carries the record's key, value and headers (minus the six the library
writes) and six `snodra-dlt-*` headers: `snodra-dlt-processor`, `snodra-dlt-reason`,
`snodra-dlt-error` (`<type>: <message>`, at most 2000 characters), `snodra-dlt-original-topic`,
`snodra-dlt-original-partition` and `snodra-dlt-original-offset`.

**Working the letters through the hub.** These actions answer only in mode `collection`; in `event-store` and `log`
every one is refused `INVALID` ("there is nothing to list, retry or discard").

- `dead_letter_list` takes a limit of 1 to 100 and answers the oldest letters first, without payloads or headers, with
  the processor's total count.
- `dead_letter_retry` retries one letter: the processor's handlers for its type run in stage 1 under the record's
  marker, and the letter's deletion is in the same transaction, so a failure keeps the letter (`Attempts + 1`, the new
  `Error` and `LastAttemptAt`, reason `HANDLER_FAILED`) and a crash can neither handle it twice nor handle it and keep
  it. The outcome is `Retried`, `Duplicate` (a marker existed already: the letter is deleted), `Failed`, `Blocked`
  (the key's earlier letter must go first; the detail names it), `Skipped` (the record names another version of its type
  than the processor consumes: the letter is deleted without running a handler, and the detail gives the letter's
  version and the consumed one), `NotRetriable` (`INVALID`, no event type, or a `snodra-schema-version` that is not a
  version) or `NotFound`. No back-off; the sagas are not re-run.
- `dead_letter_retry_all` goes per key in position order, keys by their head letter's `ParkedAt`, a key stopping at its
  first failure (its later letters count as `blocked`), then the keyless letters by `ParkedAt`; `INVALID` letters and letters of another
  version are `skipped`. It answers the counts `retried`, `failed`, `blocked` and `skipped`.
- `dead_letter_discard` deletes a letter (`NOT_FOUND` when it is gone); discarding a key's head unblocks its next
  letter. A letter that expires unblocks its key too.

**Working the letters from the service's code.** `app.DeadLetters()` offers the same operations to the service's own
admin endpoints or tools, run by the same code as the hub's actions:

```go
letters := app.DeadLetters()
parked, err := letters.List(ctx, "", 0)          // every processor's, oldest first; limit 0 is 100
total, err := letters.Count(ctx, "default")
letter, ok, err := letters.Get(ctx, id)
result, err := letters.Retry(ctx, id)            // result.Outcome: snodra.RetryRetried, RetryFailed, ...
all, err := letters.RetryAll(ctx, "default")     // all.Retried, all.Failed, all.Blocked, all.Skipped
deleted, err := letters.Discard(ctx, id)
```

`List` and `Count` take a processor name or `""` for every processor; `List` returns whole letters (with their record
and headers) by `ParkedAt`, then id. `Retry` answers a `RetryResult` (the zero one, whose `Outcome` is none of these,
with an error): `Outcome` is `RetryRetried`, `RetryDuplicate`,
`RetryFailed` (`Message` says why), `RetryBlocked` (`HeadID` is the key's earlier letter; nothing changed),
`RetrySkipped` (`LetterVersion` and `ConsumedVersion`), `RetryNotRetriable` or `RetryNotFound`, with the meanings above.
`RetryAll` answers a `RetryAllResult` with the four counts, in the order above. A retry runs the handlers on the calling
goroutine, through the idempotent handlers' records as a delivery does (a body that succeeded before does not run
again), and counts nothing in the event metrics, as the hub's retry does not.

Outside mode `collection`, or without a message store, every call fails with `snodra.ErrDeadLettersNotKept`. A
processor this instance does not run (or any processor before `Start`), or a letter of one, fails with an error wrapping
`snodra.ErrInvalid` that names it, and changes nothing; any other error is the store's or the context's. Every call
takes the caller's context: one that ends fails the call. A retry's transaction and handlers end too when the app's
hard stop ends the handlers; a retry ended either way while its handlers run rolls back and leaves the letter as it was,
recording no failure. Each store call outside the retry's transaction is bounded at 5 s, like the library's other store
calls outside a transaction (the hub's list and count included).

A letter is applied at most once whoever retries it: the marker and the letter's deletion commit together, so of two
retries one applies it and the other finds it handled or gone, and a redelivery of the record meets the marker. On one
instance the retries and discards of one letter also take turns: the service's call waits for the first (until its
context ends), then reads the letter again (and finds it gone); the hub's waits at most 2 s, then is refused `LOCKED`
("… is being retried on this instance; try again"), well inside the hub's time for the request. A retry-all refused
this way after it retried earlier letters says so ("this retry-all stopped there, having retried 2, failed 0 and blocked
0 letters and skipped 0"): those stay retried. The wait is not re-entrant: a handler must not retry or discard the letter it
is handling.

A hub's retry reaches only the processors this instance runs; a letter of another processor is `NotFound` (retry) or
`NOT_FOUND` (discard). `DeadLetterStore` is the port an add-on implements (`Park`, `Head`, `Earlier`, `ParkedKeys`,
`Get`, `List`, `Summaries`, `Count`, `Delete`, `DeleteIn`, `RecordFailure`); the in-memory message store implements it
and the control state, for tests.

## Sagas and deadlines

A saga is a long-running process that reacts to events, keeps its own state, sends commands and events, waits, and
ends. It is the shared saga model, for integrations with external systems: the saga records
what it wants done, a relay sends it after the transaction commits, and the external system's answer comes back as an
event or as the local `SagaCommandFailed` notice. A saga runs inside the service, against its message store and its
event-store consumer; the hub only carries the commands it sends to another service. Sagas run in the `default`
processor only.

```go
// The state is persisted as its JSON object after every handled message; it must round-trip
// from its zero value through the codec.
type OrderSagaState struct {
	OrderID string `json:"orderId,omitempty"`
	Step    string `json:"step,omitempty"`
}

err := snodra.HandleSaga(app, "orders", func(d *snodra.SagaDefinition[OrderSagaState]) {
	d.StartOn(snodra.StartedOn(
		snodra.Associate("orderId", func(e OrderPlaced) string { return e.OrderID }),
		func(ctx context.Context, saga *snodra.SagaContext, state *OrderSagaState, e OrderPlaced) error {
			state.OrderID = e.OrderID
			if _, err := saga.Deadlines().Schedule(15*time.Minute, "charge-timeout", nil); err != nil {
				return err
			}
			return saga.Send(ChargeCard{OrderID: e.OrderID}, e.OrderID)
		}))
	d.OnDeadline(snodra.Deadline("charge-timeout",
		func(ctx context.Context, saga *snodra.SagaContext, state *OrderSagaState, _ any) error {
			state.Step = "timed-out"
			return saga.Publish(OrderPaymentFailed{OrderID: state.OrderID}, state.OrderID)
		}).Ending())
	d.OnCommandFailed(snodra.CommandFailed(
		func(ctx context.Context, saga *snodra.SagaContext, state *OrderSagaState, failed snodra.SagaCommandFailed) error {
			state.Step = string(failed.Reason)
			return saga.Publish(OrderPaymentFailed{OrderID: state.OrderID}, state.OrderID)
		}))
})
```

The definition:

| Element | Meaning |
|---|---|
| `HandleSaga[S](app, name, define)` | Registers the saga; `S` is the state. The name is unique and cannot contain `:` (the marker and dispatch-entry ids use it). A definition error names the saga and handler and is returned here and by `Start`. |
| `d.StartOn(StartedOn(route, handler))` | A handler that may create an instance. The event starts one when no live instance of the type matches any handler for it; at most one live instance exists per start key. `.ForceNew()` always starts one, without a start key. |
| `d.On(HandledOn(route, handler))` | A handler of an event on the live instances associated with the route's key and value. |
| `d.OnDeadline(Deadline[S, P](name, handler))` | A handler of deadlines named `name`; it receives the payload as `P` (the zero value when there is none). One handler per name. `.Ending()` ends the instance after it. |
| `d.OnCommandFailed(CommandFailed(handler))` | The handler of the local `SagaCommandFailed`; it is routed to the sending instance by its `SagaID`, no association needed. |
| `.Ending()` on an event or deadline | Ends the instance after the handler returns; later handlers of that event do not run. |
| `Associate(key, value)` | The route: the event's value for `key`. A nil value function is a registration error; an empty value matches no instance, while a whitespace-only value is a value like any other. |

A handler is `func(context.Context, *SagaContext, *S, E) error` (the deadline payload `P` replaces `E`). Handlers of
one event type run in registration order. The state is stored as JSON: it must encode to a JSON object and encode to
the same text after a decode, or registration fails. A handler runs synchronously on the consumer and holds its
goroutine and the partition; keep it to recording, not I/O. A panic is a handling failure, never a crashed process.
`MessageFrom(ctx)` describes the delivered event, or a deadline's synthetic `deadline:<name>` message with empty
headers and the correlation id of the message that scheduled it.

`SagaContext` is the only supported way to act from a handler:

| Call | Meaning |
|---|---|
| `SagaID()`, `CorrelationID()` | The instance id and the correlation id of the message being handled. |
| `AssociateWith(key, value)`, `RemoveAssociationWith(key, value)` | Add or remove an association. Removing the start association frees the start key. |
| `End()` | Ends the instance after the handler returns and cancels its scheduled deadlines. |
| `Send(command, routingKey)`, `Publish(event, key)` | **Record** a command or event in the saga's transaction, sent after the commit, in order. `Publish` also refuses at record time an event the outbox could never hold. |
| `SendReply[R](saga, command, routingKey)` | `Send` for a command whose reply the caller names as `R`; the `R` decides the response version. |
| `Deadlines().Schedule(after, name, payload)`, `Deadlines().ScheduleAt(at, name, payload)` | Record a deadline, after a duration or at an instant (Go has no overloading); both return its id. The payload is JSON with its type name. |
| `Deadlines().Cancel(id)`, `Deadlines().CancelAll(name)` | Cancel a deadline, or every scheduled deadline of that name. |

A recorded command keeps the two version headers it will be sent with: the version of its type, and the response
version, which is the one of the `R` of `SendReply` when given, else the one of this instance's handler of the command,
else 1. The relay sends them unchanged, also after a restart. A recorded event keeps its `snodra-schema-version`, which
the relay publishes.

A handling records at most 999 messages. Nothing is sent or published while the handler runs. The package-level
`Send` and `Publish` are refused with an error naming `SagaContext` while a saga handler runs; use the
context, and do not capture the `*App` to call them later for the same reason.

**Start keys and matching.** A start key is `"<type>|<key>=<value>"` with `%`, `|` and `=` escaped. It lives with its
association: removing that association, or ending the instance, releases it, so a later start event for the same value
creates a new instance. The first start handler in registration order whose association value is present creates the
instance; the new instance then runs every handler of that event whose key and value are that association.

### Stage 2

The saga stage runs in the `default` processor within the record's attempts: each attempt runs stage 1 (when the
processor has handlers for the type) and then stage 2, also when stage 1 failed or decoded the wrong type; the markers
make a repeat harmless, so a stage that committed once is a duplicate on the later attempts. The record is acknowledged
only after both stages. Stage 2 also sees a record parked `SEQUENCED` behind an earlier dead letter (stage 1 never
ran), with the same attempts. A record whose own letter exists after a crash is acknowledged as a duplicate without
either stage. A record inside an open replay range is skipped: a replay never runs a saga again. A record only the
sagas handle is checked like any other: a payload that is not a JSON object is malformed (an `INVALID` letter in mode
`collection`).

Per (event, saga type), one message-store transaction:

1. inserts the marker `saga:<type>:<eventId>` (a conflict retries the event, it is not a duplicate);
2. resolves every live instance of the type by each handler's association;
3. runs the matching handlers in registration order, in one transaction with the state writes, the dispatch entries
   and the deadline changes. The instances run in a fixed order, the same on every delivery: by the handlers in
   registration order, then each one's live instances oldest first (created, then id);
4. commits, then acknowledges the record.

The marker is committed even when no instance matched. The state uses optimistic version 0 at creation and `+1` per
write; a version or start-key conflict retries the event up to 5 attempts (200 ms doubling to 5 s, jittered), and a
handler failure gets 2 attempts, 50 ms apart. An event that fails every attempt is parked in `saga_failures` with its marker
and the consumer moves on. A stage that cannot even park (the message store fails) fails the record's attempt, which
is tried again with the consumer's attempts and wait (`SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS`, 5, one second apart; the stage
gets the attempts stage 1 left). After the last one, stage 1's failure decides when it failed too (the record is
handled in the configured dead-letter mode); a failure of the saga stage alone is logged at error, counted in the processor's failures, and the record is
acknowledged and counted `failed`, without a dead letter (stage 1 has nothing to retry). A record parked `SEQUENCED` is
still parked.

### Parked saga events

`app.SagaFailures()` works the parked events from the service's own code, once the cause is fixed:

```go
failures := app.SagaFailures()
parked, err := failures.List(ctx, "orders")            // "" for every saga type; the longest waiting first
applied, err := failures.Retry(ctx, "orders:"+eventID) // true when the event was applied
count, err := failures.RetryAll(ctx, "orders")         // how many were applied
deleted, err := failures.Discard(ctx, "orders:"+eventID)
```

A retry re-delivers the event to the saga type that failed, with the attempts above, choosing the handlers as a
delivery does. It ignores the type's marker (parking left it) and deletes the failure in the transaction that applies
the event, so two retries apply it once (on one instance they also take turns). It answers `true` when the event was
applied, also when it matched no instance and started none; `false` when the failure is gone, or when it failed again:
the failure stays, with its attempts increased by those made, the new error and `LastFailedAt`. A retry of a saga type
this service does not run (or before `Start`) fails with an error wrapping `snodra.ErrInvalid` that names it, and writes
nothing; `RetryAll` of such a type fails the same way when it has parked events and touches none. A discarded event keeps its marker: a redelivery of its record does not apply it.
A re-applied event is counted as a delivery's (`snodra.sagas.started`, `.ended`, `snodra.saga.events` `handled`,
`no_match` or `conflict`); failing again is not a second `parked`. Every call takes the caller's context, its store
calls outside the retry's transactions are bounded at 5 s, and a retry whose context ends, or which the app's hard stop
ends, leaves the failure as it was. The per-failure wait is not re-entrant: a saga handler must not retry or discard the
failure being re-applied.

### The dispatch relay

Every instance runs the relay. It polls every 500 ms: failure notices due first, then the sagas whose first pending
entry is due, at most 100 sagas per poll and 4 at a time. One saga's entries go strictly in `seq` order under a
30-second lease (`SagasRelay`, `Lease`): it is claimed for the lease, renewed before each entry and, while a command's
send runs, every third of the lease, so it never lapses under a send that is still running and another instance
cannot take the saga meanwhile; a crashed instance holds it for one lease at most. Once the relay stops (`Shutdown`), a
send still running has its lease renewed for 15 s more at most: then only the renewal stops and the lease expires,
while the send runs on to its own bound and `Shutdown` waits for it at most its background budget. A slow or retrying saga holds back
only itself. Different sagas are dispatched at the same time.

- **An event entry** is appended to the ordinary outbox and marked dispatched in one transaction, with a fresh event
  id, the entry's key, the recording message's correlation id and a valid trace. An event the outbox refuses is given
  up at once as `INVALID`, with no notice, and the later entries go on.
- **A command entry** is sent by its wire type with its stored JSON, routing key, `idempotency-key`
  (`<sagaId>:<seq>`) and `saga-id`, the recording message's correlation id and trace, and **no authorization** or
  caller identity. A type the service handles itself goes to its own handler unless `AlwaysRouteThroughHub` is on;
  otherwise it goes through the hub, and in a service without a hub it fails at once as `NO_HANDLER`. The sender uses `NoRetry`: the relay owns every retry.
- **At least once.** An entry is marked dispatched after its reply. A crash in between sends it again with the same
  idempotency key, so every handler of a command a saga sends must be idempotent by `idempotency-key`.
- **The send bound.** A send is waited for at most 1 minute; a call through the hub is waited out for the hub's guard
  (11 s) too, so it is not resent while a hub may still run it. A local handler that honours its context and returns
  after it ended is an unknown outcome and is retried with the same key. A handler that ignores its context cannot be
  stopped by Go; its goroutine may outlive the relay's wait, which the relay abandons at the bound.

A failed attempt is classified as **transient** or **permanent**:

| Transient (retried) | Permanent (notice at once) |
|---|---|
| never sent; unknown outcome; hub `NO_HANDLER`; `TIMEOUT`; `HANDLER_DISCONNECTED`; `RESOURCE_EXHAUSTED`; `{"snodra":"retryable"}`; a non-messaging sender failure | no handler in a service without a hub (`NO_HANDLER`); local `UNAUTHENTICATED`/`PERMISSION_DENIED` (`DENIED`); `INVALID_REQUEST` (`INVALID`); `{"snodra":"unknown-outcome"}` (`UNKNOWN_OUTCOME`); any other `HANDLER_ERROR`, an error code the library does not know (read as `HANDLER_ERROR`) or `CANCELLED` (`FAILED`) |

A transient failure waits 1 s, doubling to 5 minutes (±20 %), 10 attempts in all (`SagasRelay`), then becomes
`EXHAUSTED`. The failure and its pending notice are written in one `MarkFailed` before the notice is delivered, and the
saga's later entries are still sent: the saga decides what a failure means. A permanent failure is recorded at once.

### `SagaCommandFailed`

`SagaCommandFailed` is the local event `snodra.SagaCommandFailed` with `SagaID`, `CommandType`, `IdempotencyKey`,
`Reason` and `Message`; its id is `failed:<sagaId>:<seq>` and it carries the command's correlation id. The runtime
routes it to the live instance of its type that handles it, by `SagaID`, without an association, and also runs any
ordinary `EventHandler` handler the service has for the type. It is **never** appended to the outbox or published to the
event store.

| Reason | When |
|---|---|
| `NO_HANDLER` | Nobody handles the command type in a service without a hub (`HubEnabled(false)`). A hub's `NO_HANDLER` is transient and ends as `EXHAUSTED`. |
| `DENIED` | The handler requires an authenticated caller (or denies the caller): a saga command has no caller. |
| `INVALID` | The handler could not read the payload. |
| `FAILED` | The handler failed with any other error, including an idempotent adapter's permanent failure. |
| `UNKNOWN_OUTCOME` | An idempotent adapter cannot tell whether its external call happened. |
| `EXHAUSTED` | A transient failure lasted through all 10 attempts. |

A notice that cannot be delivered is retried on the command backoff and given up after 10 attempts, logged at error; a
notice nobody handles is logged at error. An ordinary handler of the notice that fails does not keep it from the saga:
the saga runs, then the delivery counts as failed and is retried, and the markers apply nothing twice. A permanently failed command does not hold back the saga's later entries.

### Deadlines

`Deadlines().Schedule`/`ScheduleAt` and the cancel operations are recorded in the saga's transaction. Every instance runs a
scheduler every second: it claims each due deadline with a 30-second lease, then runs the handler, writes the state,
its dispatch entries and the deadline changes, and marks the deadline fired, all in one transaction. A deadline no
longer scheduled is left alone; one whose saga ended, is gone or has no handler of that name is cancelled. A failed
firing retries like an event and leaves the claim to expire, so the deadline fires again after the lease: **at least
once**, never before its due time, never for a cancelled deadline or an ended saga. Ending the instance cancels its
scheduled deadlines. A deadline handler's context has empty headers, the scheduling message's correlation id and no
trace; the commands it records carry that correlation and no trace header.

Leases are timestamps written by one instance and compared with another instance's clock: keep the instances' clocks
in step (NTP or the platform's time sync).

## Idempotent external calls

`IdempotentCommandHandler` makes a command handler safe to call again with the same key, and `IdempotentEventHandler`
does the same for an event handler: each call is recorded in the message store's `external_calls` under its key before
the body runs.

```go
err := snodra.IdempotentCommandHandler(app, func(ctx context.Context, cmd ChargeCard) (ChargeReceipt, error) {
	info, _ := snodra.MessageFrom(ctx)
	receipt, err := gateway.Charge(ctx, cmd.OrderID, info.Headers["idempotency-key"])
	switch {
	case errors.Is(err, gateway.ErrUnavailable):
		return ChargeReceipt{}, snodra.Retryable(err)       // nothing was charged: try again later
	case errors.Is(err, gateway.ErrAmbiguous):
		return ChargeReceipt{}, snodra.UnknownOutcome(err)  // it may have charged
	case err != nil:
		return ChargeReceipt{}, err                          // permanent: replay the stored error
	}
	return receipt, nil
}, snodra.ExternalIdempotent())
```

- **The key** is the `idempotency-key` header by default. A saga's relay sets it to `<sagaId>:<seq>`. A missing or
  blank header is a plain `HANDLER_ERROR` naming the command and the header, before any record or body.
- **A key from the message.** `IdempotencyKey(func(cmd ChargeCard, info snodra.MessageInfo) string {...})` derives the
  key from the decoded command and its `MessageInfo` (id, type, correlation id, headers) instead of the header; its
  type must be the command's, and every other registration refuses it. An adapter that polls puts the attempt in the
  key (`"poll:" + cmd.JobID + ":" + strconv.Itoa(cmd.Attempt)`). A blank derived key, or a key function that panics,
  is a plain `HANDLER_ERROR` naming the command, before any record or body.
- **The record lifecycle.** The first call inserts `IN_PROGRESS` with a fresh owner and a 5-minute lease; the first
  insert wins. A concurrent call sees the owner's in-flight record and is answered with the retryable marker. A repeat
  after `SUCCEEDED` returns the stored reply bytes without running the body. `FAILED` replays its stored message.
  `UNKNOWN` reports the unknown-outcome marker again.
- **A lapsed call.** An `IN_PROGRESS` record past its lease is given up as `UNKNOWN` by default, or taken over and
  run again with `ExternalIdempotent()` (the partner de-duplicates by the key). If the record changed between the read
  and the write, the write fails and the call reads again (three rounds at most), so a slow call's success is returned
  rather than overwritten.
- **Settlements are owner-conditional.** A body failure with `Retryable` calls `Reset` (the next call runs the body
  again; the relay owns the backoff), `UnknownOutcome` calls `MarkUnknown`, and any other error stores `FAILED` with
  the `HANDLER_ERROR` JSON and is returned unchanged. A settlement matches the owner token, so a call whose lease ran
  out never overwrites the record of the call that took it over.
- **A cancelled body.** A body that fails because its context ended (its error is or wraps `context.Canceled` or
  `context.DeadlineExceeded`, and the context is done) may have reached the external system: the record stays
  `IN_PROGRESS`, a repeat within the lease is asked to come back, and the lease decides afterwards (`UNKNOWN`, or a
  take-over for a de-duplicating partner). A `Retryable` or `UnknownOutcome` the body returns is settled as such.
  The settlement itself is never cut short by the caller's cancellation: a body that returned is recorded. A body
  whose own timeout expired while the handler's context is alive failed like any error and is stored `FAILED`.
- **Bounded writes.** The record's writes before the body wait at most the lease (`ExternalCallsLease`, 5 minutes)
  together, and so does the settlement after it. A command whose record could not be written in time ran nothing and
  fails with the retryable marker (a saga relay tries again); a store error before the body stays a plain
  `HANDLER_ERROR`. A settlement that cannot be written is an unrecorded success (below), and the record is then marked
  `UNKNOWN` under a short bound of its own.
- **A panic** in the body is recovered: the record is settled `UNKNOWN` (the external call may have happened) and the
  caller gets the unknown-outcome marker, not a plain failure. This is deliberate: an unknown outcome is the
  safe answer.
- **An unrecorded success** (the body returned but its reply could not be encoded, or the `SUCCEEDED` write failed) is
  never reported as success: with a de-duplicating partner it is the retryable marker and the record stays
  `IN_PROGRESS`; otherwise the record is marked `UNKNOWN` and the caller gets the unknown-outcome marker.
- **Store failures before the body** (`Insert`, `Find`, `TakeOver`, `Expire`) are a plain permanent `HANDLER_ERROR`;
  the body never runs and a saga records `FAILED`.
- **The records are their own short writes**, outside the caller's transaction: a rolled-back caller never forgets a
  call that happened. The adapter never retries a call itself; the saga relay (or, for an event, the consumer) owns
  the retry.
- **The markers.** `Retryable(err)` and `UnknownOutcome(err)` answer `HANDLER_ERROR` with details exactly
  `{"snodra":"retryable"}` or `{"snodra":"unknown-outcome"}`, whatever they wrap. `IsRetryable` and `IsUnknownOutcome`
  read the marker from a local handler error or a hub `*Error`, trimming surrounding whitespace as the relay does. A
  marker wrapped in another error is found too.
- **Startup.** The handler needs a message store and its external-calls port: `Start` refuses a service without
  either, names the port for an `ErrUnsupported` store, and probes it after schema preparation. An
  idempotent-command-only service needs no event store.

### Idempotent event handlers

`IdempotentEventHandler[E Message](app, key, func(ctx context.Context, e E) error, opts ...EventOption)` registers an
event handler as `EventHandler` does (its processor, `DisallowReplay`, its contract) and runs its body under an
external-call record, so a redelivery of the event, or another event with the same key, never reaches the external
system twice.

```go
err := snodra.IdempotentEventHandler(app,
	func(e OrderPlaced, _ snodra.MessageInfo) string { return "ship:" + e.OrderID },
	func(ctx context.Context, e OrderPlaced) error {
		return carrier.Book(ctx, e.OrderID, "ship:"+e.OrderID)
	}, snodra.ProcessingGroup("shipping"))
```

- **The key** comes from the key function over the decoded event and its `MessageInfo`; a nil key function reads the
  event's `idempotency-key` header, which an event seldom carries. One key is one external call, whichever handler
  makes it: give two handlers different keys.
- **The record** follows the rules above. An event whose call succeeded is handled without running the body again. A
  stored permanent failure, an unknown outcome, a call in flight and a blank or missing key fail the attempt like any
  handler error: the consumer tries the record again and parks it as a dead letter after its attempts.
- **`ExternalIdempotentEvent()`** says the partner de-duplicates by the key: a lapsed call is taken over and run
  again. `EventHandler` refuses it.
- **The body runs in the processor's transaction**, with the event's stage-1 marker; the record's writes are their own,
  outside it. A slow external call holds that transaction open. A body that ran in an attempt whose transaction
  rolled back (another handler failed, the commit failed) is not run again by the retry: the retry replays the record.
- **In progress.** A second event whose key is still in flight, or a redelivery within the lease after a hard stop,
  fails its attempt as "in progress": the consumer tries the record again and parks it as a dead letter after its
  attempts. A webhook client that disconnects while `AcceptExternal` runs the body cancels it: the record stays in
  progress until its lease lapses, and is then unknown, or taken over with `ExternalIdempotentEvent()`.
- **Two connections per event.** An event in flight holds its processor's transaction and needs another connection
  for the record's writes: size a connection pool (the SQL add-on's `MaxOpenConns`) above the number of processors
  plus the concurrent `AcceptExternal` calls. Each record write waits at most the lease (5 minutes): a write before
  the body that cannot be made in time fails the attempt, which is tried again.
- **Startup** refuses a message store without the external-calls port, naming the idempotent event handler.

## Events from outside

A partner that answers by webhook reaches the service through an HTTP endpoint the service writes itself
(authentication, body shape and response codes differ per partner). The library gives the two parts that do not:
`VerifyWebhook` checks the request, and `AcceptExternal` applies the event to the service's event handlers and sagas,
once.

```go
secret, previous := os.Getenv("PAYMENTS_WEBHOOK_SECRET"), os.Getenv("PAYMENTS_WEBHOOK_PREVIOUS_SECRET")
http.HandleFunc("POST /payments/webhook", func(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil || !snodra.VerifyWebhook(secret, previous, r.Header, body) { // the raw bytes
		http.Error(w, "unverified", http.StatusUnauthorized)
		return
	}
	var n PaymentNotification
	if err := json.Unmarshal(body, &n); err != nil {
		http.Error(w, "unreadable", http.StatusBadRequest)
		return
	}
	// IngressAccepted or IngressDuplicate: both are a success for the provider.
	_, err = snodra.AcceptExternal(r.Context(), app, "payments", n.DeliveryID, PaymentConfirmed{OrderID: n.OrderID})
	switch {
	case errors.Is(err, snodra.ErrIngressRefused): // refused before anything ran: a blank delivery id
		http.Error(w, err.Error(), http.StatusBadRequest)
	case err != nil: // a handler or the store failed: the provider sends it again, applied then
		http.Error(w, "try again", http.StatusServiceUnavailable)
	default:
		w.WriteHeader(http.StatusOK)
	}
})
```

- **`VerifyWebhook(secret, previousSecret, header, body)`** is true when the request carries the secret itself in
  `X-Snodra-Webhook-Secret` (`snodra.WebhookSecretHeader`), or the HMAC-SHA256 of the **raw** body keyed by the secret
  in `X-Snodra-Signature` (`snodra.WebhookSignatureHeader`): `sha256=<hex>`, the prefix optional, the hex in either
  case. `previousSecret` is accepted too during a rotation (`""` is none). Header names are case-insensitive, also in
  an `http.Header` built by hand; every comparison is constant time, in the lengths too. An empty secret is ignored, so
  a service with none configured verifies nothing. Verify the bytes before decoding them.
  `snodra.WebhookHMACHex(secret, body)` is the lower-case hex a partner sends, for tests and for signing; an empty
  secret is no key and is refused with an error wrapping `snodra.ErrInvalid`.
- **`AcceptExternal(ctx, app, source, dedupeKey, event, opts...)`** runs the event **synchronously**: the event
  handlers of every processor, each in its own transaction under its marker, then the sagas; when it returns they have
  committed. The event is never appended to the outbox or published. Its id is `<source>:<dedupeKey>`: use the
  partner's own delivery or event id, stable across its retries, as `dedupeKey`. The handlers see that id in
  `MessageFrom(ctx).ID` and in the `id` header, `source` in the `source` header, the type and its
  `snodra-schema-version` (the version of the event's Go type), and as correlation id the `correlationId` of
  `snodra.IngressHeaders(...)`, else the id. An event from outside has no caller: its `userId` header is always empty,
  so an event a handler publishes while handling it acts for no user. `IngressHeaders` adds headers for the handlers
  and the sagas' associations; the library's own headers (`id`, `type`, `source`, `snodra-schema-version` and the empty
  `userId`) replace any of the same name, so a partner's headers passed on cannot name a user.
- **Once.** After the dispatch succeeded, the marker `ingress:<source>:<dedupeKey>` (`snodra.IngressMarkerPrefix`) is
  recorded in the processed-event store, and a later call with the same source and key answers `IngressDuplicate`
  without running anything. The same key from another source is another event. Two simultaneous deliveries of one key
  may both dispatch: the processors' and sagas' markers make the second a no-op, and only one call answers
  `IngressAccepted`. The other gets the store's answer for a marker another transaction is writing. With PostgreSQL
  and MySQL its insert waits for the first transaction and then finds the marker, so it answers `IngressDuplicate`,
  unless the wait ends in a lock timeout, a deadlock or a serialization failure at a stricter isolation level. The
  in-memory store and MongoDB (a write conflict inside the transaction) refuse the second write at once. A refused
  write is an error wrapping `snodra.ErrConflict`: answer a server error, and the partner's retry is a duplicate. Either
  way an event is never applied twice and never marked without its effects.
- **Failures.** A handler failure is returned after the other processors and the sagas ran, and leaves no `ingress:`
  marker: answer a server error and the partner's retry is applied then (each stage only where it did not commit).
  A blank `source` or `dedupeKey`, and the source names `processor`, `saga`, `ingress` and `failed` (they would collide
  with the library's marker families), are refused before anything runs with an error wrapping
  `snodra.ErrIngressRefused` (itself wrapping `snodra.ErrInvalid`): only that one is worth a client error, since a
  retry cannot pass it. With any error the result is the zero `IngressResult`, neither accepted nor duplicate.
- **Nothing to do.** An event no handler and no saga takes is `IngressAccepted`, logged at warn, with no marker: the
  partner must not retry what the service will never use. An event of another version of its type than the service's
  handlers and sagas consume is skipped the same way, logged at info at most once a minute per source, type and
  version.
- **Needs** a message store (`WithStore`) and a started app: the handlers and sagas it runs are fixed by `Start`.
  Call it from the request's goroutine; `ctx` bounds the store work and the handlers.

## Partner topics

A partner that produces to **its own Kafka topic** (not the service's events source) reaches the service through an
external source: the Kafka module reads the topic in a consumer group of its own, a translator the service writes turns
each record into one of the service's events, and the core applies it to the event handlers and sagas once.

```go
const service = "orders-service" // the app's own name: the source's group is built from it
printer, err := kafka.NewExternalSource("printer", service, kafka.ExternalSourceConfig{
	Topic: "printer.events", // group "orders-service.external.printer", SNODRA_KAFKA_BOOTSTRAP_SERVERS's cluster
	// StartAt: kafka.StartLatest, // a new group skips what the topic already holds
})
if err != nil {
	log.Fatal(err)
}
defer func() { _ = printer.Close() }() // after the app shut down
app, err := snodra.New(snodra.FromEnv(), snodra.ServiceName(service), snodra.WithStore(snodra.NewMemoryMessageStore()),
	snodra.ExternalSource("printer", printer, func(r snodra.ExternalRecord) (*snodra.TranslatedEvent, error) {
		var n PrinterNotification
		if err := json.Unmarshal(r.Payload, &n); err != nil {
			return nil, fmt.Errorf("%w: %w", snodra.ErrInvalid, err) // unreadable: skipped at once
		}
		if n.Status != "printed" {
			return nil, nil // ignored, acknowledged
		}
		return &snodra.TranslatedEvent{Event: PostcardPrinted{JobID: n.JobID}, DedupeKey: n.DeliveryID}, nil
	}))
```

- **`ExternalSource(name, provider, translate)`** is an option of `New`. The provider is the add-on's reader of the
  partner's source; with the Kafka module it is `kafka.NewExternalSource(name, service, config)` (see
  [Kafka event store](/docs/add-ons/kafka-event-store/#partner-topics)): the group `<service>.external.<name>` unless
  `GroupID` is set, the earliest offset for a new group unless `StartAt` is `kafka.StartLatest`, the servers of
  `SNODRA_KAFKA_BOOTSTRAP_SERVERS` unless `BootstrapServers` is set. `service` must be the app's own service name, the one
  `snodra.ServiceName` or `SNODRA_SERVICE_NAME` gives it. **Give the provider the same name:** `New` refuses a provider
  whose `Name()` differs, with an error wrapping `snodra.ErrInvalid`. The source never creates the partner's topic, and
  `kgo.AllowAutoTopicCreation` among its options is refused. Each instance runs one reader per source, from `Start`
  until `Shutdown`, beside the event processors; a service whose only events come from partners needs no event store
  of its own, but it needs a message store (`WithStore`), which keeps the markers: `New` refuses a source without one.
- **The translator** gets an `ExternalRecord`: the topic (`Source`), the key, the headers and the payload as the partner
  produced them, the partition (`Segment`) and the offset (`Position`) in decimal. It returns a `*TranslatedEvent` (the
  event and, optionally, a `DedupeKey`), or `nil, nil` to ignore the record: it is committed and leaves no marker.
- **Once.** The dedupe id is `<name>:<DedupeKey>`, or `<name>:<partition>:<offset>` without one. It keys the markers
  of the local dispatch (`processor:<processor>:<id>` for each processor, then the sagas'), so a redelivered record,
  or two records of one partner event under one key, is applied once. Give a `DedupeKey` (the partner's own event or
  delivery id) when the partner may produce an event twice or recreate its topic: a recreated topic starts again at
  offset 0, and its records would meet the markers of the old ones.
- **What the handlers see.** The dedupe id in `MessageFrom(ctx).ID` and the `id` header, the source's name in the
  `source` header, the type and `snodra-schema-version` of the event's Go type (a handler or saga that consumes another
  version of the type does not get it), the record's own headers, and as correlation id the record's `correlationId`
  header, else the dedupe id. The library's headers replace any of the same name. A record names no caller: `userId`
  is always empty, and no header of the record becomes a caller or a forwarded token. The event is dispatched locally
  only: it is never appended to the outbox or published.
- **Delivery.** At least once: the offset is committed only after the dispatch returned, or when the record is ignored
  or given up. A translator or handler error retries the record, up to the consumer's attempts with its backoff (five,
  one second apart); then it is logged at error, without its payload, skipped and committed. An error wrapping
  `snodra.ErrInvalid` skips it at once; a translator's panic counts as an error. Such a record is never a dead letter,
  and the source goes on with the next one. A refused commit is logged and the source goes on: a later commit covers
  the record, and should it come again its markers skip it. A failed read closes the subscription and subscribes again
  after 1 s, doubling to 30 s. A reader that a panic outside the translator ends (in the add-on) stays stopped,
  logged at error and listed by `app.StoppedSources()`, until the service restarts: an automatic restart would retry a
  poison record without end.
- **Names.** A source's name is unique, not blank, and not `processor`, `saga`, `ingress` or `failed`, whose dedupe ids
  would collide with the library's marker families: `New` refuses it. A pause or a reset of a processor does not touch
  the sources; there is no hub control or status for them.
- **Close** the Kafka source after the app shut down: it releases the source's clients.

## Event stores and message stores

The two stores are add-ons: the core ships neither and imports neither. A service passes one of each to `New`, with
`snodra.WithStore(store)` and `snodra.WithEventStore(eventStore)`, next to `snodra.ServiceName` and `snodra.FromEnv`.

| Add-on | Module | Interface |
|---|---|---|
| Kafka | `github.com/snodra/snodra-messaging-go/kafka` | event store |
| RabbitMQ Streams | `github.com/snodra/snodra-messaging-go/rabbitmq` | event store |
| MongoDB | `github.com/snodra/snodra-messaging-go/mongo` | message store |
| SQL (PostgreSQL, MySQL) | `github.com/snodra/snodra-messaging-go/sql` | message store |

The event-store interface expects one subscription per processor, competing instances sharing its segments, order per
key, at-least-once delivery with acknowledgement, pause and resume, the headers as the store's native metadata, and the
admin side of a reset (`Admin`, `Members`, `Plan`, `Apply`). The message-store interface is frozen: its
outbox, processed-event, dead-letter, processor-control, external-call and saga ports are implemented by both official
stores (the dead-letter and control ports since `v0.6.0`, the external-call and saga ports since `v0.7.0`), which pass
every check of the store kit. A third-party add-on implements the same interfaces and depends on the core only;
`snodratest` is its conformance kit (see [Testing](/docs/messaging/go/testing/)).

`App.Start` hands the message store the application's clock, then prepares its schema (`InitSchema`) or, with
`SNODRA_STORE_INIT_SCHEMA=false`, checks it (`CheckSchema`); a failure fails `Start`. A store that also implements
`StoreLifecycle` starts its own background work there (the SQL add-on's purge, for example). A publish or an event
handler without the two stores fails: an event handler at `Start`, naming the missing add-on, and a publish at its
first call, because a service that only publishes cannot be told apart at build time.

The in-memory stores, `snodra.NewMemoryEventStore()` and `snodra.NewMemoryMessageStore()`, are not durable and are for
tests and local runs; `Start` warns once for each. The [add-ons pages](/docs/add-ons/) list the artifacts, settings,
guarantees and capabilities of each store.

### Transactions

A message store implements `Begin(ctx) (context.Context, Tx, error)`. `Publish` and the consumer's marker use the
transaction the context carries; the service's own writes join it through the store's own helper:

- **SQL.** `store.Tx(ctx)` returns the `*sql.Tx` a handler received, `store.WithTx` binds a transaction the service
  began, and `store.WithConn` binds a connection the service keeps in one. A pool with at least two connections is
  required; the default is ten.
- **MongoDB.** `store.Session(ctx)` returns the session a handler received and `store.WithSession` binds one the
  service began. The database must be a replica set.

Outside any transaction, a store call runs in a short transaction of its own. A transaction that is neither committed
nor rolled back keeps its write reservations until the process ends; commit or roll back every one.

### Event errors

| Error | Meaning |
|---|---|
| `ErrInvalid` | the event or a store argument is invalid: a payload that is not a JSON object, an integer too large, a missing setting. Nothing was appended |
| `ErrRejected` | the event store will never take the event; the relay gives it up at once |
| `ErrFailed` | the event store failed; another try may succeed, and the relay retries within its attempts |
| `ErrConflict` | another writer got to the record first; the caller retries the operation as a whole, in a new transaction |
| `ErrUnsupported` | the port or the operation is not implemented by this store |

The add-on's own errors wrap these, so `errors.Is` works across the stores.

## Limits

The library has these documented limits:

- **No event browser.** Its event-store add-ons still declare `browse`, as every library's do (another program can read
  the store); its event-store kit omits the four positive `browse` checks, and skips `no_browser_without_capability`
  for a store that declares `browse`.
- **An adapter panic is an unknown outcome.** The record is settled `UNKNOWN` and the caller gets the
  unknown-outcome marker, not a failure; the call may have happened.
- **Leases need synchronised clocks.** The dispatch lease, the deadline claim and the external-call lease compare one
  instance's timestamp with another's; keep the clocks in step.
