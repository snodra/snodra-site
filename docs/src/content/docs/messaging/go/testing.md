---
title: "Testing"
---

## Testing your handlers

A handler is a plain function, `func(context.Context, C) (R, error)` (an event handler returns only its error), so a
service tests it as one: call the function with a context and a message and check the result and the error. Keep the
function apart from the registration (a named function or a method, passed to `CommandHandler` or `EventHandler`) so
that a test can reach it.

An event handler is tested the same way. A test that wants the outbox and the markers can use the in-memory stores:
`snodra.NewMemoryMessageStore()` and `snodra.NewMemoryEventStore()` are complete stores with no infrastructure, for
tests only. They are not durable, and `Start` warns when one is active. The in-memory message store implements the
saga and external-call ports too, so a test can drive `store.Sagas()` and `store.ExternalCalls()` directly.

An idempotent adapter is tested like any command handler, calling it with an `idempotency-key` header (or the
message its `IdempotencyKey` reads) and the same in-memory store; an idempotent event handler like any event handler,
fed through its processor. `external_test.go` shows the record, replay, marker and redelivery cases.

## Testing a saga

`snodratest.NewSagaFixture` drives one saga with events and time, in memory: no event store, no database, no hub. It
takes the saga's name and the definition function given to `HandleSaga`, and runs the library's own saga runtime (the
same handler choice, association lookup, exactly-once markers, version checks and deadline firing) on the in-memory
message store, so a saga that behaves here behaves the same on a database. The state is stored encoded with the
library's codec after every handling, so a state the codec cannot carry fails the step.

A saga, as the service registers it:

```go
// paymentSaga charges an order, ships it once the charge is confirmed, and gives up after 15
// minutes.
func paymentSaga(d *snodra.SagaDefinition[PaymentState]) {
	d.StartOn(snodra.StartedOn(snodra.Associate("orderId", func(e OrderPlaced) string { return e.OrderID }),
		func(_ context.Context, saga *snodra.SagaContext, state *PaymentState, e OrderPlaced) error {
			state.OrderID = e.OrderID
			saga.AssociateWith("paymentRef", "pay-"+e.OrderID)
			if _, err := saga.Deadlines().Schedule(15*time.Minute, "charge-timeout", nil); err != nil {
				return err
			}
			return saga.Send(RequestCharge{PaymentRef: "pay-" + e.OrderID, Cents: e.Cents}, e.OrderID)
		}))
	d.On(snodra.HandledOn(snodra.Associate("paymentRef", func(e ChargeConfirmed) string { return e.PaymentRef }),
		func(_ context.Context, saga *snodra.SagaContext, state *PaymentState, _ ChargeConfirmed) error {
			return saga.Send(ShipOrder{OrderID: state.OrderID}, state.OrderID)
		}).Ending())
	d.OnDeadline(snodra.Deadline("charge-timeout",
		func(_ context.Context, saga *snodra.SagaContext, state *PaymentState, _ struct{}) error {
			return saga.Publish(PaymentTimedOut{OrderID: state.OrderID}, state.OrderID)
		}).Ending())
}
```

and its tests:

```go
func TestAnOrderIsChargedThenTimesOut(t *testing.T) {
	at := time.Date(2026, 11, 3, 10, 0, 0, 0, time.UTC)
	snodratest.NewSagaFixture(t, "payments", paymentSaga).
		GivenCurrentTime(at).
		WhenEvent(OrderPlaced{OrderID: "o1", Cents: 42}).
		ExpectActiveSagas(1).
		ExpectAssociation("paymentRef", "pay-o1").
		ExpectDispatchedCommands(RequestCharge{PaymentRef: "pay-o1", Cents: 42}).
		ExpectScheduledDeadline("charge-timeout", at.Add(15*time.Minute)).
		WhenTimeElapses(15 * time.Minute).
		ExpectPublishedEvents(PaymentTimedOut{OrderID: "o1"}).
		ExpectSagaEnded()
}

func TestAConfirmedChargeShipsTheOrder(t *testing.T) {
	snodratest.NewSagaFixture(t, "payments", paymentSaga).
		GivenEvents(OrderPlaced{OrderID: "o1", Cents: 42}).
		WhenEvent(ChargeConfirmed{PaymentRef: "pay-o1"}).
		ExpectDispatchedCommands(ShipOrder{OrderID: "o1"}).
		ExpectSagaEnded().
		ExpectNoScheduledDeadlines()
}
```

The steps:

