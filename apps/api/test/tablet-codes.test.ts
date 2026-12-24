// Connecting a tablet with a code: who may make one, that it works once, for one branch and for
// ten minutes, and that guessing is capped.
import { eq, schema, sql } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BUSINESS,
  WEB_URL,
  approveOrg,
  buildTestApp,
  freshIp,
  signIn,
  type TestContext,
} from "./helpers.ts";

let ctx: TestContext;
let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => {
  ctx = await buildTestApp();
  s = await setup();
});
afterAll(async () => {
  await ctx.close();
});

const unique = () => Math.random().toString(36).slice(2, 10);
const send = (
  url: string,
  payload: object,
  o: { cookie?: string; ip?: string; on?: TestContext } = {},
) =>
  (o.on ?? ctx).app.inject({
    method: "POST",
    url,
    remoteAddress: o.ip ?? freshIp(),
    headers: { origin: WEB_URL, ...(o.cookie ? { cookie: o.cookie } : {}) },
    payload,
  });

async function setup() {
  const owner = await signIn(ctx, `owner-${unique()}@example.com`);
  const create = async (approved: boolean) => {
    const org = (
      await send("/v1/organizations", { ...BUSINESS, name: "K", country: "lt" }, owner)
    ).json();
    if (approved) await approveOrg(ctx, org.id);
    const branch = (
      await send(
        `/v1/organizations/${org.id}/branches`,
        {
          name: "Vilnius",
          slug: `v-${unique()}`,
          timezone: "Europe/Vilnius",
          defaultLocale: "lt",
          pickupText: "Prie prekystalio",
          settings: { languages: ["lt"], numberFormat: { kind: "range", min: 1, max: 999 } },
        },
        owner,
      )
    ).json();
    return { orgId: org.id as string, branchId: branch.id as string };
  };
  const open = await create(true);
  const waiting = await create(false);
  const manager = await signIn(ctx, `manager-${unique()}@example.com`);
  const staff = await signIn(ctx, `staff-${unique()}@example.com`);
  await ctx.db.insert(schema.memberships).values([
    { userId: manager.userId, orgId: open.orgId, role: "manager", branchIds: [open.branchId] },
    { userId: staff.userId, orgId: open.orgId, role: "staff", branchIds: [open.branchId] },
  ]);
  return { owner, manager, staff, open, waiting };
}

const make = (cookie?: string, branchId = s.open.branchId, on = ctx) =>
  send(
    `/v1/branches/${branchId}/tablet-codes`,
    { name: "Kitchen", mode: "queue" },
    { on, ...(cookie ? { cookie } : {}) },
  );
const use = (code: string, o: { ip?: string; on?: TestContext; secret?: string } = {}) =>
  send("/v1/public/tablet-codes/use", { code, ...(o.secret ? { secret: o.secret } : {}) }, o);

describe("connecting a tablet with a code", () => {
  it("the owner's code gives the tablet its own key, once", async () => {
    const made = await make(s.owner.cookie);
    expect(made.statusCode, made.body).toBe(201);
    const { code } = made.json();
    expect(code).toMatch(/^\d{6}$/);
    const used = await use(code);
    expect(used.statusCode, used.body).toBe(201);
    expect(used.json()).toMatchObject({ mode: "queue" });
    const me = await ctx.app.inject({
      method: "GET",
      url: "/v1/device",
      headers: { authorization: `Device ${used.json().key}` },
    });
    expect(me.json()).toMatchObject({
      device: { name: "Kitchen", mode: "queue" },
      branch: { id: s.open.branchId },
    });
    expect((await use(code)).json()).toMatchObject({ code: "code_unknown" });
  });

  it("two tablets typing it at the same moment: only one connects", async () => {
    const { code } = (await make(s.manager.cookie)).json();
    const answers = await Promise.all([use(code), use(code), use(code)]);
    expect(answers.map((a) => a.statusCode).sort()).toEqual([201, 404, 404]);
  });

  it("only owners and the location's manager, once the restaurant is approved", async () => {
    expect((await make()).statusCode).toBe(401);
    expect((await make(s.staff.cookie)).statusCode).toBe(403);
    const stranger = await signIn(ctx, `other-${unique()}@example.com`);
    expect((await make(stranger.cookie)).statusCode).toBe(404);
    expect((await make(s.owner.cookie, s.waiting.branchId)).statusCode).toBe(403);
  });

  it("an old code, or one from someone who no longer manages the place, connects nothing", async () => {
    const old = (await make(s.owner.cookie)).json();
    await ctx.db
      .update(schema.shortLived)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(sql`${schema.shortLived.key} like ${`%tablet-code:${old.code}`}`);
    expect((await use(old.code)).statusCode).toBe(404);

    const manager = await signIn(ctx, `gone-${unique()}@example.com`);
    await ctx.db.insert(schema.memberships).values({
      userId: manager.userId,
      orgId: s.open.orgId,
      role: "manager",
      branchIds: [s.open.branchId],
    });
    const { code } = (await make(manager.cookie)).json();
    await ctx.db.delete(schema.memberships).where(eq(schema.memberships.userId, manager.userId));
    expect((await use(code)).statusCode).toBe(404);
  });

  it("a new code ends the location's last one", async () => {
    const first = (await make(s.owner.cookie)).json();
    const second = (await make(s.manager.cookie)).json();
    expect((await use(first.code)).statusCode).toBe(404);
    expect((await use(second.code)).statusCode).toBe(201);
  });

  it("a restaurant refused in the meantime connects nothing", async () => {
    const { code } = (await make(s.owner.cookie)).json();
    const status = (reviewStatus: "approved" | "rejected") =>
      ctx.db
        .update(schema.organizations)
        .set({ reviewStatus })
        .where(eq(schema.organizations.id, s.open.orgId));
    await status("rejected");
    try {
      expect((await use(code)).statusCode).toBe(403);
    } finally {
      await status("approved");
    }
  });

  it("another website cannot send a code", async () => {
    const { code } = (await make(s.owner.cookie)).json();
    const answer = await ctx.app.inject({
      method: "POST",
      url: "/v1/public/tablet-codes/use",
      remoteAddress: freshIp(),
      headers: { origin: "https://example.com" },
      payload: { code },
    });
    expect(answer.statusCode).toBe(403);
  });

  it("refuses anything but 6 digits", async () => {
    for (const code of ["12345", "1234567", "12345a", ""]) {
      expect((await use(code)).statusCode).toBe(400);
    }
  });

  it("one address gets 10 tries, and everyone together a fixed number of wrong ones", async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i += 1) expect((await use("000000", { ip })).statusCode).toBe(404);
    expect((await use("000000", { ip })).statusCode).toBe(429);

    const small = await buildTestApp({ wrongTabletCodesPerHour: 3 });
    try {
      for (let i = 0; i < 3; i += 1) {
        expect((await use("000000", { on: small })).statusCode).toBe(404);
      }
      expect((await use("000000", { on: small })).statusCode).toBe(429);

      // Strangers used up the shared tries: typing has to wait, scanning the QR code still works
      const { code, secret } = (await make(s.owner.cookie, s.open.branchId, small)).json();
      expect((await use(code, { on: small })).statusCode).toBe(429);
      expect((await use(code, { on: small, secret: "A".repeat(16) })).statusCode).toBe(429);
      expect((await use(code, { on: small, secret })).statusCode).toBe(201);
    } finally {
      await small.close();
    }
  });
});
