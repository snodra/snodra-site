---
title: "Sagas"
---

A saga is a long-running process that reacts to events, keeps state between them, sends commands to
other services and can wait for time to pass. Use one when a business process spans services and
takes longer than one request: an order that waits for payment, a banner job that fails if the
printer stays silent for 30 seconds.

## What a saga does

1. **Starts** on an event, and records associations (for example order id to saga id).
2. **Handles** further events for the same associations.
3. **Sends commands** through the hub and receives `SagaCommandFailed` when one fails.
4. **Schedules deadlines**, such as "check again in 30 seconds" or "give up at noon".
5. **Ends**, or stays active until its retention removes it.

The saga's state lives in the message store, so it survives restarts and is shared by the service's
instances. A relay delivers the commands a saga recorded, with retries and a lease that lets another
instance take over after a crash.

## What it is not

The server is not a workflow engine: it does not run sagas, store their state or schedule their
deadlines. That work belongs to the service's library and its message store. A saga is also not a
distributed transaction: each step commits on its own, and compensation is a command you send.

```text
OrderPlaced ──▶ saga ──▶ ReserveStock (command)
                   │
                   ├── StockReserved ──▶ saga ──▶ ConfirmOrder
                   └── deadline ──────▶ saga ──▶ CancelOrder
```

## Design rules

- Make a saga's command handlers idempotent; a relay may deliver a command more than once.
- Use associations, not shared mutable state, to find the saga.
- Prefer a deadline over a polling loop.
- End the saga explicitly; ended sagas are kept only for `sagas.ended-retention`.

## Talking to the outside world

A saga only speaks Snodra messages: it never calls an HTTP API or writes to a foreign broker. The edge of the
service does the translating, once per partner event:

- an **idempotent adapter**, a command handler the relay calls in the saga's own service, performs the external
  call and records it under the command's idempotency key, so a redelivery does not repeat it;
- the partner's answer comes back through a **partner topic**, a **webhook** or **long polling**, and becomes an
  ordinary Snodra event routed to the saga by association.

The dedupe rules, the unknown-outcome case and the call in every library:
[the integration toolkit](/docs/messaging/#integration-toolkit).

## When an event fails every attempt

A saga stage applies one event to one saga type in one transaction. A lost optimistic lock (another event wrote the
instance first, or two start events claim one key) gets five attempts in all; a handler that throws gets two, 50 ms
apart, because waiting does not cure it. An event that fails every attempt is parked in `saga_failures` with its
marker, and the consumer moves on. Every library ships an admin API to list the parked events, retry one or all of a
type once the cause is fixed, or discard one (its marker keeps the discard final). The admin API and the calls:
[failures and the `SagaFailures` API](/docs/messaging/#failures-and-the-sagafailures-api).

## Where it is implemented

- The saga runtime, store and tests: [the messaging model](/docs/messaging/).
- Kotlin: [Kotlin API](/docs/messaging/kotlin/api/) and the saga fixture in
  [testing a saga](/docs/messaging/kotlin/api/#testing-a-saga).
- Rust: [Sagas](/docs/messaging/rust/sagas/) and
  [testing a saga](/docs/messaging/rust/sagas/#testing-a-saga).
- Go: [Go API](/docs/messaging/go/api/#sagas-and-deadlines), [Go quick start](/docs/messaging/go/quickstart/) and the
  saga fixture in [Go testing](/docs/messaging/go/testing/#testing-a-saga).
- Python: [Python API](/docs/messaging/python/api/#sagas-and-deadlines),
  [Python quick start](/docs/messaging/python/quickstart/) and
  [testing a saga](/docs/messaging/python/testing/#testing-a-saga).
- TypeScript, since 0.4.0: [TypeScript sagas](/docs/messaging/typescript/api/#sagas) and the saga fixture in
  [TypeScript testing](/docs/messaging/typescript/testing/).
- The toolkit and the parked-events admin API, with the call in every library:
  [the integration toolkit](/docs/messaging/#integration-toolkit) and
  [failures and the `SagaFailures` API](/docs/messaging/#failures-and-the-sagafailures-api).
- The store that holds saga state: [MongoDB message store](/docs/add-ons/mongodb-message-store/) or
  [SQL message store](/docs/add-ons/sql-message-store/).
- What survives a failure: [Consistency](/docs/concepts/consistency/).
