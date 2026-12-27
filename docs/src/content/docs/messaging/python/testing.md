---
title: "Testing"
---

## Testing your handlers

A handler is a plain async function, `async def handle(cmd: C) -> R` (an event handler is
`async def handle(e: E) -> None`), so a service tests it as one: call the function with a message and assert on the
result or exception. Keep the function apart from the registration (a named function passed to `@app.command_handler`
or `@app.event_handler`) so that a test can call it directly with `pytest`.

An event handler is tested the same way. A test that wants the outbox and the markers can use the in-memory stores:
`snodra.MemoryStore()` and `snodra.MemoryEventStore()` are complete stores with no infrastructure, for tests only. They
are not durable, and `start` warns when one is active. `MemoryStore` implements the saga and external-call ports too,
so a test can drive `store.sagas` and `store.external` directly.

Test an idempotent adapter like any command or event handler, with an `idempotency-key` header or its derived key and
the same in-memory store. `tests/test_external.py` shows the record, replay, takeover, marker and cancellation cases.

To test the wiring against a real hub, run the hub image (`snodra/snodra-server`, see the
[Hub quick start](/docs/server/quickstart/)) and point the service at it with `SNODRA_SERVER_ADDRESS`.

## Testing a saga

Use `snodra.testing.SagaFixture` to check what a saga records, without sending its commands or waiting for wall-clock
time. This test checks both the command and its deadline:

```python
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from snodra import SagaContext, message_type, saga_deadline, saga_start
from snodra.testing import SagaFixture


@message_type("orders.OrderPlaced")
@dataclass
class OrderPlaced:
    order_id: str


@message_type("payments.RequestCharge")
@dataclass
class RequestCharge:
    order_id: str


class PaymentSaga:
    @saga_start("order_id")
    async def placed(self, event: OrderPlaced, ctx: SagaContext) -> None:
        ctx.send(RequestCharge(event.order_id))
        ctx.deadlines.schedule(timedelta(minutes=15), "charge-timeout")

    @saga_deadline("charge-timeout", end=True)
    async def expired(self, ctx: SagaContext) -> None:
        pass


async def test_payment_expires() -> None:
    now = datetime(2026, 1, 1, 10, tzinfo=UTC)
    fixture = SagaFixture(PaymentSaga).given_current_time(now)
    await fixture.when_event(OrderPlaced("o-1"))
    fixture.expect_association("order_id", "o-1")
    fixture.expect_dispatched_commands(RequestCharge("o-1"))
    fixture.expect_scheduled_deadline("charge-timeout", now + timedelta(minutes=15))
    await fixture.when_time_elapses(timedelta(minutes=15))
    fixture.expect_saga_ended().expect_no_scheduled_deadlines()
```

The fixture runs the service's saga runtime over an in-memory message store. Use `await fixture.given_events(...)`
for setup. Both `given_events` and `given_current_time` reset which dispatches you observe, not the saga state.
`expect_dispatched_commands` and `expect_published_events` compare wire types and JSON payloads in order across
**all** steps since the last given. You can check state even before the first when. A mismatch raises `AssertionError`;
an event handler that would be parked fails the step after one attempt with a `SagaError` containing the handler's error.

`when_event(event, headers=...)` uses the final event id, type and schema version. For example, sending the same id twice
exercises the saga's duplicate marker. `when_command_failed(command, reason, message="")` finds the last matching
command, including those sent during setup, and delivers the failure notice to its saga with the command's idempotency
key and correlation id. Await both methods. The clock starts at `2026-01-01T00:00:00Z` unless set explicitly;
`when_time_elapses` fires due deadlines in order, including ones scheduled by a deadline handler during the step.

## A service on the in-memory stores

Use `snodra.testing.InMemory` when the test should exercise the service's processors and outbox relay. Pass a
registration function so the handlers are in place before the app starts. This test waits for two different facts:
the processor committed the input's marker, and the service published its own event.

```python
from dataclasses import dataclass

from snodra import App, JsonCodec, message_type
from snodra.testing import InMemory


@message_type("audit.Note")
@dataclass
class Note:
    text: str


@message_type("audit.NoteFiled")
@dataclass
class NoteFiled:
    text: str


def register(app: App) -> None:
    @app.event_handler
    async def file_note(note: Note) -> None:
        await app.events.publish(NoteFiled(note.text))


async def test_a_note_is_filed() -> None:
    async with InMemory("audit", register=register) as memory:
        event_id = await memory.publish(Note("hello"))
        await memory.await_processed(event_id)
        [delivery] = await memory.await_published(1)
        assert delivery.headers["type"] == "audit.NoteFiled"
        assert JsonCodec().decode(delivery.payload, NoteFiled) == NoteFiled("hello")
```

