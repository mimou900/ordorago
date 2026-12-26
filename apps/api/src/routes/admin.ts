// Our own admin page (decision 65, docs/design/admin.html): check restaurants, see them all,
// pause one, give money back or delete one (decision 82), and see that everything runs. Only for the addresses in ADMIN_EMAILS, signed in
// with a code sent there; for everyone else these routes do not exist (404).
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  schema,
  sql,
  type Database,
} from "@ordorago/db";
import { planState } from "@ordorago/shared/plan";
import { FIX_FIELDS } from "@ordorago/shared/schemas";
import { serviceDateFor } from "@ordorago/shared/service-date";
import type { FastifyInstance, FastifyRequest, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Billing } from "../billing.ts";
import { deleteRestaurant } from "../delete-restaurant.ts";
import { notFound } from "../errors.ts";
import type { Mailer } from "../mailer.ts";
import { alreadyDecided, decideReview, listPending, reviewLocale } from "../review.ts";
import { callerOf } from "../session.ts";
import { toLookDto } from "./organizations.ts";

/** A tablet counts as online when it was heard of this recently. */
const ONLINE_MS = 5 * 60_000;
/** Many orders and few scans: customers may not know they can scan (decision 64). */
const FEW_SCANS = { orders: 30, share: 0.2 };
/** Messages waiting longer than this: the worker stopped, and phones do not ring. */
const LATE_MS = 60_000;

