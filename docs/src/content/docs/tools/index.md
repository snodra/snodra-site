---
title: "Tools"
---

Three optional tools make a deployment observable, its contracts governed and a client library verifiable. None
is needed to run commands, queries or events.

| Tool | Answers | Page |
|---|---|---|
| **Event browser** | What events are in the store, what one record says, and how far behind a subscription is | [Event browser](/docs/tools/event-browser/) |
| **Schema catalogue add-on** | Which contract versions existed, does a new one break its readers, which are deprecated or retired, and who changed what | [Schema catalogue add-on](/docs/tools/catalog/) |
| **Conformance runner** | Does this client library implement the contract, including failover and credentials? | [Conformance runner](/docs/tools/conformance-runner/) |

The browser is an operator's window into the event store; the catalogue add-on is the memory and the governance
of the servers' schema catalogue; the runner is a library author's test harness. All are open source and ship as
separate images or binaries.