`memory.publish(event, key=..., headers=...)` injects an input and returns its id, including a nonblank `id` override.
Its publisher (`source` header) defaults to `test`, or `test-input` when the service itself is named `test`. An explicit
`source` overrides that default. `memory.published()` returns deliveries from the service's events source whose publisher
is the service, in append order. `await memory.dead_letters(processor=...)` lists parked records (omit the processor for
all); `memory.processed()` lists committed marker ids. `await_published` and `await_dead_letters` wait for at least the
requested count; `await_processed` waits for one event id in one processor (`default` unless named). All three accept a
`within` timeout in seconds (default `5.0`) and raise `AssertionError` with what they saw on timeout.

There is no hub connection. The app answers its own commands and point queries in-process, including shared queries;
an unknown type fails as `NO_HANDLER`. Gathers, streams, subscriptions and `await memory.app.ready()` require a hub and
fail immediately. `always_route_through_hub=True` is refused. To exercise a saga through the service rather than the
fixture, register it on `memory.app` before entry or in `register`, feed events to the `default` processor and let the
app's deadline scheduler run (`Settings` sets its poll and lease). Leaving the context shuts the app down.

## Testing two services with a hub

Use `snodra.testing.InProcessHub` when the caller and the handler belong to different services. The async context
manager starts a gRPC hub on a free loopback port. Give both apps `hub.address` and wait for both to register before
sending the query. This example needs only the core package; save it as `two_services.py` and run `python two_services.py`.

```python
import asyncio
from dataclasses import dataclass

from snodra import App, Settings, message_type
from snodra.testing import InProcessHub


@message_type("orders.Note")
@dataclass
class Note:
    text: str


async def main() -> None:
    async with InProcessHub() as hub:
        service = App(Settings(service_name="audit", hub_address=(hub.address,)))
        caller = App(Settings(service_name="api", hub_address=(hub.address,)))

        @service.query_handler
        async def echo(note: Note) -> Note:
            return note

        async with service, caller:
            await service.ready(5)
            await caller.ready(5)
            assert hub.registered() == sorted([caller.instance_id, service.instance_id])
            reply = await caller.queries.send(Note("hello"), Note)
            assert reply == Note("hello")
            print(reply.text)


asyncio.run(main())
```

The caller prints `hello`. `hub.registered()` returns a sorted snapshot of connected instance IDs. To send a processor
control to one of them, use `await hub.control(instance_id, request)`. `ControlRequest` and `ControlResponse` from
`snodra.testing` are the protocol's `ControlRequest` and `ControlReply`. `hub.notify(instance_id, notice)` sends a
`snodra.Notice` to one instance, as a hub with the `snodra-catalog` add-on does (its `hub_id` is ignored, and
`NoticeKind.UNKNOWN` goes out as `NOTICE_KIND_UNSPECIFIED`); the app's `on_notice` callback then receives it. Leaving
the outer block stops the hub.

The hub routes commands and all four query modes. It checks type ownership at registration: a second service cannot
claim an exclusive type. Requests match the type name and both version headers (payload and response); a missing
version header means version 1. If the type is live but the versions do not match, `NO_HANDLER` lists the live
versions. Unary requests go to the matching handler even when they have no routing key.

Use the server image instead when testing permit queues, routing-key affinity, heartbeat eviction, owner grace,
stream idle or maximum durations, subscription duration limits, byte caps, access control or topology discovery.
The fixture does not implement these. Its request timeout is one deadline per call, not a stream idle timer. Its
schema catalogue is always on; there is no `without_catalogue` mode.

## The library's own tests

The library's unit tests run against an in-process scripted hub, in the core package and in
`packages/snodra-messaging-observability/`. They need no Docker, except the four tests marked `docker`
(`packages/snodra-messaging/tests/test_catalogue_e2e.py`): the schema catalogue end to end against the real hub image
(`snodra/snodra-server:0.13.1`, or the tag `SNODRA_SERVER_VERSION` names), where two services of one type at `(1, 1)` and
`(2, 2)` route exactly, `Catalog.List` lists both with the generated schemas, a changed schema at the same version is
refused with the hub's `FAILED_PRECONDITION`, an event consumer's contract is listed and a version nobody serves is
`NO_HANDLER` naming the live ones. Without Docker they skip (`-m 'not docker'` leaves them out), and in CI they fail
instead of skipping:

```sh
uv run pytest -q
```

