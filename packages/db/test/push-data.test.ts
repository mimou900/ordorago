// Customer reach data (CLAUDE.md rule 4): push endpoints are encrypted before they reach the
// database and deleted 24 hours after the order closes.
import { createHmac, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import {
  ENDPOINT_RETENTION_HOURS,
  connect,
  insertOrder,
  endpointHash,
  openSecret,
  purgeClosedOrderEndpoints,
  sealSecret,
  secretKey,
  type Database,
} from "../src/index.ts";
import { branches, notifications, orders, organizations, subscriptions } from "../src/schema.ts";

const KEY = randomBytes(32).toString("base64url");

describe("sealSecret / openSecret (AES-256-GCM)", () => {
  const key = secretKey(KEY);

  it("round-trips, and never writes the plain text", () => {
    const plain = JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/abc" });
    const sealed = sealSecret(key, plain);
    expect(sealed).not.toContain("fcm.googleapis.com");
    expect(sealed.startsWith("v1.")).toBe(true);
    expect(openSecret(key, sealed)).toBe(plain);
  });

  it("a fresh nonce each time: the same text never looks the same twice", () => {
    expect(sealSecret(key, "same")).not.toBe(sealSecret(key, "same"));
  });

  it("refuses a sealed value that was tampered with", () => {
    const sealed = sealSecret(key, "endpoint");
    const parts = sealed.split(".");
    const body = Buffer.from(parts[2] as string, "base64url");
    body[0] = (body[0] as number) ^ 1;
    expect(() =>
      openSecret(key, `${parts[0]}.${parts[1]}.${body.toString("base64url")}`),
    ).toThrow();
  });

  it("refuses the wrong key", () => {
    const sealed = sealSecret(key, "endpoint");
    expect(() => openSecret(secretKey(randomBytes(32).toString("base64url")), sealed)).toThrow();
  });

  it.each(["", "short", randomBytes(16).toString("base64url")])(
    "a key must be 32 bytes in base64url: %j is refused",
    (bad) => {
      expect(() => secretKey(bad)).toThrow(/32 bytes/);
    },
  );

  it("refuses a value in an unknown format", () => {
    expect(() => openSecret(key, "v2.a.b")).toThrow();
    expect(() => openSecret(key, "not sealed")).toThrow();
  });
});

describe("endpointHash (finding one phone across orders without decrypting)", () => {
  const key = secretKey(KEY);
  const endpoint = "https://fcm.googleapis.com/fcm/send/abc";

  it("is the same for the same endpoint and key, and never contains it", () => {
    expect(endpointHash(key, endpoint)).toBe(endpointHash(key, endpoint));
    expect(endpointHash(key, endpoint)).not.toContain("fcm");
    expect(endpointHash(key, endpoint)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("differs for another endpoint or another key", () => {
    expect(endpointHash(key, endpoint)).not.toBe(endpointHash(key, `${endpoint}x`));
    const other = secretKey(randomBytes(32).toString("base64url"));
    expect(endpointHash(other, endpoint)).not.toBe(endpointHash(key, endpoint));
  });

  it("uses a key derived for this purpose, not the encryption key itself", () => {
    const direct = createHmac("sha256", key).update(endpoint).digest("base64url");
    expect(endpointHash(key, endpoint)).not.toBe(direct);
  });
});

describe("purgeClosedOrderEndpoints", () => {
  let db: Database;
  let close: () => Promise<void>;
  beforeAll(() => {
    ({ db, close } = connect(inject("databaseUrl")));
  });
  afterAll(async () => {
    await close();
  });

  async function orderClosedAt(closedAt: Date | null) {
    const [org] = await db.insert(organizations).values({ name: "T", country: "LT" }).returning();
    const [branch] = await db
      .insert(branches)
      .values({
        orgId: (org as { id: string }).id,
        name: "B",
        slug: `b-${randomBytes(6).toString("hex")}`,
        timezone: "Europe/Vilnius",
        defaultLocale: "lt",
        pickupText: "P",
        settings: {
          reminderDelaySeconds: 120,
          maxReminders: 2,
          autoCloseHours: 4,
          orderQr: "staff",
          guard: "open",
          place: null,
          counter: "one",
          numberFormat: { kind: "range", min: 1, max: 999 },
          languages: ["lt"],
        },
      })
      .returning();
    const { order } = await insertOrder(db, {
      branchId: (branch as { id: string }).id,
      number: "034",
      serviceDate: "2026-11-02",
      source: "customer",
      actor: { kind: "customer" },
      now: new Date(),
    });
    if (closedAt) await db.update(orders).set({ closedAt }).where(eq(orders.id, order.id));
    const [sub] = await db
      .insert(subscriptions)
      .values({ orderId: order.id, channel: "webpush", endpointEncrypted: "v1.x.y", locale: "lt" })
      .returning();
    const [note] = await db
      .insert(notifications)
      .values({
        orderId: order.id,
        subscriptionId: (sub as { id: string }).id,
        channel: "webpush",
        kind: "ready",
        cycle: 1,
        status: "provider_accepted",
      })
      .returning();
    return {
      orderId: order.id,
      subId: (sub as { id: string }).id,
      noteId: (note as { id: string }).id,
    };
  }

  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000);
  const subExists = async (id: string) =>
    (await db.select().from(subscriptions).where(eq(subscriptions.id, id))).length === 1;

  it("keeps endpoints for 24 hours after the order closes", () => {
    expect(ENDPOINT_RETENTION_HOURS).toBe(24);
  });

  it("deletes endpoints of orders closed more than 24 h ago, keeps the rest", async () => {
    const old = await orderClosedAt(hoursAgo(25));
    const recent = await orderClosedAt(hoursAgo(23));
    const open = await orderClosedAt(null);
    const deleted = await purgeClosedOrderEndpoints(db);
    expect(deleted).toBeGreaterThanOrEqual(1);
    expect(await subExists(old.subId)).toBe(false);
    expect(await subExists(recent.subId)).toBe(true);
    expect(await subExists(open.subId)).toBe(true);
  });

  it("keeps the notification record, without its link to the deleted endpoint", async () => {
    const old = await orderClosedAt(hoursAgo(30));
    await purgeClosedOrderEndpoints(db);
    const [note] = await db.select().from(notifications).where(eq(notifications.id, old.noteId));
    expect(note).toMatchObject({ status: "provider_accepted", subscriptionId: null });
  });
});
