---
title: "snodra-messaging (Rust)"
---

The Rust client library: one builder that opens the hub stream, consumes Kafka,
runs idempotent handlers, publishes through an outbox, and runs sagas with deadlines.

```toml
[dependencies]
snodra-messaging = "0.18"
```

It needs **Snodra Server 0.8 or later**: the library speaks that release's `hub.proto`, and a 0.7 hub reports a
dead-letter retry the library answers `Skipped` as a failure. The hub's schema catalogue is on by default and refuses a
`Register` without contracts, which this library declares ([Contracts and versions](/docs/messaging/rust/api/#contracts-and-versions)).
The library's own end-to-end tests run against the 0.13.1 image.

## What it gives you

- One builder for the hub client, Kafka producers and consumers, outbox and handlers.
- Annotation-free closure handlers: `command_handler`, `query_handler`, `event_handler` (`event_handler_with` for a
  processing group), `saga`.
- Idempotent consumption with `processed_events`, named processors, dead letters and the admin API.
- Message contracts: an optional `version`, JSON Schemas derived from the Rust types with `#[derive(MessageSchema)]`
  (or checked in with `schema = include_str!(..)`), declared in `Register` so the hub's
  [schema catalogue](/docs/server/catalog/) lists them. Every request and published event carries its message type's
  version, the hub routes a request only to an instance that serves exactly that contract, and a consumer skips an
  event of another version.
- Query modes: unary, scatter-gather, streaming and subscription.
- Static token, OAuth2 / OIDC JWT and mTLS credentials, with rotation.
- `SagaTestFixture`, `InMemoryStores` and `InProcessHub` (a hub on a loopback port for tests of several instances)
  behind the `testing` feature.

## Pages

- [Quick start](/docs/messaging/rust/quickstart/) — a service in one file.
- [Configuration](/docs/messaging/rust/configuration/) — `SNODRA_*` variables and every hub credential.
- [API](/docs/messaging/rust/api/) — handlers, queries, processors and dead letters.
- [Sagas](/docs/messaging/rust/sagas/) — the programming model, deadlines, adapters and testing.
- [Testing](/docs/messaging/rust/testing/) — the in-memory saga fixture, the in-process hub and the integration fixtures.
- [Modules and build](/docs/messaging/rust/modules/) — the crate, the example service and CI.