The scripted hub (`tests/fakehub.py`) judges every `Register` as `snodra-server` does with its
schema catalogue on: one contract for each listed type and none for another, its kind and flags agreeing with the lists,
a schema that is a JSON object within 64 KiB and 100 levels, one contract for each event type, and
`FAILED_PRECONDITION` for a contract that is live with another schema. It keeps the contracts of each instance until its
next `Register` or the end of its stream, so a test can read what is live (`hub.contracts()`, `hub.event_contracts()`).
`FakeHub.start(catalogue=False)` ignores contracts, as a hub with the catalogue off does, for a test that scripts raw
`Register` frames.

The add-on packages are separate packages, each with its own tests:

```sh
uv run pytest packages/snodra-messaging-kafka         # a Kafka broker
uv run pytest packages/snodra-messaging-rabbitmq      # RabbitMQ with the stream and management plugins
uv run pytest packages/snodra-messaging-mongo         # a MongoDB replica set
uv run pytest packages/snodra-messaging-sql           # PostgreSQL and MySQL
```

Their integration tests use Testcontainers; without a working Docker they skip and the unit tests still run. The SQL
package runs its suite on both PostgreSQL and MySQL.

## The add-on kits

`snodra.testing` also provides conformance kits for add-ons. They ship with the core package, so an add-on
depends on the core, never the reverse. An add-on runs the kit from its own test:

```python
from snodra.testing import run_event_store_conformance, run_store_conformance

async def test_my_event_store():
    await run_event_store_conformance("conformance.events", lambda: make_store(), marker_store)

async def test_my_event_store_at_level_3():
    await run_event_store_conformance(
        "conformance.events", lambda: make_store(), marker_store, level=3
    )

async def test_my_message_store():
    await run_store_conformance(lambda: make_message_store())

async def test_my_message_store_at_level_3():
    # run_store_l3_conformance(lambda: make_message_store()) is the same run.
    await run_store_conformance(lambda: make_message_store(), level=3)

async def test_my_message_store_at_level_4():
    # run_store_l4_conformance(lambda: make_message_store()) is the same run.
    await run_store_conformance(lambda: make_message_store(), level=4)
```