export function adminRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    signedIn: onRequestHookHandler;
    mailer: Mailer;
    webUrl: string;
    admins: string[];
    billing: Billing;
  },
) {
  const { db, signedIn, mailer, webUrl, admins, billing } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();
  const params = z.object({ orgId: z.uuid() });

  /** Runs after signedIn. The address was proven with the sign-in code. */
  async function admin(request: FastifyRequest) {
    const [user] = await db
      .select({ email: schema.user.email, verified: schema.user.emailVerified })
      .from(schema.user)
      .where(eq(schema.user.id, callerOf(request).userId));
    if (!user?.verified || !admins.includes(user.email.toLowerCase())) throw notFound("Not found.");
  }
  const onRequest = [signedIn, admin] as onRequestHookHandler[];

  async function pendingOrg(orgId: string) {
    const [org] = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.id, orgId));
    if (!org) throw notFound("Organization not found.");
    if (org.reviewStatus !== "pending") throw alreadyDecided();
    return org;
  }

  const ownersOf = (orgIds: string[]) =>
    orgIds.length === 0
      ? Promise.resolve([])
      : db
          .select({ orgId: schema.memberships.orgId, email: schema.user.email })
          .from(schema.memberships)
          .innerJoin(schema.user, eq(schema.user.id, schema.memberships.userId))
          .where(
            and(eq(schema.memberships.role, "owner"), inArray(schema.memberships.orgId, orgIds)),
          );

  /** Restaurants waiting for us, and those we asked to correct something (`fix`). */
  r.get("/v1/admin/to-check", { onRequest }, async () => {
    const pending = await listPending(db);
    const earlierIds = pending.flatMap((o) => o.earlierOrgId ?? o.similarOrgId ?? []);
    const names = earlierIds.length
      ? await db
          .select({ id: schema.organizations.id, name: schema.organizations.name })
          .from(schema.organizations)
          .where(inArray(schema.organizations.id, earlierIds))
      : [];
    const nameOf = (id: string | null) => names.find((n) => n.id === id)?.name ?? null;
    return pending.map((o) => ({
      id: o.id,
      name: o.name,
      country: o.country,
      look: toLookDto(o),
      address: o.address,
      websiteUrl: o.websiteUrl,
      phone: o.phone,
      companyNumber: o.companyNumber,
      submittedAt: o.submittedAt?.toISOString() ?? null,
      owners: o.owners,
      /** The name of an earlier account of the same restaurant, and of one that looks like it. */
      earlier: nameOf(o.earlierOrgId),
      similar: nameOf(o.similarOrgId),
      newOwner: o.newOwnerAt !== null,
      fix: o.fixAsked,
    }));
  });

  /** Every restaurant we approved, with today's orders. */
  r.get("/v1/admin/restaurants", { onRequest }, async () => {
    const now = new Date();
    const orgs = await db
      .select()
      .from(schema.organizations)
      .where(eq(schema.organizations.reviewStatus, "approved"))
      .orderBy(desc(schema.organizations.reviewedAt), schema.organizations.id);
    const branches = await db
      .select({
        id: schema.branches.id,
        orgId: schema.branches.orgId,
        timezone: schema.branches.timezone,
      })
      .from(schema.branches);
    const orders = await db
      .select({
        branchId: schema.orders.branchId,
        serviceDate: schema.orders.serviceDate,
        all: count(),
        scanned: count(schema.orders.confirmedAt),
      })
      .from(schema.orders)
      .where(gte(schema.orders.createdAt, new Date(now.getTime() - 36 * 60 * 60_000)))
      .groupBy(schema.orders.branchId, schema.orders.serviceDate);
    const tablets = await db
      .select({ branchId: schema.devices.branchId, n: count() })
      .from(schema.devices)
      .where(
        and(
          isNull(schema.devices.revokedAt),
          gte(schema.devices.lastSeenAt, new Date(now.getTime() - ONLINE_MS)),
        ),
      )
      .groupBy(schema.devices.branchId);
    const owners = await ownersOf(orgs.map((o) => o.id));
    return orgs.map((o) => {
      const mine = branches.filter((b) => b.orgId === o.id);
      const today = mine.flatMap((b) =>
        orders.filter(
          (row) => row.branchId === b.id && row.serviceDate === serviceDateFor(b.timezone, now),
        ),
      );
      const total = today.reduce((n, row) => n + row.all, 0);
      const scanned = today.reduce((n, row) => n + row.scanned, 0);
      const { plan, daysLeft } = planState(o, now);
      return {
        id: o.id,
        name: o.name,
        country: o.country,
        look: toLookDto(o),
        phone: o.phone,
        owners: owners.filter((m) => m.orgId === o.id).map((m) => m.email),
        plan,
        daysLeft,
        paused: o.pausedAt !== null,
        branches: mine.length,
        orders: total,
        scanned,
        fewScans: total >= FEW_SCANS.orders && scanned < total * FEW_SCANS.share,
        tablets: mine.reduce(
          (n, b) => n + (tablets.find((row) => row.branchId === b.id)?.n ?? 0),
          0,
        ),
      };
    });
  });

  /** Only what we measure: nothing here says "fine" without having looked (rule 10). */
  r.get("/v1/admin/health", { onRequest }, async () => {
    const started = performance.now();
    await db.execute(sql`select 1`);
    const databaseMs = Math.max(1, Math.round(performance.now() - started));
    const [order] = await db
      .select({ at: sql<string | null>`max(${schema.orders.createdAt})` })
      .from(schema.orders);
    const [alert] = await db
      .select({ at: sql<string | null>`max(${schema.notifications.updatedAt})` })
      .from(schema.notifications)
      .where(eq(schema.notifications.status, "provider_accepted"));
    const [waiting] = await db
      .select({ at: sql<string | null>`min(${schema.outbox.createdAt})` })
      .from(schema.outbox)
      .where(isNull(schema.outbox.processedAt));
    const iso = (at: string | null | undefined) => (at ? new Date(at).toISOString() : null);
    const oldest = iso(waiting?.at);
    return {
      databaseMs,
      lastOrderAt: iso(order?.at),
      lastAlertAt: iso(alert?.at),
      /** Messages to phones leave on time. */
      alertsOnTime: oldest === null || Date.now() - Date.parse(oldest) < LATE_MS,
    };
  });

  r.post(
    "/v1/admin/organizations/:orgId/decide",
    {
      onRequest,
      schema: {
        params,
        body: z.object({
          decision: z.enum(["approved", "rejected"]),
          newOwner: z.boolean().default(false),
          submittedAt: z.string().nullable(),
        }),
      },
    },
    async (request) => {
      const { orgId } = request.params;
      await pendingOrg(orgId);
      const { decision, newOwner, submittedAt } = request.body;
      const result = await decideReview({
        db,
        mailer,
        webUrl,
        orgId,
        decision,
        newOwner,
        onlyPending: true,
        seenAt: submittedAt,
        settle: billing.settle,
        emailFailed: (err) => request.log.error({ err, orgId }, "decision email not sent"),
      });
      if (result && !result.settled)
        request.log.error({ orgId }, "decided, but not settled at Stripe");
      request.log.info({ orgId, decision, by: callerOf(request).userId }, "restaurant decided");
      return {
        reviewStatus: result?.org.reviewStatus,
        plan: result?.org.plan,
        emailed: result?.emailed === result?.owners,
        settled: result?.settled ?? true,
      };
    },
  );

  r.post(
    "/v1/admin/organizations/:orgId/ask-fix",
    {
      onRequest,
      schema: { params, body: z.object({ fields: z.array(z.enum(FIX_FIELDS)).min(1).max(4) }) },
    },
    async (request) => {
      const { orgId } = request.params;
      await pendingOrg(orgId);
      const fields = FIX_FIELDS.filter((f) => request.body.fields.includes(f));
      const [org] = await db
        .update(schema.organizations)
        .set({ fixAsked: fields, updatedAt: new Date() })
        .where(
          and(eq(schema.organizations.id, orgId), eq(schema.organizations.reviewStatus, "pending")),
        )
        .returning();
      // Decided at the same moment: nobody is asked to correct anything
      if (!org) throw alreadyDecided();
      request.log.info({ orgId, fields, by: callerOf(request).userId }, "correction asked");
      let emailed = true;
      for (const { email } of await ownersOf([orgId])) {
        try {
          await mailer.sendFixRequest({
            to: email,
            locale: reviewLocale(org.country),
            orgName: org.name,
            fields,
            url: `${new URL(webUrl).origin}/owner`,
          });
        } catch (err) {
          emailed = false;
          request.log.error({ err, orgId }, "correction email not sent");
        }
      }
      return { fix: fields, emailed };
    },
  );

  /** Paused: no new orders. Orders already open can be finished, and phones still ring. */
  r.post(
    "/v1/admin/organizations/:orgId/pause",
    { onRequest, schema: { params, body: z.object({ paused: z.boolean() }) } },
    async (request) => {
      const { orgId } = request.params;
      const { paused } = request.body;
      const [org] = await db
        .update(schema.organizations)
        .set({ pausedAt: paused ? new Date() : null, updatedAt: new Date() })
        .where(
          and(
            eq(schema.organizations.id, orgId),
            eq(schema.organizations.reviewStatus, "approved"),
          ),
        )
        .returning({ id: schema.organizations.id });
      if (!org) throw notFound("Organization not found.");
      request.log.info({ orgId, paused, by: callerOf(request).userId }, "restaurant paused");
      return { paused };
    },
  );

  r.get(
    "/v1/admin/organizations/:orgId/payments",
    { onRequest, schema: { params } },
    async (request) => ({ payments: await billing.payments(request.params.orgId) }),
  );

  /** Gives money back to the card it came from. It can't be undone: the page asks first. */
  r.post(
    "/v1/admin/organizations/:orgId/refund",
    {
      onRequest,
      schema: {
        params,
        body: z.object({
          // Goes into Stripe's address: an id and nothing else
          payment: z.string().regex(/^(ch|py)_[A-Za-z0-9]{1,250}$/),
          cents: z.int().min(0),
          stop: z.boolean(),
        }),
      },
    },
    async (request) => {
      const { orgId } = request.params;
      const what = { orgId, ...request.body, by: callerOf(request).userId };
      // Before too: the money may go back and the next step fail
      request.log.warn(what, "refund asked");
      await billing.refund(orgId, request.body);
      request.log.warn(what, "payment refunded");
      return { refunded: true };
    },
  );

  /** For good. The name is typed to confirm, and checked here too. */
  r.post(
    "/v1/admin/organizations/:orgId/delete",
    { onRequest, schema: { params, body: z.object({ name: z.string().min(1).max(200) }) } },
    async (request) => {
      const { orgId } = request.params;
      await deleteRestaurant({ db, billing, orgId, name: request.body.name, admins });
      request.log.warn({ orgId, by: callerOf(request).userId }, "restaurant deleted");
      return { deleted: true };
    },
  );
}
