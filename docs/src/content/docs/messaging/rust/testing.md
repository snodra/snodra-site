---
title: "Testing"
---

## Testing a saga

Enable the feature `testing` in your dev-dependencies and drive the definition with events and time, in memory, on the
crate's own runtime (no Kafka, MongoDB or hub):

```toml
[dev-dependencies]
snodra-messaging = { version = "0.18", features = ["testing"] }
```

```rust
use snodra_messaging::saga::testing::SagaTestFixture;

#[test]
fn a_silent_printer_fails_the_banner_after_30_seconds() {
    SagaTestFixture::new("examples.Banner", banner_saga)    // the closure given to builder.saga
        .given_current_time(t0)
        .given_events(&[&shouted("SILENT-1")])               // what these cause is not expected below
        .when_time_elapses(Duration::from_secs(30))          // fires every due deadline at its own time
        .expect_published_events(&[&BannerFailed { job_id: "banner-silent-1".into(), reason: "TIMEOUT".into() }])
        .expect_saga_ended()
        .expect_no_scheduled_deadlines();
}
```

Steps: `given_events`, `given_current_time` (default 2026-01-01T00:00:00Z), `when_event`, `when_event_with_headers`,
`when_time_elapses`, `when_command_failed(&command, reason, message)` (the relay's `SagaCommandFailed` for a command the saga
sent). Expectations: `expect_active_sagas`, `expect_association`, `expect_dispatched_commands`, `expect_published_events`
(several types in one slice: `&[&A { .. }, &B { .. }]`, compared by wire type and JSON), `expect_scheduled_deadline`,
`expect_no_scheduled_deadlines`, `expect_saga_ended`; `store()` reads the documents. A step that fails (a handler error or
panic, a state that does not survive its JSON text) and an expectation that does not hold **panic**, naming the saga; a
failing step leaves nothing behind. The methods are synchronous: call them from a `#[test]` (or from an async test without
holding the fixture across an `.await`).

## A hub for two services

The feature also gives you `InProcessHub`: a real hub on a free loopback port. The instances of a test connect to the
address `address()` returns, register as they would with a deployed hub, and reach each other's handlers — commands,
point queries, scatter-gathers, streaming queries and subscriptions. `registered()` lists the instances, `control` sends
one processor control to the instance it names, and `shutdown()` stops the hub:

```rust
use std::time::Duration;

use snodra_messaging::proto;
use snodra_messaging::testing::{InMemoryStores, InProcessHub};
use snodra_messaging::{Command, Config, Event, MessagingError, SnodraMessaging, message_type};

#[derive(serde::Serialize, serde::Deserialize, snodra_messaging::MessageSchema)]
struct PlaceOrder { order: String }
message_type!(PlaceOrder, "orders.PlaceOrder");
impl Command for PlaceOrder { type Reply = (); }

#[derive(serde::Serialize, serde::Deserialize, snodra_messaging::MessageSchema)]
struct OrderPlaced { order: String }
message_type!(OrderPlaced, "orders.OrderPlaced");
impl Event for OrderPlaced {}

#[tokio::test]
async fn two_services_and_their_hub() -> Result<(), MessagingError> {
    let hub = InProcessHub::start().expect("a hub on a loopback port");

    // The owner: its stores in memory, its hub turned on for this test.
    let stores = InMemoryStores::new();
    let mut config = stores.config("orders");
    config.hub_enabled = true;
    config.hub_address = hub.address();
    let owner = stores
        .install(SnodraMessaging::builder(config).await?)
        .event_handler::<OrderPlaced, _, _>(|_placed, _ctx| async { Ok(()) })   // the "default" processor
        .command_handler::<PlaceOrder, _, _>(|order, _ctx| async move {
            println!("placed {}", order.order);
            Ok(())
        })
        .start()
        .await?;

    // The caller: a hub only, no store.
    let mut config = Config::new("checkout", &hub.address());
    config.outbox_enabled = false;
    config.consumer_enabled = false;
    let caller = SnodraMessaging::builder(config).await?.start().await?;
    assert!(owner.await_registered(Duration::from_secs(5)).await?);
    assert!(caller.await_registered(Duration::from_secs(5)).await?);

    caller
        .commands().send(&PlaceOrder { order: "o-1".into() }, Default::default())
        .await?;

    // Processor control reaches the instance it names.
    let paused = hub
        .control(
            owner.instance_id(),
            proto::ControlRequest {
                control_id: String::new(),
                processor: "default".into(),
                action: Some(proto::control_request::Action::Pause(proto::ProcessorPause {})),
            },
        )
        .await?;
    assert!(matches!(paused.result, Some(proto::control_reply::Result::Ok(_))));

    caller.shutdown().await;
    owner.shutdown().await;
    hub.shutdown();
    Ok(())
}
```

Its schema catalogue is on, as a hub started with it on has it: a request is routed only to the instance serving its
exact `(type, payload version, response version)` contract, a request no instance serves is `NoHandler` (naming the
live versions when the type has others), and a malformed version header is `INVALID_REQUEST` before any instance sees
it. `without_catalogue()` turns the catalogue off and routes by type name at 1/1. A `Register` is judged as the hub
judges it too: a second service cannot own a command type, and registrants must agree on a type's sharing and
subscription flag.

`hub.notify(instance_id, proto::Notice { .. })` sends a [hub notice](/docs/messaging/rust/api/#hub-notices) to one
instance, as a hub with the `snodra-catalog` add-on does, so a test can check what its `on_notice` callback does; the
fixture sends none by itself.

Start the hub inside a Tokio runtime (a `#[tokio::test]`). It is a test fixture, not the server: it has no permit
queue, no consistent hashing on `routing_key`, no heartbeat eviction, no authentication and no topology, and its
catalogue does not compare JSON Schemas.

## Integration tests

The crate's own suites run against Kafka, MongoDB and the hub image (`SNODRA_SERVER_IMAGE`, 0.13.1 in CI) with
testcontainers; see [Modules and build](/docs/messaging/rust/modules/).

The in-process fake hub of the crate's tests judges a `Register` as a hub with its catalogue on does (one contract per
handled type, flags that agree with the lists, schemas within the limits, a live conflict refused with
`FAILED_PRECONDITION`); a test that scripts raw registrations of made-up type names declares a minimal contract for each
(`tests/support/raw_registration.rs`) instead of turning the catalogue off, and a test of your own service sees the
contracts the library builds from its handlers (`snodra_messaging::hub::contracts_of`).
