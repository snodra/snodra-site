---
title: "snodra-messaging-go"
---

The official Go client library of the Snodra messaging suite. A service registers handlers for commands, queries,
streaming queries, subscription queries and events, defines sagas, and sends messages to other services, through a
Snodra hub: the library keeps the hub streams, permits, retries, timeouts, the outbox, the relay, the event consumers
and the saga runtime, and you write functions.

```sh
go get github.com/snodra/snodra-messaging-go@latest
```

**Status: pre-1.0, feature level 4.** The library implements levels 1 to 4 of the protocol: it passes all 39
checks of the [conformance runner](/docs/tools/conformance-runner/) through `examples/conformance-service`, the
event-store and message-store kits through its add-on modules (including the eleven level-4 store checks and all 28
message-store checks), and the level-4 saga and external-call rules in its own tests. The six modules (the core, the
four add-ons and `observability`) share one version, each with its own tag; the current one is on the
[releases page](https://github.com/snodra/snodra-messaging-go/releases). All are pre-1.0, so the API may still change
between minor versions. It needs Go 1.26 or later, and **Snodra Server 0.8 or later**: its schema catalogue is on by
default and refuses a `Register` without contracts, which this library declares
([Contracts and versions](/docs/messaging/go/api/#contracts-and-versions)). The library's own end-to-end test runs
against the 0.8.0 image.

## What it gives you

- Typed handlers: `HandleCommand`, `HandleQuery`, `HandleStream`, `HandleSubscription` and `HandleEvent`, with guards
  (`RequireAuthenticated`, `RequireRole`, `RequireCaller`).
- Sending: `Send` and `Query`, with per-call timeout, routing key, priority, headers and an opt-in retry policy.
- Message contracts: an optional `MessageVersion`, JSON Schemas generated from the Go types (or checked in with
  `JSONSchema`), declared in `Register` so the hub's [schema catalogue](/docs/server/catalog/) lists them. Every
  request and published event carries its message type's version, the hub routes a request only to an instance that
  serves exactly that contract, and a consumer skips an event of another version
  ([Contracts and versions](/docs/messaging/go/api/#contracts-and-versions)).
- Every query mode: point, scatter-gather (`Gather`), streaming (`Stream`) and subscription (`Subscribe`); streams and
  subscription updates are `iter.Seq2[T, error]`.
- Events: `Publish` appends the event to the service's outbox in the transaction the context carries, and the relay in
  every instance publishes it to the event store, at least once. `Key` gives the event its order key.
- Event handlers: `HandleEvent` runs in the `default` processor or in a named one (`InProcessor`), with the
  processed-event marker and the handler's writes in one transaction, so a redelivery is skipped.
- Sagas: `HandleSaga` runs in the `default` processor after the event handlers (stage 2), with associations, start
  keys, an optimistic state version, parked failures, deadlines and the local `SagaCommandFailed` notice. A relay in
  every instance sends each saga's commands and events after its transaction committed, in `seq` order under a lease;
  a command carries `idempotency-key` and `saga-id`, the recording message's correlation and trace, and no caller
  identity.
- Idempotent external calls: `HandleIdempotentCommand` records each call under the `idempotency-key` header in
  `external_calls`, so a command the saga relay sends twice reaches the external system once. `Retryable` and
  `UnknownOutcome` write the two reserved markers the relay reads.
- Processor status and control: every started processor reports its state, segments, counters, last error and
  dead-letter count to the hub; the hub pauses and resumes it persistently, resets it to earliest, latest, a timestamp
  or explicit positions (a leased operation, with `HandleReset` handlers), and lists, retries and discards its dead
  letters. `DisallowReplay()` keeps a handler out of a replay, and every control runs off the hub read loop.
- Dead letters: a record that exhausts its attempts is parked according to `DeadLetterMode`
  (`SNODRA_DEAD_LETTER_MODE`): `collection` keeps it in the message store's dead letters, `event-store` publishes it to
  the `<source>.dlt` source with the six `snodra-dlt-*` headers, and `log` logs it and moves on.
- Stores: one event store and one message store, each a separate module: Kafka or RabbitMQ Streams for events; MongoDB
  or SQL (PostgreSQL, MySQL) for the outbox, the markers, the dead letters, the processor control, the external calls
  and the saga records. In-memory stores are there for tests and local runs.
- The hub connection: registration, heartbeats, reconnect with backoff, flow control, timeouts, several hubs and an
  ordered shutdown.
- Static token, OAuth2 JWT (client credentials) and mutual TLS credentials, with rotation.
- Caller identity from the forwarded token, verified against the issuer's keys (`JWKS`); guards need a JWKS.
- Commands and queries of the service's own types answered in-process, without the hub, unless
  `AlwaysRouteThroughHub` is on.
- Telemetry behind an interface, with an OpenTelemetry implementation in the separate `observability` module and the
  metric names and labels of the Kotlin and Rust libraries.
- A conformance kit for add-ons, `snodratest`, on the standard library only: an add-on depends on the core, never the
  reverse.

## Level 4

The library is at [feature level 4](/docs/library-authors/feature-levels/): levels 1 to 3, plus sagas with
start/event/deadline/`SagaCommandFailed` handlers, the dispatch relay and its leases, and idempotent external calls
with the retryable and unknown-outcome markers. The saga and external-call store ports are implemented by the memory
store and both official message stores, which pass the eleven level-4 store checks; the store kit runs all 28 checks
([Testing](/docs/messaging/go/testing/#the-add-on-kits)). Go and Python now match Kotlin and Rust at level 4.

The Go library has no event browser, so its event-store add-ons declare no `browse` capability and its conformance kit
omits the four `browse`-capability checks. Its saga and external-call implementation has the limits listed in
[API](/docs/messaging/go/api/#limits-and-differences): a Go service always has a hub, so the permanent local
`NO_HANDLER` notice reason is not producible; an adapter key is the `idempotency-key` header only; and a panic in an
adapter is settled as an unknown outcome.

## Add-ons

| Add-on | Module |
|---|---|
| Kafka event store | `github.com/snodra/snodra-messaging-go/kafka` |
| RabbitMQ Streams event store | `github.com/snodra/snodra-messaging-go/rabbitmq` |
| MongoDB message store | `github.com/snodra/snodra-messaging-go/mongo` |
| SQL message store (PostgreSQL, MySQL) | `github.com/snodra/snodra-messaging-go/sql` |

A service needs one event store and one message store, passed with `WithEventStore` and `WithStore`. The
[add-ons pages](/docs/add-ons/) describe the artifacts, the settings, the guarantees and the capabilities of each.

## Pages

- [Quick start](/docs/messaging/go/quickstart/): a service in one file, then an event, then a saga and an external call.
- [Configuration](/docs/messaging/go/configuration/): the `SNODRA_*` variables of the core and of every add-on, the
  option that sets each, and every hub credential.
- [API](/docs/messaging/go/api/): handlers, sending, the four query modes, events, stores, processors, processor
  status and control, reset and replay, dead letters, sagas and deadlines, idempotent external calls, errors, identity,
  lifecycle and telemetry.
- [Testing](/docs/messaging/go/testing/): testing handlers and sagas, the `snodratest` kits, and running the
  conformance runner against the library's own service.
- [Kafka event store](/docs/add-ons/kafka-event-store/),
  [RabbitMQ Streams event store](/docs/add-ons/rabbitmq-streams-event-store/),
  [MongoDB message store](/docs/add-ons/mongodb-message-store/) and
  [SQL message store](/docs/add-ons/sql-message-store/): the add-ons.

The library's source, its `SPEC-GAPS.md` (where each specification rule the library had to decide comes from; the
library follows the Kotlin library) and its releases are in the
[repository](https://github.com/snodra/snodra-messaging-go).