| Step | What it does |
|---|---|
| `GivenEvents(events...)` | delivers the events without observing what they cause: the expectations start after them |
| `GivenCurrentTime(now)` | sets the fixture's clock (`snodratest.DefaultTime()`, 2026-01-01T00:00:00Z, until then) |
| `WhenEvent(event)`, `WhenEventWithHeaders(event, headers)` | delivers the event; the handlers see the headers through `snodra.MessageFrom` |
| `WhenCommandFailed(command, reason, message)` | delivers the `SagaCommandFailed` the dispatch relay would, for the instance that sent `command` (the last one equal to it, by type and JSON payload); a command never sent fails the test |
| `WhenTimeElapses(d)` | advances the clock, firing every deadline that falls due on the way, in due order and each at its own due time, so a deadline that reschedules itself fires once per interval; more than 10 000 in one step fail the test |
| `ExpectDispatchedCommands(commands...)`, `ExpectPublishedEvents(events...)` | exactly these, in this order, compared by type and JSON payload; none without arguments |
| `ExpectActiveSagas(n)`, `ExpectAssociation(key, value)` | the live instances; some live instance associated with `key = value` |
| `ExpectScheduledDeadline(name, at)`, `ExpectNoScheduledDeadlines()` | a deadline `name` due at exactly `at`; none scheduled any more |
| `ExpectSagaEnded()` | at least one instance started, and none is live |

The dispatch expectations see what the saga sent since the last `Given…` step: the commands and events of every
`When…` step after it, in order (none right after a `Given…` step). The others look at the instances and deadlines as
they are, after any step: `GivenEvents(placed).ExpectActiveSagas(1)` holds.

A step fails the test (through `t.Fatalf`, the saga's name first) when the saga does: a handler returns an error or
panics, or the state cannot be encoded or decoded. There is one attempt and no retry, and the failing step leaves
nothing behind. An expectation that does not hold names what it expected and what it found:

```text
payments: expected commands [payments.RequestCharge {"cents":42,"paymentRef":"pay-o1"}] but found [payments.RequestCharge {"cents":40,"paymentRef":"pay-o1"}]
```

An association comes from the event (the `snodra.Associate` route of a handler) or from what a handler records with
`SagaContext.AssociateWith`, which may be a header of the message it handles (`snodra.MessageFrom(ctx).Headers`):
`WhenEventWithHeaders` gives those headers.

## A service on the in-memory stores

`snodratest.NewInMemory` runs the service's app on a new in-memory message store and event store, without a hub, and
stops it when the test ends. It takes the service's registration function and the app's options; the test publishes
events to the service as another service would, and reads back what the service published, its dead letters and its
processed markers:

```go
// registerShipping is the service's own registration: it ships every order it is told of.
func registerShipping(app *snodra.App) error {
	return snodra.EventHandler(app, func(ctx context.Context, e OrderPlaced) error {
		return snodra.Publish(ctx, app.Events(), OrderShipped{OrderID: e.OrderID}, snodra.Key(e.OrderID))
	}, snodra.ProcessingGroup("shipping"))
}

func TestAPlacedOrderIsShipped(t *testing.T) {
	m := snodratest.NewInMemory(t, registerShipping, snodra.ServiceName("shipping-service"))
	id := m.Publish(OrderPlaced{OrderID: "o1", Cents: 42}, "o1", nil)
	m.AwaitProcessed(id, "shipping", 10*time.Second)
	shipped := m.AwaitPublished(1, 10*time.Second)
	if got := shipped[0].Headers[snodra.HeaderType]; got != "orders.OrderShipped" {
		t.Fatalf("the service published %s", got)
	}
	if letters := m.DeadLetters("shipping"); len(letters) != 0 {
		t.Fatalf("dead letters: %+v", letters)
	}
}
```

| Method | What it does |
|---|---|
| `Publish(event, key, headers)` | publishes the event to the service's events source with the headers a service publishes with (a fresh id, also its correlation id, the time, the source `test`, a new trace, the type's schema version), `headers` on top; returns its id |
| `Published()`, `AwaitPublished(n, within)` | what the service published (source header = the service's name), oldest first |
| `DeadLetters(processor)`, `AwaitDeadLetters(processor, n, within)` | the processor's dead letters (every processor's for `""`) |
| `Processed()`, `AwaitProcessed(eventID, processor, within)` | the committed processed-event markers, oldest first; whether the processor (`""` for `default`) handled the event |
| `App()` | the service's app |

