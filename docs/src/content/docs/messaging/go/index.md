---
title: "snodra-messaging-go"
---

The official Go client library of the Snodra messaging suite. A service registers handlers for commands, queries,
streaming queries, subscription queries and events, defines sagas, and sends messages to other services, through a
Snodra hub: the library keeps the hub streams, permits, retries, timeouts, the outbox, the relay, the event consumers
and the saga runtime, and you write functions.

```sh
go get github.com/snodra/snodra-messaging-go@v0.24.1
```

The library is pre-1.0, so the API may still change between minor versions. The six modules (the core, the four
add-ons and `observability`) share one version, each with its own tag; the current one is on the
[releases page](https://github.com/snodra/snodra-messaging-go/releases). It needs Go 1.26 or later, and **Snodra Server 0.8 or later**: the library speaks the
`hub.proto` of 0.10.0, whose additions since 0.8 an older hub never sends, and a 0.7 hub reports a dead-letter retry the library answers `Skipped` as a failure. The hub's schema
catalogue is on by default and refuses a `Register` without contracts, which this library declares
([Contracts and versions](/docs/messaging/go/api/#contracts-and-versions)). The library's own end-to-end test runs
against the 0.10.0 image.

## What it gives you

- Typed handlers: `CommandHandler`, `QueryHandler`, `StreamingQueryHandler`, `SubscriptionQueryHandler` and `EventHandler`, with guards
  (`RequireAuthenticated`, `RequireRole`, `RequireCaller`, and `RequireMessage`, which reads the decoded message).
- Sending: `Send` on `app.Commands()` or `app.Queries()`, with per-call timeout, routing key, priority, headers and an opt-in retry policy.
- Message contracts: an optional `MessageVersion`, JSON Schemas generated from the Go types (or checked in with
  `JSONSchema`), declared in `Register` so the hub's [schema catalogue](/docs/server/catalog/) lists them. Every
  request and published event carries its message type's version, the hub routes a request only to an instance that
  serves exactly that contract, and a consumer skips an event of another version
  ([Contracts and versions](/docs/messaging/go/api/#contracts-and-versions)); `App.Contracts` reads what the app
  declares.
- Every query mode: point, scatter-gather (`ScatterGather`, `ScatterGatherStream`), streaming (`Stream`) and subscription (`Subscribe`); streams and
  subscription updates are `iter.Seq2[T, error]`.
- Events: `Publish` appends the event to the service's outbox in the transaction the context carries, and the relay in
  every instance publishes it to the event store, at least once. `Key` gives the event its order key.
- Event handlers: `EventHandler` runs in the `default` processor or in a named one (`ProcessingGroup`), with the
  processed-event marker and the handler's writes in one transaction, so a redelivery is skipped.
- Sagas: `HandleSaga` runs in the `default` processor after the event handlers (stage 2), with associations, start
  keys, an optimistic state version, parked failures, deadlines and the local `SagaCommandFailed` notice. A relay in
  every instance sends each saga's commands and events after its transaction committed, in `seq` order under a lease;
  a command carries `idempotency-key` and `saga-id`, the recording message's correlation and trace, and no caller
  identity.
- Idempotent external calls: `IdempotentCommandHandler` and `IdempotentEventHandler` record each call in
  `external_calls` under the `idempotency-key` header or a key derived from the message, so a command the saga relay
  sends twice, or an event delivered twice, reaches the external system once. `Retryable` and `UnknownOutcome` write
  the two reserved markers the relay reads.
- Events from outside: `VerifyWebhook` checks a partner's webhook request (a shared secret or the HMAC-SHA256 of the
  raw body, current or previous secret, constant time), and `AcceptExternal` applies the decoded event to the
  service's event handlers and sagas once per `<source>:<dedupeKey>`, without publishing it.
- Partner topics: `ExternalSource` reads a partner's own Kafka topic (`kafka.NewExternalSource`, in the group
  `<service>.external.<name>`), translates each record into one of the service's events and applies it locally once,
  committing the offset after the dispatch; a record that keeps failing is logged and skipped, never a dead letter.
- Processor status and control: every started processor reports its state, segments, counters, last error and
  dead-letter count to the hub; the hub pauses and resumes it persistently, resets it to earliest, latest, a timestamp
  or explicit positions (a leased operation, with `ResetHandler` handlers), and lists, retries and discards its dead
  letters. `DisallowReplay()` keeps a handler out of a replay, and every control runs off the hub read loop.
- Dead letters: a record that exhausts its attempts is parked according to `DeadLetterMode`
  (`SNODRA_EVENTS_DEAD_LETTER_MODE`): `collection` keeps it in the message store's dead letters, `event-store` publishes it to
  the `<source>.dlt` source with the six `snodra-dlt-*` headers, and `log` logs it and moves on.
- Stores: one event store and one message store, each a separate module: Kafka or RabbitMQ Streams for events; MongoDB
  or SQL (PostgreSQL, MySQL) for the outbox, the markers, the dead letters, the processor control, the external calls
  and the saga records. In-memory stores are there for tests and local runs.
- The hub connection: registration, heartbeats, reconnect with backoff, flow control, timeouts, several hubs and an
  ordered shutdown; `App.Ready` waits for every hub and fails at once on a refusal. The hubs'
  [notices](/docs/messaging/go/api/#hub-notices) about a deprecated or incompatible contract are logged, counted and
  passed to `OnNotice`.
- Static token, OAuth2 JWT (client credentials) and mutual TLS credentials, with rotation, and `App.AuthStatus` for a
  health check.
- Caller identity from the forwarded token, verified against the issuer's keys (`JWKS`); guards need a JWKS.
- Commands and queries of the service's own types answered in-process, without the hub, unless
  `AlwaysRouteThroughHub` is on; `HubEnabled(false)` runs a service without a hub at all.
- Telemetry behind an interface, with an OpenTelemetry implementation in the separate `observability` module and the
  suite's metric names and labels ([Monitoring](/docs/operations/monitoring/)).
- A test kit, `snodratest`, on the standard library and the core only: the saga fixture, a service on the in-memory
  stores, an in-process hub that routes between the services of a test (`NewHub`), and the conformance kit for
  add-ons; an add-on depends on the core, never the reverse.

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
  status and control, reset and replay, dead letters, sagas and deadlines, idempotent external calls, events from
  outside, partner topics, errors, identity, lifecycle and telemetry.
- [Testing](/docs/messaging/go/testing/): testing handlers and sagas, services against an in-process hub, the
  `snodratest` kits, and running the conformance runner against the library's own service.
- [Kafka event store](/docs/add-ons/kafka-event-store/),
  [RabbitMQ Streams event store](/docs/add-ons/rabbitmq-streams-event-store/),
  [MongoDB message store](/docs/add-ons/mongodb-message-store/) and
  [SQL message store](/docs/add-ons/sql-message-store/): the add-ons.

The library's source and its releases are in the [repository](https://github.com/snodra/snodra-messaging-go); it
follows the shared [specification](/docs/library-authors/).

## Limitations

- No event browser: the event-store add-ons still declare `browse` (another program, such as `snodra-event-browser`, can
  read the store).
- A panic in an adapter is settled as an unknown outcome.

The full list is in [API](/docs/messaging/go/api/#limits). What legitimately differs by language — Kafka client
pass-through, client-tuning code options, duration units in code and the rest — is on
[Differences between the official libraries](/docs/messaging/differences/).
