---
title: "Configuration"
---

## Configuration

A Kotlin service is configured with the environment variables every official library reads, the same in Kotlin, Rust,
Go, Python and TypeScript ([Configuration](/docs/library-authors/configuration/) is the full list, with the value formats):

```bash
SNODRA_SERVICE_NAME=workouts                       # event processors' subscriptions, event source, hub registration
SNODRA_SERVER_ADDRESS=static://snodra-server:7000
SNODRA_KAFKA_BOOTSTRAP_SERVERS=broker:19092
SNODRA_STORE_MONGO_URI=mongodb://mongo:27017/workouts
SNODRA_ISSUER=https://auth.example/realms/snodra
```

The Spring properties are Kotlin's own form of the same settings, for `application.yaml` (and through Spring's relaxed
binding, `SNODRA_MESSAGING_HUB_ADDRESS`). `type-prefix` has no shared variable: only Kotlin derives wire type names from
class names.

```yaml
snodra:
  messaging:
    service-name: workouts          # SNODRA_SERVICE_NAME
    type-prefix: workouts           # wire type prefix for classes without @MessageType
    hub:
      address: static://snodra-server:7000
    kafka:
      bootstrap-servers: broker:19092
spring:
  mongodb:
    uri: mongodb://mongo:27017/workouts   # Spring Boot 4 key; spring.data.mongodb.uri is no longer bound
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://auth.example/realms/snodra
```