The `Await…` methods look again every 20 ms and fail the test with what they saw when the time runs out. The service
is named `service` unless an option names it; an option that replaces the stores fails the test. The app runs without
a hub (`snodra.HubEnabled(false)`): a command or point query of a type the service handles itself is answered in-process,
any other fails at once as `NO_HANDLER`, a `ScatterGather`, `Stream` or `Subscribe` fails at once with `ErrNeverSent` (no hub
can take it), and `App.Ready`, which waits for every hub, never reports ready (it returns when its context ends or the
app stops). The consumer's
attempts come from `SNODRA_EVENTS_CONSUMER_MAX_ATTEMPTS` (`snodra.FromEnv()` in the options): a test of a dead letter sets it to 1.

## Services against an in-process hub

`snodratest.NewHub` starts a hub inside the test, on a free loopback port, and stops it when the test ends. It routes
commands and queries between the apps connected to it as the hub does, so two or more services are tested against
each other without a container: point each app at `hub.Address()` with `snodra.HubAddress`.

```go
// startOn starts a service on the in-process hub, waits until the hub registered it and stops it
// when the test ends.
func startOn(t *testing.T, hub *snodratest.Hub, service string, register func(*snodra.App) error) *snodra.App {
	t.Helper()
	app, err := snodra.New(snodra.ServiceName(service), snodra.HubAddress(hub.Address()))
	if err != nil {
		t.Fatal(err)
	}
	if err := register(app); err != nil {
		t.Fatal(err)
	}
	if err := app.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.Shutdown(context.Background()) })
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := app.Ready(ctx); err != nil {
		t.Fatal(err)
	}
	return app
}

func TestAnOrderIsShippedThroughTheHub(t *testing.T) {
	hub := snodratest.NewHub(t)
	startOn(t, hub, "shipping-service", func(app *snodra.App) error {
		return snodra.CommandHandler(app, func(_ context.Context, c ShipOrder) (OrderShipped, error) {
			return OrderShipped(c), nil
		})
	})
	orders := startOn(t, hub, "orders-service", func(*snodra.App) error { return nil })

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	shipped, err := snodra.Send[OrderShipped](ctx, orders.Commands(), ShipOrder{OrderID: "o1"})
	if err != nil || shipped.OrderID != "o1" {
		t.Fatalf("shipped %+v, %v", shipped, err)
	}
}
```

| Method | What it does |
|---|---|
| `Address()` | the hub's `host:port`, for `snodra.HubAddress` |
| `Registered()` | the instance ids registered now, sorted |
| `Control(ctx, instanceID, request)` | sends a processor control request to one instance and returns its answer, a `ControlResponse` |
| `Notify(instanceID, notice)` | sends a [hub notice](/docs/messaging/go/api/#hub-notices) (a `snodra.Notice`; its `HubID` is ignored) to one instance, as a hub with the `snodra-catalog` add-on does, so a test can check what its `OnNotice` callback does; fails when the instance is not connected. The hub sends none by itself |

It follows the [protocol](/docs/library-authors/protocol/): a unary command or query goes to one instance that lists
the type, round-robin, through its permits and queue; scatter-gather, streaming and subscription queries are routed as
their sections describe; a type nobody serves is `NO_HANDLER`, a request without an answer `TIMEOUT` after the
effective timeout (5 s unless the request names one, at most 60 s), and what a leaving handler held fails with
`HANDLER_DISCONNECTED`. It registers instances as the hub does: one stream per instance id, a type owned by another
service refused with `ALREADY_EXISTS`, and its schema catalogue on, so every handled type needs its contract (the
library declares them). Routing keys are not hashed (a keyed command goes round-robin like any other), and there is no
access control, no eviction on missed heartbeats and no owner grace period: for those, test against the real hub
below.

`ControlRequest` and `ControlResponse` are plain structs. A request names the processor and the action
(`ControlPause`, `ControlResume`, `ControlResetPrepare`, `ControlResetExecute`, `ControlResetFinish`,
`ControlDeadLetterList`, `ControlDeadLetterRetry`, `ControlDeadLetterRetryAll`, `ControlDeadLetterDiscard`) with the
fields that action reads (`OperationID`, `Lease`, `Target`, `Aborted`, `Limit`, `LetterID`); an empty `ControlID` is
given a fresh one. The response's `Result` says which fields are set: `ControlOK` (`Detail`), `ControlRefused`
(`Refusal`, `Message`), `ControlReset` (`Ranges`, `MarkersDeleted`, `ResetHandlers`), `ControlDeadLetters`
(`DeadLetters`, `DeadLetterTotal`), `ControlRetried` (`RetryResult`, `Detail`) and `ControlRetriedAll` (`Retried`,
`Failed`, `Blocked`, `Skipped`). `Control` waits at most the hub's control timeout (10 s, a `ControlResetExecute`
120 s), and fails when the instance is not connected, leaves before it answers or does not answer in time; a refusal is
an answer.

