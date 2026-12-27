---
title: "Conformance"
---

This page is for library authors who want to prove the feature level their library claims. After reading it you know
what proves each level, how to run the conformance runner against your library, what its report means and how to
use it to get your library listed.

## What proves each level

- **Level 1** is proved by the conformance runner, `snodra-conformance`: a language-neutral binary that drives your
  library through a real hub and through fake hubs of its own, and checks every `L1-*` id of
  [feature-levels.md](/docs/library-authors/feature-levels/#level-1-core).
- **Levels 2 to 4** are proved by the event-store and message-store conformance kits that ship with the Kotlin, Rust,
  Go, Python and TypeScript libraries: every add-on runs them in its own tests
  ([event-store-add-ons.md](/docs/library-authors/event-store-add-ons/#the-conformance-kit),
  [message-store-add-ons.md](/docs/library-authors/message-store-add-ons/#the-conformance-kit)). A library in another language ports them.
  The checks of levels 2 to 4 marked "runner, not checked yet" in [feature-levels.md](/docs/library-authors/feature-levels/) are proved by
  the library's own tests until a later runner version checks them. The TypeScript add-ons run the event-store kit at level 3 —
  the nine checks plus the capability ones its declarations pick — and the message-store kit at level 4, the nine
  level-2, the nine level-3 and the twelve level-4 checks (30 checks), and its probe takes part in the
  level-3 and level-4 `stores` interop profiles; the runner itself checks level 1 only.

## The conformance service

Your library runs a small **conformance service** for the runner: it handles fixed `conformance.*` message types
(echo, fail, sleep, a stream, a subscription, a relay through the hub, and `conformance.Send`, which makes your
library send a request and report the outcome), written with your library's API as an application would write them.
The contract, with the JSON Schema of every type and how each check uses them, is
[the conformance contract](https://github.com/snodra/snodra-conformance/blob/main/docs/contract.md) (contract version 3). Five complete examples of
about 800 lines each: the Rust reference service in the snodra-conformance repository (`reference-service/`), and the
Kotlin, Go, Python and TypeScript ones in `examples/conformance-service` of the snodra-messaging, snodra-messaging-go,
snodra-messaging-python and snodra-messaging-ts repositories. The reference service and the Kotlin, Go, Python and
TypeScript services pass every level-1 check of contract version 3 (runner v0.10.0), `conformance.Versioned` and `L1-NOTICE` included,
and declare the conformance types'
[shared schemas](https://github.com/snodra/snodra-conformance/blob/main/docs/contract.md#shared-schemas) as their
overrides, so services in different languages serve one type on one hub. The runner's own mutation matrix proves that
each check fails when it should.

The service declares the [message contract](/docs/library-authors/contracts/) of every type it serves, through its
library, and serves one type at versions other than 1: `conformance.Versioned`, a command whose request type is at
version 2 and whose reply type is at version 3. That is what contract version 2 added to version 1.

The runner starts the service itself, once or more per check, with its configuration in `CONFORMANCE_*` environment
variables (the hubs, the service name and instance id, the capacity, the retry policy, credentials), so the service
is a program that reads them, maps them onto your library's configuration, registers its handlers and stops on
SIGTERM within 5 s. A guarded handler needs a JWKS ([messages.md, Forwarded identity](/docs/library-authors/messages/#forwarded-identity)),
and the runner gives one (`CONFORMANCE_JWKS_URL`) only to the checks that need it, so the service registers
`conformance.Guarded` only when it is given one, as the five example services do.

A conformance service should turn on its library's "always route through the hub" setting
([protocol.md, Requests a service answers itself](/docs/library-authors/protocol/#requests-a-service-answers-itself)), or let its
environment turn it on, so that a `conformance.Send` to one of its own types goes through the hub. No level-1 check
sends to the service's own types, but the runner's interoperability harness does.

## Running the runner

The runner lives in the [snodra-conformance](https://github.com/snodra/snodra-conformance) repository. Each release
publishes binaries for Linux and macOS (there is no Windows binary; the macOS archives are best-effort and may be
attached later) on its [releases page](https://github.com/snodra/snodra-conformance/releases)
and the container image `snodra/snodra-conformance`; you can also build it from source
(`cargo build --release -p snodra-conformance`, the binary is `target/release/snodra-conformance`). Start one or two hubs from the hub's image
([Hub quick start](/docs/server/quickstart/); plain text, access control off), then:

```sh
snodra-conformance run \
  --service-cmd "/path/to/your-conformance-service --some-flag" \
  --service conformance-mylib \
  --hub 127.0.0.1:7000 --hub 127.0.0.1:7100 \
  --report text
```

| Option | Meaning |
|---|---|
| `--service-cmd` | the command that starts one instance of your conformance service. No shell runs it: it is split into words at blanks, with `'...'` and `"..."` quoting and `\` escaping, and has no variables, globs or redirections (put those in a wrapper script) |
| `--service-env` | `NAME=VALUE`, more environment for every instance (repeatable) |
| `--service` | the service name the instances register, `conformance-<library>` |
| `--hub` | a real hub, `host:port`; without one the checks that need a real hub are skipped; twice for the two-hub part of `L1-HUBS` |
| `--level` | `1`, the level the runner checks |
| `--only` | some check ids, comma-separated: a partial run, which never claims a level |
| `--report` | `text` or `json` |
| `--work-dir` | where each instance's log is written (one file per instance, named after the check) |
| `--check-timeout`, `--startup-timeout` | the bound of one check (180 s) and of an instance's start (30 s; raise it for a slow start) |

Before any check, a pre-flight start must register on a fake hub and stop on SIGTERM within 5 s; otherwise the run
ends with exit code 2 and the instance's log. Each instance runs in a process group of its own, stopped with SIGTERM
(a kill 5 s later) when its check ends. The fake hubs and the runner's token issuer listen on `127.0.0.1`, so the
service runs on the runner's machine or in its container. If you run the runner from its container image, know that
the image is distroless and has no shell: run it with a `--service-cmd` that names a program inside it (mount your
service, or build an image `FROM` it), or copy `/app/snodra-conformance` into an image that can run your service.
`snodra-conformance list` prints the checks and what each needs.

## Reading the report

One line per check id: `PASS` (what was proved, and what was not observable), `FAIL` (what was expected and what was
seen), `SKIPPED` (a capability of the run is missing: no real hub given, or your library has no retry policy for
`L1-RETRY`) or `NOT IMPLEMENTED` (a check this runner version does not run). Text a service controls (error
messages, logs) is escaped, so it cannot write report lines. The report states the contract version and the runner
version, and ends with one verdict about the level:

| Verdict | When | Exit code |
|---|---|---|
| level 1 reached | every check of level 1 ran and passed | 0 |
| level 1 not proved: skipped ... | no check failed, some were skipped | 0 |
| level 1 not reached: failed ..., not implemented ... | a check failed or is not implemented | 1 |
| partial run: no level claimed | `--only` | 0, or 1 when a check failed |

The JSON report has the same content (`checks`, `partial`, `passed`, `complete`, `level_reached`).

## What the runner checks

Contract version 3: every level-1 check, each as
[the conformance contract](https://github.com/snodra/snodra-conformance/blob/main/docs/contract.md#how-each-check-is-proved) describes, none of levels 2 to 4. Some
parts of the level-1 rules cannot be observed from outside a library, and stay with its own tests:

- `L1-EMPTY-CONTRACTS`: that the first `Register` after a drain, when an address comes back, declares the full set of
  contracts again (a revived instance declares everything it serves). The runner reads the empty `Register` of the
  shutdown and the identical `Register` of each reconnect (`L1-RECONNECT`); the revival after a drain stays with the
  library's own tests.
- `L1-CONTRACTS`: that the schemas a library generates describe its types (the golden documents of
  [the contracts page](/docs/library-authors/contracts/#the-golden-schema)) and that its checked-in schemas are sent
  as written: for the conformance types the runner checks that each contract is well formed, within the limits, one
  per type, marked as an override and equal to the type's
  [shared schema](https://github.com/snodra/snodra-conformance/blob/main/docs/contract.md#shared-schemas), and the
  hub's catalogue shows it (`L1-CATALOGUE`). Whether a library's generator produces the right document for an
  application's own types stays with the library's own tests.
- `L1-HANDSHAKE-ACK`: never waiting on the ack of a later `Register` (the conformance service registers no handler after
  start).
- `L1-NEVER-SENT` and `L1-HUB-FAILOVER`: a request still in the library's own outbound buffer when its stream breaks
  (reported as never sent, and moved to another hub with the same id and its full timeout, at most 8 times and never
  after the call's deadline); nothing outside the library can hold a request there deterministically.
- `L1-SUBSCRIBE`: the runner checks that the first `Register` of a stream declares the subscription type in
  `Register.subscription_query_types`; that every later `Register` declares it too stays with the library's tests.
- `L1-IDENTITY`: that a guarded handler without a JWKS is a startup error, and that without a JWKS no token is an
  identity (the runner checks that, without a JWKS, a malformed token is still refused and a signed one is carried on).
- `L1-TOKEN`: never logging the token.
- `L1-TOKEN`, `L1-JWT`, `L1-MTLS`, `L1-TLS`: they are proved on the frames and the TLS handshakes the runner's fake hubs
  see, not against snodra-server's access control in mode `enforce`.
- `L1-PROPAGATION` for events is level 2.
- `L1-NOTICE`: the log line, its once-per-contract-per-stream rule and the `snodra.hub.client.notices` counter; the
  runner sees the notices the conformance service's callback received (`conformance.View.notices`).

## How the runner's hub differs from snodra-server

The fake hubs behave as snodra-server where a check relies on them: the handshake and its refusals (`FAILED_PRECONDITION`
for a first frame that is not a `Register`, `INVALID_ARGUMENT` for an empty identity, no permits, the reserved service name `snodra-server` or an instance id
starting with `snodra-server/`), the ack before
any echo, the 3 s / 10 s / 5 s / 60 s defaults of the ack, forwarding within the library's permits (queueing the rest,
honouring `Permits.grant`), later and empty `Register`s, `NO_HANDLER` for a type nobody serves, `INVALID_REQUEST` for a
request without an id, kind or type, and no `Cancel` for a command. The runner's tests run one script of frames
against a fake hub and against snodra-server and require the same answers. What remains different, on purpose:

- A fake hub keeps a schema catalogue of its own and judges `Register.contracts` and `Register.event_contracts` as
  snodra-server does with its catalogue on: kinds, flags and schemas within the limits, one contract per type,
  `INVALID_ARGUMENT` otherwise, and `FAILED_PRECONDITION` for a contract that is live on the fake hub with another
  schema. Differences: it does not require a contract for every type a `Register` lists (a library that declares none
  fails `L1-CONTRACTS` alone, instead of every check), it routes nothing by the two version headers (it forwards what a
  check sends), and it has no `Catalog` service (`L1-CATALOGUE` runs on a real hub, and is skipped on one whose catalogue
  is off). The runner's own instances declare their contracts, so the real hub must be a snodra-server of 0.7 or later with its catalogue on (the default): a runner before v0.5.0 declares no contracts and needs the hub's `SNODRA_SERVER_CATALOG=off`.
- A fake hub routes nothing between instances: it is the only other party. It forwards what a check sends, including
  requests snodra-server would not route (a type the instance does not list, a unary request to a streaming handler, a
  request of a subscription type in another mode), and answers the library's own requests as the check scripts them,
  including parts with a gap and ends with a wrong count. It reads `Register.subscription_query_types` only to check
  the declaration (`L1-SUBSCRIBE`), and refuses no request because of it.
- It acknowledges late or never, and echoes heartbeats before the ack, only where a check asks for it
  (`L1-HANDSHAKE-ACK`, `L1-EARLY-REQUESTS`, `L1-NEVER-SENT`).
- It evicts nobody and has no handshake deadline, no queue bounds, priorities or deadlines of its own, and no hub-side
  timeouts: a `TIMEOUT` or a close comes only when a check scripts it.
- It has no access control and no topology: credentials are recorded, never judged; TLS and mutual TLS use the
  runner's own CA, without the hub's check of the certificate's service name.
- It records `InstanceStatus` without snodra-server's bounds.

## Getting listed

A library is listed through a pull request to [snodra-site](https://github.com/snodra/snodra-site) that adds its row
to the "Community libraries" table ([index.md, Add your library](/docs/library-authors/#add-your-library)). Attach to it the text
report of a full run (no `--only`) against the current hub image: the report names the runner version, the contract
version and every check's verdict, so a reader sees whether the level is reached and which checks were skipped.
