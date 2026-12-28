---
title: "Kafka event store"
---

The event store on Apache Kafka. Use it when Kafka is already your event backbone: it gives ordered,
partitioned events with replay, lag and a native dead-letter topic, and it is the layout the Kotlin,
Rust, Go, Python and TypeScript libraries share. Every library's add-on is tested against Apache Kafka 4.4.0 and
Redpanda v26.3.2; what it needs from another broker is on [Kafka-compatible brokers](/docs/add-ons/kafka-compatible-brokers/).

## Artifact

| Library | Coordinate |
|---|---|
| Kotlin | `com.damoreira.snodra:snodra-messaging-kafka:0.15.+` |
| Rust | `snodra-messaging-kafka = "0.18"` |
| Go | `github.com/snodra/snodra-messaging-go/kafka` (`go get github.com/snodra/snodra-messaging-go/kafka@v0.25.2`) |
| Python | `snodra-messaging-kafka` (`pip install snodra-messaging-kafka~=0.23.2`) |
| TypeScript | `snodra-messaging-kafka@0.6.1` (`npm install snodra-messaging-kafka@0.6.1`) |

The Kotlin module depends on the core starter; the Rust crate is passed to the builder with
`.event_store(...)`. The Go module is one add-on module, passed to `snodra.New` with `WithEventStore`
([Go events](/docs/messaging/go/api/#events)). The Python package is `snodra-messaging-kafka`, passed
to `snodra.App` with `event_store=` ([Python events](/docs/messaging/python/api/#events)). The TypeScript
package is `snodra-messaging-kafka@0.6.1` on npm, passed to `new App(settings, { eventStore: kafka(config) })`
([TypeScript events](/docs/messaging/typescript/api/#events)).

## Configuration

Kotlin reads the shared variables ([Configuration](/docs/library-authors/configuration/#kafka-add-on)); the property
under `snodra.messaging.kafka.` is Kotlin's own form of each:

| Variable | Kotlin property | Default | Meaning |
|---|---|---|---|
| `SNODRA_KAFKA_BOOTSTRAP_SERVERS` | `bootstrap-servers` | `broker:19092` | Kafka bootstrap servers |
| `SNODRA_KAFKA_SECURITY_PROTOCOL` | `security-protocol` | the client's | `PLAINTEXT`, `SSL`, `SASL_PLAINTEXT` or `SASL_SSL` |
| `SNODRA_KAFKA_SASL_MECHANISM` | `sasl.mechanism` | the client's | `PLAIN`, `SCRAM-SHA-256` or `SCRAM-SHA-512` |
| `SNODRA_KAFKA_SASL_USERNAME` / `_PASSWORD` / `_PASSWORD_FILE` | `sasl.username` / `password` / `password-file` | none | The client's `sasl.jaas.config`; the file wins; never logged |
| `SNODRA_KAFKA_TLS_CA_FILE` | `tls.ca-file` | the client's | PEM CA certificates of the brokers |
| `SNODRA_KAFKA_TLS_CLIENT_CERT_FILE` / `_KEY_FILE` | `tls.client-cert-file` / `client-key-file` | none | PEM client certificate and key, both or neither |
| `SNODRA_KAFKA_ADMIN_TIMEOUT_MS` | `admin-timeout` | `10s` | The most one admin call, commit or offset read waits |
| `SNODRA_KAFKA_STATUS_REFRESH_MS` | `status-refresh` | `1s` | How often a subscription refreshes the end offsets it counts lag against |
| `SNODRA_KAFKA_MAX_POLL_RECORDS` | `max-poll-records` | `100` | Records one subscription poll takes at most |
| — | `client-properties` | none | Any other Java client property, for example `client-properties[client.id]=orders`; never logged. One a security variable covers, set here too, fails the startup naming both |

Choose the store with `snodra.messaging.event-store=kafka` when another event store is on the
classpath too, or pass it to `snodra.New` with `WithEventStore` in Go. The source topic and the
dead-letter mode are core settings; see [the messaging model](/docs/messaging/).

Rust: `KafkaConfig::from_env()` (a `Result`) reads the shared variables of the table above and maps each to its
librdkafka key: `bootstrap.servers`, `security.protocol`, `sasl.mechanism`, `sasl.username` / `sasl.password`,
`ssl.ca.location`, `ssl.certificate.location` / `ssl.key.location`. `SNODRA_KAFKA_MAX_POLL_RECORDS` sets
`queued.min.messages` (librdkafka has no max-poll-records: it bounds the records fetched ahead per partition). A duration
also takes its unit form (`SNODRA_KAFKA_ADMIN_TIMEOUT=10s`). On top:

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_KAFKA_PROPERTY_<NAME>` | none | One librdkafka property for every client; `_` for `.` and `__` for `_`. One that a shared variable also sets fails the startup naming both, even when they agree |

`SNODRA_KAFKA_BOOTSTRAP` is refused, naming `SNODRA_KAFKA_BOOTSTRAP_SERVERS`.

TLS needs the crate's `ssl` feature. Without it, a configuration that asks for TLS is refused when
the store or browser opens.

Go, from the environment and `kafka.Config`:

| Setting | Default | Meaning |
|---|---|---|
| `SNODRA_KAFKA_BOOTSTRAP_SERVERS` / `Config.BootstrapServers` | `broker:19092` | The bootstrap servers, `host:port` entries separated by commas |
| `SNODRA_KAFKA_SECURITY_PROTOCOL`, `SNODRA_KAFKA_SASL_*`, `SNODRA_KAFKA_TLS_*` / `Config.SecurityProtocol`, `SASLMechanism`, `SASLUsername`, `SASLPassword`, `SASLPasswordFile`, `TLSCAFile`, `TLSClientCertFile`, `TLSClientKeyFile` | none (franz-go's) | The shared security subset, mapped onto franz-go's `kgo.DialTLSConfig` and `kgo.SASL` (plain, scram) |
| `SNODRA_KAFKA_MAX_POLL_RECORDS` / `Config.MaxPollRecords` | 100 | The most records one poll hands a subscription |
| `SNODRA_KAFKA_STATUS_REFRESH_MS` / `Config.StatusRefresh` | 1s | How often a subscription refreshes the end offsets and the committed offsets it counts lag from |
| `SNODRA_KAFKA_ADMIN_TIMEOUT_MS` / `Config.AdminTimeout` | 10s | The most one admin call, commit or offset read waits |
| `Config.Options` | none | The pass-through: extra franz-go options for every client (a logger, a client id, timeouts). The store sets the group, topic, reset offset, group protocol, partitioner and commit behavior itself |

`kafka.FromEnv()` reads the shared variables (the durations also in their unit form, never both) and refuses the old
`SNODRA_KAFKA_BOOTSTRAP`, naming `SNODRA_KAFKA_BOOTSTRAP_SERVERS`. There are no librdkafka properties in the Go module:
any other connection setting is a franz-go option in `Config.Options`. A `kgo.Opt` cannot be read back, so `New`
builds a client from the options alone (it connects to nothing) and asks it: a subset setting and the option for the
same client setting, both set, fail `New` naming both, even when they agree. The TLS dial (the protocol, the CA or the
client pair) clashes with `kgo.DialTLSConfig`, `kgo.DialTLS` or `kgo.Dialer`; SASL (the mechanism, the user or a
password, and a protocol without SASL) with `kgo.SASL`. The module is
`github.com/snodra/snodra-messaging-go/kafka`; the full Go settings are in
[Go configuration](/docs/messaging/go/configuration/#kafka-kafkafromenv).

Python, from the environment and `KafkaConfig`:

| Setting | Default | Meaning |
|---|---|---|
| `SNODRA_KAFKA_BOOTSTRAP_SERVERS` / `KafkaConfig.bootstrap_servers` | `broker:19092` | The bootstrap servers, `host:port` entries separated by commas |
| `SNODRA_KAFKA_SECURITY_PROTOCOL`, `SNODRA_KAFKA_SASL_*`, `SNODRA_KAFKA_TLS_*` / `KafkaConfig.security_protocol`, `sasl_mechanism`, `sasl_username`, `sasl_password`, `sasl_password_file`, `tls_ca_file`, `tls_client_cert_file`, `tls_client_key_file` | none (aiokafka's) | The shared security subset, mapped onto aiokafka's `security_protocol`, `sasl_mechanism`, `sasl_plain_username`, `sasl_plain_password` and one `ssl_context` built from the PEM files, on every client the store makes |
| `SNODRA_KAFKA_MAX_POLL_RECORDS` / `KafkaConfig.max_poll_records` | 100 | The most records one poll hands a subscription |
| `SNODRA_KAFKA_STATUS_REFRESH_MS` / `KafkaConfig.status_refresh` | 1.0s | How often a subscription refreshes the end offsets it counts lag from |
| `SNODRA_KAFKA_ADMIN_TIMEOUT_MS` / `KafkaConfig.admin_timeout` | 10.0s | The most one admin call, commit or offset read waits |
| `KafkaConfig.client_options` | none | The pass-through: any other aiokafka keyword argument, given to the producer, consumer and admin clients that take it. An option the store sets itself, or one no client takes, is refused |
| `KafkaConfig.client_id` | `snodra-messaging` | The client identifier sent with broker requests |
| `KafkaConfig.request_timeout_ms` | 30 000 | The longest one broker request waits |
| `KafkaConfig.session_timeout_ms` | 10 000 | How long a crashed instance stays a group member |

`KafkaConfig.from_env()` reads the shared variables (the durations also in their unit form, never both) and refuses the
old `SNODRA_KAFKA_BOOTSTRAP`, naming `SNODRA_KAFKA_BOOTSTRAP_SERVERS`; keyword arguments override them. An incomplete
pair is refused, and a subset setting and the `client_options` key it covers (`security_protocol`, `sasl_mechanism`,
`sasl_plain_username`, `sasl_plain_password`, `ssl_context`), both set, fail naming both, even when they agree. Every
configuration refusal raises `snodra.ConfigurationError`, naming the variable or field. Pass the
store to `snodra.App` with `event_store=KafkaEventStore(config)`. The package is `snodra-messaging-kafka`; the full
Python settings are in [Python configuration](/docs/messaging/python/configuration/#kafka-kafkaconfigfrom_env).

TypeScript, from the environment and `kafkaConfigFromEnv()`:

| Setting | Default | Meaning |
|---|---|---|
| `bootstrapServers` | `broker:19092` (`SNODRA_KAFKA_BOOTSTRAP_SERVERS`) | The bootstrap servers, `host:port` entries separated by commas |
| `securityProtocol` | none, the client's (`SNODRA_KAFKA_SECURITY_PROTOCOL`) | `PLAINTEXT`, `SSL`, `SASL_PLAINTEXT` or `SASL_SSL`, in any case |
| `saslMechanism` | none, the client's (`SNODRA_KAFKA_SASL_MECHANISM`) | `PLAIN`, `SCRAM-SHA-256` or `SCRAM-SHA-512`, in any case |
| `saslUsername`, `saslPassword`, `saslPasswordFile` | none (`SNODRA_KAFKA_SASL_USERNAME`, `_PASSWORD`, `_PASSWORD_FILE`) | The SASL credentials mapped to `sasl.username` / `sasl.password`; the file is read trimmed and wins over the password |
| `tlsCaFile` | none (`SNODRA_KAFKA_TLS_CA_FILE`) | PEM CA certificates mapped to `ssl.ca.location` |
| `tlsClientCertFile`, `tlsClientKeyFile` | none (`SNODRA_KAFKA_TLS_CLIENT_CERT_FILE`, `_KEY_FILE`) | The client certificate and key mapped to `ssl.certificate.location` and `ssl.key.location`; both or neither |
| `clientId` | `snodra-messaging` | The client id every client starts from |
| `requestTimeoutMs` | 30 000 | How long a broker has to answer a produce request |
| `sessionTimeoutMs` | 10 000 | How long a crashed instance stays a group member |
| `maxPollRecords` | 100 (`SNODRA_KAFKA_MAX_POLL_RECORDS`) | The most records one subscription holds for its processor |
| `statusRefresh` | 1 000 (`SNODRA_KAFKA_STATUS_REFRESH_MS`, unit form `_STATUS_REFRESH`) | How often `segments()`'s committed and end offsets are refreshed |
| `adminTimeout` | 10 000 (`SNODRA_KAFKA_ADMIN_TIMEOUT_MS`, unit form `_ADMIN_TIMEOUT`) | How long one acknowledgement's commit or one status refresh's admin reads may take |
| `options` | none | The pass-through for librdkafka options beyond the shared subset, for every client the store builds (`'sasl.username'`, `'ssl.*'`, …). A subset setting and the client key it covers, both set, fail naming both, even when they agree. A key the add-on sets itself (`FIXED_OPTIONS`: servers, client id, group, auto-commit and offset store, topic auto-creation, offset reset, session and request timeouts, partitioner, idempotence and acks, the transactional id (the producer is not transactional), assignor, group protocol, static membership, the client's callbacks and serdes) is refused in any spelling librdkafka takes (aliases, the `topic.` prefix), as are unknown keys, the KafkaJS form and values the client refuses: `EventStoreInvalidError` naming the key, never the value. No secret (`sasl.password`, `ssl.key.password` and the like) appears in an error, a log or `inspect()`; the client library's own log may name a configured file path |

The security subset has no defaults of its own: an unset variable sets nothing and the client's default applies. An
incomplete pair (a user without its password or mechanism, a password without the user, a certificate without its key
or the reverse) fails naming the setting set and the one it needs; a mechanism alone or a CA file alone is complete.
`kafkaConfigFromEnv()` reads the shared variables (durations also in their unit form, never both), refuses the old
`SNODRA_KAFKA_BOOTSTRAP` naming `SNODRA_KAFKA_BOOTSTRAP_SERVERS`, and leaves unset fields at their defaults; a field
passed to `kafka(config)` wins over the default. The store connects on its first call and never creates or changes a
topic. The package is a native module: the client ships prebuilt binaries for Node 24 and Node 26 (Linux glibc and musl,
macOS and Windows), so install it with scripts enabled. Its tests run against Apache Kafka 4.4.0 (and Redpanda in the
`kafka-compat` workflow), pin the group, the
committed offset, a crash before the acknowledgement and the headers, and run the event-store kit's twelve checks (the nine
base ones and the three capability checks its declarations pick). The full TypeScript settings are in
[TypeScript configuration](/docs/messaging/typescript/configuration/) and the add-on's own README.

## Guarantees

- **Ordering per key.** The producer uses the Java client's default partitioner, so a key from a
  Kotlin, Rust, Go, Python or TypeScript publisher lands on the same partition. (The Go and Python producers use
  murmur2 of the key's bytes, seed `0x9747b28c`, masked positive and taken modulo the partitions; the TypeScript
  add-on uses the same partitioner as the Kotlin one, through the same client family.)
- **Idempotent publish.** The producer sets `enable.idempotence` and `acks=all`; a send takes at
  most 40 seconds. The Go add-on sets `acks=all` and a 30-second delivery timeout; franz-go's
  idempotent write is on unless `Config.Options` turns it off.
- **At-least-once consumption.** Offsets are committed after a record is acknowledged; a new group
  starts at the earliest offset. Processed-event markers suppress duplicates.
- **One consumer group per processor**, `<service>.<processor>`.
- **A redelivery only moves back.** The Kotlin and Go stores seek a partition back for a redelivery before its next offset,
  changes nothing for the next offset itself, and refuses one ahead of it (a seek forward would skip the records
  between), and an acknowledgement or a redelivery at or past the partition's head, as *invalid*
  ([the operations](/docs/library-authors/event-store-add-ons/#the-operations)). A position (an offset) is decimal from 0
  to 2^63−1 with no sign and no leading zero: `"007"` and `"+5"` are *invalid*.
- **Native dead letters.** Mode `event-store` produces to `<source>.dlt`. The store declares the
  capability, and the Go (from 0.7.0), Python (from 0.8.0) and TypeScript (from 0.3.0) libraries use it in the
  `event-store` mode.
- **Replay, lag and browse.** Every official store declares all four capabilities (the Kotlin, Go, Python and TypeScript
  libraries ship no event browser interface, but another program can read the topics). The TypeScript add-on declares
  `replay`, `browse`, `lag` and `native-dead-letter`.
- **Group protocol.** The Go, Python and TypeScript add-ons join the classic group protocol with the `range` assignor, and
  a group's committed offset is the next one to read, so the members of every official library meet
  in one group.

The store never creates topics. A topic that cannot exist, a record that is too large, or a refused
authorization is given up at once; other failures are retried by the outbox relay.

## Partner topics

Every library's Kafka add-on reads a partner's own topic as an external source: one consumer per source in a group of its
own, `<service>.external.<name>` unless configured otherwise, the partition read in order, and an offset committed (the
next one to read) only after the record was applied, ignored or given up. The translator gets the key and headers as text
(the add-on's UTF-8 decoding) and the value as the partner's raw bytes; it returns one of the service's events and,
optionally, the partner's own id as the dedupe key. Nothing is republished to `snodra.events`, and
the source does not create a missing topic (Python's one known exception, a broker recreating a topic on leader loss, is
below).

Kotlin, with a `snodra.messaging.external.kafka.sources.<name>` entry and a bean named like the source that implements
`ExternalRecordTranslator`
([Kotlin partner topics](/docs/messaging/kotlin/api/#hearing-from-the-partner-a-topic-of-its-own)):

| Setting | Default | Meaning |
|---|---|---|
| `topic` | required | The partner's topic; create it before the source starts |
| `bootstrap-servers` | `snodra.messaging.kafka.bootstrap-servers` | The partner's cluster |
| `group-id` | `<service-name>.external.<name>` | The consumer group the source reads in |
| `properties` | none | Extra consumer properties (for example `security.protocol`); bootstrap servers, group id, deserializers and auto-commit are fixed by the library, and an entry for one fails the startup naming it |

Rust, with the add-on's `ExternalSource` passed to
`KafkaExternalSource::new(name, source, service, default_bootstrap)` and then to
`builder.external_source(name, source, translate)`
([Rust sagas](/docs/messaging/rust/sagas/)):

| Setting | Default | Meaning |
|---|---|---|
| `ExternalSource.topic` | required | The partner's topic; create it before the source starts |
| `ExternalSource.bootstrap_servers` | the service's own Kafka | The partner's cluster |
| `ExternalSource.group_id` | `<service>.external.<name>` | The consumer group the source reads in |
| `ExternalSource.properties` | none | Extra librdkafka consumer properties; a key the library fixes is refused, naming it |

Go, with `kafka.NewExternalSource(name, service, kafka.ExternalSourceConfig{...})`, passed to `snodra.New` with
`snodra.ExternalSource(name, source, translate)` ([Go partner topics](/docs/messaging/go/api/#partner-topics)).
`service` must be the app's own service name (`snodra.ServiceName` or `SNODRA_SERVICE_NAME`), and both calls take the same
`name`: `snodra.New` refuses a source whose name differs.

| Setting | Default | Meaning |
|---|---|---|
| `ExternalSourceConfig.Topic` | required | The partner's topic; create it before the source starts |
| `ExternalSourceConfig.GroupID` | `<service>.external.<name>` | The consumer group the source reads in |
| `ExternalSourceConfig.BootstrapServers` | `SNODRA_KAFKA_BOOTSTRAP_SERVERS` (`broker:19092`) | The partner's cluster, `host:port` entries separated by commas |
| `ExternalSourceConfig.StartAt` | `kafka.StartEarliest` | Where a new group starts: `kafka.StartEarliest` reads everything the topic holds, `kafka.StartLatest` only what is produced after the group joined. A group with a committed offset goes on from it |
| `ExternalSourceConfig.Options` | none | Extra franz-go options for the source's clients (TLS, SASL); the event store's options are not taken over. The source sets the group, topic, reset offset (`StartAt`), group protocol and commit behavior itself; `kgo.AllowAutoTopicCreation` is refused |
| `ExternalSourceConfig.MaxPollRecords` | 100 | The most records one poll hands the source |

The source reads the topic as a processor's subscription reads the events topic: the partition in decimal is the
segment, the offset in decimal the position, a new group starts at `StartAt`, and an offset is committed (the next one
to read) only after the record was dispatched, ignored or given up; a refused commit is logged and a later one covers it. Records need none of the suite's headers:
the translator gets the key, the headers and the value as the partner produced them. The dedupe id is
`<name>:<partition>:<offset>` unless the translator gives a key of its own. Close the source after the app shut down.

Python, with `snodra_kafka.KafkaExternalSource(name, service, ExternalSourceConfig(...), kafka=KafkaConfig(...))`,
registered with `@app.external_source(name, source)` on the translator
([Python partner topics](/docs/messaging/python/api/#partner-topics)). Both take the same `name`: the app refuses a
source made with another one.

| Setting | Default | Meaning |
|---|---|---|
| `ExternalSourceConfig.topic` | required | The partner's topic; create it before the source starts |
| `ExternalSourceConfig.group_id` | `<service>.external.<name>` | The consumer group the source reads in |
| `ExternalSourceConfig.bootstrap_servers` | the `kafka=` configuration's (`SNODRA_KAFKA_BOOTSTRAP_SERVERS`, `broker:19092`) | The partner's cluster, `host:port` entries separated by commas |
| `ExternalSourceConfig.auto_offset_reset` | `earliest` | Where a new group starts: `earliest` reads everything the topic holds, `latest` only what is produced after the group joined. A group with a committed offset goes on from it |
| `ExternalSourceConfig.metadata_max_age_ms` | 30 000 | How often the source's consumer refreshes the cluster's metadata: a topic created after the source started is read within about that long |
| `ExternalSourceConfig.consumer_options` | none | Extra `aiokafka.AIOKafkaConsumer` options for the partner's cluster (TLS, SASL); the options the source sets itself (`snodra_kafka.FIXED_OPTIONS`: servers, group, offset reset, metadata refresh, auto-commit, timeouts, poll bounds, deserializers, topic matching) and unknown ones are refused, naming the option; the `repr` shows names, never values |
| `kafka=` | `KafkaConfig.from_env()` | The client settings of the source's consumers (client id, timeouts, `max_poll_records`); `bootstrap_servers` above replaces its servers. Its security subset and `client_options` are the service's own cluster's and are not taken over: the partner's security is `consumer_options` |

The source reads the topic as a processor's subscription reads the events topic: the partition in decimal is the
segment, the offset in decimal the position, and an offset is committed (the next one to read) only after the record
was applied, ignored or given up; a failed commit is logged and a later one covers it. Its consumer subscribes by a
pattern that matches the topic's name alone, so its client asks only for every topic's metadata, a request that creates
no topic: a partner's broker with `auto.create.topics.enable` still never gets the topic created by the source. One
known limit: when a partition already assigned to the source loses its leader (the partner deletes the topic while the
source reads it, for example), the Kafka client may ask for that topic by name, and a broker with topic auto-creation
on could then create it again.
Records need none of the suite's headers: the translator gets the key, the headers and the value as the partner
produced them. The dedupe id is `<name>:<partition>:<offset>` unless the translator gives a key of its own. The app
starts and stops the source. A partner's cluster with SASL over TLS:

```python
from aiokafka.helpers import create_ssl_context
from snodra_kafka import ExternalSourceConfig

ExternalSourceConfig(
    topic="printer.events",
    bootstrap_servers="kafka.printer.example:9093",
    consumer_options={
        "security_protocol": "SASL_SSL",
        "ssl_context": create_ssl_context(cafile="/etc/printer/ca.pem"),
        "sasl_mechanism": "SCRAM-SHA-512",
        "sasl_plain_username": "orders-service",
        "sasl_plain_password": printer_password,
    },
)
```

TypeScript, since 0.4.0, with
`kafkaExternalSource(name, service, config)` from `snodra-messaging-kafka`, registered with
`app.externalSource(name, source, translate)` ([TypeScript partner sources](/docs/messaging/typescript/api/#partner-sources)).
Both take the same `name`: the app refuses a source whose name differs.

| Setting | Default | Meaning |
|---|---|---|
| `topic` | required | The partner's topic; create it before the source starts |
| `groupId` | `<service>.external.<name>` | The consumer group the source reads in |
| `bootstrapServers` | the service's own Kafka (`SNODRA_KAFKA_BOOTSTRAP_SERVERS`) | The partner's cluster |
| `startAt` | `earliest` | Where a new group starts: `earliest` or `latest`. A group with a committed offset goes on from it |
| `options` | none | Since 0.4.0. Extra librdkafka options for the partner's cluster (TLS, SASL); the event store's options are not taken over. Refused as the store's are; the servers, group, start position and topic creation are the source's own fields, which a refusal names |

The source reads the topic as a processor's subscription reads the events topic: the partition in decimal is the
segment, the offset in decimal the position, and an offset is committed only after the record was applied, ignored or
given up. Its consumer runs with `allow.auto.create.topics=false`. A partner's cluster with SASL over TLS:

```ts
kafkaExternalSource('partner', 'orders-service', {
  topic: 'partner.orders',
  bootstrapServers: 'partner-kafka:9093',
  options: {
    'security.protocol': 'SASL_SSL',
    'sasl.mechanism': 'SCRAM-SHA-512',
    'sasl.username': 'orders-service',
    'sasl.password': partnerPassword,
  },
});
```

## Capabilities

| Capability | Kotlin | Rust | Go | Python | TypeScript |
|---|---|---|---|---|---|
| `replay` | yes | yes | yes | yes | yes: the subscription's `EventStoreAdmin` |
| `lag` | yes | yes | yes | yes | yes |
| `native-dead-letter` | yes | yes | yes | yes | yes: the destination, used in the `event-store` mode |
| `browse` | yes | yes | yes: an event browser (another program) can read it | yes: an event browser (another program) can read it | yes: an event browser (another program) can read it |

The TypeScript add-on declares `replay`, `browse`, `lag` and the native dead-letter destination, and nothing it
cannot honour. `admin(spec)` is the subscription's `EventStoreAdmin`: `members()` lists the group, `plan(target)` the
ranges to apply, and `apply(ranges)` commits them through a short-lived member of the group and reads the offsets
back — the client's admin has no way to set a committed offset, so that join-and-commit is the only wire path. It
declares `browse` because another program can read the topic, though the library ships no event browser interface.

## Read next

- The brokers the add-on is tested on, and what it needs from another one:
  [Kafka-compatible brokers](/docs/add-ons/kafka-compatible-brokers/).
- The event record and the Kafka layout: [the messaging model](/docs/messaging/).
- Dead letters and processors: [Event processors reference](/docs/server/event-processors/).
- The other event store: [RabbitMQ Streams](/docs/add-ons/rabbitmq-streams-event-store/).
- What delivery does and does not promise: [Consistency](/docs/concepts/consistency/).
- The Go settings and API: [Go configuration](/docs/messaging/go/configuration/#kafka-kafkafromenv) and
  [Go events](/docs/messaging/go/api/#events).
- The Go add-on's own contract: [Event-store add-ons](/docs/library-authors/event-store-add-ons/).
- A partner's topic read into Kotlin events: [Kotlin partner topics](/docs/messaging/kotlin/api/#hearing-from-the-partner-a-topic-of-its-own).
- A partner's topic read into Rust events: [Rust sagas](/docs/messaging/rust/sagas/).
- A partner's topic read into Go events: [Go partner topics](/docs/messaging/go/api/#partner-topics).
- The Python settings and API: [Python configuration](/docs/messaging/python/configuration/#kafka-kafkaconfigfrom_env) and
  [Python events](/docs/messaging/python/api/#events).
- A partner's topic read into Python events: [Python partner topics](/docs/messaging/python/api/#partner-topics).
- The TypeScript add-on's settings and API: [TypeScript configuration](/docs/messaging/typescript/configuration/) and
  [TypeScript events](/docs/messaging/typescript/api/#events).
