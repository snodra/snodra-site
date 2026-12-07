---
title: "Snodra Server"
---

A stateless gRPC router for synchronous commands and queries between services. Services open one
bidirectional stream, register the command and query types they handle, and the hub forwards each
request to a live instance and relays the reply. Events never pass through the hub; the libraries write
them to an event store (Kafka or RabbitMQ Streams).

## Why run it

- **No external event store.** The hub keeps only an in-memory registry. Kill it and
  clients reconnect and re-register; there is nothing to back up.
- **No per-service plumbing.** Registration, health, request deadlines, retries and flow control
  live in the hub and in one client library, not in every service.
- **Horizontal by design.** Run several hubs; each client connects to all of them. No hub-to-hub
  traffic, no leader.
- **The control plane is included.** Pause, resume, reset and replay event processors, and retry or
  discard dead letters, from the dashboard or the HTTP API.
- **You can see what is happening.** Topology, per-instance queue depth, processor status, consumer
  lag, the [schema catalogue](/docs/server/catalog/) and the dashboard's event views are part of the binary.
- **Versioned message contracts.** Services declare the JSON Schema and version of each command, query and
  consumed event; the hub keeps the live list and routes a request only to instances that serve the version it
  names ([Schema catalogue](/docs/server/catalog/)).
- **One protocol, five clients.** One `.proto`, a Kotlin Spring Boot starter, a Rust crate, a Go
  module, a Python package and a TypeScript package (source only); anything that speaks gRPC can talk to it.

## What it is not

A message broker, an event store, a durable queue, or a workflow engine. An event store (Kafka or RabbitMQ
Streams) carries events and each service's message store (MongoDB or SQL) carries its state; the hub only routes commands and queries to a live handler and relays the
answer.

## Run it

```sh
docker run --rm -p 7000:7000 -p 7001:7001 \
  -e SNODRA_SERVER_OTLP_ENDPOINT= \
  snodra/snodra-server:0.8.1
```

> The hub keeps a [schema catalogue](/docs/server/catalog/) by default and refuses a `Register` without contracts.
> Every official library declares them (Kotlin from 0.8.0, Rust and Python from 0.10.0, Go from 0.9.0; use the latest
> release of each), so nothing has to be switched off. A service on an earlier library release, the event browser up to
> 0.3.3 or the conformance runner up to v0.4.x needs `-e SNODRA_SERVER_CATALOG=off` until it is upgraded; see
> [Switching it off](/docs/server/catalog/#switching-it-off).

The dashboard is at [http://localhost:7001/ui/](http://localhost:7001/ui/). [The quick start](/docs/server/quickstart/) checks health and
sends a first request; [server settings](/docs/server/configuration/server/) lists every environment variable.

## How a request travels

1. Every service instance opens `Hub.Connect` and sends `Register` with its service name, instance
   id and the command, query and shared query types it handles.
2. The hub records the types (and, with the catalogue on, their contracts) and answers `RegisterAck` with its id,
   heartbeat period and limits.
3. A sender sends `Request` with a type (and, with the catalogue on, the contract versions it speaks); the hub picks
   a live instance that serves them, applies flow control and forwards it.
4. The handler answers `Reply` (or parts, for streaming); the hub relays them to the sender and
   enforces the deadline.

The full contract is in [the protocol page](/docs/server/protocol/).

## Licence

Apache-2.0. See [the licence](/docs/concepts/license/).
