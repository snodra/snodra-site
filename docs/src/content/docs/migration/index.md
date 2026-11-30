---
title: "Migration"
---

Two things matter when a Snodra deployment moves forward: the version of each component, and the
compatibility rules that make the move predictable.

## Versions

The server and both client libraries ship as one release train. The server reports its version on
`GET /api/v1/version` and the dashboard footer; a client announces its own in `Register.client_version`
for diagnostics only. Every component in a deployment should be on the same release.

Version numbers identify the public artifacts (`snodra-server`, `snodra-messaging`,
`snodra-messaging`, the add-ons and the event browser). A patch release fixes defects and changes
no contract. A minor release may add protocol fields, settings, metrics or handlers, and keeps the
protocol package unchanged. A release that changes the protocol package is a coordinated move for the
server and every client.

## A new minor

A new minor is not safe to roll one component at a time: before 1.0 a minor release may change the protocol,
settings and metrics, and a server and a client of different builds are not supported (server 0.7.0, for example,
refuses a `Register` that declares no contracts). Move the server and every service to the new releases in one window.

- **Schema changes** are additive. The SQL store's schema version is `1`; `init-schema` applies it
  at startup, and a service that runs its own migration sets it to `false` and the startup check
  requires version `1` or later.

Read the release notes, then follow [Upgrades](/docs/operations/upgrades/).
When a release changes the protocol package, the server and every client move in one window; see
[Compatibility](/docs/migration/compatibility/) for what the package guarantees.

| Page | Answers |
|---|---|
| [Compatibility](/docs/migration/compatibility/) | What `snodra.hub.v1` guarantees and what it deliberately does not |
| [Upgrades](/docs/operations/upgrades/) | How to roll a release through a running deployment |
