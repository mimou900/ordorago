// Manager invitations (Task 18c): who may invite, the email, accepting only as the invited
// address and only once, cancel, remove, and the daily limit.
import { eq, schema } from "@ordorago/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INVITATIONS_PER_DAY } from "../src/routes/invitations.ts";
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
beforeAll(async () => {
  ctx = await buildTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const unique = () => Math.random().toString(36).slice(2, 10);

function call(
  method: "GET" | "POST",
  url: string,
  options: { cookie?: string; payload?: unknown; origin?: string | null } = {},
) {
  const origin = options.origin === undefined ? WEB_URL : options.origin;
  return ctx.app.inject({
    method,
    url,
    remoteAddress: freshIp(),
    headers: {
      ...(origin ? { origin } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    ...(options.payload === undefined ? {} : { payload: options.payload as object }),
  });
}

async function setup() {
  const ownerEmail = `owner-${unique()}@example.com`;
  const owner = await signIn(ctx, ownerEmail);
  const org = (
    await call("POST", "/v1/organizations", {
      cookie: owner.cookie,
      payload: { ...BUSINESS, name: "Kepykla", country: "lt" },
    })
  ).json();
  await approveOrg(ctx, org.id);
  const newBranch = async (name: string) =>
    (
      await call("POST", `/v1/organizations/${org.id}/branches`, {
        cookie: owner.cookie,
        payload: {
          name,
          slug: `${name.toLowerCase()}-${unique()}`,
          timezone: "Europe/Vilnius",
          defaultLocale: "lt",
          pickupText: "Prie prekystalio",
          settings: { languages: ["lt", "en"], numberFormat: { kind: "range", min: 1, max: 999 } },
        },
      })
    ).json();
  const branchA = await newBranch("Vilnius");
  const branchB = await newBranch("Kaunas");
  const manager = await signIn(ctx, `manager-${unique()}@example.com`);
  const staff = await signIn(ctx, `staff-${unique()}@example.com`);
  await ctx.db.insert(schema.memberships).values([
    { userId: manager.userId, orgId: org.id, role: "manager", branchIds: [branchA.id] },
    { userId: staff.userId, orgId: org.id, role: "staff", branchIds: [branchA.id] },
  ]);
  return { owner, ownerEmail, org, manager, staff, branchA, branchB };
}

let s: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => {
  s = await setup();
});

/** Invites `email` to branch A as the owner; returns the invitation and its link's token. */
async function invite(email: string, branchId = s.branchA.id) {
  const before = ctx.invitationsSent.length;
  const res = await call("POST", `/v1/branches/${branchId}/invitations`, {
    cookie: s.owner.cookie,
    payload: { email },
  });
  expect(res.statusCode, res.body).toBe(201);
  const mail = ctx.invitationsSent[before];
  if (!mail) throw new Error("no invitation email");
  const token = new URL(mail.url).pathname.split("/").at(-1) as string;
  return { invitation: res.json() as { id: string }, token, mail };
}

const accept = (token: string, cookie: string) =>
  call("POST", `/v1/invitations/${token}/accept`, { cookie });

describe("inviting", () => {
  it("the owner invites by email; the email names the inviter and links to the web app", async () => {
    const email = `Greta-${unique()}@Example.com`;
    const { mail, token } = await invite(`  ${email} `);
    expect(mail).toMatchObject({
      to: email.toLowerCase(),
      locale: "lt",
      inviterEmail: s.ownerEmail,
      branchName: "Vilnius",
      orgName: "Kepykla",
      validDays: 7,
    });
    expect(mail.url).toMatch(new RegExp(`^${WEB_URL}/invite/[A-Za-z0-9_-]{43}$`));
    // Only a hash of the token is stored
    const rows = await ctx.db.select().from(schema.invitations);
    expect(JSON.stringify(rows)).not.toContain(token);
    const list = (
      await call("GET", `/v1/branches/${s.branchA.id}/managers`, { cookie: s.owner.cookie })
    ).json();
    expect(list.canInvite).toBe(true);
    expect(list.invitations.map((i: { email: string }) => i.email)).toContain(email.toLowerCase());
    expect(JSON.stringify(list)).not.toContain(token);
  });

  it("managers see the list but can't invite, cancel or remove; staff and outsiders see nothing", async () => {
    const list = await call("GET", `/v1/branches/${s.branchA.id}/managers`, {
      cookie: s.manager.cookie,
    });
    expect(list.json().canInvite).toBe(false);
    const asManager = await call("POST", `/v1/branches/${s.branchA.id}/invitations`, {
      cookie: s.manager.cookie,
      payload: { email: `x-${unique()}@example.com` },
    });
    expect(asManager.statusCode).toBe(403);
    expect(
      (await call("GET", `/v1/branches/${s.branchA.id}/managers`, { cookie: s.staff.cookie }))
        .statusCode,
    ).toBe(403);
    const outsider = await signIn(ctx, `out-${unique()}@example.com`);
    expect(
      (
        await call("POST", `/v1/branches/${s.branchA.id}/invitations`, {
          cookie: outsider.cookie,
          payload: { email: `y-${unique()}@example.com` },
        })
      ).statusCode,
    ).toBe(404);
    const { invitation } = await invite(`z-${unique()}@example.com`);
    expect(
      (await call("POST", `/v1/invitations/${invitation.id}/cancel`, { cookie: s.manager.cookie }))
        .statusCode,
    ).toBe(403);
  });

  it("refuses a manager or owner already there, and a second invitation within a day", async () => {
    const managerEmail = (
      await ctx.db.select().from(schema.user).where(eq(schema.user.id, s.manager.userId))
    )[0]?.email as string;
    for (const email of [managerEmail.toUpperCase(), s.ownerEmail]) {
      const res = await call("POST", `/v1/branches/${s.branchA.id}/invitations`, {
        cookie: s.owner.cookie,
        payload: { email },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().code).toBe("already_member");
    }
    // The same manager may be invited to another branch
    expect((await invite(managerEmail, s.branchB.id)).mail.to).toBe(managerEmail);
    const email = `twice-${unique()}@example.com`;
    await invite(email);
    const again = await call("POST", `/v1/branches/${s.branchA.id}/invitations`, {
      cookie: s.owner.cookie,
      payload: { email },
    });
    expect(again.json().code).toBe("already_invited");
  });

  it("refuses something that isn't an email address", async () => {
    for (const email of ["", "not-an-email", "a@b", `${"x".repeat(250)}@example.com`]) {
      const res = await call("POST", `/v1/branches/${s.branchA.id}/invitations`, {
        cookie: s.owner.cookie,
        payload: { email },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it("needs the web app's origin, like every signed-in write", async () => {
    const res = await call("POST", `/v1/branches/${s.branchA.id}/invitations`, {
      cookie: s.owner.cookie,
      origin: "https://evil.example",
      payload: { email: `e-${unique()}@example.com` },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("the invitation page and accepting", () => {
  it("the link shows who invited whom to manage what, before signing in", async () => {
    const email = `look-${unique()}@example.com`;
    const { token } = await invite(email);
    const res = await call("GET", `/v1/public/invitations/${token}`, { origin: null });
    expect(res.json()).toEqual({
      email,
      branchName: "Vilnius",
      orgName: "Kepykla",
      inviterName: expect.any(String),
    });
  });

  it("only the invited address can accept, once; it becomes manager of that branch only", async () => {
    const email = `greta-${unique()}@example.com`;
    const { token } = await invite(email);
    const someoneElse = await signIn(ctx, `other-${unique()}@example.com`);
    const wrong = await accept(token, someoneElse.cookie);
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json().code).toBe("wrong_account");

    const greta = await signIn(ctx, email);
    const ok = await accept(token, greta.cookie);
    expect(ok.statusCode, ok.body).toBe(200);
    const [membership] = await ctx.db
      .select()
      .from(schema.memberships)
      .where(eq(schema.memberships.userId, greta.userId));
    expect(membership).toMatchObject({ role: "manager", branchIds: [s.branchA.id] });
    // Used: the link no longer works, for anyone
    expect((await accept(token, greta.cookie)).json().code).toBe("invitation_unusable");
    expect(
      (await call("GET", `/v1/public/invitations/${token}`, { origin: null })).statusCode,
    ).toBe(404);
    // The new manager can now see the branch, and only that one
    const branches = (await call("GET", "/v1/branches", { cookie: greta.cookie })).json();
    expect(branches.map((b: { id: string }) => b.id)).toEqual([s.branchA.id]);
  });

  it("a staff member who accepts becomes a manager; a manager gains the branch", async () => {
    const staffEmail = (
      await ctx.db.select().from(schema.user).where(eq(schema.user.id, s.staff.userId))
    )[0]?.email as string;
    const { token } = await invite(staffEmail, s.branchB.id);
    expect((await accept(token, s.staff.cookie)).statusCode).toBe(200);
    const [m] = await ctx.db
      .select()
      .from(schema.memberships)
      .where(eq(schema.memberships.userId, s.staff.userId));
    expect(m?.role).toBe("manager");
    expect(m?.branchIds.sort()).toEqual([s.branchA.id, s.branchB.id].sort());
  });

  it("cancelled, expired and unknown links all answer the same, and accept nothing", async () => {
    const email = `c-${unique()}@example.com`;
    const { invitation, token } = await invite(email);
    expect(
      (await call("POST", `/v1/invitations/${invitation.id}/cancel`, { cookie: s.owner.cookie }))
        .statusCode,
    ).toBe(204);
    const person = await signIn(ctx, email);
    expect((await accept(token, person.cookie)).json().code).toBe("invitation_unusable");

    const later = `e-${unique()}@example.com`;
    const expired = await invite(later);
    await ctx.db
      .update(schema.invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.invitations.id, expired.invitation.id));
    const p2 = await signIn(ctx, later);
    expect((await accept(expired.token, p2.cookie)).json().code).toBe("invitation_unusable");

    for (const t of ["x".repeat(43), "short", expired.token]) {
      const res = await call("GET", `/v1/public/invitations/${t}`, { origin: null });
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe("invitation_unusable");
    }
  });

  it("accepting needs a signed-in person from the web app", async () => {
    const { token } = await invite(`n-${unique()}@example.com`);
    expect((await call("POST", `/v1/invitations/${token}/accept`)).statusCode).toBe(401);
  });
});

describe("removing a manager", () => {
  it("the owner removes them from this branch only; with none left, the membership goes", async () => {
    const email = `two-${unique()}@example.com`;
    const person = await signIn(ctx, email);
    expect((await accept((await invite(email)).token, person.cookie)).statusCode).toBe(200);
    expect(
      (await accept((await invite(email, s.branchB.id)).token, person.cookie)).statusCode,
    ).toBe(200);
    const remove = (branchId: string, cookie = s.owner.cookie) =>
      call("POST", `/v1/branches/${branchId}/managers/${person.userId}/remove`, { cookie });
    expect((await remove(s.branchA.id, s.manager.cookie)).statusCode).toBe(403);
    expect((await remove(s.branchA.id)).statusCode).toBe(204);
    const [after] = await ctx.db
      .select()
      .from(schema.memberships)
      .where(eq(schema.memberships.userId, person.userId));
    expect(after?.branchIds).toEqual([s.branchB.id]);
    expect((await remove(s.branchA.id)).statusCode).toBe(404);
    expect((await remove(s.branchB.id)).statusCode).toBe(204);
    const left = await ctx.db
      .select()
      .from(schema.memberships)
      .where(eq(schema.memberships.userId, person.userId));
    expect(left).toEqual([]);
    // An owner can't be removed this way
    const owner = await call(
      "POST",
      `/v1/branches/${s.branchA.id}/managers/${s.owner.userId}/remove`,
      { cookie: s.owner.cookie },
    );
    expect(owner.statusCode).toBe(404);
  });
});

describe("the daily limit", () => {
  it(`allows ${INVITATIONS_PER_DAY} invitations a day per organization`, async () => {
    const fresh = await setup();
    const post = (email: string) =>
      call("POST", `/v1/branches/${fresh.branchA.id}/invitations`, {
        cookie: fresh.owner.cookie,
        payload: { email },
      });
    for (let i = 0; i < INVITATIONS_PER_DAY; i += 1) {
      expect((await post(`d${i}-${unique()}@example.com`)).statusCode).toBe(201);
    }
    const over = await post(`over-${unique()}@example.com`);
    expect(over.statusCode).toBe(429);
    expect(over.json().code).toBe("invitations_limit");
  });

  it("an owner of many organizations still gets 20 a day in all", async () => {
    const owner = await signIn(ctx, `many-${unique()}@example.com`);
    const branchOfNewOrg = async () => {
      const org = (
        await call("POST", "/v1/organizations", {
          cookie: owner.cookie,
          payload: { ...BUSINESS, name: "Shell", country: "lt" },
        })
      ).json();
      await approveOrg(ctx, org.id);
      return (
        await call("POST", `/v1/organizations/${org.id}/branches`, {
          cookie: owner.cookie,
          payload: {
            name: "B",
            slug: `b-${unique()}`,
            timezone: "Europe/Vilnius",
            defaultLocale: "lt",
            pickupText: "Prie prekystalio",
            settings: { languages: ["lt"], numberFormat: { kind: "range", min: 1, max: 999 } },
          },
        })
      ).json() as { id: string };
    };
    const first = await branchOfNewOrg();
    const second = await branchOfNewOrg();
    const post = (branchId: string) =>
      call("POST", `/v1/branches/${branchId}/invitations`, {
        cookie: owner.cookie,
        payload: { email: `m-${unique()}@example.com` },
      });
    for (let i = 0; i < INVITATIONS_PER_DAY; i += 1) {
      expect((await post(i % 2 ? first.id : second.id)).statusCode).toBe(201);
    }
    const third = await branchOfNewOrg();
    const over = await post(third.id);
    expect(over.statusCode).toBe(429);
    expect(over.json().code).toBe("invitations_limit");
  });
});
