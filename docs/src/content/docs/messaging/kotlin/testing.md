---
title: "Testing"
---

## Test helpers (`snodra-messaging-test`)

- `InMemoryBuses(typePrefix, userId)`: implements `EventBus`, `CommandBus` and `QueryBus` in memory for unit tests without
  Docker. Messages still pass through the JSON codec. `register(handlerBean)` adds handlers; `published` lists events.
  A scatter-gather returns one part from the registered handler (service and instance `in-memory`); a streaming query
  collects the registered streaming handler's flow (honouring `maxResults`). A subscription query (`subscribe`) answers
  its initial result from the registered handler and takes its updates from `buses.emitter`, a local `QueryUpdateEmitter`
  (`emit`, `complete`, `completeExceptionally`, filtered like the real one; `buses.openSubscriptions` counts the open
  ones): no credits, and an emit is delivered at once, not after the commit of a surrounding transaction. `maxResults`,
  `cancel()` and `take(n)` end it as against a hub.
- `SnodraContainers.hubMtls(directory, services, serverCertificate, serverKey, clientCa, clientAuth = "required")`: the hub image
  (`SNODRA_SERVER_IMAGE`, default `snodra-server:dev`) in mode `enforce` with `[[service]]` tables and a client CA. Issue the hub's own
  pair from the client CA with both usages, so the image's health check (which presents it under `required`) passes. Generate the CA
  and the certificates at test time; the starter's own tests use BouncyCastle in test scope for that (the JDK's `keytool` cannot give a
  URI SAN and a seconds-long validity at once).
