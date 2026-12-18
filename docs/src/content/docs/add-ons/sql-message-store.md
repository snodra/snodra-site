---
title: "SQL message store"
---

The message store in the service's own relational database: **PostgreSQL 13 or later**, or **MySQL
8.0.17 or later** (InnoDB, a STRICT `sql_mode`). MariaDB is not supported. Use it when the service
already owns a relational database and wants the outbox in the same transaction as its rows.

## Artifact

| Library | Coordinate |
|---|---|
| Kotlin | `com.damoreira.snodra:snodra-messaging-jdbc:0.13.+` |
| Rust | `snodra-messaging-sqlx = "0.17"`, with feature `postgres` or `mysql` |
| Go | `github.com/snodra/snodra-messaging-go/sql` (`go get github.com/snodra/snodra-messaging-go/sql@v0.24.1`) |
| Python | `snodra-messaging-sql` (`pip install snodra-messaging-sql~=0.22.2`) |
| TypeScript | `snodra-messaging-sql@0.5.0` (`npm install snodra-messaging-sql@0.5.0`) |

The Kotlin module runs on the application's `DataSource` through Spring's `JdbcClient`; it needs at
least two connections in the pool. The Rust crate runs on `sqlx` and takes your pool. The Go module
is one add-on module: `sql.New(sql.FromEnv())` owns its `*sql.DB` (ten connections by default, at
least two), and the store is passed to `snodra.New` with `WithStore`
([Go events](/docs/messaging/go/api/#events)). The Python package is `snodra-messaging-sql`:
`SqlStore(SqlConfig.from_env())` owns its connection pool on `asyncpg` (PostgreSQL) or `asyncmy`
(MySQL), and the store is passed to `snodra.App` with `store=`
([Python events](/docs/messaging/python/api/#events)). The TypeScript package is `snodra-messaging-sql@0.5.0` on
npm: `sql(sqlConfigFromEnv())` owns its `pg` or `mysql2` pool, and it is passed to
`new App(settings, { store })` ([TypeScript events](/docs/messaging/typescript/api/#events)).

## Configuration

Kotlin reads the shared variables ([Configuration](/docs/library-authors/configuration/#sql-and-mongodb-add-ons)) onto
its own properties:

| Variable | Kotlin property | Default | Meaning |
|---|---|---|---|
| — | `snodra.messaging.store.type` | the only one | `jdbc` chooses this store when another message store is on the classpath |
| `SNODRA_STORE_INIT_SCHEMA` | `snodra.messaging.store.init-schema` | `true` | Apply the schema at startup; `false` checks version 1 or later is present |
| `SNODRA_STORE_SQL_DIALECT` | `snodra.messaging.store.jdbc.dialect` | detected | `postgresql` or `mysql`; override only for a compatible database |
| `SNODRA_STORE_SQL_NOTIFY` | `snodra.messaging.store.jdbc.notify` | `true` | PostgreSQL: appends wake the relay with `LISTEN`/`NOTIFY`; turn it off behind PgBouncer in transaction mode |
| `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` | `snodra.messaging.store.jdbc.purge-interval` | `1m` | How often retention runs; `0` turns the purge off |
| `SNODRA_STORE_SQL_URL` | `spring.datasource.url` | required | The connection; the rest of `spring.datasource.*` is the service's normal Spring Boot settings |

Rust: `SqlxSettings::from_env()` reads `SNODRA_STORE_SQL_NOTIFY` and `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` (or
`SNODRA_STORE_SQL_PURGE_INTERVAL=1m`) and refuses `SNODRA_STORE_SQL_DRIVER`, naming `SNODRA_STORE_SQL_DIALECT`; the
dialect is the pool's type and the pool is built in code, so it reads neither the URL nor the dialect.
`SNODRA_STORE_INIT_SCHEMA` is the core's; the purge keeps what the `SNODRA_*_RETENTION_MS` variables of `Config::from_env` say
(`SNODRA_OUTBOX_RETENTION_MS` 7 d and `SNODRA_IDEMPOTENCY_RETENTION_MS` 30 d among them; each at least 1000).

Go, through `sql.FromEnv` and `sql.Config`:

| Setting | Default | Meaning |
|---|---|---|
| `SNODRA_STORE_SQL_URL` | required | `postgres://...`, `postgresql://...`, `mysql://...`, or a native `go-sql-driver/mysql` DSN |
| `SNODRA_STORE_SQL_DIALECT` / `Config.Dialect` | detected from the URL | `postgresql` or `mysql`; set it only for a URL whose scheme does not say (a native MySQL DSN is detected); another value, `postgres` included, is refused, and so is the old `SNODRA_STORE_SQL_DRIVER` |
| `SNODRA_STORE_SQL_NOTIFY` / `Config.Notify` | `true` | PostgreSQL: `pg_notify('snodra_outbox', '')` in the append's transaction wakes the relay; turn it off behind PgBouncer in transaction mode. MySQL always polls |
| `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` | 60000 | How often retention runs; `0` turns the purge off |
| `Config.MaxOpenConns` / `Config.MaxIdleConns` | 10 / 5 | The pool; at least two connections, because a write that commits on its own inside the service's transaction takes a second one. Each idempotent event in flight (`IdempotentEventHandler`) takes two: size the pool above the number of processors plus the concurrent `AcceptExternal` calls |
| `Config.ConnMaxLifetime` | 30m | How long a pooled connection is reused |
| `SNODRA_OUTBOX_RETENTION_MS` / `Config.OutboxRetention` | 7d | Sent outbox rows |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` / `Config.IdempotencyRetention` | 30d | Processed-event markers |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS`, `SNODRA_SAGAS_ENDED_RETENTION_MS`, `SNODRA_SAGAS_FAILED_RETENTION_MS` / `Config.ExternalCallsRetention`, `Config.SagasEndedRetention`, `Config.SagasFailedRetention` | 30d | External calls after their last update, ended sagas, what failed for good |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS`, `SNODRA_DEADLINES_RETENTION_MS` / `Config.SagasDispatchRetention`, `Config.DeadlinesRetention` | 7d | Dispatched saga entries, fired or cancelled deadlines |

`sql.FromEnv` reads the URL, the dialect, notify, the purge interval and the retentions
(each positive, also in the unit form; a value it cannot read makes `New` fail, naming the variable) and
leaves the rest at their defaults. `SNODRA_STORE_INIT_SCHEMA` (the core variable) decides whether
`App.Start` applies V1 or checks the schema. `New` refuses an external-call retention not longer than
`SNODRA_EXTERNAL_CALLS_LEASE_MS`, and a dispatch retention not longer than `SNODRA_SAGAS_RELAY_LEASE_MS`, naming both.
A purge batch deletes a row only if it still matches the condition at delete time (on PostgreSQL the condition is
repeated outside the batch's subquery). A transaction of another message store, of any implementation (the core's
`snodra.WithTransaction` marker), is refused. The full Go settings are in
[Go configuration](/docs/messaging/go/configuration/#sql-sqlfromenv).

Python, through `SqlConfig.from_env` and `SqlConfig`:

| Setting | Default | Meaning |
|---|---|---|
| `SNODRA_STORE_SQL_URL` | required | `postgres://...`, `postgresql://...`, or `mysql://...` |
| `SNODRA_STORE_SQL_DIALECT` / `SqlConfig.dialect` | detected from the URL | `postgresql` or `mysql`; set it only for a URL whose scheme does not say; another value, `postgres` included, is refused, and so is the old `SNODRA_STORE_SQL_DRIVER` |
| `SNODRA_STORE_SQL_NOTIFY` / `SqlConfig.notify` | `true` | PostgreSQL: `pg_notify('snodra_outbox', '')` in the append's transaction wakes the relay; turn it off behind PgBouncer in transaction mode. MySQL always polls |
| `SNODRA_STORE_SQL_PURGE_INTERVAL_MS` / `SqlConfig.purge_interval` | 60000 | How often retention runs; `0` turns the purge off, in the environment and in code (a negative `purge_interval` in code does too) |
| `SqlConfig.min_size` / `SqlConfig.max_size` | 1 / 10 | The connection pool (at least two connections, because a write that commits on its own inside the service's transaction takes a second one) |
| `SNODRA_OUTBOX_RETENTION_MS` (`outbox_retention`) | 7d | Sent outbox rows |
| `SNODRA_IDEMPOTENCY_RETENTION_MS` (`idempotency_retention`) | 30d | Processed-event markers |
| `SNODRA_EXTERNAL_CALLS_RETENTION_MS`, `SNODRA_SAGAS_ENDED_RETENTION_MS`, `SNODRA_SAGAS_FAILED_RETENTION_MS` (`external_calls_retention`, `sagas_ended_retention`, `sagas_failed_retention`) | 30d | External calls after their last update, ended sagas, what failed for good |
| `SNODRA_SAGAS_DISPATCH_RETENTION_MS`, `SNODRA_DEADLINES_RETENTION_MS` (`sagas_dispatch_retention`, `deadlines_retention`) | 7d | Dispatched saga entries, fired or cancelled deadlines |

`SqlConfig.from_env()` reads the URL, dialect, notify, purge interval and the retentions (each positive, also in the
unit form, never both) and leaves the pool at its defaults; a value it cannot read, or a configuration `SqlConfig`
refuses, raises `snodra.ConfigurationError` (a `ValueError`) naming the variable or field. The store's name stays `postgres` or `mysql`. A printed
`SqlConfig` shows of the URL only its scheme.
`SNODRA_STORE_INIT_SCHEMA` (the core variable) decides whether `App.start()` applies V1 or checks the schema.
The package is `snodra-messaging-sql`; the full Python settings are in
[Python configuration](/docs/messaging/python/configuration/#sql-sqlconfigfrom_env).

TypeScript, through `sqlConfigFromEnv()` and `sql()`:

| Setting | Default | Meaning |
|---|---|---|
| `url` | `SNODRA_STORE_SQL_URL`, required | `postgres://...`, `postgresql://...` or `mysql://...` |
| `dialect` | the URL's scheme (`SNODRA_STORE_SQL_DIALECT`) | `postgresql` or `mysql`; set it only when the scheme does not say; `postgres` and the old `SNODRA_STORE_SQL_DRIVER` are refused, the old name naming `SNODRA_STORE_SQL_DIALECT` |
| `notify` | `true` (`SNODRA_STORE_SQL_NOTIFY`; shared boolean rules, blank is unset) | PostgreSQL: an append's transaction sends `NOTIFY snodra_outbox` and the store listens, so the relay claims at once; turn it off behind PgBouncer in transaction mode. MySQL always polls |
| `maxConnections` | `10`, at least 2 | The pool: a write that commits on its own inside the service's transaction takes a second connection |
| `purgeInterval` (`SNODRA_STORE_SQL_PURGE_INTERVAL_MS`, unit form `_PURGE_INTERVAL`), since 0.4.0 | 60000 | How often retention runs in code (milliseconds): absent or `0` keeps the 60000 default, and a negative field turns the purge off. In the variable, `0` turns the purge off and a negative value is refused |
| `outboxRetention` (`SNODRA_OUTBOX_RETENTION_MS`, unit form `_RETENTION`), since 0.4.0 | 7d | Sent outbox rows |
| `idempotencyRetention` (`SNODRA_IDEMPOTENCY_RETENTION_MS`, unit form `_RETENTION`), since 0.4.0 | 30d | Processed-event markers |
| `externalCallsRetention`, `sagasEndedRetention`, `sagasFailedRetention` (`SNODRA_EXTERNAL_CALLS_RETENTION_MS`, `SNODRA_SAGAS_ENDED_RETENTION_MS`, `SNODRA_SAGAS_FAILED_RETENTION_MS`; each with its unit form), since 0.4.0 | 30d | External calls after their last update, ended sagas, what failed for good |
| `sagasDispatchRetention`, `deadlinesRetention` (`SNODRA_SAGAS_DISPATCH_RETENTION_MS`, `SNODRA_DEADLINES_RETENTION_MS`; each with its unit form), since 0.4.0 | 7d | Dispatched saga entries, fired or cancelled deadlines |

Since 0.4.0 `sqlConfigFromEnv()` reads the dialect, notify, the purge interval and the retentions (each a positive
duration with its unit form, never both; a blank variable keeps the default, and a value it cannot read or a duration
set in both forms is a `ConfigurationError` naming the variable and its value), and the store's one background loop
purges by them, as the Go and Python stores do. `sql()` refuses a blank URL, a dialect that is neither `postgresql`
nor `mysql`, a URL whose scheme names neither, and a pool below two, with `ConfigurationError` naming the field — never
a part of the URL, which can hold a password. A
MySQL 8.4 server authenticates with `caching_sha2_password`; over a plaintext connection `mysql2` needs the server's
public key, which it fetches only with `?allowPublicKeyRetrieval=true` in the URL (or with TLS). The store
implements the outbox, the processed-event markers, the dead letters, the processors' control state and, since 0.4.0,
the external calls and the sagas, in the same tables.
`App.start` applies the schema (`SNODRA_STORE_INIT_SCHEMA`) or checks it; the tests run against PostgreSQL 17.7 and
MySQL 8.4.7, on Node 24 and 26, and they run all 30 message-store kit checks (the nine outbox and marker,
the nine dead-letter and processor-control and the twelve saga and external-call) on both ([TypeScript events](/docs/messaging/typescript/api/#events)).

The external-call records and the saga records are on the same V1 tables, their writes conditional on the record's
key, status, owner and lease only (not attempts or update time), and the store passes all 30 kit checks
on both engines. Its background loop
purges what the retentions above let go, every `purgeInterval`, with the Go and Python stores' predicates, in batches
of 1000: a row still in use (an unsent outbox entry, a live saga, a pending dispatch entry, a scheduled deadline) is
never deleted, nor is a row another transaction makes current again while the purge waits for its lock. Each batch
waits at most 5 s for a row lock (`lock_timeout` on PostgreSQL, `innodb_lock_wait_timeout` on MySQL); a step that
meets a longer one is skipped with a warning and tried again at the next purge. A failed purge is reported with
`process.emitWarning` without ending the loop, and `purgeExpired()` is the same purge as a public call. Before 0.4.0 the loop swept only expired dead letters. A discard of a parked saga event, or a second instance's retry of it, waits for a retry already running its handler: on
PostgreSQL with no bound, on MySQL until `innodb_lock_wait_timeout` ends it with a conflict error, as in Kotlin and
Python.

The schema is the published layout: [`V1__snodra.sql` for PostgreSQL](/docs/library-authors/sql/v1/postgresql/V1__snodra.sql)
and [`V1__snodra.sql` for MySQL](/docs/library-authors/sql/v1/mysql/V1__snodra.sql), byte-identical in
every add-on and checked against its published SHA-256.

## Guarantees

- **Joins the service's transaction.** `DataSourceTransactionManager` and `JpaTransactionManager`
  both bind the connection, so a business write, the outbox entry and the marker commit together.
  In Rust the crate takes the service's transaction through its own helper. In Go `store.Begin`
  returns a context carrying the transaction and `store.Tx` returns its `*sql.Tx` for the service's
  own writes; `store.WithTx` and `store.WithConn` bind a transaction or connection the service
  began. In Python `async with store.transaction():` binds the transaction to the context, and
  `store.transaction(conn=conn)` binds a connection the service began. A store call outside a
  transaction runs in a short READ COMMITTED transaction of its own.
- **One schema per logical service.** The tables are `snodra_outbox`, `snodra_processed_events`,
  `snodra_dead_letters`, `snodra_processor_control`, `snodra_external_calls`, `snodra_sagas`,
  `snodra_saga_associations`, `snodra_saga_dispatch`, `snodra_saga_dispatch_leases`, `snodra_deadlines` and
  `snodra_saga_failures` (plus `snodra_schema`). Every column and stored value is shared with the other libraries, so any
  of them can share one database.
- **Safe competing relays.** Claims use `SELECT ... FOR UPDATE SKIP LOCKED`; a crashed claimer's rows
  are claimed again after its lease.
- **The purge deletes only what still matches.** The Kotlin store's purge (every
  `snodra.messaging.store.jdbc.purge-interval`, in batches of 1000) deletes a row only if it still matches the purge's
  condition at the moment of the delete: a row another transaction updated while the purge waited for its lock is kept.
- **PostgreSQL wake-up.** `pg_notify('snodra_outbox', '')` runs inside the append's transaction, so a
  rollback sends nothing and a commit wakes the relay at once.
- **No silent truncation.** A missing STRICT mode, an old server, MariaDB or a one-connection pool
  fails the startup with a message naming what is supported.
- **Every port in Go and Python.** The Go library (from 0.7.0) and the Python library (from 0.8.0) implement the outbox, the processed-event
  markers, the dead letters, the processor control, the external-call records and the saga records, on the shared tables listed above.
- **Every port in TypeScript.** The TypeScript store implements the outbox, the processed-event markers, the dead
  letters, the processors' control state and, since 0.4.0, the external-call records and the saga records on the same
  V1 tables, with the shared lock at `initSchema`.

The schema files are versioned (`V1__snodra.sql`) and the schema is applied once at startup unless
the service runs its own migration. The Go store embeds the published files and checks their SHA-256
values; `InitSchema` takes the shared database lock, so instances of any library starting together
apply V1 once.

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

- The full SQL add-on reference: [the messaging model](/docs/messaging/).
- Kotlin settings: [Kotlin configuration](/docs/messaging/kotlin/configuration/).
- The Go settings and API: [Go configuration](/docs/messaging/go/configuration/#sql-sqlfromenv) and
  [Go events](/docs/messaging/go/api/#events).
- The Python settings and API: [Python configuration](/docs/messaging/python/configuration/#sql-sqlconfigfrom_env) and
  [Python events](/docs/messaging/python/api/#events).
- The TypeScript add-on's settings and API: [TypeScript configuration](/docs/messaging/typescript/configuration/) and
  [TypeScript events](/docs/messaging/typescript/api/#events).
- The other message store: [MongoDB](/docs/add-ons/mongodb-message-store/).
- The transaction guarantee: [Consistency](/docs/concepts/consistency/).
