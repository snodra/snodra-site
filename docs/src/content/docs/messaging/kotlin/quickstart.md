---
title: "Kotlin quick start"
---

### Dependency

```kotlin
// settings.gradle.kts / build.gradle.kts
repositories {
    mavenCentral()
}

dependencies {
    implementation("com.damoreira.snodra:snodra-messaging:0.13.+")
    implementation("com.damoreira.snodra:snodra-messaging-kafka:0.13.+")   // or -rabbitmq
    implementation("com.damoreira.snodra:snodra-messaging-mongo:0.13.+")   // or -jdbc
    // a service's *-api module depends on the api artifact only:
    // api("com.damoreira.snodra:snodra-messaging-api:0.13.+")
    testImplementation("com.damoreira.snodra:snodra-messaging-test:0.13.+")
}
```

The hub is **Snodra Server 0.8.0 or later**, whose `hub.proto` the library speaks (a 0.7 hub reports a dead-letter
retry the library answers `Skipped` as a failure). The library declares the contract of every handled type and consumed event to the
server's [schema catalogue](/docs/server/catalog/), which is on by default, so `SNODRA_SERVER_CATALOG=off` is not needed. A `@MessageType`
gets `version = 1` unless you say otherwise (`@MessageType("orders.PlaceOrder", version = 2)`); see [Contracts](/docs/messaging/kotlin/api/#contracts).

Every artifact is on Maven Central. The store add-ons are only needed when the service handles
events, runs sagas or publishes through the outbox; see [Add-ons](/docs/add-ons/).

Kotlin version note: a project that applies `io.spring.dependency-management` must set the Kotlin version
in its build script, otherwise the Boot BOM pins the Kotlin compiler classpath to 2.3.x and `compileKotlin` fails with a
`getPluginClasspaths()` NullPointerException.

```kotlin
extra["kotlin.version"] = "2.4.21"   // the Kotlin version in your version catalog
```

### Handlers

```kotlin
@Component
class WorkoutHandlers(private val repo: WorkoutRepository, private val events: EventBus) {

    // @Transactional handlers are plain (non-suspend) functions: see "Transactions" below.
    @CommandHandler
    @Transactional
    fun handle(cmd: LogWorkout, ctx: MessageContext): LogWorkoutResult {
        val workout = repo.save(Workout.from(cmd, ownerId = ctx.userId))
        events.publishBlocking(WorkoutLogged(workout.id, workout.ownerId, workout.loggedAt), key = workout.id)
        return LogWorkoutResult(workout.id)
    }

    @QueryHandler
    suspend fun handle(q: GetWorkout): GetWorkoutResult =
        repo.findById(q.workoutId)?.toResult() ?: throw NotFoundException(q.workoutId)

    @EventHandler
    suspend fun on(e: FileDeleted) {
        repo.detachFile(e.fileId)
    }
}
```

`Workout`, `WorkoutRepository` and `NotFoundException` are illustrative service types, not library classes.

Messages are plain data classes implementing the marker interfaces from the api module:

```kotlin
@MessageType("workouts.LogWorkout")
data class LogWorkout(val name: String) : Command<LogWorkoutResult>
```

### Sending

```kotlin
val logged = commandBus.send(LogWorkout("legs"))                 // suspend
val loggedNow = commandBus.sendBlocking(LogWorkout("legs"))      // blocking, for MVC controllers
val workout = queryBus.send(GetWorkout(id))
eventBus.publish(WorkoutLogged(id, owner, at), key = id)         // inside the caller's message-store transaction

// Per call: priority, timeout (the total budget with retry), routing key, retry policy.
val urgent = commandBus.send(
    LogWorkout("legs"),
    SendOptions(priority = 10, timeout = Duration.ofSeconds(2), routingKey = id, retry = RetryPolicy(maxAttempts = 3)),
)
val quick = queryBus.sendBlocking(GetWorkout(id), SendOptions(retry = RetryPolicy.NONE)) // no retry for this call
```

## Next

- [Configuration](/docs/messaging/kotlin/configuration/) and the four [hub authentication modes](/docs/server/configuration/).
- [API](/docs/messaging/kotlin/api/) for query modes, sagas and processors.
