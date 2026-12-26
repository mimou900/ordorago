// What both functions share: the few things of Supabase's runtime we use, the database and
// the door.
import { createHash, timingSafeEqual } from "node:crypto";
import { connect } from "@ordorago/db";
import { openSocket, type Net } from "./socket.ts";

interface EdgeGlobals {
  Deno: Net & { serve(handler: (request: Request) => Response | Promise<Response>): unknown };
  /** Keeps the function alive for work that goes on after its answer. */
  EdgeRuntime: { waitUntil(work: Promise<unknown>): void };
}
export const edge = globalThis as unknown as EdgeGlobals;

export type Settings = Record<string, string | undefined>;

/** Compares two secrets without telling how much of them was right. */
export function sameSecret(given: string | null, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return given !== null && timingSafeEqual(digest(given), digest(expected));
}

/** A secret of the function's settings; too short a one is a mistake, not a door. */
export function secretSetting(settings: Settings, name: string): string {
  const value = settings[name] ?? "";
  if (value.length < 32) throw new Error(`${name} must be at least 32 characters`);
  return value;
}

const LOCAL = new Set(["127.0.0.1", "localhost", "db", "supabase_db_ordorago"]);

/** An error for the log, without the values a database error carries. */
export const errorLine = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message.split("\n")[0]}` : "unknown";

/**
 * Supabase tells a function the database's direct address. Queries go through its transaction
 * pooler instead (as Supabase advises for functions, of which many may run at once); only
 * LISTEN needs the direct one.
 */
export function databaseUrls(settings: Settings): { pooled: string; direct: string } {
  const direct = settings.SUPABASE_DB_URL;
  const host = settings.POOLER_HOST;
  if (!direct || !host) throw new Error("SUPABASE_DB_URL and POOLER_HOST must be set");
  const pooled = new URL(direct);
  const project = /^db\.([a-z]+)\.supabase\.co$/.exec(pooled.hostname)?.[1];
  // On a computer (supabase start) there is one address for both, without encryption. Any other
  // address is a mistake: never go on in the clear.
  if (!project) {
    if (LOCAL.has(pooled.hostname)) return { pooled: direct, direct };
    throw new Error("SUPABASE_DB_URL is not a Supabase project's address");
  }
  pooled.username = `${pooled.username}.${project}`;
  pooled.hostname = host;
  pooled.port = "6543";
  return { pooled: pooled.toString(), direct };
}

export const openDatabase = (urls: { pooled: string; direct: string }, max: number) =>
  connect(urls.pooled, {
    directUrl: urls.direct,
    max,
    idleSeconds: 20,
    socket: (hostname, port) =>
      openSocket(edge.Deno, { hostname, port, secure: !LOCAL.has(hostname) }),
  });

/** The settings with the address our own checks ask for. */
export const settingsFor = (settings: Settings, databaseUrl: string): Settings => ({
  ...settings,
  // A trial project says "development": sign-in codes then go to its log, not by email
  NODE_ENV: settings.NODE_ENV ?? "production",
  DATABASE_URL: databaseUrl,
});
