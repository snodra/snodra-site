---
title: "Messages: names, payloads and headers"
---

This page is for anyone writing a Snodra library, or a service in a language without one: it describes what a
message is on the wire, whatever carries it (a hub `Request`, or an event in an event store). After reading it you can
name message types, encode payloads that every other library reads, set and propagate the headers (correlation id,
trace context, the acting user), and report a handler's failure so the caller can act on it. The stream that carries
commands and queries is in [protocol.md](/docs/library-authors/protocol/).

There are three kinds of messages. An **event** states that something happened; it is published through the message
store's outbox to the event store, and any number of services may handle it, later. A **command** asks exactly one
service to do something and returns a response; a **query** asks for data. Commands and queries go through the hub
([protocol.md](/docs/library-authors/protocol/)); a query may also be answered as a stream, a gather or a subscription
([protocol.md, Query modes](/docs/library-authors/protocol/#query-modes)).

## Type names

Every message has a type name, the one thing the hub routes on and an event consumer dispatches on.

| Rule | Example |
|---|---|
| A type name is `<service prefix>.<Name>` | `orders.PlaceOrder` |
| Events are past tense | `orders.OrderPlaced`, `orders.OrderCancelled` |
| Commands are imperative | `orders.PlaceOrder`, `orders.CancelOrder` |
| Queries start with Get, Find or List | `orders.GetOrder`, `orders.FindOrderById`, `orders.ListOrders` |
| A response class is named `<CommandOrQuery>Result` (it has no type name of its own on the wire) | GetOrderResult |

- **Names are explicit and stable.** The official libraries let a message declare its wire name (Kotlin
  `@MessageType`, Rust `message_type!`, Go a `MessageType()` method, Python a `@snodra.message_type` decorator), so that a class can be renamed without changing the contract. Senders and
  handlers in any language agree on the text, nothing else.
- **A type has one kind while it is owned.** A type registered as a command cannot be registered as a query by another
  instance (`ALREADY_EXISTS`). A streaming query is a query type to the hub (the mode is the sender's choice). A
  subscription query is a query type its service also declares in `Register.subscription_query_types`, and the hub
  serves it in `RequestMode.SUBSCRIPTION` only ([protocol.md, Subscription types](/docs/library-authors/protocol/#subscription-types)).
- **Reserved namespace.** `snodra.events.*` belongs to the event browser
  ([event-store-add-ons.md, The event browser's queries](/docs/library-authors/event-store-add-ons/#the-event-browsers-queries)): with the
  hub's access control on, only a credential with the `event-browser` right may register those types.

## Payloads

Payloads are UTF-8 JSON documents, in `Request.payload`, `Reply.payload`, `ReplyPart.payload` and the event store's
record value. The hub never reads them. For every library to read every other's:

- field names in `camelCase`;
- timestamps as ISO 8601 strings in UTC (`2026-10-28T14:03:22Z`);
- ids as strings (UUID or ULID);
- unknown fields ignored on read, so adding an optional field is backward compatible;
- never rename or remove a field without introducing a new message type;
- a command without a result answers `{}`.

**An event's payload is a JSON object** whose integers fit in a signed 64-bit integer: the message store's outbox
refuses anything else (not JSON, an array, a bare value, a larger integer), and also a depth over 100 (counted as
MySQL's `JSON_DEPTH`: `{"a":1}` is 2), a number no double holds, a lone surrogate escape, a leading byte order mark and
bytes that are not UTF-8; so does every store add-on
([message-store-add-ons.md](/docs/library-authors/message-store-add-ons/#the-rule)). Payloads cross the libraries' store and event-store
interfaces as JSON bytes, never as a database's own document format.

The owning service publishes the shape of each type: the `*-api` module of a Kotlin service, the documented contract
of a Rust one.

### Decoding a field

A library's default codec decodes every payload by one table, so a payload one library refuses no other accepts.
**Nothing is coerced**: an integer field takes only a JSON number whose value is a whole number (a fraction or an
exponent is fine when it does not change that, `1.0` and `1e2` are whole), a string field only a JSON string, a
boolean field only `true` or `false`. A string is never read as a number, a number never as a string. Anything the
table refuses is a **decoding failure**: a request answered `ErrorCode.INVALID_REQUEST`
([protocol.md, Handling a request](/docs/library-authors/protocol/#handling-a-request)), an event record that takes the
consumer's invalid-record path ([writing-a-library.md, Level 2](/docs/library-authors/writing-a-library/#level-2-events)).
Never a truncated value.

| Field | JSON value | Outcome |
|---|---|---|
| integer (64-bit) | `1` | 1 |
| integer | `1.0` | 1 |
| integer | `1e2` | 100 |
| integer | `1.20e1` | 12 |
| integer | `1.5` | decoding failure (never truncated to 1) |
| integer | `1.5e0` | decoding failure |
| integer | `"3"` | decoding failure (never coerced to 3) |
| integer | `true` | decoding failure |
| integer, required | `null` | decoding failure |
| integer, optional | `null` | absent (the field's empty value) |
| integer (64-bit) | `9223372036854775808` (above 2^63−1) | decoding failure |
| integer (64-bit) | `-9223372036854775809` (below −2^63) | decoding failure |
| integer (64-bit) | `1e20` (whole, but above 2^63−1) | decoding failure |
| integer (64-bit) | `9007199254740993.0` (a whole float beyond 2^53−1) | 9007199254740993 (exact, never rounded; TypeScript reads this in a field declared `t.int64()`, and refuses it in a field declared `t.integer()`) |
| integer (32-bit, where the language has one) | `2147483648` (above 2^31−1) | decoding failure |
| integer, required | the field is missing | decoding failure |
| integer, optional | the field is missing | absent (the field's empty value or declared default) |
| string | `3` | decoding failure (never coerced to `"3"`) |
| string | `"3"` | `"3"` |
| any | a field the type does not declare | ignored |
| the whole payload | `null` | decoding failure |

An encoder writes an integer without a fraction or an exponent (`100`, never `1e2` or `100.0`).

The other field types, by the same rule. *Written* is what every library's encoder writes, the Kotlin library's default
Jackson output; *read* is what every decoder accepts, Kotlin's acceptance except where JSON or the type's schema
([contracts.md, The generated schema](/docs/library-authors/contracts/#the-generated-schema)) forbids it. The cells
marked **Kotlin changes** are where the Kotlin library's default codec accepts or writes something else today and
moves to the rule.

| Field | Written | Read |
|---|---|---|
| timestamp ([contracts.md, Timestamps](/docs/library-authors/contracts/#timestamps-and-other-time-types)) | RFC 3339 in UTC with `Z`, the fraction in groups of three digits: none for a whole second, else 3, 6 or 9 digits (`2026-10-28T14:03:22Z`, `2026-10-28T14:03:22.120Z`, `2026-10-28T14:03:22.000001Z`), as Kotlin writes a `java.time.Instant` | a string with `Z` or a numeric offset (`+02:00`), with 0 to 9 fraction digits; more than 9 digits is a decoding failure |
| timestamp | — | a date-time without a zone or offset (`2026-10-28T14:03:22`): decoding failure, never read as UTC or local time |
| timestamp | — | a space in place of the `T` (`2026-10-28 14:03:22Z`): decoding failure |
| timestamp | — | a comma before the fraction (`2026-10-28T14:03:22,120Z`): decoding failure |
| timestamp | — | a JSON number (epoch seconds or milliseconds): decoding failure (**Kotlin changes**: Jackson reads a number as epoch seconds) |
| enum | the constant's name, as the codec writes it (`"RED"`; a constant given another wire name writes that) | that string exactly, letter case included; another string is a decoding failure |
| enum | — | a JSON number (the constant's index): decoding failure (**Kotlin changes**: Jackson reads `0` as the first constant) |
| set | a JSON array in the set's own iteration order, without repeats; the order carries no meaning, and a reader never relies on it | an array in any order |
| set | — | an array with a repeated item: decoding failure, as the schema's `uniqueItems` says (**Kotlin changes**: Jackson drops the repeat) |
| floating-point number | the JSON number (`1.5`) | a JSON number, an integer one included |
| floating-point number | NaN, Infinity or -Infinity: an **encoding failure**, nothing is sent (**Kotlin changes**: Jackson writes the strings `"NaN"`, `"Infinity"`) | the bare tokens NaN and Infinity (`{"x":NaN}`): decoding failure (not JSON); the strings `"NaN"`, `"Infinity"`, `"-Infinity"`: decoding failure, a string is never a number (**Kotlin changes**: Jackson reads them) |
| bytes | a string in standard base64 with padding (`"AQIDBA=="`) | standard base64 with padding; without its padding, the URL-safe alphabet or white space in it: decoding failure |
| bytes | — | a JSON array of numbers: decoding failure, the schema is a base64 string (**Kotlin changes**: Jackson reads the array) |
| optional field without a value | `null`, the field written (`"opt":null`), unless the type asks its codec to leave such fields out | `null` and a missing field alike: absent |

**Fields without a per-field `required` marker.** A language that does not mark each field required maps the
rows by its field declarations. In Go, a pointer, `omitempty` or `omitzero` field is optional and any other field is
required, as the generated schema says; a slice or map field's `null` reads as empty. In TypeScript, a field is
required unless it is wrapped: `t.optional(X)` is the leave-out shape of the optional rows (absent or `null` reads as
absent, and a field without a value is left out when written), while `t.nullable(X)` is a nullable optional field (it
may be absent, and absent or `null` is written as `null`; `t.optional(t.nullable(X))` leaves an absent field out and
writes a present `null`). A required field given `null` is refused unless it is nullable.

**64-bit integers in TypeScript.** A JavaScript `number` holds integers exactly only up to 2^53−1. The TypeScript library
reads and writes the full signed 64-bit range of a field declared 64-bit (an opt-in field type held as a `bigint`), with
the same bytes on the wire as every other library; a field declared with `t.integer()` (a plain JavaScript number)
refuses an integer beyond ±(2^53−1) as a decoding failure rather than rounding it. This is a language-specific
difference, not a different behaviour on the wire, and is listed on the [differences page](/docs/messaging/differences/).

## Request headers

`Request.headers` is a map of strings, forwarded by the hub unchanged. hub.proto names the known keys:

| Header | Content |
|---|---|
| `authorization` | `Bearer <JWT>` of the acting user ([Forwarded identity](#forwarded-identity)); absent when there is none |
| `correlationId` | ties together everything one action caused ([Correlation id](#correlation-id)) |
| `traceparent`, `tracestate` | W3C trace context ([Trace context](#trace-context)) |
| `snodra-schema-version`, `snodra-response-schema-version` | the payload and response contract versions of the request: a positive integer, absent reads as 1. A hub with its schema catalogue on routes by them and passes them to the handler unchanged; the hub's rules are in [the hub protocol, Message contracts](/docs/library-authors/protocol/#message-contracts), the library's in [Message contracts for library authors](/docs/library-authors/contracts/) |

- These headers are the library's own: a library must refuse a call that sets one of them through its generic header
  option, before anything is sent (`L1-PROPAGATION`). The reserved names are `authorization`, `traceparent`,
  `tracestate`, `correlationId` and `correlation-id`, compared ignoring letter case (`AUTHORIZATION` and
  `CORRELATIONID` are refused too); the official libraries refuse exactly these. A caller may add any other header,
  and the handler sees it.
- With message contracts, the two schema-version names are reserved too, in any letter case, and every request carries
  both ([Message contracts for library authors, Request headers](/docs/library-authors/contracts/#request-headers)).
- A saga's commands carry `idempotency-key` (`<sagaId>:<seq>`) and `saga-id`, and no `authorization`; an idempotent
  adapter uses `idempotency-key` to act once (`L4-SAGA-DISPATCH`).

## Event headers

Every event carries seven headers, as the event store's native metadata (record headers, message properties: the
event-store add-on decides how). A library must set them all on every
event it publishes (`L2-HEADERS`):

| Header | Content |
|---|---|
| `type` | the event's type name |
| `id` | the event id (a UUID): the key of every duplicate check |
| `correlationId` | the correlation id of the message being handled when the event was published; a new UUID when there is none |
| `timestamp` | when the event was created (not when it was sent), RFC 3339 in UTC, always with milliseconds, a whole second too (`2026-10-28T14:03:22.000Z`) |
| `source` | the publishing service's name (not the event store's source) |
| `userId` | the acting user's id; empty when there is none (a system event) |
| `traceparent` | the W3C trace context of the work that published it |

- An event also carries `snodra-schema-version` once its library declares message contracts, and a consumer skips a
  record of another version ([Message contracts for library authors, Event versions](/docs/library-authors/contracts/#event-versions)).
- **Only `userId` crosses into events, never the token**: events outlive tokens and are read later, by many services.
- The event key (the order key) is not a header: it is the event store's key, typically the aggregate id. Events with
  the same key reach a processor in the order the event store received them; that is the publish order of one
  instance while one relay sends its outbox
  ([message-store-add-ons.md](/docs/library-authors/message-store-add-ons/#the-rule)).
- A header is UTF-8 text with one value per name. A record that carries anything else (a library never publishes one)
  is not preserved byte for byte.
- An event parked in the event store's dead-letter destination (dead-letter mode `event-store`) keeps its key, payload
  and headers and gains six headers saying why and where it came from: `snodra-dlt-processor`, `snodra-dlt-reason`,
  `snodra-dlt-error`, `snodra-dlt-original-topic` (the source), `snodra-dlt-original-partition` (the segment) and
  `snodra-dlt-original-offset` (the position). The library's core writes them, so the
  names are the same on every event store (`topic`, `partition` and `offset` in them are older names of the source, the
  segment and the position); a record's own header of one of these names is replaced. The letter's event id is the
  record's `id` header, or `<source>-<segment>-<position>` for a record without one (or with a blank one), in both
  libraries.

## Correlation id

A correlation id ties together a user's action and everything it caused, across services and over time. A library must
carry it on (`L1-PROPAGATION`):

- a request or an event sent while a request or an event is being handled carries that message's `correlationId`;
  when the message being handled carries none, its own id stands in: `Request.id` for a request, the event id (header
  `id`) for an event;
- **a present but empty `correlationId` is no correlation id**, wherever it is read: a handled request's or event's
  header, the library's own correlation context, a stored record. It is never carried on as an empty text; the rule
  above applies as if the header were absent;
- one sent outside any handling gets a new UUID;
- a saga's commands carry the correlation id of the message that caused them, a deadline's work the one of the message
  that scheduled it; a deadline with an empty correlation id is stored and read as one without, on every store, and its
  own id stands in.

## Trace context

`traceparent` and `tracestate` are W3C trace context, so a handler's span is a child of its sender's. The hub parents
its own `hub.route` span on the request's `traceparent` and forwards the request with the original value.

The contract is a floor: a request or an event sent while a message is handled must carry a W3C `traceparent` of that
message's trace, either the incoming one or one of a child span of it (`L1-PROPAGATION`). Only a valid one is
forwarded: version `00`, lower-case hex (`00-<32 hex>-<16 hex>-<2 hex>`), neither the trace id nor the parent id all
zeros; an invalid one is dropped, never passed on, and the message is sent without one. A saga's commands and events
carry the `traceparent` of the event that caused them. A deadline keeps no headers, so the work a deadline handler sends
carries no `traceparent`. Sending `tracestate` is optional.

**Telemetry.** Every official library records the same thing when its telemetry is on (Kotlin through Micrometer and
Micrometer Tracing, the others through their OpenTelemetry package), and a new library does too:

- the instrumentation scope (the tracer's and the meter's name) is `snodra`, where the tracer has an instrumentation
  scope: in Kotlin that is OpenTelemetry (an `io.opentelemetry.api.OpenTelemetry` bean with Micrometer's OpenTelemetry bridge), and a Micrometer
  tracer without scopes (Brave, for one) produces the span unscoped;
- **one server span per handled request**, named after the message type (`orders.PlaceOrder`), a child of the
  request's valid `traceparent` (a root span when it has none); the requests and events the handler sends carry that
  span's context as their `traceparent`;
- the instruments and their attributes are the shared list of
  [Monitoring, What the libraries export](/docs/operations/monitoring/#what-the-libraries-export), with these series
  rules: a gauge a library knows from the start (the saga types' `snodra.sagas.active`, `snodra.saga.dispatch.pending`)
  exists at 0 from the start, before its first sample; the `handler` attribute of `snodra.external.calls` is the
  handler's name as the library names it (Kotlin `<class>.<function>`), never the message type.

With its telemetry off, a library still forwards the valid `traceparent` of the message being handled, unchanged.

## Forwarded identity

The acting user's JWT travels in the
`authorization` header (`Bearer <token>`) of every hub request; the hub does not read it.

- **Sender:** a request sent while a request is being handled carries that request's `authorization` header on, so a
  downstream service acts for the same user (`L1-PROPAGATION`). A request without a user (a scheduler, an event-driven
  follow-up, a saga's command) carries none.
- **Handler:** a token is the caller's identity only once it is verified against the issuer's JWKS, exactly as the
  service validates a REST call (signature, expiry, issuer):
    - **A guard needs a JWKS.** A handler that requires an authenticated caller (any caller, a role, a given caller)
      cannot be registered in a service without a JWKS: that is a startup error naming the handler (a library's own
      test: the runner sees no startup).
    - **Without a JWKS no token is an identity.** Its claims are never read into a caller: the caller is anonymous, and
      the token is only carried on by the requests the handler sends.
    - **Every request's token is checked first**, before the handler is looked up: for every handler, guarded or not,
      and for a type the instance does not serve. A token that fails is `ErrorCode.UNAUTHENTICATED`, never
      `ErrorCode.NO_HANDLER`. With a JWKS a token fails when it does not verify, also when the JWKS endpoint is down
      (`ErrorCode.UNAUTHENTICATED` for the caller, never an internal error). With or without a JWKS, a request fails
      when its `authorization` header is not `Bearer <token>` ("malformed authorization header"; the scheme is matched
      in any letter case, and a blank header is no token), and when the token is not a signed compact JWS. With a JWKS
      the message is the verifier's; without one the texts are: five segments, an encrypted token ("unsupported
      token"); not three segments, a header or claims segment that is not base64url of a JSON object, or an `alg` that
      is not a string ("unreadable token"); `alg` `none` or an empty signature ("unsigned token").
    - **An anonymous caller is refused before the payload is decoded**, so it cannot probe payload shapes
      (`L1-IDENTITY`): no identity, for a handler that requires one, is `ErrorCode.UNAUTHENTICATED`. The handler's
      rule (a role, a given caller) is applied once the payload is decoded, since a rule may read the message: an
      authenticated caller it refuses is `ErrorCode.PERMISSION_DENIED`, and a payload that does not decode is
      `ErrorCode.INVALID_REQUEST` for any authenticated caller, also one with the wrong role. A rule grants only when
      it yields a real boolean true; anything else it yields, and a rule that fails, refuses.
- **A request answered in-process** ([protocol.md, Requests a service answers itself](/docs/library-authors/protocol/#requests-a-service-answers-itself))
  shows its handler the caller the hub path would carry (the token the library would forward, for example that of the
  request being handled), else an anonymous caller.
- The **service's** own credential (a token, a JWT or a certificate on the hub stream) is a different thing: it says
  which service connects, not who acts ([protocol.md, Credentials](/docs/library-authors/protocol/#credentials)).

## Handler errors

A handler's failure reaches the sender as an `Error` in the `Reply` (or in the `ReplyEnd` of a stream or a
subscription target), with `Error.request_id` the request's id ([protocol.md, Handling a request](/docs/library-authors/protocol/#handling-a-request)):

- `Error.code`: `ErrorCode.HANDLER_ERROR` for anything the handler raised; `ErrorCode.UNAUTHENTICATED` and
  `ErrorCode.PERMISSION_DENIED` for the caller's identity; `ErrorCode.INVALID_REQUEST` for a payload that does not
  decode or a request in the wrong mode; `ErrorCode.NO_HANDLER` for a type this instance does not serve. A failure of a
  call the handler made itself is the handler's `ErrorCode.HANDLER_ERROR`, never passed through with its own code
  (`L1-HANDLER-ERRORS`).
  A validation error the handler raises (Kotlin `java.lang.IllegalArgumentException` or a constraint violation, the
  "invalid request" error of another library) is the handler's failure too: `ErrorCode.HANDLER_ERROR`, never
  `ErrorCode.INVALID_REQUEST`, which only the library itself answers for a payload it cannot decode.
- `Error.message`: a short human-readable text, safe to log, never a stack trace, on one line: every library writes
  each line break of it (CR, LF or CRLF) as one space (`L1-HANDLER-ERRORS` checks a message without a line break). The
  Kotlin library writes `<ExceptionSimpleName>: <message>`, and for a validation error the
  message alone.
- `Error.details`: optional machine-readable JSON. The Kotlin library puts a JSON array of the violation messages there
  for a validation failure. Two values are reserved by the saga runtime:
  `{"snodra":"retryable"}` (an adapter asks for a later attempt) and `{"snodra":"unknown-outcome"}` (an adapter cannot
  tell whether the external call happened). A library at level 4 must write and read them exactly
  (`L4-ADAPTER-MARKERS`).
- A sender that reads a code its library does not know treats it as `ErrorCode.HANDLER_ERROR` (the official libraries
  do).
