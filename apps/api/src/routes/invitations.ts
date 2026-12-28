// Inviting managers (Task 18c, docs/design/owner-settings.html frames O4 to O6). Owners
// invite someone by email to manage one branch. The link carries a random 256-bit token;
// only its SHA-256 is stored. It works once, for 7 days, and only for the invited address:
// accepting needs a session whose email is that address. Owners can cancel a pending
// invitation and remove a manager; managers can see the list but change nothing.
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull, schema, sql, type Database } from "@ordorago/db";
import type { FastifyBaseLogger, FastifyInstance, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canSeeBranch, type Membership } from "../authz.ts";
import { stillThere } from "../delete-restaurant.ts";
import { ApiError, forbidden, notFound } from "../errors.ts";
import { EMAIL_LOCALES, type EmailLocale, type Mailer } from "../mailer.ts";
import { callerOf } from "../session.ts";
import { requireApprovedOrganization } from "../review.ts";
import { manageableBranch } from "./devices.ts";

export const INVITATION_DAYS = 7;
/** Invitations send email to addresses we don't control: 20 per organization per day. */
export const INVITATIONS_PER_DAY = 20;
/** The same address can be invited again (a new link) after this long. */
const SEND_AGAIN_AFTER_MS = 24 * 60 * 60_000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

type InvitationRow = typeof schema.invitations.$inferSelect;
type BranchRow = typeof schema.branches.$inferSelect;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const usable = (i: InvitationRow, now: Date) =>
  !i.acceptedAt && !i.cancelledAt && i.expiresAt.getTime() > now.getTime();

const toInvitationDto = (i: InvitationRow) => ({
  id: i.id,
  email: i.email,
  createdAt: i.createdAt,
  expiresAt: i.expiresAt,
});

const branchParams = z.object({ branchId: z.uuid() });
const removeParams = z.object({ branchId: z.uuid(), userId: z.string().min(1).max(200) });
const idParams = z.object({ invitationId: z.uuid() });
const tokenParams = z.object({ token: z.string() });
const inviteBody = z.strictObject({
  email: z
    .string()
    .trim()
    .max(254)
    .transform((e) => e.toLowerCase())
    .pipe(z.email()),
});

const unusable = () =>
  new ApiError(404, "invitation_unusable", "This invitation has expired or was already used.");

/** Owners only: invite, cancel, remove. 404 if the branch isn't visible at all. */
function ownerOf(memberships: Membership[], branch: BranchRow) {
  if (!canSeeBranch(memberships, branch)) throw notFound("Branch not found.");
  const role = memberships.find((m) => m.orgId === branch.orgId)?.role;
  if (role !== "owner") throw forbidden();
}

