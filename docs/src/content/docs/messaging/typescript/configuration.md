---
title: "Configuration"
---

Every setting is a field of `AppSettings`. `settingsFromEnv()` reads the `SNODRA_*` variables, materialises every
default and validates every value; a field passed to `new App` wins over what the environment gave.

```ts
import { App, settingsFromEnv } from 'snodra-messaging';

// The SNODRA_* variables, every default materialised and every value validated.
const settings = settingsFromEnv();

// A field passed here wins over what the environment gave.
const app = new App({ ...settings, serviceName: 'orders-service', hubAddress: 'static://localhost:7000' });

// The defaults of a service whose environment says nothing but its name.
const minimal = new App({ serviceName: 'orders-service' });
```

`settingsFromEnv(env?)` takes the environment as an argument, `process.env` by default, which a test uses to read a
fixed record instead of the process's own variables.

## One name per setting

Each setting has exactly one environment name, `SNODRA_*`, and one code-level name, the `AppSettings` field (Kotlin's
camelCase property name). The environment name is the primary one: a deployment configures the service with it, and
the field is the alias a program uses. No second spelling of a setting is read. An old or removed variable is refused at
startup, naming the replacement, alone or beside its new name; none is read as a fallback.

A variable that is unset, or blank after trimming, changes nothing. Booleans accept `true`/`false`, `on`/`off`,
`yes`/`no` and `1`/`0`, in any letter case; anything else is a `ConfigurationError` naming the variable and its value.
An integer is a base-10 integer within its range (an optional leading minus sign for a field whose minimum is negative); a number is a finite decimal number (`2`, `2.0`, `1e3`) and at least its minimum, never a hexadecimal, binary or octal literal, `Infinity` or `NaN`. A duration is either
`<NAME>_MS=<integer>` (a whole number of milliseconds) or its unit form `<NAME>` with an integer and `ms`, `s`, `m`,
`h` or `d` (a bare integer is milliseconds); both forms set fails naming both, even when they agree, and ISO 8601 is
refused on the shared names. A map is one `key=value,key=value` string with keys keeping their case. A value that does
not parse, or is out of range, raises `ConfigurationError` naming the field and its variable, when the settings are
read.

The materialised `instanceId` is one id. Each `settingsFromEnv()` call generates a fresh UUID, so two apps built from
one call's object register as one instance and the hub replaces the first session: call it once per app, or give each
app its own `instanceId`.

### Durations

Durations are numbers of milliseconds in code (`outboxPollInterval`, `requestTimeout`, …). Every duration row below
also has a unit form: `SNODRA_OUTBOX_POLL_INTERVAL_MS` and `SNODRA_OUTBOX_POLL_INTERVAL=2s` set the same setting; the
`_MS` form takes no unit and the unit form takes one of `ms`, `s`, `m`, `h`, `d`. Both forms together fail the startup
naming both variables, even when the values agree (`SNODRA_OUTBOX_LEASE_MS=120000` with `SNODRA_OUTBOX_LEASE=2m`).

## Settings

