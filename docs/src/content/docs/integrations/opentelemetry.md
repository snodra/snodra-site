---
title: "OpenTelemetry"
---

The server and the official libraries export OpenTelemetry metrics and traces. Point them at your collector
and the same series feed the Snodra dashboards and your own.

## Server

```sh
docker run --rm -p 7000:7000 -p 7001:7001 \
  -e SNODRA_SERVER_OTLP_ENDPOINT=http://otel-collector:4317 \
  snodra/snodra-server:0.8.1
```

- **Traces**: one `hub.route` span per request, parented from the request's `traceparent`. The
  forwarded request keeps the original context, so the handler's span is a child of the sender's, not
  of the server's. Attributes name the type, kind, sender, handler and outcome.
- **Metrics**: OTLP gRPC every 60 seconds by default; `OTEL_METRIC_EXPORT_INTERVAL` (milliseconds)
  changes it. The resource is `service.name=snodra-server` and
  `service.instance.id=<SNODRA_SERVER_ID>`, which becomes `job` and `instance` in Prometheus.
- **No traces or metrics endpoint on the server itself.** It pushes; your collector receives.

An empty `SNODRA_SERVER_OTLP_ENDPOINT` disables export, which is what the local quick-start commands
do.

## Libraries

The Rust library records through the OpenTelemetry API and installs nothing itself. Install the SDK
and a meter provider before building the app, with `service.name` set to the Snodra service name and
`service.instance.id` to the instance id the server sees:

```rust
let provider = SdkMeterProvider::builder()
    .with_resource(
        Resource::builder_empty()
            .with_service_name(config.service_name.clone())
            .with_attribute(KeyValue::new("service.instance.id", config.instance_id.clone()))
            .build(),
    )
    .with_periodic_exporter(MetricExporter::builder().with_tonic().with_endpoint("http://otel-collector:4317").build()?)
    .build();
opentelemetry::global::set_meter_provider(provider.clone());
```

Its meter and its tracer are both named `snodra` (the instrumentation scope). With a tracer provider installed
(`opentelemetry::global::set_tracer_provider`) it records one server span for every request a handler serves, named
after the message type, a child of the request's valid `traceparent` (a root span without one) and marked as an error
with the `Error.message` the caller gets; the requests and events the handler sends carry that span's context. Without
one, the incoming `traceparent` is forwarded unchanged.

The Kotlin starter uses Micrometer, so the service's normal Actuator and OTLP configuration applies.

The Go library's core only defines an interface (`snodra.Instrumentation`). Its OpenTelemetry implementation is the
separate module `github.com/snodra/snodra-messaging-go/observability` (package `observability`), on the OpenTelemetry
API only: install the SDK and its exporters as for Rust, then pass it to the app.

```go
app, err := snodra.New(
	snodra.ServiceName("orders-service"),
	snodra.Telemetry(observability.New()), // the global providers; or WithMeterProvider, WithTracerProvider, WithPropagator
)
```

It also creates a server span for every request a handler serves, a child of the request's `traceparent`; its
instrumentation scope is the module's import path
([Go API, Telemetry](/docs/messaging/go/api/#telemetry)).

The Python library's core also defines an interface (`snodra.Telemetry`). Its OpenTelemetry implementation is the
separate package `snodra-messaging-observability` (`snodra_observability.Observability`), on the OpenTelemetry API
only: install the SDK and its exporters as for Rust, then pass it to the app:

```python
from snodra_observability import Observability

app = snodra.App(
    settings,
    telemetry=Observability(),  # the global providers; or meter_provider, tracer_provider, propagator
)
```

Like the Go library, it creates a server span for every request a handler serves, a child of the request's `traceparent`;
its instrumentation scope is `snodra` ([Python API, Telemetry](/docs/messaging/python/api/#telemetry)).

The TypeScript library's OpenTelemetry add-on (the npm package `snodra-messaging-observability`) also records
through the OpenTelemetry API only. It exports the six `snodra.hub.client.*` instruments, the five
outbox and event ones (`snodra.outbox.published`, `snodra.events.consumed`, `snodra.event.handler.duration`,
`snodra.outbox.pending`, `snodra.outbox.oldest.age`), the three processor ones
(`snodra.processor.state`, `snodra.processor.lag`, `snodra.dead.letters`) and, since 0.4.0, the nine saga, deadline and
idempotent-call instruments, with the same names and attributes as the level-4 libraries; their gauges appear only after the app's
first saga sample.

Where two libraries export the same signal they use the same instrument name. Every library exports the hub-client
instruments (`snodra.hub.client.*`); the five libraries that implement level 2 or above (Kotlin, Rust, Go, Python
and TypeScript) also export the outbox and consumed-event instruments, the processor and dead-letter ones, and the
saga and deadline ones (TypeScript since 0.4.0), so a dashboard built on those is populated by a service on any of
them.

## Signal names

| Prefix | Owner |
|---|---|
| `snodra_server_*` | the server |
| `snodra_*` | the client library: hub client (every library); outbox and events (every library that implements level 2 or above: Kotlin, Rust, Go, Python, TypeScript); processors and dead letters (every library that implements level 3 or above: Kotlin, Rust, Go, Python, TypeScript); sagas (every level-4 library: Kotlin, Rust, Go, Python, TypeScript) |
| `snodra_event_browser_*` | the event browser service |

Dots in instrument names become underscores in Prometheus, and counters gain `_total`. Gauges from a
stopped instance need `last_over_time(...)`; the shipped dashboards do that.

## Dashboards

Set `SNODRA_SERVER_GRAFANA_URL` and the dashboard links to Grafana. The server's own dashboard stays
the live view; Grafana keeps history and the cross-service views. The queries and the full metric
reference are in [Observability](/docs/server/observability/), and the signals worth alerting on are
in [Monitoring](/docs/operations/monitoring/).
