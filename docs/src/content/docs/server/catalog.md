---
title: "Schema catalogue"
---

The live list of the message contracts the connected services declare, the version rules the router applies to
requests, and the dashboard page, JSON API and gRPC service (with a stream of its changes) that show it. With the
[`snodra-catalog` add-on](#the-snodra-catalog-add-on) connected, the hub also checks each new contract against the
recorded history, records what it accepted, enforces deprecation and retirement, and tells instances about them.

> **Compatibility.** The catalogue has been on by default since server 0.7.0, and a hub with it on refuses a
> `Register` that carries no contracts. Every official library declares them from the release below, and the latest
> release of each runs on a catalogue-on hub:
>
> | Library | Declares contracts from | Runs fully on a catalogue-on hub from |
> |---|---|---|
> | [Kotlin](/docs/messaging/kotlin/api/#contracts) (`snodra-messaging`) | 0.8.0 | 0.10.0 |
> | [Rust](/docs/messaging/rust/api/#contracts-and-versions) (`snodra-messaging`) | 0.10.0 | 0.12.0 |
> | [Python](/docs/messaging/python/api/#messages) (`snodra-messaging`) | 0.10.0 | 0.12.1 |
> | [Go](/docs/messaging/go/api/#contracts-and-versions) (`snodra-messaging-go`) | 0.9.0 | 0.12.1 |
> | [TypeScript](/docs/messaging/typescript/api/#contracts-and-versions) (`snodra-messaging`) | 0.1.1 | 0.1.1 |
>
> A release between the two declares contracts and is accepted by the hub, but has gaps: the earliest ones send no
> version headers, and a request for a version nobody serves is answered without the hub's list of live versions. Use
> the latest release of each library. The [event browser](/docs/tools/event-browser/) declares its query contracts from
> 0.3.4 and the [conformance runner](/docs/tools/conformance-runner/) from v0.5.0 (the current runner is v0.10.0).
>
> A service or tool on an earlier release (a library before the first column, an event browser up to 0.3.3, a runner up to
> v0.4.x) is refused by a hub with the catalogue on. Upgrade it, or run the hub with `SNODRA_SERVER_CATALOG=off`; see
> [Switching it off](#switching-it-off). Switching it off is not safe during a rolling upgrade that mixes versions:
> hubs with it on and off route by different rules.
>
> **Services in different languages.** Generators differ between libraries, so two services in different languages that
> serve one type must both declare the same checked-in schema for it (an override); otherwise the second `Register` is
> refused as a conflict. See [Message contracts for library authors](/docs/library-authors/contracts/#services-in-different-languages).

## What a contract is

A **contract** is the triple `(type, payload version, response version)` for one command or query type, with the
JSON Schema of its payload and of its response. A version of 0 (unset) reads as 1. An **event contract** is
`(type, payload version)` and one schema; events have no response.

A service instance declares its contracts in its `Register`:

| Field | Content |
|---|---|
| `Register.contracts` | one `MessageContract` for every type in `command_types`, `query_types` and `shared_query_types`: its `kind`, `shared` and `subscription` flags (which must agree with the lists the type appears in), `payload_version`, `response_version`, `payload_schema`, `response_schema` and `schema_override` |
| `Register.event_contracts` | one `EventContract` for every event type the instance consumes: `type`, `payload_version`, `payload_schema`, `schema_override` |

The hub never parses a payload. It stores the schemas for the catalogue and routes by the two version headers of the
request, never by content.

### Schema documents

- JSON Schema 2020-12, as UTF-8 bytes; the top level must be a JSON object.
- At most 64 KiB, nested at most 100 levels deep. A document over either limit, or one that is not JSON or whose top
  level is not an object, refuses the `Register` (`INVALID_ARGUMENT`; the message says which limit or rule).
- The hub checks those rules and nothing else: it does not interpret the schema or validate payloads against it.
- The hub stores the **canonical form**: every object's keys sorted, no insignificant whitespace. Two documents
  that differ only in key order or whitespace are the same schema.
- The **hash** is the lowercase hexadecimal SHA-256 of the canonical document, computed by the hub (a client never
  sends one). It is for display and for spotting equal documents; it is never used for routing.
- `schema_override` says the schema is a checked-in one rather than generated from the message type. It is
  informational: the hub keeps it for the dashboard, and it takes no part in routing or in comparing contracts.

## Versions on requests

A request names the contract it speaks in two headers of `Request.headers`:

| Header | Meaning |
|---|---|
| `snodra-schema-version` | the payload version the sender speaks |
| `snodra-response-schema-version` | the response version the sender expects |

- An absent header reads as 1.
- A present value must be ASCII digits `[1-9][0-9]*` that fit an unsigned 32-bit integer: no sign, no leading zero,
  no whitespace. Anything else is `INVALID_REQUEST` (`invalid request: snodra-schema-version must be a positive
  integer`, or the same for `snodra-response-schema-version`) before any instance gets anything.
- The hub passes both headers to the handler unchanged and adds none to the reply: the reply is the requested
  response version, because the hub only routes to an instance that serves the exact contract.
- **Every request mode routes only to instances serving the exact `(type, payload version, response version)`**:
  unary, scatter-gather, streaming and subscription. A scatter-gather's targets are the instances serving it.
- When no live instance serves the requested contract but the type has others, the sender gets `NO_HANDLER` naming
  the versions that are live:

  ```text
  no handler for orders.PlaceOrder (payload 1, response 1); live: (payload 2, response 2)
  ```

  Several live contracts are listed with commas, in version order. When the type has no live contract at all, the
  answers are the usual ones: `no handler registered for type ...`, or `owner known, no instance for service ...`
  inside the owner grace ([Routing](/docs/server/routing/)).

## The live catalogue

The catalogue is **per hub, in memory and live**. A contract exists while at least one instance with a stream to
this hub serves it. When the last instance serving it leaves, the contract is removed with it, and the version
number can be used again, with a different schema.

A `Register` whose contract clashes with a live one is refused as a whole, and nothing of it is recorded:

| Situation | Refusal |
|---|---|
| A live contract with the same `(type, payload version, response version)` has a different payload or response schema, served by any instance, the registering instance included (a re-registration counts) | `FAILED_PRECONDITION` ("a changed schema needs a new version"); the refusal is listed as a recent conflict |
| The same for an event contract | `FAILED_PRECONDITION` |
| A type in `command_types`, `query_types` or `shared_query_types` without a contract, on a hub with the catalogue on | `INVALID_ARGUMENT`, with a hint to upgrade the library or set `SNODRA_SERVER_CATALOG=off` |
| A contract for a type the `Register` does not declare as a command or query | `INVALID_ARGUMENT` |
| Two contracts for one type, or two contracts for one event type | `INVALID_ARGUMENT` |
| A contract whose `kind`, `shared` or `subscription` flag disagrees with the lists, or whose kind is unspecified | `INVALID_ARGUMENT` |
| A schema over the limits, not JSON or not an object; an event contract with no type | `INVALID_ARGUMENT` |

The same schema from a second instance is not a conflict: it joins the contract's instances. Each refused
`Register` is counted in `snodra_server_register_refused_total{reason}`
([Observability](/docs/server/observability/)). With the [`snodra-catalog` add-on](#the-snodra-catalog-add-on), a
`Register` can also be refused for a retired contract, or an incompatible one when the add-on enforces.

### Events

Consumers register event contracts; they appear in the catalogue with the services and instances that consume
them. Events are never routed through the hub, and a service that only publishes an event type is not listed for
it.

## Switching it off

`SNODRA_SERVER_CATALOG` is `on` (the default) or `off`, in any letter case; anything else stops the hub at startup.

With `off`:

- contracts and event contracts in a `Register` are ignored, and a declared type needs none;
- both version headers are ignored, and every type is served as payload version 1, response version 1: routing is
  by type name alone;
- the dashboard's Catalogue page says the catalogue is off, `GET /api/v1/catalog` answers `enabled: false` with
  empty lists, `GET /api/v1/catalog/{type}` is 404, the gRPC `List` is empty, `Get` is `NOT_FOUND` and `Watch`
  sends `SYNCED` only.

```sh
docker run --rm -p 7000:7000 -p 7001:7001 \
  -e SNODRA_SERVER_CATALOG=off \
  snodra/snodra-server:0.15.0
```

## The snodra-catalog add-on

The live catalogue forgets a contract when its last instance leaves. The [`snodra-catalog`](https://github.com/snodra/snodra-catalog)
add-on keeps what the hub cannot: every version ever registered, a compatibility policy per type, the lifecycle of
each contract (deprecated, retired) and an audit trail, in PostgreSQL. It connects to the hub as the service
`snodra-catalog` and handles the reserved types `snodra.catalog.*`; every hub of a deployment uses the same add-on.
Its install, settings, policies, the CI `check` command and its operation are on [snodra-catalog](/docs/tools/catalog/).

### Registration with the add-on

1. A `Register` is validated as above.
2. Every declared contract is looked up in the hub's **lifecycle cache**: a retired one (explicitly, or a deprecation
   whose retirement date has passed) refuses the whole `Register` with `FAILED_PRECONDITION` naming the contract,
   whether or not the contract is already live on this hub, so a restarting pod cannot keep a retired version
   alive. Instances already serving it keep serving, and requests to it are still routed.
3. The contracts and event contracts that are **not already live on this hub with the same documents** are sent to
   the add-on in one `snodra.catalog.Check`, within `SNODRA_SERVER_CATALOG_CHECK_TIMEOUT` (2 s). The add-on answers
   each with a verdict:

   | Verdict | The hub |
   |---|---|
   | `new` (nothing recorded on its version line), `compatible` | accepts |
   | `cannot-prove` (the add-on could not compare everything; the reasons name what) | accepts, logs a warning |
   | `incompatible`, `content-changed` (a recorded version registered with different documents, or recorded with a breaking verdict not accepted yet) | the add-on's enforcement decides: `warn` (its default) accepts, logs a warning and sends the instance an `INCOMPATIBLE` `Notice` naming the contract, the policy and the reasons; `refuse` refuses the whole `Register` with `FAILED_PRECONDITION` naming them |
   | `retired` | refuses the `Register`, as the cache does |

   A check the add-on **refuses** (a request it cannot take, for example a document over its limits) is not an
   outage: the contracts are accepted as `cannot-prove` with the reason `refused by snodra-catalog: …`, and are
   not queued for a late check. `Register` itself refuses with `INVALID_ARGUMENT` a contract type over 1024 bytes, a
   version over 2147483647 and an instance id over 4096 bytes, which the add-on could not record.

4. Once the `Register` is accepted, the hub sends `snodra.catalog.Record` (in the background, retried while the
   add-on is unreachable; a record that failed waits as its contracts' keys, its documents read from the live
   catalogue again when it is sent): the contracts, the verdicts with their reasons and the hub's id. Every hub
   records the registrations it sees; the add-on keeps one version per contract, the verdict of each document, and
   one `registered` audit entry per contract, instance, documents and verdict. A record that brings another content
   for a recorded version is answered with the conflict, which the hub logs as a warning.
5. A pod that registers a deprecated contract gets a `DEPRECATED` `Notice` after its `RegisterAck`.

A **later `Register`** on the same stream (handlers added, or the empty one of a graceful stop) is acknowledged at
once: only a retirement the cache already knows refuses it there. Its contracts that were not in the session's
previous registration are checked with the add-on afterwards, off the stream; a `retired` answer, or an
`incompatible` one under `refuse`, then closes the session with that status (as a refused `Register` does), and the
notices and records follow as above. When later `Register`s overtake each other, a check that finishes after a
newer `Register` judges only what the session still declares: a refusal about a contract it dropped meanwhile is
ignored. A session is closed, and the refusal counted, once.

The add-on's own reserved types (`snodra.catalog.*`) are never checked; its other contracts are. The verdict of each contract's last check on this hub is its
**last check** (`lastCheck` in the JSON API, `last_check` in the gRPC catalogue).

### Without the add-on

The hub only knows whether a `snodra-catalog` session is live, and whether one has been since the hub started:

| State | Meaning | Registrations |
|---|---|---|
| `absent` | none since this hub started | accepted unchecked; no warning, nothing kept |
| `live` | one is connected | checked; one that the add-on does not answer within the check timeout (or leaves out of its answer) is accepted unchecked and counted |
| `lost` | one was, and none is now | accepted unchecked and counted (`uncheckedRegistrations`, `snodra_catalog_unchecked_registrations_total`, a log line) |

An instance gets **no** `Notice` for an unchecked registration. For each session with an unchecked registration
while the add-on was lost or slow, the hub keeps only the session's identity (at most
`SNODRA_SERVER_CATALOG_UNCHECKED_QUEUE`, 10 000, oldest dropped first; sessions that ended are dropped as soon as the
hub notices, add-on or not), not the documents: once the add-on answers again it reads the session's current
contracts from the live catalogue, checks them and records them with `unchecked` set when it still could not judge
them all. `uncheckedRegistrations` is the number of such sessions waiting. A late `incompatible` or
`content-changed` never disconnects anyone: it becomes the last check, a log line, an audit entry, and an
`INCOMPATIBLE` `Notice` to the instance. The add-on keeps that verdict: a new registration of the same documents
answers it (and is refused under `refuse`) until an admin accepts the contract
([`snodra.catalog.Accept`](/docs/tools/catalog/#breaking-versions-and-accept)).

While the add-on is `lost`, records of contracts already live with the same documents are kept as the contracts'
keys too, and their documents read from the live catalogue when they are sent.

While the add-on is `absent` the hub keeps nothing. The **first time** it connects, the hub checks and records,
once, every contract live on this hub that was never judged: session by session, at most 256 contracts per `Check`
and 8 sessions per pass of its background worker. When the add-on does not answer one of them, that session and the
rest join the unchecked queue above, so a slow add-on delays the worker by one check timeout, not one per session.
From then on the rules above apply.

`SNODRA_SERVER_CATALOG_ADDON=required` refuses a stream's **first** `Register` with `UNAVAILABLE` while no
`snodra-catalog` session is live, or when its check is not answered within the timeout, except the registrations of
the hub's own add-ons (`snodra-catalog` and `snodra-event-browser`), so the add-on can connect first, and a
`Register` that declares no contracts. A session that is already serving is never closed by an add-on outage: its
later `Register`s (the graceful stop included) are acknowledged, and new contracts in them are accepted unchecked.

### Deprecation and retirement

The hub reads the lifecycle with `snodra.catalog.Lifecycle` when the add-on connects, every
`SNODRA_SERVER_CATALOG_REFRESH` (10 s), and at once after a policy or lifecycle action sent through its dashboard.
It is a cache: when the add-on goes away the hub keeps the last one; a hub that started while the add-on was down
has none until it connects. Every change of a live contract's lifecycle or last check, a retirement date that
passes included (also while the add-on is away), reaches the catalogue's [watchers](#watch) as a `CHANGED`.

- **Deprecated**: requests are routed as usual. A session that sends a request to a deprecated command or query
  contract gets a `DEPRECATED` `Notice` (the contract, the deprecation message, the retirement time), at most once
  per contract per session per hour; so does a pod that registers it. A request to a retired contract (still
  routed) gets the same kind of notice, saying it is retired. Event publishers do not pass through the hub:
  consumers get the notice when they register.
- **Retired**: new registrations of that contract are refused on every hub within one refresh. Pods already serving
  it keep serving until they disconnect, and requests are not refused by the retirement itself.

Every `Notice` is counted in `snodra_catalog_notices_sent_total{kind}`, and each call to the add-on in
`snodra_catalog_addon_calls_total{call,outcome}` ([Observability](/docs/server/observability/)).

### Who may send the reserved types

Only a session of service `snodra-catalog` may register a `snodra.catalog.*` type, in every access-control mode;
under access control its ACL entry also needs `catalog = true` (`handle` never grants the namespace, as with the
event browser). What clients may send:

| Types | Who may send them |
|---|---|
| `snodra.catalog.Check`, `History`, `Lifecycle` (read-only) | any client; under access control any authenticated one, without a `send` pattern (so the add-on's CI `check` command needs only a credential) |
| `snodra.catalog.Audit`, `SetPolicy`, `Deprecate`, `Undeprecate`, `Retire`, `Accept` | with access control `off`, any client; under access control an ACL entry with `catalog-admin = true` (a `send` pattern never grants them) |
| `snodra.catalog.Record` | the hub only: refused (`PERMISSION_DENIED`) from every client, in every mode |

The hub writes the `actor` and `hubId` of every `SetPolicy`, `Deprecate`, `Undeprecate`, `Retire` and `Accept` it routes,
whatever the caller put there: the actor is the service of the caller's credential (the ACL token's service, the
JWT's `azp`, the certificate's service) or, with access control off, the service the caller registered as;
`hubId` is this hub's id. An admin command whose payload is not a JSON object, or that comes from a sender with no
session on the hub, is refused with `INVALID_REQUEST`.

## Dashboard

The **Catalogue** page of the [dashboard](/docs/server/dashboard/) shows what the connected services declared:

- **Contracts**: type, kind, payload and response version, the services serving it, the number of live
  instances, **Usage** (the requests this hub routed to it, the time of the last one in its tooltip; see
  [Usage](#usage)) and **Lifecycle**. A row opens to the two schemas, formatted, each with its short hash (the
  first 12 characters of the SHA-256, the full hash in its tooltip). A schema that is a checked-in override carries
  an `override` badge.
- **Events**: type, version, consuming services, instances and lifecycle, with the same expandable schema.
- **Compare**: a type with two or more live versions has a Compare control on each of its rows. It opens the
  differences between two of them, by default the version before the row's and the row's own, with a picker for
  each side; for a contract it compares the payload schemas and the response schemas. Each line is a JSON Pointer
  into the schemas and what changed there: a property added or removed, a field now required or no longer
  required, a `type` or `enum` changed (an `enum` as a set: only its values count, not their order), or another
  constraint (`minimum`, `pattern`, `format`, ...) added, removed or changed. Nested `properties`, array `items` and
  `additionalProperties` are walked. Keywords the comparison does not follow (`$ref`, `oneOf`, `anyOf`, `allOf`,
  `$defs`, vendor keywords) are listed as "not compared" lines when they differ. The comparison shows
  differences; it does not judge compatibility.
- **Lifecycle** comes from the hub's cache of the `snodra-catalog` add-on's lifecycle (its tooltip has the
  deprecation message and the retirement time); `active` without it. **Last check** is the add-on's last
  compatibility check of the contract on this hub (its tooltip has the time and the reasons); `—` when it was never
  checked here. Without the add-on, a note at the top of the page says "History, compatibility policies,
  deprecation and the audit need the snodra-catalog add-on."
- With the add-on attached (`live` or `lost`):
  - **History**: a section below the live tables, collapsed until opened (`history=1` in the URL), listing the
    versions the add-on recorded that are not live on this hub now: type, kind, versions, services, the verdict
    waiting for an Accept (`incompatible`, `content-changed`, `conflict`, or `unchecked`), first and last seen, the schemas, and a Compare control against the other recorded and live versions of the type (the same
    comparison as above). A live contract stays in the live rows only. Older versions are read a page at a time.
  - **Compatibility policies**: the types that have a policy of their own (the first 1000, with a note when there
    are more).
  - **Audit**: a tab of its own (`tab=audit`) with the add-on's audit, newest first: when, the action, the
    subject, the actor, the hub and the detail. Any reader of the dashboard sees it: the dashboard is an operator
    tool behind its token. Over gRPC, `snodra.catalog.Audit` needs `catalog-admin` (see below).
  - **Actions**: on a hub that takes them (`catalogAdmin`), with a write credential entered in the page (the field
    under the tables, as on the Processors page) and the add-on `live`, each live row offers Deprecate (with a message and an optional retirement time),
    Undeprecate, Retire and Policy, and Accept on a row whose last check is `incompatible` or `content-changed`,
    each behind a confirmation. They are the [HTTP admin routes](#json-api).
  - While the add-on is `lost` a banner says "snodra-catalog is unreachable: N registrations were accepted
    unchecked".
- **Recent conflicts**: the last 20 registrations refused because a live contract had a different schema, newest
  first, with the contract, the refused service and instance and the services serving the live one. The card is
  hidden while there are none. A conflict carries no schema and no hash.
- A filter by type or service, kept in the URL (`#/catalog?q=orders`), with the rows you opened (`open=`) and
  the comparisons (`compare=`).

The Types page links a type to its catalogue entry when it has a live contract.

## JSON API

Read with the same token as the other endpoints under `/api/v1/` (the dashboard token, when one is set), JSON in
camelCase, `Cache-Control: no-store`:

| Path | Content |
|---|---|
| `catalog` | `enabled`, `entries[]`, `events[]`, `conflicts[]`, `addon` |
| `catalog/{type}` | the same shape for one type's contracts and events (`conflicts` empty); 404 `{"error": "..."}` when the type has none, and when the catalogue is off |
| `catalog/history?type=&limit=&after=` | the versions the add-on recorded, in key order (type, kind, payload version, response version): its `History` answer as it is, `{versions, next}` (`next` is the `after` of the next page, absent on the last). A version carries `pending` (`incompatible`, `content-changed` or `unchecked`, not accepted yet) and `conflicted` when they apply. `limit` 1 to 500 |
| `catalog/audit?type=&limit=&before=` | the add-on's audit, newest first: its `Audit` answer as it is, `{entries, next}` (`next` is the `before` of the next page). `limit` 1 to 500 |

An entry: `type`, `kind` (`command` or `query`), `payloadVersion`, `responseVersion`, `payloadSchema` and
`responseSchema` (the canonical documents, as JSON), `payloadHash`, `responseHash`, `schemaOverride`, `services`
and `instances` (sorted), `requestsRouted` and `lastRoutedAt` (see [Usage](#usage)). An event: `type`, `version`, `schema`, `hash`, `schemaOverride`, `services`,
`instances`. Entries and events also carry `lifecycle` (`active`, `deprecated` or `retired`), `deprecationMessage`
and `retireAt` (RFC 3339; `null` when none), and `lastCheck`: `null` when the contract was never checked on this
hub, else `{verdict, reasons, checkedAt}` with `verdict` one of `unchecked`, `new`, `compatible`, `cannot-prove`,
`incompatible`, `content-changed` (`checkedAt` is `null` when unchecked). A conflict: `atMs`, `kind` (`contract` or `event`), `type`, `payloadVersion`, `responseVersion`
(absent for an event), `service`, `instance`, `liveServices`. Entries and events are sorted by type, then versions.
`addon` is `{state, uncheckedRegistrations, policies, policiesTruncated, catalogAdmin}`: `state` is `absent` (no
`snodra-catalog` add-on attached since the hub started), `live` or `lost` (attached before, gone now),
`uncheckedRegistrations` counts the registrations accepted unchecked while the add-on was lost or slow that are
still waiting for their check, `policies` lists the types with a compatibility policy of their own (`{type, policy}`,
sorted by type, from the hub's last lifecycle reading; types following the default policy are not listed), at most
1000 of them, with `policiesTruncated` true when there are more, and `catalogAdmin` says whether this hub takes the
[catalogue actions](#admin-routes) at all (a dashboard write token is set, or the ACL has an entry with
`catalog-admin = true`); the page shows its actions and the write-token field only then. With the catalogue off it
is `{"state": "absent", "uncheckedRegistrations": 0, "policies": [], "policiesTruncated": false, "catalogAdmin": false}`.

`history` and `audit` are read from the add-on when they are asked for: 503 `{"error": "snodra-catalog is not
connected"}` while it is `absent` or `lost`, 503 when it does not answer within 5 s or reports itself unavailable.

### Admin routes

The policy and lifecycle actions are forwarded to the add-on as `SetPolicy`, `Deprecate`, `Undeprecate`, `Retire`
and `Accept`, JSON in and out:

| Route | Body |
|---|---|
| `PUT /api/v1/catalog/policies/{type}` | `{"policy": "BACKWARD"}`: one of `BACKWARD`, `BACKWARD_TRANSITIVE`, `FORWARD`, `FORWARD_TRANSITIVE`, `FULL`, `FULL_TRANSITIVE`, `NONE` |
| `POST /api/v1/catalog/lifecycle/deprecate` | `{"contract": {...}, "message": "...", "retireAt": "2027-03-01T00:00:00Z"}` (`retireAt` optional) |
| `POST /api/v1/catalog/lifecycle/undeprecate` | `{"contract": {...}}` |
| `POST /api/v1/catalog/lifecycle/retire` | `{"contract": {...}}` |
| `POST /api/v1/catalog/lifecycle/accept` | `{"contract": {...}}`: the contract's recorded breaking verdict (or conflicting content) is accepted; its last check on this hub reads `compatible` ("accepted by" the actor) |

A `contract` is `{"type", "kind": "command" \| "query" \| "event", "payloadVersion", "responseVersion"}`
(`responseVersion` 0 for an event). They are admitted like the
[processor controls](/docs/server/processor-control/), with the `catalog-admin` right instead of `control`: the
write token (`SNODRA_SERVER_DASHBOARD_WRITE_TOKEN`) or an ACL credential (token or JWT) whose entry has
`catalog-admin = true`, whatever the dashboard token. With neither configured they answer 403 `catalogue actions are
disabled`; a missing or unknown credential is a bare 401; the dashboard token, or an ACL credential without the
right, is 403. The hub writes the actor the add-on records: `write-token`, or the service of the ACL entry; a body
of at most 4 KiB. The answers:

| Status | When |
|---|---|
| 200 `{"ok": true}` | the add-on took it; the hub reads the lifecycle again at once, in the background (an answer to an older reading that lands later is ignored) |
| 400 `{"error": "..."}` | the body is malformed, or the add-on refused it (its message, for example an unknown policy or a contract that is not deprecated) |
| 503 `{"error": "snodra-catalog is not connected"}` | the add-on is `absent` or `lost` |
| 503 `{"error": "snodra-catalog did not answer"}` | it did not answer within 5 s, or reported itself unavailable |

Each action is logged (`catalogue action`, with the actor, the type and the outcome) and recorded in the add-on's
audit. The page sends them to the hub that served it; a peer hub's page may send them too (CORS allows `GET`,
`POST`, `PUT` and `DELETE` from the peer origins).

[`/api/v1/types`](/docs/server/dashboard/#json-api) entries carry `contracts`, the number of live contracts of the
type (always 0 with the catalogue off).

## gRPC

The `snodra.hub.v1.Catalog` service is served on the hub port, beside `Hub`, for tooling:

| Call | Answer |
|---|---|
| `Catalog.List(include_events)` | `entries`: every live command and query contract, sorted by type, payload version and response version: each with its kind, versions, canonical schemas (bytes), services and instances, flags and hashes. With `include_events = true`, also `events`: every live event contract, sorted by type and payload version; without it `events` is empty |
| `Catalog.Get(type, payload_version, response_version)` | one live command or query contract; a version of 0 reads as 1; `NOT_FOUND` when no instance serves it, `INVALID_ARGUMENT` for an empty type |
| `Catalog.GetEvent(type, payload_version)` | one live event contract (an `EventCatalogEntry`); a version of 0 reads as 1; `NOT_FOUND` when no consumer of it is live ("no live event contract `type` (payload N)"), `INVALID_ARGUMENT` for an empty type |
| `Catalog.Watch` | a stream: the live catalogue, then every change (see [Watch](#watch)) |

An event type and a command or query type may share a name: they are two contracts, listed apart (one in
`entries`, one in `events`) and read with `Get` and `GetEvent` respectively, never merged.

A `CatalogEntry` also carries flags, hashes, usage and lifecycle fields:

| Field | Content |
|---|---|
| `shared` | the type was registered through `Register.shared_query_types`: many services may own it |
| `subscription` | the type was registered through `Register.subscription_query_types` |
| `schema_override` | the schemas are checked-in overrides, as the first instance of the live contract declared them; informational |
| `payload_hash`, `response_hash` | the SHA-256, lowercase hex, of the canonical payload and response schemas: the same values as `payloadHash` and `responseHash` in the [JSON API](#json-api) |
| `requests_routed`, `last_routed_at_ms` | the requests this hub routed to the contract since it became live here, and the Unix time in ms of the last one (0 when none); see [Usage](#usage) |
| `lifecycle`, `deprecation_message`, `retire_at_ms` | the contract's lifecycle, from the hub's cache of the `snodra-catalog` add-on's: `ACTIVE` without it, with an empty message and no retirement date (0); `RETIRED` also for a deprecation whose retirement date has passed |
| `last_check` | a `CompatibilityCheck`: the add-on's last check of the contract on this hub (`verdict`, `reasons`, `checked_at_ms`); absent when it was never checked here. `COMPATIBILITY_VERDICT_UNCHECKED` (with `checked_at_ms` 0) when it was accepted unchecked |

An `EventCatalogEntry` carries the type, payload version, schema, consuming services and instances, the same
lifecycle and last-check fields, `schema_override` (as the first consumer declared it) and `payload_hash` (the JSON
API's `hash`).

A caller authenticates like a hub client. With access control in `enforce`, a call needs an ACL token, a service's
JWT or a client certificate that names a service with an ACL entry, else `UNAUTHENTICATED` (the dashboard token
does not open it). In `permissive` an unauthenticated call is allowed and counted in
`snodra_server_auth_violations_total{reason="catalog_unauthenticated"}`; in `off` the service is open. With the
catalogue off, `List` is empty (no entries and no events, even with `include_events`), `Get` and `GetEvent` are
`NOT_FOUND` and `Watch` sends `SYNCED` only.

`snodra-catalog export` reads `List` to write the live catalogue as JSON Schema files and an index for client
generators; see [Exporting the catalogue](/docs/tools/catalog/#exporting-the-catalogue).

### Watch

`Catalog.Watch` streams `CatalogChange` messages, each an `op` and a subject: a `CatalogEntry` (`entry`) or an
`EventCatalogEntry` (`event`), with every field `List` and `GetEvent` fill.

1. The snapshot: one `ADDED` per live contract, sorted like `List`, then one per live event contract, sorted by type
   and version.
2. `SYNCED`, with no subject: the snapshot is complete.
3. One message per change, in the order the hub made them: `ADDED` when a contract becomes live, `CHANGED` when its
   services, instances, lifecycle or last check change (the subject as it is now; a lifecycle change comes from the
   hub's [lifecycle cache](#deprecation-and-retirement), on a refresh, after an action through this hub, or when a
   retirement date passes), and `REMOVED` when its last
   instance leaves (the subject as it was, with no services and no instances). Usage is not a change: a routed
   request sends nothing, and each subject carries the usage of the moment it was sent.

The hub never waits for a watcher. One that falls more than 1024 changes behind is closed with
`RESOURCE_EXHAUSTED` ("catalog watcher fell behind; watch again"); it should watch again and start from the new
snapshot. The changes of one `Register` are published together, so a `Register` that adds, changes or removes more
than 1024 contracts and event contracts at once closes every watcher that way (each watches again). A hub with the catalogue off sends `SYNCED` and nothing else, and keeps the stream open. A hub that
shuts down ends every watch with `UNAVAILABLE` ("hub shutting down"). `Watch` is authenticated like `List`.

## Usage

Each live contract counts the requests this hub routed to it and keeps the time of the last one. They are in `List`,
`Get` and the `Watch` subjects (`requests_routed`, `last_routed_at_ms`), and in the JSON API (`requestsRouted`,
`lastRoutedAt`, an RFC 3339 time in UTC with milliseconds, `null` before the first request).

- A request counts once it is routed: a unary request or a stream when its handler is chosen, a subscription when it
  opens, a scatter-gather once for its contract, however many instances it reaches. A request queued and routed
  again to another instance is not counted twice.
- A request refused before routing is not counted: `NO_HANDLER` (no instance serves that contract), an access-control
  refusal, an invalid request.
- The counts belong to the live contract on this hub. When its last instance leaves they go with it, and a contract
  registered again starts at 0 (`Watch` sends `REMOVED`, then `ADDED`). Each hub counts what it routed: with several
  hubs, add their counts up.
- Counting never takes the registry's lock and never slows a watcher down.

Routed requests are also exported as `snodra_server_catalog_requests_total{type,payload_version,response_version}`
([Observability](/docs/server/observability/)), an ordinary counter: it keeps adding across a contract's lives and
restarts only with the hub, while the catalogue count restarts at 0 when the contract comes back. Its label sets are
capped by `SNODRA_SERVER_EDGE_STATS_MAX_EDGES` (10 000), and a contract keeps its slot after it leaves, until the hub
restarts: once a hub has seen more distinct contracts than the cap, a contract new to it is still counted in the
catalogue but not exported.
