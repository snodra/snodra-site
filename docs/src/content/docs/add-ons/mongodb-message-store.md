---
title: "MongoDB message store"
---

The message store in the service's own MongoDB database. Use it when MongoDB already holds your
domain state: the outbox write joins the same transaction as your document writes, so the state
change and the event commit together.

## Artifact

| Library | Coordinate |
|---|---|
| Kotlin | `com.damoreira.snodra:snodra-messaging-mongo:0.13.+` |
| Rust | `snodra-messaging-mongo = "0.17"` |
| Go | `github.com/snodra/snodra-messaging-go/mongo` (`go get github.com/snodra/snodra-messaging-go/mongo@v0.24.1`) |
| Python | `snodra-messaging-mongo` (`pip install snodra-messaging-mongo~=0.22.2`) |
| TypeScript | `snodra-messaging-mongo@0.5.0` (`npm install snodra-messaging-mongo@0.5.0`) |

The Kotlin module brings Spring Data MongoDB; a service needs a `MongoTemplate`. The Rust crate takes
a `mongodb::Client` and a database from your code; it reads no connection setting of its own. The Go
module is one add-on module: `mongo.New(mongo.FromEnv())` creates its own client, and
`mongo.NewWithClient` uses the service's, then the store is passed to `snodra.New` with `WithStore`
([Go events](/docs/messaging/go/api/#events)). The Python package is `snodra-messaging-mongo`:
`MongoStore(MongoConfig.from_env())` creates its own client, or takes a service's `AsyncMongoClient`, and
is passed to `snodra.App` with `store=` ([Python events](/docs/messaging/python/api/#events)). The TypeScript
package is `snodra-messaging-mongo@0.5.0` on npm: `mongo(mongoConfigFromEnv())` creates its own client, and it
is passed to `new App(settings, { store })` ([TypeScript events](/docs/messaging/typescript/api/#events)).

## Configuration

Kotlin reads the shared variables ([Configuration](/docs/library-authors/configuration/#sql-and-mongodb-add-ons)) onto
its own properties:

| Variable | Kotlin property | Default | Meaning |
|---|---|---|---|
| — | `snodra.messaging.store.type` | the only one | `mongo` chooses this store when another message store is on the classpath; naming another makes it step back |
| `SNODRA_STORE_INIT_SCHEMA` | `snodra.messaging.store.init-schema` | `true` | Create the indexes at startup; `false` checks every index by name, with its keys, uniqueness, partial filter and TTL, and fails the startup naming what differs (a TTL that differs from the configured retention names the retention setting, both values and the index) |
| `SNODRA_STORE_MONGO_URI` | `spring.mongodb.uri` | required | The database, for example `mongodb://mongo:27017/orders?replicaSet=rs0` (Spring Boot 4 key) |
| `SNODRA_STORE_MONGO_DATABASE` | `spring.mongodb.database` | the URI's | The database, when the URI names none or another |
| `SNODRA_OUTBOX_RETENTION_MS` | `snodra.messaging.outbox.retention` | `7d` | Sent outbox entries are deleted after this |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` | `snodra.messaging.idempotency.retention` | `30d` | Processed-event markers are deleted after this |
| `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS` | `snodra.messaging.events.dead-letter.retention` | `30d` | Dead letters are deleted after this |
| `SNODRA_SAGAS_ENDED_RETENTION_MS` | `snodra.messaging.sagas.ended-retention` | `30d` | Ended sagas are deleted after this |

The same retentions exist for external calls, deadlines, saga dispatch and failures. They map to TTL
indexes, so MongoDB's TTL monitor (about every 60 seconds) does the deleting. A TTL index takes whole seconds, and
MongoDB's `expireAfterSeconds` is a 32-bit integer: a retention above `2147483647s` (about 68 years) fails the startup
naming the setting (and the shared variable that set it). Every dead-letter read leaves out a letter whose `expireAt`
passed, whenever the TTL monitor gets to it, so an expired letter never blocks its key.

Rust: `SNODRA_STORE_INIT_SCHEMA` and the `SNODRA_*_RETENTION_MS` variables of `Config::from_env`
(`SNODRA_OUTBOX_RETENTION_MS` 7 d and `SNODRA_IDEMPOTENCY_RETENTION_MS` 30 d among them; each at least 1000, a
duration also in unit form, `SNODRA_OUTBOX_RETENTION=7d`). A retention changed on an existing database fails `start()`
(MongoDB refuses a TTL index of the same name with other options) until that TTL index is changed (`collMod` with the
new `expireAfterSeconds`) or dropped. With `SNODRA_STORE_INIT_SCHEMA=false` `start()` checks every index instead (keys,
uniqueness, partial filter, TTL) and fails with one message naming each collection and index that is missing or
differs; a TTL that differs names the retention's variable and both values. A transaction begun by another `MongoStore`
is refused before anything is written. The client, database and pool are yours; pass the store to `.store(...)`.

Go, through `mongo.FromEnv` and `mongo.Config`:

| Setting | Default | Meaning |
|---|---|---|
| `SNODRA_STORE_MONGO_URI` | required | The connection string, `mongodb://...` or `mongodb+srv://...`; the database must be a replica set (a single-node one is enough) |
| `SNODRA_STORE_MONGO_DATABASE` | the database the URI names | The service's database, which holds the shared collections; optional when the URI names a database, and it wins when both name one |
| `SNODRA_OUTBOX_RETENTION_MS` / `Config.OutboxRetention` | 7d | Sent outbox documents are deleted after this (`sentAt` TTL) |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` / `Config.IdempotencyRetention` | 30d | Processed-event markers are deleted after this (`processedAt` TTL) |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS` / `Config.ExternalCallsRetention` | 30d | External-call records, after their last update |
| `SNODRA_SAGAS_ENDED_RETENTION_MS` / `Config.SagasEndedRetention` | 30d | Ended sagas |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS` / `Config.SagasDispatchRetention` | 7d | Dispatched saga entries |
| `SNODRA_DEADLINES_RETENTION_MS` / `Config.DeadlinesRetention` | 7d | Fired or cancelled deadlines |
| `SNODRA_SAGAS_FAILED_RETENTION_MS` / `Config.SagasFailedRetention` | 30d | What failed for good |

`mongo.FromEnv` reads the URI, the database and the retentions (each positive, also in the unit form; a value
it cannot read makes `New` fail, naming the variable); an unset retention keeps its default. The
dead letters' retention is the core's `SNODRA_EVENTS_DEAD_LETTER_RETENTION_MS`. `Store.InitSchema`
creates every index and TTL index idempotently; `SNODRA_STORE_INIT_SCHEMA=false` makes `App.Start`
check them instead (keys, uniqueness, partial filter, TTL): a TTL that differs fails naming the index, the retention's
variable and both values. A retention above `2147483647s` fails `New` naming its variable and the bound. Every
dead-letter read and write leaves out a letter whose `expireAt` passed. A transaction or session of another message
store, of any implementation (the core's `snodra.WithTransaction` marker), is refused before anything is written. Give
every instance sharing a database the same retentions. The full Go settings
are in [Go configuration](/docs/messaging/go/configuration/#mongodb-mongofromenv).

Python, through `MongoConfig.from_env` and `MongoConfig`:

| Setting | Default | Meaning |
|---|---|---|
| `SNODRA_STORE_MONGO_URI` | required | The connection string, `mongodb://...` or `mongodb+srv://...`; the database must be a replica set (a single-node one is enough) |
| `SNODRA_STORE_MONGO_DATABASE` | the URI's | The service's database, which holds the shared collections; optional when the URI names one (set, it wins), required when it names none |
| `SNODRA_OUTBOX_RETENTION_MS` (`outbox_retention`) | 7d | Sent outbox documents are deleted after this (`sentAt` TTL) |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` (`idempotency_retention`) | 30d | Processed-event markers are deleted after this (`processedAt` TTL) |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS` (`external_calls_retention`) | 30d | External-call records, after their last update |
| `SNODRA_SAGAS_ENDED_RETENTION_MS` (`sagas_ended_retention`) | 30d | Ended sagas |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS` (`sagas_dispatch_retention`) | 7d | Dispatched saga entries |
| `SNODRA_DEADLINES_RETENTION_MS` (`deadlines_retention`) | 7d | Fired or cancelled deadlines |
| `SNODRA_SAGAS_FAILED_RETENTION_MS` (`sagas_failed_retention`) | 30d | What failed for good |

`MongoConfig.from_env()` reads the URI, the database and the retentions (each positive, also in the unit form, never
both; a value it cannot read raises `ConfigurationError` naming the variable). A retention above `2147483647s` is refused
naming its variable. A printed `MongoConfig` shows of the URI only its
scheme. `StoreLifecycle.init_schema()` creates every index and TTL index idempotently;
`SNODRA_STORE_INIT_SCHEMA=false` makes `App.start()` check them instead; a TTL that differs names the index, the
collection, the retention variable and both values. Give every instance sharing a
database the same retentions. Every dead-letter read and write leaves out a letter whose `expireAt` passed (its id is
free to park again), an empty claim owner is refused as invalid, and a session of another message store is refused. The package is `snodra-messaging-mongo`; the full Python settings are in
[Python configuration](/docs/messaging/python/configuration/#mongodb-mongoconfigfrom_env).

TypeScript, through `mongoConfigFromEnv()` and `mongo()`:

| Setting | Default | Meaning |
|---|---|---|
| `uri` | `SNODRA_STORE_MONGO_URI`, required | The connection string, `mongodb://...` or `mongodb+srv://...`; the database must be a replica set (a single-node one is enough) |
| `database` | the database the URI names; `SNODRA_STORE_MONGO_DATABASE` set wins | The service's database, which holds the shared collections; optional when the URI names one, required when it names none |
| `maxPoolSize` | the driver's `100` | The connection pool's size; TypeScript-only, no environment variable |
| `outboxRetention` (`SNODRA_OUTBOX_RETENTION_MS`), since 0.4.0 | 7d | Sent outbox documents are deleted after this (`sentAt` TTL) |
| `idempotencyRetention` (`SNODRA_IDEMPOTENCY_RETENTION_MS`), since 0.4.0 | 30d | Processed-event markers are deleted after this (`processedAt` TTL) |
| `externalCallsRetention` (`SNODRA_EXTERNAL_CALLS_RETENTION_MS`), since 0.4.0 | 30d | External-call records, after their last update |
| `sagasEndedRetention` (`SNODRA_SAGAS_ENDED_RETENTION_MS`), since 0.4.0 | 30d | Ended sagas |
| `sagasDispatchRetention` (`SNODRA_SAGAS_DISPATCH_RETENTION_MS`), since 0.4.0 | 7d | Dispatched saga entries |
| `deadlinesRetention` (`SNODRA_DEADLINES_RETENTION_MS`), since 0.4.0 | 7d | Fired or cancelled deadlines |
| `sagasFailedRetention` (`SNODRA_SAGAS_FAILED_RETENTION_MS`), since 0.4.0 | 30d | What failed for good |

`mongo()` refuses a blank connection string, a missing database (neither the field nor the URI names one) and a
`maxPoolSize` that is not a positive whole number, with `ConfigurationError` naming the field — never a part of the
connection string, which can hold a password. The store creates the outbox and marker indexes and TTLs and the
dead letters' indexes and their per-letter expiry; `processor_control` is created by the first control write and has no
index besides `_id`. Before 0.4.0 the TTLs were the layout's defaults (7 days for sent outbox entries, 30 days for
markers) and had no setting. Since 0.4.0 `mongoConfigFromEnv()` reads the retentions (each a positive duration with
its unit form, never both; a blank variable keeps the default, and a value it cannot read is a `ConfigurationError`
naming the variable and its value) and each TTL index takes its retention in whole seconds, rounded down as in Go and
Python; a retention above 2^31−1 seconds is refused naming its variable.
`initSchema()` leaves an existing index as it is, and `checkSchema()` refuses one whose TTL differs, naming the index
and the variable: every instance sharing a database needs the same retentions. Its tests run against MongoDB 8.0.15 as a
single-node replica set, on Node 24 and 26, and they run all 30 message-store kit checks (the nine outbox and marker,
the nine dead-letter and processor-control and the twelve saga and external-call) ([TypeScript events](/docs/messaging/typescript/api/#events)).

**Changed in 0.4.0: a transaction's body runs once.** Earlier releases ran `store.transaction()` through the
driver's `withTransaction`, which quietly runs the whole body again on a transient error, in the body or at commit, so
an event handler inside it could run more times than the consumer's attempts. Since 0.4.0 a transient error rolls the
transaction back and surfaces as `MessageStoreConflictError`. A commit whose outcome is unknown is an ordinary
failure (`MessageStoreFailedError`), never committed again, and a service calling `store.transaction` directly must
retry a conflict itself. `acceptExternal` rejects with the conflict, and a dead-letter retry fails and keeps the
letter. The consumer counts a conflict as one of its attempts, so under heavy contention on the same documents an
event can be dead-lettered. The saga stage retries a conflict with its conflict backoff. This matches the Kotlin,
Python and Go MongoDB add-ons.

Since 0.4.0 the TypeScript store also implements the external-call records and the
saga records, with the layout's indexes and TTLs, and passes all 30 kit checks; their TTLs come from
the retentions above. An outbox entry's `key`, `sentAt` and `failedAt` are left out when they have no value, never
written as `null`, and an external call's writes are conditional on its key, status, owner and lease only. A `sagaFailures.discard` called from inside the retry handler of the
same parked event blocks until the server's transaction lifetime limit (60 s by default) aborts that retry.

## Guarantees

- **Transactions, not a side write.** The store joins the service's transaction through a MongoDB
  session. The database must be a **replica set**; a single-node replica set is enough.
- **The outbox is atomic with your state.** A rollback leaves no event and no marker.
- **Only its own transaction.** A write in the caller's transaction refuses a transaction that is not the store's own
  (another MongoDB store's, another database's, a JDBC or JPA manager's) with an error, as the SQL store refuses one
  that does not hold its connection: the write would otherwise run outside it.
- **The outbox is the `outbox` collection.** One document per appended event: `_id` is the event id
  (a string), with `type`, `key` (absent when the event has none), `headers`, `payload` (the event's
  JSON object as a BSON document), `createdAt`, `seq`, `sentAt` (absent until sent), `attempts` and
  `failedAt` (absent until given up); `owner` and `leaseUntil` are there while a relay holds the entry.
  The `sentAt_1_createdAt_1_seq_1` index orders claims and `sentAt_ttl` removes sent entries after the
  outbox retention.
- **Markers are in `processed_events`.** `_id` is `processor:<processor>:<eventId>` (the stage-1
  marker of a handler), with `type`, `processedAt`, and `processor`, `topic` (the source), `partition` (the segment)
  and `offset` (the position);
  `processedAt_ttl` removes them after the idempotency retention.
- **Shared data layout.** The collections and document fields are the ones the Kotlin library has
  always written — `outbox`, `processed_events`, `dead_letters`, `processor_control`,
  `external_calls`, `sagas`, `saga_dispatch`, `saga_dispatch_leases`, `deadlines`, `saga_failures`.
  A Kotlin, Rust, Go, Python or TypeScript instance can share one database, and existing data needs no migration. Every
  field and index: [MongoDB layout](/docs/library-authors/mongodb-layout/).
- **No `_class` fields.** Documents are explicit, so a schema change in one library does not break
  the other.
- **One database per logical service.** Instances share it; two different services keep separate
  databases, because markers and claims carry no service name.
- **Every port in Go and Python.** The Go library (from 0.7.0) and the Python library (from 0.8.0) implement the outbox, the processed-event
  markers, the dead letters, the processor control, the external-call records and the saga records; their claims,
  marks and retentions follow the shared layout, and times they stamp themselves come from the application's clock.
- **Every port in TypeScript.** The TypeScript store implements the outbox, the processed-event markers, the dead
  letters and the processors' control state and, since 0.4.0, the external-call records and the saga records, in the
  same collections and document fields, with the layout's indexes and TTLs.

## Capabilities

| Port | Kotlin | Rust | Go | Python | TypeScript |
|---|---|---|---|---|---|
| Outbox | yes | yes | yes | yes | yes |
| Processed events | yes | yes | yes | yes | yes |
| Dead letters | yes | yes | yes (0.6.0) | yes (0.7.0) | yes |
| Processor control | yes | yes | yes (0.6.0) | yes (0.7.0) | yes |
| External calls | yes | yes | yes (0.7.0) | yes (0.8.0) | yes (0.4.0) |
| Sagas | yes | yes | yes (0.7.0) | yes (0.8.0) | yes (0.4.0) |

## Read next

- Collections, fields and indexes: [the messaging model](/docs/messaging/).
- Kotlin settings: [Kotlin configuration](/docs/messaging/kotlin/configuration/).
- The Go settings and API: [Go configuration](/docs/messaging/go/configuration/#mongodb-mongofromenv) and
  [Go events](/docs/messaging/go/api/#events).
- The Python settings and API: [Python configuration](/docs/messaging/python/configuration/#mongodb-mongoconfigfrom_env) and
  [Python events](/docs/messaging/python/api/#events).
- The TypeScript add-on's settings and API: [TypeScript configuration](/docs/messaging/typescript/configuration/) and
  [TypeScript events](/docs/messaging/typescript/api/#events).
- The other message store: [SQL](/docs/add-ons/sql-message-store/).
- Why the transaction matters: [Consistency](/docs/concepts/consistency/).
