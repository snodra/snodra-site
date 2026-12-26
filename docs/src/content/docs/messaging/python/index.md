---
title: "snodra-messaging-python"
---

The official Python client library of the Snodra messaging suite. An asyncio service registers handlers for commands,
queries, streaming queries, subscription queries and events, defines sagas, and sends messages to other services,
through a Snodra hub: the library keeps the hub streams, permits, retries, timeouts, the outbox, the relay, the event
consumers and the saga runtime, and you write async functions.

```sh
pip install snodra-messaging~=0.22.2
```

The library is pre-1.0, so the API may still change between minor versions. The core,
`snodra-messaging-observability` and every add-on package share one version; the six distributions are on
[PyPI](https://pypi.org/project/snodra-messaging/) and the current one is on the
[releases page](https://github.com/snodra/snodra-messaging-python/releases). It needs Python 3.12 or later, and
**Snodra Server 0.8 or later**: the library speaks the `hub.proto` of 0.10.0, whose additions since 0.8 an older hub
never sends, and a 0.7 hub reports a dead-letter
retry the library answers `Skipped` as a failure. The hub's schema catalogue is on by default and refuses a `Register`
without contracts, which this library declares ([Messages](/docs/messaging/python/api/#messages)).

## What it gives you

- Typed handlers: `@app.command_handler`, `@app.query_handler`, `@app.streaming_query_handler`, `app.subscription_query_handler` and
  `@app.event_handler`, with guards (`authenticated()`, `role()`, `caller_matches()`).
- Sending: `app.commands.send` and `app.queries.send`, with per-call timeout, routing key, priority, headers and an opt-in retry policy.
- Every query mode: point, scatter-gather (`scatter_gather`, `scatter_gather_stream`), streaming (`stream`) and
  subscription (`subscribe`), on `app.queries`; streams and
  subscriptions are async context managers and iterables (`async with`, `async for`).
- Events: `app.events.publish` appends the event to the service's outbox in the transaction bound to the current context, and
  the relay in every instance publishes it to the event store, at least once. `key` gives the event its order key.
- Event handlers: `@app.event_handler` runs in the `default` processor or in a named one (`processing_group=`), with the
  processed-event marker and the handler's writes in one transaction, so a redelivery is skipped.
- Sagas: `@app.saga` registers a class with `@saga_start`, `@saga_event`, `@saga_deadline` and
  `@saga_command_failed` handlers. Sagas run in the `default` processor after the event handlers (stage 2), with
  associations, start keys, an optimistic state version, parked failures and deadlines. A relay in every instance
  sends each saga's commands and events after its transaction committed, in `seq` order under a lease; a command
  carries `idempotency-key` and `saga-id`, the recording message's correlation and trace, and no caller identity.
- Idempotent external calls: `@app.idempotent_command_handler` and `@app.idempotent_event_handler` record each call in
  `external_calls` under the `idempotency-key` header or a key derived from the message, so a command the saga relay
  sends twice, or an event delivered twice, reaches the external system once. `snodra.Retryable` and
  `snodra.UnknownOutcome` write the two reserved markers the relay reads.
- Events from outside: `snodra.verify_webhook` checks a partner's webhook against a shared secret (the secret itself,
  or the HMAC-SHA256 of the raw body; a previous secret during a rotation; constant-time), and `app.accept_external`
  applies the event once by the partner's delivery id to the service's event handlers and sagas, before it returns
  ([Events from outside](/docs/messaging/python/api/#events-from-outside)).
- A partner's topic: `@app.external_source(name, provider)` translates each record of a partner's own topic into one
  of the service's events and applies it once, locally; `snodra_kafka.KafkaExternalSource` reads a partner's Kafka
  topic in a consumer group of its own and never creates it
  ([Partner topics](/docs/messaging/python/api/#partner-topics)).
- Processor status and control: every started processor reports its state, segments, counters, last error and
  dead-letter count to the hub; the hub pauses and resumes it persistently, resets it to earliest, latest, a timestamp
  or explicit positions (a leased operation, with `@app.reset_handler` handlers), and lists, retries and discards its
  dead letters. `replay=False` keeps a handler out of a replay, and every control runs off the hub read loop.
- Dead letters: `Settings.dead_letter_mode` (`SNODRA_EVENTS_DEAD_LETTER_MODE`) parks a record that exhausts its
  attempts in `collection` (the message store's dead letters), publishes it to the `<source>.dlt` source with the six
  `snodra-dlt-*` headers in `event-store`, or logs it and moves on in `log`;
  `Settings.dead_letter_retention` (`SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS`, 30 days by default) is how long a
  collected letter is kept.
- Stores: one event store and one message store, each a separate package: Kafka or RabbitMQ Streams for events; MongoDB
  or SQL (PostgreSQL, MySQL) for the outbox, the markers, the dead letters, the processor control, the external calls
  and the saga records. In-memory stores (`MemoryStore`, `MemoryEventStore`) are there for tests and local runs.
- The hub connection: registration, heartbeats, reconnect with backoff, flow control, timeouts, several hubs and an
  ordered shutdown.
- Static token, OAuth2 JWT (client credentials) and mutual TLS credentials, with rotation.
- Caller identity from the forwarded token, verified against the issuer's keys (`JWKS`); guards need a JWKS.
- Commands and queries of the service's own types answered in-process, without the hub, unless
  `always_route_through_hub` is on.
- Telemetry behind an interface, with an OpenTelemetry implementation in the separate
  `snodra-messaging-observability` package and the suite's metric names and labels ([Monitoring](/docs/operations/monitoring/)).
- [Testing helpers](/docs/messaging/python/testing/): `snodra.testing.SagaFixture` drives one saga with events and a
  test clock; `snodra.testing.InMemory` runs one service on the memory stores without a hub. Use
  [`snodra.testing.InProcessHub`](/docs/messaging/python/testing/#testing-two-services-with-a-hub) to route commands and
  queries between services over gRPC. The same package provides the conformance kits for add-ons.

## Add-ons

| Add-on | Package |
|---|---|
| Kafka event store | `snodra-messaging-kafka` (`pip install snodra-messaging-kafka~=0.22.2`) |
| RabbitMQ Streams event store | `snodra-messaging-rabbitmq` (`pip install snodra-messaging-rabbitmq~=0.22.2`) |
| MongoDB message store | `snodra-messaging-mongo` (`pip install snodra-messaging-mongo~=0.22.2`) |
| SQL message store (PostgreSQL, MySQL) | `snodra-messaging-sql` (`pip install snodra-messaging-sql~=0.22.2`) |

A service needs one event store and one message store, passed to `snodra.App` with `event_store=` and `store=`. The
[add-ons pages](/docs/add-ons/) describe the artifacts, the settings, the guarantees and the capabilities of each.

## Pages

- [Quick start](/docs/messaging/python/quickstart/): a service in one file, then an event, then a saga and an external
  call.
- [Configuration](/docs/messaging/python/configuration/): the `SNODRA_*` variables of the core and of every add-on, the
  `Settings` field that sets each, and every hub credential.
- [API](/docs/messaging/python/api/): handlers, sending, the four query modes, events, stores, processors, processor
  status and control, reset and replay, dead letters, sagas and deadlines, idempotent external calls, errors, identity,
  lifecycle and telemetry.
- [Testing](/docs/messaging/python/testing/): testing handlers and sagas, the `snodra.testing` kits, and running the
  conformance runner against the library's own service.
- [Kafka event store](/docs/add-ons/kafka-event-store/),
  [RabbitMQ Streams event store](/docs/add-ons/rabbitmq-streams-event-store/),
  [MongoDB message store](/docs/add-ons/mongodb-message-store/) and
  [SQL message store](/docs/add-ons/sql-message-store/): the add-ons.

The library's source and its releases are in the
[repository](https://github.com/snodra/snodra-messaging-python).

## Limitations

- No event browser: the library has no browser interface, though its event-store add-ons declare `browse` (another
  program can read their stores) and the event-store kit skips the four positive `browse` checks.
- A `BaseException` in an adapter is settled as an unknown outcome.

The full list is in [API](/docs/messaging/python/api/#limits). What legitimately differs by language — Kafka client
pass-through, client-tuning code options, `transaction(conn=...)`, duration units in code and the rest — is on
[Differences between the official libraries](/docs/messaging/differences/).
