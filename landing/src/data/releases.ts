export type Release = {
  project: string;
  version: string;
  date: string;
  iso: string;
  summary: string;
  href: string;
  accent: "emerald" | "pink" | "teal" | "slate" | "lime" | "sky" | "amber";
};

// Newest first: the changelog renders the array in order and the teaser takes the first four.
export const releases: Release[] = [
  {
    project: "Snodra Messaging",
    version: "0.15.0",
    date: "28 Dec 2026",
    iso: "2026-12-28",
    summary:
      "The Kotlin starter at 0.15.0: the test-support module starts Apache Kafka or Redpanda, as SNODRA_KAFKA_TEST_FLAVOUR says (SnodraContainers.kafkaBroker), and accepts an Apache Kafka image from a mirror.",
    href: "https://github.com/snodra/snodra-messaging/releases/tag/v0.15.0",
    accent: "pink",
  },
  {
    project: "snodra-catalog",
    version: "0.3.0",
    date: "27 Dec 2026",
    iso: "2026-12-27",
    summary:
      "snodra-catalog 0.3.0: snodra-catalog export writes the live catalogue as JSON Schema files, with an index, for client generators such as quicktype and datamodel-code-generator. The image is on Docker Hub for amd64 and arm64.",
    href: "https://github.com/snodra/snodra-catalog/releases/tag/v0.3.0",
    accent: "teal",
  },
  {
    project: "Snodra Server",
    version: "0.15.0",
    date: "27 Dec 2026",
    iso: "2026-12-27",
    summary:
      "The hub at 0.15.0: the gRPC catalogue lists event contracts and reads one with GetEvent, every entry carries its shared, subscription and override flags and schema hashes, and the topology names each type's contract versions.",
    href: "https://github.com/snodra/snodra-server/releases/tag/v0.15.0",
    accent: "emerald",
  },
  {
    project: "Snodra Server",
    version: "0.14.0",
    date: "27 Dec 2026",
    iso: "2026-12-27",
    summary:
      "The hub at 0.14.0: the catalogue's Accept action for an intended breaking version, add-on refusals no longer stall the late-check queue, failed records wait as keys, and Register refuses what the add-on could not record.",
    href: "https://github.com/snodra/snodra-server/releases/tag/v0.14.0",
    accent: "emerald",
  },
  {
    project: "snodra-catalog",
    version: "0.2.0",
    date: "27 Dec 2026",
    iso: "2026-12-27",
    summary:
      "snodra-catalog 0.2.0: each recorded document keeps its verdict, so a breaking version is not the baseline until an admin accepts it; conflicting contents from two hubs are recorded and audited; Check enforces the hub's schema limits and a comparison budget.",
    href: "https://github.com/snodra/snodra-catalog/releases/tag/v0.2.0",
    accent: "teal",
  },
  {
    project: "Snodra Server",
    version: "0.13.1",
    date: "27 Dec 2026",
    iso: "2026-12-27",
    summary:
      "The hub at 0.13.1: an older catalogue lifecycle answer never overwrites a newer one, catalogue actions answer at once and show only where they are configured, and a peer hub's page may set a policy.",
    href: "https://github.com/snodra/snodra-server/releases/tag/v0.13.1",
    accent: "emerald",
  },
  {
    project: "Snodra Server",
    version: "0.13.0",
    date: "27 Dec 2026",
    iso: "2026-12-27",
    summary:
      "The hub at 0.13.0: the dashboard's Catalogue page shows the snodra-catalog add-on's history, audit, lifecycle and last checks, and offers policy and lifecycle actions; lifecycle changes reach Watch as CHANGED.",
    href: "https://github.com/snodra/snodra-server/releases/tag/v0.13.0",
    accent: "emerald",
  },
  {
    project: "Snodra Server",
    version: "0.12.2",
    date: "27 Dec 2026",
    iso: "2026-12-27",
    summary:
      "The hub at 0.12.2: a re-register check overtaken by a newer one judges only what the session still declares, a session is refused once, the catalogue queues hold no schemas, and the first catch-up is paced.",
    href: "https://github.com/snodra/snodra-server/releases/tag/v0.12.2",
    accent: "emerald",
  },
  {
    project: "Snodra Server",
    version: "0.12.1",
    date: "27 Dec 2026",
    iso: "2026-12-27",
    summary:
      "The hub at 0.12.1: it writes the actor of catalogue admin commands, never closes a serving pod for a snodra-catalog outage, keeps no schemas for unchecked registrations, and checks a re-register off the stream.",
    href: "https://github.com/snodra/snodra-server/releases/tag/v0.12.1",
    accent: "emerald",
  },
  {
    project: "Snodra Server",
    version: "0.12.0",
    date: "27 Dec 2026",
    iso: "2026-12-27",
    summary:
      "The hub at 0.12.0: with the snodra-catalog add-on it checks every new contract, records what it accepted, refuses retired contracts and sends deprecated and incompatible notices; the catalog and catalog-admin ACL rights, and a last check on every catalogue entry.",
    href: "https://github.com/snodra/snodra-server/releases/tag/v0.12.0",
    accent: "emerald",
  },
  {
    project: "Snodra Messaging",
    version: "0.14.2",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The Kotlin starter at 0.14.2: the hub notice listeners stop with the shutdown (at most 1 s), a listener's CancellationException no longer ends them, and a retirement date past year 9999 is none.",
    href: "https://github.com/snodra/snodra-messaging/releases/tag/v0.14.2",
    accent: "pink",
  },
  {
    project: "Snodra Messaging for TypeScript",
    version: "0.6.1",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The six TypeScript packages at 0.6.1: a notice that cannot be handled on the stream is reported, and a retirement date past year 9999 is none.",
    href: "https://github.com/snodra/snodra-messaging-ts/releases/tag/v0.6.1",
    accent: "sky",
  },
  {
    project: "Snodra Messaging for Rust",
    version: "0.18.3",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The Rust crates at 0.18.3: a hub notice's retirement date past year 9999 is none, and the notice log line reads 'an incompatible'.",
    href: "https://github.com/snodra/snodra-messaging-rs/releases/tag/v0.18.3",
    accent: "teal",
  },
  {
    project: "Snodra Messaging for Python",
    version: "0.23.2",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The Python packages at 0.23.2: a hub notice's retirement date is exact to the millisecond and none past year 9999.",
    href: "https://github.com/snodra/snodra-messaging-python/releases/tag/v0.23.2",
    accent: "amber",
  },
  {
    project: "Snodra Messaging for Go",
    version: "0.25.2",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The Go modules at v0.25.2: a hub notice's retirement date past year 9999 is none.",
    href: "https://github.com/snodra/snodra-messaging-go/releases/tag/v0.25.2",
    accent: "sky",
  },
  {
    project: "Snodra Conformance",
    version: "0.10.0",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The conformance runner at v0.10.0: the L1-NOTICE check of how a library handles the hub's notices about a contract, 40 level-1 checks on conformance contract version 3.",
    href: "https://github.com/snodra/snodra-conformance/releases/tag/v0.10.0",
    accent: "lime",
  },
  {
    project: "Snodra Messaging for Rust",
    version: "0.18.2",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The Rust crates at 0.18.2: hub notices about a deprecated or incompatible contract are logged once per contract, counted as snodra.hub.client.notices and passed to the optional on_notice callback.",
    href: "https://github.com/snodra/snodra-messaging-rs/releases/tag/v0.18.2",
    accent: "teal",
  },
  {
    project: "Snodra Messaging for TypeScript",
    version: "0.6.0",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The six TypeScript packages at 0.6.0: hub notices about a deprecated or incompatible contract are warned about, counted as snodra.hub.client.notices and passed to the optional onNotice callback.",
    href: "https://github.com/snodra/snodra-messaging-ts/releases/tag/v0.6.0",
    accent: "sky",
  },
  {
    project: "Snodra Messaging for Python",
    version: "0.23.1",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The Python client and its packages at 0.23.1: hub notices are logged once per contract, counted as snodra.hub.client.notices and passed to the optional App(on_notice=) callback.",
    href: "https://github.com/snodra/snodra-messaging-python/releases/tag/v0.23.1",
    accent: "amber",
  },
  {
    project: "Snodra Messaging for Go",
    version: "0.25.1",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The Go modules at v0.25.1: hub notices are logged once per contract, counted as snodra.hub.client.notices and passed to the optional OnNotice callback.",
    href: "https://github.com/snodra/snodra-messaging-go/releases/tag/v0.25.1",
    accent: "sky",
  },
  {
    project: "Snodra Messaging",
    version: "0.14.0",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The Kotlin starter and its add-ons at 0.14.0: hub notices are logged once per contract, counted as snodra.hub.client.notices and passed to an optional HubNoticeListener bean.",
    href: "https://github.com/snodra/snodra-messaging/releases/tag/v0.14.0",
    accent: "pink",
  },
  {
    project: "Snodra Server",
    version: "0.11.1",
    date: "26 Dec 2026",
    iso: "2026-12-26",
    summary:
      "The hub at 0.11.1: the Catalog.Watch stream, hub notices in the protocol, per-contract usage counts and snodra_server_catalog_requests_total, and a Catalogue page with a schema diff, usage and a lifecycle column.",
    href: "https://github.com/snodra/snodra-server/releases/tag/v0.11.1",
    accent: "emerald",
  },
  {
    project: "Snodra Messaging for TypeScript",
    version: "0.5.0",
    date: "17 Dec 2026",
    iso: "2026-12-17",
    summary:
      "The six TypeScript packages at 0.5.0: the aligned release, with public names matching the other libraries (commands, queries and events buses, send, scatterGather, scatterGatherStream, shutdown, processingGroup), the shared configuration variables, the strict JSON codec, the opt-in int64 field type, the public dead-letter admin, and sagas, deadlines, idempotent external calls, webhook ingress and partner sources.",
    href: "https://github.com/snodra/snodra-messaging-ts/releases/tag/v0.5.0",
    accent: "sky",
  },
  {
    project: "Snodra Event Browser",
    version: "0.5.0",
    date: "17 Dec 2026",
    iso: "2026-12-17",
    summary:
      "The event browser at 0.5.0: builds on snodra-messaging 0.17 and reads the shared environment variable names, hub TLS, OAuth2 and token included, refusing the old names.",
    href: "https://github.com/snodra/snodra-event-browser/releases/tag/v0.5.0",
    accent: "slate",
  },
  {
    project: "Snodra Messaging for Python",
    version: "0.22.2",
    date: "17 Dec 2026",
    iso: "2026-12-17",
    summary:
      "The Python client and its packages at 0.22.2: a patch on the aligned release, with strict hub address validation at startup, decimal-only number forms and the event-store add-ons' browse documentation.",
    href: "https://github.com/snodra/snodra-messaging-python/releases/tag/v0.22.2",
    accent: "amber",
  },
  {
    project: "Snodra Messaging for Go",
    version: "0.24.1",
    date: "17 Dec 2026",
    iso: "2026-12-17",
    summary:
      "The Go modules at v0.24.1: a patch on the aligned release, with strict hub address validation at startup, decimal-only number forms and HubAddress documentation.",
    href: "https://github.com/snodra/snodra-messaging-go/releases/tag/v0.24.1",
    accent: "sky",
  },
  {
    project: "Snodra Messaging",
    version: "0.13.2",
    date: "16 Dec 2026",
    iso: "2026-12-16",
    summary:
      "The Kotlin starter and its add-ons at 0.13.2: the shared configuration, names and behaviour, strict codec and bounded processor stops, ending with another instance's reset stopping the consumer within 8 s.",
    href: "https://github.com/snodra/snodra-messaging/releases/tag/v0.13.2",
    accent: "pink",
  },
  {
    project: "Snodra Messaging for Rust",
    version: "0.17.0",
    date: "16 Dec 2026",
    iso: "2026-12-16",
    summary:
      "The Rust crates at 0.17.0: one shared configuration and vocabulary with the other libraries, the strict codec and aligned processor, store and RabbitMQ rules.",
    href: "https://github.com/snodra/snodra-messaging-rs/releases/tag/v0.17.0",
    accent: "teal",
  },
  {
    project: "Snodra Conformance",
    version: "0.9.0",
    date: "12 Dec 2026",
    iso: "2026-12-12",
    summary:
      "The conformance runner and its reference service at v0.9.0: TypeScript joins the level-4 stores profile, the level-3 resets let the hub pick any executor, and the runner's instances declare their contracts to the catalogue.",
    href: "https://github.com/snodra/snodra-conformance/releases/tag/v0.9.0",
    accent: "lime",
  },
];

export const accentClasses: Record<Release["accent"], { text: string; dot: string; ring: string }> = {
  emerald: { text: "text-emerald-300", dot: "bg-emerald-400", ring: "border-emerald-400/25 bg-emerald-400/10" },
  pink: { text: "text-pink-300", dot: "bg-pink-400", ring: "border-pink-400/25 bg-pink-400/10" },
  teal: { text: "text-teal", dot: "bg-teal", ring: "border-teal/25 bg-teal/10" },
  slate: { text: "text-slate-300", dot: "bg-slate-400", ring: "border-slate-400/25 bg-slate-400/10" },
  lime: { text: "text-lime-300", dot: "bg-lime-400", ring: "border-lime-400/25 bg-lime-400/10" },
  sky: { text: "text-sky-300", dot: "bg-sky-400", ring: "border-sky-400/25 bg-sky-400/10" },
  amber: { text: "text-amber-300", dot: "bg-amber-400", ring: "border-amber-400/25 bg-amber-400/10" },
};
