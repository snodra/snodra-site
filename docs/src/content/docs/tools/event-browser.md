---
title: "Event browser"
---

The event browser searches events, shows one record, tails new ones and lists subscription lag
without a Kafka or RabbitMQ client. It is what the dashboard's **Events** page and the `/api/v1/events*` routes
answer.

## Running it

The server reads no event store. The event browser is a service of its own, `snodra-event-browser`:
it connects to the server like any service, registers the reserved `snodra.events.Search`, `Get`, `Sources`, `Lag`
and `Tail` query types and answers them from the event store it reads. The server's routes, the payload rules and
what the server does with each answer are on [the server's event browser page](/docs/server/event-browser/). Without a
connected browser the server's events routes answer 404 `event browser not installed` and the
dashboard hides the Events page. With several servers, the browser connects to each one like any
service (`SNODRA_SERVER_ADDRESS` takes a list).

```yaml
services:
  snodra-event-browser:
    image: snodra/snodra-event-browser:0.5.0
    environment:
      SNODRA_SERVER_ADDRESS: static://snodra-server:7000
      SNODRA_KAFKA_BOOTSTRAP_SERVERS: kafka:19092
      SNODRA_EVENT_BROWSER_SOURCES: snodra.events
      SNODRA_OTLP_ENDPOINT: http://otel-lgtm:4317
    stop_grace_period: 30s
    depends_on:
      snodra-server:
        condition: service_healthy
```

From 0.3.4 the browser declares the contracts of its query types, so it registers on a hub with the
[schema catalogue](/docs/server/catalog/) on, which is the default. Version 0.3.3 and earlier declare none and need the
hub's `SNODRA_SERVER_CATALOG=off`.

From 0.4.0 it also reads `rabbitmq-streams` beside `kafka` (the default), chosen by `SNODRA_EVENT_STORE`:
a source is a Kafka topic or a RabbitMQ Streams super stream.

From 0.5.0 it builds on `snodra-messaging` 0.17 and reads the shared environment variables: the hub connection,
token (`SNODRA_SERVER_TOKEN`, `SNODRA_SERVER_TOKEN_FILE`), TLS (`SNODRA_SERVER_TLS_ENABLED`,
`SNODRA_SERVER_TLS_CA_FILE`, `SNODRA_SERVER_TLS_CLIENT_CERT_FILE`, `SNODRA_SERVER_TLS_CLIENT_KEY_FILE`,
`SNODRA_SERVER_TLS_SERVER_NAME`), OAuth2 (`SNODRA_SERVER_OAUTH2_*`), Kafka (`SNODRA_KAFKA_BOOTSTRAP_SERVERS`,
default `broker:19092`, and the shared security subset) and the RabbitMQ Streams add-on's variables. The old
variable names are refused at startup, naming their replacements ([Configuration](/docs/library-authors/configuration/)).

## What it shows

| View | Question |
|---|---|
| Search | Which events match a type, key, source, time range, correlation id or payload text? |
| Record | What exactly does this source/segment/position (a topic/partition/offset, or a super stream/partition stream/offset) contain, headers and payload? |
| Sources | Which sources and segments does the event store hold, and where does each start and end? |
| Tail | What is arriving now? |
| Lag | How far behind is each subscription (on Kafka a consumer group; on RabbitMQ Streams a single active consumer subscription) on this source? |
| Lag metric | `snodra_event_browser_subscription_lag{subscription, source}` |

Search reads every segment backwards within a scan budget and a time budget; a page carries a cursor,
so no record is skipped or repeated between pages. Records written after the first page do not appear
in later pages.

## Settings

The browser's own settings; the server's side of the event browser is two settings,
`SNODRA_SERVER_EVENT_BROWSER_PAYLOADS` and `SNODRA_SERVER_EVENT_MAX_TAILS` (see
[the server's event browser page](/docs/server/event-browser/)). The hub connection, its credentials and its TLS
are the core library's shared variables ([Configuration](/docs/library-authors/configuration/#core)):
`SNODRA_SERVER_ADDRESS`, `SNODRA_SERVER_TOKEN` / `SNODRA_SERVER_TOKEN_FILE`, `SNODRA_SERVER_TLS_ENABLED` with
`SNODRA_SERVER_TLS_CA_FILE`, `SNODRA_SERVER_TLS_SERVER_NAME`, `SNODRA_SERVER_TLS_CLIENT_CERT_FILE` and
`SNODRA_SERVER_TLS_CLIENT_KEY_FILE`, and `SNODRA_SERVER_OAUTH2_*` (`_TOKEN_URI`, `_CLIENT_ID`, `_CLIENT_SECRET`,
`_CLIENT_SECRET_FILE`, `_SCOPE`, `_CA_FILE`). The old hub names (`SNODRA_SERVER_TLS`, `SNODRA_SERVER_TLS_CA`,
`SNODRA_MAX_CONCURRENT_HANDLERS`, ...) are refused at startup, naming their replacements.

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_EVENT_STORE` | `kafka` | The store to read: `kafka` (the default) or `rabbitmq-streams` (a super stream per source); any other value stops the browser at startup |
| `SNODRA_EVENT_BROWSER_SOURCES` | `snodra.events` | Comma-separated sources; the first is the default |
| `SNODRA_EVENT_BROWSER_MAX_SCANNED` | `50000` | Records one search reads at most |
| `SNODRA_EVENT_BROWSER_MAX_RESULTS` | `100` | Results one page returns at most |
| `SNODRA_EVENT_BROWSER_TIMEOUT_MS` | `10000` | Time budget of one call |
| `SNODRA_EVENT_BROWSER_MAX_SEARCHES` | `4` | Searches and listings at once |
| `SNODRA_EVENT_BROWSER_MAX_TAILS` | `4` | Tails open at once |
| `SNODRA_EVENT_BROWSER_TAIL_DURATION_MS` | `900000` | A tail's longest duration |
| `SNODRA_EVENT_BROWSER_MAX_PAYLOAD_BYTES` | `262144` | Payload bytes one record carries |
| `SNODRA_EVENT_BROWSER_TAIL_BUFFER` | `256` | Events a tail holds for a reader that is behind; one more ends the tail (`slowReader`); at most 65536 |
| `SNODRA_EVENT_BROWSER_LAG_INTERVAL_MS` | `30000` | Period of the lag metric (exported only with `SNODRA_OTLP_ENDPOINT`); `0` turns it off, otherwise at least 1000 |
| `SNODRA_EVENT_BROWSER_HEALTH_LISTEN` | `0.0.0.0:7010` | Where the gRPC health service listens (`snodra-event-browser --health-check` probes it); `off` turns it off |
| `SNODRA_SERVICE_NAME` | `snodra-event-browser` | The service name it registers as |
| `SNODRA_KAFKA_BOOTSTRAP_SERVERS` | `broker:19092` | The brokers; the old `SNODRA_KAFKA_BOOTSTRAP` is refused, naming this variable |
| `SNODRA_KAFKA_PROPERTY_<NAME>` | none | One librdkafka property for every client, the name in capitals with `_` for `.` and `__` for `_` (`SNODRA_KAFKA_PROPERTY_SECURITY_PROTOCOL=SASL_PLAINTEXT` with `SNODRA_KAFKA_PROPERTY_SASL_MECHANISM=PLAIN`, the only SASL provider this build has; the default GSSAPI fails); the properties the add-on fixes itself (`group.id`, ...) are refused, and this browser's build has no Kafka TLS (`SSL` and `SASL_SSL` are refused) |
| `SNODRA_RABBITMQ_*` | the add-on's defaults | The RabbitMQ Streams add-on's settings, read with `SNODRA_EVENT_STORE=rabbitmq-streams`: `_HOSTS` (`rabbitmq`), `_PORT` (`5552`; `5551` with TLS), `_VIRTUAL_HOST` (`/`), `_USERNAME`/`_PASSWORD` (`_PASSWORD_FILE`; `guest`/`guest`), `_TLS` with the required `_TLS_CA_FILE`, `_LOAD_BALANCER`, `_MANAGEMENT_URL` with its credentials (needed to list live readers), and `_KNOWN_SUBSCRIPTIONS`. The lag view lists the subscriptions the management API shows reading and those named in `_KNOWN_SUBSCRIPTIONS`; without either it lists none. See [the add-on's settings](/docs/add-ons/rabbitmq-streams-event-store/#configuration). |

Under access control, the ACL entry needs the event-browser right, for example
`event-browser = true` on the service's `[[service]]` table. Without it the browser cannot register
the `snodra.events.*` types.

## Security

The server decides who sees payloads, not the browser: a record detail serves a payload only when
`SNODRA_SERVER_EVENT_BROWSER_PAYLOADS=true` and the request presents the dashboard or write token, and
every payload view writes an audit line. Payload search (`q`) is refused otherwise
([Payloads](/docs/server/event-browser/#payloads)). Treat the tokens as read access to your event data.

## Read next

- Routes and payload rules: [Event browser (server)](/docs/server/event-browser/).
- The dashboard around it: [Dashboard](/docs/server/dashboard/).
- Processor lag and control: [Event processors](/docs/server/event-processors/) and
  [Processor control](/docs/server/processor-control/).
