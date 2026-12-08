---
title: "TypeScript quick start"
---

Two services against one local hub: `orders-service` owns a command and a query, and `gateway` sends them. Both are
Node.js 24 programs in one npm project that depends on the published library ([Overview](/docs/messaging/typescript/)).

## What you need

- Node.js 24 or later, and the library installed in the project: `npm install snodra-messaging@0.1.1`, with
  `typescript` and `@types/node` as dev dependencies for the build.
- A hub: `docker run --rm -p 7000:7000 -p 7001:7001 snodra/snodra-server:0.8.1` ([Hub quick start](/docs/server/quickstart/)).

Create these files yourself, in a new directory `orders-service`:

```text
orders-service/
  package.json
  tsconfig.json
  src/
    messages.ts
    orders-service.ts
    gateway.ts
```

The `package.json` declares the library and the compiler; `npm install` resolves `snodra-messaging@0.1.1` from npm
into `node_modules`:

```json
{
  "name": "orders-service",
  "private": true,
  "type": "module",
  "dependencies": {
    "snodra-messaging": "0.1.1"
  },
  "devDependencies": {
    "@types/node": "^24.19.4",
    "typescript": "^7.0.2"
  }
}
```

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "target": "ES2024",
    "module": "NodeNext",
    "lib": ["ES2024"],
    "types": ["node"],
    "rootDir": "src",
    "outDir": "dist",
    "noEmitOnError": true
  },
  "include": ["src/**/*.ts"]
}
```

Then install the dependencies, from `orders-service`:

```sh
npm install
```

## The messages

Both services import the same two definitions; in a real deployment each service keeps its own copy, or a package
both depend on.

```ts
// src/messages.ts
import { message, t } from 'snodra-messaging';

export const PlaceOrder = message('orders.PlaceOrder', {
  shape: t.object({
    orderId: t.string(),
    quantity: t.integer(),
    placedAt: t.timestamp(),
  }),
});
export type PlaceOrder = t.Infer<typeof PlaceOrder>;

export const OrderReceipt = message('orders.OrderReceipt', {
  shape: t.object({ orderId: t.string(), total: t.integer() }),
});
export type OrderReceipt = t.Infer<typeof OrderReceipt>;

export const GetOrder = message('orders.GetOrder', {
  shape: t.object({ orderId: t.string() }),
});
export type GetOrder = t.Infer<typeof GetOrder>;

export const Order = message('orders.Order', {
  shape: t.object({ orderId: t.string(), total: t.integer() }),
});
export type Order = t.Infer<typeof Order>;
```

`PlaceOrder` is a command: exactly one service handles it, and the hub routes it there. `GetOrder` is a point query.
`placedAt` is a `Date` in the program and an ISO 8601 string on the wire.

## The service

```ts
// src/orders-service.ts
import { App, HandlerError, settingsFromEnv } from 'snodra-messaging';
import { GetOrder, Order, OrderReceipt, PlaceOrder } from './messages.js';

// The orders this service has accepted; a real service keeps them in its database.
const orders = new Map<string, { orderId: string; total: number }>();

const app = new App(settingsFromEnv());

app.commandHandler(PlaceOrder, OrderReceipt, (cmd) => {
  if (cmd.quantity < 1) {
    throw new HandlerError('quantity must be at least 1');
  }
  const total = cmd.quantity * 1250;
  orders.set(cmd.orderId, { orderId: cmd.orderId, total });
  return OrderReceipt({ orderId: cmd.orderId, total });
});

app.queryHandler(GetOrder, Order, (query) => {
  const order = orders.get(query.orderId);
  if (order === undefined) {
    throw new HandlerError('no such order', { code: 'INVALID_REQUEST' });
  }
  return Order({ orderId: order.orderId, total: order.total });
});

// Connects to every hub in SNODRA_SERVER_ADDRESS, serves until SIGTERM or SIGINT, then stops.
await app.run();
```

`settingsFromEnv()` reads `SNODRA_SERVICE_NAME` and `SNODRA_SERVER_ADDRESS`, materialises every default and validates
every value. The handler returns a value its own definition built: the library re-encodes it and checks it against
`OrderReceipt` at run time.

## The caller

```ts
// src/gateway.ts
import { App, MessageTimeoutError, NoHandlerError, settingsFromEnv } from 'snodra-messaging';
import { GetOrder, Order, OrderReceipt, PlaceOrder } from './messages.js';

const app = new App(settingsFromEnv());

await app.start();
await app.ready(5000); // the hub acknowledged the registration

try {
  const receipt = await app.send(
    PlaceOrder({ orderId: 'o-1', quantity: 2, placedAt: new Date() }),
    OrderReceipt,
    { timeoutMs: 3000 },
  );
  console.log('placed', receipt.orderId, receipt.total);

  const order = await app.query(GetOrder({ orderId: receipt.orderId }), Order);
  console.log('read', order.orderId, order.total);
} catch (error) {
  if (error instanceof MessageTimeoutError) {
    console.error('the hub did not answer in time');
  } else if (error instanceof NoHandlerError) {
    console.error('no instance serves', error.type);
  } else {
    throw error;
  }
} finally {
  await app.stop();
}
```

## Run it

Build the project:

```sh
npx tsc -p .
```

`npx tsc` runs the TypeScript compiler from the project's own `node_modules` and writes the JavaScript to `dist/`.

Start the hub, then the service, then the gateway, each in its own terminal:

```sh
docker run --rm -p 7000:7000 -p 7001:7001 snodra/snodra-server:0.8.1
```

```sh
SNODRA_SERVICE_NAME=orders-service SNODRA_SERVER_ADDRESS=localhost:7000 \
  node dist/orders-service.js
```

```sh
SNODRA_SERVICE_NAME=gateway SNODRA_SERVER_ADDRESS=localhost:7000 \
  node dist/gateway.js
```

The gateway prints:

```text
placed o-1 2500
read o-1 2500
```

The command and the query went through the hub to the one instance that serves them. The gateway holds no handler, so
the hub routes its requests to `orders-service`; the reply is decoded and checked against `OrderReceipt` and `Order`.
`ready(5000)` waited for the registration acknowledgement before the first send, and `stop()` shut the gateway down in
order.

## Next

- [API](/docs/messaging/typescript/api/): messages and contracts, guards, scatter-gather, streams, subscriptions,
  errors, several hubs and telemetry.
- [Configuration](/docs/messaging/typescript/configuration/): every `SNODRA_*` variable and every credential.
- [Testing](/docs/messaging/typescript/testing/): testing a handler, and the conformance service.
