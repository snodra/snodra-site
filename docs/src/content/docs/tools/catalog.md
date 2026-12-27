---
title: "Schema catalogue add-on"
---

`snodra-catalog` gives the server's [schema catalogue](/docs/server/catalog/) a memory. The server keeps no state:
its catalogue shows the contracts the services register now and forgets one when its last instance leaves. The
add-on records every contract version the servers accept in PostgreSQL, checks each new document version against
the recorded ones under the type's compatibility policy, keeps the deprecation and retirement of contracts, and
audits who changed what. Every server of a deployment uses the same add-on, so a pod is checked the same way
whichever server it registers with.

- **History**: every contract version any server accepted, with both documents, first and last seen, and the
  services that registered it.
- **Compatibility**: each new document version is checked under the type's policy (`BACKWARD` by default); the
  servers warn about, or refuse, a breaking registration.
- **Lifecycle**: deprecate a contract (with a message and a retirement date) or retire it; the servers tell its
  callers and refuse new registrations of a retired contract.
- **Audit**: who registered, set a policy, deprecated or retired what, and when.
- **A CI check**: `snodra-catalog check` asks whether a schema file would break its readers before it is deployed.
- **An export**: `snodra-catalog export` writes a server's live catalogue as JSON Schema files and an index, for
  client generators.