| Variable | `AppSettings` field | Default | Meaning |
|---|---|---|---|
| `SNODRA_SERVICE_NAME` | `serviceName` | required | the hub `service_name`, the logical name of the service, for example `orders-service` |
| `SNODRA_INSTANCE_ID` | `instanceId` | a fresh UUID | the instance id, unique per process; a `Register` whose id is held by another session is refused |
| `SNODRA_SERVER_ADDRESS` | `hubAddress` | `static://snodra-server:7000` | the hubs: a comma-separated list of `host:port` targets (a `static://` prefix optional), or one `dns:///name:port` resolved again every 30 s ([Several hubs](/docs/messaging/typescript/api/#several-hubs)); `http://` and `https://` are refused; an absent variable is the default hub |
| `SNODRA_SERVER_ENABLED` | `hubEnabled` | `true` | whether the service connects to the hubs; `false` opens no stream and needs no address ([A service without a hub](#a-service-without-a-hub)) |
| `SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB` | `alwaysRouteThroughHub` | `false` | `true` sends every command and query through a hub, also one of a type this instance handles itself; refused when the app connects to no hub |
| `SNODRA_SERVER_MAX_CONCURRENT_HANDLERS` | `maxConcurrentHandlers` | `256` | handlers run at once, at least 1; also the permits offered to the hubs, split over them |
| `SNODRA_SERVER_LOAD_FACTOR` | `loadFactor` | `100` | `Register.load_factor`: this instance's relative capacity; not negative (`0` is allowed and the hub reads it as 100) |
| `SNODRA_SERVER_TAGS` | `tags` | none | `Register.tags`, one `key=value,key=value` string; keys keep their case |
| `SNODRA_SERVER_PRIORITIES` | `priorities` | none | default `Request.priority` per message type, `type=n,type=n` (32-bit integers, keys keep their case); unlisted types send 0, and a per-call `priority` wins |
| `SNODRA_SERVER_RECONNECT_BACKOFF_MIN_MS` | `reconnectBackoffMin` | `500` | the first wait between two attempts to reach a hub, at least 1 ms; unit form `SNODRA_SERVER_RECONNECT_BACKOFF_MIN` |
| `SNODRA_SERVER_RECONNECT_BACKOFF_MAX_MS` | `reconnectBackoffMax` | `5000` | the longest wait, at least the minimum; each wait is jittered by ±20 %, and a refused `Register` waits 80–100 % of it; unit form `SNODRA_SERVER_RECONNECT_BACKOFF_MAX` |
| `SNODRA_SERVER_REQUEST_TIMEOUT_MS` | `requestTimeout` | none (`0`) | the timeout of every `commands.send` / `queries.send` that sets none, sent as `Request.timeout_ms`; `0` or absent leaves the hub's own default. A per-call `timeoutMs` wins; unit form `SNODRA_SERVER_REQUEST_TIMEOUT` |
| `SNODRA_SERVER_RETRY_ENABLED` | `retry` | `false` | `true` builds the default retry policy from the four variables below; `false` leaves no retry unless a call sets one |
| `SNODRA_SERVER_RETRY_MAX_ATTEMPTS` | `RetryPolicy.maxAttempts` | `3` | attempts in all, the first included; at least 1, and 1 is no retry |
| `SNODRA_SERVER_RETRY_INITIAL_BACKOFF_MS` | `RetryPolicy.initialBackoffMs` | `100` | the wait before the second attempt, a finite number of milliseconds, not negative; unit form `_INITIAL_BACKOFF` |
| `SNODRA_SERVER_RETRY_MULTIPLIER` | `RetryPolicy.multiplier` | `2` | how much each further wait grows: a finite decimal number at least 1 (`2` or `2.0`; `+2`, `2.`, `.5` and `1e3` are decimal forms; hex, binary, `Infinity` and `NaN` are refused) |
| `SNODRA_SERVER_RETRY_MAX_BACKOFF_MS` | `RetryPolicy.maxBackoffMs` | `2000` | the cap of one wait, a finite number of milliseconds, not negative; unit form `_MAX_BACKOFF` |
| `SNODRA_SERVER_STATUS_INTERVAL_MS` | `statusInterval` | `5000` | how often every hub stream gets an `InstanceStatus`, which also goes out at once whenever the acknowledged hubs change; at least 1 ms; unit form `SNODRA_SERVER_STATUS_INTERVAL` |
| `SNODRA_SERVER_STREAM_CREDIT_TIMEOUT_MS` | `streamCreditTimeout` | `600000` | how long a streaming handler waits for the caller's credit before the stream ends with `TIMEOUT`; at least 1 ms; unit form `SNODRA_SERVER_STREAM_CREDIT_TIMEOUT` |
| `SNODRA_SERVER_MAX_SUBSCRIPTIONS` | `maxSubscriptions` | `1024` | the most subscription queries this instance serves at once; one more is `RESOURCE_EXHAUSTED`; at least 1 |
| `SNODRA_SERVER_TOKEN` | `token` | none | the static access token sent in `Register.credentials.token` on every stream; never logged |
| `SNODRA_SERVER_TOKEN_FILE` | `tokenFile` | none | a file holding the token, for mounted secrets; **wins over `token`**, surrounding whitespace ignored, read again at every connection and on every heartbeat |
| `SNODRA_SERVER_OAUTH2_TOKEN_URI` | `oauth2TokenUrl` | none | the OAuth2 token endpoint; turns the client-credentials grant on ([Credentials](#credentials)) |
| `SNODRA_SERVER_OAUTH2_CLIENT_ID` | `oauth2ClientId` | the service name | the OAuth2 client id |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET` | `oauth2ClientSecret` | none | the client secret; one of it and the file is required with the token URI |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET_FILE` | `oauth2ClientSecretFile` | none | a file holding the secret, **which wins** and is read at every fetch |
| `SNODRA_SERVER_OAUTH2_SCOPE` | `oauth2Scope` | none | the `scope` sent with the grant, space-separated |
| `SNODRA_SERVER_OAUTH2_CA_FILE` | `oauth2Ca` | the system's roots | PEM CA certificates trusted for the token endpoint, beside the system's |
| `SNODRA_SERVER_TLS_ENABLED` | `tls` | `false` | TLS towards the hub; a client certificate implies it |
| `SNODRA_SERVER_TLS_CA_FILE` | `tlsCa` | the system's roots | PEM CA certificates that sign the hub's certificate; needs TLS |
| `SNODRA_SERVER_TLS_SERVER_NAME` | `tlsServerName` | the dialled host | the name the hub's certificate must carry, also sent as SNI; needs TLS |
| `SNODRA_SERVER_TLS_CLIENT_CERT_FILE` | `clientCert` | none | a client certificate chain, PEM, leaf first, for mutual TLS; it is the credential and implies TLS |
| `SNODRA_SERVER_TLS_CLIENT_KEY_FILE` | `clientKey` | none | the client certificate's private key, PEM |
| `SNODRA_JWKS_URL` | `jwksUrl` | none | the issuer's signing keys; every forwarded token is verified against them ([Forwarded identity](#forwarded-identity)) |
| `SNODRA_ISSUER` | `issuer` | none | the `iss` a forwarded token must carry; required with `jwksUrl` |
| `SNODRA_SECURITY_ROLES_CLAIM` | `rolesClaim` | `roles` | where a token's roles are: a dotted path to a list of strings (`realm_access.roles`, `groups`), or `scope` for space-separated scopes |
| `SNODRA_SECURITY_FORWARD_JWT` | `forwardJwt` | `true` | whether a request sent while another is handled carries that request's `authorization` header on |
| `SNODRA_EVENTS_SOURCE` | `eventsSource` | `snodra.events` | the event store's source this service's events go to |
| `SNODRA_EVENTS_SUBSCRIPTION_PREFIX` | `subscriptionPrefix` | the service name | the prefix of every processor's subscription, `<prefix>.<processor>` |
| `SNODRA_OUTBOX_ENABLED` | `outboxEnabled` | `true` | whether this instance's outbox relay runs |
| `SNODRA_OUTBOX_POLL_INTERVAL_MS` | `outboxPollInterval` | `200` | the longest wait between two outbox claims, at least 1 ms; unit form `SNODRA_OUTBOX_POLL_INTERVAL` |
| `SNODRA_OUTBOX_BATCH_SIZE` | `outboxBatchSize` | `100` | the most outbox entries one claim returns, at least 1 |
| `SNODRA_OUTBOX_MAX_ATTEMPTS` | `outboxMaxAttempts` | `10` | the sends of one outbox entry in all before it is given up, at least 1 |
| `SNODRA_OUTBOX_LEASE_MS` | `outboxLease` | `120000` | how long a claim holds its entries; must be longer than one send (45 s); unit form `SNODRA_OUTBOX_LEASE` |
| `SNODRA_STORE_INIT_SCHEMA` | `storeInitSchema` | `true` | apply the message store's schema at start; `false` only checks it |
| `SNODRA_EVENTS_CONSUMER_ENABLED` | `consumerEnabled` | `true` | whether this instance reads its processors' subscriptions |
| `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` | `consumerMaxAttempts` | `5` | one record's handler attempts in all, at least 1 |
| `SNODRA_EVENTS_DEAD_LETTER_MODE` | `deadLetterMode` | `collection` | where a record its processor cannot handle goes: `collection` (the message store's dead letters), `event-store` (the event store's native dead-letter destination, which needs `native-dead-letter`) or `log`; the old value `topic` is refused naming `event-store` |
| `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` | `deadLetterRetention` | `2592000000` (30 days) | how long a letter parked in the message store's dead letters is kept; at least 1000 ms; unit form `SNODRA_EVENTS_DEAD_LETTER_RETENTION` |

Besides these and the [saga, deadline and retention settings](#saga-deadline-and-retention-settings) below, the core reads no other `SNODRA_*` variable. The four
store add-ons read their own variables — `SNODRA_KAFKA_*`, `SNODRA_RABBITMQ_*`, `SNODRA_STORE_SQL_*` and
`SNODRA_STORE_MONGO_*` — which [their pages](/docs/add-ons/) list; `SNODRA_STORE_INIT_SCHEMA` above is the core's and
applies to any message store. No `SNODRA_*` variable configures the shutdown: `shutdown()` uses the protocol's own
bounds.

### Old names

Every old name in the shared table ([Configuration](/docs/library-authors/configuration/#old-names)) is refused at
startup naming its replacement, alone or beside its new name — including the Kafka and SQL old names the core refuses
too, so a service on any add-on finds out: `SNODRA_RECONNECT_BACKOFF_MIN_MS`, `SNODRA_RECONNECT_BACKOFF_MAX_MS`,
`SNODRA_MAX_CONCURRENT_HANDLERS`, `SNODRA_SERVER_TLS`, `SNODRA_SERVER_TLS_CA`, `SNODRA_SERVER_TLS_CLIENT_CERT`,
`SNODRA_SERVER_TLS_CLIENT_KEY`, `SNODRA_SERVER_OAUTH2_CA`, `SNODRA_CONSUMER_ENABLED`,
`SNODRA_CONSUMER_MAX_ATTEMPTS`, `SNODRA_FORWARD_JWT`, `SNODRA_KAFKA_BOOTSTRAP`, `SNODRA_STORE_SQL_DRIVER`,
`SNODRA_KAFKA_TOPIC`, `SNODRA_KAFKA_DEAD_LETTER_MODE` and `SNODRA_KAFKA_DEAD_LETTER_RETENTION_MS`.

### Saga, deadline and retention settings

Since 0.4.0 the library parses and validates these settings. The saga event stage and dispatch relay use
the saga settings, and the deadline scheduler uses the deadline poll interval and lease. The
[idempotent adapters](/docs/messaging/typescript/api/#idempotent-adapters) use the external-call lease to
set the record's expiry and bound their waits for acquisition and settlement.

| Environment variable | `AppSettings` field | Default |
|---|---|---|
| `SNODRA_SAGAS_ENABLED` | `sagasEnabled` | `true` |
| `SNODRA_SAGAS_MAX_ATTEMPTS` | `sagasMaxAttempts` | `5` |
| `SNODRA_SAGAS_RELAY_POLL_INTERVAL_MS` (unit form `_POLL_INTERVAL`) | `sagasRelayPollInterval` | `500` ms |
| `SNODRA_SAGAS_RELAY_LEASE_MS` (unit form `_LEASE`) | `sagasRelayLease` | `30000` ms |
| `SNODRA_SAGAS_RELAY_MAX_ATTEMPTS` | `sagasRelayMaxAttempts` | `10` |
| `SNODRA_SAGAS_RELAY_INITIAL_BACKOFF_MS` (unit form `_INITIAL_BACKOFF`) | `sagasRelayInitialBackoff` | `1000` ms |
| `SNODRA_SAGAS_RELAY_MAX_BACKOFF_MS` (unit form `_MAX_BACKOFF`) | `sagasRelayMaxBackoff` | `300000` ms |
| `SNODRA_SAGAS_RELAY_SEND_TIMEOUT_MS` (unit form `_SEND_TIMEOUT`) | `sagasRelaySendTimeout` | `60000` ms |
| `SNODRA_DEADLINES_POLL_INTERVAL_MS` (unit form `_POLL_INTERVAL`) | `deadlinesPollInterval` | `1000` ms |
| `SNODRA_DEADLINES_LEASE_MS` (unit form `_LEASE`) | `deadlinesLease` | `30000` ms |
| `SNODRA_EXTERNAL_CALLS_LEASE_MS` (unit form `_LEASE`) | `externalCallsLease` | `300000` ms |

Attempt counts are integers from `1` to `4294967295`. Poll intervals and the send timeout are integers from `1` to
`2147483647` ms. Leases are positive safe integers, and either backoff can independently be zero; `sagasRelayLease`
must be longer than the 10 ms heartbeat floor (`1` to `10 ms` is refused naming the setting and its value, because
the heartbeat renews it every `max(lease / 3, 10 ms)`).

The dispatch relay uses the configured `sagasRelayLease` as it is; the same lease sets the notice reservation, the
relay limits notice handling to the first half of that reservation, and it checks the deadline before returning a
transaction for commit. A store whose `externalCallsRetention` is not longer than `externalCallsLease`, or whose
`sagasDispatchRetention` is not longer than `sagasRelayLease`, is refused when the app is built naming both settings
(the SQL and MongoDB stores supply those retentions, defaulting to 30 days and 7 days).

## Events and the outbox

An event needs a message store and an event store, passed to the app as objects, not settings:

```ts
import { App, MemoryEventStore, MemoryStore, settingsFromEnv } from 'snodra-messaging';

const app = new App(settingsFromEnv(), {
  store: new MemoryStore(),           // the outbox and the processed-event markers
  eventStore: new MemoryEventStore(), // where the relay publishes
});
```

`SNODRA_EVENTS_SOURCE` is the source the relay publishes to, and `SNODRA_EVENTS_SUBSCRIPTION_PREFIX` names the
subscriptions: a processor called `projections` reads `<prefix>.projections`, with the service name as the prefix when
the variable says nothing. `SNODRA_OUTBOX_ENABLED` and `SNODRA_EVENTS_CONSUMER_ENABLED` turn the relay and the consumer
off for one instance (a service that only publishes, or one that only consumes), and
`SNODRA_OUTBOX_POLL_INTERVAL_MS`, `SNODRA_OUTBOX_BATCH_SIZE`, `SNODRA_OUTBOX_MAX_ATTEMPTS` and
`SNODRA_OUTBOX_LEASE_MS` tune the relay. The lease must be longer than one send (45 s), so the smallest accepted lease
is above that; the defaults are in the table above and the rules are in
[Events](/docs/messaging/typescript/api/#events).

`SNODRA_STORE_INIT_SCHEMA` decides what `start()` does with a message store that implements `StoreLifecycle`: apply its
schema idempotently (true) or only check it. `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` is how many attempts one record's
handlers get before the record is parked as a dead letter, or logged and counted `failed` in the `log` mode.
`SNODRA_EVENTS_DEAD_LETTER_MODE` picks between the three modes and `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` says how
long a parked letter is kept ([Dead letters](/docs/messaging/typescript/api/#dead-letters)).

## The add-ons' own settings

Each store add-on reads its own variables and turns them into the config its factory takes; the core reads none of
them. The full tables are on the [add-ons pages](/docs/add-ons/); these are the entries that matter most:

| Add-on | Factory | Variables | The one that is required |
|---|---|---|---|
| Kafka | `kafka(kafkaConfigFromEnv())` | `SNODRA_KAFKA_BOOTSTRAP_SERVERS`, the shared security subset `SNODRA_KAFKA_SECURITY_PROTOCOL`, `SNODRA_KAFKA_SASL_*`, `SNODRA_KAFKA_TLS_*`, `SNODRA_KAFKA_ADMIN_TIMEOUT_MS`, `SNODRA_KAFKA_STATUS_REFRESH_MS`, `SNODRA_KAFKA_MAX_POLL_RECORDS`, and `KafkaConfig.options` for other librdkafka settings in code | none: `broker:19092` by default |
| RabbitMQ Streams | `rabbitmq(rabbitmqConfigFromEnv())` | `SNODRA_RABBITMQ_HOSTS`, `_PORT`, `_VIRTUAL_HOST`, `_USERNAME`, `_PASSWORD`, `_PASSWORD_FILE`, `_TLS`, `_TLS_CA_FILE`, `_LOAD_BALANCER`, `_OFFSET_STORE_MESSAGES`, `_OFFSET_STORE_INTERVAL_MS`, `_CONFIRM_TIMEOUT_MS`, `_REQUEST_TIMEOUT_MS`, `_STATUS_REFRESH_MS`, `_MANAGEMENT_URL`, `_MANAGEMENT_USERNAME`, `_MANAGEMENT_PASSWORD`, `_MANAGEMENT_PASSWORD_FILE`, `_MANAGEMENT_CA_FILE`, `_MANAGEMENT_TIMEOUT_MS` (durations also in their unit forms) | none: `rabbitmq:5552` by default; `_TLS_CA_FILE` with TLS |
| SQL | `sql(sqlConfigFromEnv())` | `SNODRA_STORE_SQL_URL`, `_DIALECT` (`postgresql` or `mysql`), `_NOTIFY`, `_PURGE_INTERVAL_MS` (unit form `_PURGE_INTERVAL`) and the seven retentions below (each with its unit form) | `SNODRA_STORE_SQL_URL` |
| MongoDB | `mongo(mongoConfigFromEnv())` | `SNODRA_STORE_MONGO_URI`, `_DATABASE` (optional when the URI names a database; set, it wins) and the seven retentions below (each with its unit form) | `SNODRA_STORE_MONGO_URI` |

Since 0.4.0 the SQL and MongoDB add-ons read the retentions every released store add-on reads, each a positive duration
with its unit form (`SNODRA_OUTBOX_RETENTION=7d`); a blank variable keeps the default. The SQL store purges by them
every `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` or its unit form (60000 by default; `0` turns the purge off; a negative
value is refused) and refuses the old `SNODRA_STORE_SQL_DRIVER` naming `SNODRA_STORE_SQL_DIALECT`; the MongoDB store
creates each TTL index from its retention in whole seconds, rounded down, refuses a retention above 2^31−1 seconds,
and every instance sharing a database needs the same values.

| Variable | `SqlConfig` / `MongoConfig` field | Default |
|---|---|---|
| `SNODRA_OUTBOX_RETENTION_MS` | `outboxRetention` | 7 days |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` | `idempotencyRetention` | 30 days |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS` | `externalCallsRetention` | 30 days |
| `SNODRA_SAGAS_ENDED_RETENTION_MS` | `sagasEndedRetention` | 30 days |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS` | `sagasDispatchRetention` | 7 days |
| `SNODRA_SAGAS_FAILED_RETENTION_MS` | `sagasFailedRetention` | 30 days |
| `SNODRA_DEADLINES_RETENTION_MS` | `deadlinesRetention` | 7 days |
| `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` (SQL only) | `purgeInterval` | 60000 ms |

On the SQL store, `purgeInterval` in code is milliseconds: absent or `0` keeps the 60 000 ms default, and a negative
value turns the purge off. The variable follows the shared duration rule: `SNODRA_STORE_SQL_PURGE_INTERVAL_MS=0` (or
its unit form `SNODRA_STORE_SQL_PURGE_INTERVAL=0ms`) turns the purge off, and a negative variable is refused.

An unset variable leaves its default, and a required one that is absent is refused when the store is built; a value the
add-on cannot read is refused with `ConfigurationError` (or `EventStoreInvalidError` for an event store) naming the
field or the variable — never a part of a URL or a password, which can hold a secret.

## Retry policy

Retries are opt-in. `SNODRA_SERVER_RETRY_ENABLED=true` builds one policy for every call that does not choose one, from
the four variables above; a call may take its own policy or switch the app's off:

```ts
import { App, RetryPolicy } from 'snodra-messaging';

const retried = new App({
  serviceName: 'orders-service',
  retry: new RetryPolicy({ maxAttempts: 3, initialBackoffMs: 100, multiplier: 2, maxBackoffMs: 2000 }),
});

const policy = new App({
  serviceName: 'orders-service',
  retry: { maxAttempts: 5, initialBackoffMs: 50, multiplier: 2, maxBackoffMs: 1000 },
});

const noRetry = new App({ serviceName: 'orders-service', retry: false });
```

`new RetryPolicy()` is the default policy — 3 attempts, 100 ms doubling to 2 s — and `maxAttempts: 1` is no retry.
The four policy variables are validated even while retry is off, so a typo in one is a startup error rather than a
surprise when retry is switched on. A per-call `retry` (a `RetryPolicy` or its options) wins over the app's, and
`retry: false` on a call turns the app's policy off for that call. The failures the policy retries are in
[Retries](/docs/messaging/typescript/api/#retries).

## TLS and mutual TLS

TLS is off by default. `SNODRA_SERVER_TLS_ENABLED=true` makes every hub connection TLS; `SNODRA_SERVER_TLS_CA_FILE`
names the CA that signs the hub's certificate (the system's roots when absent), and `SNODRA_SERVER_TLS_SERVER_NAME` the
name the certificate must carry, also sent as SNI.

`SNODRA_SERVER_TLS_CLIENT_CERT_FILE` and `SNODRA_SERVER_TLS_CLIENT_KEY_FILE` present a client certificate (mutual TLS).
The two go together, the certificate implies TLS, and its `snodra://service/<name>` URI SAN must name the service. The
certificate is the credential: it cannot be combined with a token or an OAuth2 grant.

The CA and the pair are read at startup and checked every 3 s. A pair that cannot be used at startup (unreadable or
empty files, a key that does not match the leaf, a certificate without exactly one `snodra://service/<name>` URI SAN
or naming another service, or an expired certificate) fails startup naming the setting. A changed pair is adopted
only when valid — the same checks, already valid (its `notBefore` passed) and not expired; an invalid candidate is
kept out, the last good pair stays, and it is logged at error once per distinct problem. An adopted pair counts one
rotation (`app.authStatus().certificateRotations` and `telemetry.certificateRotated()`). A warning (`process.emitWarning`,
code `SNODRA_TLS`) is emitted once per certificate when less than a tenth of its lifetime (at most 24 hours) is left
and no renewed pair has appeared. A connection due with a pair known to have expired is refused locally as
`UNAUTHENTICATED` and retried at the backoff, never dialled.

After adopting a new pair, the app waits once a random delay in `[0, min(30 s, a tenth of the time the current
certificate has left)]`, so replicas do not all leave at once, then rolls its hubs over one at a time: the hub
leaves the routing (the other live hubs are topped up in the permit split), gets the empty `Register`, drains its
in-flight calls and handlers for at most 10 s, closes the stream and reconnects at once with the renewed pair,
waiting at most 30 s for the ack; then the next hub rolls. A single hub stays in routing until it has drained. A roll
that does not complete within 30 s logs the failure and abandons that pair until the files change again, while the
other hubs keep the old pair. The hub's close of a certificate session at its `notAfter` is an ordinary reconnect at
the backoff floor, not a refusal. The CA is read again at every connection; a file caught half written keeps the last
good one.

A setting that needs TLS (`tlsCa`, `tlsServerName`) together with `tls` false is a `ConfigurationError`, and so is one
of `clientCert` and `clientKey` without the other. The older variable names (`SNODRA_SERVER_TLS`, `SNODRA_SERVER_TLS_CA`,
`SNODRA_SERVER_TLS_CLIENT_CERT`, `SNODRA_SERVER_TLS_CLIENT_KEY`) are refused naming their replacements.

## Credentials

One credential kind per app:

- **A static token.** `SNODRA_SERVER_TOKEN` goes in `Register.credentials.token` of every stream, the empty `Register`
  of the shutdown included. `SNODRA_SERVER_TOKEN_FILE` holds the same token in a file and wins over it; it is read
  again at every connection and on every heartbeat, so a rotated secret needs no restart.
- **An OAuth2 client-credentials grant.** `SNODRA_SERVER_OAUTH2_TOKEN_URI` and a client secret turn it on: the
  library fetches an access token before the first stream opens, sends it in `Register.credentials.jwt`, and renews it
  when a fifth of its lifetime is left (at least 5 s, at most half of it). A renewed token reaches the live stream as
  `ClientMessage.credentials`. A failed renewal keeps the current token and retries after 1 s, doubling to 30 s. One
  exchange is bounded at 10 s, follows no redirect, trusts the system's roots plus `SNODRA_SERVER_OAUTH2_CA_FILE`, and
  refuses an answer over 1 MiB. Only HTTP 200 is a success; another status fails carrying the endpoint's `error` and
  `error_description` when given, else the status. The answer must be a JSON object with a non-blank string
  `access_token`; a `token_type` other than Bearer (any case) is refused. `expires_in` must be a positive JSON number
  when present (a numeric string is refused): absent or `null`, the token lives 60 s and the library emits one
  `process.emitWarning` with code `SNODRA_CREDENTIALS`; a lifetime is capped at 10 years. A failure to get a token is
  kept as the connection's last `UNAUTHENTICATED` rejection while it is retried at the ordinary backoff.
- **A client certificate.** The pair of the [TLS section](#tls-and-mutual-tls) is the credential.

A token and an OAuth2 grant together, or either of them with a client certificate, is a `ConfigurationError`: the app
does not start. No credential is ever logged, and an error names the file or the endpoint, never the token or the
secret.

`app.authStatus()` reports the kind (`none`, `token`, `jwt` or `certificate`), an access token's expiry, the last fetch
failure, the fetch and refresh counts, and the client certificate's fingerprint, end and rotations. It never holds a
token, a secret or a key ([Identity](/docs/messaging/typescript/api/#identity)).

## Forwarded identity

The hub forwards the caller's `authorization` header untouched. With `SNODRA_JWKS_URL` and `SNODRA_ISSUER` every
forwarded token is verified — RS256, the `iss` claim, the expiry and an optional not-before (with a 60 s clock skew),
key selection by `kid` — before a handler runs, and `ctx.caller` carries its subject, roles and claims. The issuer is
required with the URL, and a URL that is not `http://` or `https://`, or that carries userinfo, is refused. The keys
are cached after the first load; a token whose `kid` the cache does not hold fetches again, at most once per 30 s
since the last fetch (a token arriving sooner is checked against the cached keys and fails). One fetch is bounded at
5 s and follows no redirect. A failed first load is tried again on the reconnect backoff, 500 ms doubling to 5 s;
until a load succeeds every token fails `UNAUTHENTICATED`.

`SNODRA_SECURITY_ROLES_CLAIM` says where the roles are: a dotted path to a list of strings, or `scope` for
space-separated scopes. `SNODRA_SECURITY_FORWARD_JWT` (true by default) decides whether a request sent while another
is handled carries that request's token on, so a downstream handler acts for the same user.

Without a JWKS no token is an identity: `ctx.caller` stays `undefined`, while a header that is not `Bearer <token>`
or a token that is not a signed JWS is still answered `UNAUTHENTICATED`. A guarded handler in such a service fails
`start()` with a `ConfigurationError` naming the handler.

## A service without a hub

`SNODRA_SERVER_ENABLED=false` opens no stream and registers nowhere. A command, a point query and a shared query of a
type this instance serves are answered in-process; a type it does not serve fails `NO_HANDLER`, and `scatterGather`,
`stream` and `subscribe` fail `NEVER_SENT` ([Requests answered in-process](/docs/messaging/typescript/api/#requests-answered-in-process)).

An explicitly empty `hubAddress` on the settings object means the same thing:
`new App({ serviceName: 'orders-service', hubAddress: '' })` is a service with no hub, while an absent or blank
`SNODRA_SERVER_ADDRESS` is the default hub.

`SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB=true` together with a hub turned off, or with no address, is a
`ConfigurationError` naming both settings: sending everything through a hub needs a hub. With a hub and the flag off,
a command or a non-shared point query of an own type is answered in-process, while a shared query and every multi-part
call go through the hub.

## Several hubs

`SNODRA_SERVER_ADDRESS=hub-1:7000,hub-2:7000` names fixed hubs; a `static://` prefix on each is accepted. One
`dns:///name:port` names a set of hubs resolved again every 30 s, and cannot be mixed with fixed targets. The routing,
the permit split and the failover are in [Several hubs](/docs/messaging/typescript/api/#several-hubs).

## Rejections

Every refusal of a `Register` — `ALREADY_EXISTS`, `INVALID_ARGUMENT`, `FAILED_PRECONDITION`, `UNAUTHENTICATED`,
`PERMISSION_DENIED` — is retried at 80–100 % of the reconnect cap, and the registration attempt stays alive. A stream
closed with one of these codes after its acknowledgement is a refusal too. The reason stays readable through
`app.rejection()`, and `app.ready()` reports it as `Rejected`, or `ContractRejected` for a schema conflict, while the
connection keeps retrying. A stream the hub closes with `UNAUTHENTICATED` retires the
token it presented, so the next attempt registers with a new one; `PERMISSION_DENIED` keeps it.
