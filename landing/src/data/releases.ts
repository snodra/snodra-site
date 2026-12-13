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
    project: "Snodra Messaging for TypeScript",
    version: "0.4.0",
    date: "13 Dec 2026",
    iso: "2026-12-13",
    summary:
      "The six TypeScript packages reach level 4: sagas, deadlines, idempotent external calls, webhook ingress and partner sources, plus TLS and SASL options for the Kafka add-on and retention settings for the SQL and MongoDB stores, and a MongoDB transaction's body now runs once.",
    href: "https://github.com/snodra/snodra-messaging-ts/releases/tag/v0.4.0",
    accent: "sky",
  },
  {
    project: "Snodra Messaging for TypeScript",
    version: "0.3.1",
    date: "10 Dec 2026",
    iso: "2026-12-10",
    summary:
      "The TypeScript packages claim level 3, on the add-ons' level-3 conformance kits and the level-3 stores interop run.",
    href: "https://github.com/snodra/snodra-messaging-ts/releases/tag/v0.3.1",
    accent: "sky",
  },
  {
    project: "Snodra Messaging for TypeScript",
    version: "0.3.0",
    date: "10 Dec 2026",
    iso: "2026-12-10",
    summary: "The core, OpenTelemetry, Kafka, RabbitMQ Streams, SQL and MongoDB packages implement level 3: named processors, status, control, reset, replay and dead letters.",
    href: "https://github.com/snodra/snodra-messaging-ts/releases/tag/v0.3.0",
    accent: "sky",
  },
  {
    project: "Snodra Messaging for TypeScript",
    version: "0.2.0",
    date: "8 Dec 2026",
    iso: "2026-12-08",
    summary:
      "All six TypeScript packages at 0.2.0 and feature level 2: events through the outbox, the relay and the consumer, the two conformance kits, and the Kafka, RabbitMQ Streams, SQL and MongoDB store add-ons.",
    href: "https://github.com/snodra/snodra-messaging-ts/releases/tag/v0.2.0",
    accent: "sky",
  },
  {
    project: "Snodra Messaging for Go",
    version: "0.22.1",
    date: "5 Dec 2026",
    iso: "2026-12-05",
    summary:
      "The Go modules at v0.22.1: a service without a hub answers NO_HANDLER at once, and the hub modes are refused at once instead of waiting on a stream that will never open.",
    href: "https://github.com/snodra/snodra-messaging-go/releases/tag/v0.22.1",
    accent: "sky",
  },
  {
    project: "Snodra Messaging for Python",
    version: "0.21.0",
    date: "4 Dec 2026",
    iso: "2026-12-04",
    summary:
      "The Python client and its packages at 0.21.0: an in-process hub for tests, which ends a replaced stream and names the kind an instance owns.",
    href: "https://github.com/snodra/snodra-messaging-python/releases/tag/v0.21.0",
    accent: "amber",
  },
  {
    project: "Snodra Event Browser",
    version: "0.4.0",
    date: "4 Dec 2026",
    iso: "2026-12-04",
    summary:
      "The read-only browser now reads RabbitMQ Streams as well as Kafka: sources, records, lag and live tails on either event store.",
    href: "https://github.com/snodra/snodra-event-browser/releases/tag/v0.4.0",
    accent: "slate",
  },
  {
    project: "Snodra Messaging for Rust",
    version: "0.16.0",
    date: "3 Dec 2026",
    iso: "2026-12-03",
    summary:
      "The Rust crate at 0.16.0: an in-process hub for tests, and routing that validates a request's kind and ownership against one snapshot.",
    href: "https://github.com/snodra/snodra-messaging-rs/releases/tag/v0.16.0",
    accent: "teal",
  },
  {
    project: "Snodra Messaging",
    version: "0.11.1",
    date: "2 Dec 2026",
    iso: "2026-12-02",
    summary:
      "The Kotlin starter and its add-ons at 0.11.1: live saga instances run oldest first in every message store.",
    href: "https://github.com/snodra/snodra-messaging/releases/tag/v0.11.1",
    accent: "pink",
  },
  {
    project: "Snodra Server",
    version: "0.8.1",
    date: "1 Dec 2026",
    iso: "2026-12-01",
    summary:
      "A patch on the 0.8 line of the stateless router: the help text names off as the auth-mode default, and the README lists the library releases that declare contracts.",
    href: "https://github.com/snodra/snodra-server/releases/tag/v0.8.1",
    accent: "emerald",
  },
  {
    project: "Snodra Conformance",
    version: "0.6.1",
    date: "30 Nov 2026",
    iso: "2026-11-30",
    summary:
      "The conformance runner at v0.6.1: L1-CONTRACTS names the shared file it compared, and the interop runs use a catalogue-on hub.",
    href: "https://github.com/snodra/snodra-conformance/releases/tag/v0.6.1",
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
