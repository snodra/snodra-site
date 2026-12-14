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
const app = new App({ ...settings, service: 'orders-service', address: 'static://localhost:7000' });

// The defaults of a service whose environment says nothing but its name.
const minimal = new App({ service: 'orders-service' });
```

`settingsFromEnv(env?)` takes the environment as an argument, `process.env` by default, which a test uses to read a
fixed record instead of the process's own variables.

## One name per setting

Each setting has exactly one environment name, `SNODRA_*`, and one code-level name, the `AppSettings` field. The
environment name is the primary one: a deployment configures the service with it, and the field is the alias a
program uses. No second spelling of a setting is read.

A variable that is unset, or blank after trimming, changes nothing. Flags accept `true`, `1`, `yes`, `false`, `0` and
`no`, in any letter case; anything else is a `ConfigurationError`. An integer is digits only, within its range; a
number is finite and at least its minimum. A value that does not parse, or is out of range, raises
`ConfigurationError` naming the field and its variable, when the settings are read.

The materialised `instance` is one id. Each `settingsFromEnv()` call generates a fresh UUID, so two apps built from
one call's object register as one instance and the hub replaces the first session: call it once per app, or give each
app its own `instance`.

## Settings

| Variable | `AppSettings` field | Default | Meaning |
|---|---|---|---|
| `SNODRA_SERVICE_NAME` | `service` | required | the hub `service_name`, the logical name of the service, for example `orders-service` |
| `SNODRA_INSTANCE_ID` | `instance` | a fresh UUID | the instance id, unique per process; a `Register` whose id is held by another session is refused |
| `SNODRA_SERVER_ADDRESS` | `address` | `static://snodra-server:7000` | the hubs: a comma-separated list of `host:port` targets (a `static://` prefix optional), or one `dns:///name:port` resolved again every 30 s ([Several hubs](/docs/messaging/typescript/api/#several-hubs)); an absent variable is the default hub |
| `SNODRA_SERVER_ENABLED` | `hubEnabled` | `true` | whether the service connects to the hubs; `false` opens no stream and needs no address ([A service without a hub](#a-service-without-a-hub)) |
| `SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB` | `alwaysRouteThroughHub` | `false` | `true` sends every command and query through a hub, also one of a type this instance handles itself; refused when the app connects to no hub |
| `SNODRA_MAX_CONCURRENT_HANDLERS` | `maxConcurrentHandlers` | `256` | handlers run at once, at least 1; also the permits offered to the hubs, split over them |
| `SNODRA_RECONNECT_BACKOFF_MIN_MS` | `reconnectBackoffMinMs` | `500` | the first wait between two attempts to reach a hub, at least 1 ms |
| `SNODRA_RECONNECT_BACKOFF_MAX_MS` | `reconnectBackoffMaxMs` | `5000` | the longest wait, at least the minimum; each wait is jittered by ±20 %, and a refused `Register` waits 80–100 % of it |
| `SNODRA_SERVER_REQUEST_TIMEOUT_MS` | `requestTimeoutMs` | none (`0`) | the timeout of every `send` and `query` that sets none, sent as `Request.timeout_ms`; `0` or absent leaves the hub's own default. A per-call `timeoutMs` wins |
| `SNODRA_SERVER_RETRY_ENABLED` | `retry` | none | `true` builds the default retry policy from the four variables below; `false` leaves no retry unless a call sets one |
| `SNODRA_SERVER_RETRY_MAX_ATTEMPTS` | `RetryPolicy.maxAttempts` | `3` | attempts in all, the first included; at least 1, and 1 is no retry |
| `SNODRA_SERVER_RETRY_INITIAL_BACKOFF_MS` | `RetryPolicy.initialBackoffMs` | `100` | the wait before the second attempt, a finite number of milliseconds, not negative |
| `SNODRA_SERVER_RETRY_MULTIPLIER` | `RetryPolicy.multiplier` | `2` | how much each further wait grows, a finite number of at least 1 |
| `SNODRA_SERVER_RETRY_MAX_BACKOFF_MS` | `RetryPolicy.maxBackoffMs` | `2000` | the cap of one wait, a finite number of milliseconds, not negative |
| `SNODRA_SERVER_STATUS_INTERVAL_MS` | `statusIntervalMs` | `5000` | how often every hub stream gets an `InstanceStatus`, which also goes out at once whenever the acknowledged hubs change; at least 1 ms |
| `SNODRA_SERVER_STREAM_CREDIT_TIMEOUT_MS` | `streamCreditTimeoutMs` | `600000` | how long a streaming handler waits for the caller's credit before the stream ends with `TIMEOUT`; at least 1 ms |
| `SNODRA_SERVER_MAX_SUBSCRIPTIONS` | `maxSubscriptions` | `1024` | the most subscription queries this instance serves at once; one more is `RESOURCE_EXHAUSTED`; at least 1 |
| `SNODRA_SERVER_TOKEN` | `token` | none | the static access token sent in `Register.credentials.token` on every stream; never logged |
| `SNODRA_SERVER_TOKEN_FILE` | `tokenFile` | none | a file holding the token, for mounted secrets; **wins over `token`**, surrounding whitespace ignored, read again at every connection and on every heartbeat |
| `SNODRA_SERVER_OAUTH2_TOKEN_URI` | `oauth2TokenUrl` | none | the OAuth2 token endpoint; turns the client-credentials grant on ([Credentials](#credentials)) |
| `SNODRA_SERVER_OAUTH2_CLIENT_ID` | `oauth2ClientId` | the service name | the OAuth2 client id |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET` | `oauth2ClientSecret` | none | the client secret; one of it and the file is required with the token URI |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET_FILE` | `oauth2ClientSecretFile` | none | a file holding the secret, **which wins** and is read at every fetch |
| `SNODRA_SERVER_OAUTH2_SCOPE` | `oauth2Scope` | none | the `scope` sent with the grant, space-separated |
| `SNODRA_SERVER_OAUTH2_CA` | `oauth2Ca` | the system's roots | PEM CA certificates trusted for the token endpoint, beside the system's |
| `SNODRA_SERVER_TLS` | `tls` | `false` | TLS towards the hub; a client certificate implies it |
| `SNODRA_SERVER_TLS_CA` | `tlsCa` | the system's roots | PEM CA certificates that sign the hub's certificate; needs TLS |
| `SNODRA_SERVER_TLS_SERVER_NAME` | `tlsServerName` | the dialled host | the name the hub's certificate must carry, also sent as SNI; needs TLS |
| `SNODRA_SERVER_TLS_CLIENT_CERT` | `clientCert` | none | a client certificate chain, PEM, leaf first, for mutual TLS; it is the credential and implies TLS |
| `SNODRA_SERVER_TLS_CLIENT_KEY` | `clientKey` | none | the client certificate's private key, PEM |
| `SNODRA_JWKS_URL` | `jwksUrl` | none | the issuer's signing keys; every forwarded token is verified against them ([Forwarded identity](#forwarded-identity)) |
| `SNODRA_ISSUER` | `issuer` | none | the `iss` a forwarded token must carry; required with `jwksUrl` |
| `SNODRA_SECURITY_ROLES_CLAIM` | `rolesClaim` | `roles` | where a token's roles are: a dotted path to a list of strings (`realm_access.roles`, `groups`), or `scope` for space-separated scopes |
| `SNODRA_FORWARD_JWT` | `forwardJwt` | `true` | whether a request sent while another is handled carries that request's `authorization` header on |
| `SNODRA_EVENTS_SOURCE` | `eventsSource` | `snodra.events` | the event store's source this service's events go to |
| `SNODRA_EVENTS_SUBSCRIPTION_PREFIX` | `subscriptionPrefix` | the service name | the prefix of every processor's subscription, `<prefix>.<processor>` |
| `SNODRA_OUTBOX_ENABLED` | `outboxEnabled` | `true` | whether this instance's outbox relay runs |
| `SNODRA_OUTBOX_POLL_INTERVAL_MS` | `outboxPollIntervalMs` | `200` | the longest wait between two outbox claims, at least 1 ms |
| `SNODRA_OUTBOX_BATCH_SIZE` | `outboxBatchSize` | `100` | the most outbox entries one claim returns, at least 1 |
| `SNODRA_OUTBOX_MAX_ATTEMPTS` | `outboxMaxAttempts` | `10` | the sends of one outbox entry in all before it is given up, at least 1 |
| `SNODRA_OUTBOX_LEASE_MS` | `outboxLeaseMs` | `120000` | how long a claim holds its entries; must be longer than one send (45 s) |
| `SNODRA_STORE_INIT_SCHEMA` | `storeInitSchema` | `true` | apply the message store's schema at start; `false` only checks it |
| `SNODRA_CONSUMER_ENABLED` | `consumerEnabled` | `true` | whether this instance reads its processors' subscriptions |
| `SNODRA_CONSUMER_MAX_ATTEMPTS` | `consumerMaxAttempts` | `5` | one record's handler attempts in all, at least 1 |
| `SNODRA_EVENTS_DEAD_LETTER_MODE` | `deadLetterMode` | `collection` | where a record its processor cannot handle goes: `collection` (the message store's dead letters), `event-store` (the event store's native dead-letter destination, which needs `native-dead-letter`) or `log` |
| `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` | `deadLetterRetentionMs` | `2592000000` (30 days) | how long a letter parked in the message store's dead letters is kept; at least 1000 ms |

Besides these and the [level-4 settings](#level-4-settings) below, the core reads no other `SNODRA_*` variable. `SNODRA_SERVER_LOAD_FACTOR`,
`SNODRA_SERVER_TAGS` and `SNODRA_SERVER_PRIORITIES` remain deferred. The four store add-ons read their own variables —
`SNODRA_KAFKA_*`, `SNODRA_RABBITMQ_*`, `SNODRA_STORE_SQL_*` and `SNODRA_STORE_MONGO_*` — which
[their pages](/docs/add-ons/) list; `SNODRA_STORE_INIT_SCHEMA` above is the core's and applies to any message store. No
`SNODRA_*` variable configures the shutdown: `stop()` uses the protocol's own bounds.

### Level-4 settings

Since 0.4.0 the library parses and validates these settings. The saga event stage and dispatch relay use
the saga settings, and the deadline scheduler uses the deadline poll interval and lease. The
[idempotent adapters](/docs/messaging/typescript/api/#idempotent-adapters) use the external-call lease to
set the record's expiry and bound their waits for acquisition and settlement.

| Environment variable | `AppSettings` field | Default |
|---|---|---|
| `SNODRA_SAGAS_ENABLED` | `sagasEnabled` | `true` |
| `SNODRA_SAGAS_MAX_ATTEMPTS` | `sagaMaxAttempts` | `5` |
| `SNODRA_SAGAS_RELAY_POLL_INTERVAL_MS` | `sagaRelayPollIntervalMs` | `500` ms |
| `SNODRA_SAGAS_RELAY_LEASE_MS` | `sagaRelayLeaseMs` | `30000` ms |
| `SNODRA_SAGAS_RELAY_MAX_ATTEMPTS` | `sagaRelayMaxAttempts` | `10` |
| `SNODRA_SAGAS_RELAY_INITIAL_BACKOFF_MS` | `sagaRelayInitialBackoffMs` | `1000` ms |
| `SNODRA_SAGAS_RELAY_MAX_BACKOFF_MS` | `sagaRelayMaxBackoffMs` | `300000` ms |
| `SNODRA_SAGAS_RELAY_SEND_TIMEOUT_MS` | `sagaRelaySendTimeoutMs` | `60000` ms |
| `SNODRA_DEADLINES_POLL_INTERVAL_MS` | `deadlinePollIntervalMs` | `1000` ms |
| `SNODRA_DEADLINES_LEASE_MS` | `deadlineLeaseMs` | `30000` ms |
| `SNODRA_EXTERNAL_CALLS_LEASE_MS` | `externalCallLeaseMs` | `300000` ms |

Attempt counts are integers from `1` to `4294967295`. Poll intervals and the send timeout are integers from `1` to
`2147483647` ms. Leases are positive safe integers, and either backoff can independently be zero.

The dispatch relay uses an effective lease of at least `30` ms, even if configured lower, so its first renewal
is due before expiry. The same effective duration sets the notice reservation. The relay limits notice handling
to the first half of that reservation and checks the deadline before returning a transaction for commit.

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
the variable says nothing. `SNODRA_OUTBOX_ENABLED` and `SNODRA_CONSUMER_ENABLED` turn the relay and the consumer off
for one instance (a service that only publishes, or one that only consumes), and
`SNODRA_OUTBOX_POLL_INTERVAL_MS`, `SNODRA_OUTBOX_BATCH_SIZE`, `SNODRA_OUTBOX_MAX_ATTEMPTS` and
`SNODRA_OUTBOX_LEASE_MS` tune the relay. The lease must be longer than one send (45 s), so the smallest accepted lease
is above that; the defaults are in the table above and the rules are in
[Events](/docs/messaging/typescript/api/#events).

`SNODRA_STORE_INIT_SCHEMA` decides what `start()` does with a message store that implements `StoreLifecycle`: apply its
schema idempotently (true) or only check it. `SNODRA_CONSUMER_MAX_ATTEMPTS` is how many attempts one record's handlers
get before the record is parked as a dead letter, or logged and counted `failed` in the `log` mode.
`SNODRA_EVENTS_DEAD_LETTER_MODE` picks between the three modes and `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` says how
long a parked letter is kept ([Dead letters](/docs/messaging/typescript/api/#dead-letters)).

## The add-ons' own settings

Each store add-on reads its own variables and turns them into the config its factory takes; the core reads none of
them. The full tables are on the [add-ons pages](/docs/add-ons/); these are the entries that matter most:

| Add-on | Factory | Variables | The one that is required |
|---|---|---|---|
| Kafka | `kafka(kafkaConfigFromEnv())` | `SNODRA_KAFKA_BOOTSTRAP` (and the fields of `KafkaConfig`; since 0.4.0, its `options` carry TLS and SASL in librdkafka's names, set in code) | none: `kafka:19092` by default |
| RabbitMQ Streams | `rabbitmq(rabbitmqConfigFromEnv())` | `SNODRA_RABBITMQ_HOSTS`, `_PORT`, `_VIRTUAL_HOST`, `_USERNAME`, `_PASSWORD`, `_PASSWORD_FILE`, `_TLS`, `_TLS_CA_FILE`, `_LOAD_BALANCER`, `_OFFSET_STORE_MESSAGES`, `_OFFSET_STORE_INTERVAL_MS`, `_CONFIRM_TIMEOUT_MS`, `_MANAGEMENT_URL`, `_MANAGEMENT_USERNAME`, `_MANAGEMENT_PASSWORD`, `_MANAGEMENT_PASSWORD_FILE`, `_MANAGEMENT_CA_FILE` | none: `rabbitmq:5552` by default; `_TLS_CA_FILE` with TLS |
| SQL | `sql(sqlConfigFromEnv())` | `SNODRA_STORE_SQL_URL`, `_DRIVER`, `_NOTIFY` (since 0.4.0 also `_PURGE_INTERVAL_MS` and the seven retentions below) | `SNODRA_STORE_SQL_URL` |
| MongoDB | `mongo(mongoConfigFromEnv())` | `SNODRA_STORE_MONGO_URI`, `_DATABASE` (since 0.4.0 also the seven retentions below) | both |

Since 0.4.0 the SQL and MongoDB add-ons read the retentions every released store add-on
reads, each a positive whole number of milliseconds; a blank variable keeps the default. The SQL store purges by them
every `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` (60000 by default; 0 or negative turns the purge off); the MongoDB store
creates each TTL index from its retention in whole seconds, rounded down, and every instance sharing a database needs
the same values.

| Variable | `SqlConfig` / `MongoConfig` field | Default |
|---|---|---|
| `SNODRA_OUTBOX_RETENTION_MS` | `outboxRetentionMs` | 7 days |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` | `idempotencyRetentionMs` | 30 days |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS` | `externalCallsRetentionMs` | 30 days |
| `SNODRA_SAGAS_ENDED_RETENTION_MS` | `sagasEndedRetentionMs` | 30 days |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS` | `sagasDispatchRetentionMs` | 7 days |
| `SNODRA_SAGAS_FAILED_RETENTION_MS` | `sagasFailedRetentionMs` | 30 days |
| `SNODRA_DEADLINES_RETENTION_MS` | `deadlinesRetentionMs` | 7 days |
| `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` (SQL only) | `purgeIntervalMs` | 60000 ms |

An unset variable leaves its default, and a required one that is absent is refused when the store is built; a value the
add-on cannot read is refused with `ConfigurationError` (or `EventStoreInvalidError` for an event store) naming the
field or the variable — never a part of a URL or a password, which can hold a secret.

## Retry policy

Retries are opt-in. `SNODRA_SERVER_RETRY_ENABLED=true` builds one policy for every call that does not choose one, from
the four variables above; a call may take its own policy or switch the app's off:

```ts
import { App, RetryPolicy } from 'snodra-messaging';

const retried = new App({
  service: 'orders-service',
  retry: new RetryPolicy({ maxAttempts: 3, initialBackoffMs: 100, multiplier: 2, maxBackoffMs: 2000 }),
});

const policy = new App({
  service: 'orders-service',
  retry: { maxAttempts: 5, initialBackoffMs: 50, multiplier: 2, maxBackoffMs: 1000 },
});

const noRetry = new App({ service: 'orders-service', retry: false });
```

`new RetryPolicy()` is the default policy — 3 attempts, 100 ms doubling to 2 s — and `maxAttempts: 1` is no retry.
The four policy variables are validated even while retry is off, so a typo in one is a startup error rather than a
surprise when retry is switched on. A per-call `retry` (a `RetryPolicy` or its options) wins over the app's, and
`retry: false` on a call turns the app's policy off for that call. The failures the policy retries are in
[Retries](/docs/messaging/typescript/api/#retries).

## TLS and mutual TLS

TLS is off by default. `SNODRA_SERVER_TLS=true` makes every hub connection TLS; `SNODRA_SERVER_TLS_CA` names the CA
that signs the hub's certificate (the system's roots when absent), and `SNODRA_SERVER_TLS_SERVER_NAME` the name the
certificate must carry, also sent as SNI.

`SNODRA_SERVER_TLS_CLIENT_CERT` and `SNODRA_SERVER_TLS_CLIENT_KEY` present a client certificate (mutual TLS). The two
go together, the certificate implies TLS, and its `snodra://service/<name>` URI SAN must name the service. The
certificate is the credential: it cannot be combined with a token or an OAuth2 grant.

The CA and the pair are read at every connection. The heartbeat notices when the pair's files changed: a changed
fingerprint counts one rotation (`app.authStatus()` and `telemetry.certificateRotated()`), the live streams are
closed, and the reconnect presents the renewed pair before the old certificate's `notAfter`, without a restart. A
file caught half written keeps the last good pair. The hub's close of a certificate session at its `notAfter` is an
ordinary reconnect at the backoff floor, not a refusal.

A setting that needs TLS (`tlsCa`, `tlsServerName`) together with `tls` false is a `ConfigurationError`, and so is one
of `clientCert` and `clientKey` without the other.

## Credentials

One credential kind per app:

- **A static token.** `SNODRA_SERVER_TOKEN` goes in `Register.credentials.token` of every stream, the empty `Register`
  of the shutdown included. `SNODRA_SERVER_TOKEN_FILE` holds the same token in a file and wins over it; it is read
  again at every connection and on every heartbeat, so a rotated secret needs no restart.
- **An OAuth2 client-credentials grant.** `SNODRA_SERVER_OAUTH2_TOKEN_URI` and a client secret turn it on: the
  library fetches an access token before the first stream opens, sends it in `Register.credentials.jwt`, and renews it
  when a fifth of its lifetime is left (at least 5 s, at most half of it). A renewed token reaches the live stream as
  `ClientMessage.credentials`. The exchange is bounded at 10 s, trusts the system's roots plus `SNODRA_SERVER_OAUTH2_CA`,
  and a failure to get a token is kept as the connection's last `UNAUTHENTICATED` rejection while it is retried at the
  ordinary backoff.
- **A client certificate.** The pair of the [TLS section](#tls-and-mutual-tls) is the credential.

A token and an OAuth2 grant together, or either of them with a client certificate, is a `ConfigurationError`: the app
does not start. No credential is ever logged, and an error names the file or the endpoint, never the token or the
secret.

`app.authStatus()` reports the kind (`none`, `token`, `jwt` or `certificate`), an access token's expiry, the last fetch
failure, the fetch and refresh counts, and the client certificate's fingerprint, end and rotations. It never holds a
token, a secret or a key ([Identity](/docs/messaging/typescript/api/#identity)).

## Forwarded identity

The hub forwards the caller's `authorization` header untouched. With `SNODRA_JWKS_URL` and `SNODRA_ISSUER` every
forwarded token is verified — RS256, the `iss` claim and the expiry, key selection by `kid` — before a handler runs,
and `ctx.caller` carries its subject, roles and claims. The issuer is required with the URL, and a URL that is not
`http://` or `https://`, or that carries userinfo, is refused.

`SNODRA_SECURITY_ROLES_CLAIM` says where the roles are: a dotted path to a list of strings, or `scope` for
space-separated scopes. `SNODRA_FORWARD_JWT` (true by default) decides whether a request sent while another is handled
carries that request's token on, so a downstream handler acts for the same user.

Without a JWKS no token is an identity: `ctx.caller` stays `undefined`, while a header that is not `Bearer <token>`
or a token that is not a signed JWS is still answered `UNAUTHENTICATED`. A guarded handler in such a service fails
`start()` with a `ConfigurationError` naming the handler.

## A service without a hub

`SNODRA_SERVER_ENABLED=false` opens no stream and registers nowhere. A command, a point query and a shared query of a
type this instance serves are answered in-process; a type it does not serve fails `NO_HANDLER`, and `gather`,
`stream` and `subscribe` fail `NEVER_SENT` ([Requests answered in-process](/docs/messaging/typescript/api/#requests-answered-in-process)).

An explicitly empty `address` on the settings object means the same thing: `new App({ service: 'orders-service', address: '' })`
is a service with no hub, while an absent or blank `SNODRA_SERVER_ADDRESS` is the default hub.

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
closed with one of these codes after its acknowledgement is a refusal too. The reason stays readable through `app.rejection()`, and `app.ready()` reports it as `Rejected`, or `ContractRejected` for
a schema conflict, while the connection keeps retrying. A stream the hub closes with `UNAUTHENTICATED` retires the
token it presented, so the next attempt registers with a new one; `PERMISSION_DENIED` keeps it.
