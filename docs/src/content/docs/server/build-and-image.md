---
title: "Build and image"
---

Build from source, run the container and pull the published image.

## Build and test

Requires Rust 1.99.1 (`rust-toolchain.toml` pins it). The build uses the `protoc` that `PROTOC` names, else a bundled
one. The tests need no Docker: the [event browser](/docs/server/event-browser/)'s tests (`tests/event_browser.rs`) run
against a fake browser.

```sh
cargo build
cargo test
cargo clippy --all-targets -- -D warnings
cargo fmt --check
```

Unit tests live next to the code in `src/`; integration tests in `tests/` start a real hub on an
ephemeral port and drive it over gRPC (and over HTTP).

## Image

```sh
docker build -t snodra-server:dev .
docker run --rm -p 7000:7000 -p 7001:7001 -e SNODRA_SERVER_OTLP_ENDPOINT= snodra-server:dev
```

The builder installs `protobuf-compiler`; the runtime stays distroless (no shell, no curl, no extra library). Its `HEALTHCHECK` runs the binary's own probe:
`HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD ["/app/snodra-server", "--health-check"]`.
In compose, `depends_on` can wait for it:

```yaml
services:
  snodra-server:
    image: snodra-server:dev
    environment:
      SNODRA_SERVER_OTLP_ENDPOINT: http://otel-lgtm:4317
    # The image already declares this healthcheck; repeat it only to change the timings.
    healthcheck:
      test: ["CMD", "/app/snodra-server", "--health-check"]
      interval: 10s
      timeout: 3s
      retries: 3
  orders:
    depends_on:
      snodra-server:
        condition: service_healthy
```

`docker stop` sends SIGTERM to the hub (PID 1), which shuts down gracefully (see above).

`snodra-server:dev` is the image name the Kotlin starter's integration tests use. CI publishes tagged
releases (`<version>`) to `snodra/snodra-server:<tag>` and `:latest`.

## Image build notes

```text
snodra-server/
├── Cargo.toml            # bin "snodra-server"; deps tonic, prost, tokio, tracing, opentelemetry, axum, rustls
├── build.rs              # tonic-prost-build over proto/hub.proto
├── proto/                # hub.proto, the protocol's source of truth
├── src/
│   ├── main.rs           # config, telemetry init, server start
│   ├── config.rs         # SNODRA_SERVER_* settings, effective request timeout
│   ├── context.rs        # ContextId (always "default")
│   ├── protocol.rs       # the RegisterAck, a Debug for credentials that never prints them
│   ├── registry.rs       # types, services, ring
│   ├── session.rs        # one task per Connect stream
│   ├── router.rs         # request forwarding, pending map, deadlines
│   ├── topology.rs       # topology snapshot shared by the RPC, the HTTP endpoint and the CLI
│   ├── edges.rs          # edge statistics per (sender service, type): window, latency sketch, cap
│   ├── http.rs           # the HTTP port: /api/v1 (JSON, the summary stream, the processor controls, the event browser), headers
│   ├── events.rs         # the events API over the event browser add-on: requests, payload access, record views
│   ├── api.rs            # dashboard API views (types, graph, settings, version, summary)
│   ├── assets.rs         # ui/ embedded with rust-embed, build id, caching
│   ├── cli.rs            # --health-check, --topology and `acl hash` modes
│   ├── auth.rs           # modes, ACL parsing and lookup, register and request checks, constant-time compare
│   ├── reload.rs         # mtime polling and SIGHUP for the ACL and the TLS pairs
│   ├── tls.rs            # rustls listeners, reloadable certificate, the client CA store (mTLS)
│   ├── mtls.rs           # the service a client certificate names (snodra://service/<name>), notAfter, fingerprint
│   ├── client.rs         # TLS client side of the probes (--tls-ca, pinned local certificate)
│   └── telemetry.rs
├── ui/                   # the dashboard: index.html, app.css, plain JavaScript modules, no third-party code
├── tests/                # integration tests over a real tonic server (connect.rs, topology.rs, http.rs, dashboard_api.rs, dashboard_ui.rs, cli.rs, auth.rs, tls.rs, dashboard_auth.rs among them); event_browser.rs against a fake event browser
├── scripts/              # the release scripts (next version, bump, last tag) and their tests
└── Dockerfile
```

Dockerfile shape:

```dockerfile
# syntax=docker/dockerfile:1
FROM rust:1.99-bookworm AS builder
RUN apt-get update && apt-get install -y --no-install-recommends protobuf-compiler \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY Cargo.toml Cargo.lock build.rs ./
COPY proto ./proto
COPY src ./src
COPY ui ./ui
RUN cargo build --release --locked

FROM gcr.io/distroless/cc-debian12:nonroot
WORKDIR /app
COPY --from=builder /app/target/release/snodra-server /app/snodra-server
ENV SNODRA_SERVER_LISTEN=0.0.0.0:7000
EXPOSE 7000 7001
USER nonroot
HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD ["/app/snodra-server", "--health-check"]
ENTRYPOINT ["/app/snodra-server"]
```

The generated Rust client is produced with `build_transport(false)`; clients build the stub with
`HubClient::new(channel)`. The local image name used by the Kotlin starter's integration tests is
`snodra-server:dev`.

Image name: `snodra/snodra-server:<version>` (placeholder host). Compose
runs it with `restart: unless-stopped` and a gRPC healthcheck.