The servers call the add-on from Snodra Server 0.12.0; the dashboard's history, audit and actions need Snodra
Server 0.13.0. What a server does with each answer is on [the schema catalogue page](/docs/server/catalog/#the-snodra-catalog-add-on).

## Install

A server, PostgreSQL and the add-on with Docker Compose:

```yaml
services:
  snodra-server:
    image: snodra/snodra-server:0.15.0
    ports: ["7000:7000", "7001:7001"]
  catalog-db:
    image: postgres:18
    environment:
      POSTGRES_USER: catalog
      POSTGRES_PASSWORD: secret
      POSTGRES_DB: catalog
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U catalog -d catalog"]
      interval: 5s
      timeout: 3s
      retries: 10
    volumes: ["catalog-data:/var/lib/postgresql"]
  snodra-catalog:
    # Built from the release's tag (see the note below).
    build:
      context: https://github.com/snodra/snodra-catalog.git#v0.2.0
    environment:
      SNODRA_SERVER_ADDRESS: static://snodra-server:7000
      SNODRA_CATALOG_DATABASE_URL: postgres://catalog:secret@catalog-db:5432/catalog
    restart: unless-stopped
    depends_on:
      snodra-server:
        condition: service_started
      catalog-db:
        condition: service_healthy
volumes:
  catalog-data:
```

The image `snodra/snodra-catalog` is published on Docker Hub once the release's image step runs; until then Compose
builds it from the release's tag, as above. Once it is published, replace the `build:` with
`image: snodra/snodra-catalog:0.2.0`.

Or the binary from a [release](https://github.com/snodra/snodra-catalog/releases) (Linux and Windows; the macOS archives are best-effort and may be attached later):

```sh
SNODRA_SERVER_ADDRESS=static://hub:7000 \
SNODRA_CATALOG_DATABASE_URL=postgres://catalog:secret@db:5432/catalog \
snodra-catalog
```

It registers with every server as the service `snodra-catalog` and runs its migrations at startup. Several
replicas may run against one database. With several servers, `SNODRA_SERVER_ADDRESS` lists them all, as for any
service. `snodra-catalog --health-check` probes its gRPC health service (the image's `HEALTHCHECK`),
`snodra-catalog --version` prints the version.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_CATALOG_DATABASE_URL` | required | the PostgreSQL database, `postgres://user:password@host:port/db` (never logged) |
| `SNODRA_CATALOG_ENFORCEMENT` | `warn` | `warn`: the servers accept an incompatible or content-changed registration with a warning and a `Notice`; `refuse`: they refuse it (see [what `refuse` covers](#what-refuse-covers)) |
| `SNODRA_CATALOG_DEFAULT_POLICY` | `BACKWARD` | the policy of a type without one of its own |
| `SNODRA_CATALOG_AUDIT_RETENTION_DAYS` | `400` | how long audit entries are kept; `0` keeps them for ever |
| `SNODRA_CATALOG_HEALTH_LISTEN` | `0.0.0.0:7090` | the gRPC health service (`grpc.health.v1.Health`), or `off` |
| `SNODRA_OTLP_ENDPOINT` | unset | where metrics are pushed over OTLP gRPC |

The server connection is the Rust library's: `SNODRA_SERVER_ADDRESS`, `SNODRA_SERVER_TOKEN` (or OAuth2, mTLS) and the
other `SNODRA_*` settings. Logs are JSON lines on stdout (`RUST_LOG`, default `info`). A wrong value stops the start
with a message naming the variable.

The servers' side has four settings of its own ([server settings](/docs/server/configuration/server/)):
`SNODRA_SERVER_CATALOG_ADDON` (`optional` by default; `required` refuses a new pod's first `Register` while the
add-on is not connected), `SNODRA_SERVER_CATALOG_CHECK_TIMEOUT` (2 s), `SNODRA_SERVER_CATALOG_REFRESH` (10 s, how
often a server reads the lifecycle) and `SNODRA_SERVER_CATALOG_UNCHECKED_QUEUE` (10 000).

## Access control

With access control on, the servers' ACL needs:

| Who | Entry |
|---|---|
| the add-on | an entry for service `snodra-catalog` with `catalog = true` (only that service may register `snodra.catalog.*`; `handle` never grants it) |
| the CI check | a credential for service `snodra-catalog-check`; reading (`Check`, `History`, `Lifecycle`) needs no `send` pattern |
| the export | a credential the server accepts for its `Catalog` service (any ACL token, service JWT or client certificate with an entry; for OAuth2 the client `snodra-catalog-export`) |
| catalogue admins | `catalog-admin = true`: sending `Audit`, `SetPolicy`, `Deprecate`, `Undeprecate`, `Retire` and `Accept` over gRPC, and the dashboard's catalogue actions |

```toml
[[token]]
token_sha256 = "…"
service = "snodra-catalog"
catalog = true

[[token]]
token_sha256 = "…"
service = "platform-admin"
catalog-admin = true
```

The dashboard's actions also take the dashboard write token (`SNODRA_SERVER_DASHBOARD_WRITE_TOKEN`). The server
writes the actor of every admin command: the caller's service, or `write-token`. See
[ACL rights](/docs/server/operations/#acl-rights).

## Policies

A type has one policy: `BACKWARD`, `FORWARD`, `FULL` or `NONE`, and `BACKWARD_TRANSITIVE`, `FORWARD_TRANSITIVE`,
`FULL_TRANSITIVE`. A type's payload documents form one version line and its response documents another (an event
has only the payload line). A new document version is compared with the highest recorded lower version of its line,
or every lower one under a `_TRANSITIVE` policy; a recorded version is compared for content, and answers the verdict
it was recorded with (see [Breaking versions and Accept](#breaking-versions-and-accept)).

| Policy | Payload, event | Response |
|---|---|---|
| `BACKWARD` | the new version reads the old | the old version reads the new |
| `FORWARD` | the old version reads the new | the new version reads the old |
| `FULL` | both | both |
| `NONE` | nothing | nothing |

The checker compares the JSON Schema subset the official libraries generate (`type`, `enum`, `properties`,
`required`, `additionalProperties`, `items`, `uniqueItems`, `anyOf`, `oneOf`, `contentEncoding`). Any other
keyword (`$ref`, `allOf`, `patternProperties`, …) answers `cannot-prove`, naming it: it never calls compatible what
it cannot compare. The full rules are in the [README](https://github.com/snodra/snodra-catalog#compatibility).

A `Check` carries at most 256 contracts, each schema at most 64 KiB in its canonical form and nested at most 100
levels (the servers' limits); a comparison stops after one million schema node visits and answers `cannot-prove`
(`too complex to compare`).

Set a policy on the dashboard's Catalogue page (Policy… on a row), with
`PUT /api/v1/catalog/policies/{type}` ([Admin routes](/docs/server/catalog/#admin-routes)), or by sending
`snodra.catalog.SetPolicy` from a service with `catalog-admin`.

## Breaking versions and Accept

The add-on keeps, for each recorded document, the verdict the server recorded it with. A version a server let
through as `incompatible` or `content-changed` (under `warn`, or registered unchecked during an outage and judged
later) does **not** become the accepted baseline by being recorded: every later check of the same documents answers
that verdict, with its reasons, so under `refuse` a new pod with them is refused. A version recorded unchecked is
compared with the lower versions again at every check.

When the change is intended, accept it: **Accept…** on the dashboard's Catalogue page (shown on a row whose last
check is `incompatible` or `content-changed`, behind a confirmation), `POST /api/v1/catalog/lifecycle/accept`
`{"contract": {...}}` ([Admin routes](/docs/server/catalog/#admin-routes)), or `snodra.catalog.Accept` from a service
with `catalog-admin`. It is audited `accepted` with the actor; the contract's documents answer `compatible` from then
on, on every server. Accept needs server 0.14.0.

Two servers (or one pod that changed its documents without a new version) may record different documents for one
version: the first stays on the line, the other is kept as a **conflict**, audited `content-changed` with both
hashes, and logged as a warning by the server that recorded it. Both contents answer `content-changed` until an
admin accepts the contract. The dashboard's History marks such versions (`conflict`), and the ones whose breaking
verdict is not accepted yet.

## What `refuse` covers

`SNODRA_CATALOG_ENFORCEMENT=refuse` refuses a registration the add-on judges `incompatible` or `content-changed`
when it judges it. It does not cover:

- a registration accepted **unchecked** while the add-on was down or slow, with `SNODRA_SERVER_CATALOG_ADDON`
  `optional` (the default): it is judged late, its pod keeps serving and gets an `INCOMPATIBLE` notice (new pods with
  the same documents are then refused, until accepted);
- a **late verdict**: a check that finishes after the registration never disconnects a pod;
- contracts **already live** on a server with the same documents: a new pod of them is not checked again there.

For the strongest guarantee, set `SNODRA_SERVER_CATALOG_ADDON=required` on every server: a new pod's first
`Register` is then refused while the add-on does not answer, so nothing new registers unchecked.

## The CI check

`snodra-catalog check` asks the catalogue, through a server, how a schema file compares with the recorded history.
It connects as `snodra-catalog-check`, registers no handler, sends one `snodra.catalog.Check` and records nothing.

```sh
snodra-catalog check --hub hub.example.com:7000 \
  --type orders.PlaceOrder --kind command \
  --payload-version 2 --schema schemas/orders.PlaceOrder.v2.json \
  --response-version 1 --response-schema schemas/orders.PlaceOrder.reply.v1.json
```

```text
incompatible: command orders.PlaceOrder v2/1 (policy BACKWARD)
  payload v2: /properties/total: required by the reader, absent from the writer
```

| Exit | When |
|---|---|
| `0` | `compatible`, `new`, or `cannot-prove` without `--strict` |
| `1` | `incompatible`, `content-changed`, `retired`, or `cannot-prove` with `--strict` |
| `2` | a usage error, an unreadable file, a server that does not answer or refuses the session, or no catalogue add-on connected |

The token comes from `SNODRA_SERVER_TOKEN` or `SNODRA_SERVER_TOKEN_FILE` (`--token` is visible to other processes).
A file is read as a hand-written override (an object without `additionalProperties` is open); `--generated` reads it
as a library writes it (closed). Every argument is in the [README](https://github.com/snodra/snodra-catalog#the-ci-check).

## Exporting the catalogue

`snodra-catalog export` writes what a server's [live catalogue](/docs/server/catalog/#grpc) holds now as JSON Schema
files, for client generators. It reads the server's `Catalog` gRPC service once (`List` with `include_events`), so it
needs Snodra Server 0.15.0 or later, and neither the add-on nor its database.

```sh
SNODRA_SERVER_TOKEN_FILE=/run/secrets/snodra-token \
snodra-catalog export --hub hub.example.com:7000 --out contracts --events
```

It writes `<type>/v<payload>-r<response>.payload.schema.json` and `….response.schema.json` per command and query
contract, `events/<type>/v<payload>.schema.json` per event contract (with `--events`), and `index.json`: one row per
contract with `type`, `kind`, `payloadVersion`, `responseVersion`, `shared`, `subscription`, `override`,
`payloadHash`, `responseHash` and `files`. Each document is the canonical schema with `$id`
`snodra:<type>:<kind>:v<payload>` (`…:r<response>` for a response) and `title` set to the type name when it has none.
A type name that is not a safe file name is written as `sha256-<hex>`; `files` in the index always says where.
`--type` (repeatable) exports only the named types. Exit `0` when written, `2` for a usage or connection error, a
type that is not live, an output directory that is not empty, or a server whose catalogue is
[off](/docs/server/catalog/#switching-it-off) ("the catalogue is off on this hub": nothing is written).

quicktype (TypeScript, Go, Kotlin) and datamodel-code-generator (Python) read the files; the
[README](https://github.com/snodra/snodra-catalog#exporting-the-catalogue) has one command per language. The export
documents the wire: services still declare their contracts through their library's own message types, and
generated types must match those, not replace them.

## Operation

- **Accept** an intended breaking version with Accept… on its row ([Breaking versions and
  Accept](#breaking-versions-and-accept)).
- **Deprecate and retire** from the dashboard's Catalogue page (Deprecate…, Undeprecate…, Retire… on a row, each
  confirmed; a write credential entered in the page) or with the [admin routes](/docs/server/catalog/#admin-routes).
  The server that took the action reads the lifecycle again at once; the others within
  `SNODRA_SERVER_CATALOG_REFRESH`. A deprecated contract keeps routing and its callers get a `DEPRECATED` notice; a
  retired one, or a deprecation past its retirement date, refuses new registrations on every server, while the pods
  serving it keep serving.
- **History and audit** are on the Catalogue page (the History section, the Audit tab), through
  `/api/v1/catalog/history` and `/api/v1/catalog/audit`, or with `snodra.catalog.History` and `Audit` over gRPC.
- **The add-on stops.** The servers keep their last lifecycle cache and enforce it; registrations are accepted
  unchecked (unless `SNODRA_SERVER_CATALOG_ADDON=required`), counted in `uncheckedRegistrations` and
  `snodra_catalog_unchecked_registrations_total`, and checked and recorded once it is back. The Catalogue page shows
  "snodra-catalog is unreachable: N registrations were accepted unchecked". Actions answer 503.
- **Several servers, several replicas.** Every server records what it accepts; each write is one idempotent
  transaction, so the add-on keeps one version row per contract and one `registered` audit entry per contract,
  instance, documents and verdict (a stable instance id that comes back with other documents is audited again).
- **Health.** `SERVING` while at least one server has the add-on registered and the database answers.
- **Audit retention.** Entries older than `SNODRA_CATALOG_AUDIT_RETENTION_DAYS` are deleted hourly. Versions,
  documents, policies and lifecycle are never deleted.
- **Backups.** The database is the only state: back it up like any PostgreSQL database.
- **Metrics.** The servers count their calls to the add-on, the notices they send and the unchecked registrations
  ([Observability](/docs/server/observability/)).

## Upgrade

Pull the new image and restart: the add-on runs its migrations at startup, and the servers keep enforcing their
cached lifecycle while it is down. Upgrade the servers first when a release notes a new server version: the add-on
works with every server from 0.12.0, the dashboard's catalogue administration needs 0.13.0, and Accept needs 0.14.0.
Version 0.2.0 adds migration `0002` (verdicts per document, conflicts), run at startup.