```go
paused, err := hub.Control(ctx, "shipping-1", snodratest.ControlRequest{
	Processor: "shipping", Action: snodratest.ControlPause,
})
if err != nil || paused.Result != snodratest.ControlOK {
	t.Fatalf("the pause: %+v, %v", paused, err)
}
```

## A service against a hub

The library's own scripted hub, `internal/fakehub`, is an internal package: Go does not let another module import it,
and a service does not need it. To test the wiring against a real hub, run the hub image (`snodra/snodra-server`, 0.8 or
later, see the [Hub quick start](/docs/server/quickstart/)) and point the service at it with `SNODRA_SERVER_ADDRESS`.
The hub's schema catalogue is on by default: the library declares a contract for every handled type and consumed
event, a changed schema at the same version is refused with `FAILED_PRECONDITION` (`App.Rejection` has the hub's
message), and the catalogue is readable through the `snodra.hub.v1.Catalog` gRPC service and the dashboard's Catalogue
page. The library's own `catalogue_e2e_test.go` shows two instances serving two versions of one type this way.

## The library's own tests

The library's unit tests need no Docker and run against an in-process scripted hub, in the core module and in
`observability/`:

```sh
go test -race ./...
```

The add-on modules are separate modules, each with its own tests:

```sh
cd kafka    && go test -race ./...   # a Kafka broker
cd rabbitmq && go test -race ./...   # RabbitMQ with the stream and management plugins
cd mongo    && go test -race ./...   # a MongoDB replica set
cd sql      && go test -race ./...   # PostgreSQL and MySQL
```

Their integration tests use Testcontainers, with every image pinned by digest; without a working Docker they skip and
the unit tests still run. The SQL module runs its suite on both PostgreSQL and MySQL. The workspace (`go.work`)
builds each add-on against the core in this checkout.

## The add-on kits

`snodratest` is the conformance kit for add-ons; it imports only the standard library and the core (with the core's
own gRPC), so an add-on depends on the core, never the reverse. An add-on runs the kit from its own test:

```go
func TestMyEventStore(t *testing.T) {
	snodratest.EventStore(t, "snodra.events",
		func() snodra.EventStore { return newMyEventStore(t) },
		markers.Processed())
}

func TestMyMessageStore(t *testing.T) {
	snodratest.MessageStore(t, func() snodra.MessageStore { return newMyMessageStore(t) })
}
```

