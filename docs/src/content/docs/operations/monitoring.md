---
title: "Monitoring"
---

Snodra exports OpenTelemetry metrics and traces over OTLP, and serves a live dashboard. This page is
the short operator's map; the server's exhaustive metric tables are in
[Observability](/docs/server/observability/), and each library's is on its API page.

## Three sources

| Source | Prefix | What it tells you |
|---|---|---|
| Server | `snodra_server_*` | Requests, latency, queues, permits, connected instances, processor status, auth failures, events API calls |
| Client libraries | `snodra_*` | Every library: hub-client latency, connected hubs, handlers in flight and credential counters (`snodra_hub_client_*`). The five libraries (Kotlin, Rust, Go, Python and TypeScript) also: the outbox and consumed events, processor state, lag and dead letters, and sagas, deadlines and idempotent calls |
| Event browser | `snodra_event_browser_*` | Subscription lag and refresh outcomes (when it runs as its own service) |

Every series carries `job` (the service name) and `instance` (the instance id). The server uses
`service.name=snodra-server`; a library uses its configured service name.

## Turn it on

```sh
docker run --rm -p 7000:7000 -p 7001:7001 \
  -e SNODRA_SERVER_OTLP_ENDPOINT=http://otel-lgtm:4317 \
  snodra/snodra-server:0.8.1
```

An empty endpoint disables export. The Rust library records through the OpenTelemetry API only: the
application installs the meter provider before the builder runs. The Kotlin starter uses Micrometer,
so the service's normal Actuator/OTLP setup applies. The Go library records through its optional
`observability` module (`github.com/snodra/snodra-messaging-go/observability`), on the OpenTelemetry API only: the
application installs the SDK and passes `snodra.Telemetry(observability.New())`. The Python library records through
its optional `snodra-messaging-observability` package (`snodra_observability.Observability`), on the OpenTelemetry
API only: the application installs the SDK and passes `telemetry=Observability()`. The TypeScript library's add-on,
the npm package `snodra-messaging-observability`, is on the OpenTelemetry API only in the same way. Set
`OTEL_METRIC_EXPORT_INTERVAL` (milliseconds) to change the 60-second default.

## What the libraries export

The five client libraries export the same instruments, with the same attribute keys. Kotlin registers them as
Micrometer meters; Rust, Go, Python and TypeScript record them through their OpenTelemetry telemetry. TypeScript's
add-on exports the saga, saga dispatch, deadline and idempotent-call instruments below since 0.4.0.
`snodra.hub.client.notices` (the hubs' [notices](/docs/server/protocol/) about a deprecated or incompatible contract)
is exported by Kotlin from 0.14.0, Rust from 0.18.0, Go from v0.25.0 and Python from 0.23.0; TypeScript adds it in its
next release. Through an OTLP to
Prometheus pipeline the dots become underscores, a unit `s` adds `_seconds`, and a counter `_total`.

| Area | Instruments | Attributes |
|---|---|---|
| Hub client | `snodra.hub.client.request.duration`, `snodra.hub.client.handlers.in.flight`, `snodra.hub.client.connected.hubs`, `snodra.hub.client.token.fetches`, `snodra.hub.client.certificate.rotations`, `snodra.hub.client.credentials.refreshes.sent`, `snodra.hub.client.notices` | `kind`, `type`, `outcome` on the request duration; `result` on token fetches; `kind` (`deprecated`, `incompatible`, `unknown`), `type` on notices |
| Outbox | `snodra.outbox.published`, `snodra.outbox.pending`, `snodra.outbox.oldest.age` | `outcome` (`ok`, `failed`) on published |
| Events | `snodra.events.consumed`, `snodra.event.handler.duration` | `processor`, `type`, `outcome`; `processor`, `type` on the duration |
| Processors | `snodra.processor.state`, `snodra.processor.lag`, `snodra.dead.letters` | `processor`, `state`; `processor`, `segment`; `processor` |
| Sagas | `snodra.sagas.started`, `snodra.sagas.ended`, `snodra.sagas.active`, `snodra.saga.events`, `snodra.saga.command.failures` | `type`, plus `outcome` on saga events and `reason` on command failures |
| Saga dispatch | `snodra.saga.dispatch.pending` | none: a service-wide count |
| Deadlines | `snodra.deadlines.fired`, `snodra.deadlines.due` | `name` |
| Idempotent calls | `snodra.external.calls` | `handler`, `outcome` |

The table above is the shared reference for the names and attributes. Each library's pages add language-specific
notes and the values it uses: Kotlin ([modules](/docs/messaging/kotlin/modules/#known-limitations),
[sagas](/docs/messaging/kotlin/api/#sagas)), Rust ([API](/docs/messaging/rust/api/), [sagas](/docs/messaging/rust/sagas/)),
[Go API](/docs/messaging/go/api/#telemetry), [Python API](/docs/messaging/python/api/#telemetry) and
[TypeScript API](/docs/messaging/typescript/api/#telemetry).

The TypeScript add-on's series follow two rules worth knowing: `snodra.outbox.published` and the two outbox gauges
exist from the relay's first count (both send outcomes at 0 then), and no series exists before it, so a service that
never counted its outbox never reads as an empty one; and `snodra.sagas.active` (one series per registered saga type)
and `snodra.saga.dispatch.pending` exist at 0 from the start, before the first sample. Its `snodra.events.consumed`
and `snodra.event.handler.duration` appear with the first consumed record, and its `snodra.external.calls` handler
label is the handler function's name (`<anonymous>` when it has none).

## The four signals to alert on

| Signal | Metric | Why |
|---|---|---|
| Capacity | `snodra_server_rejected_total{reason}` | Requests are being refused because a queue or buffer is full |
| Latency | `snodra_server_queue_wait_seconds` | Time spent waiting for a permit, before the handler even starts |
| Backlog | `snodra_outbox_pending`, `snodra_outbox_oldest_age_seconds` | Events are committed but not reaching the event store |
| Consumption | `snodra_processor_lag`, `snodra_dead_letters` | A processor is falling behind or parking records |

The backlog and consumption metrics come from every library: Kotlin, Rust, Go,
Python and TypeScript export the outbox and consumed-event instruments. `snodra_processor_lag` and
`snodra_dead_letters` come from the five libraries (Kotlin, Rust, Go, Python and TypeScript), each exporting
the three processor instruments — state, lag and dead letters — beside the five outbox and event ones.

Two more are worth a page: `snodra_server_auth_violations_total` during an access-control rollout, and
`snodra_processor_state` for a processor stuck in `FAILING` or `PAUSED`.

## Gauges need staleness handling

An instance that stops exports nothing more, and Prometheus keeps the last gauge value. Read library
gauges as `last_over_time(<gauge>[$instance_seen])`, as the shipped dashboards do, so a dead pod
drops out instead of looking connected forever.

## Dashboard and history

The server's dashboard ([http://localhost:7001/ui/](http://localhost:7001/ui/)) shows the live topology, per-edge traffic, queue
depth, permits, processors and dead letters. Set `SNODRA_SERVER_GRAFANA_URL` to link it to Grafana,
which keeps the history. `SNODRA_SERVER_PEERS` merges several servers' dashboards and flags where
their registries disagree.

## Health and logs

The gRPC health service answers on the server's own port; the distroless image probes it with
`/app/snodra-server --health-check`. Logs go to stdout as text by default (`SNODRA_SERVER_LOG_FORMAT=json` for a collector), filtered by `SNODRA_SERVER_LOG`. See
[Observability](/docs/server/observability/) for the log events, audit lines and the full metric
reference, and [Containers](/docs/integrations/containers/) for probes.