`run_event_store_conformance(source, open_store, store, *, level=2)` runs the nine event checks
(`headers_round_trip`, `same_key_arrives_in_publish_order`, `every_processor_gets_every_event`,
`instances_share_a_processor`, and the rest of the list on the
[event-store contract](/docs/library-authors/event-store-add-ons/#the-conformance-kit)); `open_store` is called once
per service instance, and `store` is a message store for the at-least-once check's markers. `level=3` runs those nine
checks and the six possible processor-check ids, one form per capability: `replay_from_earliest_redelivers_history`
(or `admin_without_replay_is_unsupported` without `replay`), `lag_counts_unacked` (or `lag_unknown_without_capability`),
`dead_letter_source_receives` when the store declares `native-dead-letter`, and `no_browser_without_capability`
only for a store that does not declare `browse` (every official add-on declares it: the four positive `browse` checks
are then skipped). `EVENT_STORE_CHECKS` holds the nine, `EVENT_STORE_L3_CHECKS` the six possible ids, and
`run_event_store_l3_conformance(source, open_store, store)` is the same run as `level=3`.
`run_store_conformance(open_store, *, level=2)` runs the nine
outbox and processed-event checks; `level=3` runs those nine and the nine dead-letter and processor-control
checks (`delete_markers_removes_only_the_range`, `dead_letters_sequence_per_key`,
`an_expired_dead_letter_does_not_block_its_key`,
`dead_letter_parked_inside_rolled_back_transaction_is_kept`, `dead_letter_deleted_in_a_transaction_goes_with_it`,
`control_lock_is_exclusive_until_lease_expires`, `pause_state_round_trips`, `replay_ranges_round_trip` and
`processor_control_write_inside_rolled_back_transaction_is_kept`), 18 in all; `level=4` runs all 30, adding the twelve
saga and external-call checks: `external_call_idempotency_returns_first_result`, `saga_ports_round_trip`,
`two_transactions_starting_one_saga_key_leave_one_live_saga`,
`two_transactions_updating_one_saga_version_commit_once`,
`saga_dispatch_store_refuses_an_event_the_outbox_would_refuse`, `an_empty_claim_owner_is_refused`,
`due_deadline_is_claimed_once_until_its_lease_passes`, `an_empty_deadline_correlation_id_reads_as_absent`,
`two_schedulers_claim_each_due_deadline_once`, `dispatch_hands_out_each_saga_in_seq_order`,
`two_relays_never_hold_one_saga_lease` and `concurrent_notice_claims_return_each_notice_once`. The default `level=2`
preserves the published entry point; `run_store_l3_conformance(open_store)` and `run_store_l4_conformance(open_store)`
are the named entry points for the `level=3` and `level=4` runs, `MESSAGE_STORE_CHECKS` lists the nine,
`MESSAGE_STORE_L3_CHECKS` the nine and
`MESSAGE_STORE_L4_CHECKS` the twelve (what each asserts is on the
[store contract](/docs/library-authors/message-store-add-ons/#the-conformance-kit)). Each check is an async function
named exactly as the contract names it, and every check is exported, so a failing one can be run by itself (a
`MessageStore` for the store checks, an `EventStoreKit` for the event-store checks):

```python
from snodra.testing import (
    dead_letters_sequence_per_key,
    pause_state_round_trips,
    replay_ranges_round_trip,
)

async def test_control_state():
    store = make_message_store()
    await replay_ranges_round_trip(store)   # the reset's ranges
    await pause_state_round_trips(store)    # the persisted pause
    await dead_letters_sequence_per_key(store)
```

`snodra.testing` has no Docker and no store client. The add-on's own test provides the store and the infrastructure;
the kit only proves the contract. For a service's own tests, `MemoryStore` implements the dead-letter and
processor-control ports, so a test can drive `store.dead_letters` and `store.control` directly; `MemoryEventStore`
declares `replay`, `browse` and `lag` and **not** `native-dead-letter` (like the reference in-memory stores), so the
`event-store` dead-letter mode needs a durable event store, or a test store that declares the capability.

## The conformance runner

The language-neutral [conformance runner](/docs/tools/conformance-runner/) checks how a library talks to the hub, from
registration to the schema catalogue, in 40 checks. The library ships
its service for it, `examples/conformance-service`, written on the public API only; the runner drives it against
scripted hubs and a real one. `scripts/conformance.sh` in the repository runs the whole thing, and needs Docker:

```sh
scripts/conformance.sh                       # the 40 checks (runner v0.10.0), a hub from the snodra/snodra-server image (0.13.1)
scripts/conformance.sh --only L1-RETRY       # one check
SNODRA_HUB_PORT=17000 scripts/conformance.sh # when port 7000 is taken (the second hub is 100 above)
```

The script builds the service, downloads the pinned runner release into `bin/` and checks it against the sha256 pinned
in `scripts/conformance-runner.sha256` (or uses the runner that `SNODRA_CONFORMANCE_BIN` names), starts the hub
(`SNODRA_SERVER_VERSION` picks the image tag) and removes it afterwards. On macOS the AirPlay Receiver holds port 7000,
so set `SNODRA_HUB_PORT` there. The hubs run with the schema catalogue on, the hub's default: the service under test declares a contract for every type it serves, `conformance.Versioned` at payload version 2 and response version 3 among them. Each type declares the shared schema files of the runner repository (`contract/overrides/`, vendored byte for byte in `examples/conformance-service/schemas/`) through `message_type(..., schema=, response_schema=)`, so services in different languages can serve one type on one hub, and a unit test compares the declared contracts with the files. CI runs the same script with the same pinned runner, fails when a check fails or is
skipped, and keeps the runner's report as a build artifact.

The runner covers the hub protocol; events are covered by the add-on kits above and by the library's own tests of
the outbox, the relay and the consumer. The checks and what each asserts are listed in
[Writing a library](/docs/library-authors/) and in
[Conformance](/docs/library-authors/conformance/).

## Processors, dead letters and sagas

Both kits above take a `level`. `run_event_store_conformance(..., level=3)` adds the processor checks to the nine event
checks: six ids, one form per capability (`EVENT_STORE_L3_CHECKS`), with `run_event_store_l3_conformance` as the named
entry point. `run_store_conformance(..., level=3)` adds the nine dead-letter and processor-control checks
(`MESSAGE_STORE_L3_CHECKS`) to the nine outbox and marker checks, with `run_store_l3_conformance` as the named entry
point. `run_store_conformance(..., level=4)` and `run_store_l4_conformance` add the twelve saga and external-call
checks (`MESSAGE_STORE_L4_CHECKS`) and so run all 30, on the memory store and both official stores.

The library's own tests cover processor status, the control plane, the reset state machine and the three dead-letter
modes, the saga runtime (stage 2, the dispatch relay, the notice and deadlines) and the idempotent adapter (the record
lifecycle, takeover and the two markers), on the in-memory store.
