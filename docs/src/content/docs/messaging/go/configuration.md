---
title: "Configuration"
---

Every setting is an option (`snodra.ServiceName`, `snodra.HubAddress`, `snodra.MaxConcurrentHandlers`, ...).
`snodra.FromEnv()` reads one `SNODRA_*` environment name per setting, the name every official library reads
([Configuration](/docs/library-authors/configuration/) is the full list, with the value formats); the option in the
table is its code-level alias. The add-ons read their own variables through a `FromEnv` of
their own ([Add-ons](#add-ons)). Options apply in order, so one given after `FromEnv()` overrides what the environment
set. The same list is in the documentation of `FromEnv` (`go doc snodra.FromEnv`).

A variable that is unset, or blank, changes nothing. Numbers are non-negative base-10 integers; booleans are
`true`/`false`, `on`/`off`, `yes`/`no` or `1`/`0`, in any letter case. A duration `<NAME>_MS` takes whole milliseconds
and has a unit form, the name without `_MS`, with an integer and `ms`, `s`, `m`, `h` or `d`
(`SNODRA_OUTBOX_LEASE=2m`); setting both forms makes `New` fail naming both, even when they agree. A value that does
not parse, or is out of range, makes `New` fail naming the variable.

An old name is never read: `New` fails naming it and its replacement, whatever the new one holds.

| Old | Replacement |
|---|---|
| `SNODRA_RECONNECT_BACKOFF_MIN_MS`, `SNODRA_RECONNECT_BACKOFF_MAX_MS` | `SNODRA_SERVER_RECONNECT_BACKOFF_MIN_MS`, `SNODRA_SERVER_RECONNECT_BACKOFF_MAX_MS` |
| `SNODRA_MAX_CONCURRENT_HANDLERS` | `SNODRA_SERVER_MAX_CONCURRENT_HANDLERS` |
| `SNODRA_SERVER_TLS`, `SNODRA_SERVER_TLS_CA` | `SNODRA_SERVER_TLS_ENABLED`, `SNODRA_SERVER_TLS_CA_FILE` |
| `SNODRA_SERVER_TLS_CLIENT_CERT`, `SNODRA_SERVER_TLS_CLIENT_KEY` | `SNODRA_SERVER_TLS_CLIENT_CERT_FILE`, `SNODRA_SERVER_TLS_CLIENT_KEY_FILE` |
| `SNODRA_SERVER_OAUTH2_CA` | `SNODRA_SERVER_OAUTH2_CA_FILE` |
| `SNODRA_CONSUMER_ENABLED`, `SNODRA_CONSUMER_MAX_ATTEMPTS` | `SNODRA_EVENTS_CONSUMER_ENABLED`, `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` |
| `SNODRA_FORWARD_JWT` | `SNODRA_SECURITY_FORWARD_JWT` |
| `SNODRA_KAFKA_TOPIC`, `SNODRA_KAFKA_DEAD_LETTER_MODE`, `SNODRA_KAFKA_DEAD_LETTER_RETENTION_MS` | `SNODRA_EVENTS_SOURCE`, `SNODRA_EVENTS_DEAD_LETTER_MODE`, `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` |
| `SNODRA_KAFKA_BOOTSTRAP` (also refused by `kafka.FromEnv`) | `SNODRA_KAFKA_BOOTSTRAP_SERVERS` |
| `SNODRA_STORE_SQL_DRIVER` (also refused by `sql.FromEnv`) | `SNODRA_STORE_SQL_DIALECT` |
| `SNODRA_EVENTS_DEAD_LETTER_MODE=topic` (a value) | `event-store` |

## Configuration (`snodra.FromEnv`)

| Variable | Option | Default | Meaning |
|---|---|---|---|
| `SNODRA_SERVICE_NAME` | `ServiceName` | required | the hub `service_name`: the logical name of the service, for example `orders-service` |
| `SNODRA_INSTANCE_ID` | `InstanceID` | a random UUID | the instance id, unique per process (a pod name, for instance); a `Register` whose id is held by another service is refused |
| `SNODRA_SERVER_ADDRESS` | `HubAddress` | `static://snodra-server:7000` | the hubs: a comma-separated list of `host:port` (a `static://` prefix is accepted; any other scheme, `http://` and `https://` included, fails the startup), or one `dns:///name:port` whose every address is a hub, resolved again every 30 s; see [Several hubs](/docs/messaging/go/api/#several-hubs) |
| `SNODRA_SERVER_STATUS_INTERVAL_MS` | `StatusInterval` | 5000 | how often every acknowledged hub gets an `InstanceStatus`, which also goes out at once whenever the acknowledged hubs change; at least 1 |
| `SNODRA_SERVER_MAX_CONCURRENT_HANDLERS` | `MaxConcurrentHandlers` | 256 | handlers run at once, at least 1; also the permits offered to the hubs, which queue further requests for this instance |
| `SNODRA_SERVER_RECONNECT_BACKOFF_MIN_MS`, `SNODRA_SERVER_RECONNECT_BACKOFF_MAX_MS` | `ReconnectBackoff` | 500, 5000 | the wait between two attempts to reach a hub: the minimum, doubling up to the maximum, each wait jittered by +/-20 % and never above the maximum; back to the minimum once an attempt reached the `RegisterAck`; a refused `Register` waits 80 to 100 % of the maximum |
| `SNODRA_SERVER_LOAD_FACTOR` | `LoadFactor` | 100 | `Register.load_factor`: the instance's relative capacity; `0` reads as 100 |
| `SNODRA_SERVER_TAGS` | `Tags` | none | `Register.tags`, `key=value,key=value`: unkeyed requests prefer instances whose tags match more of the sender's |
| `SNODRA_SERVER_REQUEST_TIMEOUT_MS` | `RequestTimeout` | none | the timeout of every call that sets none (`Send`, `ScatterGather`, `ScatterGatherStream`, `Stream`, `Subscribe`), sent as `Request.timeout_ms`; a per-call `Timeout` wins over it, and a context deadline that comes sooner caps it. With none, the hub applies its per-type override or its default (5 s); `0` is none |
| `SNODRA_SERVER_PRIORITIES` | `Priorities` | none | the default `Request.priority` per sent type, `type=n,type=n` (higher first while the target's queue at the hub is not empty); a per-call `Priority` wins |
| `SNODRA_SERVER_RETRY_ENABLED` | `Retry` | false | `true` sets the default retry policy from the four variables below; `false` leaves no retry unless a call sets `SendRetry`, which wins per call |
| `SNODRA_SERVER_RETRY_MAX_ATTEMPTS` | `RetryPolicy.MaxAttempts` | 3 | attempts in all, the first included; at least 1 (1 is no retry) |
| `SNODRA_SERVER_RETRY_INITIAL_BACKOFF_MS`, `SNODRA_SERVER_RETRY_MULTIPLIER`, `SNODRA_SERVER_RETRY_MAX_BACKOFF_MS` | `RetryPolicy` | 100, 2, 2000 | the wait before the second attempt, the growth factor (a finite number of at least 1) and the cap of one wait; each wait is jittered by +/-20 % and never above the cap. The policy variables are checked even while retry is off |
| `SNODRA_SERVER_STREAM_CREDIT_TIMEOUT_MS` | `StreamCreditTimeout` | 600000 | how long a streaming handler waits for the caller's credit before the stream ends with `TIMEOUT` and the handler's context is cancelled (the default is the hub's default maximum stream duration, 10 min); at least 1 |
| `SNODRA_SERVER_MAX_SUBSCRIPTIONS` | `MaxSubscriptions` | 1024 | the most subscription queries this instance serves at once; one more is refused with `RESOURCE_EXHAUSTED`; at least 1 |
| `SNODRA_JWKS_URL`, `SNODRA_ISSUER` | `JWKS` | unset | set both to verify forwarded tokens (RS256 signature, issuer, expiry); the issuer is required with the URL. Unset: no token is an identity (every caller is anonymous), a guarded handler cannot be registered, and a warning is logged once |
| `SNODRA_SECURITY_ROLES_CLAIM` | `RolesClaim` | `roles` | where a token's roles are read: a dotted path to a list of strings (`realm_access.roles`, `groups`), or `scope` for the space-separated scopes |
| `SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB` | `AlwaysRouteThroughHub` | false | `true` sends every `Send` through a hub, also one of a type this instance handles itself; `false` answers a command, or a query that is not shared, of an own type in-process ([API](/docs/messaging/go/api/#requests-answered-in-process)); refused at startup together with the hub turned off (`SNODRA_SERVER_ENABLED=false`) |
| `SNODRA_SERVER_ENABLED` | `HubEnabled` | true | `false` runs the service without a hub: no address needed, no stream; its own commands and queries are answered in-process, a command or point query of a type none of its handlers takes fails at once as `NO_HANDLER`, a `ScatterGather`, `Stream` or `Subscribe` fails at once with `ErrNeverSent` (no hub can take it), and its events and sagas run on its stores ([API](/docs/messaging/go/api/#a-service-without-a-hub)) |
| `SNODRA_SECURITY_FORWARD_JWT` | `ForwardJWT` | true | whether a request sent while handling one carries the handled request's token, so that the downstream handler acts for the same user |
| `SNODRA_SERVER_TOKEN` | `Token` | none | the static access token sent in `Register.credentials.token` on every hub stream; needed when the hub enforces access control; never logged |
| `SNODRA_SERVER_TOKEN_FILE` | `TokenFile` | none | a file holding the token, for mounted secrets; **wins over `SNODRA_SERVER_TOKEN`**; surrounding blanks are ignored; read again before every connection and on every heartbeat, so a rotated secret needs no restart |
| `SNODRA_SERVER_OAUTH2_TOKEN_URI` | `JWT` with `NewClientCredentials` | none | turns JWT authentication on: the provider's token endpoint; needs a client secret; see [Authenticating with a JWT](#authenticating-with-a-jwt) |
| `SNODRA_SERVER_OAUTH2_CLIENT_ID` | `ClientCredentials.ClientID` | the service name | the OAuth2 client id; it must be the service name (the hub checks the token's `azp` against it) |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET`, `SNODRA_SERVER_OAUTH2_CLIENT_SECRET_FILE` | `ClientCredentials.ClientSecret`, `.ClientSecretFile` | none | the client secret, or a file holding it, **which wins** and is read at every token fetch; one of them is required with the token URI |
| `SNODRA_SERVER_OAUTH2_SCOPE`, `SNODRA_SERVER_OAUTH2_CA_FILE` | `ClientCredentials.Scope`, `.CAFile` | none | the `scope` sent with the grant (space-separated); a PEM file of extra root certificates for the token endpoint, beside the system's |
| `SNODRA_SERVER_TLS_ENABLED` | `TLS` | false | `true` makes every hub connection TLS (1.2 or later); needed when the hub serves TLS. No hub address turns TLS on |
| `SNODRA_SERVER_TLS_CA_FILE` | `TLSConfig.CAFile` | system roots | PEM file with the CA that signs the hubs' certificates, read again at every connection; needs `SNODRA_SERVER_TLS_ENABLED=true` |
| `SNODRA_SERVER_TLS_SERVER_NAME` | `TLSConfig.ServerName` | the host of each hub address | the name the hubs' certificates must carry, also sent as SNI; needs `SNODRA_SERVER_TLS_ENABLED=true` |
| `SNODRA_SERVER_TLS_CLIENT_CERT_FILE`, `SNODRA_SERVER_TLS_CLIENT_KEY_FILE` | `ClientCertificate` | none | the client certificate chain (leaf first) and its private key, PEM, for mutual TLS; both or neither; **they turn TLS on** (`SNODRA_SERVER_TLS_ENABLED=false` next to them is an error); see [Authenticating with a client certificate](#authenticating-with-a-client-certificate-mtls) |

### Events

| Variable | Option | Default | Meaning |
|---|---|---|---|
| `SNODRA_EVENTS_SOURCE` | `EventsSource` | `snodra.events` | the event store's source the service publishes to and every processor reads; one source for both |
| `SNODRA_EVENTS_SUBSCRIPTION_PREFIX` | `SubscriptionPrefix` | the service name | the first part of every processor's subscription, `<prefix>.<processor>` (`default` included); on Kafka the consumer group. A changed prefix is a new subscription, which starts from the earliest position; not blank |
| `SNODRA_OUTBOX_ENABLED` | `OutboxEnabled` | true | every instance runs the outbox relay; `false` on every instance stops the service's events being published, `false` on all but one keeps the order per key of what one instance publishes |
| `SNODRA_OUTBOX_POLL_INTERVAL_MS` | none | 200 | the relay's longest wait between two claims (at least 1); a committed append may wake it sooner |
| `SNODRA_OUTBOX_BATCH_SIZE` | none | 100 | the most entries one claim returns (at least 1) |
| `SNODRA_OUTBOX_MAX_ATTEMPTS` | none | 10 | how many sends one entry gets before it is marked failed (at least 1) |
| `SNODRA_OUTBOX_LEASE_MS` | none | 120000 | how long a claimed batch stays the relay's; it must be longer than a send (45 s), so 45000 or less makes `New` fail. A crashed relay's entries are claimed again after the lease |
| `SNODRA_EVENTS_CONSUMER_ENABLED` | `ConsumerEnabled` | true | every instance reads the subscriptions of the processors it has handlers for; a tool that only publishes turns it off |
| `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` | none | 5 | handler invocations per record, the first included (at least 1); after them the record becomes a dead letter ([Dead letters](#dead-letters)). The saga stage runs within these attempts; a record whose saga stage alone failed them all is logged and skipped |
| `SNODRA_STORE_INIT_SCHEMA` | none | true | `Start` applies or creates the message store's schema; `false` checks it instead, for a service that runs its own migrations |

Options with no variable: `Codec` (the payload codec, JSON by default), `Logger` (a `*slog.Logger`, `slog.Default`
by default), `Telemetry` (see [API](/docs/messaging/go/api/#telemetry)), `WithStore` and `WithEventStore` (the stores
themselves, see [Add-ons](#add-ons)) and, per call, `Timeout`, `SendRetry`, `NoRetry`, `RoutingKey`,
`Priority`, `Header`, `InitialCredit` and `MaxResults`.

### Dead letters

| Variable | Option | Default | Meaning |
|---|---|---|---|
| `SNODRA_EVENTS_DEAD_LETTER_MODE` | `DeadLetterMode` | `collection` | where a record a processor cannot handle goes: `collection` (the message store's dead letters), `event-store` (the event store's dead-letter source `<source>.dlt`, which needs a store with the `native-dead-letter` capability) or `log` (logged and skipped) |
| `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` | `DeadLetterRetention` | 2592000000 (30 days) | how long a collected letter is kept: the library writes its `ExpireAt` (the park time plus this) and the store's retention removes it, which also unblocks its key; at least 1000 (1 s) |

The mode's variable is `SNODRA_EVENTS_DEAD_LETTER_MODE`; the old `SNODRA_KAFKA_DEAD_LETTER_MODE` and the value `topic` are refused.

### Processor control and reset

There is no variable for the control state: it lives in the message store's processor-control port (`Control()`) and
every instance reads it at start and every 5 s. Its clocks are fixed, as the protocol gives them: a reset prepare
asks for a lease of at least 1 s, an executing reset renews it every 10 s (at most a third of it), an execute stops
itself after 120 s, a prepare waits at most 8 s from its arrival for the consumer to leave its subscription (the
handler of the record in hand is cancelled at 5 s; one still running at 8 s makes the prepare refuse
`CONTROL_REFUSAL_FAILED`, keeping the lock), a processor stays `FAILING` for 60 s after a
record exhausted its attempts, and dead-letter counts are sampled every 30 s (and after a park).

### Sagas, deadlines and external calls

| Variable | Option | Default | Meaning |
|---|---|---|---|
| `SNODRA_SAGAS_ENABLED` | `SagasEnabled` | true | `false` turns the sagas off: a saga registered with `HandleSaga` is not recorded, so no saga stage, dispatch relay or deadline scheduler runs and it needs no store |
| `SNODRA_SAGAS_MAX_ATTEMPTS` | `SagasMaxAttempts` | 5 | attempts of one (event, saga type), the first included, on a version conflict, a start-key duplicate or a handler error, before the event is parked in `saga_failures`; a conflict waits 200 ms doubling to 5 s (±20 %), a handler error gets at most 2 of the attempts, 50 ms apart; at least 1 |
| `SNODRA_SAGAS_RELAY_POLL_INTERVAL_MS` | `SagasRelay` (`PollInterval`) | 500 | how often the dispatch relay looks for sagas with a pending entry; at least 1 |
| `SNODRA_SAGAS_RELAY_LEASE_MS` | `SagasRelay` (`Lease`) | 30000 | how long one relay holds a saga's `seq` order before another instance may take it over: it is renewed before each entry and, while a command's send runs, every third of it, so it never lapses under a running send (after the relay stops, for 15 s at most); at least 1 |
| `SNODRA_SAGAS_RELAY_MAX_ATTEMPTS` | `SagasRelay` (`MaxAttempts`) | 10 | sends of one command before `EXHAUSTED`, and deliveries of one `SagaCommandFailed` notice before it is logged and dropped; at least 1 |
| `SNODRA_SAGAS_RELAY_INITIAL_BACKOFF_MS`, `SNODRA_SAGAS_RELAY_MAX_BACKOFF_MS` | `SagasRelay` (`InitialBackoff`, `MaxBackoff`) | 1000, 300000 | the wait before a command's second attempt, doubling up to the cap, each wait jittered by ±20 %; 0 is allowed |
| `SNODRA_SAGAS_RELAY_SEND_TIMEOUT_MS` | `SagasRelay` (`SendTimeout`) | 60000 | the longest one command send is waited for; a send with no answer by then is retried as a transient failure. A call through the hub also gets the hub's 11 s guard; at least 1 |
| `SNODRA_DEADLINES_POLL_INTERVAL_MS`, `SNODRA_DEADLINES_LEASE_MS` | `Deadlines` | 1000, 30000 | how often due deadlines are looked for, and how long a claimed deadline stays the claiming instance's before it may fire again; at least 1 |
| `SNODRA_EXTERNAL_CALLS_LEASE_MS` | `ExternalCallsLease` | 300000 (5 min) | how long an `IN_PROGRESS` adapter call may take before its outcome is unknown; it also bounds the record's own writes; at least 1 |

In code, a zero field of `SagasRelayConfig` and a zero argument of `Deadlines` keep the default; a negative one makes
`New` fail. The retentions of the sagas, the deadlines and the external calls are the message store's: its add-on's
`FromEnv` reads them ([SQL](#sql-sqlfromenv), [MongoDB](#mongodb-mongofromenv)). Two values have no setting: the
relay takes at most 100 sagas per poll and dispatches 4 at once.

A dispatch lease, a deadline claim and an external-call lease are timestamps one instance writes and another compares
with its own clock: keep the instances' clocks in step (NTP or the platform's time sync). See
[API](/docs/messaging/go/api/#sagas-and-deadlines) and
[API](/docs/messaging/go/api/#idempotent-external-calls) for what each setting bounds.

## Add-ons

The core reads the variables above. An add-on has a `FromEnv` of its own, and the service hands the result to the
add-on: `kafka.New(kafka.FromEnv())`, `sql.New(sql.FromEnv())`, `mongo.New(mongo.FromEnv())` and
`rabbitmq.New(rabbitmq.FromEnv())`. An add-on reads its variables only when the service calls its `FromEnv`; having
them in the environment changes nothing by itself. A value an add-on's `FromEnv` cannot read makes its `New` fail with
`snodra.ErrInvalid`, naming the variable, and a printed or logged
(`log/slog`) `rabbitmq.Config` or `kafka.Config` hides its passwords, while a `sql.Config` or `mongo.Config` shows of its connection
string only the scheme (`postgres://<hidden>`; `<hidden>` for a DSN without one), since any other part may carry a
secret. The store is then passed to `snodra.New` with `WithEventStore` or `WithStore`. A service needs one event store
and one message store; there is no classpath, so the choice is in code.

### Kafka (`kafka.FromEnv`)

| Variable | `kafka.Config` field | Default | Meaning |
|---|---|---|---|
| `SNODRA_KAFKA_BOOTSTRAP_SERVERS` | `BootstrapServers` | `broker:19092` | the brokers, `host:port` entries separated by commas |
| `SNODRA_KAFKA_SECURITY_PROTOCOL` | `SecurityProtocol` | none (franz-go's: plaintext) | `PLAINTEXT`, `SSL`, `SASL_PLAINTEXT` or `SASL_SSL`, in any case: whether the brokers are dialed with TLS and authenticated with SASL |
| `SNODRA_KAFKA_SASL_MECHANISM` | `SASLMechanism` | none | `PLAIN`, `SCRAM-SHA-256` or `SCRAM-SHA-512` (franz-go's `plain` and `scram`) |
| `SNODRA_KAFKA_SASL_USERNAME`, `SNODRA_KAFKA_SASL_PASSWORD`, `SNODRA_KAFKA_SASL_PASSWORD_FILE` | `SASLUsername`, `SASLPassword`, `SASLPasswordFile` | none | the SASL login; the file, read once by `New`, wins over the password; a user needs its password and the mechanism, a password its user |
| `SNODRA_KAFKA_TLS_CA_FILE` | `TLSCAFile` | none (the system's roots) | PEM CA certificates the brokers are verified against |
| `SNODRA_KAFKA_TLS_CLIENT_CERT_FILE`, `SNODRA_KAFKA_TLS_CLIENT_KEY_FILE` | `TLSClientCertFile`, `TLSClientKeyFile` | none | the client certificate and its key, PEM; each needs the other |
| `SNODRA_KAFKA_ADMIN_TIMEOUT_MS` | `AdminTimeout` | 10000 | the most one admin call, commit or offset read waits; positive |
| `SNODRA_KAFKA_STATUS_REFRESH_MS` | `StatusRefresh` | 1000 | how often a subscription refreshes the end offsets its lag is counted against; positive |
| `SNODRA_KAFKA_MAX_POLL_RECORDS` | `MaxPollRecords` | 100 | the most records one poll hands a subscription; at least 1 |

The security rows are the shared subset, mapped onto franz-go: the protocol and the TLS files onto
`kgo.DialTLSConfig`, the SASL fields onto `kgo.SASL`. Without a protocol the TLS files ask for TLS and a user for SASL;
a protocol the other rows contradict (a CA file with `PLAINTEXT`, a user with `SSL`, `SASL_SSL` without a user) makes
`New` fail. `Config.Options` is the pass-through, extra franz-go options for every client (a logger, a client id,
timeouts). A `kgo.Opt` cannot be read back, so `New` builds a client from the options alone (it connects to nothing)
and asks it: a subset row and the option for the same client setting, both set, make `New` fail naming both, even when
they agree. The TLS dial is one setting (the protocol, the CA file or the client pair, against `kgo.DialTLSConfig`,
`kgo.DialTLS` or `kgo.Dialer`), SASL another (the mechanism, the user or a password, and a protocol without SASL,
against `kgo.SASL`). The store sets the group, the topic, the reset offset, the group protocol, the partitioner and
the commit behavior itself. See [Kafka event store](/docs/add-ons/kafka-event-store/).

### SQL (`sql.FromEnv`)

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_STORE_SQL_URL` | required | the database: `postgres://user:password@host:port/database?params`, `postgresql://...`, `mysql://user:password@host:port/database?params`, or a native `go-sql-driver/mysql` DSN |
| `SNODRA_STORE_SQL_DIALECT` | from the URL's scheme | `postgresql` or `mysql`, in any case (`Config.Dialect`); set it when the URL does not say (a native MySQL DSN is recognized); another value, `postgres` included, makes `New` fail |
| `SNODRA_STORE_SQL_NOTIFY` | true | PostgreSQL (`Config.Notify`, on when nil): an append sends `pg_notify` in its transaction and the relay listens, so a commit wakes it at once; `false` (in code `Notify: new(false)`) polls. Turn it off behind PgBouncer in transaction mode. MySQL always polls |
| `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` | 60000 | how often the retention purge runs; `0` turns the purge off; a negative value makes `New` fail |

The retentions, each positive and each also in its unit form (`SNODRA_OUTBOX_RETENTION=7d`), are read by
`sql.FromEnv` and `mongo.FromEnv` alike; an unset or blank variable keeps the `Config` field's default:

| Variable | `Config` field | Default | What is deleted after it |
|---|---|---|---|
| `SNODRA_OUTBOX_RETENTION_MS` | `OutboxRetention` | 604800000 (7 days) | sent outbox entries |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` | `IdempotencyRetention` | 2592000000 (30 days) | processed-event markers |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS` | `ExternalCallsRetention` | 2592000000 (30 days) | external-call records, after their last update |
| `SNODRA_SAGAS_ENDED_RETENTION_MS` | `SagasEndedRetention` | 2592000000 (30 days) | ended sagas |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS` | `SagasDispatchRetention` | 604800000 (7 days) | dispatched saga entries |
| `SNODRA_SAGAS_FAILED_RETENTION_MS` | `SagasFailedRetention` | 2592000000 (30 days) | what failed for good: saga entries given up on and parked saga failures |
| `SNODRA_DEADLINES_RETENTION_MS` | `DeadlinesRetention` | 604800000 (7 days) | fired or cancelled deadlines |

The dead letters' retention is the core's `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` ([Dead letters](#dead-letters)).
Give every instance sharing a database the same retentions. See [SQL message store](/docs/add-ons/sql-message-store/).

### MongoDB (`mongo.FromEnv`)

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_STORE_MONGO_URI` | required | `mongodb://...` or `mongodb+srv://...`; the database must be a replica set (a single-node one is enough), because the store joins the service's transaction |
| `SNODRA_STORE_MONGO_DATABASE` | the database the URI names | the service's database, which holds the shared collections (`Config.Database`); optional when the URI names a database, and it wins when both name one; with neither, `New` fails |

`mongo.FromEnv` also reads the seven retention variables of the [SQL table](#sql-sqlfromenv) into the same
`mongo.Config` fields, with the same defaults (TTL indexes, capped at 2^31-1 seconds). A service that already owns a
`*mongo.Client` passes it to `mongo.NewWithClient` instead. See [MongoDB message store](/docs/add-ons/mongodb-message-store/).

### RabbitMQ Streams (`rabbitmq.FromEnv`)

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_RABBITMQ_HOSTS` | `rabbitmq` | the nodes to try first, `host` or `host:port`, comma-separated |
| `SNODRA_RABBITMQ_PORT` | 5552 (5551 with TLS) | the port of a host given without one |
| `SNODRA_RABBITMQ_VIRTUAL_HOST` | `/` | the virtual host; empty reads as `/` |
| `SNODRA_RABBITMQ_USERNAME`, `SNODRA_RABBITMQ_PASSWORD` | `guest` | the user and its password; the password is never logged |
| `SNODRA_RABBITMQ_PASSWORD_FILE` | none | a file holding the password (`Config.PasswordFile`), read once by `New` and trimmed; **it wins over the password**; a file that cannot be read or is empty makes `New` fail |
| `SNODRA_RABBITMQ_TLS` | false | `true` connects with TLS 1.2 or later, verified against `SNODRA_RABBITMQ_TLS_CA_FILE`; TLS without a CA makes `New` fail, so the store never connects to a node it cannot verify |
| `SNODRA_RABBITMQ_TLS_CA_FILE` | none | PEM CA certificates the nodes are verified against (`Config.TLSCAFile`), read once by `New`; not read without TLS. In code, `Config.TLS.RootCAs` is the alternative: setting both makes `New` fail |
| `SNODRA_RABBITMQ_LOAD_BALANCER` | false | the hosts are a load balancer (`Config.LoadBalancer`): a connection to a stream's leader is opened through the hosts until it lands on that node, as the broker advertises it, at most 32 connections |
| `SNODRA_RABBITMQ_MANAGEMENT_URL` | none | the management API's root (`http://rabbitmq:15672`, no credentials in it); setting it declares `replay`, and `rabbitmq.Open` checks the API once at startup |
| `SNODRA_RABBITMQ_MANAGEMENT_USERNAME`, `SNODRA_RABBITMQ_MANAGEMENT_PASSWORD` | the stream user's | the management API's own login |
| `SNODRA_RABBITMQ_MANAGEMENT_PASSWORD_FILE` | none | a file holding the management password, read once by `New` when the management URL is set; it wins over the management password |
| `SNODRA_RABBITMQ_MANAGEMENT_CA_FILE` | system roots | PEM CA certificates an `https` management API is verified against |
| `SNODRA_RABBITMQ_OFFSET_STORE_MESSAGES` | 10000 | a subscription stores its position every so many acknowledgements (`Config.OffsetStoreMessages`); at least 1 |
| `SNODRA_RABBITMQ_OFFSET_STORE_INTERVAL_MS` | 5000 | or this often, whichever comes first, and always when a partition moves away and at close (`Config.OffsetStoreInterval`); at least 1 |
| `SNODRA_RABBITMQ_CONFIRM_TIMEOUT_MS` | 30000 | the longest a publish waits for the broker's confirm (`Config.ConfirmTimeout`); a publish with no confirm by then fails and is retried; positive |
| `SNODRA_RABBITMQ_REQUEST_TIMEOUT_MS` | 10000 | the longest one request on a stream connection waits (`Config.RequestTimeout`); positive |
| `SNODRA_RABBITMQ_STATUS_REFRESH_MS` | 5000 | how often a subscription reads the end of each active partition, which its lag is counted against (`Config.StatusRefresh`), once every end is known (every 500 ms until then); positive |
| `SNODRA_RABBITMQ_MANAGEMENT_TIMEOUT_MS` | 5000 | the longest one management API request waits (`Config.ManagementTimeout`); positive |

Every duration also takes its unit form (`SNODRA_RABBITMQ_STATUS_REFRESH=5s`), never both; a boolean takes `on`/`off`
too, and a blank variable is unset. A printed or logged (`log/slog`) `Config` hides both passwords. See [RabbitMQ Streams event store](/docs/add-ons/rabbitmq-streams-event-store/).

## Event stores and message stores

An event store publishes the service's events and serves its processors' subscriptions; a message store holds the
outbox, the processed-event markers, the dead letters, the processor control state, the external-call records and the
saga records. The in-memory ones, `snodra.NewMemoryEventStore()` and `snodra.NewMemoryMessageStore()`, are for tests and
local runs: nothing survives the process, and `Start` warns once for each. A service that only handles commands,
queries and subscription queries needs neither store and starts without them; a saga needs both, even with no event
handler, and an idempotent command handler needs the message store only.

## Credentials

At most one kind of credential is used: a token, a JWT, or a client certificate. Setting two kinds is an error at
`New`. Everything here is opt-in and the hub decides: against a hub whose access control is off, the credentials are
ignored.

### Token

`snodra.Token` (or `SNODRA_SERVER_TOKEN`) sets the service's static token, sent in `Register.credentials.token` of
every stream to every hub and nowhere else. A blank token is none.

`snodra.TokenFile` (or `SNODRA_SERVER_TOKEN_FILE`) names a file holding the token, the way container secrets arrive
(`/run/secrets/...`). `New` fails when the file cannot be read or is empty. Later it is read again before every
connection and on every heartbeat of a registered stream; a changed token is sent to the hub as a credentials refresh.
A file that cannot be read or is empty later (a rotation caught half way) keeps the last token read. Prefer an atomic
swap: write a new file and rename it over the old one.

### Authenticating with a JWT

`snodra.JWT` registers the instance with an access token from a `TokenSource`; `snodra.NewClientCredentials` is the
usual source, an OAuth2 client-credentials grant (the client is authenticated with HTTP Basic, the request takes 10 s
at most and follows no redirect):

```go
app, err := snodra.New(
	snodra.ServiceName("orders-service"),
	snodra.HubAddress("hub.example.test:7000"),
	snodra.TLS(snodra.TLSConfig{}), // the system's roots
	snodra.JWT(snodra.NewClientCredentials(snodra.ClientCredentials{
		TokenURL:         "https://idp.example.test/oauth2/token",
		ClientSecretFile: "/run/secrets/orders-service-secret",
	})),
)
```

- The token is renewed before it expires: when a margin of a fifth of its lifetime is left, at least 5 s and at most
  half the lifetime (so at 80 % of a long lifetime, and at half of a 10 s one). A new token is sent once on every
  registered stream as a credentials refresh.
- A failed renewal keeps the token and is retried after 1 s, doubling up to 30 s.
- A stream the hub closes with `UNAUTHENTICATED` drops the token it presented, so the next one registers with a new
  token; `PERMISSION_DENIED` keeps it.
- When no token can be had, no stream is opened: `App.Ready` returns the failure as that connection's
  `RegistrationRejectedError`, `App.AuthStatus` shows it as `LastTokenError`, and the attempt is retried at the reconnect
  backoff. It is not a hub's refusal, so `App.Rejection` does not keep it.

### Authenticating with a client certificate (mTLS)

`snodra.ClientCertificate(certFile, keyFile)` makes the instance present a client certificate to the hubs. The leaf
must carry exactly one URI SAN `snodra://service/<name>` naming the service; `New` checks the pair. The files are read
at every connection and every 3 s: a renewed valid pair is rolled over to before the presented certificate expires,
one hub at a time, after a short random delay. A pair that cannot be used keeps the one presented.

### Credential status

`App.AuthStatus()` reports the credential for a health check, cheaply and at any time, and never holds a token, a
secret or a key:

| Field | What it is |
|---|---|
| `Kind` | `"none"`, `"token"`, `"jwt"` or `"certificate"` |
| `TokenExpiresAt` | the end of the access token the streams register with; zero before the first fetch and after a hub refused it |
| `LastTokenError` | why the last token fetch failed; empty when it gave a token |
| `TokenFetches` | the token source's answers since `New`, tokens and failures |
| `CredentialsRefreshesSent` | the credentials refreshes (a renewed token, a changed token file) written to registered streams |
| `CertificateFingerprint`, `CertificateNotAfter` | the client certificate presented last (before any stream, the one `New` read): the first 8 hex characters of its SHA-256, as the hub shows them, and its end |
| `CertificateRotations` | the renewed certificates presented since `New`, one per renewal |

### Credentials in logs

`AccessToken` and `ClientCredentials` hide their secrets when printed with `%v`, `%+v`, `%#v` or `%s`, and in
`log/slog`. Two things are not covered: `%p` and `%w`, which `fmt` rejects as bad verbs for these types and `go vet`
flags, and `encoding/json`, whose `json.Marshal` writes the exported secret fields (`AccessToken.Value`,
`ClientCredentials.ClientSecret`). Do not marshal these values.

### Rejections

A hub that refuses a `Register` (`ALREADY_EXISTS` for a type another service owns, `INVALID_ARGUMENT`,
`UNAUTHENTICATED`, `PERMISSION_DENIED`; `FAILED_PRECONDITION` for a contract that is live with another schema) is not
an outage: the instance keeps running and retries at the backoff cap (80 to 100 % of the maximum). `App.Rejection`
returns the latest refusal and is not cleared by a later acceptance; its `Hub` is the hub's id once that hub has
acknowledged a registration, else its address. `App.Ready` fails at once with a `RegistrationRejectedError` when a hub
that has not acknowledged the registration refuses it. Fix the token or the access rules and the next
attempt succeeds on its own. A `FAILED_PRECONDITION` says "a changed schema needs a new version": give the changed
message type a new `MessageVersion` ([Contracts and versions](/docs/messaging/go/api/#contracts-and-versions)). The
library declares contracts for every handled type, so the hub's `SNODRA_SERVER_CATALOG=off` is for libraries that
declare none, not for this one.

## Verifying forwarded tokens

With `snodra.JWKS` (or `SNODRA_JWKS_URL` and `SNODRA_ISSUER`) every forwarded token is checked, before a handler runs,
for its RS256 signature against the issuer's keys, its issuer and its expiry; a token that fails is answered
`UNAUTHENTICATED`, also when the keys cannot be fetched. Without it, no token is an identity: every caller is
anonymous, the token only goes on with the requests the handler sends, and registering a handler with a guard
(`RequireAuthenticated`, `RequireRole`, `RequireCaller`) is an error that also fails `Start` and `Run`. A header that is
not a bearer token, or a token that is not a signed JWS (unreadable, `alg: none`, an empty signature, an encrypted
token), is answered `UNAUTHENTICATED` with or without a JWKS.
