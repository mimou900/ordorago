// The plan an owner pays for (decision 71): owners only, outsiders learn nothing (404).
import { eq, schema, type Database } from "@ordorago/db";
import { PAID_PLANS, TERMS } from "@ordorago/shared/plan";
import type { FastifyInstance, FastifyRequest, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canEditOrganization } from "../authz.ts";
import type { Billing } from "../billing.ts";
import { ApiError, forbidden, notFound } from "../errors.ts";
import { isRefused, restaurantPending } from "../review.ts";
import { callerOf } from "../session.ts";
import { signedByStripe } from "../stripe.ts";

const eventSchema = z.object({
  id: z.string().max(255),
  type: z.string(),
  livemode: z.boolean(),
  data: z.object({ object: z.record(z.string(), z.unknown()) }),
});
const text = (value: unknown) => (typeof value === "string" ? value : null);

export function billingRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    signedIn: onRequestHookHandler;
    billing: Billing;
    webhookSecret: string | undefined;
  },
) {
  const { db, signedIn, billing, webhookSecret } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();
  const params = z.object({ orgId: z.uuid() });
  const owned = (request: FastifyRequest, orgId: string) => {
    const { memberships } = callerOf(request);
    if (!memberships.some((m) => m.orgId === orgId)) throw notFound("Organization not found.");
    if (!canEditOrganization(memberships, orgId)) throw forbidden();
    return orgId;
  };
  // Each of these can open pages at Stripe
  const config = { rateLimit: { max: 20, timeWindow: "10 minutes" } };

  r.get(
    "/v1/organizations/:orgId/billing",
    { onRequest: signedIn, schema: { params } },
    async (request) => {
      const orgId = owned(request, request.params.orgId);
      const state = await billing.read(orgId);
      if (!state.due) return state;
      // An approval while Stripe was away: now it can start
      try {
        await billing.settle(orgId);
      } catch (error) {
        request.log.error({ err: error }, "could not settle the plan");
      }
      return billing.read(orgId);
    },
  );
  r.post(
    "/v1/organizations/:orgId/billing",
    {
      onRequest: signedIn,
      config,
      schema: {
        params,
        body: z
          .object({
            plan: z.enum(PAID_PLANS),
            term: z.enum(TERMS),
            // What their page said: "€0 today", or not
            freeDays: z.boolean(),
          })
          .strict(),
      },
    },
    async (request) => {
      const orgId = owned(request, request.params.orgId);
      // Waiting ones may choose; a refused one has nothing to pay for
      if (await isRefused(db, orgId)) throw restaurantPending();
      return { url: await billing.choose(orgId, request.body) };
    },
  );
  r.post(
    "/v1/organizations/:orgId/billing/cancel",
    { onRequest: signedIn, config, schema: { params } },
    async (request) => {
      const orgId = owned(request, request.params.orgId);
      await billing.cancel(orgId);
      return billing.read(orgId);
    },
  );
  r.post(
    "/v1/organizations/:orgId/billing/portal",
    { onRequest: signedIn, config, schema: { params } },
    async (request) => ({ url: await billing.portal(owned(request, request.params.orgId)) }),
  );

  if (!webhookSecret) return;
  // Its own scope: only here is the body kept as the bytes Stripe signed
  void app.register(async (scope) => {
    scope.removeContentTypeParser("application/json");
    scope.addContentTypeParser(
      "application/json",
      { parseAs: "buffer", bodyLimit: 512 * 1024 },
      (_request, body, done) => done(null, body),
    );
    scope.post(
      "/v1/stripe/webhook",
      { bodyLimit: 512 * 1024, config: { rateLimit: { max: 600, timeWindow: "1 minute" } } },
      async (request) => {
        const signature = request.headers["stripe-signature"];
        const body = request.body;
        if (
          !Buffer.isBuffer(body) ||
          !signedByStripe(body, text(signature) ?? undefined, webhookSecret)
        ) {
          throw new ApiError(400, "bad_signature", "Not signed by Stripe.");
        }
        const event = eventSchema.parse(JSON.parse(body.toString("utf8")));
        // A test event must not touch a real restaurant, nor the other way round
        if (event.livemode !== billing.live) return { received: true };
        const { stripeEvents } = schema;
        const [seen] = await db.select().from(stripeEvents).where(eq(stripeEvents.id, event.id));
        if (seen) return { received: true };
        const object = event.data.object;
        const customer = text(object["customer"]);
        // An error answers 5xx and Stripe sends it again. Doing one twice changes nothing: we
        // always ask Stripe how things stand now, so events may also come in any order
        const intent = text(object["setup_intent"]);
        if (event.type === "checkout.session.completed" && customer && intent) {
          await billing.cardAdded(customer, intent);
        } else if (event.type.startsWith("customer.subscription.") && customer) {
          await billing.customerChanged(customer);
        } else if (event.type === "customer.updated") {
          // Another card, chosen on Stripe's page
          await billing.customerChanged(text(object["id"]) ?? "");
        }
        await db.insert(stripeEvents).values({ id: event.id }).onConflictDoNothing();
        return { received: true };
      },
    );
  });
}
