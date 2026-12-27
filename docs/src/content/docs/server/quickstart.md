---
title: "Hub quick start"
---

The hub running in five minutes. You need Docker; a routed command needs a service as well.

## 1. Start the hub

```sh
docker run --rm -p 7000:7000 -p 7001:7001 \
  -e SNODRA_SERVER_OTLP_ENDPOINT= \
  snodra/snodra-server:0.12.2
```

- `7000` — gRPC, where services connect.
- `7001` — HTTP, for the dashboard and its API.
- `SNODRA_SERVER_OTLP_ENDPOINT=` disables trace export for this run.

## 2. Check health

```sh
curl -s localhost:7001/api/v1/version
```

```json
{"hubId": "hub-1", "version": "0.8.1", "startedAtMs": 1762250000000, ...}
```

The answer is abridged here: it also carries the dashboard's build id, the peers and whether an event browser is
connected.

The image has no shell; it probes itself with `/app/snodra-server --health-check`, which is what the
`HEALTHCHECK` in the image runs.

## 3. Open the dashboard

[http://localhost:7001/ui/](http://localhost:7001/ui/)

An empty topology is correct: the hub learns ownership from the connections. The dashboard shows
`0 instances` until a service registers.

## 4. Register a service

Any gRPC client can do it; the client libraries do it for you. In Kotlin, add the starter and
annotate a handler:

```kotlin
@CommandHandler
fun handle(command: PlaceOrder) { /* ... */ }
```

The starter opens `Hub.Connect`, sends `Register` with every handled type, and reconnects on its
own. The Rust crate does the same through one builder, and the Go and Python libraries through their `App`. See
[the Kotlin quick start](/docs/messaging/kotlin/quickstart/),
[the Rust quick start](/docs/messaging/rust/quickstart/),
[the Go quick start](/docs/messaging/go/quickstart/) and
[the Python quick start](/docs/messaging/python/quickstart/).

## 5. Send a first request

With the service registered, the request types it handles appear in the dashboard. A request is a
normal gRPC `Request` message on the same stream; the client library's `send` on its command
or query bus is the supported way to build one.

```text
Request{ id, type: "orders.PlaceOrder", payload: {...}, timeout_ms: 5000 }
```

The hub forwards it to a live `orders` instance, enforces the deadline, and returns the handler's
`Reply` or an `Error` with a status code.

## Next

- [The four authentication modes](/docs/server/configuration/) — start `permissive`, move to `enforce`.
- [Server settings](/docs/server/configuration/server/) — timeouts, queues, dashboard, event browser.
- [The protocol](/docs/server/protocol/) — the whole message contract.
