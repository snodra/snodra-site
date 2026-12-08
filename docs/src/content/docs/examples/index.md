---
title: "Examples"
---

Runnable starting points for the hub and its clients. Full reference: [the server pages](/docs/server/).

## Run the hub

```sh
docker run --rm -p 7000:7000 -p 7001:7001 \
  snodra/snodra-server:0.8.1
```

Or with Compose:

```yaml
services:
  snodra-server:
    image: snodra/snodra-server:0.8.1
    ports: ["7000:7000", "7001:7001"]
    healthcheck:
      test: ["CMD", "/app/snodra-server", "--health-check"]
```

Dashboard: [http://localhost:7001/ui/](http://localhost:7001/ui/) · version: `curl -s localhost:7001/api/v1/version`

## Register a service

Any gRPC client opens `Hub.Connect`, sends `Register` with the types it handles and keeps the stream
open. The [Kotlin starter](/docs/messaging/kotlin/quickstart/) and the
[Rust crate](/docs/messaging/rust/quickstart/) do it for you; so do the Go module, the Python package and the
[TypeScript package](/docs/messaging/typescript/), which claims level 1 and implements level 2.

```text
Register{ service_name: "orders", instance_id: "orders-1", initial_permits: 16,
          command_types: ["orders.PlaceOrder"], query_types: [],
          contracts: [{ type: "orders.PlaceOrder", kind: CONTRACT_KIND_COMMAND,
                        payload_schema: <JSON Schema>, response_schema: <JSON Schema> }] }
```

## Send a request

```text
Request{ id: "r-1", kind: COMMAND, type: "orders.PlaceOrder",
         payload: {"id":"o-1","item":"banner"}, timeout_ms: 5000 }
```

The hub routes it to a live `orders` instance and relays `Reply` or `Error`.

## Authentication

```sh
openssl rand -hex 32                       # the service's token
echo '<the token>' | docker run --rm -i --entrypoint /app/snodra-server \
  snodra/snodra-server:0.8.1 acl hash -  # its SHA-256 for the ACL

docker run --rm -p 7000:7000 -p 7001:7001 \
  -e SNODRA_SERVER_AUTH_MODE=permissive \
  -e SNODRA_SERVER_ACL_FILE=/etc/snodra/snodra.acl.toml \
  -v "$PWD/snodra.acl.toml:/etc/snodra/snodra.acl.toml:ro" \
  snodra/snodra-server:0.8.1
```

Then follow [the authentication pages](/docs/server/configuration/).
