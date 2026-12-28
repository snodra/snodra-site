---
title: "Kafka-compatible brokers"
---

The [Kafka event store](/docs/add-ons/kafka-event-store/) speaks the Kafka protocol, so it can run on any broker that
implements the parts it uses. Two brokers are tested on every push to `main` and every week: Apache Kafka and Redpanda.
For any other service, use the checklist below.

## Tested brokers

| Broker | Version | Image |
|---|---|---|
| Apache Kafka | 4.4.0 | `apache/kafka@sha256:76af3d0116abbb33b4cd964af410d4921c33d1f663e7a95d5453a9c35a84869b` (Kotlin uses the tag `apache/kafka:4.4.0`) |
| Redpanda | v26.3.2 | `redpandadata/redpanda:v26.3.2@sha256:ba4172f2ca0b196344b96a41e0ce557ddd3fab46523b0724df313ab87886ecdd` |

Both run as a single node in the tests. In each repository Redpanda is configured like that repository's Apache broker
(topic auto-creation and the initial rebalance delay), so the flags differ between repositories but never between the
two brokers of one. Last checked on 2026-12-28.

## Results

The number of tests that passed on each broker, as the `kafka-compat` workflow of each repository reported it on
2026-12-28. Each library's suite includes the event-store conformance kit, so the counts differ from one repository to the next.

| Suite | Apache Kafka 4.4.0 | Redpanda v26.3.2 | Workflow |
|---|---|---|---|
| Kotlin, `snodra-messaging-kafka` | 48/48 (2 skipped by capability) | 48/48 (2 skipped by capability) | [kafka-compat](https://github.com/snodra/snodra-messaging/actions/workflows/kafka-compat.yml) |
| Rust, `snodra-messaging-kafka` | 54/54 | 54/54 | [kafka-compat](https://github.com/snodra/snodra-messaging-rs/actions/workflows/kafka-compat.yml) |
| Go, `snodra-messaging-go/kafka` | 59/59 | 59/59 | [kafka-compat](https://github.com/snodra/snodra-messaging-go/actions/workflows/kafka-compat.yml) |
| Python, `snodra-messaging-kafka` | 106/106 | 106/106 | [kafka-compat](https://github.com/snodra/snodra-messaging-python/actions/workflows/kafka-compat.yml) |
| TypeScript, `snodra-messaging-kafka` | 34/34 | 34/34 | [kafka-compat](https://github.com/snodra/snodra-messaging-ts/actions/workflows/kafka-compat.yml) |
| Conformance interop, `stores` profile (runner 0.10.1, level 4, Go, Python and TypeScript) | 46/46 | 46/46 | [kafka-compat](https://github.com/snodra/snodra-conformance/actions/workflows/kafka-compat.yml) |
| Event browser | 6/6 | 6/6 | [kafka-compat](https://github.com/snodra/snodra-event-browser/actions/workflows/kafka-compat.yml) |

Each count is that suite's own: test cases with a result, subtests included where the test runner reports them. The
interop count is its passed checks: three broker checks, then the driver's scenarios.

Every suite also checks the broker directly. It produces a record with a key and a header (the libraries and the event
browser with an idempotent `acks=all` producer) and reads it back. The five libraries and the interop profile then
commit an offset from outside a consumer group while the group has a member, and expect the broker to refuse the
commit. The event browser never commits offsets, so it skips that check.

## Known differences

None that affect the add-ons.

- Both brokers refuse an offset commit from outside the group while the group has a member, with `UNKNOWN_MEMBER_ID`.
  The add-ons treat that refusal as "subscribers active". A reset first checks the members with DescribeGroups, and
  the broker's refusal is the second line of defence.
- ListOffsets returns leader epoch 1 for a new topic on Redpanda and 0 on Apache Kafka. The add-ons commit without a
  leader epoch and never read it.

## What the add-on needs from a broker

To judge a service that is not tested here, check that it supports each of these:

- [ ] an idempotent producer with `acks=all`;
- [ ] record headers and timestamps;
- [ ] classic consumer groups with the `range` assignor (not the KIP-848 group protocol);
- [ ] manual offset commits, and `auto.offset.reset=earliest`;
- [ ] DescribeGroups with member details;
- [ ] ListOffsets for the earliest offset, the latest offset and an offset by timestamp;
- [ ] OffsetFetch;
- [ ] OffsetCommit from outside the group, refused while the group has members;
- [ ] topics that the operator creates (the add-ons never create a topic).

The add-ons do not use transactions, compression on send, DeleteRecords or compaction.

## Not tested

These services are not tested. Check the features above before you use one:

- Confluent Cloud
- Amazon MSK
- Aiven for Apache Kafka
- WarpStream
- AutoMQ
- the Kafka endpoint of Azure Event Hubs

## Running the tests against another broker

Two variables choose the broker the tests start:

| Variable | Default | Meaning |
|---|---|---|
| `SNODRA_KAFKA_TEST_FLAVOUR` | `apache` | `apache` or `redpanda`. Any other value fails the tests, naming the variable |
| `SNODRA_KAFKA_TEST_IMAGE` | the flavour's pinned image | Another image of the same flavour, for example a newer version or a mirror |

The tests need Docker. One command per repository, from its root:

```sh
# Kotlin (snodra-messaging)
SNODRA_KAFKA_TEST_FLAVOUR=redpanda ./gradlew :snodra-messaging-kafka:test

# Rust (snodra-messaging-rs)
SNODRA_KAFKA_TEST_FLAVOUR=redpanda cargo test -p snodra-messaging-kafka --tests -- --test-threads=1

# Go (snodra-messaging-go)
cd kafka && SNODRA_KAFKA_TEST_FLAVOUR=redpanda go test -race ./...

# Python (snodra-messaging-python)
SNODRA_KAFKA_TEST_FLAVOUR=redpanda uv run pytest -q packages/snodra-messaging-kafka/tests

# TypeScript (snodra-messaging-ts), after npm ci and npm run build
SNODRA_KAFKA_TEST_FLAVOUR=redpanda node --test --test-concurrency=1 packages/snodra-messaging-kafka/tests/*.test.mjs

# Conformance interop (snodra-conformance)
SNODRA_KAFKA_TEST_FLAVOUR=redpanda interop/run.sh --profile stores

# Event browser (snodra-event-browser)
SNODRA_KAFKA_TEST_FLAVOUR=redpanda cargo test --all-features --test e2e --test flavour -- --test-threads=1 --skip rabbitmq
```

In the Kotlin test-support module, `SnodraContainers.kafkaBroker()` starts the broker the two variables name, so a
service's own tests can run on either broker ([Kotlin testing](/docs/messaging/kotlin/testing/)).

## CI

Each repository's `kafka-compat` workflow runs its Kafka tests once per broker on every push to `main`, every Monday,
and when started by hand. A broker's leg fails when a test fails, when the broker does not start, when no test
ran, or when a test is skipped other than by a capability the add-on does not declare. Every run executes the tests:
none replays a cached result. The workflow never blocks a release: no other workflow depends on it.

## Read next

- The add-on's settings, guarantees and capabilities: [Kafka event store](/docs/add-ons/kafka-event-store/).
- The contract every event store passes: [Event-store add-ons](/docs/library-authors/event-store-add-ons/).
- The cross-library runs: [Conformance](/docs/library-authors/conformance/).
