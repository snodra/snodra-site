---
title: "Configuration"
---

Every setting is a field of `snodra.Settings` (`service_name`, `hub_address`, `max_concurrent_handlers`, ...).
`snodra.Settings.from_env()` reads the `SNODRA_*` variables every official library shares
([Configuration](/docs/library-authors/configuration/)); the `Settings` field in the table is its code form. The add-ons
read their own variables through a `from_env()` of their own ([Add-ons](#add-ons)). Keyword arguments passed to
`from_env()` override what the environment set.

A variable that is unset, or blank, changes nothing. Numbers are non-negative integers; flags are `true`, `1`, `yes`,
`on`, `false`, `0`, `no` or `off`, in any letter case. A map is `key=value,key=value`, keys keeping their case. In
`Settings`, duration fields are numbers of seconds (floats). In the environment a duration is `<NAME>_MS`, a whole
number of milliseconds, or its unit form `<NAME>`, an integer and `ms`, `s`, `m`, `h` or `d` (`SNODRA_OUTBOX_LEASE=2m`;
a bare integer is milliseconds); setting both forms is refused naming both, even when they agree. An old or removed
variable is refused naming its replacement ([Old names](/docs/library-authors/configuration/#old-names)), alone or
beside the new one. A value that does not parse, or is out of range, raises `snodra.ConfigurationError` naming the
variable. The reader is public as `snodra.env`, for a third-party add-on.

## Configuration (`snodra.Settings.from_env`)

| Variable | `Settings` field | Default | Meaning |
|---|---|---|---|
| `SNODRA_SERVICE_NAME` | `service_name` | required | the hub `service_name`: the logical name of the service, for example `orders-service` |
| `SNODRA_INSTANCE_ID` | `instance_id` | a random UUID | the instance id, unique per process (a pod name, for instance); a `Register` whose id is held by another service is refused |
| `SNODRA_SERVER_ADDRESS` | `hub_address` | `("static://snodra-server:7000",)` | the hubs: a tuple of `host:port` (a `static://` prefix is accepted, an `http(s)://` one is refused), or one `dns:///name:port` whose every address is a hub, resolved again every 30 s; see [Several hubs](/docs/messaging/python/api/#several-hubs) |
| `SNODRA_SERVER_ENABLED` | `hub_enabled` | true | whether the service connects to the hubs. `false` opens no stream and needs no address: every command and point query of a type the service handles itself, a shared one included, is answered in-process, any other type fails as no handler, and `scatter_gather`, `stream` and `subscribe` need a hub ([A service without a hub](/docs/messaging/python/api/#a-service-without-a-hub)); `false` together with `always_route_through_hub` is refused at startup |
| `SNODRA_SERVER_STATUS_INTERVAL_MS` | `status_interval` | 5.0 (5000 ms) | how often every acknowledged hub gets an `InstanceStatus`, which also goes out at once whenever the acknowledged hubs change; at least 1 ms |
| `SNODRA_SERVER_MAX_CONCURRENT_HANDLERS` | `max_concurrent_handlers` | 256 | handlers run at once, at least 1; also the permits offered to the hubs, which queue further requests for this instance |
| `SNODRA_SERVER_RECONNECT_BACKOFF_MIN_MS`, `SNODRA_SERVER_RECONNECT_BACKOFF_MAX_MS` | `reconnect_backoff` | `(0.5, 5.0)` (500 ms, 5000 ms) | the wait between two attempts to reach a hub: the minimum, doubling up to the maximum, each wait jittered by +/-20 % and never above the maximum; back to the minimum once an attempt reached the `RegisterAck`; a refused `Register` waits 80 to 100 % of the maximum |
| `SNODRA_SERVER_LOAD_FACTOR` | `load_factor` | 100 | `Register.load_factor`: the instance's relative capacity; `0` reads as 100 |
| `SNODRA_SERVER_TAGS` | `tags` | none | `Register.tags`, `key=value,key=value`: unkeyed requests prefer instances whose tags match more of the sender's |
| `SNODRA_SERVER_REQUEST_TIMEOUT_MS` | `request_timeout` | none | the timeout of every command and point query that sets none, sent as `Request.timeout_ms` (in seconds in `Settings`); a per-call `timeout` wins over it. With none, the hub applies its per-type override or its default (5 s); `0` is none |
| `SNODRA_SERVER_PRIORITIES` | `priorities` | none | the default `Request.priority` per sent type, `type=n,type=n` (higher first while the target's queue at the hub is not empty); a per-call `priority` wins |
| `SNODRA_SERVER_RETRY_ENABLED` | `retry` | none | `true` sets the default retry policy from the four variables below; `false` leaves no retry unless a call sets `retry`, which wins per call |
| `SNODRA_SERVER_RETRY_MAX_ATTEMPTS` | `RetryPolicy.max_attempts` | 3 | attempts in all, the first included; at least 1 (1 is no retry) |
| `SNODRA_SERVER_RETRY_INITIAL_BACKOFF_MS`, `SNODRA_SERVER_RETRY_MULTIPLIER`, `SNODRA_SERVER_RETRY_MAX_BACKOFF_MS` | `RetryPolicy` | 0.1, 2.0, 2.0 (100 ms, 2.0, 2000 ms) | the wait before the second attempt, the growth factor (a finite number of at least 1) and the cap of one wait; each wait is jittered by +/-20 % and never above the cap. The policy variables are checked even while retry is off |
| `SNODRA_SERVER_STREAM_CREDIT_TIMEOUT_MS` | `stream_credit_timeout` | 600.0 (600000 ms) | how long a streaming handler waits for the caller's credit before the stream ends with `TIMEOUT` and the handler's task is cancelled (the default is the hub's default maximum stream duration, 10 min); at least 1 ms |
| `SNODRA_SERVER_MAX_SUBSCRIPTIONS` | `max_subscriptions` | 1024 | the most subscription queries this instance serves at once; one more is refused with `RESOURCE_EXHAUSTED`; at least 1 |
| `SNODRA_JWKS_URL`, `SNODRA_ISSUER` | `jwks_url`, `issuer` | unset | set both to verify forwarded tokens (RS256 signature, issuer, expiry); the issuer is required with the URL. Unset: no token is an identity (every caller is anonymous), a guarded handler cannot be registered, and a warning is logged once |
| `SNODRA_SECURITY_ROLES_CLAIM` | `roles_claim` | `roles` | where a token's roles are read: a dotted path to a list of strings (`realm_access.roles`, `groups`), or `scope` for space-separated scopes |
| `SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB` | `always_route_through_hub` | false | `true` sends every command and point query through a hub, also one of a type this instance handles itself; refused at startup together with the hub turned off (`SNODRA_SERVER_ENABLED=false`, `hub_enabled=False`); `false` answers a command, or a query that is not shared, of an own type in-process ([API](/docs/messaging/python/api/#requests-answered-in-process)) |
| `SNODRA_SECURITY_FORWARD_JWT` | `forward_jwt` | true | whether a request sent while handling one carries the handled request's token, so that the downstream handler acts for the same user |
| `SNODRA_SERVER_TOKEN` | `credentials` with `Token` | none | the static access token sent in `Register.credentials.token` on every hub stream; needed when the hub enforces access control; never logged |
| `SNODRA_SERVER_TOKEN_FILE` | `credentials` with `TokenFile` | none | a file holding the token, for mounted secrets; **wins over `SNODRA_SERVER_TOKEN`**; surrounding whitespace is ignored; read again before every connection and on every heartbeat, so a rotated secret needs no restart |
| `SNODRA_SERVER_OAUTH2_TOKEN_URI` | `credentials` with `ClientCredentials` | none | turns JWT authentication on: the provider's token endpoint; needs a client secret; see [Authenticating with a JWT](#authenticating-with-a-jwt) |
| `SNODRA_SERVER_OAUTH2_CLIENT_ID` | `ClientCredentials.client_id` | the service name | the OAuth2 client id; it must be the service name (the hub checks the token's `azp` against it) |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET`, `SNODRA_SERVER_OAUTH2_CLIENT_SECRET_FILE` | `ClientCredentials.client_secret`, `.client_secret_file` | none | the client secret, or a file holding it, **which wins** and is read at every token fetch; one of them is required with the token URI |
| `SNODRA_SERVER_OAUTH2_SCOPE`, `SNODRA_SERVER_OAUTH2_CA_FILE` | `ClientCredentials.scope`, `.ca_file` | none | the `scope` sent with the grant (space-separated); a PEM file of extra root certificates for the token endpoint, beside the system's |
| `SNODRA_SERVER_TLS_ENABLED` | `tls` (`TLSConfig`) | none | `true` makes every hub connection TLS (1.2 or later); needed when the hub serves TLS |
| `SNODRA_SERVER_TLS_CA_FILE` | `TLSConfig.ca_file` | bundled roots | PEM file with the CA that signs the hubs' certificates, read again at every connection; needs TLS (`SNODRA_SERVER_TLS_ENABLED=true`, or a client certificate) |
| `SNODRA_SERVER_TLS_SERVER_NAME` | `TLSConfig.server_name` | the host of each hub address | the name the hubs' certificates must carry, also sent as SNI; needs TLS (`SNODRA_SERVER_TLS_ENABLED=true`, or a client certificate) |
| `SNODRA_SERVER_TLS_CLIENT_CERT_FILE`, `SNODRA_SERVER_TLS_CLIENT_KEY_FILE` | `client_certificate` (`ClientCertificate`) | none | the client certificate chain (leaf first) and its private key, PEM, for mutual TLS; both or neither; **they turn TLS on**; see [Authenticating with a client certificate](#authenticating-with-a-client-certificate-mtls) |

### Events

| Variable | `Settings` field | Default | Meaning |
|---|---|---|---|
| `SNODRA_EVENTS_SOURCE` | `events_source` | `snodra.events` | the event store's source the service publishes its events to and every processor reads; one source for both |
| `SNODRA_EVENTS_SUBSCRIPTION_PREFIX` | `subscription_prefix` | the service name (`None`) | the first part of every processor's subscription, `<prefix>.<processor>`, `default` included; on Kafka the consumer group, on RabbitMQ Streams the consumer name. A changed prefix is a new subscription, which starts from the earliest position. Surrounding blanks are trimmed; blank in code is refused. Keep it short: on RabbitMQ Streams the consumer name is at most 256 characters, and a processor name takes up to 48 of them after the dot |
| `SNODRA_OUTBOX_ENABLED` | `outbox_enabled` | true | every instance runs the outbox relay; `false` on every instance stops the service's events being published, `false` on all but one keeps the order per key of what one instance publishes |
| `SNODRA_OUTBOX_POLL_INTERVAL_MS` | `outbox_poll_interval` | 0.2 (200 ms) | the relay's longest wait between two claims of the outbox (at least 1 ms); a committed append may wake it sooner |
| `SNODRA_OUTBOX_BATCH_SIZE` | `outbox_batch_size` | 100 | the most outbox entries one claim returns (at least 1) |
| `SNODRA_OUTBOX_MAX_ATTEMPTS` | `outbox_max_attempts` | 10 | sends of one outbox entry in all before it is marked failed (at least 1) |
| `SNODRA_OUTBOX_LEASE_MS` | `outbox_lease` | 120.0 (120000 ms) | how long a claimed outbox batch stays one relay's; it must be longer than a send (45 s), so 45000 or less is refused. A crashed relay's entries are claimed again after the lease |
| `SNODRA_EVENTS_CONSUMER_ENABLED` | `consumer_enabled` | true | every instance reads its event processors' subscriptions; a tool that only publishes turns it off |
| `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` | `consumer_max_attempts` | 5 | event handler invocations per delivered record in all, the first included (at least 1); after them the record becomes a dead letter ([Dead letters](#dead-letters)) |
| `SNODRA_STORE_INIT_SCHEMA` | `store_init_schema` | true | `start` applies or creates the message store's schema; `false` checks it instead, for a service that runs its own migrations |

Options passed to `App` with no environment variable: `store` and `event_store` (the stores themselves, see
[Add-ons](#add-ons)), `codec` (the payload codec, `JsonCodec` by default), `telemetry` (see
[API](/docs/messaging/python/api/#telemetry)) and, per call on `app.commands.send`, `app.queries.send`,
`scatter_gather`, `scatter_gather_stream`, `stream` and `subscribe`:
`timeout`, `retry`, `routing_key`, `priority`, `headers`, `initial_credit` and `max_results`.

### Dead letters

| Variable | `Settings` field | Default | Meaning |
|---|---|---|---|
| `SNODRA_EVENTS_DEAD_LETTER_MODE` | `dead_letter_mode` | `collection` | where a record that exhausted its attempts goes: `collection` (the message store's dead letters), `event-store` (the event store's dead-letter source `<source>.dlt`, which needs its `native-dead-letter` capability) or `log` (logged and skipped); the old value `topic` is refused, naming `event-store` |
| `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` | `dead_letter_retention` | 30 days (2592000000 ms) | how long a dead letter is kept, at least 1 s; written as the letter's `expire_at_ms`, and the store's retention removes it |

### Processor control and reset

There is no variable for the control state: it lives in the message store's processor-control port (`store.control`)
and every instance reads it at start and every 5 s. The clocks are fixed too, as the protocol gives them: a reset
prepare asks for a lease of at least 1 s, an executing reset renews it every 10 s (at most a third of it), an execute
stops itself after 120 s, a processor stays `FAILING` for 60 s after a record exhausted its attempts, dead-letter counts
are sampled every 30 s (and after a park), and a dead letter's publish in mode `event-store` is given 30 s before the
record is delivered again.

### Sagas, deadlines and external calls

| Variable | `Settings` field | Default | Meaning |
|---|---|---|---|
| `SNODRA_SAGAS_ENABLED` | `sagas_enabled` | true | runs the sagas, their dispatch relay and the deadline scheduler; `false` leaves a registered saga unrun, and it then needs no store |
| `SNODRA_SAGAS_MAX_ATTEMPTS` | `sagas_max_attempts` | 5 | attempts of one (event, saga type) in all, for version conflicts, start-key duplicates and handler failures, before the event is parked in `saga_failures` (at least 1); a failing handler is tried twice at most, 50 ms apart |
| `SNODRA_SAGAS_RELAY_POLL_INTERVAL_MS` | `sagas_relay_poll_interval` | 0.5 (500 ms) | how often the dispatch relay looks for sagas with a due entry (at least 1 ms) |
| `SNODRA_SAGAS_RELAY_LEASE_MS` | `sagas_relay_lease` | 30.0 (30000 ms) | how long one relay holds a saga's `seq` order before another instance may take it over (longer than 10 ms, the heartbeat floor); renewed before each entry and every third of it while a send runs, and also how long a claimed failure notice stays reserved |
| `SNODRA_SAGAS_RELAY_MAX_ATTEMPTS` | `sagas_relay_max_attempts` | 10 | sends of one command in all before `EXHAUSTED`, and deliveries of one `SagaCommandFailed` before it is logged and dropped (at least 1) |
| `SNODRA_SAGAS_RELAY_INITIAL_BACKOFF_MS`, `SNODRA_SAGAS_RELAY_MAX_BACKOFF_MS` | `sagas_relay_initial_backoff`, `sagas_relay_max_backoff` | 1.0, 300.0 (1000 ms, 300000 ms) | the wait before a command's second attempt, doubling per attempt up to the cap, jittered by ±20 %; 0 is allowed for both |
| `SNODRA_SAGAS_RELAY_SEND_TIMEOUT_MS` | `sagas_relay_send_timeout` | 60.0 (60000 ms) | the longest one send is waited for; a send that ignores cancellation is abandoned and retried as a transient failure (at least 1 ms) |
| `SNODRA_DEADLINES_POLL_INTERVAL_MS` | `deadlines_poll_interval` | 1.0 (1000 ms) | how often the deadline scheduler looks for due deadlines (at least 1 ms) |
| `SNODRA_DEADLINES_LEASE_MS` | `deadlines_lease` | 30.0 (30000 ms) | how long a claimed deadline stays the claiming instance's; an expired claim lets it fire again (at least 1 ms) |
| `SNODRA_EXTERNAL_CALLS_LEASE_MS` | `external_calls_lease` | 300.0 (300000 ms) | how long an `IN_PROGRESS` adapter call may take before its outcome counts as unknown; it also bounds every write of the call's record (at least 1 ms) |

These stay fixed: the wait after a saga conflict starts at 0.2 s and doubles to 5 s (±20 %), and one relay pass reads
at most 100 sagas with a pending entry, each run as its own task with at most 4 running at once (a failure notice it
delivers occupies a worker too, never the pass). The retentions of the saga, deadline and external-call records are
settings of the message store ([Add-ons](#add-ons)).

A dispatch lease, a deadline claim and an external-call lease are timestamps one instance writes and another compares
with its own clock: keep the instances' clocks in step (NTP or the platform's time sync). See
[API](/docs/messaging/python/api/#sagas-and-deadlines) and
[API](/docs/messaging/python/api/#idempotent-external-calls) for what each setting bounds.

## Add-ons

The core reads the variables above. An add-on has a `from_env()` of its own, and the service hands the result to the
add-on: `KafkaEventStore(KafkaConfig.from_env())`, `SqlStore(SqlConfig.from_env())`, `MongoStore(MongoConfig.from_env())`
and `RabbitMQEventStore(RabbitMQConfig.from_env())`. An add-on reads its variables only when the service calls its
`from_env()`; having them in the environment changes nothing by itself. Every add-on reads by the same rules as the
core (blank is unset, the two duration forms, the shared booleans, old names refused). A value a `from_env()` cannot
read, or a configuration a core or add-on constructor refuses, raises `snodra.ConfigurationError` (a `ValueError`)
naming its variable or field; `snodra.Invalid` is for a store argument a call refuses. Nothing is silently dropped. The store is then passed to `snodra.App` with `event_store=` or `store=`. A service needs one event store and one message store; there is no classpath, so the choice
is in code.

### Kafka (`KafkaConfig.from_env`)

| Variable | `KafkaConfig` field | Default | Meaning |
|---|---|---|---|
| `SNODRA_KAFKA_BOOTSTRAP_SERVERS` | `bootstrap_servers` | `broker:19092` | the brokers, `host:port` entries separated by commas; the old `SNODRA_KAFKA_BOOTSTRAP` is refused |
| `SNODRA_KAFKA_SECURITY_PROTOCOL` | `security_protocol` | none (aiokafka's default) | `PLAINTEXT`, `SSL`, `SASL_PLAINTEXT` or `SASL_SSL`; without it, the TLS files ask for TLS and a SASL user for SASL |
| `SNODRA_KAFKA_SASL_MECHANISM` | `sasl_mechanism` | none | `PLAIN`, `SCRAM-SHA-256` or `SCRAM-SHA-512` |
| `SNODRA_KAFKA_SASL_USERNAME` | `sasl_username` | none | aiokafka's `sasl_plain_username`; needs a password and the mechanism |
| `SNODRA_KAFKA_SASL_PASSWORD`, `SNODRA_KAFKA_SASL_PASSWORD_FILE` | `sasl_password`, `sasl_password_file` | none | aiokafka's `sasl_plain_password`, or a file holding it, which wins (both trimmed; the file is read when the store is built); needs the user; never printed |
| `SNODRA_KAFKA_TLS_CA_FILE` | `tls_ca_file` | none | PEM CA certificates of the brokers, loaded into the `ssl_context` the store builds |
| `SNODRA_KAFKA_TLS_CLIENT_CERT_FILE`, `SNODRA_KAFKA_TLS_CLIENT_KEY_FILE` | `tls_client_cert_file`, `tls_client_key_file` | none | the PEM client certificate and its key, loaded into the same `ssl_context`; each needs the other |
| `SNODRA_KAFKA_ADMIN_TIMEOUT_MS` | `admin_timeout` | 10.0 (10 s) | the most one admin call, commit or offset read waits |
| `SNODRA_KAFKA_STATUS_REFRESH_MS` | `status_refresh` | 1.0 (1 s) | how often a subscription refreshes the end offsets its lag is counted against |
| `SNODRA_KAFKA_MAX_POLL_RECORDS` | `max_poll_records` | 100 | the most records one poll takes |

The security rows are the [shared subset](/docs/library-authors/configuration/#kafka-add-on): they have no defaults,
an incomplete pair is refused naming the setting set and the one it needs, and a protocol the other settings contradict
(a CA file with `PLAINTEXT`, a user with `SSL`) is refused. `KafkaConfig.client_options` is the pass-through: any other
keyword argument of aiokafka's producer, consumer or admin client, given to the clients that take it. An option the
store sets itself is refused, and so is one a subset setting covers (`security_protocol`, `sasl_mechanism`,
`sasl_plain_username`, `sasl_plain_password`, `ssl_context`) when both are set, naming both. `client_id`
(`"snodra-messaging"`), `request_timeout_ms` (30 000 ms) and `session_timeout_ms` (10 000 ms) are this library's own
fields; the store sets the group, the topic, the reset offset, the group protocol, the partitioner and the commit
behavior itself. A partner's [external source](/docs/messaging/python/api/#partner-topics) takes the service's
brokers, never its security: its own `consumer_options` reach the partner's cluster. See
[Kafka event store](/docs/add-ons/kafka-event-store/).

### SQL (`SqlConfig.from_env`)

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_STORE_SQL_URL` | required | the database: `postgres://user:password@host:port/database?params`, `postgresql://...`, or `mysql://user:password@host:port/database?params` |
| `SNODRA_STORE_SQL_DIALECT` | from the URL's scheme | `dialect`: `postgresql` or `mysql`; set it when the URL does not say. `postgres` is refused, and so is the old `SNODRA_STORE_SQL_DRIVER`, naming this variable |
| `SNODRA_STORE_SQL_NOTIFY` | true | `notify`, PostgreSQL: an append sends `pg_notify` in its transaction and the relay listens, so a commit wakes it at once; `false` polls. Turn it off behind PgBouncer in transaction mode. MySQL always polls. A flag as above |
| `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` | 60000 (1 min) | `purge_interval`: how often the retention purge runs; `0` turns the purge off, in the environment and in code (a negative `purge_interval` in code does too) |
| the [retention variables](#message-store-retentions) | | how long the store keeps what it may let go |

The connection pool (`min_size` 1, `max_size` 10, at least two connections) is a field of `SqlConfig`. An idempotent event handler in flight
holds two connections: its processor's transaction and the write of its call's record; size `max_size` for two per
idempotent event in flight ([Idempotent event handlers](/docs/messaging/python/api/#idempotent-event-handlers)). See
[SQL message store](/docs/add-ons/sql-message-store/).

### MongoDB (`MongoConfig.from_env`)

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_STORE_MONGO_URI` | required | `mongodb://...` or `mongodb+srv://...`; the database must be a replica set (a single-node one is enough), because the store joins the service's transaction |
| `SNODRA_STORE_MONGO_DATABASE` | the database the URI names | the service's database, which holds the shared collections; optional when the URI names one (set, it wins), required when it names none |

The [retentions](#message-store-retentions) are read too. A service that already owns an `AsyncMongoClient` passes it to
`MongoStore(config, client=...)` instead. See [MongoDB message store](/docs/add-ons/mongodb-message-store/).

### Message store retentions

`SqlConfig.from_env()` and `MongoConfig.from_env()` read the same retentions, each a positive duration in either form
(`SNODRA_OUTBOX_RETENTION_MS=604800000` or `SNODRA_OUTBOX_RETENTION=7d`; 0 or less is refused, also when the field is
set in code); they are `SqlConfig` and `MongoConfig` fields in seconds:

| Variable | Field | Default | What it keeps |
|---|---|---|---|
| `SNODRA_OUTBOX_RETENTION_MS` | `outbox_retention` | 7 days | sent outbox entries |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` | `idempotency_retention` | 30 days | processed-event markers |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS` | `external_calls_retention` | 30 days | idempotent external-call records |
| `SNODRA_SAGAS_ENDED_RETENTION_MS` | `sagas_ended_retention` | 30 days | ended sagas |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS` | `sagas_dispatch_retention` | 7 days | sent saga dispatch entries |
| `SNODRA_SAGAS_FAILED_RETENTION_MS` | `sagas_failed_retention` | 30 days | saga dispatch entries given up on, and parked saga events |
| `SNODRA_DEADLINES_RETENTION_MS` | `deadlines_retention` | 7 days | fired and cancelled deadlines |

On MongoDB a retention is a TTL index in whole seconds (a fraction is floored), so it is at most 2^31−1 s; a larger one
is refused naming its variable. Every instance sharing a database needs the same retentions. Building an `App` refuses
a retention no longer than the lease it guards, naming both settings and values: `SNODRA_EXTERNAL_CALLS_RETENTION_MS`
must be longer than `SNODRA_EXTERNAL_CALLS_LEASE_MS`, and `SNODRA_SAGAS_DISPATCH_RETENTION_MS` longer than
`SNODRA_SAGAS_RELAY_LEASE_MS`. A printed `SqlConfig` or `MongoConfig` shows of its connection string only the scheme
(`postgres://<hidden>`), or `<hidden>` for one that does not start with a plain scheme.

### RabbitMQ Streams (`RabbitMQConfig.from_env`)

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_RABBITMQ_HOSTS` | `rabbitmq` | the nodes to try first, `host` or `host:port`, comma-separated |
| `SNODRA_RABBITMQ_PORT` | 0 (5552, or 5551 with TLS) | the port of a host given without one |
| `SNODRA_RABBITMQ_VIRTUAL_HOST` | `/` | the virtual host; empty reads as `/` |
| `SNODRA_RABBITMQ_USERNAME`, `SNODRA_RABBITMQ_PASSWORD` | `guest` | the user and its password, trimmed; blank is unset (the default applies); the password is never logged |
| `SNODRA_RABBITMQ_PASSWORD_FILE` | none | `password_file`: a file holding the password, which wins over `SNODRA_RABBITMQ_PASSWORD`; read once when `RabbitMQEventStore` is built, trimmed; a file that cannot be read or is empty is refused, naming the variable and the file |
| `SNODRA_RABBITMQ_TLS` | false | a flag as above; `true` connects with TLS 1.2 or later, verified against `SNODRA_RABBITMQ_TLS_CA_FILE`; TLS without a CA file is refused |
| `SNODRA_RABBITMQ_TLS_CA_FILE` | none | `tls_ca_file`: the PEM CA certificates the nodes are verified against; required with TLS, ignored without it |
| `SNODRA_RABBITMQ_LOAD_BALANCER` | false | `load_balancer`: the hosts are a load balancer; a connection to a stream's leader is opened through them until it lands on that node, as the broker advertises it (at most 32 connections) |
| `SNODRA_RABBITMQ_OFFSET_STORE_MESSAGES`, `SNODRA_RABBITMQ_OFFSET_STORE_INTERVAL_MS` | 10000, 5000 (5 s) | `offset_store_messages`, `offset_store_interval`: store a position after so many acknowledgements, or this often, whichever comes first (each at least 1) |
| `SNODRA_RABBITMQ_CONFIRM_TIMEOUT_MS` | 30000 (30 s) | `confirm_timeout`: the longest a publish waits for the broker's confirm (at least 1 ms) |
| `SNODRA_RABBITMQ_REQUEST_TIMEOUT_MS` | 10000 (10 s) | `request_timeout`: the longest one request on a stream connection waits |
| `SNODRA_RABBITMQ_STATUS_REFRESH_MS` | 5000 (5 s) | `status_refresh`: how often a subscription reads the end of each active partition, once every end is known |
| `SNODRA_RABBITMQ_MANAGEMENT_URL` | none | the management API's root (`http://rabbitmq:15672`); a URL carrying credentials is refused, and the refusal never quotes it; setting it declares `replay` once `open()` (called by `App.start`) finds the management API's overview with metrics collection on. Either `disable_stats` or `disable_metrics_collector` true opens the store without `replay` and logs a warning; a failing overview fails the open, so the service does not start |
| `SNODRA_RABBITMQ_MANAGEMENT_USERNAME`, `SNODRA_RABBITMQ_MANAGEMENT_PASSWORD` | the stream user's | `management_username`, `management_password`: the management API's own login, trimmed; blank is unset (the stream user's applies) |
| `SNODRA_RABBITMQ_MANAGEMENT_PASSWORD_FILE` | none | `management_password_file`: a file holding the management password, which wins; read once, only with the URL |
| `SNODRA_RABBITMQ_MANAGEMENT_CA_FILE` | the system roots | `management_ca_file`: the PEM CA an `https://` management API is verified against; read only with the URL |
| `SNODRA_RABBITMQ_MANAGEMENT_TIMEOUT_MS` | 5000 (5 s) | `management_timeout`: the longest one management API request waits |

Each duration also takes its unit form (`SNODRA_RABBITMQ_STATUS_REFRESH=5s`), never both. A port, flag or number that
does not read is refused, naming its variable. A printed `RabbitMQConfig` shows `password=<hidden>` and
`management_password=<hidden>`. `frame_max` and `heartbeat` are code options with no variable. See
[RabbitMQ Streams event store](/docs/add-ons/rabbitmq-streams-event-store/).

### Event stores and message stores

An event store publishes the service's events and serves its processors' subscriptions; a message store holds the
outbox, the processed-event markers, the dead letters, the processor control state, the external-call records and the
saga records. The in-memory ones, `snodra.MemoryEventStore()` and `snodra.MemoryStore()`, are for tests and local runs:
nothing survives the process, and `start` warns once for each. A service that only handles commands, queries and
subscription queries needs neither store and starts without them; a saga needs both, even with no event handler, an
idempotent command handler needs the message store only, and an idempotent event handler needs both, like any event
handler.

## Credentials

At most one kind of credential is used: a token, a JWT, or a client certificate. Setting two kinds raises
`ConfigurationError` when building `Settings` or `App`. Everything here is opt-in and the hub decides: against a hub
whose access control is off, the credentials are ignored.

### Token

`snodra.Token` (or `SNODRA_SERVER_TOKEN`) sets the service's static token, sent in `Register.credentials.token` of
every stream to every hub and nowhere else. A blank token is none.

`snodra.TokenFile` (or `SNODRA_SERVER_TOKEN_FILE`) names a file holding the token, the way container secrets arrive
(`/run/secrets/...`). Building `App` fails when the file cannot be read or is empty. Later it is read again before
every connection and on every heartbeat of a registered stream; a changed token is sent to the hub as a credentials
refresh. A file that cannot be read or is empty later keeps the last token read. Prefer an atomic swap: write a new file
and rename it over the old one.

### Authenticating with a JWT

`ClientCredentials` (or `SNODRA_SERVER_OAUTH2_*`) registers the instance with an access token from an OAuth2
client-credentials grant (the client is authenticated with HTTP Basic, the request takes 10 s at most and follows no
redirect):

```python
settings = snodra.Settings(
    service_name="orders-service",
    hub_address=("hub.example.test:7000",),
    tls=snodra.TLSConfig(),
    credentials=snodra.ClientCredentials(
        token_url="https://idp.example.test/oauth2/token",
        client_id="orders-service",
        client_secret_file="/run/secrets/orders-service-secret",
    ),
)
app = snodra.App(settings)
```

- The token is renewed before it expires: when a margin of a fifth of its lifetime is left, at least 5 s and at most
  half the lifetime (so at 80 % of a long lifetime, and at half of a 10 s one). A new token is sent once on every
  registered stream as a credentials refresh.
- A failed renewal keeps the token and is retried after 1 s, doubling up to 30 s.
- A stream the hub closes with `UNAUTHENTICATED` drops the token it presented, so the next one registers with a new
  token; `PERMISSION_DENIED` keeps it.
- When no token can be had, no stream is opened: the failure is the latest `app.rejection` and the attempt is retried at
  the reconnect backoff.
- Any object implementing `TokenSource` (`async def token(self) -> AccessToken`) can be passed to `credentials` instead.

### Authenticating with a client certificate (mTLS)

`snodra.ClientCertificate(cert_file, key_file)` makes the instance present a client certificate to the hubs. The leaf
must carry exactly one URI SAN `snodra://service/<name>` naming the service; `App` checks the pair on startup. The files
are read at every connection and every 3 s: a renewed valid pair is rolled over to before the presented certificate expires,
one hub at a time, after a short random delay. A pair that cannot be used keeps the one presented.

### Credentials in logs

`AccessToken`, `ClientCredentials` and `Token` hide their secrets when converted to text (`str` and `repr`). Do not
serialize these values into logs or unencrypted stores.

### Rejections

A hub that refuses a `Register` (`ALREADY_EXISTS` for a type another service owns, `INVALID_ARGUMENT`,
`UNAUTHENTICATED`, `PERMISSION_DENIED`; `FAILED_PRECONDITION`, a contract that is live with another schema) is not an outage: the instance keeps running and
retries at the backoff cap (80 to 100 % of the maximum), never in a tight loop: at most one `Register` to a hub within a
second. `app.rejection` returns the latest refusal and is not cleared by a later acceptance; a token endpoint that
answers no token is recorded there too. `await app.ready()` waits for every hub to accept the registration and fails
at once with `snodra.RegistrationRejected` when a hub refuses while it waits: its `rejection` is the same hub, code
and reason. Fix the token or the access rules and the next attempt succeeds on its own. A `FAILED_PRECONDITION` says
"a changed schema needs a new version": give the changed message type a new `version` in `@message_type`
([Messages](/docs/messaging/python/api/#messages)). The library declares contracts for every handled type, so the
hub's `SNODRA_SERVER_CATALOG=off` is for libraries that declare none, not for this one.

## Verifying forwarded tokens

With `jwks_url` and `issuer` (or `SNODRA_JWKS_URL` and `SNODRA_ISSUER`), every forwarded token is checked, before a handler
runs, for its RS256 signature against the issuer's keys, its issuer and its expiry; a token that fails is answered
`UNAUTHENTICATED`, also when the keys cannot be fetched. Without it, no token is an identity: every caller is anonymous,
the token only goes on with the requests the handler sends, and registering a handler with a guard
(`authenticated()`, `role()`, `caller_matches()`, `message_matches()`) raises `ConfigurationError`. A header that is not
a bearer token, or a token that is not a signed JWS (unreadable, `alg: none`, an empty signature, an encrypted token),
is answered `UNAUTHENTICATED` with or without a JWKS.