`snodratest.EventStore` runs the nine event checks (`headers_round_trip`,
`same_key_arrives_in_publish_order`, `every_processor_gets_every_event`, `instances_share_a_processor`, and the rest of
the list on the [event-store contract](/docs/library-authors/event-store-add-ons/#the-conformance-kit)) and the six
possible processor-check ids, one form per capability: `replay_from_earliest_redelivers_history` (or
`admin_without_replay_is_unsupported` without `replay`), `lag_counts_unacked` (or `lag_unknown_without_capability`),
`dead_letter_source_receives` when the store declares `native-dead-letter`, and `no_browser_without_capability`
for a store without `browse`. Every official store declares `browse` (an event browser, another program, can read it),
so that check skips for them; the four positive `browse` checks are omitted, because the library has no event
browser; `CheckIDs()` lists the 15 possible ids (both forms of `replay` and `lag` included), and `EventStoreKit` is
what every check runs on.

`snodratest.MessageStore` runs 30 checks: the nine outbox and processed-event checks, the nine
dead-letter and processor-control checks (`delete_markers_removes_only_the_range`, `dead_letters_sequence_per_key`,
`an_expired_dead_letter_does_not_block_its_key`, `dead_letter_parked_inside_rolled_back_transaction_is_kept`, `dead_letter_deleted_in_a_transaction_goes_with_it`,
`control_lock_is_exclusive_until_lease_expires`, `pause_state_round_trips`, `replay_ranges_round_trip` and
`processor_control_write_inside_rolled_back_transaction_is_kept`) and the twelve saga and external-call checks
(`external_call_idempotency_returns_first_result`, `saga_ports_round_trip`,
`two_transactions_starting_one_saga_key_leave_one_live_saga`,
`two_transactions_updating_one_saga_version_commit_once`,
`saga_dispatch_store_refuses_an_event_the_outbox_would_refuse`, `an_empty_claim_owner_is_refused`,
`due_deadline_is_claimed_once_until_its_lease_passes`, `an_empty_deadline_correlation_id_reads_as_absent`,
`two_schedulers_claim_each_due_deadline_once`, `dispatch_hands_out_each_saga_in_seq_order`,
`two_relays_never_hold_one_saga_lease` and `concurrent_notice_claims_return_each_notice_once`). `StoreCheckIDs()`
lists them in the [store contract](/docs/library-authors/message-store-add-ons/#the-conformance-kit)'s order.
Each check is a subtest named exactly as the contract names it, and every check is exported, so a failing one can be run
by itself:

```go
// One processor-control check, on its own: the reset lock, the pause, the replay ranges, or the markers.
func TestReplayRanges(t *testing.T) {
	snodratest.ReplayRangesRoundTrip(t, newMyMessageStore(t))
}
```

The event-store kit always runs its processor checks and the message-store kit all 30; an entry point for the event
checks alone is a follow-up.

`snodratest` has no Docker and no store client. The add-on's own test provides the store and the infrastructure; the
kit only proves the contract. For a service's own tests, the in-memory message store implements the dead-letter and
processor-control ports too, so a test can drive `DeadLetters()` and `Control()` directly; the in-memory event store
declares `replay` and `lag` and **not** `native-dead-letter` (like the reference in-memory stores), so the
`event-store` dead-letter mode needs a durable event store, or a test store that declares the capability.

## The conformance runner

The language-neutral [conformance runner](/docs/tools/conformance-runner/) checks how a library talks to the hub, from
registration to the schema catalogue, in 40 checks. The library ships
its service for it, `examples/conformance-service`, written on the public API only; the runner drives it against
scripted hubs and a real one. `scripts/conformance.sh` in the repository runs the whole thing, and needs Docker:

```sh
scripts/conformance.sh                       # the 40 checks (runner v0.10.0), a hub from the snodra/snodra-server image
scripts/conformance.sh --only L1-RETRY       # one check
SNODRA_HUB_PORT=17000 scripts/conformance.sh # when port 7000 is taken (the second hub is 100 above)
```

The script builds the service, downloads the pinned runner release into `bin/` and checks it against the sha256 pinned
in `scripts/conformance-runner.sha256` (or uses the runner that `SNODRA_CONFORMANCE_BIN` names), starts the hub
(`SNODRA_SERVER_VERSION` picks the image tag, 0.11.1 by default) and removes it afterwards. The hubs run with the schema
catalogue on, the hub's default: the service under test declares a contract for every type it serves, `conformance.Versioned`
at payload version 2 and response version 3 among them, and `L1-CATALOGUE` checks the real hub's catalogue. Every schema it declares is one of the runner's
[shared schema files](https://github.com/snodra/snodra-conformance/blob/main/docs/contract.md#shared-schemas), vendored byte for byte in `examples/conformance-service/schemas/` and sent through the
library's override methods (`JSONSchema()`, `ResponseJSONSchema()`), so services in other languages can share one hub with it; a unit test compares the declared
contracts with the files. On macOS the AirPlay Receiver holds port 7000,
so set `SNODRA_HUB_PORT` there. CI runs the same script with the same pinned runner, fails when a check fails or is
skipped, and keeps the runner's report as a build artifact.

The catalogue itself is proved against a catalogue-on hub by the library's end-to-end test, which needs Docker and the
image (`SNODRA_SERVER_IMAGE` picks it, `snodra/snodra-server:0.11.1` by default) and sits behind the `e2e` build tag:

```sh
go test -race -tags e2e -run TestCatalogueEndToEnd .
```

It starts two instances of one service that serve `(1, 1)` and `(2, 2)` of one type, checks that each request reaches
only the instance serving its contract, reads the contracts and their generated schemas back through `Catalog.List`,
finds the consumed event's contract in the catalogue, and checks that a changed schema at the same version is refused
with the hub's `FAILED_PRECONDITION` text.

The runner covers the hub protocol; events are covered by the add-on kits above and by the library's own tests of
the outbox, the relay and the consumer. The checks and what each asserts are listed in
[Writing a library](/docs/library-authors/) and in
[Conformance](/docs/library-authors/conformance/).

## Processors, dead letters and sagas

Processor status, the control plane, the reset state machine and the three dead-letter modes are covered by the kits
above and by the library's own tests. The message-store kit carries all 30 checks, so `snodratest.MessageStore` runs
the nine outbox and marker checks, the nine dead-letter and processor-control checks and the twelve saga and
external-call checks on the memory store and both official stores; `StoreCheckIDs()` lists them. Sagas (stage 2, the
dispatch relay, the notice and deadlines) and external calls (the record lifecycle, takeover and the two markers) are
also covered by the library's own tests, which run on the in-memory store.
