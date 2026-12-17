---
title: "Installation"
---

Snodra has six pieces to install: the server and five client libraries — Kotlin, Rust, Go, Python and TypeScript. A
service uses one library; the server runs separately and every service connects to it. All five libraries are
published at feature level 4 (TypeScript since 0.4.0); the conformance runner checks level 1, and levels 2 to 4 rest on
the add-on kits, the cross-language interop runs and each library's own tests.

## Server

The published image contains the gRPC listener, the dashboard, the HTTP API and the dashboard's event views.
The Events page appears only while a separate `snodra/snodra-event-browser` service is registered.

```sh
docker run --rm -p 7000:7000 -p 7001:7001 \
  snodra/snodra-server:0.8.1
```

| Port | Purpose |
|---|---|
| `7000` | gRPC, where services connect |
| `7001` | HTTP: the dashboard at `/ui/`, the API at `/api/v1/` |

Nothing else is needed: telemetry is off unless `SNODRA_SERVER_OTLP_ENDPOINT` names a collector.
Pin the tag you deploy.

The hub keeps a [schema catalogue](/docs/server/catalog/) by default and refuses a `Register` that declares no
contracts. Every official library declares them (Kotlin from 0.8.0, Rust and Python from 0.10.0, Go from 0.9.0, and
TypeScript from 0.1.1), so the latest release of each runs on it with nothing to switch off. A service on
an earlier release, the event browser up to 0.3.3 or the conformance runner up to v0.4.x needs
`-e SNODRA_SERVER_CATALOG=off` until you upgrade it
([Schema catalogue](/docs/server/catalog/#switching-it-off)).

No Docker? Every [release](https://github.com/snodra/snodra-server/releases) ships the binary for
Linux (static musl, and gnu), macOS and Windows, on amd64 and arm64:

```sh
curl -fsSL -o snodra-server.tar.gz \
  https://github.com/snodra/snodra-server/releases/download/v0.8.1/snodra-server-v0.8.1-x86_64-unknown-linux-musl.tar.gz
tar xzf snodra-server.tar.gz && ./snodra-server
```

Replace `0.8.1` with another release when you upgrade; `latest` exists, but a fixed tag keeps a restart reproducible.

Check it:

```sh
curl -s localhost:7001/api/v1/version
```

The image is distroless and has no shell. Its `HEALTHCHECK` runs `/app/snodra-server
--health-check`, which probes the gRPC health service and exits `0` when it is `SERVING`.

Next: [the server quick start](/docs/server/quickstart/) for health, the dashboard and a first
request, and [server settings](/docs/server/configuration/server/) for every environment variable.

## Kotlin

The starter is a Spring Boot library. Add the core artifact and one event store and one message
store add-on:

```kotlin
// build.gradle.kts
repositories {
    mavenCentral()
}

dependencies {
    implementation("com.damoreira.snodra:snodra-messaging:0.13.+")
    implementation("com.damoreira.snodra:snodra-messaging-kafka:0.13.+")   // or snodra-messaging-rabbitmq
    implementation("com.damoreira.snodra:snodra-messaging-mongo:0.13.+")   // or snodra-messaging-jdbc
    testImplementation("com.damoreira.snodra:snodra-messaging-test:0.13.+")
}
```

Every artifact is on Maven Central; no repository configuration beyond `mavenCentral()` is needed.

| Artifact | Use |
|---|---|
| `snodra-messaging` | The buses, handler annotations, hub client, outbox, sagas and auto-configuration |
| `snodra-messaging-api` | `@MessageType`, `Event`, `Command`, `Query`, `StreamingQuery`; no Spring, for a service's `*-api` module |
| `snodra-messaging-kafka` | Kafka event store |
| `snodra-messaging-rabbitmq` | RabbitMQ Streams event store |
| `snodra-messaging-mongo` | MongoDB message store |
| `snodra-messaging-jdbc` | SQL message store for PostgreSQL and MySQL |
| `snodra-messaging-test` | In-memory buses, a fake hub, Testcontainers fixtures and the saga fixture |

The starter targets Spring Boot 4 and Kotlin 2.4. A project that applies
`io.spring.dependency-management` must set the Kotlin version in its build script; see
[the Kotlin quick start](/docs/messaging/kotlin/quickstart/).

Next: [the Kotlin quick start](/docs/messaging/kotlin/quickstart/), then
[configuration](/docs/messaging/kotlin/configuration/) and [add-ons](/docs/add-ons/).

## Rust

The crate and its add-ons come from crates.io:

```sh
cargo add snodra-messaging@0.17
cargo add snodra-messaging-kafka@0.17        # or snodra-messaging-rabbitmq
cargo add snodra-messaging-mongo@0.17        # or snodra-messaging-sqlx with a database feature
```

| Crate | Use |
|---|---|
| `snodra-messaging` | The hub client, events, processors, sagas and identity |
| `snodra-messaging-kafka` | Kafka event store, and partner topics as external sources |
| `snodra-messaging-rabbitmq` | RabbitMQ Streams event store |
| `snodra-messaging-mongo` | MongoDB message store |
| `snodra-messaging-sqlx` | SQL message store for PostgreSQL and MySQL (`postgres` or `mysql` feature) |

The SQL crate takes its database from its features:

```toml
snodra-messaging-sqlx = { version = "0.17", default-features = false, features = ["postgres"] }
```

For tests, enable the library's `testing` feature in dev-dependencies:

```toml
[dev-dependencies]
snodra-messaging = { version = "0.17", features = ["testing"] }
```

Next: [the Rust quick start](/docs/messaging/rust/quickstart/), then
[configuration](/docs/messaging/rust/configuration/) and [add-ons](/docs/add-ons/).

## Go

The Go library is pre-1.0. It needs Go 1.26 or later; the [releases page](https://github.com/snodra/snodra-messaging-go/releases) has the current version:

```sh
go get github.com/snodra/snodra-messaging-go@v0.24.0
go get github.com/snodra/snodra-messaging-go/observability@v0.24.0   # optional: OpenTelemetry metrics and traces

# One event store and one message store, when the service publishes or handles events:
go get github.com/snodra/snodra-messaging-go/kafka@v0.24.0           # Kafka event store
go get github.com/snodra/snodra-messaging-go/rabbitmq@v0.24.0        # RabbitMQ Streams event store
go get github.com/snodra/snodra-messaging-go/mongo@v0.24.0           # MongoDB message store
go get github.com/snodra/snodra-messaging-go/sql@v0.24.0             # SQL message store (PostgreSQL, MySQL)
```

The package is named `snodra`; import it as `snodra "github.com/snodra/snodra-messaging-go"`. The core module depends
only on gRPC and protobuf. Each add-on is a separate module with its own client.

Next: [the Go quick start](/docs/messaging/go/quickstart/), then
[configuration](/docs/messaging/go/configuration/) and [add-ons](/docs/add-ons/).

## Python

The Python library is pre-1.0. It needs Python 3.12 or later; the [releases page](https://github.com/snodra/snodra-messaging-python/releases) has the current version:

```sh
pip install snodra-messaging~=0.22.1
pip install snodra-messaging-observability~=0.22.1   # optional: OpenTelemetry metrics and traces

# One event store and one message store, when the service publishes or handles events:
pip install snodra-messaging-kafka~=0.22.1           # Kafka event store
pip install snodra-messaging-rabbitmq~=0.22.1        # RabbitMQ Streams event store
pip install snodra-messaging-mongo~=0.22.1           # MongoDB message store
pip install snodra-messaging-sql~=0.22.1             # SQL message store (PostgreSQL, MySQL)
```

The package is named `snodra`. The core package depends only on `grpcio`, `protobuf` and `cryptography`. Each add-on is a
separate package with its own client.

Next: [the Python quick start](/docs/messaging/python/quickstart/), then
[configuration](/docs/messaging/python/configuration/) and [add-ons](/docs/add-ons/).

## TypeScript

The TypeScript library claims feature level 4 as of 0.4.0; it is pre-1.0 and comes from npm:

```sh
npm install snodra-messaging@0.5.0
npm install snodra-messaging-observability@0.5.0   # optional: OpenTelemetry metrics and traces

# one event store and one message store, chosen from:
npm install snodra-messaging-kafka@0.5.0      # Kafka event store
npm install snodra-messaging-rabbitmq@0.5.0   # RabbitMQ Streams event store
npm install snodra-messaging-sql@0.5.0        # PostgreSQL and MySQL message store
npm install snodra-messaging-mongo@0.5.0      # MongoDB message store
```

It needs Node 24 or later. `snodra-messaging-observability@0.5.0` and each add-on at `0.5.0` depend on
`snodra-messaging@0.5.0`, and all six ship JavaScript and declarations under `dist/`. The library's own repository is a
workspace, and building it from source is only for working on it
([overview](/docs/messaging/typescript/#from-source)).

Level 1 covers the hub client: commands and queries in every query mode, credentials, several hubs and the message
contracts of every handled type. Level 2 adds events through the outbox and the relay, the consumer, the event-store
and message-store ports with their in-memory implementations, the two conformance kits and the four store add-ons
(Kafka, RabbitMQ Streams, SQL, MongoDB); its claim rests on the add-on kits, the cross-language stores interop
run and the library's own tests for the four level-2 rules the runner does not check yet. Level 3 (since 0.3.1) adds the processors' control (pause, resume, reset with replay) and the dead letters in their
three modes, proved by the add-ons' level-3 kit runs and the level-3 cross-language interop profile. Level 4 (since
0.4.0) adds sagas, deadlines, idempotent external calls, webhook ingress and partner sources, proved by the
message-store kit's 30 checks on `MemoryStore`, PostgreSQL, MySQL and MongoDB, the level-4 cross-language interop
profile (39 scenarios) and the library's own tests.

Next: [the TypeScript overview](/docs/messaging/typescript/) and [quick start](/docs/messaging/typescript/quickstart/),
then [configuration](/docs/messaging/typescript/configuration/), the [API](/docs/messaging/typescript/api/) and
[testing](/docs/messaging/typescript/testing/).

## After installation

[Your first service](/docs/getting-started/first-service/) walks through the shortest path from a running server to a
registered handler. If you are upgrading an existing deployment, read
[Upgrades](/docs/operations/upgrades/) before you change coordinates.
