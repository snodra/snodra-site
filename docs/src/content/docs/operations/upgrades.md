---
title: "Upgrades"
---

The server is stateless, so a restart is cheap: clients reconnect and re-register. The constraint is
the protocol. Snodra ships one protocol version with no negotiation, and a server and a client of
different builds are not supported. Plan upgrades around that sentence.

## Within one release train

When the protocol package is unchanged, a rolling restart works:

1. Run at least two servers, and point every service at all of them
   (`static://server-1:7000,server-2:7000`).
2. Drain and upgrade one server at a time. On `SIGTERM` it sets health to `NOT_SERVING`, closes its
   streams with `UNAVAILABLE` and drains for up to 5 seconds. Clients fail in-flight requests on that
   server, retry on the other one where the policy allows it, and reconnect.
3. Upgrade services in any order. Each new instance registers with the same types; a re-register with
   the same instance id replaces the old session.
4. Watch `snodra_server_connected_instances`, `snodra_server_registered_types` and the clients'
   `snodra_hub_client_connected_hubs` until every instance is back on every server.

Roll back by running the previous tag. The server stores nothing, so there is no schema to reverse
there.

## Across a protocol change

A release that changes the gRPC package is a coordinated window: the server and every client must
move together. There is no mixed-version mode and no negotiation. Upgrade the server and all services
in the same window, then confirm registration.

## Server 0.7 and later: the schema catalogue

Server 0.7.0 keeps a [schema catalogue](/docs/server/catalog/) by default and then refuses a `Register` that declares
no contracts. Every official library declares them: Kotlin from 0.8.0, Rust and Python from 0.10.0, Go from 0.9.0 and
TypeScript from 0.1.1. Each also runs cleanly on a catalogue-on hub from Kotlin 0.10.0, Rust 0.12.0, Python 0.12.1,
Go 0.12.1 and TypeScript 0.1.1 (earlier ones that declare contracts work, but a request for a version nobody serves
loses the list of live versions in its error); the latest library releases are Kotlin 0.14.2, Rust 0.18.3,
Python 0.23.2, Go v0.25.2 and TypeScript 0.6.1, the server is 0.15.0 (the five libraries' end-to-end
tests run against 0.13.1), the event browser is 0.5.0 and the `snodra-catalog` add-on 0.3.0. Server 0.12.0 calls the
[`snodra-catalog` add-on](/docs/server/catalog/#the-snodra-catalog-add-on) when one is connected; without it nothing
changes (registrations are accepted unchecked), and a service that registered a `snodra.catalog.*` type of its own is
now refused. Server 0.13.0 adds the dashboard's catalogue history, audit and policy and lifecycle actions (the
[admin routes](/docs/server/catalog/#admin-routes)), and `addon.policies` in `/api/v1/catalog`; nothing to change
on upgrade. Server 0.14.0 adds the dashboard's Accept action (`POST /api/v1/catalog/lifecycle/accept`, the
`snodra.catalog.Accept` admin command) and refuses in `Register` a contract type over 1024 bytes, a version over
2147483647 and an instance id over 4096 bytes; with it, run `snodra-catalog` 0.2.0 or later, which keeps each recorded
document's verdict so a breaking version is not the baseline until accepted (its migration runs at startup).
Server 0.15.0 adds catalogue discovery over gRPC: `Catalog.List` lists the event contracts with `include_events`,
`Catalog.GetEvent` reads one, every entry carries its shared, subscription and override flags and its schema hashes,
and the topology names each type's live contract versions; nothing to change on upgrade. `snodra-catalog` 0.3.0
adds `snodra-catalog export`, which reads that service to write the live catalogue as JSON Schema files (no migration). The
event browser declares contracts from 0.3.4 and reads Kafka and RabbitMQ Streams from 0.4.0; from 0.5.0 it builds on
`snodra-messaging` 0.17 and reads the shared environment variable names (the hub token, TLS and OAuth2 variables and
the add-ons' shared variables), refusing the old names at startup, naming their replacements; the conformance runner
declares contracts from v0.5.0.

To upgrade the hub to 0.7 or later:

1. Upgrade every service to the latest release of its library (and the event browser and runner you run), then the hub;
   or
2. while any service is on an older release, set `SNODRA_SERVER_CATALOG=off` on every hub: contracts and the version
   headers are then ignored and routing is by type name alone, as on 0.6. Do this on **every** hub, never on some of
   them during a rolling upgrade: hubs with the catalogue on and off route by different rules. Count refusals in
   `snodra_server_register_refused_total{reason="missing_contract"}`, and remove the setting once every service you run
   declares its contracts.

Services in different languages that serve one type must declare the same checked-in schema for it; see
[Message contracts](/docs/library-authors/contracts/#services-in-different-languages).

## Stores and schema

- **MongoDB**: the library writes explicit documents and creates TTL indexes at startup. No migration
  is needed between the Kotlin and Rust libraries.
- **SQL**: the schema is versioned and applied at startup when `init-schema` is true; a service that
  runs its own migration sets it to `false` and the startup checks the version. A schema change is a
  data migration, not an automatic one.
- **Event stores**: events and their record layout are stable across releases. Check the broker's
  retention before a long maintenance window.

## Before you start

- Read the release notes and the [compatibility page](/docs/migration/compatibility/).
- Pin image tags and artifact versions; do not deploy `latest` by accident.
- Export the current dashboards and record the metric names, so a changed instrument is easy to spot
  after the upgrade.
- Keep the previous image and the previous client artifact available for rollback.