- `InProcessHub`: in-JVM stand-in for the hub (`start()`, `channel()`, `dropInstance(...)` (also with a `Status`), `lastRequestHeaders()`,
  `lastRequest()`, `registrationsFrom(...)`, `lastRegisterFrom(...)`, `acksSentTo(...)`, `echoHeartbeats = false` to
  simulate a hub that stopped answering), for hub-client tests without a container. It answers every
  `Register` with a `RegisterAck` (`heartbeatInterval`, `heartbeatTimeout`, `replyTimeout` as default, `maxTimeout`,
  `typeTimeouts`); `emitTimeouts = false` emulates a hub that loses requests. Flow control as the real hub: a first
  `Register` without permits is `INVALID_ARGUMENT`, permits, a per-instance queue by priority (`queueCapacity`, full:
  `RESOURCE_EXHAUSTED`), `permitsGrantedBy(...)`, `permitMessagesFrom(...)`, `permitsAvailable(...)`, `queuedFor(...)`,
  `forwardedOrder()`; permits never exceed the session's cap (`initial_permits`, raised by `Permits.grant`). Multi-hub: `lastStatusFrom(...)` (with the processors), `statusMessagesFrom(...)`,
  `requestsFrom(...)`, `sessionsOf(...)`,
  and `pauseReading = true` stops reading every stream. Like the real hub it keeps one session per instance id: a new
  stream registering an id replaces the older one (`sessionsReplacedOf(...)`, `streamsOpenedBy(...)`;
  `replaceSessions = false` keeps both), and `ackDelay` delays each `RegisterAck` as network latency would. Query modes:
  shared query types, scatter-gather with parts, end, `max_results`, the deadline and a `Cancel` to every forwarded
  target of a gather that ends early, as the real hub; an unknown request mode is `INVALID_REQUEST`, and `inject(instanceId,
  message)` writes any server message to an instance's stream. Streaming queries: one target, credits
  (`uint32`) and `Flow`, parts and ends relayed, `max_results`, the idle timeout (paused while the credit is 0),
  `maxStreamDuration`, cancels both ways and the gates as the real hub (a unary `Reply` to the target is ignored),
  `dropParts` drops relayed parts by `seq` (the real hub's full-buffer drop), and `openStreams()`,
  `creditOf(requestId)`, `flowsFrom(instanceId)` and `cancelsFrom(instanceId)` observe it. Subscription queries:
  every live instance of the type is a target as they are at the open, the initial request goes out as `<id>#0` through a
  permit and the queue, updates are renumbered behind the initial part under the sender's credit and the buffer
  (`subscriptionBuffer`, 256: one more ends it), `max_results` counts updates, cancels fan out both ways, a target leaving is
  silent unless it was the last (`HANDLER_DISCONNECTED`), `maxSubscriptionsPerInstance` (1024) refuses with
  `RESOURCE_EXHAUSTED`, `maxSubscriptionDuration` (off) ends with `CANCELLED`, and the gates are the real hub's,
  `Register.subscription_query_types` included (the subset check, registrants agreeing, and `INVALID_REQUEST` for a
  point query, stream or gather of a subscription type and for a subscription of an undeclared type);
  `openSubscriptions()`, `subscriptionTargetsOf(instanceId)`,
  `subscriptionCreditOf(requestId)` and `bufferedUpdatesOf(requestId)` observe it. Processor control:
  `control(instanceId, request)` sends a `ControlRequest` to the instance's session and awaits its `ControlReply` from that
  session, `controlRepliesFrom(instanceId)` lists every reply.
- Against a real hub, use server **0.8.0 or later** with its catalogue **on** (the default): the library declares its contracts, so a test
  of your service needs nothing switched off. A test that sends a raw `Register` with type names it makes up must declare a contract for
  each of them (`HubConnection.register(..., contracts = ...)`), as a catalogue-on hub requires; the in-process hub below judges them the same way.
- `InProcessHub.catalog` (default `true`, as the real hub's catalogue): the hub judges and keeps contracts like the real one. Every
  type of `command_types`, `query_types` and `shared_query_types` needs exactly one `MessageContract` whose kind, `shared` and
  `subscription` flags agree with the lists, an event contract needs a type and names it once, a schema is a JSON object of at most
  64 KiB and 100 levels (all `INVALID_ARGUMENT`), and a contract live with a different schema is `FAILED_PRECONDITION` (compared
  canonically: keys sorted, no whitespace); the contracts of a session go with it. `contracts()` and `eventContracts()` list what is
  live (canonical schemas, the services and instances serving each), and `lastRegisterFrom(id)` shows the `contractsList` and
  `eventContractsList` a client sent. A test that sends raw `Register`s without contracts sets `catalog = false` (contracts are then
  ignored, as on a hub with `SNODRA_SERVER_CATALOG=off`).
- `InProcessHub.auth`: `HubAuth.enforce(tokens)`, `HubAuth.permissive(tokens)` or `HubAuth.OFF` (default), with `tokens` a
  map from the plain test token to `AclEntry(service, handle, send)` (patterns: exact, `prefix.*`, `*`), answers like the real
  hub: in `enforce` the first `Register` is closed with `UNAUTHENTICATED` (no credentials, an empty token, a `jwt` on a hub
  without `services`, an unknown token) or `PERMISSION_DENIED` (another service name, a command, query or shared query outside `handle`), a later `Register`
  adding a forbidden type likewise, and a request outside `send` gets an immediate `Error{PERMISSION_DENIED}` in every
  request mode (`UNAUTHENTICATED` if the token left `auth` meanwhile). `prefix.*` needs something after the dot (it does not
  match `prefix.` itself). `auth` may be replaced at runtime and, like the real hub on an ACL reload, replacing it in `enforce`
  closes the live sessions the new ACL no longer allows (`UNAUTHENTICATED` for a token that left, `PERMISSION_DENIED` for a
  service name or handled type it no longer grants; their in-flight requests fail as on any disconnect); set
  `closeSessionsOnAuthChange = false` to keep them and test the per-request refusal instead. Like the real hub (unless `auth` is `OFF`), a `Register` naming the instance id of a live session of another service is closed with `PERMISSION_DENIED` (`instance id … belongs to another service`) and the owner is left alone. `permissive` allows and records. `authViolations()` lists every violation (code, message, enforced, a monotonic timestamp, so tests can assert
  the spacing of reconnects) and `tokensSeenFrom(instanceId)` the token of every `Register` received, refused ones included.
- `InProcessHub` and JWT credentials: `HubAuth.enforce(tokens, services)` / `permissive(tokens, services)` take the `[[service]]`
  tables as `AclEntry(service, handle, send)`. A `jwt` credential whose `azp` is the registering service and that has such an
  entry is accepted with its rights; another `azp` or a service without an entry is `PERMISSION_DENIED`, a token that is not three
  segments with an `azp` is `UNAUTHENTICATED`, and without `services` the hub answers "jwt credentials are not configured". The
  signature and `exp` are **not** checked (use the real hub image for that). `jwtsSeenFrom(instanceId)` lists the JWTs of the
  `Register`s and `credentialsSeenFrom(instanceId)` the `jwt` or `token` of every `ClientMessage.credentials`, and a refresh is judged
  like a `Register`'s against the session's own service. `SnodraContainers.hubJwt(...)` starts the hub image under test with JWT
  authentication (issuer, JWKS URI, `[[service]]` ACL file, leeway 0 s, expiry grace 2 s).
- `TestCertificates.generate(dir, names)`: a throwaway self-signed certificate made at test time with the JDK's `keytool`
  (PEM certificate, also the CA a client trusts, and PKCS#8 key; valid for `localhost` and `127.0.0.1` by default).
- `SnodraContainers`: unstarted Testcontainers definitions. `kafka()` (`apache/kafka:4.4.0`), `kafkaBroker()` (since
  0.15.0: Apache Kafka or Redpanda, as `SNODRA_KAFKA_TEST_FLAVOUR` and `SNODRA_KAFKA_TEST_IMAGE` say; see
  [Kafka-compatible brokers](/docs/add-ons/kafka-compatible-brokers/)), `mongo()` (single-node replica set, needed for
  transactions), `hub()` from the hub image under test, `snodra-server:dev` or the one named by `SNODRA_SERVER_IMAGE`, with ports 7000 and 7001
  (every hub test runs on it: the hub and this library ship together), `hub(env)` for it with extra `SNODRA_SERVER_*`
  settings, `hubAcl(dir, acl, authMode, tls, env)` for it with access control and TLS (it writes the ACL file, with the
  SHA-256 of each token, into `dir` and copies it and the `TestCertificates` into the container, with
  `SNODRA_SERVER_AUTH_MODE`, `SNODRA_SERVER_ACL_FILE`, `SNODRA_SERVER_TLS_CERT` and `SNODRA_SERVER_TLS_KEY` set), `hubJwt(...)` and
  `hubMtls(...)` (below), and `hubImageAvailable()`.
- `SnodraTestKafka(bootstrap, typePrefix, topic).awaitEvent<T>()`: reads an event back from the topic.
- `SagaTestFixture(SagaClass::class, beans…)`: drives one saga with events and time, in memory; see [Testing a saga](/docs/messaging/kotlin/api/#testing-a-saga).

```kotlin
val buses = InMemoryBuses(typePrefix = "workouts")
buses.register(WorkoutHandlers(repo, buses))   // the handler publishes events through the same in-memory bus
val result = buses.sendBlocking(LogWorkout("legs"))
```

The end-to-end test (`TwoServicesEndToEndTest`) starts Kafka, MongoDB, the real hub and two Spring Boot services. It is
skipped when `snodra-server:dev` (or the image named by `SNODRA_SERVER_IMAGE`) is not present in the local Docker daemon. Take the released image (0.8.0 or later) and tag it:

```bash
docker pull snodra/snodra-server:0.13.1
docker tag snodra/snodra-server:0.13.1 snodra-server:dev
```

or build it from the snodra-server repo with `docker build -t snodra-server:dev .`.

## The conformance runner

The language-neutral [conformance runner](/docs/tools/conformance-runner/) checks how a library talks to the hub, from
registration to the schema catalogue, in 40 checks. The library ships its
service for it, `examples/conformance-service`, written on the public API only, and `ConformanceLevel1Test` runs all
of them against it (runner v0.10.0) on one real hub and the runner's scripted hubs, then the
two-hub part of `L1-HUBS` on two real hubs. It needs Docker, the hub image and the runner binary, and is skipped without
the binary:

```bash
export SNODRA_SERVER_IMAGE=snodra/snodra-server:0.13.1
export SNODRA_CONFORMANCE_BIN=/path/to/snodra-conformance   # from the snodra/snodra-conformance v0.10.0 release
./gradlew :examples:conformance-service:test
```

The hubs run with the schema catalogue on, the hub's default: the service under test declares a contract for every type
it serves, `conformance.Versioned` at payload version 2 and response version 3 among them (`@MessageType(version = 2)` on
the request and `@MessageType(version = 3)` on its reply type, the message type `conformance.VersionedAnswer`), and
`L1-CATALOGUE` checks the real hub's catalogue. Services in different languages can serve one type on one hub only with
the same schema, so the service declares the runner's shared schema files (`contract/overrides/` of snodra-conformance) as
[schema overrides](/docs/library-authors/contracts/): they sit byte for byte under `src/main/resources/snodra/schemas/`,
and `ConformanceContractsTest` checks that every contract the service declares is an override equal to its file (with
`SNODRA_CONFORMANCE_DIR` set to a snodra-conformance checkout it also compares the copies with that checkout's files). The
test fails when any check does not pass. CI downloads the pinned runner release, checks it against the sha256 in
`scripts/conformance-runner.sha256`, runs the test and fails if it was skipped.
