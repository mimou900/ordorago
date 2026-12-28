import { LOGO_MAX_BYTES } from "@ordorago/shared/logo";
import type { Database } from "@ordorago/db";
import type { FastifyInstance, FastifyRequest, onRequestHookHandler } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { canEditOrganization } from "../authz.ts";
import { ApiError, forbidden, notFound } from "../errors.ts";
import { checkedLogo, createLogos } from "../logo.ts";
import { requireApprovedOrganization } from "../review.ts";
import { callerOf } from "../session.ts";

/** The picture as base64 text: a third longer than its bytes. */
const MAX_TEXT = Math.ceil(LOGO_MAX_BYTES / 3) * 4;
const orgParams = z.object({ orgId: z.uuid() });

/** The restaurant's own logo (decision 73). */
export function logoRoutes(
  app: FastifyInstance,
  deps: { db: Database; apiUrl: string; signedIn: onRequestHookHandler },
) {
  const { signedIn } = deps;
  const logos = createLogos(deps);
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** Owners only; outsiders learn nothing (404). Closed until we have checked them (decision 88). */
  async function ownedBy(request: FastifyRequest, orgId: string) {
    const { memberships } = callerOf(request);
    if (!memberships.some((m) => m.orgId === orgId)) throw notFound("Organization not found.");
    if (!canEditOrganization(memberships, orgId)) throw forbidden();
    await requireApprovedOrganization(deps.db, orgId);
  }

  r.get(
    "/v1/organizations/:orgId/logo",
    { onRequest: signedIn, schema: { params: orgParams } },
    async (request) => {
      await ownedBy(request, request.params.orgId);
      return logos.of(request.params.orgId);
    },
  );

  r.post(
    "/v1/organizations/:orgId/logo",
    {
      onRequest: signedIn,
      schema: {
        params: orgParams,
        // Null takes it away, whatever the plan
        body: z.object({ png: z.base64().max(MAX_TEXT).nullable() }),
      },
      bodyLimit: MAX_TEXT + 1024,
      config: { rateLimit: { max: 20, timeWindow: "10 minutes" } },
    },
    async (request) => {
      const { orgId } = request.params;
      await ownedBy(request, orgId);
      const { png } = request.body;
      if (png === null) {
        await logos.remove(orgId);
        return logos.of(orgId);
      }
      if (!(await logos.of(orgId)).allowed) {
        throw new ApiError(403, "plan_needed", "The logo is part of Personalised.");
      }
      const bytes = await checkedLogo(Buffer.from(png, "base64"));
      if (!bytes) throw new ApiError(400, "not_a_logo", "Send one square PNG.");
      await logos.save(orgId, bytes);
      return logos.of(orgId);
    },
  );

  r.get(
    "/v1/public/logos/:file",
    {
      schema: { params: z.object({ file: z.string().max(48) }) },
      // A full restaurant shares one address
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const id = z.uuid().safeParse(/^(.+)\.png$/.exec(request.params.file)?.[1]);
      const png = id.success ? await logos.read(id.data) : null;
      if (!png) throw notFound("Logo not found.");
      return (
        reply
          .header("content-type", "image/png")
          // A day: one that was taken away is not kept for ever
          .header("cache-control", "public, max-age=86400")
          .header("x-content-type-options", "nosniff")
          .header("content-security-policy", "default-src 'none'; sandbox")
          .header("cross-origin-resource-policy", "cross-origin")
          .send(png)
      );
    },
  );
}