export function invitationRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    signedIn: onRequestHookHandler;
    mailer: Mailer;
    /** Links in emails point at the web app. */
    webUrl: string;
  },
) {
  const { db, signedIn, mailer } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

  const loadBranch = async (branchId: string) => {
    const [branch] = await db
      .select()
      .from(schema.branches)
      .where(eq(schema.branches.id, branchId));
    if (!branch) throw notFound("Branch not found.");
    return branch;
  };

  /** Managers of the branch and invitations still waiting (frame O4). */
  r.get(
    "/v1/branches/:branchId/managers",
    { onRequest: signedIn, schema: { params: branchParams } },
    async (request) => {
      const caller = callerOf(request);
      const branch = await manageableBranch(db, caller.memberships, request.params.branchId);
      const managers = await db
        .select({ userId: schema.user.id, name: schema.user.name, email: schema.user.email })
        .from(schema.memberships)
        .innerJoin(schema.user, eq(schema.user.id, schema.memberships.userId))
        .where(
          and(
            eq(schema.memberships.orgId, branch.orgId),
            eq(schema.memberships.role, "manager"),
            sql`${branch.id} = any(${schema.memberships.branchIds})`,
          ),
        )
        .orderBy(schema.user.email);
      const now = new Date();
      const pending = await db
        .select()
        .from(schema.invitations)
        .where(
          and(
            eq(schema.invitations.branchId, branch.id),
            isNull(schema.invitations.acceptedAt),
            isNull(schema.invitations.cancelledAt),
            gt(schema.invitations.expiresAt, now),
          ),
        )
        .orderBy(schema.invitations.createdAt);
      const role = caller.memberships.find((m) => m.orgId === branch.orgId)?.role;
      return {
        canInvite: role === "owner",
        managers,
        invitations: pending.map(toInvitationDto),
      };
    },
  );

  async function send(
    invitation: InvitationRow,
    token: string,
    branch: BranchRow,
    inviter: { name: string; email: string },
    log: FastifyBaseLogger,
  ) {
    const [org] = await db
      .select({ name: schema.organizations.name })
      .from(schema.organizations)
      .where(eq(schema.organizations.id, branch.orgId));
    const locale: EmailLocale = (EMAIL_LOCALES as readonly string[]).includes(branch.defaultLocale)
      ? (branch.defaultLocale as EmailLocale)
      : "en";
    try {
      await mailer.sendInvitation({
        to: invitation.email,
        url: new URL(`/invite/${token}`, deps.webUrl).toString(),
        locale,
        inviterName: inviter.name || inviter.email,
        inviterEmail: inviter.email,
        branchName: branch.name,
        orgName: org?.name ?? "",
        validDays: INVITATION_DAYS,
      });
    } catch (error) {
      log.error({ err: error }, "invitation email not sent");
      // Nobody got the link: it can't stay pending
      await db
        .update(schema.invitations)
        .set({ cancelledAt: new Date() })
        .where(eq(schema.invitations.id, invitation.id));
      throw new ApiError(502, "email_failed", "The invitation email couldn't be sent.");
    }
  }

  /** Invite someone to manage this branch (owners only). */
  r.post(
    "/v1/branches/:branchId/invitations",
    { onRequest: signedIn, schema: { params: branchParams, body: inviteBody } },
    async (request, reply) => {
      const caller = callerOf(request);
      const branch = await loadBranch(request.params.branchId);
      ownerOf(caller.memberships, branch);
      await requireApprovedOrganization(db, branch.orgId);
      const { email } = request.body;
      const now = new Date();

      // Already an owner of the organization, or a manager of this branch
      const [member] = await db
        .select({ role: schema.memberships.role, branchIds: schema.memberships.branchIds })
        .from(schema.memberships)
        .innerJoin(schema.user, eq(schema.user.id, schema.memberships.userId))
        .where(
          and(
            eq(schema.memberships.orgId, branch.orgId),
            sql`lower(${schema.user.email}) = ${email}`,
          ),
        );
      if (
        member &&
        (member.role === "owner" ||
          (member.role === "manager" && member.branchIds.includes(branch.id)))
      ) {
        throw new ApiError(409, "already_member", "This person already manages this location.");
      }

      const [inviter] = await db
        .select({ name: schema.user.name, email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, caller.userId));
      if (!inviter) throw new ApiError(401, "unauthorized", "Sign in to continue.");

      const token = randomBytes(32).toString("base64url");
      const invitation = await db.transaction(async (tx) => {
        // One invitation at a time per organization and per inviter, so neither daily count
        // can be raced (always in this order: no deadlock)
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`invitations:${branch.orgId}`}))`,
        );
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`invitations-by:${caller.userId}`}))`,
        );
        await stillThere(tx, branch.orgId);
        const [pending] = await tx
          .select()
          .from(schema.invitations)
          .where(
            and(
              eq(schema.invitations.branchId, branch.id),
              eq(schema.invitations.email, email),
              isNull(schema.invitations.acceptedAt),
              isNull(schema.invitations.cancelledAt),
              gt(schema.invitations.expiresAt, now),
            ),
          );
        if (pending && now.getTime() - pending.createdAt.getTime() < SEND_AGAIN_AFTER_MS) {
          throw new ApiError(
            409,
            "already_invited",
            "This address was invited less than a day ago.",
          );
        }
        const [sentToday] = await tx
          .select({ n: count() })
          .from(schema.invitations)
          .where(
            and(
              eq(schema.invitations.orgId, branch.orgId),
              gt(schema.invitations.createdAt, new Date(now.getTime() - 24 * 60 * 60_000)),
            ),
          );
        // Per inviter too, across every organization they own: creating more organizations
        // must not buy more email (anyone can create one)
        const [sentByMe] = await tx
          .select({ n: count() })
          .from(schema.invitations)
          .where(
            and(
              eq(schema.invitations.invitedByUserId, caller.userId),
              gt(schema.invitations.createdAt, new Date(now.getTime() - 24 * 60 * 60_000)),
            ),
          );
        if (
          (sentToday?.n ?? 0) >= INVITATIONS_PER_DAY ||
          (sentByMe?.n ?? 0) >= INVITATIONS_PER_DAY
        ) {
          throw new ApiError(429, "invitations_limit", "Too many invitations today. Try tomorrow.");
        }
        // Sending again: the old link stops working
        if (pending) {
          await tx
            .update(schema.invitations)
            .set({ cancelledAt: now })
            .where(eq(schema.invitations.id, pending.id));
        }
        const [row] = (await tx
          .insert(schema.invitations)
          .values({
            orgId: branch.orgId,
            branchId: branch.id,
            email,
            role: "manager",
            tokenHash: hashToken(token),
            invitedByUserId: caller.userId,
            expiresAt: new Date(now.getTime() + INVITATION_DAYS * 24 * 60 * 60_000),
          })
          .returning()) as [InvitationRow];
        return row;
      });
      await send(invitation, token, branch, inviter, request.log);
      return reply.status(201).send(toInvitationDto(invitation));
    },
  );

  /** Cancel a pending invitation (owners only): its link stops working at once. */
  r.post(
    "/v1/invitations/:invitationId/cancel",
    { onRequest: signedIn, schema: { params: idParams } },
    async (request, reply) => {
      const [invitation] = await db
        .select()
        .from(schema.invitations)
        .where(eq(schema.invitations.id, request.params.invitationId));
      if (!invitation) throw notFound("Invitation not found.");
      ownerOf(callerOf(request).memberships, await loadBranch(invitation.branchId));
      await db
        .update(schema.invitations)
        .set({ cancelledAt: new Date() })
        .where(
          and(
            eq(schema.invitations.id, invitation.id),
            isNull(schema.invitations.acceptedAt),
            isNull(schema.invitations.cancelledAt),
          ),
        );
      return reply.status(204).send();
    },
  );

  /** Remove a manager from this branch (owners only); no other branch is touched. */
  r.post(
    "/v1/branches/:branchId/managers/:userId/remove",
    { onRequest: signedIn, schema: { params: removeParams } },
    async (request, reply) => {
      const branch = await loadBranch(request.params.branchId);
      ownerOf(callerOf(request).memberships, branch);
      const [membership] = await db
        .select()
        .from(schema.memberships)
        .where(
          and(
            eq(schema.memberships.orgId, branch.orgId),
            eq(schema.memberships.userId, request.params.userId),
            eq(schema.memberships.role, "manager"),
          ),
        );
      if (!membership || !membership.branchIds.includes(branch.id)) {
        throw notFound("Manager not found.");
      }
      const where = and(
        eq(schema.memberships.orgId, branch.orgId),
        eq(schema.memberships.userId, membership.userId),
        eq(schema.memberships.role, "manager"),
      );
      // One statement each, so a remove can't undo another remove or an accept in between
      await db.transaction(async (tx) => {
        await tx
          .update(schema.memberships)
          .set({
            branchIds: sql`array_remove(${schema.memberships.branchIds}, ${branch.id}::uuid)`,
          })
          .where(where);
        await tx
          .delete(schema.memberships)
          .where(and(where, sql`cardinality(${schema.memberships.branchIds}) = 0`));
      });
      return reply.status(204).send();
    },
  );

  /**
   * What the invitation page shows (frame O6). Anyone holding the link may see it; a link
   * that is unknown, expired, cancelled or used answers the same 404, revealing nothing.
   */
  r.get(
    "/v1/public/invitations/:token",
    {
      schema: { params: tokenParams },
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
    },
    async (request) => {
      if (!TOKEN.test(request.params.token)) throw unusable();
      const [row] = await db
        .select({
          invitation: schema.invitations,
          branchName: schema.branches.name,
          orgName: schema.organizations.name,
          inviterName: schema.user.name,
          inviterEmail: schema.user.email,
        })
        .from(schema.invitations)
        .innerJoin(schema.branches, eq(schema.branches.id, schema.invitations.branchId))
        .innerJoin(schema.organizations, eq(schema.organizations.id, schema.invitations.orgId))
        .leftJoin(schema.user, eq(schema.user.id, schema.invitations.invitedByUserId))
        .where(eq(schema.invitations.tokenHash, hashToken(request.params.token)));
      if (!row || !usable(row.invitation, new Date())) throw unusable();
      return {
        email: row.invitation.email,
        branchName: row.branchName,
        orgName: row.orgName,
        inviterName: row.inviterName || row.inviterEmail || "",
      };
    },
  );

  /** Accept: only a session for the invited address, only once (frame O6). */
  r.post(
    "/v1/invitations/:token/accept",
    {
      onRequest: signedIn,
      schema: { params: tokenParams },
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
    },
    async (request) => {
      if (!TOKEN.test(request.params.token)) throw unusable();
      const caller = callerOf(request);
      const [me] = await db
        .select({ email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, caller.userId));
      const tokenHash = hashToken(request.params.token);
      return db.transaction(async (tx) => {
        const [invitation] = await tx
          .select()
          .from(schema.invitations)
          .where(eq(schema.invitations.tokenHash, tokenHash))
          .for("update");
        const now = new Date();
        if (!invitation || !usable(invitation, now)) throw unusable();
        if (!me || me.email.trim().toLowerCase() !== invitation.email) {
          throw new ApiError(403, "wrong_account", "This invitation is for another address.");
        }
        const [existing] = await tx
          .select()
          .from(schema.memberships)
          .where(
            and(
              eq(schema.memberships.orgId, invitation.orgId),
              eq(schema.memberships.userId, caller.userId),
            ),
          );
        if (!existing) {
          await tx.insert(schema.memberships).values({
            userId: caller.userId,
            orgId: invitation.orgId,
            role: "manager",
            branchIds: [invitation.branchId],
          });
        } else if (existing.role !== "owner") {
          // A staff member becomes a manager; a manager gains this branch
          await tx
            .update(schema.memberships)
            .set({
              role: "manager",
              branchIds: [...new Set([...existing.branchIds, invitation.branchId])],
            })
            .where(
              and(
                eq(schema.memberships.orgId, invitation.orgId),
                eq(schema.memberships.userId, caller.userId),
              ),
            );
        }
        await tx
          .update(schema.invitations)
          .set({ acceptedAt: now, acceptedByUserId: caller.userId })
          .where(eq(schema.invitations.id, invitation.id));
        return { branchId: invitation.branchId };
      });
    },
  );
}
