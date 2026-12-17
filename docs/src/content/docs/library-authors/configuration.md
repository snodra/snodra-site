---
title: "Configuration"
---

This page is for anyone writing a Snodra library and for anyone who configures a service on one of the official
libraries. It is the single list of the environment variables every official library reads (Kotlin, Rust, Go, Python
and TypeScript): their names, value formats, defaults, the Kotlin property each one sets, and the old names a library
refuses. After reading it you can configure a service in any of the five languages with the same variables, and a new
library can read exactly the same set. Nothing else defines a setting's name: a library page that differs from this one
is wrong.

## The naming rule

A shared variable's name comes from the Kotlin library's property path under `snodra.messaging`:

1. `hub.` becomes `SERVER_`; every other segment is kept;
2. dashes and dots become `_`;
3. the name is upper case, with the prefix `SNODRA_`.

| Kotlin property | Shared variable |
|---|---|
| `snodra.messaging.hub.tls.ca-file` | `SNODRA_SERVER_TLS_CA_FILE` |
| `snodra.messaging.events.consumer.max-attempts` | `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` |
| `snodra.messaging.kafka.bootstrap-servers` | `SNODRA_KAFKA_BOOTSTRAP_SERVERS` (add-ons the same) |
| `snodra.messaging.outbox.poll-interval` | `SNODRA_OUTBOX_POLL_INTERVAL_MS` (a duration) |

A duration's name ends `_MS` and takes integer milliseconds ([Durations](#durations)).

**Exceptions**, kept as they are:

- `SNODRA_STORE_SQL_*` instead of `SNODRA_STORE_JDBC_*`: JDBC is Java's word. Kotlin reads them onto its
  `snodra.messaging.store.jdbc.*` properties.
- `SNODRA_JWKS_URL`, `SNODRA_ISSUER`, `SNODRA_STORE_SQL_URL`, `SNODRA_STORE_MONGO_URI` and
  `SNODRA_STORE_MONGO_DATABASE`: Kotlin takes these from Spring Boot and Spring Security, and reads each variable onto
  the `spring.*` property named in its row.

`SNODRA_SERVICE_NAME` and `SNODRA_INSTANCE_ID` look like exceptions but are what the rule gives.

**Kotlin** reads every shared variable through one alias table, so a Kotlin service is configured with the same
variables as the others, without any `snodra.messaging.*` property except `snodra.messaging.type-prefix`, which only
Kotlin has (it derives wire type names from class names). The Spring properties stay Kotlin's own form, usable in
`application.yaml` and through Spring's relaxed binding (`SNODRA_MESSAGING_HUB_ADDRESS`).

## Values

