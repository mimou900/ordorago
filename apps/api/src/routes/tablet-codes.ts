// Connecting a tablet with a code (docs/design/restaurant-area.html, "Connect your tablet"): the
// owner sees 6 digits, the tablet types them, and nobody signs in on a shared device.
//
// Six digits are only a million values and the tablet is not signed in, so a code works once,
// for 10 minutes, and guessing is capped twice: 10 tries per network address, and 50 wrong
// codes an hour from everywhere together. The QR code also carries a long secret no one can
// guess: with it a tablet still connects when strangers have used up the shared 50. Making a
// new code ends the location's last one.
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { eq, schema, type Database } from "@ordorago/db";
import type { FastifyInstance, FastifyRequest, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canEditBranch, type Membership } from "../authz.ts";
import type { Counters } from "../counter.ts";
import { stillThere } from "../delete-restaurant.ts";
import { ApiError } from "../errors.ts";
import type { Live } from "../live/index.ts";
import { requireApprovedBranch, restaurantPending } from "../review.ts";
import { callerOf, hashDeviceKey, newDeviceKey } from "../session.ts";
import type { ShortLived } from "../short-lived.ts";
import { manageableBranch } from "./devices.ts";
import { addressGroup } from "./public.ts";

// Chance that guessing all hour hits something: 50 x codes waiting / 1,000,000, so 0.05 % with
// ten restaurants connecting a tablet at that moment. A tablet joined that way shows in the
// owner's list of screens, where it can be removed. Longer codes if this ever gets busy.
export const TABLET_CODE_SECONDS = 600;
export const WRONG_TABLET_CODES_PER_HOUR = 50;
const HOUR_MS = 60 * 60_000;

const mode = z.enum(["queue", "counter", "order_qr"]);
const branchParams = z.object({ branchId: z.uuid() });
/** The name is what the owner's list of screens will call it. */
const makeBody = z.strictObject({ name: z.string().trim().min(1).max(60), mode });
const useBody = z.strictObject({
  code: z.string().regex(/^\d{6}$/),
  /** Only from the scanned QR code. */
  secret: z
    .string()
    .regex(/^[\w-]{16}$/)
    .optional(),
});

interface Waiting {
  branchId: string;
  userId: string;
  name: string;
  mode: z.infer<typeof mode>;
  secret: string;
}

const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function tabletCodeRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    signedIn: onRequestHookHandler;
    counters: Counters;
    store: ShortLived;
    live: Live;
    /** Refuses browsers on other websites. */
    fromWebApp: (request: FastifyRequest) => Promise<void>;
    wrongPerHour?: number;
  },
) {
  const { db, signedIn, counters, store, live, fromWebApp } = deps;
  const wrongPerHour = deps.wrongPerHour ?? WRONG_TABLET_CODES_PER_HOUR;
  const r = app.withTypeProvider<ZodTypeProvider>();
  const keyOf = (code: string) => `tablet-code:${code}`;

  /** One live code for each location. */
  async function endLastCode(branchId: string) {
    const last = await store.take<{ code: string }>(`tablet-branch:${branchId}`);
    if (!last) return;
    const seen = await store.get<Waiting>(keyOf(last.code));
    // A used code's digits may belong to another restaurant by now
    if (seen?.value.branchId === branchId) await store.remove(keyOf(last.code), seen);
  }

  /** The membership may have gone in the minutes since the code was made. */
  async function stillManages(waiting: Waiting) {
    const [branch] = await db
      .select()
      .from(schema.branches)
      .where(eq(schema.branches.id, waiting.branchId));
    const memberships: Membership[] = await db
      .select({
        orgId: schema.memberships.orgId,
        role: schema.memberships.role,
        branchIds: schema.memberships.branchIds,
      })
      .from(schema.memberships)
      .where(eq(schema.memberships.userId, waiting.userId));
    return branch !== undefined && canEditBranch(memberships, branch);
  }

  r.post(
    "/v1/branches/:branchId/tablet-codes",
    {
      onRequest: signedIn,
      schema: { params: branchParams, body: makeBody },
      config: { rateLimit: { max: 20, timeWindow: "10 minutes" } },
    },
    async (request, reply) => {
      const caller = callerOf(request);
      const branch = await manageableBranch(db, caller.memberships, request.params.branchId);
      const waiting: Waiting = {
        branchId: branch.id,
        userId: caller.userId,
        name: request.body.name,
        mode: request.body.mode,
        secret: randomBytes(12).toString("base64url"),
      };
      await endLastCode(branch.id);
      for (let tries = 0; tries < 5; tries += 1) {
        const code = String(randomInt(1_000_000)).padStart(6, "0");
        if (await store.swap(keyOf(code), null, waiting, TABLET_CODE_SECONDS)) {
          await store.swap(`tablet-branch:${branch.id}`, null, { code }, TABLET_CODE_SECONDS);
          return reply.status(201).send({
            code,
            secret: waiting.secret,
            expiresAt: new Date(Date.now() + TABLET_CODE_SECONDS * 1000),
          });
        }
      }
      throw new ApiError(503, "try_again", "No free code right now. Try again.");
    },
  );

  /** The tablet's side. The key is in this answer only; the tablet keeps it. */
  r.post(
    "/v1/public/tablet-codes/use",
    {
      onRequest: fromWebApp,
      schema: { body: useBody },
      config: {
        rateLimit: {
          max: 10,
          timeWindow: "10 minutes",
          hook: "preHandler",
          keyGenerator: (request) => addressGroup(request.ip),
        },
      },
    },
    async (request, reply) => {
      // Counted before the code is looked up, so tries sent at the same moment can't slip past;
      // a right code gives its own count back
      const count = await counters.up("tablet-codes-wrong", HOUR_MS);
      const { code, secret } = request.body;
      const scanned =
        secret !== undefined &&
        same((await store.get<Waiting>(keyOf(code)))?.value.secret ?? "", secret);
      if (!scanned && count.hits > wrongPerHour) {
        await counters.down("tablet-codes-wrong", count);
        throw new ApiError(429, "rate_limited", "Too many wrong codes. Try again later.");
      }
      const waiting = await store.take<Waiting>(keyOf(code));
      if (!waiting) throw new ApiError(404, "code_unknown", "That code doesn't work.");
      await counters.down("tablet-codes-wrong", count);
      if (!(await stillManages(waiting))) {
        throw new ApiError(404, "code_unknown", "That code doesn't work.");
      }
      await requireApprovedBranch(db, waiting.branchId);
      const key = newDeviceKey();
      await db.transaction(async (tx) => {
        const [branch] = await tx
          .select({ orgId: schema.branches.orgId })
          .from(schema.branches)
          .where(eq(schema.branches.id, waiting.branchId));
        if (!branch) throw new ApiError(404, "code_unknown", "That code doesn't work.");
        const org = await stillThere(tx, branch.orgId);
        if (org.reviewStatus !== "approved") throw restaurantPending();
        await tx.insert(schema.devices).values({
          branchId: waiting.branchId,
          name: waiting.name,
          mode: waiting.mode,
          keyHash: hashDeviceKey(key),
          createdByUserId: waiting.userId,
        });
      });
      // Staff tablets get their "Show QR code" button at once
      if (waiting.mode === "order_qr") await live.publishOrderQr(waiting.branchId);
      return reply.status(201).send({ key, mode: waiting.mode });
    },
  );
}
