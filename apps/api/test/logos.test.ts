// The restaurant's own logo (decision 73): only on Personalised, only a real picture, and every
// customer screen shows it.
import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { ensureCounterCode, eq, schema } from "@ordorago/db";
import { LOGO_SIZE } from "@ordorago/shared/logo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUSINESS, WEB_URL, buildTestApp, freshIp, signIn, type TestContext } from "./helpers.ts";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await buildTestApp();
});
afterAll(() => ctx.close());

const chunk = (type: string, data: Buffer) => {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  return Buffer.concat([size, Buffer.from(type), data, Buffer.alloc(4)]);
};
const pixels = (shade: number) => deflateSync(Buffer.alloc((LOGO_SIZE + 1) * LOGO_SIZE, shade));
function picture(shade: number, extra: Buffer = Buffer.alloc(0), inside = pixels(shade)) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(LOGO_SIZE, 0);
  head.writeUInt32BE(LOGO_SIZE, 4);
  head[8] = 8;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", inside),
    chunk("IEND", Buffer.alloc(0)),
    extra,
  ]);
}

const call = (method: "GET" | "POST", url: string, cookie?: string, payload?: object) =>
  ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: { origin: WEB_URL, ...(cookie ? { cookie } : {}) },
    ...(payload ? { payload } : {}),
  });

async function restaurant() {
  const { cookie } = await signIn(ctx, `logo-${randomUUID()}@ordorago.test`);
  const orgId = (
    await call("POST", "/v1/organizations", cookie, { name: "Jonas", country: "lt", ...BUSINESS })
  ).json().id as string;
  await ctx.db
    .update(schema.organizations)
    .set({ reviewStatus: "approved" })
    .where(eq(schema.organizations.id, orgId));
  const branch = (
    await call("POST", `/v1/organizations/${orgId}/branches`, cookie, {
      name: "Center",
      slug: `logo-${randomUUID().slice(0, 8)}`,
      timezone: "Europe/Vilnius",
      pickupText: "Counter",
      defaultLocale: "lt",
      settings: { languages: ["lt"] },
    })
  ).json().id as string;
  const code = await ensureCounterCode(ctx.db, branch);
  const url = `/v1/organizations/${orgId}/logo`;
  return {
    cookie,
    orgId,
    url,
    plan: (values: Partial<typeof schema.organizations.$inferInsert>) =>
      ctx.db.update(schema.organizations).set(values).where(eq(schema.organizations.id, orgId)),
    send: (png: Buffer | null, as = cookie) =>
      call("POST", url, as, { png: png && png.toString("base64") }),
    shown: async () =>
      (await call("GET", `/v1/public/branches/${code}`)).json().logoUrl as string | null,
  };
}

describe("the restaurant's own logo", () => {
  it("customers see it, and a new picture has a new address", async () => {
    const r = await restaurant();
    await r.plan({ plan: "own" });
    const first = await r.send(picture(10));
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().url).toBe(`data:image/png;base64,${picture(10).toString("base64")}`);
    const url = (await r.shown()) as string;
    const file = await call("GET", new URL(url).pathname);
    expect(file.rawPayload.equals(picture(10))).toBe(true);
    expect(file.headers).toMatchObject({
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
      "cross-origin-resource-policy": "cross-origin",
    });
    await r.send(picture(20));
    expect(await r.shown()).not.toBe(url);
    expect((await call("GET", new URL(url).pathname)).statusCode).toBe(404);
    // Taken away
    expect((await r.send(null)).json()).toEqual({ url: null, allowed: true });
    expect(await r.shown()).toBeNull();
  });

  it("is part of Personalised: chosen for the free days, gone when the plan ends", async () => {
    const r = await restaurant();
    const no = await r.send(picture(10));
    expect([no.statusCode, no.json().code]).toEqual([403, "plan_needed"]);

    const soon = new Date(Date.now() + 60_000);
    await r.plan({ plan: "trial", trialEndsAt: soon });
    await ctx.db.insert(schema.billing).values({
      orgId: r.orgId,
      plan: "own",
      term: "month",
      chosenAt: new Date(),
      freeDays: true,
    });
    expect((await r.send(picture(10))).statusCode).toBe(200);
    expect(await r.shown()).toContain("/v1/public/logos/");
    const file = new URL((await r.shown()) as string).pathname;
    expect((await call("GET", file)).statusCode).toBe(200);
    // Nothing is public before we approve the restaurant
    await r.plan({ reviewStatus: "pending" });
    expect((await call("GET", file)).statusCode).toBe(404);
    await r.plan({ reviewStatus: "approved" });
    // The free days are over and nothing was paid
    await r.plan({ trialEndsAt: new Date(Date.now() - 1000) });
    expect(await r.shown()).toBeNull();
    expect((await call("GET", file)).statusCode).toBe(404);
    // Paid: back, without sending it again
    await r.plan({ plan: "own" });
    expect(await r.shown()).toContain("/v1/public/logos/");
    await r.plan({ plan: "free" });
    expect(await r.shown()).toBeNull();
    expect((await r.send(null)).statusCode).toBe(200);
  });

  it("takes one plain picture and nothing else", async () => {
    const r = await restaurant();
    await r.plan({ plan: "own" });
    const page = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>`.repeat(3),
    );
    const res = await r.send(page);
    expect([res.statusCode, res.json().code]).toEqual([400, "not_a_logo"]);
    // Another file where the picture should be, or more of it than its pixels
    for (const inside of [Buffer.from("PK another file"), deflateSync(Buffer.alloc(500_000))]) {
      expect((await r.send(picture(10, undefined, inside))).json().code).toBe("not_a_logo");
    }
    expect((await call("POST", r.url, r.cookie, { png: "not base64!" })).statusCode).toBe(400);
    expect((await r.send(Buffer.alloc(400 * 1024))).statusCode).toBeGreaterThanOrEqual(400);
    expect(await r.shown()).toBeNull();
    // A picture with a page hidden behind it: only the picture is kept
    await r.send(picture(10, Buffer.from("<script>alert(1)</script>")));
    const kept = await call("GET", new URL((await r.shown()) as string).pathname);
    expect(kept.rawPayload.equals(picture(10))).toBe(true);
  });

  it("only its owner can change it", async () => {
    const r = await restaurant();
    await r.plan({ plan: "own" });
    const { cookie: stranger } = await signIn(ctx, `other-${randomUUID()}@ordorago.test`);
    expect((await r.send(picture(10), stranger)).statusCode).toBe(404);
    expect((await call("GET", r.url, stranger)).statusCode).toBe(404);
    expect((await call("POST", r.url, undefined, { png: null })).statusCode).toBe(401);
    expect((await call("GET", "/v1/public/logos/nothing.png")).statusCode).toBe(404);
    expect((await call("GET", `/v1/public/logos/${randomUUID()}.png`)).statusCode).toBe(404);
  });
});