| Kind | Format | Example |
|---|---|---|
| string | taken as it is, trimmed at both ends | `SNODRA_SERVICE_NAME=orders-service` |
| integer | a base-10 integer | `SNODRA_OUTBOX_BATCH_SIZE=100` |
| number | a decimal number | `SNODRA_SERVER_RETRY_MULTIPLIER=2.0` |
| boolean | see [Booleans](#booleans) | `SNODRA_SERVER_TLS_ENABLED=on` |
| duration | see [Durations](#durations) | `SNODRA_OUTBOX_LEASE_MS=120000` or `SNODRA_OUTBOX_LEASE=2m` |
| path | a file path; the file is read by the library | `SNODRA_SERVER_TOKEN_FILE=/run/secrets/hub-token` |
| list | comma-separated items, each trimmed, empty items skipped | `SNODRA_RABBITMQ_HOSTS=rabbit-1,rabbit-2:5552` |
| map | see [Maps](#maps) | `SNODRA_SERVER_TAGS=zone=a,tier=gold` |
| enum | one of the values listed in the row | `SNODRA_EVENTS_DEAD_LETTER_MODE=log` |

**Blank is unset.** A variable whose value is empty or only whitespace is unset: the default applies. This holds for
every variable of this page, in the core and in every add-on (`SNODRA_SERVER_TLS_ENABLED=` means TLS off, the default).
A required setting left blank fails the startup as a missing one does.

**A value that does not parse fails the startup**, naming the variable and the value it got (never the value of a
secret: a password, a token, a client secret or a connection string).

### Durations

- The canonical form is `<NAME>_MS=<integer>`: a whole number of milliseconds (`SNODRA_OUTBOX_POLL_INTERVAL_MS=200`).
  A unit there is refused (`SNODRA_OUTBOX_POLL_INTERVAL_MS=200ms` fails).
- Every library also accepts the name without `_MS` (the *unit form*, column *Unit form* below), with an integer and a
  unit: `ms`, `s`, `m`, `h` or `d` (`SNODRA_OUTBOX_POLL_INTERVAL=200ms`, `SNODRA_OUTBOX_RETENTION=7d`). A bare integer
  there is milliseconds. Any other form (`1.5s`, `PT5S`, `5 s`) is refused. The restriction is on the shared names
  only: Kotlin's own Spring properties (`snodra.messaging.outbox.lease` in `application.yaml`, or
  `SNODRA_MESSAGING_OUTBOX_LEASE`) still accept every format of Spring's `java.time.Duration` binding, ISO-8601 `PT5S` included.
- **Both forms set → the startup fails naming both variables**, even when they agree
  (`SNODRA_OUTBOX_LEASE_MS=120000` with `SNODRA_OUTBOX_LEASE=2m`).
- In code, each library keeps its own duration type: Kotlin `java.time.Duration`, Rust `std::time::Duration`, Go
  `time.Duration`, Python float seconds, TypeScript millisecond numbers (`number`). TypeScript settings fields follow
  the names in the tables of this page — no Ms suffix (`requestTimeout`, `outboxLease`, `outboxRetention`); a
  code-only option keeps the suffix where it is the library's own API (a retry policy's `initialBackoffMs`/`maxBackoffMs`,
  a send's `timeoutMs`, Kafka's `requestTimeoutMs`/`sessionTimeoutMs`).

### Booleans

`true`/`false`, `on`/`off`, `yes`/`no` and `1`/`0`, in any case (`ON`, `FALSE`, `YES` are accepted too), in the core and in every
add-on. A blank value is unset (the default applies). Anything else fails the startup naming the variable
(`SNODRA_OUTBOX_ENABLED=maybe`).

### Maps

A map setting is one string of `key=value` entries separated by commas: `SNODRA_SERVER_TAGS=zone=a,tier=gold`,
`SNODRA_SERVER_PRIORITIES=orders.PlaceOrder=5,orders.Cancel=1`. Each entry is split at its first `=`; keys and values
are trimmed; empty entries are skipped; keys keep their case. An entry without `=`, or with an empty key, fails the
startup naming the variable and the entry. Kotlin parses the string itself (Spring's map binding lower-cases keys read
from the environment, which loses mixed-case message type names).

## What fails the startup

| Situation | Outcome |
|---|---|
| An old or removed name is set ([Old names](#old-names)), alone or together with its new name | The startup fails naming the old variable and its replacement. An old name is never read, not even as a fallback, whatever the new one holds. |
| A duration is set in both forms | The startup fails naming both variables. |
| A shared variable and its Kotlin property are both set, to different values (Kotlin only) | The startup fails naming both. Values are compared after parsing: `SNODRA_OUTBOX_POLL_INTERVAL_MS=200` and `snodra.messaging.outbox.poll-interval=200ms` agree. |
| A value does not parse, or breaks the row's constraint | The startup fails naming the variable (Kotlin names the property and the variable that set it). |
| A Kafka subset variable and the same client setting in the library's pass-through are both set ([Kafka add-on](#kafka-add-on)) | The startup fails naming both, even when they agree. |
| A Kafka subset pair is incomplete ([Kafka add-on](#kafka-add-on)) | The startup fails naming the setting that is set and the one it needs. |

## Core

Durations are written in milliseconds with a readable form in brackets. *Kotlin property* is relative to
`snodra.messaging.` unless it starts with `spring.`. *Refused old names* lists what a library refuses for that row
([Old names](#old-names)).

### Service and hub

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_SERVICE_NAME` | — | string | required | `service-name` | — | Hub `Register.service_name`; prefix of the processors' subscriptions; event `source` header. |
| `SNODRA_INSTANCE_ID` | — | string | a random UUID per start | `instance-id` | — | Unique among the service's instances. |
| `SNODRA_SERVER_ENABLED` | — | boolean | `true` | `hub.enabled` | — | `false` with `SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB=true` fails the startup. |
| `SNODRA_SERVER_ADDRESS` | — | string | `static://snodra-server:7000` | `hub.address` | — | A comma list of `host:port`, `static://host:port,...`, or one `dns:///host:port`. Any other form, `http://` and `https://` included, fails the startup. TLS comes only from `SNODRA_SERVER_TLS_ENABLED`. |
| `SNODRA_SERVER_STATUS_INTERVAL_MS` | `SNODRA_SERVER_STATUS_INTERVAL` | duration | `5000` (5s) | `hub.status-interval` | — | Positive. |
| `SNODRA_SERVER_REQUEST_TIMEOUT_MS` | `SNODRA_SERVER_REQUEST_TIMEOUT` | duration | unset | `hub.request-timeout` | — | Sent as `Request.timeout_ms`. Unset or `0`: the hub applies its own default or per-type override. |
| `SNODRA_SERVER_RECONNECT_BACKOFF_MIN_MS` | `SNODRA_SERVER_RECONNECT_BACKOFF_MIN` | duration | `500` (500ms) | `hub.reconnect-backoff.min` | `SNODRA_RECONNECT_BACKOFF_MIN_MS` | Positive; at most the max. |
| `SNODRA_SERVER_RECONNECT_BACKOFF_MAX_MS` | `SNODRA_SERVER_RECONNECT_BACKOFF_MAX` | duration | `5000` (5s) | `hub.reconnect-backoff.max` | `SNODRA_RECONNECT_BACKOFF_MAX_MS` | Positive. |
| `SNODRA_SERVER_MAX_CONCURRENT_HANDLERS` | — | integer | `256` | `hub.max-concurrent-handlers` | `SNODRA_MAX_CONCURRENT_HANDLERS` | At least 1; also the `initial_permits` announced to a hub. |
| `SNODRA_SERVER_LOAD_FACTOR` | — | integer | `100` | `hub.load-factor` | — | Not negative; `Register.load_factor`. |
| `SNODRA_SERVER_TAGS` | — | map | none | `hub.tags` | — | `Register.tags`. |
| `SNODRA_SERVER_PRIORITIES` | — | map, integer values | none | `hub.priorities` | — | Default `Request.priority` per message type; unlisted types send 0. |
| `SNODRA_SERVER_STREAM_CREDIT_TIMEOUT_MS` | `SNODRA_SERVER_STREAM_CREDIT_TIMEOUT` | duration | `600000` (10m) | `hub.stream-credit-timeout` | — | Positive. |
| `SNODRA_SERVER_MAX_SUBSCRIPTIONS` | — | integer | `1024` | `hub.max-subscriptions` | — | At least 1. |
| `SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB` | — | boolean | `false` | `hub.always-route-through-hub` | — | |

### Hub retry

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_SERVER_RETRY_ENABLED` | — | boolean | `false` | `hub.retry.enabled` | — | The other retry settings are checked also while retry is off. |
| `SNODRA_SERVER_RETRY_MAX_ATTEMPTS` | — | integer | `3` | `hub.retry.max-attempts` | — | At least 1 (first attempt included). |
| `SNODRA_SERVER_RETRY_INITIAL_BACKOFF_MS` | `SNODRA_SERVER_RETRY_INITIAL_BACKOFF` | duration | `100` (100ms) | `hub.retry.initial-backoff` | — | Not negative; zero is allowed. |
| `SNODRA_SERVER_RETRY_MULTIPLIER` | — | number | `2.0` | `hub.retry.multiplier` | — | At least 1 (`1` keeps the backoff constant). |
| `SNODRA_SERVER_RETRY_MAX_BACKOFF_MS` | `SNODRA_SERVER_RETRY_MAX_BACKOFF` | duration | `2000` (2s) | `hub.retry.max-backoff` | — | Not negative; zero is allowed. |

### Hub credentials and TLS

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_SERVER_TOKEN` | — | string, secret | none | `hub.token` | — | Static token in `Register.credentials`. |
| `SNODRA_SERVER_TOKEN_FILE` | — | path | none | `hub.token-file` | — | Wins over `SNODRA_SERVER_TOKEN`; read again on every reconnect. |
| `SNODRA_SERVER_TLS_ENABLED` | — | boolean | `false` | `hub.tls.enabled` | `SNODRA_SERVER_TLS` | TLS towards the hub, for every address form. |
| `SNODRA_SERVER_TLS_CA_FILE` | — | path | the platform's roots | `hub.tls.ca-file` | `SNODRA_SERVER_TLS_CA` | PEM CA certificates of the hub. |
| `SNODRA_SERVER_TLS_SERVER_NAME` | — | string | the address's host | `hub.tls.server-name` | — | |
| `SNODRA_SERVER_TLS_CLIENT_CERT_FILE` | — | path | none | `hub.tls.client-cert-file` | `SNODRA_SERVER_TLS_CLIENT_CERT` | Needs the key file too. |
| `SNODRA_SERVER_TLS_CLIENT_KEY_FILE` | — | path | none | `hub.tls.client-key-file` | `SNODRA_SERVER_TLS_CLIENT_KEY` | Needs the certificate file too. |
| `SNODRA_SERVER_OAUTH2_TOKEN_URI` | — | string (URI) | none | `hub.oauth2.token-uri` | — | Set: OAuth2 client credentials; cannot be combined with a token. |
| `SNODRA_SERVER_OAUTH2_CLIENT_ID` | — | string | the service name | `hub.oauth2.client-id` | — | |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET` | — | string, secret | none | `hub.oauth2.client-secret` | — | |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET_FILE` | — | path | none | `hub.oauth2.client-secret-file` | — | Wins over the secret. |
| `SNODRA_SERVER_OAUTH2_SCOPE` | — | string | none | `hub.oauth2.scope` | — | |
| `SNODRA_SERVER_OAUTH2_CA_FILE` | — | path | the platform's roots | `hub.oauth2.ca-file` | `SNODRA_SERVER_OAUTH2_CA` | CA certificates trusted on top of the platform's roots for an `https` token URI. Kotlin's own fallback variable `SNODRA_SERVER_OAUTH2_CA` is refused too. |

### Events

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_STORE_INIT_SCHEMA` | — | boolean | `true` | `store.init-schema` | — | Off: the store checks its schema and fails the startup naming what differs. |
| `SNODRA_EVENTS_SOURCE` | — | string | `snodra.events` | `events.source` | `SNODRA_KAFKA_TOPIC` | Not blank. |
| `SNODRA_EVENTS_SUBSCRIPTION_PREFIX` | — | string | the service name | `events.subscription-prefix` | — | Not blank when set. |
| `SNODRA_EVENTS_CONSUMER_ENABLED` | — | boolean | `true` | `events.consumer.enabled` | `SNODRA_CONSUMER_ENABLED` | |
| `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` | — | integer | `5` | `events.consumer.max-attempts` | `SNODRA_CONSUMER_MAX_ATTEMPTS` | |
| `SNODRA_EVENTS_DEAD_LETTER_MODE` | — | enum: `collection`, `event-store`, `log` | `collection` | `events.dead-letter.mode` | `SNODRA_KAFKA_DEAD_LETTER_MODE` | The old value `topic` is refused, naming `event-store`. |
| `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` | `SNODRA_EVENTS_DEAD_LETTER_RETENTION` | duration | `2592000000` (30d) | `events.dead-letter.retention` | `SNODRA_KAFKA_DEAD_LETTER_RETENTION_MS` | At least 1s. |

### Outbox and idempotency

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_OUTBOX_ENABLED` | — | boolean | `true` | `outbox.enabled` | — | Runs the outbox relay. |
| `SNODRA_OUTBOX_POLL_INTERVAL_MS` | `SNODRA_OUTBOX_POLL_INTERVAL` | duration | `200` (200ms) | `outbox.poll-interval` | — | |
| `SNODRA_OUTBOX_BATCH_SIZE` | — | integer | `100` | `outbox.batch-size` | — | |
| `SNODRA_OUTBOX_RETENTION_MS` | `SNODRA_OUTBOX_RETENTION` | duration | `604800000` (7d) | `outbox.retention` | — | Read by the message store; at most 2147483647s on the MongoDB store. |
| `SNODRA_OUTBOX_MAX_ATTEMPTS` | — | integer | `10` | `outbox.max-attempts` | — | |
| `SNODRA_OUTBOX_LEASE_MS` | `SNODRA_OUTBOX_LEASE` | duration | `120000` (2m) | `outbox.lease` | — | Longer than one send (45s). |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` | `SNODRA_IDEMPOTENCY_RETENTION` | duration | `2592000000` (30d) | `idempotency.retention` | — | Processed-event markers; read by the message store; at most 2147483647s on the MongoDB store. |

### Security

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_SECURITY_FORWARD_JWT` | — | boolean | `true` | `security.forward-jwt` | `SNODRA_FORWARD_JWT` | |
| `SNODRA_SECURITY_ROLES_CLAIM` | — | string | `roles` | `security.roles-claim` | — | |
| `SNODRA_JWKS_URL` | — | string (URL) | none | `spring.security.oauth2.resourceserver.jwt.jwk-set-uri` | — | Exception to the naming rule. |
| `SNODRA_ISSUER` | — | string | none | `spring.security.oauth2.resourceserver.jwt.issuer-uri` | — | Exception to the naming rule. Kotlin's issuer URI also discovers the JWKS; the other libraries need both variables. |

### Sagas, deadlines and external calls

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_SAGAS_ENABLED` | — | boolean | `true` | `sagas.enabled` | — | |
| `SNODRA_SAGAS_MAX_ATTEMPTS` | — | integer | `5` | `sagas.max-attempts` | — | At least 1. |
| `SNODRA_SAGAS_ENDED_RETENTION_MS` | `SNODRA_SAGAS_ENDED_RETENTION` | duration | `2592000000` (30d) | `sagas.ended-retention` | — | Positive; read by the message store; at most 2147483647s on the MongoDB store. |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS` | `SNODRA_SAGAS_DISPATCH_RETENTION` | duration | `604800000` (7d) | `sagas.dispatch-retention` | — | Longer than `SNODRA_SAGAS_RELAY_LEASE_MS`; read by the message store; at most 2147483647s on the MongoDB store. |
| `SNODRA_SAGAS_FAILED_RETENTION_MS` | `SNODRA_SAGAS_FAILED_RETENTION` | duration | `2592000000` (30d) | `sagas.failed-retention` | — | Positive; read by the message store; at most 2147483647s on the MongoDB store. |
| `SNODRA_SAGAS_RELAY_POLL_INTERVAL_MS` | `SNODRA_SAGAS_RELAY_POLL_INTERVAL` | duration | `500` (500ms) | `sagas.relay.poll-interval` | — | Positive. |
| `SNODRA_SAGAS_RELAY_LEASE_MS` | `SNODRA_SAGAS_RELAY_LEASE` | duration | `30000` (30s) | `sagas.relay.lease` | — | Above 10ms, the heartbeat floor. |
| `SNODRA_SAGAS_RELAY_MAX_ATTEMPTS` | — | integer | `10` | `sagas.relay.max-attempts` | — | At least 1. |
| `SNODRA_SAGAS_RELAY_INITIAL_BACKOFF_MS` | `SNODRA_SAGAS_RELAY_INITIAL_BACKOFF` | duration | `1000` (1s) | `sagas.relay.initial-backoff` | — | Not negative; zero is allowed. Grows by the relay's multiplier, fixed at 2 (a multiplier is at least 1). |
| `SNODRA_SAGAS_RELAY_MAX_BACKOFF_MS` | `SNODRA_SAGAS_RELAY_MAX_BACKOFF` | duration | `300000` (5m) | `sagas.relay.max-backoff` | — | Not negative; zero is allowed. |
| `SNODRA_SAGAS_RELAY_SEND_TIMEOUT_MS` | `SNODRA_SAGAS_RELAY_SEND_TIMEOUT` | duration | `60000` (1m) | `sagas.relay.send-timeout` | — | Positive. |
| `SNODRA_DEADLINES_POLL_INTERVAL_MS` | `SNODRA_DEADLINES_POLL_INTERVAL` | duration | `1000` (1s) | `deadlines.poll-interval` | — | Positive. |
| `SNODRA_DEADLINES_LEASE_MS` | `SNODRA_DEADLINES_LEASE` | duration | `30000` (30s) | `deadlines.lease` | — | Positive. |
| `SNODRA_DEADLINES_RETENTION_MS` | `SNODRA_DEADLINES_RETENTION` | duration | `604800000` (7d) | `deadlines.retention` | — | Positive; read by the message store; at most 2147483647s on the MongoDB store. |
| `SNODRA_EXTERNAL_CALLS_LEASE_MS` | `SNODRA_EXTERNAL_CALLS_LEASE` | duration | `300000` (5m) | `external.calls.lease` | — | Positive. |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS` | `SNODRA_EXTERNAL_CALLS_RETENTION` | duration | `2592000000` (30d) | `external.calls.retention` | — | Longer than `SNODRA_EXTERNAL_CALLS_LEASE_MS`; read by the message store; at most 2147483647s on the MongoDB store. |

The floors every lease must stay above, and the retentions that must be longer than the lease they guard, are part
of the processing rules ([writing-a-library.md, Leases and retentions](/docs/library-authors/writing-a-library/#leases-and-retentions)); the notes above sum them up.

## Kafka add-on

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_KAFKA_BOOTSTRAP_SERVERS` | — | string | `broker:19092` | `kafka.bootstrap-servers` | `SNODRA_KAFKA_BOOTSTRAP` | Comma-separated `host:port`. |
| `SNODRA_KAFKA_SECURITY_PROTOCOL` | — | enum: `PLAINTEXT`, `SSL`, `SASL_PLAINTEXT`, `SASL_SSL` | none (the client's default) | `kafka.security-protocol` | — | |
| `SNODRA_KAFKA_SASL_MECHANISM` | — | enum: `PLAIN`, `SCRAM-SHA-256`, `SCRAM-SHA-512` | none (the client's default) | `kafka.sasl.mechanism` | — | Used with `SASL_PLAINTEXT` and `SASL_SSL`. |
| `SNODRA_KAFKA_SASL_USERNAME` | — | string | none (the client's default) | `kafka.sasl.username` | — | |
| `SNODRA_KAFKA_SASL_PASSWORD` | — | string, secret | none (the client's default) | `kafka.sasl.password` | — | |
| `SNODRA_KAFKA_SASL_PASSWORD_FILE` | — | path | none (the client's default) | `kafka.sasl.password-file` | — | Wins over the password. |
| `SNODRA_KAFKA_TLS_CA_FILE` | — | path | none (the client's default) | `kafka.tls.ca-file` | — | PEM CA certificates of the brokers. |
| `SNODRA_KAFKA_TLS_CLIENT_CERT_FILE` | — | path | none (the client's default) | `kafka.tls.client-cert-file` | — | PEM client certificate. |
| `SNODRA_KAFKA_TLS_CLIENT_KEY_FILE` | — | path | none (the client's default) | `kafka.tls.client-key-file` | — | PEM private key of the client certificate. |
| `SNODRA_KAFKA_ADMIN_TIMEOUT_MS` | `SNODRA_KAFKA_ADMIN_TIMEOUT` | duration | `10000` (10s) | `kafka.admin-timeout` | — | The most one call to the brokers waits (an admin call, a commit, a status refresh's offsets). |
| `SNODRA_KAFKA_STATUS_REFRESH_MS` | `SNODRA_KAFKA_STATUS_REFRESH` | duration | `1000` (1s) | `kafka.status-refresh` | — | How often a subscription refreshes the end offsets its lag is counted against. |
| `SNODRA_KAFKA_MAX_POLL_RECORDS` | — | integer | `100` | `kafka.max-poll-records` | — | The most records one poll takes; see how each client maps it below. |

The security rows from `SNODRA_KAFKA_SECURITY_PROTOCOL` to `SNODRA_KAFKA_TLS_CLIENT_KEY_FILE` are the **shared
subset**: every library maps them onto its own Kafka client (the Java client's `security.protocol`, `sasl.mechanism`,
`sasl.jaas.config` and `ssl.*` settings, librdkafka's, franz-go's options, aiokafka's arguments). Every other client
setting is each language's own pass-through ([Language-specific settings](#language-specific-settings)).

`SNODRA_KAFKA_MAX_POLL_RECORDS` maps to each client's own bound: Kotlin sets the Java client's `max.poll.records`;
Go hands it to franz-go's `kgo.PollRecords`; Python sets aiokafka's `max_poll_records` (and the `max_records` of each
`getmany` call); Rust sets librdkafka's `queued.min.messages`, the records prefetched per partition (librdkafka has no
max-poll-records; a pass-through value for `queued.min.messages` is kept instead); and TypeScript bounds the records
the add-on itself holds for a subscription (its client fetches in bytes). Every library rejects a value below 1.

The subset has **no defaults of its own**: a subset variable that is unset sets nothing, and the client's own
default applies, or what the library's pass-through sets for that setting.

**Incomplete pairs fail the startup**, naming the setting that is set and the one it needs:

- `SNODRA_KAFKA_SASL_USERNAME` without `SNODRA_KAFKA_SASL_PASSWORD` or `SNODRA_KAFKA_SASL_PASSWORD_FILE`, and either
  password setting without the username;
- `SNODRA_KAFKA_SASL_USERNAME` without `SNODRA_KAFKA_SASL_MECHANISM`;
- `SNODRA_KAFKA_TLS_CLIENT_CERT_FILE` without `SNODRA_KAFKA_TLS_CLIENT_KEY_FILE`, and the reverse.

A mechanism alone, or a CA file alone, is complete.

**A subset setting and the same client setting in the pass-through, both set, fail the startup** naming both, even when
they agree. This holds whichever form sets the subset: the shared variable or the library's own form of it
(Kotlin's `kafka.security-protocol` together with `kafka.client-properties[security.protocol]` fails as
`SNODRA_KAFKA_SECURITY_PROTOCOL` does; so does Rust's `SNODRA_KAFKA_PROPERTY_SECURITY_PROTOCOL` with the shared variable).
The client keys each subset setting covers count as the same setting, whichever of them the pass-through sets:

| Subset setting | Java client keys (Kotlin) | librdkafka keys (Rust, TypeScript) |
|---|---|---|
| `SNODRA_KAFKA_SECURITY_PROTOCOL` | `security.protocol` | `security.protocol` |
| `SNODRA_KAFKA_SASL_MECHANISM` | `sasl.mechanism` | `sasl.mechanisms` (alias `sasl.mechanism`) |
| `SNODRA_KAFKA_SASL_USERNAME`, `_PASSWORD`, `_PASSWORD_FILE` | `sasl.jaas.config` | `sasl.username`, `sasl.password` |
| `SNODRA_KAFKA_TLS_CA_FILE` | `ssl.truststore.location`, `ssl.truststore.certificates`, `ssl.truststore.type` | `ssl.ca.location`, `ssl.ca.pem` |
| `SNODRA_KAFKA_TLS_CLIENT_CERT_FILE`, `_KEY_FILE` | `ssl.keystore.location`, `ssl.keystore.certificate.chain`, `ssl.keystore.key`, `ssl.keystore.type` | `ssl.certificate.location`, `ssl.certificate.pem`, `ssl.key.location`, `ssl.key.pem` |

Kotlin maps the subset to `sasl.jaas.config` with the Java client's plain login module for `PLAIN` and its SCRAM login
module for the SCRAM mechanisms, the password file read at startup, and the TLS files as `PEM` stores (`ssl.truststore.location` for the CA,
the certificate and key contents for `ssl.keystore.certificate.chain` and `ssl.keystore.key`). Another client maps them
onto its own options the same way (franz-go's `SASL` and `TLS` options, aiokafka's arguments); its keys count as the same
settings for the clash rule.

## RabbitMQ Streams add-on

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_RABBITMQ_HOSTS` | — | list | `rabbitmq` | `rabbitmq.hosts` | — | `host` or `host:port`, tried in order. |
| `SNODRA_RABBITMQ_PORT` | — | integer | `5552`, `5551` with TLS | `rabbitmq.port` | — | The port of a host given without one. |
| `SNODRA_RABBITMQ_VIRTUAL_HOST` | — | string | `/` | `rabbitmq.virtual-host` | — | |
| `SNODRA_RABBITMQ_USERNAME` | — | string | `guest` | `rabbitmq.username` | — | |
| `SNODRA_RABBITMQ_PASSWORD` | — | string, secret | `guest` | `rabbitmq.password` | — | |
| `SNODRA_RABBITMQ_PASSWORD_FILE` | — | path | none | `rabbitmq.password-file` | — | Wins over the password; an empty file fails the startup. |
| `SNODRA_RABBITMQ_TLS` | — | boolean | `false` | `rabbitmq.tls` | — | Needs `SNODRA_RABBITMQ_TLS_CA_FILE`. |
| `SNODRA_RABBITMQ_TLS_CA_FILE` | — | path | none | `rabbitmq.tls-ca-file` | — | PEM CA certificates of the nodes. |
| `SNODRA_RABBITMQ_LOAD_BALANCER` | — | boolean | `false` | `rabbitmq.load-balancer` | — | The hosts are a load balancer. |
| `SNODRA_RABBITMQ_OFFSET_STORE_MESSAGES` | — | integer | `10000` | `rabbitmq.offset-store-messages` | — | At least 1. |
| `SNODRA_RABBITMQ_OFFSET_STORE_INTERVAL_MS` | `SNODRA_RABBITMQ_OFFSET_STORE_INTERVAL` | duration | `5000` (5s) | `rabbitmq.offset-store-interval` | — | Positive. |
| `SNODRA_RABBITMQ_CONFIRM_TIMEOUT_MS` | `SNODRA_RABBITMQ_CONFIRM_TIMEOUT` | duration | `30000` (30s) | `rabbitmq.confirm-timeout` | — | Positive; the longest a publish waits for the broker's confirm. |
| `SNODRA_RABBITMQ_REQUEST_TIMEOUT_MS` | `SNODRA_RABBITMQ_REQUEST_TIMEOUT` | duration | `10000` (10s) | `rabbitmq.request-timeout` | — | Positive; the longest one request on a stream connection waits. |
| `SNODRA_RABBITMQ_STATUS_REFRESH_MS` | `SNODRA_RABBITMQ_STATUS_REFRESH` | duration | `5000` (5s) | `rabbitmq.status-refresh` | — | Positive; how often a subscription reads the end of each active partition, once every end is known. |
| `SNODRA_RABBITMQ_MANAGEMENT_URL` | — | string | none | `rabbitmq.management.url` | — | `http(s)://host:port`, no credentials in it. None: no management API, no `replay`. |
| `SNODRA_RABBITMQ_MANAGEMENT_USERNAME` | — | string | the stream user | `rabbitmq.management.username` | — | |
| `SNODRA_RABBITMQ_MANAGEMENT_PASSWORD` | — | string, secret | the stream user's | `rabbitmq.management.password` | — | |
| `SNODRA_RABBITMQ_MANAGEMENT_PASSWORD_FILE` | — | path | none | `rabbitmq.management.password-file` | — | Wins over the password. |
| `SNODRA_RABBITMQ_MANAGEMENT_CA_FILE` | — | path | the platform's roots | `rabbitmq.management.ca-file` | — | |
| `SNODRA_RABBITMQ_MANAGEMENT_TIMEOUT_MS` | `SNODRA_RABBITMQ_MANAGEMENT_TIMEOUT` | duration | `5000` (5s) | `rabbitmq.management.timeout` | — | Positive; the longest one management API request waits. |

## SQL and MongoDB add-ons

The retentions the stores apply are the core's (`SNODRA_OUTBOX_RETENTION_MS`, `SNODRA_IDEMPOTENCY_RETENTION_MS`, the
saga, deadline and external-call retentions above), wherever a library reads them. On the MongoDB store each of them becomes a TTL index,
whose `expireAfterSeconds` is a 32-bit integer: a retention above 2^31−1 seconds (2147483647s, about 68 years) fails
the startup naming the variable.

| Variable | Unit form | Type | Default | Kotlin property | Refused old names | Notes |
|---|---|---|---|---|---|---|
| `SNODRA_STORE_SQL_URL` | — | string, secret | required | `spring.datasource.url` | — | Exception to the naming rule. |
| `SNODRA_STORE_SQL_DIALECT` | — | enum: `postgresql`, `mysql` | detected from the database | `store.jdbc.dialect` | `SNODRA_STORE_SQL_DRIVER` | `postgres` is refused. |
| `SNODRA_STORE_SQL_NOTIFY` | — | boolean | `true` | `store.jdbc.notify` | — | PostgreSQL `LISTEN`/`NOTIFY` wakes the relays; off, they poll. |
| `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` | `SNODRA_STORE_SQL_PURGE_INTERVAL` | duration | `60000` (1m) | `store.jdbc.purge-interval` | — | `0` turns the purge off; see the note below for the code-side values. |
| `SNODRA_STORE_MONGO_URI` | — | string, secret | required | `spring.mongodb.uri` | — | Exception to the naming rule. |
| `SNODRA_STORE_MONGO_DATABASE` | — | string | the database `SNODRA_STORE_MONGO_URI` names | `spring.mongodb.database` | — | Exception to the naming rule. Optional when the URI names a database (set, it wins over the URI's); required when the URI names none. |

**The SQL purge interval in code.** In the environment, `SNODRA_STORE_SQL_PURGE_INTERVAL_MS=0` (or the unit form's
`0`) turns the background purge off in every library, and a negative value is refused. In code the libraries differ:
Kotlin's `purgeInterval` is a `java.time.Duration` (zero or negative turns the purge off), Rust's
`SqlxSettings::purge_interval` is a `std::time::Duration` (`Duration::ZERO` turns it off, the default is one minute),
and Python's `purge_interval` is seconds where a zero or negative interval turns it off (zero is stored as `-1.0`); in
Go's `sql.Config.PurgeInterval` and TypeScript's `purgeInterval` (milliseconds), a value of `0` means the default of one
minute and a negative value turns the purge off. In code, the zero-means-default and negative-means-off split is the Go
and TypeScript idiom; the environment variable has the same meaning in all five.

## Old names

Every library refuses each of these at startup, naming the replacement. None is read as a fallback.

| Old | Replacement |
|---|---|
| `SNODRA_RECONNECT_BACKOFF_MIN_MS` | `SNODRA_SERVER_RECONNECT_BACKOFF_MIN_MS` |
| `SNODRA_RECONNECT_BACKOFF_MAX_MS` | `SNODRA_SERVER_RECONNECT_BACKOFF_MAX_MS` |
| `SNODRA_MAX_CONCURRENT_HANDLERS` | `SNODRA_SERVER_MAX_CONCURRENT_HANDLERS` |
| `SNODRA_SERVER_TLS` | `SNODRA_SERVER_TLS_ENABLED` |
| `SNODRA_SERVER_TLS_CA` | `SNODRA_SERVER_TLS_CA_FILE` |
| `SNODRA_SERVER_TLS_CLIENT_CERT` | `SNODRA_SERVER_TLS_CLIENT_CERT_FILE` |
| `SNODRA_SERVER_TLS_CLIENT_KEY` | `SNODRA_SERVER_TLS_CLIENT_KEY_FILE` |
| `SNODRA_SERVER_OAUTH2_CA` | `SNODRA_SERVER_OAUTH2_CA_FILE` |
| `SNODRA_CONSUMER_ENABLED` | `SNODRA_EVENTS_CONSUMER_ENABLED` |
| `SNODRA_CONSUMER_MAX_ATTEMPTS` | `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` |
| `SNODRA_FORWARD_JWT` | `SNODRA_SECURITY_FORWARD_JWT` |
| `SNODRA_KAFKA_BOOTSTRAP` | `SNODRA_KAFKA_BOOTSTRAP_SERVERS` |
| `SNODRA_STORE_SQL_DRIVER` | `SNODRA_STORE_SQL_DIALECT` |
| `SNODRA_KAFKA_TOPIC` | `SNODRA_EVENTS_SOURCE` |
| `SNODRA_KAFKA_DEAD_LETTER_MODE` | `SNODRA_EVENTS_DEAD_LETTER_MODE` |
| `SNODRA_KAFKA_DEAD_LETTER_RETENTION_MS` | `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` |
| `SNODRA_EVENTS_DEAD_LETTER_MODE=topic` (a value) | `event-store` |

Kotlin also keeps refusing its removed Spring properties, each naming its replacement:
`snodra.messaging.kafka.topic`, `kafka.group-id`, `kafka.consumer.enabled`, `kafka.consumer.max-attempts`,
`kafka.dead-letter.mode`, `kafka.dead-letter.retention` and `security.require-jwt`.

## Language-specific settings

These settings exist in one form per language, because what they configure is an object of that language or of its
framework. They have no shared variable.

| Setting | Why it differs | Kotlin | Rust | Go | Python | TypeScript |
|---|---|---|---|---|---|---|
| Kafka client properties beyond the shared subset | Each Kafka client has its own property keys | `kafka.client-properties` (Java client keys) | `SNODRA_KAFKA_PROPERTY_<NAME>` (librdkafka keys) | `kgo.Opt` values | keyword arguments | client options (librdkafka keys) |
| External Kafka sources | A source needs a translator function, built in code | `external.kafka.sources.<name>.*` | built in code | built in code | built in code | built in code |
| Which event store | Stores are Spring beans in Kotlin, objects passed in code elsewhere | `event-store` | the store passed to the builder | an option | an argument | a settings field |
| Which message store | Same | `store.type` | the store passed in code | the same | the same | the same |
| In-memory event store segments | The in-memory store is built in code outside Kotlin | `memory.segments` (default 4) | constructor argument | constructor argument | constructor argument | constructor argument |
| Idempotent external calls on or off | Kotlin finds the handlers by package scanning; the others know their handlers | `external.calls.enabled` (auto) | — | — | — | — |
| Wire type names from class names | Only Kotlin derives type names; the others declare them | `type-prefix` (required) | — | — | — | — |
| SQL dialect and connection | Rust takes an `sqlx` pool, whose type is the dialect | the variables above | the pool, built in code (no `SNODRA_STORE_SQL_URL` nor dialect) | the variables above | the variables above | the variables above |
| MongoDB connection | Rust takes a client object | the variables above | the client, built in code | the variables above | the variables above | the variables above |
| Client tuning (pool sizes, frame size, heartbeat, client id, Kafka request and session timeouts) | Knobs of each client library | Spring's and the client's own properties | code options | code options | code options | code options |
| Metrics resource | Kotlin follows the OpenTelemetry variables | `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES` | — | — | — | — |

A library for a new language follows the same split: the variables of this page in full, and its own idiom for the
rows above.
