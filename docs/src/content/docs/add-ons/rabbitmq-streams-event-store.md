---
title: "RabbitMQ Streams event store"
---

The event store on **RabbitMQ 3.13 or later with the stream plugin**. Use it when RabbitMQ is already
the broker you operate and you want events in partitioned streams without adding Kafka.

## Artifact

| Library | Coordinate |
|---|---|
| Kotlin | `com.damoreira.snodra:snodra-messaging-rabbitmq:0.13.+` |
| Rust | `snodra-messaging-rabbitmq = "0.17"` |
| Go | `github.com/snodra/snodra-messaging-go/rabbitmq` (`go get github.com/snodra/snodra-messaging-go/rabbitmq@v0.24.0`) |
| Python | `snodra-messaging-rabbitmq` (`pip install snodra-messaging-rabbitmq~=0.22.1`) |
| TypeScript | `snodra-messaging-rabbitmq@0.4.0` (`npm install snodra-messaging-rabbitmq@0.4.0`) |

The Kotlin module pins the RabbitMQ Stream Java client version; a Spring Boot service that manages
that dependency must set `rabbit-stream-client.version` to the version the add-on needs, or the
startup fails naming it. The Go module is one add-on module, passed to `snodra.New` with
`WithEventStore` ([Go events](/docs/messaging/go/api/#events)). It speaks the stream protocol's
low-level commands itself so that it can set the `snodra-member` property on every consumer, and
uses the official Go client for AMQP 1.0 encoding. The Python package is `snodra-messaging-rabbitmq`,
passed to `snodra.App` with `event_store=` ([Python events](/docs/messaging/python/api/#events)). It speaks
the stream protocol's low-level commands itself so that it can set the `snodra-member` property on every
consumer, and handles AMQP 1.0 encoding. The TypeScript package is `snodra-messaging-rabbitmq@0.4.0` on npm,
passed to `new App(settings, { eventStore: rabbitmq(config) })`
([TypeScript events](/docs/messaging/typescript/api/#events)); it patches its stream client to set the
`snodra-member` property, to write an empty string (a headers value and an empty key included) as an AMQP string
rather than null, and to read what the other add-ons write.

## Create the streams first

The library never creates them. The source is a super stream, and the dead-letter stream is a plain
stream:

```sh
rabbitmq-streams add_super_stream snodra.events --partitions 6
rabbitmqadmin declare queue --name snodra.events.dlt --type stream --durable true
```

A missing super stream fails publishes (the relay retries) and subscriptions (they retry after a
backoff), naming the command above.

## Configuration

Kotlin reads the shared variables ([Configuration](/docs/library-authors/configuration/#rabbitmq-streams-add-on)), as the
Rust crate does; the property under `snodra.messaging.rabbitmq.` is Kotlin's own form of each:

| Variable | Kotlin property | Default | Meaning |
|---|---|---|---|
| `SNODRA_RABBITMQ_HOSTS` | `hosts` | `rabbitmq` | Nodes to try first, `host` or `host:port`, comma-separated |
| `SNODRA_RABBITMQ_PORT` | `port` | `5552` (`5551` with TLS) | Port of a host given without one |
| `SNODRA_RABBITMQ_VIRTUAL_HOST` | `virtual-host` | `/` | Virtual host |
| `SNODRA_RABBITMQ_USERNAME` | `username` | `guest` | User |
| `SNODRA_RABBITMQ_PASSWORD` / `_PASSWORD_FILE` | `password` / `password-file` | `guest` | Password, or a file holding it; the file wins and is never logged |
| `SNODRA_RABBITMQ_TLS` | `tls` | `false` | TLS to every node, with host name verification |
| `SNODRA_RABBITMQ_TLS_CA_FILE` | `tls-ca-file` | none | PEM CA certificates; required with TLS |
| `SNODRA_RABBITMQ_LOAD_BALANCER` | `load-balancer` | `false` | The hosts are a load balancer; keep trying until the needed node answers |
| `SNODRA_RABBITMQ_OFFSET_STORE_MESSAGES` | `offset-store-messages` | `10000` | Store a position every so many acknowledgements |
| `SNODRA_RABBITMQ_OFFSET_STORE_INTERVAL_MS` | `offset-store-interval` | `5s` | Or this often, whichever comes first |
| `SNODRA_RABBITMQ_CONFIRM_TIMEOUT_MS` | `confirm-timeout` | `30s` | The longest a publish waits for the broker's confirm |
| `SNODRA_RABBITMQ_REQUEST_TIMEOUT_MS` | `request-timeout` | `10s` | The longest one request on a stream connection waits |
| `SNODRA_RABBITMQ_STATUS_REFRESH_MS` | `status-refresh` | `5s` | How often a subscription reads the end of each active partition |
| `SNODRA_RABBITMQ_MANAGEMENT_URL` | `management.url` | none | The management API; declares `replay` and shows live subscriptions |
| `SNODRA_RABBITMQ_MANAGEMENT_USERNAME` / `_PASSWORD` / `_PASSWORD_FILE` / `_CA_FILE` | `management.username` / `password` / `password-file` / `ca-file` | the stream user's | The management API's own login and CA |
| `SNODRA_RABBITMQ_MANAGEMENT_TIMEOUT_MS` | `management.timeout` | `5s` | The longest one management API request waits |

The Rust crate also reads `SNODRA_RABBITMQ_KNOWN_SUBSCRIPTIONS`: subscription names the browser's lag view always
lists, even without the management API.

Select it with `snodra.messaging.event-store=rabbitmq-streams` when Kafka is on the classpath too.
The source and dead-letter source are core settings.

Go, through `rabbitmq.FromEnv` and `rabbitmq.Config`:

| Setting | Default | Meaning |
|---|---|---|
| `SNODRA_RABBITMQ_HOSTS` | `rabbitmq` | Nodes to try first, `host` or `host:port`, comma-separated |
| `SNODRA_RABBITMQ_PORT` | `5552` (`5551` with TLS) | Port of a host given without one |
| `SNODRA_RABBITMQ_VIRTUAL_HOST` | `/` | Virtual host; empty reads as `/` |
| `SNODRA_RABBITMQ_USERNAME` / `SNODRA_RABBITMQ_PASSWORD` | `guest` | User and password; the password is never logged |
| `SNODRA_RABBITMQ_PASSWORD_FILE` | none | A file holding the password, read once by `New`; the file wins |
| `SNODRA_RABBITMQ_TLS` | `false` | TLS to every node, TLS 1.2 or later, verified against the CA file; TLS without a CA is refused |
| `SNODRA_RABBITMQ_TLS_CA_FILE` | none | PEM CA certificates the nodes are verified against (`Config.TLSCAFile`, or `Config.TLS.RootCAs` in code, not both); not read without TLS |
| `SNODRA_RABBITMQ_LOAD_BALANCER` | `false` | The hosts are a load balancer; connect through them until the needed node answers (at most 32 connections) |
| `SNODRA_RABBITMQ_MANAGEMENT_URL` | none | The management API's root (`http://rabbitmq:15672`, no credentials in it); declares `replay` |
| `SNODRA_RABBITMQ_MANAGEMENT_USERNAME` / `_PASSWORD` / `_PASSWORD_FILE` / `_CA_FILE` | the stream user's | The management API's own login, a file holding its password (which wins), and its CA; read only with the URL |
| `SNODRA_RABBITMQ_MANAGEMENT_TIMEOUT_MS` / `Config.ManagementTimeout` | 5s | The longest one management API request waits |
| `SNODRA_RABBITMQ_CONFIRM_TIMEOUT_MS` | 30000 | The longest a publish waits for the broker's confirm (`Config.ConfirmTimeout`); at least 1 |
| `SNODRA_RABBITMQ_REQUEST_TIMEOUT_MS` / `Config.RequestTimeout` | 10s | The longest one stream request waits |
| `SNODRA_RABBITMQ_STATUS_REFRESH_MS` / `Config.StatusRefresh` | 5s | How often a subscription reads the end of each active partition, which its lag is counted against, once every end is known |
| `SNODRA_RABBITMQ_OFFSET_STORE_MESSAGES` / `SNODRA_RABBITMQ_OFFSET_STORE_INTERVAL_MS` | 10 000 / 5000 | Store a position after so many acknowledgements, or this often, whichever comes first |

`rabbitmq.New` does not connect; `rabbitmq.Open` asks the configured management API once whether its
metrics collection is on, and drops `replay` when it is not. Without the management API, a reset is
`UNSUPPORTED`. The full Go settings are in
[Go configuration](/docs/messaging/go/configuration/#rabbitmq-streams-rabbitmqfromenv).

Python, through `RabbitMQConfig.from_env` and `RabbitMQConfig`:

| Setting | Default | Meaning |
|---|---|---|
| `SNODRA_RABBITMQ_HOSTS` | `rabbitmq` | Nodes to try first, `host` or `host:port`, comma-separated |
| `SNODRA_RABBITMQ_PORT` | `0` (`5552`, or `5551` with TLS) | Port of a host given without one |
| `SNODRA_RABBITMQ_VIRTUAL_HOST` | `/` | Virtual host; empty reads as `/` |
| `SNODRA_RABBITMQ_USERNAME` / `SNODRA_RABBITMQ_PASSWORD` | `guest` | User and password; the password is never logged, and a printed `RabbitMQConfig` hides it |
| `SNODRA_RABBITMQ_PASSWORD_FILE` | none | A file holding the password (`password_file`), read once when `RabbitMQEventStore` is built; the file wins |
| `SNODRA_RABBITMQ_TLS` | `false` | TLS to every node, TLS 1.2 or later, verified against the CA file; TLS without a CA is refused |
| `SNODRA_RABBITMQ_TLS_CA_FILE` | none | PEM CA certificates the nodes are verified against (`tls_ca_file`); not read without TLS |
| `SNODRA_RABBITMQ_LOAD_BALANCER` | `false` | The hosts are a load balancer; connect through them until the needed node answers (at most 32 connections) |
| `SNODRA_RABBITMQ_MANAGEMENT_URL` | none | The management API's root (`http://rabbitmq:15672`); a URL carrying credentials is refused without being echoed; declares `replay` |
| `SNODRA_RABBITMQ_MANAGEMENT_USERNAME` / `_PASSWORD` / `_PASSWORD_FILE` / `_CA_FILE` | the stream user's | The management API's own login, a file holding its password (which wins), and its CA; read only with the URL |
| `SNODRA_RABBITMQ_MANAGEMENT_TIMEOUT_MS` | 5000 | The longest one management API request waits (`management_timeout`) |
| `SNODRA_RABBITMQ_CONFIRM_TIMEOUT_MS` | 30000 | The longest a publish waits for the broker's confirm (`confirm_timeout`); at least 1 ms |
| `SNODRA_RABBITMQ_REQUEST_TIMEOUT_MS` | 10000 | The longest one stream request waits (`request_timeout`) |
| `SNODRA_RABBITMQ_STATUS_REFRESH_MS` | 5000 | How often a subscription reads the end of each active partition (`status_refresh`) |
| `SNODRA_RABBITMQ_OFFSET_STORE_MESSAGES` / `SNODRA_RABBITMQ_OFFSET_STORE_INTERVAL_MS` | 10 000 / 5000 | Store a position after so many acknowledgements, or this often, whichever comes first |

Every duration also takes its unit form (`SNODRA_RABBITMQ_STATUS_REFRESH=5s`), never both; a boolean takes
`true`/`false`, `on`/`off`, `yes`/`no` or `1`/`0` in any case, and a blank variable is unset. A value a
`RabbitMQConfig` constructor or `RabbitMQConfig.from_env` refuses raises `snodra.ConfigurationError`, naming its
variable. `frame_max` and `heartbeat` are code options.

`RabbitMQEventStore` does not connect on creation; `open()` (called by `App.start`) queries the configured management
API once whether its metrics collection is on, and drops `replay` (with a warning) when `disable_stats` or
`disable_metrics_collector` is true; a failing overview fails the open. Without the management API, a reset is
unsupported. The add-on asks a stream's statistics first (`StreamStats`, hand-encoded because the pinned client lacks
the command): no first chunk is empty with no read, and a stream of offset-tracking chunks only is remembered while its
statistics stay unchanged. The package is `snodra-messaging-rabbitmq`; the full Python settings are in
[Python configuration](/docs/messaging/python/configuration/#rabbitmq-streams-rabbitmqconfigfrom_env).

TypeScript, through `rabbitmqConfigFromEnv()` and `rabbitmq()`:

| Setting | Default | Meaning |
|---|---|---|
| `hosts` | `rabbitmq` (`SNODRA_RABBITMQ_HOSTS`) | The nodes as `host` or `host:port`, comma separated, tried in order |
| `port` | `5552`, `5551` with TLS (`SNODRA_RABBITMQ_PORT`) | The port of a host given without one |
| `virtualHost` | `/` (`SNODRA_RABBITMQ_VIRTUAL_HOST`) | The virtual host |
| `username` / `password` | `guest` (`SNODRA_RABBITMQ_USERNAME`, `SNODRA_RABBITMQ_PASSWORD`) | The user and its password; never logged |
| `passwordFile` | none (`SNODRA_RABBITMQ_PASSWORD_FILE`) | A file holding the password, read once; it wins |
| `tls` | `false` (`SNODRA_RABBITMQ_TLS`) | TLS to every node, verified against the CA file |
| `tlsCaFile` | none (`SNODRA_RABBITMQ_TLS_CA_FILE`) | PEM CA certificates; required with TLS, read and checked when the store is built |
| `loadBalancer` | `false` (`SNODRA_RABBITMQ_LOAD_BALANCER`) | The hosts are a load balancer |
| `offsetStoreMessages` / `offsetStoreInterval` | 10 000 / 5 000 (`SNODRA_RABBITMQ_OFFSET_STORE_MESSAGES`, `SNODRA_RABBITMQ_OFFSET_STORE_INTERVAL_MS`, unit form `_OFFSET_STORE_INTERVAL`) | Store a position after so many acknowledgements, or this often |
| `confirmTimeout` | 30 000 (`SNODRA_RABBITMQ_CONFIRM_TIMEOUT_MS`, unit form `_CONFIRM_TIMEOUT`) | The longest a publish waits for the broker's confirm |
| `managementUrl` | none (`SNODRA_RABBITMQ_MANAGEMENT_URL`) | The management API's root without credentials; accepted but unread while the client cannot obtain what a reset needs |
| `managementUsername` / `managementPassword` / `managementPasswordFile` / `managementCaFile` | the stream user's (`SNODRA_RABBITMQ_MANAGEMENT_USERNAME`, `SNODRA_RABBITMQ_MANAGEMENT_PASSWORD`, `SNODRA_RABBITMQ_MANAGEMENT_PASSWORD_FILE`, `SNODRA_RABBITMQ_MANAGEMENT_CA_FILE`) | The management API's own login and CA |
| `managementTimeout`, `requestTimeout`, `statusRefresh` | 5 000, 10 000, 5 000 (`SNODRA_RABBITMQ_MANAGEMENT_TIMEOUT_MS`, `SNODRA_RABBITMQ_REQUEST_TIMEOUT_MS`, `SNODRA_RABBITMQ_STATUS_REFRESH_MS`; each with its unit form) | The bounds of one management call, one node request, one offset refresh |
| `frameMax`, `heartbeat` | 1 048 576, 30 | The client's frame limit and heartbeat |

`rabbitmq()` refuses an empty host list, a port outside 1 to 65535, TLS without a CA file, a CA file or a password
file that cannot be read, a non-positive bound, a negative heartbeat and a management URL with credentials, all when
the store is built. `rabbitmqConfigFromEnv()` reads the shared rules: a blank variable is unset, a boolean accepts
`on`/`off`/`yes`/`no`/`1`/`0` in any case, and a duration takes its `_MS` form or its unit form, never both; a bad
value is refused naming the variable and its value. The store connects on its first call and never creates a stream; its client is pure JavaScript on Node 24 and 26, and its tests
run against RabbitMQ 4.4.0 with the stream, stream-management and management plugins, over a six-partition super
stream, and run the event-store kit at level 2 (all nine checks) and at level 3 (the nine base checks plus the three capability checks its declarations pick). The
full TypeScript settings are in [TypeScript configuration](/docs/messaging/typescript/configuration/).

## Guarantees

- **Ordering per key.** Events go to a partition by key; a processor sees a key in publish order.
  The partition is the stream clients' hash routing: murmur3 x86_32 of the routing key's UTF-8
  bytes (the event's key, else its id), seed 104729, unsigned, modulo the partitions in the
  broker's order. A Kotlin, Rust, Go, Python or TypeScript publisher of one key therefore writes to one partition.
- **Single active consumer.** A processor `<service>.<processor>` is a single active consumer on every
  partition, so the broker spreads partitions over instances. The Go, Python and TypeScript consumers add the
  `snodra-member` property (a random id per instance), as the wire rules require.
- **At-least-once.** Positions are stored periodically (10 000 events or 5 seconds); after a crash up
  to that much is delivered again, and markers skip it.
- **Positions.** A position is a stream offset written in decimal, from 0 to 2^63−1, with no sign and no leading zero:
  the Kotlin and Go stores refuse a larger
  one (an ack, a redelivery, a reset target, a compare) as *invalid*, and so a redelivery ahead of the next position and
  an acknowledgement or a redelivery at or past a partition's head ([the operations](/docs/library-authors/event-store-add-ons/#the-operations)).
- **Dead letters.** `browse`, `lag` and `native-dead-letter` are always available in every official store (the
  Kotlin, Go, Python and TypeScript libraries have no event browser interface, but another program can read the
  streams). The TypeScript add-on declares **`browse`**, **`lag`** and **`native-dead-letter`**, and uses the
  destination in the `event-store` mode.
- **Event browser.** The official `snodra-event-browser` is Rust-based and reads a `rabbitmq-streams`
  store from 0.4.0: set `SNODRA_EVENT_STORE=rabbitmq-streams` and the add-on's `SNODRA_RABBITMQ_*` settings.
  Its lag view lists the subscriptions the management API shows reading and those named in
  `SNODRA_RABBITMQ_KNOWN_SUBSCRIPTIONS`.
- **Replay only with the management API.** Without `management.url`, a reset is answered
  `UNSUPPORTED`. The Go and Python add-ons declare `replay` only when the management API is configured and its
  metrics collection is on. The TypeScript add-on declares no `replay` at any level: its pinned client cannot obtain a
  chunk's timestamp or a stream's first record, which a reset needs, so `admin()` throws
  `EventStoreUnsupportedError('replay')` and the management URL is accepted but never read (listed on the
  [differences page](/docs/messaging/differences/)).
- **No producer deduplication.** A republished event is a duplicate, which markers suppress.

Limits worth knowing: an event over the 1 MiB frame is refused; publishing is one confirm round trip
per event (about 1 700 events/s against a local broker, consuming about 6 700/s); losing a broker
node stalls the partitions it led until the broker's consumer-disconnect timeout passes.

## Capabilities

| Capability | Kotlin | Rust | Go | Python | TypeScript |
|---|---|---|---|---|---|
| `replay` | with the management API, once the store found its metrics collection on (`disable_stats` and `disable_metrics_collector` both off) | with the management API | with `SNODRA_RABBITMQ_MANAGEMENT_URL`, once `Open` found its metrics collection on (`disable_stats` and `disable_metrics_collector` both off) | with `SNODRA_RABBITMQ_MANAGEMENT_URL`, once `open` found its metrics collection on | no: the client cannot obtain a chunk's timestamp or a stream's first record, which a reset needs |
| `lag` | yes | yes | yes | yes | yes |
| `native-dead-letter` | yes | yes | yes | yes | yes: the destination, used in the `event-store` mode |
| `browse` | yes | yes | yes: an event browser (another program) can read it | yes: an event browser (another program) can read it | yes: an event browser (another program) can read it |

The TypeScript add-on runs the event-store kit at level 3 and passes the nine base checks plus the three capability
checks its declarations pick (`admin_without_replay_is_unsupported`, `lag_counts_unacked` and
`dead_letter_source_receives`; `browse` skips `no_browser_without_capability`), twelve in all: its `admin()` throws at
level 3 as at level 2, because the client cannot read the chunk timestamp and first record a reset needs. Two limits
of that client stay: a delivery's time is the event's `timestamp` header, not the chunk's, and the consumer's
connection may be a replica.

## Read next

- The shared layout and full rules: [the messaging model](/docs/messaging/).
- The other event store: [Kafka](/docs/add-ons/kafka-event-store/).
- Processor control and replay: [Processor control](/docs/server/processor-control/).
- Delivery semantics: [Consistency](/docs/concepts/consistency/).
- The Go settings and API: [Go configuration](/docs/messaging/go/configuration/#rabbitmq-streams-rabbitmqfromenv)
  and [Go events](/docs/messaging/go/api/#events).
- The Python settings and API: [Python configuration](/docs/messaging/python/configuration/#rabbitmq-streams-rabbitmqconfigfrom_env)
  and [Python events](/docs/messaging/python/api/#events).
- The TypeScript add-on's settings and API: [TypeScript configuration](/docs/messaging/typescript/configuration/) and
  [TypeScript events](/docs/messaging/typescript/api/#events).
- The add-on contract: [Event-store add-ons](/docs/library-authors/event-store-add-ons/).