The `issuer-uri` is only needed when the service also serves HTTP, verifies forwarded tokens, or has a handler with
`@RequiresAuthentication`, which cannot start without a `JwtDecoder` (see [Security](#security)); Kafka-only tools and
services behind the hub without such a handler start without any security configuration.

### How the variables are read

- **One variable per setting.** The table below gives each setting's shared variable and its Spring property (relative to
  `snodra.messaging.`). The variable sets the property; when both are set, to different values, the startup fails naming
  both (the values are compared after parsing: `SNODRA_OUTBOX_POLL_INTERVAL_MS=200` and `outbox.poll-interval: 200ms` agree).
- **Durations.** A duration's variable ends `_MS` and takes whole milliseconds (`SNODRA_OUTBOX_LEASE_MS=120000`); the name
  without `_MS` takes an integer and a unit, `ms`, `s`, `m`, `h` or `d` (`SNODRA_OUTBOX_LEASE=2m`; a bare integer is
  milliseconds). Both forms set fail the startup naming both, even when they agree. `PT5S` is refused on the shared
  variables; the Spring properties keep every format of Spring's binding, ISO-8601 included.
- **Booleans** are `true`/`false`, `on`/`off`, `yes`/`no` or `1`/`0`, in any case; anything else fails the startup.
- **Blank is unset.** `SNODRA_SERVER_TLS_ENABLED=` leaves the default.
- **Maps** are one string: `SNODRA_SERVER_TAGS=zone=eu-1,tier=gold`, `SNODRA_SERVER_PRIORITIES=orders.PlaceOrder=5,orders.Cancel=1`;
  keys keep their case (Spring's own map binding lower-cases keys read from the environment).
- **Old names are refused**, naming their replacement, whatever the new name holds: `SNODRA_SERVER_OAUTH2_CA`
  (`SNODRA_SERVER_OAUTH2_CA_FILE`), `SNODRA_KAFKA_BOOTSTRAP` (`SNODRA_KAFKA_BOOTSTRAP_SERVERS`) and the rest of
  [Old names](/docs/library-authors/configuration/#old-names).
- A secret's value (a token, a password, a client secret, a connection string) never appears in a startup error.
- **A setting that breaks its rule names the variable.** `SNODRA_SERVER_LOAD_FACTOR=-1` fails with
  `snodra.messaging.hub.load-factor (environment variable SNODRA_SERVER_LOAD_FACTOR) must not be negative`.
- **Only what is there at startup is compared.** The variables are read once, after `application.yaml` and before the
  context starts; a property added later (`@DynamicPropertySource` in a test, say) is not compared, and the shared variable
  in the shell wins over it. Spring's `defaultProperties` yield to a variable as they yield to any setting. A test that sets
  its containers' addresses as properties should not run with the shared variables exported.


| Variable | Spring property | Default | Meaning |
|---|---|---|---|
| `SNODRA_SERVICE_NAME` | `service-name` | required | Prefix of the event processors' subscriptions (on Kafka, the consumer groups) unless `events.subscription-prefix` is set, event `source`, hub `Register.service_name`. |
| `SNODRA_INSTANCE_ID` | `instance-id` | a random UUID per start | This instance's id: its hub `Register.instance_id` and the `service.instance.id` of its metrics; unique among the instances of the service (a pod name, for example). |
| — | `type-prefix` | required | Prefix of the wire type name for message classes without `@MessageType`. |
| `SNODRA_SERVER_ENABLED` | `hub.enabled` | `true` | Connect to the hub and expose the hub-backed `CommandBus`/`QueryBus` (addition beyond the spec table). `false`: no hub connection; the `CommandBus` and `QueryBus` answer every command and point query of a type this service handles itself in-process, a shared query type too, and any other type fails with `NoHandlerException`; a scatter-gather, a stream and a subscription fail with `HubUnavailableException`, permanently (see [API](/docs/messaging/kotlin/api/#semantics-worth-knowing)). Refused at startup together with `hub.always-route-through-hub=true`. |
| `SNODRA_SERVER_ADDRESS` | `hub.address` | `static://snodra-server:7000` | The hub or hubs: one gRPC target (`host:port`, optional `static://` prefix), a comma-separated list of them (`hub-1:7000,hub-2:7000`, one connection per hub), or one `dns:///name:port` whose addresses are re-resolved every 30 s. See [Multiple hubs](/docs/messaging/kotlin/api/#multiple-hubs). Anything else (`http://`, `https://`, `grpc://`, a path, no port from 1 to 65535) fails the startup naming the setting; TLS comes only from `SNODRA_SERVER_TLS_ENABLED`. |
| `SNODRA_SERVER_STATUS_INTERVAL_MS` | `hub.status-interval` | `5s` | Period of the `InstanceStatus` report (connected hub ids, handlers in flight) sent to every live hub; also sent whenever the set of live hubs changes. Must be positive. |
| `SNODRA_SERVER_REQUEST_TIMEOUT_MS` | `hub.request-timeout` | unset | Per-request timeout sent as `timeout_ms`. Unset: the hub applies its default (5 s) or its per-type override (`SNODRA_SERVER_TIMEOUT_OVERRIDES`). Also bounds the wait for a hub stream (5 s when unset). `0s` counts as unset. |
| `SNODRA_SERVER_ALWAYS_ROUTE_THROUGH_HUB` | `hub.always-route-through-hub` | `false` | Send every command and query through the hub, also one of a type this instance handles itself, and the saga relay's commands too, so a routing key keeps its instance affinity across the instances of the service and the request gets the hub's flow control, priorities, deadline and metrics. Off: a command, or a query of a type not declared `shared`, that this instance handles is answered in-process and its routing key is ignored (see [API](/docs/messaging/kotlin/api/#semantics-worth-knowing)). On: a request to an own type before the hub acknowledged the registration (during startup) gets `NoHandlerException`. Refused at startup together with `hub.enabled=false`: the error names both settings and their Spring environment names. |
| `SNODRA_SERVER_RECONNECT_BACKOFF_MIN_MS` | `hub.reconnect-backoff.min` | `500ms` | Initial reconnect delay when the stream drops; doubles per failed attempt. Must be positive and not above `max`, or the startup fails naming the property. |
| `SNODRA_SERVER_RECONNECT_BACKOFF_MAX_MS` | `hub.reconnect-backoff.max` | `5s` | Maximum reconnect delay. Every wait is jittered by ±20 % and capped at this value (at the cap: 80-100 % of it); the delay resets to `min` once an attempt reached the hub's handshake. Must be positive (a zero would hot-loop handshakes against a refusing hub): checked at binding, a bad value fails the startup naming the property. |
| `SNODRA_SERVER_MAX_SUBSCRIPTIONS` | `hub.max-subscriptions` | `1024` | Subscription queries this instance serves at once, over every hub (at least 1). The next one is refused with `RESOURCE_EXHAUSTED` ("subscription limit (N) reached"), which the subscriber sees as a `HandlerBusyException`. A subscription holds no handler permit, so `max-concurrent-handlers` does not bound it; the default equals the hub's own `SNODRA_SERVER_MAX_SUBSCRIPTIONS_PER_INSTANCE`. |
| `SNODRA_SERVER_STREAM_CREDIT_TIMEOUT_MS` | `hub.stream-credit-timeout` | `10m` | The longest a streaming handler of this instance waits for credit from the collector before it ends the stream with `TIMEOUT` ("no credit within ...") and frees its handler slot and hub permit (a hub that forgot the stream would otherwise leave them held forever). Must be positive; the default is the hub's default maximum stream duration (`SNODRA_SERVER_MAX_STREAM_DURATION`). |
| `SNODRA_SERVER_TOKEN` | `hub.token` | none | Static token sent in `Register.credentials.token` of **every** hub stream (hub access control, [Hub security](#hub-security-token-acl-and-tls)). Optional; an empty or blank value is the same as none. Never logged, redacted in `toString` and in the actuator's `configprops` and `env`. |
| `SNODRA_SERVER_TOKEN_FILE` | `hub.token-file` | none | File holding the token (a container secret such as `/run/secrets/snodra-server-token`; surrounding whitespace ignored). Read at startup (a file that cannot be read, or is empty, fails it, naming the file), **again on every reconnect**, and on every heartbeat of a registered stream, which sends a changed token to the hub as a credentials refresh, so a rotated secret is picked up without a restart or a reconnect. After a first non-empty read, an unreadable or empty file (a non-atomic rotation caught half way) keeps the last token read and logs one `WARN`. **Wins over `hub.token` when both are set.** |
| `SNODRA_SERVER_TLS_ENABLED` | `hub.tls.enabled` | `false` | Talk TLS to the hub, for every `hub.address` form (a list of targets and `dns:///`). Off: plain text. The hub must serve TLS on that port (`SNODRA_SERVER_TLS_CERT` / `SNODRA_SERVER_TLS_KEY`). |
| `SNODRA_SERVER_TLS_CA_FILE` | `hub.tls.ca-file` | JVM system roots | PEM file with the CA certificate(s) that signed the hub's certificate (a self-signed hub certificate is its own CA). Read on every connection attempt; a file that cannot be used fails the startup. Set without `hub.tls.enabled` it is ignored with a warning. |
| `SNODRA_SERVER_TLS_SERVER_NAME` | `hub.tls.server-name` | the address's host | Name to verify the hub's certificate against, for when the address is an IP or an alias the certificate does not list. |
| `SNODRA_SERVER_TLS_CLIENT_CERT_FILE`, `SNODRA_SERVER_TLS_CLIENT_KEY_FILE` | `hub.tls.client-cert-file`, `hub.tls.client-key-file` | none | The client certificate and its key, both or neither: the service's credential over mutual TLS (see [mTLS](#authenticating-with-a-client-certificate-mtls)). |
| `SNODRA_SERVER_OAUTH2_TOKEN_URI` | `hub.oauth2.token-uri` | none | Setting it turns OAuth2 client-credentials authentication on (see [JWT](#authenticating-with-a-jwt-oauth2-client-credentials)): the token endpoint, for example `https://auth.example/realms/snodra/protocol/openid-connect/token`. `http` is allowed and warns once unless the host is loopback or a single-label name. Cannot be combined with `hub.token` or `hub.token-file` (the startup fails naming both). |
| `SNODRA_SERVER_OAUTH2_CLIENT_ID` | `hub.oauth2.client-id` | `snodra.messaging.service-name` | The confidential client's id; it is the token's `azp`, which the hub requires to equal the service name. |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET` | `hub.oauth2.client-secret` | none | The client secret (sent as HTTP Basic, `client_secret_basic`). Never logged, redacted in `toString` and in the actuator's `configprops` and `env`. Prefer the file. |
| `SNODRA_SERVER_OAUTH2_CLIENT_SECRET_FILE` | `hub.oauth2.client-secret-file` | none | File holding the client secret: read at startup (an unreadable or empty file fails it, naming the file) and **again on every token fetch**, so a rotated secret applies without a restart. Wins over `client-secret`. A token URI with neither secret fails the startup. |
| `SNODRA_SERVER_OAUTH2_SCOPE` | `hub.oauth2.scope` | none | `scope` of the token request, sent as written (space-separated). |
| `SNODRA_SERVER_OAUTH2_CA_FILE` | `hub.oauth2.ca-file` | platform roots | PEM CA certificate(s) trusted **on top of** the platform roots for an `https` token URI (not the hub's CA, which is `hub.tls.ca-file`). A file that cannot be used fails the startup. |
| `SNODRA_SERVER_MAX_CONCURRENT_HANDLERS` | `hub.max-concurrent-handlers` | `256` | Incoming hub requests handled concurrently by this instance, over all hubs (at least 1, else the startup fails); further requests wait for a free slot. Also announced as `initial_permits` to a hub with flow control (split over N hubs: `ceil(max / N)` each), which then queues the excess on its side. |
| `SNODRA_SERVER_LOAD_FACTOR` | `hub.load-factor` | `100` | Relative capacity of this instance (`Register.load_factor`); weights its share of the hub's routing (keyed ring and load score). A negative value fails the startup; 0 is allowed (the hub reads it as 100). |
| `SNODRA_SERVER_TAGS` | `hub.tags.<name>` | none | Labels announced in `Register.tags`, for example `SNODRA_SERVER_TAGS=zone=eu-1` or `hub.tags.zone=eu-1`; unkeyed requests prefer instances whose tags match the sender's. |
| `SNODRA_SERVER_PRIORITIES` | `hub.priorities.<type>` | none (0) | Default `Request.priority` per message type, for example `SNODRA_SERVER_PRIORITIES=orders.PlaceOrder=5` or `hub.priorities[orders.PlaceOrder]=5`; higher is served first when the hub queues requests for a busy handler. `SendOptions.priority` wins. |
| `SNODRA_SERVER_RETRY_ENABLED` | `hub.retry.enabled` | `false` | Retry failed sends that are safe to retry (see "Retry" below). `SendOptions.retry` overrides per call. |
| `SNODRA_SERVER_RETRY_MAX_ATTEMPTS` | `hub.retry.max-attempts` | `3` | Total attempts including the first (1 = no retry). The `hub.retry.*` values are validated at startup even while `enabled` is false: `max-attempts` < 1, `multiplier` < 1 or a negative backoff fails it. |
| `SNODRA_SERVER_RETRY_INITIAL_BACKOFF_MS` | `hub.retry.initial-backoff` | `100ms` | Wait before the second attempt. Every wait is jittered by ±20 % and capped at `max-backoff` (at the cap: 80-100 % of it). |
| `SNODRA_SERVER_RETRY_MULTIPLIER` | `hub.retry.multiplier` | `2` | Growth of the wait per further attempt. |
| `SNODRA_SERVER_RETRY_MAX_BACKOFF_MS` | `hub.retry.max-backoff` | `2s` | Upper bound of a single wait. |
| — | `event-store` | the only one on the classpath | The event store's name: `kafka`, `rabbitmq-streams` or `memory`. Picks one when two event-store add-ons are on the classpath; the only way to run the in-memory one. |
| — | `memory.segments` | `4` | Segments of every source of the in-memory event store (`event-store=memory`), 1 to 1024. |
| — | `store.type` | the only one on the classpath | The message store's name: `mongo`, `jdbc` or `memory`. Picks one when two are available; the only way to run the in-memory one. |
| `SNODRA_STORE_INIT_SCHEMA` | `store.init-schema` | `true` | Apply the message store's schema (indexes, tables) at startup; `false` when the service applies it itself: the store then checks it and fails the startup naming what differs (SQL: the schema version; MongoDB: every index by name, with its keys, uniqueness, partial filter and TTL, a TTL that differs from the configured retention included). |
| `SNODRA_STORE_SQL_URL` | `spring.datasource.url` | required with the SQL store | The SQL store's connection (Spring Boot's own property). |
| `SNODRA_STORE_SQL_DIALECT`, `SNODRA_STORE_SQL_NOTIFY`, `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` | `store.jdbc.dialect`, `.notify`, `.purge-interval` | detected, `true`, `1m` | See the [SQL message store](https://github.com/snodra/snodra-messaging/blob/main/snodra-messaging-jdbc/README.md#settings). `postgres` and the old `SNODRA_STORE_SQL_DRIVER` are refused. |
| `SNODRA_STORE_MONGO_URI`, `SNODRA_STORE_MONGO_DATABASE` | `spring.mongodb.uri`, `spring.mongodb.database` | required with the MongoDB store; the URI's database | The MongoDB store's connection (Spring Boot 4's own properties). |
| `SNODRA_KAFKA_BOOTSTRAP_SERVERS` | `kafka.bootstrap-servers` | `broker:19092` | Kafka bootstrap servers (the Kafka event store, `snodra-messaging-kafka`). |
| `SNODRA_KAFKA_SECURITY_PROTOCOL` | `kafka.security-protocol` | the client's | `PLAINTEXT`, `SSL`, `SASL_PLAINTEXT` or `SASL_SSL`: the client's `security.protocol`. |
| `SNODRA_KAFKA_SASL_MECHANISM`, `_SASL_USERNAME`, `_SASL_PASSWORD`, `_SASL_PASSWORD_FILE` | `kafka.sasl.mechanism`, `.username`, `.password`, `.password-file` | the client's | `PLAIN`, `SCRAM-SHA-256` or `SCRAM-SHA-512`, and the user and password that become the client's `sasl.jaas.config` (the file wins). A user needs its password and a mechanism. The password is masked in the actuator's output. |
| `SNODRA_KAFKA_TLS_CA_FILE`, `_TLS_CLIENT_CERT_FILE`, `_TLS_CLIENT_KEY_FILE` | `kafka.tls.ca-file`, `.client-cert-file`, `.client-key-file` | the client's | PEM files: the brokers' CA (`ssl.truststore.*`) and the client certificate with its key, both or neither (`ssl.keystore.*`). |
| `SNODRA_KAFKA_ADMIN_TIMEOUT_MS`, `SNODRA_KAFKA_STATUS_REFRESH_MS`, `SNODRA_KAFKA_MAX_POLL_RECORDS` | `kafka.admin-timeout`, `kafka.status-refresh`, `kafka.max-poll-records` | `10s`, `1s`, `100` | See the [Kafka add-on](https://github.com/snodra/snodra-messaging/blob/main/snodra-messaging-kafka/README.md#settings). |
| — | `kafka.client-properties[<key>]` | none | Any other Java client property. One the security variables set (`security.protocol`, `sasl.mechanism`, `sasl.jaas.config`, the `ssl.*` store keys) together with its variable or its `kafka.*` property fails the startup naming both, even when they agree. |
| `SNODRA_EVENTS_SOURCE` | `events.source` | `snodra.events` | The source events are published to and read from (a topic on Kafka). |
| `SNODRA_EVENTS_CONSUMER_ENABLED` | `events.consumer.enabled` | `true` | Set `false` in tools that only publish. |
| `SNODRA_EVENTS_SUBSCRIPTION_PREFIX` | `events.subscription-prefix` | `service-name` | The prefix of every event processor's subscription: every processor, `default` included, uses `<this>.<name>` (on Kafka, the consumer group). Changing it on a running deployment starts the subscriptions from the earliest position. See [Event processors](/docs/messaging/kotlin/api/#event-processors). |
| `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` | `events.consumer.max-attempts` | `5` | Handler invocations per record (first try included, 1 s apart) before the record goes to the dead letters (`events.dead-letter.mode`); shared by every processor. |
| `SNODRA_EVENTS_DEAD_LETTER_MODE` | `events.dead-letter.mode` | `collection` | What a processor does with a record it cannot handle: `collection` (park it in the message store's dead letters, sequence its key, `DeadLetters` admin API), `event-store` (publish it to the event store's `<source>.dlt`; needs an event store with the capability `native-dead-letter`) or `log` (log and skip: nothing is parked). Case-insensitive; anything else, `topic` included, fails the startup. See [Dead letters](/docs/messaging/kotlin/api/#dead-letters). |
| `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` | `events.dead-letter.retention` | `30d` | A letter is deleted this long after it was parked (TTL index on `expireAt`), which also unblocks its key. At least `1s`. |
| `SNODRA_OUTBOX_ENABLED` | `outbox.enabled` | `true` | Run the outbox publisher that relays `outbox` documents to Kafka. |
| `SNODRA_OUTBOX_POLL_INTERVAL_MS` | `outbox.poll-interval` | `200ms` | Outbox poll period. |
| `SNODRA_OUTBOX_BATCH_SIZE` | `outbox.batch-size` | `100` | Documents per poll. |
| `SNODRA_OUTBOX_RETENTION_MS` | `outbox.retention` | `7d` | Sent outbox documents older than this are deleted (TTL index). At most `2147483647s` on the MongoDB store. |
| `SNODRA_OUTBOX_MAX_ATTEMPTS` | `outbox.max-attempts` | `10` | Send attempts per outbox document before it is marked failed (`failedAt`) and skipped. |
| `SNODRA_OUTBOX_LEASE_MS` | `outbox.lease` | `2m` | How long a batch the relay claimed stays its own; another instance relays it only after that (its claimer crashed). Must be longer than one send can take (45 s). |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` | `idempotency.retention` | `30d` | `processed_events` documents older than this are deleted (TTL index). At most `2147483647s` on the MongoDB store. |
| `SNODRA_SECURITY_FORWARD_JWT` | `security.forward-jwt` | `true` | Put the current request's bearer token in the hub request's `authorization` header. |
| `SNODRA_SECURITY_ROLES_CLAIM` | `security.roles-claim` | `roles` | Where a forwarded token's roles are read: a dotted claim path (`realm_access.roles`, `groups`) or `scope` (space-separated scopes). |
| `SNODRA_JWKS_URL`, `SNODRA_ISSUER` | `spring.security.oauth2.resourceserver.jwt.jwk-set-uri`, `.issuer-uri` | none | The keys forwarded tokens are verified against (Spring Security's own properties); see [Security](#security). |
| `SNODRA_SAGAS_ENABLED` | `sagas.enabled` | `true` | Switch for the saga runtime, the dispatch relay and the deadline scheduler. They exist only when the application has a `@Saga` class (found by scanning its packages) anyway. See [Sagas](/docs/messaging/kotlin/api/#sagas). |
| `SNODRA_SAGAS_MAX_ATTEMPTS` | `sagas.max-attempts` | `5` | Attempts per saga event (first try included) for **conflicts** (a version check, a start-key duplicate, a Mongo write conflict or transient transaction error) before the event is parked in `saga_failures`; also the bound for firing a deadline. Backoff 200 ms doubling to 5 s (not configurable). A **handler exception** is not cured by waiting: it gets two attempts in all, at most 50 ms apart, and the event is then parked. |
| `SNODRA_SAGAS_ENDED_RETENTION_MS` | `sagas.ended-retention` | `30d` | Ended sagas are deleted this long after they ended (TTL index on `sagas.endedAt`). Must be positive; at most `2147483647s` on the MongoDB store. |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS` | `sagas.dispatch-retention` | `7d` | Dispatched `saga_dispatch` entries are deleted this long after they were sent (TTL index on `dispatchedAt`). Must be longer than `sagas.relay.lease` (an entry purged while its saga's lease holds it is lost to the relay holding it); at most `2147483647s` on the MongoDB store. |
| `SNODRA_SAGAS_FAILED_RETENTION_MS` | `sagas.failed-retention` | `30d` | What failed for good is deleted this long after it failed: `saga_dispatch` entries given up on (TTL index on `failedAt`) and parked events (`saga_failures`, TTL index on `lastFailedAt`). Must be positive; at most `2147483647s` on the MongoDB store. |
| `SNODRA_SAGAS_RELAY_POLL_INTERVAL_MS` | `sagas.relay.poll-interval` | `500ms` | How often the dispatch relay looks for entries that saga handlers recorded. Must be positive. |
| `SNODRA_SAGAS_RELAY_LEASE_MS` | `sagas.relay.lease` | `30s` | How long a relay instance holds one saga's dispatch order before another instance may take over (a crashed instance's lease expires); renewed before each entry and, every third of the lease, while a send runs. Needs synchronised clocks (NTP) across instances. Must be longer than `10ms`, the heartbeat floor (the heartbeat renews it every `max(lease / 3, 10ms)`). |
| `SNODRA_SAGAS_RELAY_MAX_ATTEMPTS` | `sagas.relay.max-attempts` | `10` | Attempts per command for transient failures (first try included, at least 1) before it becomes `SagaCommandFailed(EXHAUSTED)`. |
| `SNODRA_SAGAS_RELAY_INITIAL_BACKOFF_MS` | `sagas.relay.initial-backoff` | `1s` | Wait before the second attempt of a command; doubles per attempt up to `max-backoff`. |
| `SNODRA_SAGAS_RELAY_MAX_BACKOFF_MS` | `sagas.relay.max-backoff` | `5m` | Upper bound of one wait between attempts of a command. |
| `SNODRA_SAGAS_RELAY_SEND_TIMEOUT_MS` | `sagas.relay.send-timeout` | `1m` | How long a command send may take: one with no answer by then is abandoned and retried as a transient failure. Through the hub never less than the hub's deadline for the command plus 10 s. |
| `SNODRA_DEADLINES_POLL_INTERVAL_MS` | `deadlines.poll-interval` | `1s` | How often the deadline scheduler looks for due deadlines. Must be positive. |
| `SNODRA_DEADLINES_LEASE_MS` | `deadlines.lease` | `30s` | How long a claimed deadline stays reserved for the instance that claimed it; an expired claim lets it fire again (at least once). Must be positive. |
| `SNODRA_DEADLINES_RETENTION_MS` | `deadlines.retention` | `7d` | Fired and cancelled deadlines are deleted this long after (TTL index on `deadlines.finishedAt`). Must be positive; at most `2147483647s` on the MongoDB store. |
| — | `external.calls.enabled` | unset | Whether the idempotency interceptor and the `external_calls` indexes exist. Unset: they exist when a class in the application's packages has an `@IdempotentHandler` method. `true` when the adapter lives outside those packages, `false` to switch it off. |
| `SNODRA_EXTERNAL_CALLS_LEASE_MS` | `external.calls.lease` | `5m` | How long an `IN_PROGRESS` external call may take before its outcome counts as unknown (a crash in the middle of the call). Must be positive. |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS` | `external.calls.retention` | `30d` | `external_calls` documents older than this are deleted (TTL index on `updatedAt`). Must be longer than `external.calls.lease` (a record purged while its call holds it lets a repeat run the call again); at most `2147483647s` on the MongoDB store. |
| — | `external.kafka.sources.<name>.topic` | required | A partner's topic, consumed into local Snodra events (never republished to `snodra.events`). Each source needs an `ExternalRecordTranslator` bean named `<name>`; a source without one fails the startup naming it. |
| — | `external.kafka.sources.<name>.bootstrap-servers` | `kafka.bootstrap-servers` | The partner's cluster. |
| — | `external.kafka.sources.<name>.group-id` | `<service-name>.external.<name>` | The source's consumer group. |
| — | `external.kafka.sources.<name>.properties.*` | none | Extra consumer properties (for example `security.protocol`); bootstrap servers, group id, deserializers and auto-commit are fixed by the library: an entry for one of those keys fails the startup, naming it. `auto.offset.reset` is `earliest` unless set here. Record retries use `events.consumer.max-attempts`. |

## Security

(The hub's own access control, the service token and TLS are in [Hub security](#hub-security-token-acl-and-tls) below.)

Cross-service commands and queries are service-to-service calls on a private network, so they are **trusted by
default**: a request with no token is anonymous and is still handled. A handler that needs an authenticated user
opts in:

```kotlin
@CommandHandler
@RequiresAuthentication(expression = "hasRole('snodra-user')")
suspend fun handle(cmd: LogWorkout, ctx: MessageContext): LogWorkoutResult = ...

@QueryHandler
@RequiresAuthentication   // isAuthenticated()
fun handle(q: GetWorkout, ctx: MessageContext): GetWorkoutResult = ...

@CommandHandler
fun handle(cmd: RecomputeStats) { ... }   // no annotation: any caller, including event handlers and jobs
```

The expression is Spring Security SpEL evaluated by the **receiving** library before the handler runs:
`isAuthenticated()`, `hasRole('x')`, `hasAnyRole(...)`, `hasAuthority('ROLE_x')`, `principal` (a `MessagePrincipal`
with `userId`, `roles`, and `verified`, which is always true), plus `#message` (the decoded command or query) and `#ctx` (the `MessageContext`),
e.g. `"hasRole('snodra-user') and #message.ownerId == #ctx.userId"`. The roles in the token's claim named by
`snodra.messaging.security.roles-claim` (`roles` by default; `realm_access.roles`, `groups` or `scope` where the provider
puts them there) become `ROLE_<role>` authorities. A syntax error fails startup naming the handler; `@RequiresAuthentication` is not
allowed on `@EventHandler` (events carry no identity). Annotated handlers are listed at startup at `INFO`.

**A guarded handler needs a JWKS.** A `@RequiresAuthentication` handler in a service without a `JwtDecoder` bean
fails the startup, naming every such handler: set `spring.security.oauth2.resourceserver.jwt.jwk-set-uri`
(`SNODRA_JWKS_URL`) or `issuer-uri` (`SNODRA_ISSUER`) so the library provides one, or declare a `JwtDecoder` bean. This
holds whether or not the hub is enabled, so a service that guards only in-process calls needs one too, and also for a bean
whose handlers are registered after startup (its creation fails and none of its handlers is registered).

**How the library's decoder fetches the keys.** With `jwk-set-uri`, or `issuer-uri` without `public-key-location`, and no
`JwtDecoder` of the application's, the library provides the decoder and fetches the keys as every official library does:
one fetch is bounded at 5 s and follows no redirect, the keys are kept once loaded, a token whose `kid` they do not hold
fetches again at most once per 30 s, and a first load that fails is tried again at 500 ms doubling to 5 s (until then every
token is `UNAUTHENTICATED`). With the issuer alone, the JWKS address is read on the first load from the issuer's metadata,
tried where Spring Security tries it and in its order (`<issuer>/.well-known/openid-configuration`,
`/.well-known/openid-configuration<issuer path>`, `/.well-known/oauth-authorization-server<issuer path>`), under the same
bound, no redirect and backoff; the metadata must name the issuer, and nothing is fetched at startup. `jws-algorithms`
(RS256 by default), `issuer-uri` (the `iss` check) and `audiences` apply. With `public-key-location` the key is local and
Spring Boot's decoder verifies offline; a `JwtDecoder` bean of the application's keeps its own fetching.

Outcomes, on the hub path and the local short-circuit alike:

| Caller | Result at the sender |
|---|---|
| no identity (no token, or an event handler / job) | `UnauthenticatedException` (wire code `UNAUTHENTICATED`) |
| identity present, expression false or fails to evaluate | `AccessDeniedException` (wire code `PERMISSION_DENIED`) |
| identity present, expression true | handler runs |

A handler that throws `AccessDeniedException` (this library's or Spring's) also yields `PERMISSION_DENIED`, so a
nested send denied deeper in a chain reaches the original caller as `AccessDeniedException`.

How the receiver resolves the forwarded identity (`ForwardedIdentityResolver`):

| Forwarded `authorization` header | `JwtDecoder` bean | Result |
|---|---|---|
| absent or blank | any | anonymous; `MessageContext.userId = null`, request proceeds |
| `Bearer <jwt>`, valid | present | identity `{sub, roles}` (the roles from `security.roles-claim`) |
| `Bearer <jwt>`, invalid or expired | present | `UNAUTHENTICATED` (a forged or stale token is a bug or an attack) |
| `Bearer <jwt>`, a signed JWS | absent | anonymous: the token is never read into an identity, only forwarded by the handler's nested sends; logged once at `INFO` |
| `Bearer <token>` that is not a signed JWS: encrypted (five segments), unreadable, `alg: none` or an empty signature | absent | `UNAUTHENTICATED` ("unsupported token", "unreadable token", "unsigned token") |
| not `Bearer <token>` (the scheme in any letter case) | any | `UNAUTHENTICATED` ("malformed authorization header") |

The token is checked before the handler is looked up, so a bad token is `UNAUTHENTICATED` for every handler, guarded or
not, and also for a type this instance does not handle. On the local short-circuit the handler sees the caller the hub
path would carry: with `security.forward-jwt` on, the current Spring `Authentication`, normalised the same way (`sub`
and the roles of `security.roles-claim` are read from the token of a `JwtAuthenticationToken` or `BearerTokenAuthentication`, so
`hasRole('x')` means a role from that claim regardless of how the application maps authorities for its own REST endpoints);
with it off, an anonymous caller and no token.

Notes:

- `@RequiresAuthentication` is read from the handler method itself and is not inherited from an interface or
  superclass method.
- `permitAll()`, `denyAll()` and `isAnonymous()` are accepted syntax but meaningless here: an anonymous caller is
  rejected with `UNAUTHENTICATED` before any expression runs, so leave the annotation off a handler open to anyone.
- A string result such as `'true'` is not a grant; the expression must evaluate to the Boolean `true`.
- An expression that throws (for example `#message.owner.id` on a null `owner`) is a denial, not a handler error.

The verified identity is installed in the `SecurityContext` while the handler runs, so `CallerContext` works inside
handlers and nested sends re-forward the same token. Without a `JwtDecoder` the `SecurityContext` stays empty
(anonymous) and the forwarded token is kept aside, only to be forwarded by nested sends. `snodra.messaging.security.require-jwt` was removed; setting it
fails startup with a hint.

## Hub security: token, ACL and TLS

The hub can authenticate services and restrict what they register and send, and serve its gRPC port over TLS
(operator how-to: [Authentication](/docs/server/configuration/)). All of it is opt-in
on the hub (`SNODRA_SERVER_AUTH_MODE=off|permissive|enforce`, default `off`); this section is the client's side. It is
unrelated to [Security](#security) above, which is about the **user's** forwarded JWT.

**The token.** Give each service its own random token (`openssl rand -hex 32`) and the same one in the hub's ACL file
(which holds only its SHA-256):

```yaml
snodra:
  messaging:
    hub:
      token: ${BILLING_HUB_TOKEN}            # or: token-file: /run/secrets/snodra-server-token (SNODRA_SERVER_TOKEN_FILE)
```

The token goes in `Register.credentials.token` of every stream (read once per stream; the hub reads it from the first
`Register` only). It is never logged, `HubSettings.toString()` and `SnodraMessagingProperties.toString()` print `****`, and with
`spring-boot-actuator` on the classpath the starter contributes a `SanitizingFunction` that masks it (and
`SNODRA_SERVER_TOKEN`) in `/actuator/configprops` and `/actuator/env` even with `show-values=ALWAYS` and whatever
sanitization the application configured. An empty token is no token (a `Register` without credentials, which `off` and
`permissive` hubs accept). **`token-file` wins when both are set** (it is the source that can rotate); the
file is read at startup, where a missing file fails the startup, and on every reconnect, so replacing the secret and
letting the connection reconnect (or fail once) is a rotation. **An empty file after a first good read** (a rotation that
replaces the file non-atomically can be caught half way) is treated like an unreadable one: the last token read is kept
and one `WARN` is logged, so a `Register` never goes out without its token just because of a race. At startup an empty
file still means no token. A file that disappears later likewise keeps the last token read and logs one warning.

**What the hub does with it**, and what you see:

| Hub (`enforce`) | Stream or request | In the client |
|---|---|---|
| no token, an empty token, an unknown token (a JWT on a hub with no issuer: "jwt credentials are not configured") | the hub closes the stream with `UNAUTHENTICATED` | registration rejection |
| `service-name` the token does not grant, or a handled type outside its `handle` | the hub closes the stream with `PERMISSION_DENIED` (naming the type) | registration rejection |
| a `Register` naming the instance id of a live session of **another service** (`enforce` and `permissive`; `off` keeps replacing it) | the hub closes the stream with `PERMISSION_DENIED` (`instance id … belongs to another service`); the owner's session is untouched | registration rejection |
| a handled type with no contract, an extra or a disagreeing one, or a schema outside the limits (hub with its catalogue on) | the hub closes the stream with `INVALID_ARGUMENT` | registration rejection |
| a contract whose `(type, payload version, response version)` is live with a different schema, on any instance | the hub closes the stream with `FAILED_PRECONDITION` ("a changed schema needs a new version") | registration rejection |
| a request whose type is outside `send` (unary, scatter-gather, streaming, subscription) | an immediate `Error{PERMISSION_DENIED}`, nothing routed | `AccessDeniedException`, **never retried** |
| a request after the token left the ACL | an immediate `Error{UNAUTHENTICATED}` | `UnauthenticatedException`, never retried |

A **registration rejection** (`ALREADY_EXISTS`, `INVALID_ARGUMENT`, `FAILED_PRECONDITION`, `UNAUTHENTICATED`, `PERMISSION_DENIED`, the last also for an instance id that belongs to another service): `HubConnections.latestRejection` holds it (`HubRejection(hub, code, description, at)`, the newest
refusal from any hub, not cleared by a later acceptance, null until a hub refuses), `awaitRegistered` throws `HubRegistrationRejectedException` naming the code and the hub's
message, the connection reconnects at the backoff cap (80-100 % of `hub.reconnect-backoff.max`, no tight loop), logs at
`ERROR` once per distinct message and then at `DEBUG`, and keeps retrying (a fixed ACL or token file heals it without a
restart). The service keeps running; the hub counts every attempt as a
violation. In `permissive` nothing is refused: the hub logs and counts what `enforce` would refuse (except an instance-id
takeover, below, which it refuses too).

**Instance ids belong to a service.** A `Register` that names the instance id of a live session of *another* service is
refused with `PERMISSION_DENIED` (`instance id … belongs to another service`) in `enforce` and `permissive`, and the owner's
session is left alone, so a service with a valid token cannot hijack another one's stream and its queued requests. A
reconnect of the *same* service still replaces its own older stream. Make instance ids unique per instance (the default is
random) and never reuse another service's.

**The back-off is validated.** `hub.reconnect-backoff.max` must be positive and `min` positive and not above `max`; a bad
value fails the startup naming the property (a zero `max` would hot-loop handshakes against a refusing hub).

**TLS.** `hub.tls.enabled=true` with `hub.tls.ca-file` (the CA that signed the hub's certificate; the JVM's trust store when
absent) and, if the address is not a name on the certificate, `hub.tls.server-name`. It applies to every address form.
Plain text against a TLS hub (or TLS against a plain-text one) never hangs: the stream fails at once as
`UNAVAILABLE (io exception)` or `INTERNAL (http2 exception)` and the first `WARN` line that applies (not
necessarily the very first attempt: a hub that was still starting is a plain refusal, which carries no hint) says to check
`snodra.messaging.hub.tls.enabled` and `tls.ca-file`; later attempts log it at `DEBUG`. A client certificate (mTLS) is
[its own section](#authenticating-with-a-client-certificate-mtls); `DefaultHubChannelFactory.customizeTls` stays a hook for a subclass.

**Turning it on.** `enforce` last: (1) run the hub with `SNODRA_SERVER_AUTH_MODE=permissive` and an ACL file; (2) give every service its
token (and the CA, if the hub serves TLS); (3) watch `snodra_server_auth_violations_total{reason,service}` and the dashboard until
it stays flat; (4) switch the hub to `enforce`; (5) turn on TLS before tokens cross an untrusted network. A service
whose token is missing or wrong in `enforce` fails visibly (`HubRegistrationRejectedException`, an `ERROR` line) instead of
reconnecting in a tight loop.

## Authenticating with a JWT (OAuth2 client credentials)

A service can present a short-lived OAuth2 access token instead of a static token. The hub validates it against the
realm's keys (`SNODRA_SERVER_JWT_ISSUER`, ...), requires
its `azp` to equal the service name and takes the rights from the `[[service]]` table of that name in its ACL file.

**The provider, in two lines.** One confidential client per service with *service accounts enabled and nothing else* (no standard
flow, no direct access grants), its **client id = the service name**; add an audience mapper and set the hub's
`SNODRA_SERVER_JWT_AUDIENCE`. Never give a `[[service]]` table to the user-facing client.

```yaml
snodra:
  messaging:
    hub:
      oauth2:
        token-uri: https://auth.example/realms/snodra/protocol/openid-connect/token
        client-secret-file: /run/secrets/snodra-client-secret   # client-id defaults to snodra.messaging.service-name
```

The shared variables are `SNODRA_SERVER_OAUTH2_TOKEN_URI`, `_CLIENT_ID`, `_CLIENT_SECRET`, `_CLIENT_SECRET_FILE`, `_SCOPE` and `_CA_FILE`
(the old `SNODRA_SERVER_OAUTH2_CA` is refused); a variable and its property set to different values fail the startup. A token URI together with a static `hub.token`
or `hub.token-file`, or without any secret, fails the startup. So does any `hub.oauth2.*` setting (or `SNODRA_SERVER_OAUTH2_*` variable)
without a token URI: a stray client id or secret would otherwise leave the service silently unauthenticated.

**How it behaves.**

- The `client_credentials` grant is a `POST` to the token URI (`application/x-www-form-urlencoded`, 10 s, answer capped at 1 MiB,
  redirects never followed), the client authenticated with HTTP Basic (id and secret form-urlencoded first, RFC 6749 2.3.1). The
  answer needs `access_token`; `expires_in` missing means 60 s (one `WARN`); a `token_type` other than `Bearer` is refused.
- **One token per process**, shared by every hub connection (N hubs, one fetch), fetched single-flight: connections that start
  together wait for the same request. Each new stream (connect, reconnect) gets a token before it sends `Register`.
- A cached token is used while more than its refresh margin is left; the provider **renews it in the background** at that
  point: margin = 20 % of the lifetime, at least 5 s, and at most half of it (a 6 s token is renewed after 3 s). A lifetime
  over 10 years (a huge `expires_in`) is cut to 10 years. The renewer looks at the wall clock at
  least every 5 s, so a clock that jumped ahead while the machine slept does not postpone the renewal. The renewal goes to every live
  stream (one that has its ack) as `ClientMessage.credentials`. The hub closes a JWT session at `exp` plus
  `SNODRA_SERVER_JWT_EXPIRY_GRACE` (30 s) without one.
- A renewal that fails keeps the current token and retries with a back-off from 1 s to 30 s (one `WARN` per distinct error).
- A stream the hub closes (or a `Register` it refuses) with `UNAUTHENTICATED` ("token expired", "unknown signing key",
  "credentials expired", a refused refresh) drops the cached token: the reconnect fetches a new one instead of presenting the
  same one until its margin runs out. `PERMISSION_DENIED` (wrong `azp`, no `[[service]]` entry) keeps it: a new token would not help
  and the identity provider is not asked again for every retry.
- **No token, no stream.** When the endpoint cannot give a token (401 `invalid_client`, down, TLS, an unusable answer) the stream is
  not opened: the attempt fails locally with `UNAUTHENTICATED` and `awaitRegistered` throws
  `HubRegistrationRejectedException` ("no access token for ...: invalid_client: ..." with the endpoint's `error` and
  `error_description`, clipped to 200 characters), the connection retries with the normal reconnect back-off, logs `ERROR` once
  per distinct error and then `DEBUG`, and recovers by itself when the endpoint does. A hub that is not ready (`UNAVAILABLE`
  "jwks not loaded yet") is an ordinary reconnect.
- With a static `hub.token-file` the same message rotates the token without a reconnect: when the file's content changes the new
  token is sent as `ClientMessage.credentials` on every live stream (checked once per heartbeat).
- The client secret and the access tokens never appear in logs, exception messages, `toString()` or the actuator's `configprops`
  and `env` (the starter's `SanitizingFunction` masks `hub.oauth2.client-secret` and `SNODRA_SERVER_OAUTH2_CLIENT_SECRET`).

**What you can read.** `HubConnections.authStatus()` returns `kind` (`NONE`, `TOKEN`, `JWT`), the current token's `tokenExpiresAt`, the
`lastTokenError` (null once a fetch worked), `tokenFetches` by result and `credentialsRefreshesSent` (one process-wide counter: it never drops when a hub connection goes away): wire it into your own
health indicator. With Micrometer on the classpath the starter binds `snodra_hub_client_token_fetches_total{result}`
(`ok`, `http_error`, `oauth_error`, `io_error`, `bad_response`) and `snodra_hub_client_credentials_refreshes_sent_total`.

A token URI host with an underscore in its name is refused by the JDK's URI parser (the host would be null), so it
fails the startup.

## Authenticating with a client certificate (mTLS)

The hub can take a **client certificate** as the service's credential (issuing certificates and the hub's settings: [mTLS](/docs/server/configuration/mtls/)). The TLS handshake
proves the service holds the key, the certificate names the service, and the rights are the hub's `[[service]]` table of that name, the
same table a JWT uses. No secret crosses the wire and no identity provider is involved.

```yaml
snodra:
  messaging:
    service-name: billing-service
    hub:
      tls:
        ca-file: /etc/snodra/hub-ca.pem                 # the CA that signed the hub's certificate (or the system roots)
        client-cert-file: /etc/snodra/tls/client.pem    # certificate chain, leaf first
        client-key-file: /etc/snodra/tls/client.key     # unencrypted PKCS#8 PEM
```

Shared variables: `SNODRA_SERVER_TLS_CA_FILE`, `SNODRA_SERVER_TLS_CLIENT_CERT_FILE`, `SNODRA_SERVER_TLS_CLIENT_KEY_FILE`.

- **Both files or neither.** One alone fails the startup naming the missing one. A client certificate **implies TLS**: `hub.tls.enabled`
  need not be set, and an explicit `hub.tls.enabled=false` next to the certificate settings fails the startup.
- **One credential kind per service.** A client certificate together with a static token (`hub.token`, `hub.token-file`,
  `SNODRA_SERVER_TOKEN`, `SNODRA_SERVER_TOKEN_FILE`) or OAuth2 (`hub.oauth2.*`, `SNODRA_SERVER_OAUTH2_*`) fails the startup naming both: a stale
  token next to a good certificate would be refused by the hub. With a certificate the library sends no credentials at all.
- **The SAN rule.** The leaf must carry exactly one URI SAN `snodra://service/<name>` (the name is 1 to 128 characters of
  `[A-Za-z0-9._-]`; DNS, IP and other URI SANs are ignored; two such SANs, even equal ones, are refused as the hub refuses them), and
  `<name>` must be `snodra.messaging.service-name`. The hub would refuse anything else with `PERMISSION_DENIED` at `Register`; the
  starter says so at startup instead. Also checked at startup: both files exist, are not empty and parse, the key belongs to the
  certificate, and the certificate has not ended. The key must be **PKCS#8 PEM** (`-----BEGIN PRIVATE KEY-----`); RSA (`BEGIN RSA PRIVATE KEY`), SEC1 (`BEGIN EC PRIVATE KEY`)
  and encrypted keys are refused with the conversion hint (`openssl pkcs8 -topk8 -nocrypt`). The JDK reads RSA, EC and Ed25519 keys.
- **How to issue one.** Follow [Issue a certificate](/docs/server/configuration/mtls/#issue-a-certificate) (`openssl`, or cert-manager with `uris:
  [snodra://service/billing-service]` and `usages: [client auth]`). Issue short-lived certificates (hours to days): there is no
  revocation list, so the lifetime is the revocation story.
- **Failures at the handshake are transport errors.** With `SNODRA_SERVER_TLS_CLIENT_AUTH=required`, no certificate or one the hub does not
  trust fails the TLS handshake, which TLS 1.3 shows when the stream opens: `UNAVAILABLE` ("ssl exception"), **not** a registration
  rejection. The library retries with its normal back-off and logs one `WARN` that names the fingerprint and what to check (the hub's
  `SNODRA_SERVER_TLS_CLIENT_CA`, the certificate's end, `hub.tls.ca-file`). A certificate that names no or several services, or another
  service than `service-name`, is `PERMISSION_DENIED` at `Register`: a rejection (`HubRegistrationRejectedException`). A client that presents **no** certificate to a hub that requires one gets the same transport
  failure; its `WARN` says that a hub which requires client certificates does that to a client that presents none, and to set
  `hub.tls.client-cert-file` and `client-key-file`.

**Rotation without a restart.** The files are read again on every (re)connect and once per check tick (3 s, the hub's heartbeat period).
A new connection attempt whose files cannot be used presents the last good certificate instead, with one `WARN` per problem. When the pair changed and is valid (the same checks as at startup, not expired, already valid), the instance first waits a **random delay**, uniform in
[0, min(30 s, 10 % of what is left of the certificate its streams present)] (none when that certificate has ended), so the replicas of a service
that read the renewed file within the same tick do not all deregister at once; the files are read again after the wait and the roll goes to the
pair that is current then. Then the hub connections **roll over to it
one hub at a time**: (1) the hub is told this instance is stopping (a `Register` with no types, as at shutdown), so it routes new work
to other instances; (2) the library waits up to 10 s for the work in flight on that stream (requests it sent and has no answer for,
requests it is handling; **not** the streams and subscriptions this instance itself consumes, see below); (3) the stream is closed gracefully (half-close, the hub's end awaited for 2 s); (4) it reconnects at once
(no back-off) with the new pair and waits up to 30 s for it to register again; only then the next hub is rolled, in target order. Write
the key first and the certificate second, or both with one rename each: a pair that does not match (a half-written replacement) is not
adopted and the current connection stays; the problem is logged at `DEBUG` when first seen and at `ERROR` (once) when the next check finds
it again, and the next check adopts the pair when it is complete.

- *Failed requests.* Requests accepted before the roll finish on the old stream. A sender that picks a hub in the middle of its roll gets
  `NO_HANDLER` from it when this instance was the only owner there, so a unary send **now fails over to another live hub that has a handler**
  (every hub answering `NO_HANDLER` returns the answer at once). A hub that has another live hub leaves this instance's own routing at once; the only hub leaves it after its work in flight finished.
- *One hub: a gap.* With a single hub there is nobody to take over: from the hub being told until the new stream is registered, the
  instance has no stream and takes no work. That is up to the drain (10 s at most, usually much less: only requests that are really in
  flight are waited for) plus the reconnect. Its own sends wait for the new stream within the call's deadline; requests other services send to
  it meanwhile get `NO_HANDLER` from the hub (give such a service two instances, or two hubs). The random delay above keeps the replicas of a
  service from all being in that gap at the same moment.
- *Streams and subscriptions.* A streaming handler counts as work in flight (it is waited for, up to 10 s, then cut like any lost stream).
  A subscription this instance serves does not hold the roll: it ends with the old stream (the hub tells the subscriber
  `HANDLER_DISCONNECTED`), as at any reconnect. **The same holds on the consumer side:** streams (`queryBus.stream`) and subscriptions
  (`queryBus.subscribe`) this instance itself consumes through the hub being rolled are not waited for either (they have no end of their own,
  so waiting would always cost the full 10 s); the roll cuts them, the stream or the `updates` flow fails with `HubConnectionLostException`,
  and the consumer subscribes again, as after any lost stream. A scatter-gather in flight, which ends within its deadline, is waited for.
- *Requests not yet written* when the stream closes follow the usual lost-stream rules (`HubUnavailableException`, sent again on another hub).
- A roll that does not complete (the new stream does not register within 30 s) stops the rollover for that pair with one `ERROR`: the other
  hubs keep the old pair until the files change again (the hub that did not register keeps trying with the new pair on its own).

**Expiry.** The hub closes a certificate session at `notAfter` with `UNAUTHENTICATED` "certificate expired" and no grace. A service whose
files are renewed before that never meets it. Otherwise: with less than a tenth of its lifetime (24 hours at most) left and no renewed
file, the library logs one `WARN` per certificate; when the hub closes the session at `notAfter` the library treats it as a normal
reconnect (it is **not** a registration rejection: no back-off at the cap) and reads the files again; if they still hold the expired
certificate, the attempt fails locally, without a handshake, as a registration rejection (`UNAUTHENTICATED` "client certificate ... expired
at ...": one `ERROR`, then retried at the back-off cap), and a renewed file is picked up by the next attempt.

**What you can read.** `HubConnections.authStatus()` has `kind = CERTIFICATE`, `certificateService`, `certificateFingerprint` (the first 8 hex characters of
the leaf's SHA-256, the only form of the certificate that is logged or shown; the hub's topology shows the same value), `certificateExpiresAt`
(`notAfter`) and `certificateRotations` (pairs adopted since start). With Micrometer the starter binds
`snodra_hub_client_certificate_rotations_total`. Logs name a certificate only by that fingerprint and the service; no key material
is ever logged, and `toString()` of the certificate objects shows neither key nor certificate.

The JDK's PKIX validation rules apply to the hub's certificate.

## Configuration keys

The Spring properties alone, for `application.yaml`; each one's shared variable is in the [table above](#how-the-variables-are-read).

| Key | Default | Meaning |
|---|---|---|
| `snodra.messaging.service-name` | required | Logical name; prefix of the event processors' subscriptions (on Kafka, the consumer groups); `Register.service_name` |
| `snodra.messaging.type-prefix` | required | Prefix for classes without `@MessageType` |
| `snodra.messaging.hub.enabled` | `true` | Set false to skip the hub connection (publish-only tools, unit tests): the buses then answer the service's own handlers in-process and any other type with `NoHandlerException`. Refused at startup together with `always-route-through-hub=true` |
| `snodra.messaging.hub.address` | `static://snodra-server:7000` | The hub or hubs (plaintext gRPC): one target (`host:port`, `static://` optional), a comma-separated list (`static://hub:7000,hub-2:7000`; `static://` optional per entry, blanks and repeats dropped), or one `dns:///name:port` (port required, not combinable with other entries) whose addresses are re-resolved every 30 s. One connection per hub, see [Several hubs](/docs/messaging/kotlin/api/#several-hubs). Another scheme (`http://`, `https://`), a path or a missing port fails startup naming the setting |
| `snodra.messaging.hub.status-interval` | `5s` | Period of the `InstanceStatus` report (connected hub ids, handlers in flight) to every live hub; also sent whenever the set of live hubs changes. Must be positive |
| `snodra.messaging.hub.always-route-through-hub` | `false` | Send every command and query through the hub, also one of a type this instance handles itself (and the saga relay's commands). Off: such a request (a command, or a query of a type not declared `shared`) is answered in-process and its routing key is ignored. Refused at startup together with `hub.enabled=false`. |
| `snodra.messaging.hub.request-timeout` | unset | Per-request timeout chosen by this service. Unset: the hub decides (`timeout_ms = 0`: its default, 5 s, or the type's override) and the client guards with the hub's bound for the type + 1 s. Set: sent as `timeout_ms` (the hub still clamps it, and its per-type override can then only shorten it), so leave it unset unless the service needs its own deadline; `0s` counts as unset |
| `snodra.messaging.hub.reconnect-backoff.min` | `500ms` | Exponential backoff floor when the stream drops; the backoff returns to it once an attempt reached the handshake |
| `snodra.messaging.hub.reconnect-backoff.max` | `5s` | Exponential backoff ceiling; every wait gets ±20 % jitter and never exceeds this (at the ceiling: 80-100 % of it) |
| `snodra.messaging.hub.max-concurrent-handlers` | `256` | Incoming requests handled at once by this instance over all hubs (at least 1, else startup fails); also sent as `Register.initial_permits` to every hub (split over N hubs, see [Several hubs](/docs/messaging/kotlin/api/#several-hubs)), which queues the excess. One permit goes back per completed handler: at once while the hub holds `min(16, max-concurrent-handlers / 2)` or fewer of them, else batched at 16 or after 50 ms |
| `snodra.messaging.hub.load-factor` | `100` | Relative capacity of this instance (`Register.load_factor`; 0 reads as 100, negative fails startup): weights its share of keyed commands (saturating at 800 on the ring) and its load score once instances are busy |
| `snodra.messaging.hub.tags.<name>` | none | `Register.tags`; unkeyed requests prefer instances whose tags match the sender's |
| `snodra.messaging.hub.priorities.<type>` | none (0) | Default `Request.priority` per message type; `SendOptions.priority` wins |
| `snodra.messaging.hub.max-subscriptions` | `1024` | Subscription queries this instance serves at once, over every hub (at least 1, else startup fails). The next one is refused with `ReplyEnd{RESOURCE_EXHAUSTED, "subscription limit (N) reached"}`, which the subscriber sees as a `HandlerBusyException`. A subscription holds no handler permit, so `max-concurrent-handlers` does not bound it; the default equals the hub's `SNODRA_SERVER_MAX_SUBSCRIPTIONS_PER_INSTANCE`. See [Subscription queries](/docs/messaging/kotlin/api/#subscription-queries) |
| `snodra.messaging.hub.token` | none | Static token sent in `Register.credentials.token` of every hub stream (hub access control, Hub token and TLS). An empty or blank value is no token. Never logged, redacted in `toString` and in the actuator's `configprops` and `env`. |
| `snodra.messaging.hub.token-file` | none | File holding the token (a container secret such as `/run/secrets/snodra-server-token`). Read at startup (a file that cannot be read, or is empty, fails it), again on every reconnect and on every heartbeat of a registered stream (a changed token is sent as a credentials refresh); if a later read fails the last good token is kept. **Wins over `hub.token` when both are set.** |
| `snodra.messaging.hub.tls.enabled` | `false` | TLS to every hub of `hub.address` (every address form). The hub must serve TLS (`SNODRA_SERVER_TLS_CERT` / `SNODRA_SERVER_TLS_KEY`). |
| `snodra.messaging.hub.tls.ca-file` | JVM trust store | PEM file with the CA that signed the hub's certificate; read on every connection attempt. Set without `tls.enabled` it is ignored with a warning. |
| `snodra.messaging.hub.tls.server-name` | the address's host | Name the hub's certificate must carry (and the SNI), for an address that is an IP or an alias the certificate does not list. |
| `snodra.messaging.hub.retry.enabled` | `false` | Opt-in retry of the transient errors (see "Send options, priority and retry"); `SendOptions.retry` overrides per call. The `retry.*` values below are validated at startup even while this is `false` (attempts >= 1, multiplier >= 1, no negative backoff) |
| `snodra.messaging.hub.retry.max-attempts` | `3` | Total attempts, the first one included |
| `snodra.messaging.hub.retry.initial-backoff` | `100ms` | Wait before the second attempt |
| `snodra.messaging.hub.retry.multiplier` | `2` | Growth of the wait per further attempt |
| `snodra.messaging.hub.retry.max-backoff` | `2s` | Upper bound of a single wait |
| `snodra.messaging.kafka.bootstrap-servers` | `broker:19092` | Kafka |
| `snodra.messaging.events.source` | `snodra.events` | Events source (a topic on Kafka) |
| `snodra.messaging.events.consumer.enabled` | `true` | Set false in tools that only publish |
| `snodra.messaging.events.consumer.max-attempts` | `5` | Handler attempts per record before it goes to the dead letters (`events.dead-letter.mode`) |
| `snodra.messaging.outbox.enabled` | `true` | Outbox collection + publisher |
| `snodra.messaging.outbox.poll-interval` | `200ms` | Publisher poll period |
| `snodra.messaging.outbox.batch-size` | `100` | Documents per poll |
| `snodra.messaging.outbox.retention` | `7d` | Delete sent documents older than this |
| `snodra.messaging.idempotency.retention` | `30d` | Delete `processed_events` older than this |
| `snodra.messaging.security.forward-jwt` | `true` | Put the current request's bearer token in `headers.authorization` |

The keys under `snodra.messaging.sagas.*`, `deadlines.*` and `external.*` are listed with their meaning in
[Sagas and deadlines](/docs/messaging/#saga-configuration).

The server must be **0.8.0 or later**, whose `hub.proto` the library speaks. Its catalogue is on by default and this library declares its
contracts: `SNODRA_SERVER_CATALOG=off` is not needed. There is no property for versions, schemas or the headers.

The schema version headers (`snodra-schema-version`, `snodra-response-schema-version` on every request, `snodra-schema-version` on every event)
need no configuration: they come from `@MessageType(version = n)` and are always sent. A record of another version than the one a processor
consumes is skipped (`outcome="skipped"` in `snodra_events_consumed_total`), see
[Event versions](/docs/messaging/kotlin/api/#event-versions).

Spring's relaxed binding also gives each property an environment name (`SNODRA_MESSAGING_HUB_ADDRESS`), but it lower-cases
map keys read from the environment: for a mixed-case type name (`orders.CancelOrder`) use the shared
`SNODRA_SERVER_PRIORITIES=orders.CancelOrder=5`, which keeps the case.
