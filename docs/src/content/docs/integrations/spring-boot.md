---
title: "Spring Boot"
---

`snodra-messaging` is a Spring Boot starter, not a framework beside Boot. It uses Boot's
auto-configuration, its `@ConfigurationProperties` binding, its transaction managers and its Actuator,
so a Snodra service is an ordinary Boot application with a few annotations.

## Add it

```kotlin
dependencies {
    implementation("com.damoreira.snodra:snodra-messaging:0.13.+")
    implementation("com.damoreira.snodra:snodra-messaging-kafka:0.13.+")
    implementation("com.damoreira.snodra:snodra-messaging-mongo:0.13.+")
    testImplementation("com.damoreira.snodra:snodra-messaging-test:0.13.+")
}
```

Spring Boot 4 and Kotlin 2.4 are the supported line. The starter brings the buses, the hub client,
the outbox, the event processors and the saga runtime; the add-ons bring the stores, and the test
module brings the in-memory harness.

## What auto-configuration does

- Finds `@CommandHandler`, `@QueryHandler` and `@EventHandler` methods in the application's packages.
- Opens the hub stream, registers every handled type and reconnects with backoff.
- Creates the outbox relay, the event processors, the dead-letter handling and the saga runtime.
- Binds `snodra.messaging.*`. A service is configured with the same shared `SNODRA_*` environment variables as every
  official library ([Configuration](/docs/library-authors/configuration/)), which set the Spring properties; Spring's
  relaxed binding also gives each property an environment alias in its `SNODRA_MESSAGING_*` form
  (`SNODRA_MESSAGING_HUB_ADDRESS` for `snodra.messaging.hub.address`; dashes are removed, and a mixed-case map key has
  no environment form — see [Kotlin configuration](/docs/messaging/kotlin/configuration/#configuration)).
- Masks tokens and secrets in Actuator's `configprops` and `env`.

A handler is a Spring bean. `@Transactional` handlers are plain (non-suspend) functions so the
transaction is bound to the thread; suspend handlers work outside a surrounding transaction. See
[Kotlin configuration](/docs/messaging/kotlin/configuration/) for the transaction rules.

## The handler surface

```kotlin
@Component
class Orders(private val events: EventBus) {
    @CommandHandler
    fun handle(command: PlaceOrder): PlaceOrderResult { /* ... */ }

    @QueryHandler
    fun handle(query: GetOrder): OrderView { /* ... */ }

    @EventHandler
    fun on(event: OrderPlaced) { /* ... */ }
}
```

`@RequiresAuthentication` on a handler evaluates a Spring Security expression against the forwarded
identity, verified with the service's JWKS (a guarded handler without a `JwtDecoder` fails the startup);
the roles in the token's `snodra.messaging.security.roles-claim` (default `roles`) become `ROLE_<role>`. That is the same identity a REST endpoint sees, which is
what makes a Boot service a natural edge.

## Actuator and observability

The service's Actuator endpoints keep working. Metrics go through Micrometer; set the OTLP endpoint
as you would for any Boot service. The Snodra instruments use the `snodra_*` names, so dashboards can
mix service and hub series.

## Read next

- [Kotlin quick start](/docs/messaging/kotlin/quickstart/) and [API](/docs/messaging/kotlin/api/).
- [Kotlin configuration](/docs/messaging/kotlin/configuration/), including security and retries.
- [OAuth2 provider](/docs/integrations/oauth2/) for the identity provider side.
- [Monitoring](/docs/operations/monitoring/) for the metrics to expect.
