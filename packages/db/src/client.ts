import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";

export type Database = PostgresJsDatabase<typeof schema>;

/**
 * Messages between the servers, over Postgres itself (LISTEN / NOTIFY). A message reaches only
 * those listening at that moment, so nothing important may depend on one: whoever listens
 * reads the truth from the tables, and reads it again after a lost connection.
 */
export interface LiveBus {
  publish(channel: string, message: string): Promise<void>;
  /**
   * Resolves once listening. `onListening` runs then, and again each time a lost connection
   * came back: whatever was published meanwhile is gone.
   */
  subscribe(
    channel: string,
    onMessage: (message: string) => void,
    onListening: () => void,
  ): Promise<() => Promise<void>>;
}

export interface ConnectOptions {
  max?: number;
  /**
   * Where LISTEN connects when `url` is a transaction pooler, which cannot hold one. The pool
   * then also sends no prepared statements, which such a pooler does not keep either.
   */
  directUrl?: string;
  /** Closes a pooled connection after this many idle seconds; by default it stays open. */
  idleSeconds?: number;
  /** Opens the connections itself, where Node's own sockets don't work (the Edge Functions). */
  socket?: (hostname: string, port: number) => Promise<postgres.SocketLike>;
}

/** Opens a connection pool. Call `close` on shutdown so the process can exit. */
export function connect(url: string, options: ConnectOptions = {}) {
  const { socket } = options;
  const common = {
    onnotice: () => {},
    ...(socket ? { socket: (_: unknown, host: string, port: number) => socket(host, port) } : {}),
  };
  const client = postgres(url, {
    ...common,
    max: options.max ?? 10,
    ...(options.idleSeconds ? { idle_timeout: options.idleSeconds } : {}),
    // Supabase's pooler loses track when queries are sent before the last one was answered, and
    // then both sides wait for ever
    ...(options.directUrl ? { prepare: false, max_pipeline: 1 } : {}),
  });
  // Opens nothing by itself: LISTEN has one connection of its own, only while it is needed
  const listener = options.directUrl ? postgres(options.directUrl, { ...common, max: 1 }) : client;
  const live: LiveBus = {
    async publish(channel, message) {
      await client`select pg_notify(${channel}, ${message})`;
    },
    async subscribe(channel, onMessage, onListening) {
      const { unlisten } = await listener.listen(channel, onMessage, onListening);
      return unlisten;
    },
  };
  return {
    db: drizzle(client, { schema }),
    live,
    close: async () => {
      await Promise.all([client.end(), ...(listener === client ? [] : [listener.end()])]);
    },
  };
}
